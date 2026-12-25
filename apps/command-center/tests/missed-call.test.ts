import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import {
  decideCallAction,
  decodeState,
  defaultMissedCallSms,
  encodeState,
  isMissedHangup,
  verifyTelnyxSignature,
} from '../lib/missed-call.ts'

const CUSTOMER = '+16615550100'
const TRACKING = '+16615550199'
const owner = encodeState({ leg: 'owner', callerCall: 'cc-customer', from: CUSTOMER, to: TRACKING })
const goodbye = encodeState({ leg: 'goodbye' })

const event = (event_type: string, payload: Record<string, unknown> = {}, id = 'evt-1') => ({
  data: {
    id,
    event_type,
    payload: { call_control_id: 'cc-1', call_session_id: 'sess-1', from: CUSTOMER, to: TRACKING, ...payload },
  },
})

test('an incoming call rings the owner; the leg we create does not loop', () => {
  assert.deepEqual(decideCallAction(event('call.initiated', { direction: 'incoming' })), {
    type: 'ring-owner', callerCall: 'cc-1', from: CUSTOMER, to: TRACKING, dedupeKey: 'call:sess-1',
  })
  assert.equal(decideCallAction(event('call.initiated', { direction: 'outgoing', client_state: owner })).type, 'ignore')
})

test('every unanswered cause on the owner leg is a missed call for the customer', () => {
  for (const cause of ['no_answer', 'timeout', 'user_busy', 'call_rejected', 'not_found']) {
    // The owner leg's own from/to are the cell phone, not the customer's call.
    const action = decideCallAction(event('call.hangup', { hangup_cause: cause, client_state: owner, to: '+16615550777' }))
    assert.deepEqual(action, {
      type: 'missed',
      call: { dedupeKey: 'call:sess-1', from: CUSTOMER, to: TRACKING, cause, callerCall: 'cc-customer' },
    })
  }
})

test('a customer who gives up while it rings is missed, with nobody left to talk to', () => {
  for (const client_state of [owner, undefined]) {
    const action = decideCallAction(event('call.hangup', { hangup_cause: 'originator_cancel', client_state }))
    assert.equal(action.type === 'missed' && action.call.callerCall, null)
  }
})

test('both legs of one call share a dedupe key even though event ids differ', () => {
  const a = decideCallAction(event('call.hangup', { hangup_cause: 'originator_cancel' }, 'evt-a'))
  const b = decideCallAction(event('call.hangup', { hangup_cause: 'originator_cancel', client_state: owner }, 'evt-b'))
  assert.ok(a.type === 'missed' && b.type === 'missed')
  assert.equal(a.call.dedupeKey, b.call.dedupeKey)
})

test('voicemail counts as missed; a person or an unsure result does not', () => {
  const detect = (result: string) => decideCallAction(event('call.machine.detection.ended', { result, client_state: owner }))
  const machine = detect('machine')
  assert.ok(machine.type === 'missed')
  assert.equal(machine.call.cause, 'voicemail')
  assert.equal(machine.call.callerCall, null)
  assert.equal(detect('human').type, 'ignore')
  assert.equal(detect('not_sure').type, 'ignore')
})

test('an answered call that ended normally is not missed', () => {
  for (const client_state of [owner, undefined]) {
    assert.equal(decideCallAction(event('call.hangup', { hangup_cause: 'normal_clearing', client_state })).type, 'ignore')
  }
  assert.equal(isMissedHangup('unspecified'), false)
  assert.equal(isMissedHangup('NO_ANSWER'), true)
})

test('the goodbye speaks, then hangs up, and never counts as another miss', () => {
  assert.equal(decideCallAction(event('call.answered', { client_state: goodbye })).type, 'speak-goodbye')
  assert.equal(decideCallAction(event('call.speak.ended', { client_state: goodbye })).type, 'hang-up')
  assert.equal(decideCallAction(event('call.hangup', { client_state: goodbye, hangup_cause: 'originator_cancel' })).type, 'ignore')
  assert.equal(decideCallAction(event('call.answered', { client_state: owner })).type, 'ignore')
})

test('unknown events and damaged state are ignored', () => {
  for (const body of [null, {}, { data: {} }, { data: { event_type: 'call.hangup' } }, event('message.received')]) {
    assert.equal(decideCallAction(body).type, 'ignore')
  }
  assert.equal(decodeState('not base64 json'), null)
  assert.equal(decodeState(Buffer.from('{"leg":"owner"}').toString('base64')), null)
})

test('the default text names the business and carries opt-out wording', () => {
  assert.match(defaultMissedCallSms('  Northgate   Electric '), /^Hi, this is Northgate Electric\. .*Reply STOP to opt out\.$/)
  assert.match(defaultMissedCallSms(null), /^Sorry we missed your call!.*STOP/)
})

test('signature check accepts a real Ed25519 signature and rejects tampering', () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const rawKey = publicKey.export({ format: 'der', type: 'spki' }).subarray(12).toString('base64')
  const body = JSON.stringify(event('call.hangup', { hangup_cause: 'no_answer' }))
  const ts = String(Math.floor(Date.now() / 1000))
  const sig = sign(null, Buffer.from(`${ts}|${body}`), privateKey).toString('base64')

  assert.equal(verifyTelnyxSignature(body, sig, ts, rawKey), true)
  assert.equal(verifyTelnyxSignature(body + ' ', sig, ts, rawKey), false)
  assert.equal(verifyTelnyxSignature(body, sig, String(Number(ts) - 600), rawKey), false)
  assert.equal(verifyTelnyxSignature(body, sig, ts, undefined), false)
})
