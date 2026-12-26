// Runs owner alerts against real Postgres (in-process) with a pretend mailbox.
import { after, before, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { createDb } from '../lib/db-query.ts'
import type { SendEmailArgs } from '../lib/email.ts'
import { answerIntake, quietIntake, startIntake, type Intake } from '../lib/intake.ts'
import { DAILY_ALERTS, alertEmail, callAlert, callFacts, sendOwnerAlert, textAlert, type AlertKind } from '../lib/owner-alerts.ts'
import { SignalWireReceptionist, postgresSignalWireStore, type SqlPool } from '../lib/signalwire-receptionist.ts'

const pglite = new PGlite()
const query = async (text: string, values?: unknown[]) => ({ rows: (await pglite.query(text, values as any[])).rows as any[] })
const db = createDb((text, values) => query(text, values))
const client = '11111111-1111-1111-1111-111111111111'
const other = '22222222-2222-2222-2222-222222222222'
let inbox: SendEmailArgs[] = []
const mail = async (m: SendEmailArgs) => { inbox.push(m); return true }

let n = 0
async function newLead(owner = client) {
  const { rows } = await query("INSERT INTO lead_logs(client_id,customer_phone,call_status) VALUES ($1,$2,'no_answer') RETURNING id", [owner, `+1661555${1000 + ++n}`])
  return rows[0].id as string
}
const alert = (id: string, kind: AlertKind = 'ready', send: typeof mail | null = mail) =>
  sendOwnerAlert(db, { clientId: client, lead: { id }, kind, facts: { job: 'Water heater leaking' } }, send, 'https://tf.test')
const status = async (id: string) => (await query('SELECT kind, status FROM owner_alerts WHERE lead_id=$1 ORDER BY kind', [id])).rows.map((r) => `${r.kind}:${r.status}`)

before(async () => {
  const dir = new URL('../db/migrations/', import.meta.url)
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) await pglite.exec(readFileSync(new URL(file, dir), 'utf8'))
  await query("INSERT INTO clients(id,business_name,email) VALUES ($1,'Northgate Electric','owner@example.test'),($2,'Other Co','other@example.test')", [client, other])
})
beforeEach(async () => { inbox = []; await query('DELETE FROM owner_alerts'); await query("UPDATE clients SET lead_alerts=true, status='active'") })
after(() => pglite.close())

const start = () => startIntake('Northgate Electric').state
function run(state: Intake, texts: string[]) {
  return texts.map((text) => {
    const next = answerIntake(state, text).state
    const kind = textAlert(state, next)
    state = next
    return kind
  })
}

test('finishing the questions alerts once, on the last answer', () => {
  assert.deepEqual(run(start(), ['Water heater', '93308', 'Today', 'Dana, 5pm', 'thanks']), [null, null, null, 'ready', null])
})
test('asking for a person alerts right away', () => {
  assert.deepEqual(run(start(), ['Water heater', 'just call me']), [null, 'ready'])
})
test('danger alerts once, even with the questions off', () => {
  assert.deepEqual(run(start(), ['I smell gas', 'I smell gas']), ['urgent', null])
  assert.deepEqual(run(quietIntake(start()), ['my sink drips', 'there is smoke now']), [null, 'urgent'])
})
test('STOP and small talk alert nobody', () => {
  assert.deepEqual(run(start(), ['hi', 'STOP', 'hello']), [null, null, null])
})

test('AI calls: urgent goes right away, the rest waits for the call to end', () => {
  const call = { owner_answered: false, ai_finished: false, cause: null, details: { job: 'Panel upgrade' } }
  assert.equal(callAlert(call), null)
  assert.equal(callAlert({ ...call, ai_finished: true }), 'ready')
  assert.equal(callAlert({ ...call, cause: 'ai_failed' }), 'ready')
  assert.equal(callAlert({ ...call, details: { urgent: true } }), 'urgent')
  assert.equal(callAlert({ ...call, ai_finished: true, owner_answered: true, details: { urgent: true } }), null)
  assert.equal(callAlert({ ...call, ai_finished: true, details: { summary: 'Wrong number' } }), null)
})

