import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Try it: missed-call questions',
  description: 'Text as the customer and watch the owner’s message slip fill in.',
  alternates: { canonical: '/demo' },
  robots: { index: false, follow: false },
}

export default function DemoLayout({ children }: { children: React.ReactNode }) {
  return children
}
