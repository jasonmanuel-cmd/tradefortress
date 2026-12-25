import localFont from 'next/font/local'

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

export const fontVars = `${body.variable} ${display.variable} ${hand.variable}`
