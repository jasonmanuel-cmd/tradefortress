import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { isMissedHangup, parseHangupEvent, verifyTelnyxSignature } from '../lib/missed-call.ts'

const hangup = (cause: string, id = 'evt-1') => ({
  data: {
    id,
    event_type: 'call.hangup',
    payload: { from: '+16615550100', to: '+16615550199', hangup_cause: cause },
  },
})

test('Telnyx lower-case causes for an unanswered call count as missed', () => {
  for (const cause of ['no_answer', 'timeout', 'user_busy', 'call_rejected', 'originator_cancel']) {
    assert.equal(parseHangupEvent(hangup(cause))?.isMissed, true, cause)
  }
})

test('an answered call that ended normally is not missed', () => {
  assert.equal(parseHangupEvent(hangup('normal_clearing'))?.isMissed, false)
  assert.equal(isMissedHangup('unspecified'), false)
  assert.equal(isMissedHangup(undefined), false)
})

test('upper-case cause from older payloads still counts', () => {
  assert.equal(isMissedHangup('NO_ANSWER'), true)
})

test('event id, caller and tracking number are read from the payload', () => {
  const parsed = parseHangupEvent(hangup('timeout', 'abc-123'))
  assert.deepEqual(
    { id: parsed?.eventId, from: parsed?.from, to: parsed?.to },
    { id: 'abc-123', from: '+16615550100', to: '+16615550199' },
  )
})

test('non-hangup events are ignored', () => {
  assert.equal(parseHangupEvent({ data: { event_type: 'call.initiated', payload: {} } }), null)
  assert.equal(parseHangupEvent(null), null)
})

test('signature check accepts a real Ed25519 signature and rejects tampering', () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const rawKey = publicKey.export({ format: 'der', type: 'spki' }).subarray(12).toString('base64')
  const body = JSON.stringify(hangup('no_answer'))
  const ts = String(Math.floor(Date.now() / 1000))
  const sig = sign(null, Buffer.from(`${ts}|${body}`), privateKey).toString('base64')

  assert.equal(verifyTelnyxSignature(body, sig, ts, rawKey), true)
  assert.equal(verifyTelnyxSignature(body + ' ', sig, ts, rawKey), false)
  assert.equal(verifyTelnyxSignature(body, sig, String(Number(ts) - 600), rawKey), false)
  assert.equal(verifyTelnyxSignature(body, sig, ts, undefined), false)
})
