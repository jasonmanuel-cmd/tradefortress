import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { RECEPTIONIST_MODES, receptionistDetails, receptionistPrompt } from '../lib/receptionist.ts'
import {
  aiAnsweredSms, aiSwml, goodbyeSwml, inboundCall, inboundText, ownerLegMissed, signalwireOrigin, toolDetails, missedCause, ownerConfirm, postDetails, ringOwnerSwml, sendSignalWireSms,
  signalwireCredentials, signalwireSmsBody, signalwireUrl, smsKeyword, verifySignalWireSignature,
} from '../lib/signalwire.ts'
import { SignalWireReceptionist, transitionCall, type CallState, type SignalWireStore, type SmsClaim } from '../lib/signalwire-receptionist.ts'

const origin = 'https://example.test'
const id = 'call-123'
const tracking = '+16615550199'
const owner = '+16615550777'
const caller = '+16615550100'
const business = 'Northgate Electric'

function headers(values: Record<string, string> = {}) { return { get: (name: string) => values[name.toLowerCase()] ?? null } }
function signature(url: string, raw: string, key = 'secret', algorithm = 'sha256') {
  return createHmac(algorithm, key).update(url + raw).digest('hex')
}

function state(overrides: Partial<CallState> = {}): CallState {
  return { call_id: id, client_id: 'client-1', tracking_number: tracking, caller_phone: caller, mode: 'off', owner_attempted: false,
    owner_answered: false, transfer_requested: false, ai_started: false, ai_finished: false, missed: false, cause: null,
    details: {}, sms_status: 'pending', sms_claimed_at: null, ...overrides }
}

class MemoryStore implements SignalWireStore {
  calls = new Map<string, CallState>()
  leads = new Map<string, CallState>()
  opted = new Set<string>()
  sentPhones = new Set<string>()
  async config() { return { client_id: 'client-1', forwarding_phone_number: owner, receptionist_mode: 'off' as const, business_name: business, status: 'active' } }
  async start(call: { id: string; client: string; tracking: string; from: string; mode: CallState['mode'] }) {
    const current = this.calls.get(call.id) || state({ call_id: call.id, client_id: call.client, tracking_number: call.tracking, caller_phone: call.from, mode: call.mode })
    this.calls.set(call.id, current); return current
  }
  async get(callId: string) { return this.calls.get(callId) || null }
  async change(callId: string, change: (call: CallState) => Partial<CallState>) {
    const current = this.calls.get(callId); if (!current) return null
    const patch = change(current); const next = { ...current, ...patch }; this.calls.set(callId, next); return next
  }
  async lead(call: CallState) { this.leads.set(call.call_id, { ...call, details: { ...call.details } }) }
  async template() { return { body: null, business } }
  async claimSms(call: CallState, ready: boolean): Promise<SmsClaim> {
    const current = this.calls.get(call.call_id)!;
    if (current.owner_answered) return 'answered'
    if (!current.missed) return 'not_missed'
    if (current.sms_status === 'sent') return 'sent'
    if (current.sms_status === 'failed') return 'failed'
    if (current.sms_status === 'sending') return 'sending'
    if (current.caller_phone === 'anonymous') return 'no_number'
    if (this.opted.has(`${current.client_id}:${current.caller_phone}`)) return 'opted_out'
    if (!ready) return 'not_configured'
    if (this.sentPhones.has(`${current.client_id}:${current.caller_phone}`)) return 'recent'
    current.sms_status = 'sending'; return 'send'
  }
  async setSms(callId: string, status: 'sent' | 'failed') {
    const call = this.calls.get(callId)!; call.sms_status = status
    if (status === 'sent') this.sentPhones.add(`${call.client_id}:${call.caller_phone}`)
  }
  async setOptOut(client: string, phone: string, optedOut: boolean) {
    if (optedOut) this.opted.add(`${client}:${phone}`); else this.opted.delete(`${client}:${phone}`)
  }
}

async function setup(mode: CallState['mode'] = 'off', send: ((from: string, to: string, text: string) => Promise<boolean>) | null = async () => true) {
  const store = new MemoryStore(); await store.start({ id, client: 'client-1', tracking, from: caller, mode })
  return { store, service: new SignalWireReceptionist(store, send) }
}

