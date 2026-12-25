import localFont from 'next/font/local'
import Link from 'next/link'
import { getPlan } from '@/lib/plans'
import { SCORECARD_URL as SCORECARD } from '@/lib/trials'
import MissedCallDemo from './MissedCallDemo'
import s from './page.module.css'

const body = localFont({
  src: [
    { path: './fonts/barlow-latin-400-normal.woff2', weight: '400' },
    { path: './fonts/barlow-latin-600-normal.woff2', weight: '600' },
  ],
  variable: '--font-body',
})
const display = localFont({
  src: [
    { path: './fonts/barlow-condensed-latin-600-normal.woff2', weight: '600' },
    { path: './fonts/barlow-condensed-latin-700-normal.woff2', weight: '700' },
  ],
  variable: '--font-headline',
})
const hand = localFont({
  src: './fonts/covered-by-your-grace-latin-400-normal.woff2',
  variable: '--font-hand',
})

const COAI = 'https://www.chaoticallyorganizedai.com'
const TEL = 'tel:+16616830228'

const checks = [
  ['Missed calls and follow-up', 'What happens when nobody picks up.'],
  ['Your website and AI search', 'Whether people, Google and AI tools can find you.'],
  ['Your Google listing', 'Whether your name, number and hours match everywhere.'],
  ['A list of leaks to fix', 'In order, with the biggest one first.'],
]

const steps = [
  ['Scorecard', 'Free', 'You see where calls are slipping. Stop here if that’s all you need.'],
  ['Business audit', '$500', 'Optional. A closer look from first search to quote request. The $500 is credited toward any repair work you choose.'],
  ['Trade Fortress', `From $${getPlan('starter').monthly} a month`, 'Your missed-call text and call-back list. We set it up, test it with you and train your crew. Custom work is quoted in writing first.'],
]

const terms = [
  ['Your customer records', 'You own them'],
  ['Your business number', 'Yours. Nothing moves without your approval'],
  ['Custom work you’ve paid for', 'Yours, as written in the agreement'],
  ['Trade Fortress software', 'Paid monthly. Cancel any time'],
]

const sites = [
  ['https://www.tandmbak.com/', 'T&M Hauling', 'Junk removal, Bakersfield'],
  ['https://aspen2homes.com/', 'Aspen II Homes', 'Homebuilder, Tehachapi'],
  ['https://mgsusa.llc/', 'Master Glass Solutions', 'Commercial glazing'],
  ['https://www.bakersfieldcheesesteak.com/', 'Phil’s Cheesesteaks & More', 'Restaurant, Bakersfield'],
]

const questions = [
  ['Can I keep my business number?', 'Usually the first thing we check. It depends on your phone provider and how your calls are routed. No number is moved without your approval.'],
  ['When does the texting turn on?', 'After you approve the wording, the phone carriers approve the messaging, and we’ve tested a missed call with you.'],
  ['What happens when a customer texts back?', 'Plan on calling them. The text tells them you’ll call, and your list shows who to call. The system doesn’t hold a text conversation for you.'],
  ['Does this guarantee more jobs?', 'No, and be careful with anyone who says it does. It makes sure a missed call gets logged and followed up. You still win the job.'],
]

