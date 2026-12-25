import { NextRequest, NextResponse } from 'next/server'
import { getAdmin } from '@/lib/db-admin'
import { decodeState, encodeState } from '@/lib/missed-call'
import { findNumber, handleMissed } from '@/lib/missed-call-lead'
import { handleReply } from '@/lib/text-replies'
import {
  HANG_UP,
  NO_REPLY,
  REJECT,
  SAY_GOODBYE,
  missedByTwilio,
  parseTwilioText,
  ringOwnerTwiml,
  sendTwilioSms,
  twilioSid,
  twilioToken,
  verifyTwilioSignature,
  type TwilioStep,
} from '@/lib/twilio'
import { normalizeUsPhone, oneOf } from '@/lib/validation'

const STEPS: readonly TwilioStep[] = ['after', 'leg', 'voicemail']

function reply(xml: string) {
  return new NextResponse(xml, { headers: { 'Content-Type': 'text/xml; charset=utf-8' } })
}

export async function POST(req: NextRequest) {
  if (!req.headers.get('content-type')?.includes('application/x-www-form-urlencoded')) {
    return NextResponse.json({ error: 'Unsupported webhook content type.' }, { status: 415 })
  }
  const rawBody = await req.text()
  if (!rawBody || rawBody.length > 100_000) {
    return NextResponse.json({ error: 'Invalid webhook payload.' }, { status: 400 })
  }

  // The signature covers the public address Twilio called, not the internal one.
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? ''
  const base = `https://${host}${req.nextUrl.pathname}`
  const params = new URLSearchParams(rawBody)
  if (!verifyTwilioSignature(base + req.nextUrl.search, params, req.headers.get('x-twilio-signature'), twilioToken())) {
    return NextResponse.json({ error: 'Invalid webhook signature.' }, { status: 401 })
  }

  const db = getAdmin()
  if (!db) {
    return NextResponse.json({ error: 'Webhook service not configured.' }, { status: 500 })
  }
  const send = twilioSid() ? sendTwilioSms : null

  // Follow-ups to a call we forwarded.
  const stepParam = req.nextUrl.searchParams.get('step')
  if (stepParam !== null) {
    const step = oneOf(stepParam, STEPS)
    const state = decodeState(req.nextUrl.searchParams.get('state'))
    if (!step || state?.leg !== 'owner') {
      return NextResponse.json({ error: 'Unknown step.' }, { status: 400 })
    }
    const call = missedByTwilio(step, params, { callSid: state.callerCall, from: state.from, to: state.to })
    if (call) {
      try {
        await handleMissed(db, call, send)
      } catch (err) {
        console.error('Twilio missed call was not saved:', err)
        // Only 'after' has a customer on the line, who still needs an ending.
        if (step !== 'after') return NextResponse.json({ error: 'Internal error.' }, { status: 500 })
      }
    }
    if (step !== 'after') return new NextResponse(null, { status: 204 })
    return reply(call ? SAY_GOODBYE : HANG_UP)
  }

  const message = parseTwilioText(params)
  if (message) {
    try {
      await handleReply(db, message, send)
      return reply(NO_REPLY)
    } catch (err) {
      console.error('Twilio text was not handled:', err)
      return NextResponse.json({ error: 'Internal error.' }, { status: 500 })
    }
  }

  // A new incoming call.
  const callSid = params.get('CallSid')
  const from = params.get('From') || 'anonymous'
  const to = params.get('To')
  if (!callSid || !to) return NextResponse.json({ error: 'Invalid call.' }, { status: 400 })

  try {
    const config = await findNumber(db, to)
    if (!config) {
      console.error('Call to an unassigned tracking number:', to)
      return reply(REJECT)
    }
    const ownerPhone = normalizeUsPhone(config.forwarding_phone_number)
    if (!ownerPhone || ownerPhone === to) {
      const dedupeKey = `call:${callSid}`.slice(0, 128)
      await handleMissed(db, { dedupeKey, from, to, cause: 'forward_failed', callerCall: null }, send)
      return reply(SAY_GOODBYE)
    }
    const state = Buffer.from(encodeState({ leg: 'owner', callerCall: callSid, from, to }), 'base64').toString('base64url')
    return reply(
      ringOwnerTwiml({
        ownerPhone,
        // Twilio shows the customer's number by default. A blocked or foreign
        // number may not be allowed, so the tracking number is shown instead.
        callerId: normalizeUsPhone(from) ? null : to,
        stepUrl: (step) => `${base}?step=${step}&state=${state}`,
      }),
    )
  } catch (err) {
    console.error('Twilio webhook error:', err)
    return NextResponse.json({ error: 'Internal error.' }, { status: 500 })
  }
}
