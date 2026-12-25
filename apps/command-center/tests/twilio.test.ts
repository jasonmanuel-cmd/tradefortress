import { test } from 'node:test'
import assert from 'node:assert/strict'
import { missedByTwilio, ringOwnerTwiml, verifyTwilioSignature } from '../lib/twilio.ts'

const CALL = { callSid: 'CA1', from: '+16615550100', to: '+16615550199' }
const p = (o: Record<string, string>) => new URLSearchParams(o)

test("matches the worked example in Twilio's own documentation", () => {
  const params = p({ Digits: '1234', To: '+18005551212', From: '+14158675310', Caller: '+14158675310', CallSid: 'CA1234567890ABCDE' })
  const url = 'https://example.com/myapp.php?foo=1&bar=2'
  const good = 'L/OH5YylLD5NRKLltdqwSvS0BnU='
  assert.equal(verifyTwilioSignature(url, params, good, '12345'), true)
  assert.equal(verifyTwilioSignature(url + '3', params, good, '12345'), false)
  assert.equal(verifyTwilioSignature(url, params, good, 'wrong'), false)
  assert.equal(verifyTwilioSignature(url, params, null, '12345'), false)
  assert.equal(verifyTwilioSignature(url, params, good, ''), false)
  params.set('From', '+14150000000')
  assert.equal(verifyTwilioSignature(url, params, good, '12345'), false)
})

test('rings the owner for 20 seconds and escapes links', () => {
  const out = ringOwnerTwiml({ ownerPhone: '+16615550777', callerId: null, stepUrl: (s) => `https://x.test/?step=${s}&state=a` })
  assert.match(out, /timeout="15"/) // Twilio adds five
  assert.match(out, /step=after&amp;state=a/)
  assert.doesNotMatch(out, /callerId/)
  assert.match(out, />\+16615550777<\/Number>/)
})

test('unanswered rings are missed; answered calls are not', () => {
  for (const status of ['busy', 'no-answer', 'failed', 'canceled']) {
    assert.ok(missedByTwilio('after', p({ DialCallStatus: status }), CALL))
    assert.ok(missedByTwilio('leg', p({ CallStatus: status }), CALL))
  }
  assert.equal(missedByTwilio('after', p({ DialCallStatus: 'completed' }), CALL), null)
  assert.equal(missedByTwilio('leg', p({ CallStatus: 'completed' }), CALL), null)
})

test('voicemail is missed; a person or an unsure result is not', () => {
  assert.equal(missedByTwilio('voicemail', p({ AnsweredBy: 'machine_start' }), CALL)?.cause, 'voicemail')
  for (const by of ['human', 'unknown', 'fax']) assert.equal(missedByTwilio('voicemail', p({ AnsweredBy: by }), CALL), null)
})

test('every report about one call shares a dedupe key', () => {
  const keys = [
    missedByTwilio('after', p({ DialCallStatus: 'no-answer' }), CALL),
    missedByTwilio('leg', p({ CallStatus: 'no-answer', CallSid: 'CA2' }), CALL),
    missedByTwilio('voicemail', p({ AnsweredBy: 'machine_start', CallSid: 'CA2' }), CALL),
  ].map((m) => m?.dedupeKey)
  assert.deepEqual(new Set(keys), new Set(['call:CA1']))
})
