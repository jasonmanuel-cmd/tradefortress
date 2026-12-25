// Runs the SignalWire store against real Postgres (in-process), because an
// in-memory stand-in cannot catch a query the database refuses.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { SignalWireReceptionist, postgresSignalWireStore, type SqlPool, type TextThread } from '../lib/signalwire-receptionist.ts'

const db = new PGlite()
const client = '11111111-1111-1111-1111-111111111111'
const tracking = '+16615550199'
const dir = new URL('../db/migrations/', import.meta.url)

// One connection, so transactions wait their turn.
let turn = Promise.resolve()
const query = async (text: string, values?: unknown[]) => ({ rows: (await db.query(text, values as any[])).rows as any[] })
async function lock() {
  let release!: () => void
  const mine = turn
  turn = new Promise<void>((done) => { release = done })
  await mine
  return release
}
const pool: SqlPool = {
  async query(text, values) { const release = await lock(); try { return await query(text, values) } finally { release() } },
  async connect() { const release = await lock(); return { query, release } },
}

let sent: string[] = []
const service = (thread?: TextThread) =>
  new SignalWireReceptionist(postgresSignalWireStore(pool), async (_from, _to, text) => { sent.push(text); return true }, { thread })
const lead = async (id: string) => (await query('SELECT * FROM lead_logs WHERE telnyx_event_id=$1', [`signalwire:${id}`])).rows[0]
let n = 0
async function call(mode: 'off' | 'first' | 'after_miss' = 'off', from = `+1661555${String(1000 + ++n)}`) {
  const id = `call-${++n}`
  sent = []
  await service().start({ id, client, tracking, from, mode })
  return { id, from }
}

before(async () => {
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) await db.exec(readFileSync(new URL(file, dir), 'utf8'))
  await query("INSERT INTO clients(id,business_name,email) VALUES ($1,'Northgate Electric','owner@example.test')", [client])
  await query("INSERT INTO telephony_config(client_id,provisioned_phone_number,forwarding_phone_number) VALUES ($1,$2,'+16615550777')", [client, tracking])
})
after(() => db.close())

test('a missed call saves one lead and sends one text, however many events report it', async () => {
  const { id } = await call()
  await Promise.all(['no_answer', 'busy', 'voicemail'].map((cause) => service().missed(id, cause)))
  assert.equal(sent.length, 1)
  assert.match(sent[0], /Sorry we missed your call/)
  const row = await lead(id)
  assert.equal(row.sms_sent_status, 'sent')
  assert.equal(row.status, 'new')
})

test('two calls at once from one person send one text', async () => {
  const one = await call()
  const two = await call('off', one.from)
  await Promise.all([one, two].map((c) => service().missed(c.id, 'no_answer')))
  assert.equal(sent.length, 1)
})

test('an answered call sends nothing and leaves no lead', async () => {
  const { id } = await call()
  await service().change(id, { type: 'owner-answered', confirmed: true })
  await service().missed(id, 'no_answer')
  assert.equal(sent.length, 0)
  assert.equal(await lead(id), undefined)
})

test('AI details reach the lead, and the text does not say we missed them', async () => {
  const { id } = await call('first')
  await service().change(id, { type: 'ai-start' })
  await service().change(id, { type: 'ai-details', details: { name: 'Dana', job: 'Leak' } })
  await service().finished(id, { area: '93308' })
  const row = await lead(id)
  assert.equal(row.contact_name, 'Dana')
  assert.deepEqual(row.ai_details, { name: 'Dana', job: 'Leak', area: '93308' })
  assert.equal(sent.length, 1)
  assert.doesNotMatch(sent[0], /missed/i)
  assert.match(sent[0], /Reply STOP/)
})

test('a send that died with its server is retried once, and a live one is not', async () => {
  const { id } = await call()
  await service().change(id, { type: 'missed', cause: 'no_answer' })
  const claimed = (ago: string) => query(`UPDATE receptionist_calls SET sms_status='sending', sms_claimed_at=now()-interval '${ago}' WHERE call_id=$1`, [id])
  await claimed('10 seconds')
  await service().missed(id, 'no_answer')
  assert.equal(sent.length, 0)
  await claimed('5 minutes')
  await service().missed(id, 'no_answer')
  await service().missed(id, 'no_answer')
  assert.equal(sent.length, 1)
})

test('an old unfinished send does not block the next call', async () => {
  const first = await call()
  await service().change(first.id, { type: 'missed', cause: 'no_answer' })
  await query("UPDATE lead_logs SET sms_sent_status='sending', updated_at=now()-interval '5 minutes' WHERE telnyx_event_id=$1", [`signalwire:${first.id}`])
  const next = await call('off', first.from)
  await service().missed(next.id, 'no_answer')
  assert.equal(sent.length, 1)
})

test('opt-outs hold, including one made with another carrier', async () => {
  const mine = await call()
  await service().setOptOut(client, mine.from, true)
  await service().missed(mine.id, 'no_answer')
  const other = await call()
  await query("INSERT INTO text_conversations(client_id,tracking_number,customer_phone,state) VALUES ($1,$2,$3,'{\"status\":\"stopped\"}')", [client, tracking, other.from])
  await service().missed(other.id, 'no_answer')
  assert.equal(sent.length, 0)
  assert.equal((await lead(mine.id)).sms_sent_status, 'skipped_opted_out')
  assert.equal((await lead(other.id)).sms_sent_status, 'skipped_opted_out')
})

test('stops at four texts in 30 days', async () => {
  const { id, from } = await call()
  for (let i = 0; i < 4; i++) await query("INSERT INTO lead_logs(client_id,customer_phone,call_status,sms_sent_status,timestamp) VALUES ($1,$2,'no_answer','sent',now()-interval '2 days')", [client, from])
  await service().missed(id, 'no_answer')
  assert.equal(sent.length, 0)
  assert.equal((await lead(id)).sms_sent_status, 'skipped_limit')
})

test('the text still goes out when its conversation cannot be saved', async () => {
  const { id } = await call()
  await service(async () => { throw new Error('down') }).missed(id, 'no_answer')
  assert.equal(sent.length, 1)
})
