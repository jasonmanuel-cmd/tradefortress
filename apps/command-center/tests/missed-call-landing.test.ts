import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const source = (name: string) =>
  readFileSync(new URL('../app/missed-call-text-back/' + name, import.meta.url), 'utf8')

test('missed-call page leads with the Scorecard, not an unattended trial', () => {
  const page = source('page.tsx')
  assert.match(page, /intake\?pkg=scorecard/)
  assert.doesNotMatch(page, /start-trial/)
})

test('missed-call page makes no unsourced loss or result claims', () => {
  const page = source('page.tsx')
  assert.doesNotMatch(page, /62%|85%|\$8,500|\$850|\$4,500/)
  assert.match(page, /Does this guarantee more jobs\?', 'No/)
})

test('missed-call demo is labelled as an example and shows no customer reply', () => {
  const demo = source('MissedCallDemo.tsx')
  assert.match(demo, /Example with made-up details\. Nothing is sent\./)
  assert.match(demo, /Reply STOP to opt out/)
  assert.doesNotMatch(demo, /fetch\(/)
  assert.match(source('page.tsx'), /doesn’t hold a text conversation/)
})
