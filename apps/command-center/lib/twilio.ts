import { createHmac, timingSafeEqual } from 'node:crypto'
import { GOODBYE_MESSAGE, RING_SECONDS, withPhotoNote, type IncomingText, type MissedCall } from './missed-call.ts'

// Backup carrier. Same behavior as the Telnyx flow, but Twilio asks our webhook
// what to do and we answer with TwiML instead of sending commands.

const clean = (value: string | undefined) => (value ?? '').replace(/[^\x20-\x7E]/g, '').trim()

export const twilioSid = () => clean(process.env.TWILIO_ACCOUNT_SID)
export const twilioToken = () => clean(process.env.TWILIO_AUTH_TOKEN)

export async function sendTwilioSms(from: string, to: string, text: string): Promise<boolean> {
  const sid = twilioSid()
  try {
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
      method: 'POST',
      headers: { Authorization: `Basic ${Buffer.from(`${sid}:${twilioToken()}`).toString('base64')}` },
      body: new URLSearchParams({ From: from, To: to, Body: text }),
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) {
      const error = (await res.json().catch(() => null)) as { code?: number } | null
      console.error('Twilio text failed:', res.status, error?.code ?? '')
    }
    return res.ok
  } catch (err) {
    console.error('Twilio text failed:', err)
    return false
  }
}

/** Twilio signs the exact URL it called followed by the sorted form fields. */
export function verifyTwilioSignature(
  url: string,
  params: URLSearchParams,
  signature: string | null,
  token: string,
): boolean {
  if (!signature || !token) return false
  let signed = url
  for (const key of [...new Set(params.keys())].sort()) {
    for (const value of [...new Set(params.getAll(key))].sort()) signed += key + value
  }
  const expected = createHmac('sha1', token).update(signed).digest()
  const given = Buffer.from(signature, 'base64')
  return given.length === expected.length && timingSafeEqual(given, expected)
}

const xml = (value: string) =>
  value.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]!)

const twiml = (body: string) => `<?xml version="1.0" encoding="UTF-8"?><Response>${body}</Response>`

export const HANG_UP = twiml('<Hangup/>')
export const REJECT = twiml('<Reject/>')
export const SAY_GOODBYE = twiml(`<Say language="en-US">${xml(GOODBYE_MESSAGE)}</Say><Hangup/>`)

/** Accepts a text without Twilio replying on its own. */
export const NO_REPLY = twiml('')

/** A customer's text from a Twilio webhook, or null for anything else. */
export function parseTwilioText(params: URLSearchParams): IncomingText | null {
  const id = params.get('MessageSid')
  const from = params.get('From')
  const to = params.get('To')
  if (!id || !from || !to || params.has('CallSid')) return null
  return { id, from, to, text: withPhotoNote(params.get('Body') ?? '', Number(params.get('NumMedia')) || 0) }
}

export type TwilioStep = 'after' | 'leg' | 'voicemail'

/** Rings the owner while the customer keeps hearing ringing. */
export function ringOwnerTwiml(options: {
  ownerPhone: string
  /** Only set when the customer's own number cannot be shown. */
  callerId: string | null
  stepUrl: (step: TwilioStep) => string
}): string {
  const { ownerPhone, callerId, stepUrl } = options
  // Twilio adds five seconds to every ring timeout.
  const dial = [
    'answerOnBridge="true"',
    `timeout="${RING_SECONDS - 5}"`,
    `action="${xml(stepUrl('after'))}"`,
    ...(callerId ? [`callerId="${xml(callerId)}"`] : []),
  ]
  const number = [
    'machineDetection="Enable"',
    `amdStatusCallback="${xml(stepUrl('voicemail'))}"`,
    `statusCallback="${xml(stepUrl('leg'))}"`,
  ]
  return twiml(`<Dial ${dial.join(' ')}><Number ${number.join(' ')}>${xml(ownerPhone)}</Number></Dial>`)
}

const UNANSWERED = new Set(['busy', 'no-answer', 'failed', 'canceled'])

/**
 * Whether a follow-up event means the customer was missed.
 * 'after' and 'leg' both report an unanswered ring. 'leg' also covers a customer
 * who gave up, when nobody is left on the line to ask for instructions. They
 * share a dedupe key, so one call is still one lead and one text.
 */
export function missedByTwilio(
  step: TwilioStep,
  params: URLSearchParams,
  call: { callSid: string; from: string; to: string },
): MissedCall | null {
  const missed = (cause: string): MissedCall => ({
    dedupeKey: `call:${call.callSid}`.slice(0, 128),
    from: call.from,
    to: call.to,
    cause,
    callerCall: null,
  })
  if (step === 'voicemail') return params.get('AnsweredBy')?.startsWith('machine') ? missed('voicemail') : null
  const status = params.get(step === 'after' ? 'DialCallStatus' : 'CallStatus') ?? ''
  return UNANSWERED.has(status) ? missed(status.replace('-', '_')) : null
}
