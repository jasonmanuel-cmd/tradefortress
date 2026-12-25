import type { Db } from '@/lib/db-query'
import { REPEAT_TEXT_WINDOW_HOURS, defaultMissedCallSms, type MissedCall } from '@/lib/missed-call'
import { quietIntake, startIntake } from '@/lib/intake'
import { latestConversation, openConversation, questionsOn, saveText } from '@/lib/text-replies'
import { normalizeUsPhone } from '@/lib/validation'

// What happens after a miss, whichever carrier reported it.

export type SendSms = (from: string, to: string, text: string) => Promise<boolean>

type LeadInsert = {
  client_id: string
  customer_phone: string
  call_status: string
  sms_sent_status: string
  status: string
  timestamp: string
  telnyx_event_id?: string
}

// Records the missed call before any text is sent. telnyx_event_id holds the
// call id (Telnyx session or Twilio call), which both legs of a call share. Its unique index makes a
// retried webhook, or the second leg's hangup, land here as a duplicate instead
// of sending a second text. If the 20261218 migration has not been applied yet,
// the column is missing and the lead is still recorded, without the guard.
export async function recordLead(db: Db, row: LeadInsert) {
  const first = await db.from('lead_logs').insert(row).select('id').single()
  if (!first.error) return { id: first.data.id as string, duplicate: false }
  if (first.error.code === '23505') return { id: null, duplicate: true }
  if (first.error.code === '42703' || first.error.code === 'PGRST204') {
    const { telnyx_event_id: _unused, ...withoutEventId } = row
    void _unused
    const retry = await db.from('lead_logs').insert(withoutEventId).select('id').single()
    if (!retry.error) return { id: retry.data.id as string, duplicate: false }
    throw new Error(retry.error.message)
  }
  throw new Error(first.error.message)
}

export async function findNumber(db: Db, trackingNumber: string) {
  const { data, error } = await db
    .from('telephony_config')
    .select('client_id, forwarding_phone_number')
    .eq('provisioned_phone_number', trackingNumber)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data as { client_id: string; forwarding_phone_number: string } | null
}

/** Records the missed call and sends at most one text. Returns what happened. */
export async function handleMissed(db: Db, call: MissedCall, sendSms: SendSms | null): Promise<string> {
  const config = await findNumber(db, call.to)
  if (!config) {
    console.error('Missed call to an unassigned tracking number:', call.to)
    return 'unassigned-number'
  }
  const clientId = config.client_id
  const { data: client } = await db
    .from('clients')
    .select('status, business_name')
    .eq('id', clientId)
    .maybeSingle()

  const lead = await recordLead(db, {
    client_id: clientId,
    customer_phone: call.from,
    call_status: call.cause,
    sms_sent_status: 'pending',
    status: 'new',
    timestamp: new Date().toISOString(),
    ...(call.dedupeKey ? { telnyx_event_id: call.dedupeKey } : {}),
  })
  if (lead.duplicate || !lead.id) return 'duplicate'

  const setSmsStatus = (sms_sent_status: string) =>
    db.from('lead_logs').update({ sms_sent_status }).eq('id', lead.id)

  if (client?.status === 'suspended') {
    await setSmsStatus('skipped_suspended')
    return 'account-suspended'
  }

  const since = new Date(Date.now() - REPEAT_TEXT_WINDOW_HOURS * 3600_000).toISOString()
  const { count: recentTexts } = await db
    .from('lead_logs')
    .select('id', { count: 'exact', head: true })
    .eq('client_id', clientId)
    .eq('customer_phone', call.from)
    .eq('sms_sent_status', 'sent')
    .gte('timestamp', since)
  if ((recentTexts ?? 0) > 0) {
    await setSmsStatus('skipped_recent')
    return 'recently-texted'
  }

  const customer = normalizeUsPhone(call.from)
  if (!customer) {
    await setSmsStatus('skipped_no_number')
    return 'no-textable-number'
  }
  if (!sendSms) {
    await setSmsStatus('not_configured')
    return 'sms-not-configured'
  }
  // The carrier blocks these too. This keeps us from even trying.
  const earlier = await latestConversation(db, call.to, customer).catch(() => null)
  if (earlier?.state.status === 'stopped') {
    await setSmsStatus('skipped_opted_out')
    return 'opted-out'
  }

  const { data: template } = await db
    .from('text_templates')
    .select('sms_body')
    .eq('client_id', clientId)
    .eq('trigger_event', 'no-answer')
    .limit(1)
    .maybeSingle()
  const asking = await questionsOn(db, call.to)
  const intake = startIntake(client?.business_name ?? '')
  const smsContent = asking ? intake.reply : template?.sms_body || defaultMissedCallSms(client?.business_name)

  // Opened before the text goes out, so even an instant reply finds its lead.
  const conversation = await openConversation(db, {
    client_id: clientId,
    lead_id: lead.id,
    tracking_number: call.to,
    customer_phone: customer,
    state: asking ? intake.state : quietIntake(intake.state),
  }).catch((err) => {
    console.error('Text conversation was not saved:', err)
    return null
  })

  // Both carriers keep the STOP list and refuse to send to a number that opted
  // out, so an opted-out caller shows up as 'failed'.
  const sent = await sendSms(call.to, customer, smsContent)
  await setSmsStatus(sent ? 'sent' : 'failed')
  if (conversation) {
    await saveText(db, { conversation_id: conversation.id, direction: 'out', body: smsContent, sent_ok: sent }).catch((err) =>
      console.error('Text was not saved:', err),
    )
  }
  return sent ? 'texted' : 'sms-failed'
}
