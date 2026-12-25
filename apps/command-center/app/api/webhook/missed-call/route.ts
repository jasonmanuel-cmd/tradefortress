import { NextRequest, NextResponse } from 'next/server'
import { getAdmin } from '@/lib/db-admin'
import type { Db } from '@/lib/db-query'
import {
  GOODBYE_MESSAGE,
  RING_SECONDS,
  decideCallAction,
  encodeState,
  parseTelnyxText,
  verifyTelnyxSignature,
  type CallAction,
  type MissedCall,
} from '@/lib/missed-call'
import { findNumber, handleMissed } from '@/lib/missed-call-lead'
import { handleReply } from '@/lib/text-replies'
import { callCommand, sendSms, telnyxKey } from '@/lib/telnyx'
import { normalizeUsPhone } from '@/lib/validation'

// Telnyx retries any webhook that does not get a 2xx. Every outcome that a
// retry cannot change (unknown number, answered call, duplicate) answers 200,
// so the caller is never texted twice for one missed call.
function ok(detail: string) {
  return NextResponse.json({ ok: true, detail })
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
  return missed(db, { dedupeKey, from, to, cause: 'forward_failed', callerCall })
}

async function missed(db: Db, call: MissedCall) {
  if (call.callerCall && telnyxKey()) {
    await callCommand(call.callerCall, 'answer', { client_state: encodeState({ leg: 'goodbye' }) })
  }
  return ok(await handleMissed(db, call, telnyxKey() ? sendSms : null))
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

  const message = parseTelnyxText(raw)
  const action = decideCallAction(raw)
  try {
    if (message) return ok(await handleReply(db, message, telnyxKey() ? sendSms : null))
    switch (action.type) {
      case 'ring-owner':
        return await ringOwner(db, action)
      case 'missed':
        return await missed(db, action.call)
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
