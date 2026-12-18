import { createPublicKey, verify } from 'node:crypto'

// Telnyx sends hangup_cause in lower case. The first version of this webhook
// compared against 'NO_ANSWER', which Telnyx never sends, so no missed call
// ever produced a text. These are the causes that mean the business never
// picked up: nobody answered, the ring timed out, the line was busy or the
// call was rejected, or the caller gave up while it was still ringing.
// 'normal_clearing' is a call that was answered and ended normally.
// Source: https://developers.telnyx.com/api-reference/callbacks/call-hangup
export const MISSED_HANGUP_CAUSES = new Set([
  'no_answer',
  'timeout',
  'user_busy',
  'call_rejected',
  'originator_cancel',
])

export const DEFAULT_MISSED_CALL_SMS =
  "Sorry we missed your call! We'll call you back shortly. Reply STOP to opt out."

// A caller who rings three times in ten minutes should get one text, not three.
export const REPEAT_TEXT_WINDOW_HOURS = 12

export type MissedCallEvent = {
  eventId: string | null
  from: string | null
  to: string | null
  hangupCause: string | null
  isMissed: boolean
}

export function isMissedHangup(cause: unknown): boolean {
  return typeof cause === 'string' && MISSED_HANGUP_CAUSES.has(cause.trim().toLowerCase())
}

export function parseHangupEvent(body: unknown): MissedCallEvent | null {
  if (!body || typeof body !== 'object' || !('data' in body)) return null
  const data = (body as { data?: unknown }).data
  if (!data || typeof data !== 'object') return null
  const event = data as { id?: unknown; event_type?: unknown; payload?: unknown }
  if (event.event_type !== 'call.hangup' || !event.payload || typeof event.payload !== 'object') return null
  const payload = event.payload as { from?: unknown; to?: unknown; hangup_cause?: unknown }
  const hangupCause = typeof payload.hangup_cause === 'string' ? payload.hangup_cause : null
  return {
    eventId: typeof event.id === 'string' && event.id.length <= 128 ? event.id : null,
    from: typeof payload.from === 'string' ? payload.from : null,
    to: typeof payload.to === 'string' ? payload.to : null,
    hangupCause,
    isMissed: isMissedHangup(hangupCause),
  }
}

export function verifyTelnyxSignature(
  rawBody: string,
  signature: string | null,
  timestamp: string | null,
  configuredKey: string | undefined,
  nowSeconds = Date.now() / 1000,
): boolean {
  const key = configuredKey?.trim()
  if (!signature || !timestamp || !key) return false

  const sentAt = Number(timestamp)
  if (!Number.isFinite(sentAt) || Math.abs(nowSeconds - sentAt) > 300) return false

  try {
    const publicKey = key.includes('BEGIN PUBLIC KEY')
      ? createPublicKey(key)
      : createPublicKey({
          key: Buffer.concat([
            Buffer.from('302a300506032b6570032100', 'hex'),
            Buffer.from(key, 'base64'),
          ]),
          format: 'der',
          type: 'spki',
        })
    return verify(null, Buffer.from(`${timestamp}|${rawBody}`), publicKey, Buffer.from(signature, 'base64'))
  } catch {
    return false
  }
}