test('one email per lead, however many times it is reported', async () => {
  const id = await newLead()
  assert.deepEqual((await Promise.all([alert(id), alert(id), alert(id)])).sort(), ['duplicate', 'duplicate', 'sent'])
  assert.equal(inbox.length, 1)
  assert.equal(inbox[0].to, 'owner@example.test')
  assert.match(inbox[0].html, new RegExp(`https://tf.test/crm/leads/${id}`))
  assert.deepEqual(await status(id), ['ready:sent'])
})
test('urgent after ready still goes out; ready after urgent does not', async () => {
  const id = await newLead()
  assert.deepEqual([await alert(id), await alert(id, 'urgent')], ['sent', 'sent'])
  const second = await newLead()
  assert.deepEqual([await alert(second, 'urgent'), await alert(second)], ['sent', 'duplicate'])
})
test('a failed email is tried twice with the same key, then marked failed', async () => {
  const id = await newLead()
  const keys: (string | undefined)[] = []
  assert.equal(await alert(id, 'urgent', async (m) => { keys.push(m.idempotencyKey); return false }), 'failed')
  assert.equal(keys.length, 2)
  assert.ok(keys[0])
  assert.equal(keys[0], keys[1])
  assert.deepEqual(await status(id), ['urgent:failed'])
  assert.equal(await alert(id), 'sent')
})
test('email not connected: recorded honestly, nothing sent', async () => {
  const id = await newLead()
  assert.equal(await alert(id, 'ready', null), 'not_configured')
  assert.deepEqual(await status(id), ['ready:not_configured'])
})
test('switched off, suspended, or another business: nothing sent', async () => {
  await query('UPDATE clients SET lead_alerts=false WHERE id=$1', [client])
  assert.equal(await alert(await newLead()), 'off')
  await query("UPDATE clients SET lead_alerts=true, status='suspended' WHERE id=$1", [client])
  assert.equal(await alert(await newLead()), 'off')
  await query("UPDATE clients SET status='active'")
  assert.equal(await alert(await newLead(other)), 'no-lead')
  assert.equal(inbox.length, 0)
})
test('a flood stops at the daily limit', async () => {
  for (let i = 0; i < DAILY_ALERTS; i++) assert.equal(await alert(await newLead()), 'sent')
  const id = await newLead()
  assert.equal(await alert(id, 'urgent'), 'skipped_limit')
  assert.equal(inbox.length, DAILY_ALERTS)
})

test('customer words cannot add markup or extra subject lines', () => {
  const mail = alertEmail({ kind: 'urgent', phone: '+16615550101', leadUrl: 'https://tf.test/x', settingsUrl: 'https://tf.test/s',
    facts: { job: 'Leak\r\nBcc: x@example.test', extra: ['<img src=x onerror=alert(1)>'] } })
  assert.doesNotMatch(mail.subject, /[\r\n]/)
  assert.doesNotMatch(mail.html, /<img/)
  assert.match(mail.html, /tel:\+16615550101/)
  assert.doesNotMatch(alertEmail({ kind: 'ready', phone: 'anonymous', leadUrl: '', settingsUrl: '', facts: {} }).html, /tel:/)
})

test('an AI call reports urgent during the call, then nothing more', async () => {
  const pool: SqlPool = { query, connect: async () => ({ query, release() {} }) }
  // As on the live site, emails wait until the webhook is done.
  const jobs: (() => Promise<string>)[] = []
  const runJobs = async () => { const out: string[] = []; for (const job of jobs.splice(0)) out.push(await job()); return out }
  const service = new SignalWireReceptionist(postgresSignalWireStore(pool), async () => true, {
    alert: (call, kind) => { jobs.push(() => sendOwnerAlert(db, { clientId: call.client_id, lead: { eventId: `signalwire:${call.call_id}` }, kind, facts: callFacts(call.details) }, mail, 'https://tf.test')) },
  })
  const id = 'alert-call'
  await service.start({ id, client, tracking: '+16615550199', from: '+16615550999', mode: 'first' })
  await service.change(id, { type: 'ai-start' })
  await service.change(id, { type: 'ai-details', details: { name: 'Dana', job: 'Sparks from panel', urgent: true } })
  assert.deepEqual(await runJobs(), ['sent'])
  await service.finished(id, { summary: 'Sparks' })
  assert.deepEqual(await runJobs(), ['duplicate'])
  assert.equal(inbox.length, 1)
  assert.match(inbox[0].subject, /^URGENT lead: .*Sparks from panel$/)
})
