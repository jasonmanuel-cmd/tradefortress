import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseTelnyxText } from '../lib/missed-call.ts'
import { parseTwilioText } from '../lib/twilio.ts'

const telnyx = (payload: object, event_type = 'message.received') => ({
  data: { event_type, payload: { id: 'm1', direction: 'inbound', from: { phone_number: '+16615550101' }, to: [{ phone_number: '+16615550199' }], text: 'Leak', media: [], ...payload } },
})

test('reads a Telnyx text and ignores our own delivery reports', () => {
  assert.deepEqual(parseTelnyxText(telnyx({})), { id: 'm1', from: '+16615550101', to: '+16615550199', text: 'Leak' })
  assert.equal(parseTelnyxText(telnyx({ direction: 'outbound' }, 'message.finalized')), null)
  assert.equal(parseTelnyxText(telnyx({}, 'call.initiated')), null)
  assert.equal(parseTelnyxText({}), null)
})

test('reads a Twilio text and never mistakes a call for one', () => {
  const sms = new URLSearchParams({ MessageSid: 'SM1', From: '+16615550101', To: '+16615550199', Body: 'Leak', NumMedia: '0' })
  assert.deepEqual(parseTwilioText(sms), { id: 'SM1', from: '+16615550101', to: '+16615550199', text: 'Leak' })
  assert.equal(parseTwilioText(new URLSearchParams({ CallSid: 'CA1', From: '+1', To: '+1' })), null)
})

test('a photo is noted for the owner', () => {
  assert.match(parseTelnyxText(telnyx({ text: '', media: [{}] }))!.text, /sent a photo/)
})
