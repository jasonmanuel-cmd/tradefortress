'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { QUESTIONS, answerIntake, startIntake, type Intake } from '@/lib/intake'
import page from '../missed-call-text-back/page.module.css'
import s from './demo.module.css'

type Line = { from: 'us' | 'customer' | 'note'; text: string }

const SAMPLE = 'Miller Electric'
const IDEAS = [
  ['Half my outlets are dead', 'How much do you charge?', 'The panel is sparking'],
  ['Oildale, 93308', 'Do you work weekends?', 'Can I talk to a person'],
  ['Today if you can', 'Sometime next week', 'STOP'],
  ['Dana, any time after 3', 'Mike, mornings are best'],
]

const opening = (name: string) => {
  const { state, reply } = startIntake(name)
  return { state, lines: [{ from: 'us', text: reply }] as Line[] }
}

function statusOf(state: Intake) {
  if (state.status === 'stopped') return 'Opted out. Do not text.'
  if (state.urgent) return 'Urgent. Call now.'
  if (state.status === 'done') return 'Ready for you to call'
  return `Question ${state.step + 1} of ${QUESTIONS.length}`
}

export default function IntakeDemo() {
  const [name, setName] = useState(SAMPLE)
  const [chat, setChat] = useState(() => opening(SAMPLE))
  const [draft, setDraft] = useState('')
  const log = useRef<HTMLDivElement>(null)
  const { state, lines } = chat
  const started = lines.length > 1

  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [lines])

  function send(text: string) {
    const message = text.trim()
    if (!message || state.status === 'stopped') return
    const result = answerIntake(state, message)
    const added: Line[] = [{ from: 'customer', text: message }]
    if (result.reply) added.push({ from: 'us', text: result.reply })
    else if (result.state.status === 'stopped') added.push({ from: 'note', text: 'Opted out. No more texts go to this customer.' })
    else added.push({ from: 'note', text: 'Saved for the owner. No automatic reply.' })
    setChat({ state: result.state, lines: [...lines, ...added] })
    setDraft('')
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    send(draft)
  }

  function restart() {
    setChat(opening(name))
    setDraft('')
  }

  const ideas = state.status === 'asking' ? IDEAS[state.step] : []
  const { answers } = state

  return (
    <div className={s.demo}>
      <p className={s.name}>
        <label htmlFor="business">Put your business name in it</label>
        <input
          id="business"
          value={name}
          maxLength={40}
          autoComplete="organization"
          onChange={(e) => {
            setName(e.target.value)
            if (!started) setChat(opening(e.target.value))
          }}
        />
        {started && <button type="button" onClick={restart}>Start over</button>}
      </p>

      <section className={s.phone} aria-label="Customer’s phone">
        <h2>Customer’s phone</h2>
        <div className={s.log} ref={log} role="log" aria-label="Text messages" tabIndex={0}>
          {lines.map((line, i) => (
            <p key={i} className={s[line.from]}>
              {line.from !== 'note' && <span className={page.sr}>{line.from === 'us' ? 'Business: ' : 'You: '}</span>}
              {line.text}
            </p>
          ))}
        </div>
        {ideas.length > 0 && (
          <div className={s.ideas} role="group" aria-label="Tap a reply">
            {ideas.map((idea) => <button key={idea} type="button" onClick={() => send(idea)}>{idea}</button>)}
          </div>
        )}
        {state.status === 'stopped' ? (
          <p className={s.ended}>This conversation is over.</p>
        ) : (
          <form className={s.write} onSubmit={submit}>
            <label className={page.sr} htmlFor="reply">Your reply</label>
            <input id="reply" value={draft} maxLength={300} autoComplete="off" placeholder="Type anything" onChange={(e) => setDraft(e.target.value)} />
            <button type="submit">Send</button>
          </form>
        )}
      </section>

      <section className={s.owner} aria-label="What the owner sees">
        <div className={page.slip}>
          <h2>While you were out</h2>
          <dl>
            <div><dt>Time</dt><dd>4:15 PM</dd></div>
            <div><dt>Phone</dt><dd>(661) 555-0142</dd></div>
            <Row label="Needs" value={answers.job} />
            <Row label="Where" value={answers.area} />
            <Row label="How soon" value={answers.when} />
            <Row label="Name, time" value={answers.contact} />
            {state.forOwner.length > 0 && <Row label="Also said" value={state.forOwner.slice(-3).join(' / ')} />}
          </dl>
        </div>
        <p className={`${s.status} ${state.urgent ? s.urgent : ''}`} role="status">{statusOf(state)}</p>
      </section>

      <p className={s.label}>
        Preview with a made-up customer. Nothing is sent or saved, and this feature isn’t switched on for customers yet.
      </p>
    </div>
  )
}

function Row({ label, value }: { label: string; value?: string }) {
  return (
    <div className={page.wide}>
      <dt>{label}</dt>
      <dd key={value} className={value ? page.write : undefined}>{value ?? ''}</dd>
    </div>
  )
}
