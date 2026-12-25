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

// Carriers expect the first text to name the business it comes from.
export function defaultMissedCallSms(businessName: unknown): string {
  const name = typeof businessName === 'string' ? businessName.trim().replace(/\s+/g, ' ').slice(0, 60) : ''
  const intro = name ? `Hi, this is ${name}. Sorry we missed your call!` : 'Sorry we missed your call!'
  return `${intro} We'll call you back shortly. Reply STOP to opt out.`
}

// Shorter than a typical cell voicemail pickup, so an unanswered call usually
// ends here as a miss. Voicemail that picks up sooner is caught by machine
// detection instead.
export const RING_SECONDS = 20

// Says nothing about a text: the caller may have opted out or been texted today.
export const GOODBYE_MESSAGE =
  "Sorry, we can't get to the phone right now. We'll call you back as soon as we can. Goodbye."

// A caller who rings three times in ten minutes should get one text, not three.
export const REPEAT_TEXT_WINDOW_HOURS = 12

export function isMissedHangup(cause: unknown): boolean {
  return typeof cause === 'string' && MISSED_HANGUP_CAUSES.has(cause.trim().toLowerCase())
}

// Attached to the legs we create, so their later events can be matched back to
// the customer's call. Telnyx returns it untouched inside a signed webhook.
export type LegState =
  | { leg: 'owner'; callerCall: string; from: string; to: string }
  | { leg: 'goodbye' }

export function encodeState(state: LegState): string {
  return Buffer.from(JSON.stringify(state)).toString('base64')
}

export function decodeState(value: unknown): LegState | null {
  if (typeof value !== 'string' || !value) return null
  try {
    const s = JSON.parse(Buffer.from(value, 'base64').toString('utf8'))
    if (s?.leg === 'goodbye') return { leg: 'goodbye' }
    if (s?.leg === 'owner' && [s.callerCall, s.from, s.to].every((v) => typeof v === 'string' && v)) {
      return { leg: 'owner', callerCall: s.callerCall, from: s.from, to: s.to }
    }
  } catch {
    // Not our state.
  }
  return null
}

export type MissedCall = {
  /** Same for both legs of one phone call, so one call is one lead. */
  dedupeKey: string | null
  from: string
  to: string
  cause: string
  /** Set when the customer may still be on the line and needs an ending. */
  callerCall: string | null
}

export type CallAction =
  | { type: 'ring-owner'; callerCall: string; from: string; to: string; dedupeKey: string | null }
  | { type: 'missed'; call: MissedCall }
  | { type: 'speak-goodbye'; callerCall: string }
  | { type: 'hang-up'; callerCall: string }
  | { type: 'ignore' }

const text = (value: unknown) => (typeof value === 'string' && value ? value : null)

/** Turns one Telnyx call event into the one thing we should do about it. */
export function decideCallAction(body: unknown): CallAction {
  const ignore: CallAction = { type: 'ignore' }
  const data = (body as { data?: Record<string, unknown> } | null)?.data
  const payload = data?.payload as Record<string, unknown> | undefined
  if (!data || typeof data !== 'object' || !payload || typeof payload !== 'object') return ignore

  const call = text(payload.call_control_id)
  const from = text(payload.from)
  const to = text(payload.to)
  const state = decodeState(payload.client_state)
  const session = text(payload.call_session_id)
  const eventId = text(data.id)
  const rawKey = session ? `call:${session}` : eventId
  const dedupeKey = rawKey && rawKey.length <= 128 ? rawKey : null

  switch (data.event_type) {
    case 'call.initiated':
      if (payload.direction !== 'incoming' || !call || !from || !to) return ignore
      return { type: 'ring-owner', callerCall: call, from, to, dedupeKey }

    case 'call.machine.detection.ended':
      // The owner's voicemail answered. Leave the customer connected so they
      // can still leave a message.
      if (state?.leg !== 'owner' || payload.result !== 'machine') return ignore
      return { type: 'missed', call: { dedupeKey, from: state.from, to: state.to, cause: 'voicemail', callerCall: null } }

    case 'call.hangup': {
      const cause = text(payload.hangup_cause)?.trim().toLowerCase() ?? null
      if (state?.leg === 'goodbye' || !cause) return ignore
      if (state?.leg === 'owner') {
        if (!isMissedHangup(cause) && cause !== 'not_found') return ignore
        // originator_cancel: the customer already hung up.
        const callerCall = cause === 'originator_cancel' ? null : state.callerCall
        return { type: 'missed', call: { dedupeKey, from: state.from, to: state.to, cause, callerCall } }
      }
      if (!isMissedHangup(cause) || !from || !to) return ignore
      return { type: 'missed', call: { dedupeKey, from, to, cause, callerCall: null } }
    }

    case 'call.answered':
      return state?.leg === 'goodbye' && call ? { type: 'speak-goodbye', callerCall: call } : ignore

    case 'call.speak.ended':
      return state?.leg === 'goodbye' && call ? { type: 'hang-up', callerCall: call } : ignore

    default:
      return ignore
  }
}

export type IncomingText = { id: string; from: string; to: string; text: string }

// Photos are not stored, so the owner is told one was sent.
export function withPhotoNote(body: string, photos: number): string {
  return photos > 0 ? `${body.trim()} [sent a photo we can't show here]`.trim() : body
}

/** A customer's text from a Telnyx webhook, or null for anything else. */
export function parseTelnyxText(body: unknown): IncomingText | null {
  const data = (body as { data?: { event_type?: unknown; payload?: Record<string, any> } } | null)?.data
  const payload = data?.payload
  if (data?.event_type !== 'message.received' || !payload || payload.direction !== 'inbound') return null
  const id = text(payload.id)
  const from = text(payload.from?.phone_number)
  const to = text(payload.to?.[0]?.phone_number)
  if (!id || !from || !to) return null
  const photos = Array.isArray(payload.media) ? payload.media.length : 0
  return { id, from, to, text: withPhotoNote(text(payload.text) ?? '', photos) }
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
