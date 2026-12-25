import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { TRIALS_OPEN, PRIMARY_CTA } from '../lib/trials.ts'

const source = (name: string) => readFileSync(new URL('../' + name, import.meta.url), 'utf8')

test('trials are paused unless explicitly opened', () => {
  assert.equal(TRIALS_OPEN, false)
  assert.match(PRIMARY_CTA.href, /intake\?pkg=scorecard/)
})

test('signup route refuses before reading the request or touching the database', () => {
  const route = source('app/api/signup/route.ts')
  const handler = route.slice(route.indexOf('export async function POST'))
  const gate = handler.indexOf('if (!TRIALS_OPEN)')
  assert.ok(gate > 0)
  assert.ok(gate < handler.indexOf('request.json()'))
  assert.ok(gate < handler.indexOf('createPasswordUser('))
})

test('public trial links go through the switch', () => {
  for (const file of ['components/PublicNav.tsx', 'components/PublicFooter.tsx', 'app/signon/page.tsx']) {
    assert.doesNotMatch(source(file), /['"]\/start-trial/)
  }
})
