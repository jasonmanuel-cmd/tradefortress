import { NextRequest, NextResponse } from 'next/server'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import {
  DEFAULT_MISSED_CALL_SMS,
  REPEAT_TEXT_WINDOW_HOURS,
  parseHangupEvent,
  verifyTelnyxSignature,
} from '@/lib/missed-call'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY

function cleanHeaderValue(value: string) {
  return value.replace(/[^\x20-\x7E]/g, '').trim()
}

function getSupabase() {
  if (!supabaseUrl || !supabaseKey) return null
  return createClient(supabaseUrl, supabaseKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}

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

// Records the missed call before any text is sent. The unique index on
// telnyx_event_id makes a retried webhook land here as a duplicate instead of
// sending a second text. If the 20261218 migration has not been applied yet,
// the column is missing and the lead is still recorded, without the guard.
async function recordLead(supabase: SupabaseClient, row: LeadInsert) {
  const first = await supabase.from('lead_logs').insert(row).select('id').single()
  if (!first.error) return { id: first.data.id as string, duplicate: false }
  if (first.error.code === '23505') return { id: null, duplicate: true }
  if (first.error.code === '42703' || first.error.code === 'PGRST204') {
    const { telnyx_event_id: _unused, ...withoutEventId } = row
    void _unused
    const retry = await supabase.from('lead_logs').insert(withoutEventId).select('id').single()
    if (!retry.error) return { id: retry.data.id as string, duplicate: false }
    throw new Error(retry.error.message)
  }
  throw new Error(first.error.message)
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

  const supabase = getSupabase()
  if (!supabase) {
    return NextResponse.json({ error: 'Webhook service not configured.' }, { status: 500 })
  }

  let raw: unknown
  try {
    raw = JSON.parse(rawBody)
  } catch {
    return NextResponse.json({ error: 'Invalid JSON.' }, { status: 400 })
  }

  // Telnyx sends every call event to the same URL. Only hangups matter here.
  const event = parseHangupEvent(raw)
  if (!event) return ok('ignored-event')
  if (!event.isMissed || !event.from || !event.to) return ok('not-missed')

  try {
    const { data: config, error: configError } = await supabase
      .from('telephony_config')
      .select('client_id')
      .eq('provisioned_phone_number', event.to)
      .maybeSingle()

    if (configError) throw new Error(configError.message)
    if (!config) {
      console.error('Missed call to an unassigned tracking number:', event.to)
      return ok('unassigned-number')
    }
    const clientId = config.client_id as string

    const { data: client } = await supabase
      .from('clients')
      .select('status')
      .eq('id', clientId)
      .maybeSingle()

    const lead = await recordLead(supabase, {
      client_id: clientId,
      customer_phone: event.from,
      call_status: event.hangupCause ?? 'no-answer',
      sms_sent_status: 'pending',
      status: 'new',
      timestamp: new Date().toISOString(),
      ...(event.eventId ? { telnyx_event_id: event.eventId } : {}),
    })
    if (lead.duplicate || !lead.id) return ok('duplicate')

    const setSmsStatus = (sms_sent_status: string) =>
      supabase.from('lead_logs').update({ sms_sent_status }).eq('id', lead.id)

    if (client?.status === 'suspended') {
      await setSmsStatus('skipped_suspended')
      return ok('account-suspended')
    }

    const since = new Date(Date.now() - REPEAT_TEXT_WINDOW_HOURS * 3600_000).toISOString()
    const { count: recentTexts } = await supabase
      .from('lead_logs')
      .select('id', { count: 'exact', head: true })
      .eq('client_id', clientId)
      .eq('customer_phone', event.from)
      .eq('sms_sent_status', 'sent')
      .gte('timestamp', since)
    if ((recentTexts ?? 0) > 0) {
      await setSmsStatus('skipped_recent')
      return ok('recently-texted')
    }

    const telnyxKey = process.env.TELNYX_API_KEY ? cleanHeaderValue(process.env.TELNYX_API_KEY) : ''
    if (!telnyxKey) {
      await setSmsStatus('not_configured')
      return ok('sms-not-configured')
    }

    const { data: template } = await supabase
      .from('text_templates')
      .select('sms_body')
      .eq('client_id', clientId)
      .eq('trigger_event', 'no-answer')
      .limit(1)
      .maybeSingle()
    const smsContent = template?.sms_body || DEFAULT_MISSED_CALL_SMS

    // Telnyx keeps the STOP list per messaging profile and refuses to send to
    // a number that opted out, so an opted-out caller shows up as 'failed'.
    const smsRes = await fetch('https://api.telnyx.com/v2/messages', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${telnyxKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from: event.to, to: event.from, text: smsContent }),
    })
    if (!smsRes.ok) {
      const detail = await smsRes.text().catch(() => '')
      console.error('Telnyx SMS failed:', smsRes.status, detail.slice(0, 500))
    }
    await setSmsStatus(smsRes.ok ? 'sent' : 'failed')
    return NextResponse.json({ ok: true, detail: smsRes.ok ? 'texted' : 'sms-failed' })
  } catch (err) {
    console.error('Webhook handler error:', err)
    return NextResponse.json({ error: 'Internal error.' }, { status: 500 })
  }
}
