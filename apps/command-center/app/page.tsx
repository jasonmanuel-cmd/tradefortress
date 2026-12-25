import type { Metadata } from 'next'
import Link from 'next/link'
import { SiteLogo } from '@/components/PublicNav'
import { PUBLIC_SITE_URL } from '@/lib/site'

const C = { ink: '#102A43', muted: '#52667A', blue: '#173F6B', gold: '#946200', green: '#286E5E', paper: '#F7F3E8', border: '#D8E2E8' }
const description = 'Organize open contractor estimates, customer follow-up and job opportunities. A hands-on workflow reset from a tradesman turned software builder in Bakersfield.'
export const metadata: Metadata = {
  title: { absolute: 'Contractor Estimate Follow-Up & Office Organization | Trade Fortress' },
  description,
  alternates: { canonical: PUBLIC_SITE_URL + '/' },
}
const CONTACT = 'mailto:chaoticallyorganizedai@gmail.com?subject=Trade%20Fortress%20%E2%80%94%20Estimate%20Recovery%20Sprint'
const rows = [
  { job: 'Kitchen floor replacement', amount: '$3,200', status: 'Estimate sent', action: 'Follow up Thursday', color: '#F3D18B' },
  { job: 'Entryway tile repair', amount: '$950', status: 'Customer replied', action: 'Confirm site visit', color: '#AEDDD2' },
  { job: 'Commercial vinyl flooring', amount: '$5,800', status: 'Awaiting decision', action: 'Check next week', color: '#B7D6EE' },
]
const steps = [
  ['01', 'Find the open opportunities', 'Review your existing estimates and inquiries. Identify who needs a reply and which jobs are still worth pursuing.'],
  ['02', 'Put follow-up in order', 'Create a clear list with customer, estimate, status, next action and owner. Agree on follow-up messages before anything goes out.'],
  ['03', 'Keep the process working', 'Train your team, leave you with a usable tracker and document what changed. Measure responses and booked work instead of guessing.'],
]
const questions = [
  ['How do I organize estimates for my contracting business?', 'Start with a single list of open estimates, amounts, statuses and next actions. Review it on a regular schedule and close or update stale opportunities. COAI can help set up that process and teach your team.'],
  ['Do I have to switch my existing CRM or buy another subscription?', 'No. We start with the tools you already use. Trade Fortress provides a sample view of the workflow; live integrations and any third-party costs are agreed separately.'],
  ['Who is this designed for?', 'Owner-operated flooring, plumbing, electrical, roofing, HVAC and other trade businesses where estimates and customer follow-up compete with the work in the field.'],
  ['Will COAI contact my customers without asking?', 'No. We agree on the workflow, messages and permitted contact methods with you first. Customer information stays under your control.'],
  ['Do I own what you build?', 'You retain your customer data. Custom deliverables and handoff rights are defined in the agreed scope. Third-party tools and reusable COAI software remain subject to their own terms.'],
  ['Does this guarantee more jobs?', 'No guaranteed bookings or revenue. The goal is to see every open opportunity, follow up consistently, and measure actual responses and outcomes.'],
]
const structured = {
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'WebSite', '@id': PUBLIC_SITE_URL + '/#website', name: 'Trade Fortress', url: PUBLIC_SITE_URL + '/' },
    { '@type': 'Service', '@id': PUBLIC_SITE_URL + '/#estimate-recovery', name: 'Estimate Recovery Sprint', serviceType: 'Contractor workflow and estimate follow-up implementation', description, url: PUBLIC_SITE_URL + '/', provider: { '@type': 'Organization', name: 'Chaotically Organized AI, LLC', url: 'https://www.chaoticallyorganizedai.com/', telephone: '+1-661-683-0228', email: 'chaoticallyorganizedai@gmail.com' }, areaServed: { '@type': 'City', name: 'Bakersfield, California' }, audience: { '@type': 'BusinessAudience', audienceType: 'Small trade and construction businesses' } },
    { '@type': 'FAQPage', '@id': PUBLIC_SITE_URL + '/#faq', mainEntity: questions.map(([name, text]) => ({ '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text } })) },
  ],
}

export default function HomePage() {
  return (
    <div className="trade-home min-h-screen" style={{ color: C.ink, background: C.paper }}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structured).replace(/</g, '\\u003c') }} />
      <a href="#main-content" className="skip-link">Skip to main content</a>
      <nav className="sticky top-0 z-50 border-b bg-[#F7F3E8]/95 backdrop-blur" aria-label="Primary navigation" style={{ borderColor: C.border }}>
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-8">
          <Link href="/" className="flex min-w-0 items-center gap-2"><span className="shrink-0 rounded-xl bg-white p-1"><SiteLogo size={42} /></span><span><b className="font-display block text-lg leading-none sm:text-2xl">Trade Fortress</b><small className="text-[10px] uppercase tracking-wider" style={{ color: C.gold }}>Built for the trades</small></span></Link>
          <div className="hidden gap-6 text-sm font-bold md:flex"><a href="#system">The sprint</a><a href="#workflow">How it works</a><Link href="/missed-call-text-back">Missed calls</Link><a href="#faq">FAQ</a></div>
          <a href="#contact" className="shrink-0 rounded-xl px-3 py-3 text-xs font-bold text-white sm:px-5 sm:text-sm" style={{ background: C.blue }}>Talk to Jay</a>
        </div>
      </nav>
      <main id="main-content" tabIndex={-1}>
        <header className="mx-auto grid max-w-7xl grid-cols-1 gap-10 px-5 pb-14 pt-14 sm:px-10 lg:grid-cols-[1fr_0.9fr] lg:items-center lg:py-24">
          <section>
            <p className="mb-5 inline-block max-w-full rounded-2xl bg-[#FFF0C9] px-4 py-2 text-xs font-black uppercase tracking-widest" style={{ color: C.gold }}>Contractor estimate follow-up &amp; office organization</p>
            <h1 className="font-display text-4xl font-black leading-[1.03] tracking-tight sm:text-6xl lg:text-7xl">Stop letting good estimates go cold.</h1>
            <p className="mt-5 max-w-xl text-lg leading-relaxed sm:text-xl" style={{ color: C.muted }}>You did the measure, wrote the quote and sent it. Then another job got in the way. We help trade businesses organize open estimates, follow up with the right customers and keep the next action clear.</p>
            <div className="mt-7 flex flex-col gap-3 sm:flex-row">
              <a href="#contact" className="rounded-xl px-6 py-4 text-center font-black text-white" style={{ background: C.blue }}>Discuss your open estimates</a>
              <a href="#demo" className="rounded-xl border px-6 py-4 text-center font-black" style={{ borderColor: C.border }}>See a sample board</a>
            </div>
            <p className="mt-4 text-sm font-bold" style={{ color: C.green }}>Hands-on setup · Your existing tools first · No forced subscription</p>
          </section>
          <section id="demo" className="min-w-0 scroll-mt-24 rounded-3xl p-5 shadow-2xl sm:p-7" style={{ background: C.blue, color: 'white' }} aria-label="Illustrative estimate follow-up board">
            <div className="mb-5 flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-widest text-blue-200">Example estimate board</p><h2 className="font-display mt-2 text-3xl font-bold">$9,950 in open quotes</h2></div><span className="rounded-full bg-[#FFF0C9] px-3 py-1 text-xs font-bold text-[#704600]">Sample data</span></div>
            <div className="grid gap-3">{rows.map(row => <article key={row.job} className="rounded-2xl border border-white/20 bg-white/10 p-4"><div className="flex flex-wrap items-start justify-between gap-2"><h3 className="font-bold">{row.job}</h3><b>{row.amount}</b></div><div className="mt-3 flex flex-wrap items-center gap-2 text-sm"><span className="rounded-full px-3 py-1 text-xs font-bold" style={{ background: row.color, color: C.ink }}>{row.status}</span><span className="text-blue-100">{row.action}</span></div></article>)}</div>
            <p className="mt-4 text-xs leading-relaxed text-blue-100">Illustrative only. No actual customer data, live dashboard access or revenue claim.</p>
          </section>
        </header>
        <section id="trades" className="border-y bg-white px-5 py-8" style={{ borderColor: C.border }}><div className="mx-auto max-w-6xl text-center"><p className="text-xs font-black uppercase tracking-widest" style={{ color: C.blue }}>Built for people who work in the field</p><div className="mt-4 flex flex-wrap justify-center gap-2">{['Flooring', 'Plumbing', 'Electrical', 'Roofing', 'HVAC', 'General contractors', 'Other trade businesses'].map(trade => <span key={trade} className="rounded-full bg-[#EEF5FA] px-4 py-2 text-sm font-bold">{trade}</span>)}</div></div></section>
        <section id="system" className="mx-auto max-w-7xl scroll-mt-24 px-5 py-16 sm:px-10">
          <div className="grid gap-8 rounded-3xl border bg-white p-7 shadow-sm md:grid-cols-[1fr_1fr] md:p-10" style={{ borderColor: C.border }}>
            <div><p className="text-xs font-black uppercase tracking-widest" style={{ color: C.green }}>Start with one problem</p><h2 className="font-display mt-3 text-4xl font-black sm:text-5xl">The Estimate Recovery Sprint</h2><p className="mt-5 text-lg leading-relaxed" style={{ color: C.muted }}>A focused, paid implementation service from COAI. We start with the work you already have on the table rather than selling you more leads or another complicated platform. Scope, price and timing are agreed before work begins.</p><a href="#contact" className="mt-6 inline-flex rounded-xl bg-[#173F6B] px-5 py-3 font-bold text-white">Ask if the sprint fits</a></div>
            <ul className="grid content-center gap-4 text-base">{['Review up to 25 existing open estimates in the pilot scope.', 'Prioritize follow-up and set clear next actions.', 'Prepare owner-approved outreach, with no automatic sending by default.', 'Leave a usable tracker, handoff notes and training.', 'Track actual replies, quotes booked and outstanding opportunities.'].map(item => <li key={item} className="flex gap-3 rounded-xl bg-[#F2F6F7] p-4"><span aria-hidden="true" className="font-black text-[#286E5E]">✓</span>{item}</li>)}</ul>
          </div>
        </section>
        <section id="workflow" className="scroll-mt-24 bg-[#EAF2F7] px-5 py-16 sm:px-10"><div className="mx-auto max-w-7xl"><h2 className="font-display text-4xl font-black">Three steps. One clear next action.</h2><p className="mt-3 max-w-2xl" style={{ color: C.muted }}>No technical jargon and no new tool just for the sake of it.</p><div className="mt-8 grid gap-4 md:grid-cols-3">{steps.map(([n,title,body]) => <article key={n} className="rounded-3xl bg-white p-6"><p className="font-display text-3xl font-black" style={{ color: C.gold }}>{n}</p><h3 className="font-display mt-4 text-2xl font-black">{title}</h3><p className="mt-3 leading-relaxed" style={{ color: C.muted }}>{body}</p></article>)}</div></div></section>
        <section id="missed-calls" className="mx-auto max-w-7xl scroll-mt-24 px-5 pt-16 sm:px-10"><div className="grid items-center gap-6 rounded-3xl border bg-white p-7 shadow-sm md:grid-cols-[1.4fr_auto] md:p-10" style={{ borderColor: C.border }}><div><h2 className="font-display text-3xl font-black sm:text-4xl">Missing calls while you&apos;re on the job?</h2><p className="mt-3 max-w-2xl text-lg leading-relaxed" style={{ color: C.muted }}>See how missed-call text-back works, then get a free Scorecard that shows where your calls are slipping away.</p></div><Link href="/missed-call-text-back" className="rounded-xl px-6 py-4 text-center font-black text-white" style={{ background: C.blue }}>See how it works</Link></div></section>
        <section className="mx-auto grid max-w-7xl items-center gap-7 px-5 py-16 sm:px-10 md:grid-cols-2"><div><p className="text-xs font-black uppercase tracking-widest" style={{ color: C.gold }}>Tradesman first. Technology second.</p><h2 className="font-display mt-3 text-4xl font-black">We've been on the other side of the estimate.</h2></div><div><p className="text-lg leading-relaxed" style={{ color: C.muted }}>COAI founder Jay Manuel spent approximately 13 years in construction and the trades before moving into software. We understand that every callback competes with the crew, the customer, the materials and the next job. We listen, set up the workflow alongside you and teach you how to use it.</p><p className="mt-4 font-bold">Trade Fortress is the product vision; COAI is the team that helps implement your workflow. Live account, phone and payment features are separate and subject to readiness.</p></div></section>
        <section id="faq" className="mx-auto max-w-4xl scroll-mt-24 px-5 pb-16"><h2 className="font-display mb-7 text-4xl font-black">Questions contractors ask</h2><div className="grid gap-3">{questions.map(([q,a]) => <details key={q} className="rounded-2xl border bg-white p-5" style={{ borderColor: C.border }}><summary className="cursor-pointer font-bold">{q}</summary><p className="mt-3 leading-relaxed" style={{ color: C.muted }}>{a}</p></details>)}</div></section>
        <section id="contact" className="mx-auto max-w-7xl scroll-mt-24 px-5 pb-16 sm:px-10"><div className="rounded-3xl p-7 text-white sm:p-12" style={{ background: C.blue }}><p className="text-xs font-black uppercase tracking-widest text-[#F3D18B]">Bakersfield, California · By appointment</p><h2 className="font-display mt-3 text-4xl font-black sm:text-5xl">Let's talk about the estimates you already sent.</h2><p className="mt-4 max-w-2xl text-lg text-blue-100">Start with a brief conversation. Tell Jay how you track quotes today. If the sprint is a fit, we'll agree on a fixed scope and price before getting started.</p><div className="mt-7 flex flex-col gap-3 sm:flex-row"><a href={CONTACT} className="rounded-xl bg-[#F3D18B] px-6 py-4 text-center font-black text-[#102A43]">Email Jay</a><a href="tel:+16616830228" className="rounded-xl border border-white/40 px-6 py-4 text-center font-black">Call (661) 683-0228</a></div><p className="mt-4 break-all text-sm text-blue-100">chaoticallyorganizedai@gmail.com · 9 AM–9 PM Pacific, daily</p></div></section>
      </main>
      <footer className="border-t bg-white px-5 py-7" style={{ borderColor: C.border }}><div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 text-sm"><p><b>Trade Fortress</b><br/><a className="underline" href="https://www.chaoticallyorganizedai.com/">Built by Chaotically Organized AI, LLC</a></p><nav aria-label="Footer" className="flex flex-wrap gap-4"><Link href="/missed-call-text-back">Missed-call text-back</Link><Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link><Link href="/sms-policy">SMS policy</Link><Link href="/signon">Existing client sign in</Link></nav></div></footer>
    </div>
  )
}
