import { NextRequest, NextResponse } from 'next/server'
import { getAdmin } from '@/lib/db-admin'
import type { Db } from '@/lib/db-query'
import {
  GOODBYE_MESSAGE,
  REPEAT_TEXT_WINDOW_HOURS,
  RING_SECONDS,
  decideCallAction,
  defaultMissedCallSms,
  encodeState,
  verifyTelnyxSignature,
  type CallAction,
  type MissedCall,
} from '@/lib/missed-call'
import { callCommand, sendSms, telnyxKey } from '@/lib/telnyx'
import { normalizeUsPhone } from '@/lib/validation'

// Telnyx retries any webhook that does not get a 2xx. Every outcome that a
// retry cannot change (unknown number, answered call, duplicate) answers 200,
// so the caller is never texted twice for one missed call.
function ok(detail: string) {
  return NextResponse.json({ ok: true, detail })
}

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
// call session id, which both legs of a call share. Its unique index makes a
// retried webhook, or the second leg's hangup, land here as a duplicate instead
// of sending a second text. If the 20261218 migration has not been applied yet,
// the column is missing and the lead is still recorded, without the guard.
async function recordLead(db: Db, row: LeadInsert) {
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

async function findNumber(db: Db, trackingNumber: string) {
  const { data, error } = await db
    .from('telephony_config')
    .select('client_id, forwarding_phone_number')
    .eq('provisioned_phone_number', trackingNumber)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data as { client_id: string; forwarding_phone_number: string } | null
}

// Rings the owner's phone. The customer keeps hearing ringing meanwhile.
async function ringOwner(db: Db, action: Extract<CallAction, { type: 'ring-owner' }>) {
  if (!telnyxKey()) return ok('calls-not-configured')
  const { callerCall, from, to, dedupeKey } = action

  const config = await findNumber(db, to)
  if (!config) {
    console.error('Call to an unassigned tracking number:', to)
    await callCommand(callerCall, 'hangup')
    return ok('unassigned-number')
  }

  const ownerPhone = normalizeUsPhone(config.forwarding_phone_number)
  const callerPhone = normalizeUsPhone(from)
  const transferred =
    ownerPhone && ownerPhone !== to
      ? await callCommand(callerCall, 'transfer', {
          to: ownerPhone,
          // Shows the customer's number on the owner's phone. Telnyx allows it
          // because 'diversion' points at the live call it came from.
          ...(callerPhone ? { from: callerPhone, diversion: to } : {}),
          timeout_secs: RING_SECONDS,
          answering_machine_detection: 'detect',
          target_leg_client_state: encodeState({ leg: 'owner', callerCall, from, to }),
          command_id: `ring-${callerCall}`.slice(0, 128),
        })
      : false
  if (transferred) return ok('ringing-owner')

  // The owner's phone could not be rung. Treat it as a miss rather than leave
  // the customer listening to a phone nobody can hear.
  return handleMissed(db, { dedupeKey, from, to, cause: 'forward_failed', callerCall })
}

async function handleMissed(db: Db, call: MissedCall) {
  if (call.callerCall && telnyxKey()) {
    await callCommand(call.callerCall, 'answer', { client_state: encodeState({ leg: 'goodbye' }) })
  }

  const config = await findNumber(db, call.to)
  if (!config) {
    console.error('Missed call to an unassigned tracking number:', call.to)
    return ok('unassigned-number')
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
  if (lead.duplicate || !lead.id) return ok('duplicate')

  const setSmsStatus = (sms_sent_status: string) =>
    db.from('lead_logs').update({ sms_sent_status }).eq('id', lead.id)

  if (client?.status === 'suspended') {
    await setSmsStatus('skipped_suspended')
    return ok('account-suspended')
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
    return ok('recently-texted')
  }

  const customer = normalizeUsPhone(call.from)
  if (!customer) {
    await setSmsStatus('skipped_no_number')
    return ok('no-textable-number')
  }
  if (!telnyxKey()) {
    await setSmsStatus('not_configured')
    return ok('sms-not-configured')
  }

  const { data: template } = await db
    .from('text_templates')
    .select('sms_body')
    .eq('client_id', clientId)
    .eq('trigger_event', 'no-answer')
    .limit(1)
    .maybeSingle()
  const smsContent = template?.sms_body || defaultMissedCallSms(client?.business_name)

  // Telnyx keeps the STOP list per messaging profile and refuses to send to
  // a number that opted out, so an opted-out caller shows up as 'failed'.
  const sent = await sendSms(call.to, customer, smsContent)
  await setSmsStatus(sent ? 'sent' : 'failed')
  return ok(sent ? 'texted' : 'sms-failed')
}

export async function POST(req: NextRequest) {
  if (!req.headers.get('content-type')?.includes('application/json')) {
    return NextResponse.json({ error: 'Unsupported webhook content type.' }, { status: 415 })
  }

  const rawBody = await req.text()
  if (!rawBody || rawBody.length > 100_000) {
    return NextResponse.json({ error: 'Invalid webhook payload.' }, { status: 400 })
  }
  const signed = verifyTelnyxSignature(
    rawBody,
    req.headers.get('telnyx-signature-ed25519'),
    req.headers.get('telnyx-timestamp'),
    process.env.TELNYX_PUBLIC_KEY,
  )
  if (!signed) {
    return NextResponse.json({ error: 'Invalid webhook signature.' }, { status: 401 })
  }

  const db = getAdmin()
  if (!db) {
    return NextResponse.json({ error: 'Webhook service not configured.' }, { status: 500 })
  }

  let raw: unknown
  try {
    raw = JSON.parse(rawBody)
  } catch {
    return NextResponse.json({ error: 'Invalid JSON.' }, { status: 400 })
  }

  const action = decideCallAction(raw)
  try {
    switch (action.type) {
      case 'ring-owner':
        return await ringOwner(db, action)
      case 'missed':
        return await handleMissed(db, action.call)
      case 'speak-goodbye':
        await callCommand(action.callerCall, 'speak', {
          payload: GOODBYE_MESSAGE,
          voice: 'female',
          language: 'en-US',
          client_state: encodeState({ leg: 'goodbye' }),
        })
        return ok('goodbye')
      case 'hang-up':
        await callCommand(action.callerCall, 'hangup')
        return ok('hung-up')
      default:
        return ok('ignored-event')
    }
  } catch (err) {
    console.error('Webhook handler error:', err)
    return NextResponse.json({ error: 'Internal error.' }, { status: 500 })
  }
}
