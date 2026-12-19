import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createDb, ident } from '../lib/db-query.ts'

const db = createDb(null)

test('select with filters, order and limit binds every value', () => {
  const q = db.from('lead_logs').select('id, caller_number').eq('client_id', 'c1').gte('created_at', '2026-01-01').order('created_at', { ascending: false }).limit(5)
  const built = q.build()
  assert.equal(
    built.text,
    'SELECT t."id", t."caller_number" FROM "lead_logs" t WHERE "client_id" = $1 AND "created_at" >= $2 ORDER BY t."created_at" DESC LIMIT 5',
  )
  assert.deepEqual(built.values, ['c1', '2026-01-01'])
})

test('head count becomes a count query', () => {
  const built = db.from('clients').select('*', { count: 'exact', head: true }).eq('status', 'active').build()
  assert.equal(built.kind, 'count')
  assert.match(built.text, /^SELECT count\(\*\)::int AS count FROM "clients" t WHERE "status" = \$1$/)
})

test('an embed reads the parent row through its foreign key', () => {
  const built = db.from('lead_logs').select('id, clients(business_name)').build()
  assert.match(built.text, /json_build_object\('business_name', r\."business_name"\)/)
  assert.match(built.text, /FROM "clients" r WHERE r\.id = t\."client_id"\) AS "clients"/)
})

test('insert serialises objects and returns the asked-for columns', () => {
  const built = db.from('billing_events').insert({ event_id: 'e1', payload: { a: 1 } }).select('id').build()
  assert.equal(built.text, 'INSERT INTO "billing_events" ("event_id", "payload") VALUES ($1, $2) RETURNING "id"')
  assert.deepEqual(built.values, ['e1', '{"a":1}'])
})

test('eq null becomes IS NULL', () => {
  const built = db.from('clients').update({ status: 'active' }).eq('stripe_customer_id', null).build()
  assert.equal(built.text, 'UPDATE "clients" SET "status" = $1 WHERE "stripe_customer_id" IS NULL')
})

test('bad identifiers are refused', () => {
  assert.throws(() => ident('clients; drop table x'))
  assert.throws(() => db.from('Clients').select('*').build())
})

test('update or delete without a filter is refused, never run', async () => {
  let ran = false
  const live = createDb(async () => {
    ran = true
    return { rows: [] }
  })
  const res = await live.from('clients').delete()
  assert.ok(res.error)
  assert.equal(ran, false)
})

test('single returns the row, maybeSingle tolerates none', async () => {
  const one = createDb(async () => ({ rows: [{ id: 'a' }] }))
  assert.deepEqual((await one.from('clients').select('id').eq('id', 'a').single()).data, { id: 'a' })
  const none = createDb(async () => ({ rows: [] }))
  const maybe = await none.from('clients').select('id').eq('id', 'a').maybeSingle()
  assert.equal(maybe.data, null)
  assert.equal(maybe.error, null)
  const strict = await none.from('clients').select('id').eq('id', 'a').single()
  assert.equal(strict.error?.code, 'PGRST116')
})