test('SignalWire signatures cover the exact public URL and raw body; SHA-256 wins', () => {
  const url = 'https://example.test/api/webhook/signalwire?step=tool&call=call-123'
  const body = '{"function":"save_lead"}'
  const sha256 = signature(url, body)
  assert.equal(verifySignalWireSignature(url, body, headers({ 'x-signalwire-sha256-signature': sha256 }), 'secret'), true)
  assert.equal(verifySignalWireSignature(url, body, headers({ 'x-signalwire-signature': signature(url, body, 'secret', 'sha1') }), 'secret'), true)
  assert.equal(verifySignalWireSignature(url + '&x=1', body, headers({ 'x-signalwire-sha256-signature': sha256 }), 'secret'), false)
  assert.equal(verifySignalWireSignature(url, body + ' ', headers({ 'x-signalwire-sha256-signature': sha256 }), 'secret'), false)
  assert.equal(verifySignalWireSignature(url, body, headers({ 'x-signalwire-sha256-signature': 'bad', 'x-signalwire-signature': signature(url, body, 'secret', 'sha1') }), 'secret'), false)
  assert.equal(verifySignalWireSignature(url, body, headers(), 'secret'), false)
  assert.equal(verifySignalWireSignature(url, body, headers({ 'x-signalwire-sha256-signature': sha256 }), undefined), false)
})

test('normalizes inbound phone fields and rejects unsafe call ids', () => {
  assert.deepEqual(inboundCall({ call_id: id, direction: 'inbound', to_number: tracking, to: '+16615550999', from_number: caller, from: '+16615550888' }), { id, from: caller, to: tracking, direction: 'inbound', project: undefined })
  assert.equal(inboundCall({ call_id: 'bad id', to: tracking, from: 'anonymous' }).id, null)
  assert.equal(inboundCall({ call_id: id, to: tracking, from: 'anonymous' }).from, 'anonymous')
  assert.equal(missedCause('noAnswer'), 'no_answer')
  assert.equal(missedCause('notFound'), 'not_found')
  assert.equal(missedCause('unknown'), 'no_answer')
})

test('owner forwarding uses a private keypress and separate connected/failed branches', () => {
  const doc = ringOwnerSwml({ origin, id, owner, tracking, business })
  const connect = doc.sections.main[1].connect as Record<string, any>
  assert.equal(connect.to, owner)
  assert.equal(connect.from, tracking)
  assert.equal(connect.timeout, 20)
  assert.equal(connect.confirm_timeout, 20)
  assert.equal(connect.confirm[0].prompt.max_digits, 1)
  assert.equal(connect.confirm[0].prompt.status_url, signalwireUrl(origin, 'prompt', id))
  assert.equal(connect.confirm[1].switch.case['1'][0].set.owner_confirmed, true)
  assert.deepEqual(connect.confirm[1].switch.default, [{ hangup: { reason: 'decline' } }])
  assert.equal(connect.result.case.connected[0].transfer.dest, signalwireUrl(origin, 'connected', id))
  assert.equal(connect.result.case.failed[0].transfer.dest, signalwireUrl(origin, 'missed', id))
  assert.match(JSON.stringify(ownerConfirm(business)), /Press 1/)
  assert.match(JSON.stringify(goodbyeSwml()), /call you back/)
})

test('AI SWML exposes only allowed tools and a fixed fallback', () => {
  const doc = aiSwml({ origin, id, business, canTransfer: true, mode: 'first' })
  const ai = doc.sections.main[1].ai as Record<string, any>
  assert.match(ai.params.static_greeting, /automated receptionist/)
  assert.equal(ai.params.enable_end_call, false)
  assert.equal(ai.params.hard_stop_time, '8m')
  assert.equal(ai.post_prompt_url, signalwireUrl(origin, 'post', id))
  assert.deepEqual(ai.SWAIG.functions.map((f: { function: string }) => f.function), ['save_lead', 'request_callback', 'transfer_to_owner', 'finish_call'])
  assert.equal(ai.SWAIG.defaults.web_hook_url, signalwireUrl(origin, 'tool', id))
  assert.equal(doc.sections.main[2].switch && (doc.sections.main[2].switch as any).case.failed[0].transfer.params.ai_failed, true)
  const noTransfer = aiSwml({ origin, id, business, canTransfer: false, mode: 'after_miss', callerKnown: false })
  const noTransferAi = noTransfer.sections.main[1].ai as Record<string, any>
  assert.equal(noTransferAi.SWAIG.functions.some((f: { function: string }) => f.function === 'transfer_to_owner'), false)
  assert.match(noTransferAi.prompt.text, /Caller ID is unavailable/)
  assert.match(receptionistPrompt(business, true), /Never quote prices/)
  assert.deepEqual(RECEPTIONIST_MODES, ['off', 'first', 'after_miss'])
})

