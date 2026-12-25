import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const source = (name: string) => readFileSync(new URL('../' + name, import.meta.url), 'utf8')
test('Fortress public offer is focused on recovering open estimates', () => {
  const home = source('app/page.tsx')
  assert.match(home, /Stop letting good estimates go cold/)
  assert.match(home, /Sample data/)
  assert.match(home, /chaoticallyorganizedai@gmail.com/)
  assert.match(home, /6616830228/)
  assert.doesNotMatch(home, /href="\/start-trial"|<DemoForm|<RevenueCalculator/)
  assert.match(home, /No guaranteed bookings/)
})
test('public discovery uses the Fortress domain without changing auth', () => {
  assert.match(source('lib/site.ts'), /PUBLIC_SITE_URL = 'https:\/\/www\.trademanfortress\.site'/)
  assert.match(source('app/layout.tsx'), /metadataBase: new URL\(PUBLIC_SITE_URL\)/)
  assert.match(source('app/sitemap.ts'), /PUBLIC_SITE_URL/)
  assert.match(source('app/robots.ts'), /PUBLIC_SITE_URL/)
  assert.match(source('public/llms.txt'), /Estimate Recovery Sprint/)
})
test('the missed-call page is reachable from the homepage and listed for search', () => {
  assert.equal(source('app/page.tsx').match(/href="\/missed-call-text-back"/g)?.length, 3)
  assert.match(source('app/sitemap.ts'), /missed-call-text-back/)
})
