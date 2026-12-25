import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MAX_TEXTS, QUESTIONS, answerIntake, startIntake, type Intake } from '../lib/intake.ts'

function run(...texts: string[]) {
  const first = startIntake('Miller Electric')
  let state: Intake = first.state
  const sent = [first.reply]
  for (const t of texts) {
    const r = answerIntake(state, t)
    state = r.state
    if (r.reply) sent.push(r.reply)
  }
  return { state, sent }
}

test('four answers fill the slip, then the owner takes over', () => {
  const { state, sent } = run('Water heater is leaking', 'Oildale 93308', 'Today if possible', 'Dana, after 3')
  assert.equal(QUESTIONS.length, 4)
  assert.equal(state.status, 'done')
  assert.deepEqual(state.answers, { job: 'Water heater is leaking', area: 'Oildale 93308', when: 'Today if possible', contact: 'Dana, after 3' })
  assert.equal(sent.length, 5)
  assert.match(sent[0], /Miller Electric.*Reply STOP to opt out/)
})

test('goes quiet after the handoff but keeps what the customer adds', () => {
  const { state, sent } = run('Leak', '93308', 'Today', 'Dana', 'Gate code is 1234', 'hello?')
  assert.equal(sent.length, 5)
  assert.deepEqual(state.forOwner, ['Gate code is 1234', 'hello?'])
})

test('never quotes a price: saves the question and carries on', () => {
  const { state, sent } = run('How much for a new water heater?', 'Do you charge for estimates?', '93308', 'What are your hours?', 'Dana')
  assert.equal(state.answers.job, 'How much for a new water heater?')
  assert.equal(state.answers.area, '93308')
  assert.equal(state.answers.when, undefined)
  assert.equal(state.forOwner.length, 3)
  assert.doesNotMatch(sent.join(' '), /\$|\d/)
})

test('no customer can make it send more than the limit', () => {
  for (const line of ['why?', 'ok', 'how much?', 'smell gas', 'call me', 'no?', 'x'.repeat(5000)]) {
    assert.ok(run(...Array(40).fill(line)).sent.length <= MAX_TEXTS, line)
  }
})

test('STOP ends it for good, at any point, with no reply from us', () => {
  for (const word of ['STOP', ' stop. ', 'Unsubscribe', 'cancel']) {
    const { state, sent } = run('Leak', word, 'hello')
    assert.equal(state.status, 'stopped')
    assert.equal(sent.length, 2)
  }
  assert.equal(run('Water will not stop running').state.status, 'asking')
})

test('danger skips the questions and flags the owner', () => {
  for (const line of ['I smell gas', 'the panel is sparking', 'theres smoke in the attic']) {
    const { state, sent } = run(line)
    assert.equal(state.urgent, true, line)
    assert.equal(state.status, 'done')
    assert.match(sent[1], /call 911/)
  }
  assert.equal(run('Leak', '93308', 'Today', 'Dana', 'now I smell gas').state.urgent, true)
  for (const line of ['install a smoke detector', 'fire alarm wiring', 'gas fireplace not lighting']) {
    assert.equal(run(line).state.urgent, false, line)
  }
})

test('asking for a person ends the questions, but "call me after 5" is an answer', () => {
  const early = run('Can I talk to a real person')
  assert.equal(early.state.status, 'done')
  assert.equal(early.sent.length, 2)
  assert.equal(run('Leak', '93308', 'Today', 'Dana, call me after 5').state.answers.contact, 'Dana, call me after 5')
})

test('stays quiet on words the carrier answers', () => {
  for (const word of ['HELP', 'info', 'START', 'unstop']) {
    const { state, sent } = run(word)
    assert.equal(sent.length, 1, word)
    assert.equal(state.status, 'asking')
    assert.deepEqual(state.answers, {})
  }
  assert.equal(run('Leak', 'STOP', 'START', 'hello').sent.length, 2)
  assert.equal(run('Leak', 'STOP', 'START').state.status, 'done')
})

test('"hi" or "who is this" is not saved as the job', () => {
  for (const line of ['Hi', 'who is this?', "who's this", 'Yes']) {
    const { state, sent } = run(line, 'Panel upgrade')
    assert.equal(state.answers.job, 'Panel upgrade', line)
    assert.match(sent[1], /This is Miller Electric/)
  }
})

test('every text uses plain characters, so carriers bill it as one', () => {
  for (const line of ['Leak', 'how much?', 'hi', 'smell gas', 'call me']) {
    for (const sms of run(line, 'how much?', '93308', 'Today', 'Dana').sent) {
      assert.match(sms, /^[\x20-\x7e]+$/)
      assert.ok(sms.length <= 160, sms)
    }
  }
})