export default function MissedCallPage() {
  return (
    <div className={`${s.page} ${body.variable} ${display.variable} ${hand.variable}`}>
      <a className={s.skip} href="#main">Skip to content</a>
      <header className={s.top}>
        <div className={`${s.wrap} ${s.topRow}`}>
          <Link className={s.brand} href="/">Trade Fortress</Link>
          <a className={s.topCall} href={TEL}>Call (661) 683-0228</a>
        </div>
      </header>

      <main id="main">
        <section className={s.hero}>
          <div className={`${s.wrap} ${s.heroGrid}`}>
            <div className={s.pitch}>
              <h1>You missed the call. You can still get the job.</h1>
              <p className={s.lead}>
                When your hands are full, Trade Fortress texts the caller back and saves the number to
                your call-back list. Start by finding out where calls are slipping.
              </p>
              <p className={s.actions}>
                <a className={s.btn} href={SCORECARD}>Get my free Scorecard</a>
                <a className={s.plain} href={TEL}>Or call Jason</a>
              </p>
              <p className={s.fine}>In writing in 24 to 48 hours. No cost, no obligation.</p>
            </div>
            <MissedCallDemo />
          </div>
        </section>

        <section className={`${s.wrap} ${s.block} ${s.two}`}>
          <div>
            <h2>What’s on your free Scorecard</h2>
            <p>
              Jason checks your business the way a customer would, then writes down what he found.
              It’s yours to keep whether or not you hire us.
            </p>
            <p><a className={`${s.btn} ${s.dark}`} href={SCORECARD}>Get my free Scorecard</a></p>
          </div>
          <ul className={s.checks}>
            {checks.map(([name, text]) => <li key={name}><strong>{name}</strong> {text}</li>)}
          </ul>
        </section>

        <section className={s.quote}>
          <figure className={s.wrap}>
            <blockquote>“The site is fast, finds us on Google, and every missed call gets a text-back.”</blockquote>
            <figcaption>
              Master Glass Solutions, a Chaotically Organized AI client.{' '}
              <a href={`${COAI}/reviews`}>Read the full review</a>
            </figcaption>
          </figure>
        </section>

        <section className={`${s.wrap} ${s.block}`}>
          <h2>How it goes from there</h2>
          <ol className={s.path}>
            {steps.map(([name, price, text], i) => (
              <li key={name}>
                <h3>{i + 1}. {name}</h3>
                <p className={s.price}>{price}</p>
                <p>{text}</p>
              </li>
            ))}
          </ol>
          <p className={s.plans}><Link href="/pricing">Compare Trade Fortress plans</Link></p>
        </section>

        <section className={s.own}>
          <div className={`${s.wrap} ${s.two}`}>
            <div>
              <h2>Know what you own</h2>
              <p>
                Trade Fortress is software you pay for by the month. Your customers, your number and
                your records are yours, whether you stay or go.
              </p>
            </div>
            <table>
              <caption>Who owns what</caption>
              <tbody>
                {terms.map(([name, text]) => (
                  <tr key={name}><th scope="row">{name}</th><td>{text}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className={`${s.wrap} ${s.block} ${s.two}`}>
          <div>
            <h2>You’ll work with Jason, who’s done your kind of work</h2>
            <p>
              Jason Manuel spent 13 years in construction and the trades before he built software. He
              knows what a missed call costs when the crew is already on site. He’ll walk through your
              day, set it up and teach you to run it, in plain English.
            </p>
            <p><a className={s.plain} href="https://calendar.app.google/EPr6vGFuVZ7e7pEa7">Book 30 minutes with Jason</a></p>
          </div>
          <div>
            <h3>Local sites we’ve built</h3>
            <ul className={s.work}>
              {sites.map(([href, name, text]) => <li key={name}><a href={href}>{name}</a> {text}</li>)}
            </ul>
          </div>
        </section>

        <section className={`${s.wrap} ${s.faq}`}>
          <h2>Questions people ask first</h2>
          {questions.map(([q, a]) => (
            <details key={q}><summary>{q}</summary><p>{a}</p></details>
          ))}
        </section>

        <section className={s.last}>
          <div className={s.wrap}>
            <h2>Find out what you’re missing</h2>
            <p>About 60 seconds to ask. Your Scorecard comes back in 24 to 48 hours.</p>
            <p className={s.actions}>
              <a className={`${s.btn} ${s.dark}`} href={SCORECARD}>Get my free Scorecard</a>
              <a className={s.plain} href={TEL}>Call (661) 683-0228</a>
            </p>
          </div>
        </section>
      </main>

      <footer className={`${s.wrap} ${s.foot}`}>
        <p>Trade Fortress is built by Chaotically Organized AI, LLC. Bakersfield, California.</p>
        <p>
          <a href="mailto:chaoticallyorganizedai@gmail.com">Email us</a>
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
          <Link href="/sms-policy">SMS policy</Link>
          <Link href="/signon">Client sign in</Link>
        </p>
      </footer>
    </div>
  )
}