test('structured details are bounded and sticky; post data is never stored as a transcript', () => {
  const details = receptionistDetails({ name: '  Dana  ', job: 'x'.repeat(600), area: 'Bakersfield', callback_phone: '(661) 555-0100', callback_requested: true, urgent: false, ignored: 'x' })
  assert.equal(details.name, 'Dana'); assert.equal(details.job?.length, 500); assert.equal(details.callback_phone, caller)
  assert.deepEqual(Object.keys(details).sort(), ['area', 'callback_phone', 'callback_requested', 'job', 'name', 'urgent'])
  assert.deepEqual(postDetails('{"job":"Leak","urgent":true}'), { job: 'Leak', urgent: true })
  assert.deepEqual(postDetails('A short summary'), { summary: 'A short summary' })
})

test('SMS keywords are exact; ordinary replies do not trigger compliance replies', () => {
  for (const keyword of ['STOP', ' stop. ', 'STOPALL', 'unsubscribe', 'CANCEL', 'END', 'QUIT', 'Stop all', 'opt out', 'OPT-OUT', 'optout', 'revoke']) assert.equal(smsKeyword(keyword), 'stop')
  for (const keyword of ['START', 'unstop']) assert.equal(smsKeyword(keyword), 'start')
  assert.equal(smsKeyword('YES'), null)
  for (const keyword of ['HELP', 'info']) assert.equal(smsKeyword(keyword), 'help')
  assert.equal(smsKeyword('Please stop by tomorrow'), null)
  assert.equal(smsKeyword('What time?'), null)
})

test('custom SMS always carries an opt-out instruction', () => {
  assert.match(signalwireSmsBody('We missed your call.', business), /Reply STOP to opt out/)
  assert.equal(signalwireSmsBody('We missed your call. Reply STOP to opt out.', business), 'We missed your call. Reply STOP to opt out.')
  assert.match(signalwireSmsBody(null, business), /Northgate Electric/)
})

test('SignalWire SMS uses project/token Basic auth and never sends without credentials', async () => {
  const credentials = signalwireCredentials({ SIGNALWIRE_SPACE_URL: 'https://demo.signalwire.com', SIGNALWIRE_PROJECT_ID: 'project', SIGNALWIRE_API_TOKEN: 'token' } as NodeJS.ProcessEnv)
  assert.deepEqual(credentials, { space: 'demo.signalwire.com', project: 'project', token: 'token' })
  assert.equal(signalwireCredentials({ SIGNALWIRE_SPACE_URL: 'https://evil.example', SIGNALWIRE_PROJECT_ID: 'project', SIGNALWIRE_API_TOKEN: 'token' } as NodeJS.ProcessEnv), null)
  let captured: { url: string; init: RequestInit } | undefined
  const fetcher = (async (url: string | URL | Request, init?: RequestInit) => { captured = { url: String(url), init: init! }; return new Response('', { status: 201 }) }) as typeof fetch
  assert.equal(await sendSignalWireSms(tracking, caller, 'Hello', credentials, fetcher), true)
  assert.match(captured!.url, /demo\.signalwire\.com\/api\/laml\/2010-04-01\/Accounts\/project\/Messages$/)
  assert.equal((captured!.init.headers as Record<string, string>).Authorization, `Basic ${Buffer.from('project:token').toString('base64')}`)
  assert.equal((captured!.init.body as URLSearchParams).get('From'), tracking)
  assert.equal(await sendSignalWireSms(tracking, caller, 'Hello', null, fetcher), false)
})

test('one missed call sends one text even when multiple events report it', async () => {
  let count = 0
  const { service } = await setup('off', async () => { count++; return true })
  await service.missed(id, 'no_answer'); await service.missed(id, 'busy'); await service.missed(id, 'voicemail')
  assert.equal(count, 1)
})

test('a human owner answer suppresses SMS; voicemail does not', async () => {
  let count = 0
  const { service } = await setup('after_miss', async () => { count++; return true })
  await service.change(id, { type: 'owner-answered' })
  await service.missed(id, 'no_answer')
  assert.equal(count, 0)
  const another = await setup('after_miss', async () => { count++; return true })
  await another.service.missed(id, 'voicemail')
  assert.equal(count, 1)
})

