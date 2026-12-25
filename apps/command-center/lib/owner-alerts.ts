import type { Db } from './db-query.ts'
import { escapeHtml, type SendEmail } from './email.ts'
import type { Intake } from './intake.ts'
import type { ReceptionistDetails } from './receptionist.ts'
import { PUBLIC_SITE_URL } from './site.ts'
import { formatPhone } from './utils.ts'
import { cleanText } from './validation.ts'

// Tells the owner, by email, that a lead needs them. Two reasons only: it is
// urgent, or the customer has told us enough to be called back. Every word is
// either written here or quoted from the customer.

export type AlertKind = 'urgent' | 'ready'
export type AlertStatus = 'sending' | 'sent' | 'failed' | 'not_configured' | 'skipped_limit'
export type AlertFacts = { name?: string; job?: string; area?: string; when?: string; contact?: string; extra?: string[] }
export type OwnerAlert = {
  clientId: string
  /** The lead's id, or the call id saved on it. */
  lead: { id: string } | { eventId: string }
  kind: AlertKind
  facts: AlertFacts
}

/** Keeps a flood of junk texts from using up everyone's email. */
export const DAILY_ALERTS = 40

/** Compares the conversation before and after one text. */
export function textAlert(before: Intake, after: Intake): AlertKind | null {
  if (after.urgent && !before.urgent) return 'urgent'
  return before.status === 'asking' && after.status === 'done' ? 'ready' : null
}

export function textFacts(state: Intake): AlertFacts {
  return { job: state.answers.job, area: state.answers.area, when: state.answers.when, contact: state.answers.contact, extra: state.forOwner }
}

type AlertCall = { owner_answered: boolean; ai_finished: boolean; cause: string | null; details: ReceptionistDetails }

/** Null once the owner has talked to the caller, or when there is nothing to act on. */
export function callAlert(call: AlertCall): AlertKind | null {
  if (call.owner_answered) return null
  if (call.details.urgent) return 'urgent'
  const over = call.ai_finished || call.cause === 'ai_failed'
  return over && (call.details.job || call.details.callback_requested) ? 'ready' : null
}

export function callFacts(details: ReceptionistDetails): AlertFacts {
  return {
    name: details.name,
    job: details.job,
    area: details.area,
    when: details.timing,
    contact: [details.callback_time, details.callback_phone && formatPhone(details.callback_phone)].filter(Boolean).join(', ') || undefined,
    extra: details.callback_requested ? ['Asked for a call back'] : [],
  }
}

export function alertEmail(input: { kind: AlertKind; phone: string; facts: AlertFacts; leadUrl: string; settingsUrl: string }) {
  const { kind, facts } = input
  const phone = cleanText(formatPhone(input.phone), 40)
  const job = cleanText(facts.job, 60)
  const dial = /^\+?\d{7,15}$/.test(input.phone) ? input.phone : null
  const rows = ([['Name', facts.name], ['Needs', facts.job], ['Where', facts.area], ['How soon', facts.when], [facts.name ? 'Call back' : 'Name, best time', facts.contact]] as const)
    .filter(([, value]) => value)
    .map(([label, value]) => `<p style="margin:0 0 6px"><strong>${label}:</strong> ${escapeHtml(cleanText(value, 500))}</p>`)
  const extra = (facts.extra ?? []).slice(-5).map((line) => `<li>${escapeHtml(cleanText(line, 500))}</li>`)
  return {
    subject: `${kind === 'urgent' ? 'URGENT lead' : 'Lead ready to call'}: ${phone}${job ? ` - ${job}` : ''}`,
    html: `
      <div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#102A43">
        <h2 style="margin:0 0 12px">${kind === 'urgent' ? 'Urgent. Call now.' : 'Ready for your call.'}</h2>
        <p style="margin:0 0 16px;font-size:20px"><strong>${dial ? `<a href="tel:${dial}">${escapeHtml(phone)}</a>` : escapeHtml(phone)}</strong></p>
        ${rows.join('\n        ')}
        ${extra.length ? `<p style="margin:12px 0 0"><strong>Also said:</strong></p><ul style="margin:4px 0 0">${extra.join('')}</ul>` : ''}
        <p style="margin:20px 0"><a href="${escapeHtml(input.leadUrl)}">Open this lead</a></p>
        <p style="font-size:13px;color:#52606D">The details above are the customer's own words. <a href="${escapeHtml(input.settingsUrl)}">Turn these alerts off</a> in Settings.</p>
      </div>`,
  }
}

/** Sends at most one email per lead and reason. Returns what happened. */
export async function sendOwnerAlert(db: Db, alert: OwnerAlert, sendEmail: SendEmail | null, origin = appOrigin()): Promise<string> {
  const { data: client, error } = await db.from('clients').select('email, status, lead_alerts').eq('id', alert.clientId).maybeSingle()
  if (error) throw new Error(error.message)
  if (!client?.email || client.status === 'suspended' || client.lead_alerts === false) return 'off'

  const [column, value] = 'id' in alert.lead ? ['id', alert.lead.id] : ['telnyx_event_id', alert.lead.eventId]
  const { data: lead, error: leadError } = await db
    .from('lead_logs').select('id, customer_phone').eq(column, value).eq('client_id', alert.clientId).maybeSingle()
  if (leadError) throw new Error(leadError.message)
  if (!lead) return 'no-lead'

  // An urgent alert that went out already told them to call.
  if (alert.kind === 'ready') {
    const { data: urgent } = await db.from('owner_alerts').select('status').eq('lead_id', lead.id).eq('kind', 'urgent').maybeSingle()
    if (urgent?.status === 'sent' || urgent?.status === 'sending') return 'duplicate'
  }
  const { count } = await db
    .from('owner_alerts').select('lead_id', { count: 'exact', head: true })
    .eq('client_id', alert.clientId).eq('status', 'sent').gte('created_at', new Date(Date.now() - 86_400_000).toISOString())
  const status: AlertStatus = !sendEmail ? 'not_configured' : (count ?? 0) >= DAILY_ALERTS ? 'skipped_limit' : 'sending'

  // Whoever saves the row sends the email. Everyone else stops here.
  const { error: claimError } = await db.from('owner_alerts').insert({ lead_id: lead.id, client_id: alert.clientId, kind: alert.kind, status })
  if (claimError?.code === '23505') return 'duplicate'
  if (claimError) throw new Error(claimError.message)
  if (status !== 'sending' || !sendEmail) return status

  const email = alertEmail({
    kind: alert.kind, phone: lead.customer_phone, facts: alert.facts,
    leadUrl: `${origin}/crm/leads/${lead.id}`, settingsUrl: `${origin}/crm/settings`,
  })
  // The key stops a second email if the first try went out but the answer got lost.
  const message = { to: client.email as string, ...email, idempotencyKey: `owner-alert/${lead.id}/${alert.kind}` }
  const sent = (await sendEmail(message)) || (await sendEmail(message))
  await db.from('owner_alerts').update({ status: sent ? 'sent' : 'failed' }).eq('lead_id', lead.id).eq('kind', alert.kind)
  return sent ? 'sent' : 'failed'
}

export function appOrigin(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || PUBLIC_SITE_URL).replace(/\/+$/, '')
}
