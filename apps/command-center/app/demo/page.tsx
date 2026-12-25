import Link from 'next/link'
import { fontVars } from '../missed-call-text-back/fonts'
import page from '../missed-call-text-back/page.module.css'
import { SCORECARD_URL } from '@/lib/trials'
import IntakeDemo from './IntakeDemo'
import s from './demo.module.css'

export default function DemoPage() {
  return (
    <div className={`${page.page} ${fontVars} ${s.screen}`}>
      <a className={page.skip} href="#main">Skip to content</a>
      <header className={page.top}>
        <div className={`${page.wrap} ${page.topRow}`}>
          <Link className={page.brand} href="/">Trade Fortress</Link>
          <a className={page.topCall} href="tel:+16616830228">Call (661) 683-0228</a>
        </div>
      </header>
      <main id="main" className={`${page.wrap} ${s.main}`}>
        <h1>You’re the customer. Text back.</h1>
        <p className={s.intro}>
          The contractor just missed your call. Four short questions keep you talking, then a real
          person takes over.
        </p>
        <IntakeDemo />
        <section className={s.after}>
          <div>
            <h2>Where it stops</h2>
            <ul>
              <li>Four questions at most, then it goes quiet.</li>
              <li>It never gives a price or books a time. Those wait for the owner.</li>
              <li>Every text is written ahead of time, so it can’t make things up.</li>
            </ul>
          </div>
          <p><a className={`${page.btn} ${page.dark}`} href={SCORECARD_URL}>Get my free Scorecard</a></p>
        </section>
      </main>
    </div>
  )
}
