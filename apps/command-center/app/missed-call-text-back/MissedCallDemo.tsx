'use client'

import { useState } from 'react'
import s from './page.module.css'

// Mirrors what the product does today: one text goes out, the caller is saved
// as a lead, and the owner calls back. Customer replies are not read by the
// webhook, so this must not show a text conversation filling in the details.
const STEPS = [
  { button: 'Send the text back', news: 'Missed call at 4:15 PM. No voicemail.' },
  { button: 'See it on your list', news: 'One text sent to the caller.' },
  { button: 'Call them back', news: 'Caller saved to your list as New.' },
  { button: 'Start over', news: 'You called back and wrote down the job. Status is now Called Back.' },
]
const LAST = STEPS.length - 1

export default function MissedCallDemo() {
  // The finished example is what renders on the server, so it still makes
  // sense without JavaScript.
  const [step, setStep] = useState(LAST)
  const [touched, setTouched] = useState(false)
  const called = step === LAST
  const pen = called && touched ? s.write : undefined

  function next() {
    setTouched(true)
    setStep((step + 1) % STEPS.length)
  }

  return (
    <div className={s.demo} role="group" aria-label="Missed-call example with made-up details">
      <div className={s.slip}>
        <h2>While you were out</h2>
        <dl>
          <div><dt>Time</dt><dd>4:15 PM</dd></div>
          <div><dt>Phone</dt><dd>(661) 555-0142</dd></div>
          <div><dt>Name</dt><dd className={pen}>{called ? 'Dana' : ''}</dd></div>
          <div><dt>Area</dt><dd className={pen}>{called ? '93308' : ''}</dd></div>
          <div className={s.wide}>
            <dt>Message</dt>
            <dd className={pen}>{called ? 'Water heater leaking' : 'No voicemail'}</dd>
          </div>
        </dl>
      </div>
      <div className={s.thread}>
        {step === 0 && <p className={s.wait}>A customer just called. You were on a ladder.</p>}
        {step >= 1 && (
          <p className={s.bubble}>
            Sorry we missed your call, we’re on a job. We’ll call you back today. Reply STOP to opt out.
          </p>
        )}
        {step >= 2 && (
          <div className={s.card}>
            <p><strong>(661) 555-0142</strong> Missed 4:15 PM, text sent</p>
            <span className={s.status}>{called ? 'Called Back' : 'New'}</span>
          </div>
        )}
        <button type="button" onClick={next}>{touched ? STEPS[step].button : 'Play the example'}</button>
        <p className={s.note}>Example with made-up details. Nothing is sent.</p>
        <p className={s.sr} role="status">{touched ? STEPS[step].news : ''}</p>
      </div>
    </div>
  )
}
