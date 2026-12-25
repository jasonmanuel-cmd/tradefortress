import type { Metadata } from 'next'

const title = 'You missed the call. You can still get the job.'
const description =
  'Trade Fortress texts back the caller you missed and saves the number to your call-back list. Start with a free written Scorecard in 24 to 48 hours.'

export const metadata: Metadata = {
  title: 'Missed-Call Text-Back for Contractors',
  description,
  alternates: { canonical: '/missed-call-text-back' },
  openGraph: { url: '/missed-call-text-back', title, description },
  twitter: { card: 'summary_large_image', title, description },
}

export default function MissedCallLayout({ children }: { children: React.ReactNode }) {
  return children
}