test('AI-first sends on completion, but not while a handoff is in progress', async () => {
  let count = 0
  const { service } = await setup('first', async () => { count++; return true })
  await service.change(id, { type: 'ai-start' })
  await service.change(id, { type: 'transfer' })
  await service.finished(id, {})
  assert.equal(count, 0)
  await service.missed(id, 'no_answer'); await service.finished(id, {})
  assert.equal(count, 1)
  const another = await setup('first', async () => { count++; return true })
  await another.service.finished(id, {})
  assert.equal(count, 2)
})

test('AI details merge across tool calls and are written to the CRM', async () => {
  const { service, store } = await setup('first')
  await service.change(id, { type: 'ai-start' })
  await service.change(id, { type: 'ai-details', details: { name: 'Dana', job: 'Leak', callback_requested: true } })
  await service.change(id, { type: 'ai-details', details: { area: 'Bakersfield', callback_requested: false } })
  const call = await service.get(id)
  assert.deepEqual(call?.details, { name: 'Dana', job: 'Leak', area: 'Bakersfield', callback_requested: true })
  assert.equal(store.leads.get(id)?.details.job, 'Leak')
})

test('opt-outs and repeat callers suppress automatic texts', async () => {
  let count = 0
  const { service, store } = await setup('off', async () => { count++; return true })
  await service.setOptOut('client-1', caller, true)
  await service.missed(id, 'no_answer')
  assert.equal(count, 0)
  await service.setOptOut('client-1', caller, false)
  await store.start({ id: 'call-2', client: 'client-1', tracking, from: caller, mode: 'off' })
  await service.missed('call-2', 'no_answer')
  assert.equal(count, 1)
  await store.start({ id: 'call-3', client: 'client-1', tracking, from: caller, mode: 'off' })
  await service.missed('call-3', 'no_answer')
  assert.equal(count, 1)
})

test('a late generic connected event cannot override an explicit voicemail miss', () => {
  const missed = state({ missed: true, cause: 'voicemail' })
  assert.deepEqual(transitionCall(missed, { type: 'owner-answered' }), {})
  assert.deepEqual(transitionCall(missed, { type: 'owner-answered', confirmed: true }), { owner_answered: true })
})

test('reads AI answers in the wrapper SignalWire sends them in', () => {
  const details = { name: 'Dana', job: 'Leak', urgent: true }
  const wrapped = { parsed: [details], raw: JSON.stringify(details) }
  assert.deepEqual(toolDetails(wrapped), details)
  assert.deepEqual(postDetails(wrapped), details)
  assert.deepEqual(postDetails({ parsed: [], raw: JSON.stringify(details) }), details)
  assert.deepEqual(postDetails({ parsed: [], raw: 'Caller wants a quote' }), { summary: 'Caller wants a quote' })
  assert.deepEqual(toolDetails({ parsed: [], raw: 'not json' }), {})
  assert.deepEqual(toolDetails({ parsed: [{}], raw: '{}' }), {})
  assert.deepEqual(postDetails({ parsed: [{ name: null, job: 'Leak' }], raw: '' }), { job: 'Leak' })
})

test('only an unaccepted owner leg counts as missed', () => {
  const ended = (extra: object) => ownerLegMissed({ call_state: 'ended', ...extra })
  assert.equal(ended({ end_reason: 'noAnswer' }), true)
  assert.equal(ownerLegMissed({ call_state: 'answered' }), false)
  assert.equal(ended({ end_reason: 'hangup', end_source: 'inbound', answer_time: 1000, end_time: 9000 }), true)
  assert.equal(ended({ end_reason: 'hangup', end_source: 'inbound', answer_time: 1000, end_time: 300_000 }), false)
})

test('reads customer texts, and signatures default to the live site', () => {
  const sms = { type: 'sms', message_id: 'm1', from: caller, to: tracking, body: 'Leak', media: [] }
  assert.deepEqual(inboundText(sms), { id: 'm1', from: caller, to: tracking, text: 'Leak' })
  assert.match(inboundText({ ...sms, body: null, media: [{}] })!.text, /sent a photo/)
  assert.equal(inboundText({ ...sms, type: 'whatsapp' }), null)
  assert.equal(signalwireOrigin({} as NodeJS.ProcessEnv), 'https://www.trademanfortress.site')
  assert.doesNotMatch(aiAnsweredSms(business), /missed/i)
})
