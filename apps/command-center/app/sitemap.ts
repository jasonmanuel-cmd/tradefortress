import type { MetadataRoute } from 'next'
import { PUBLIC_SITE_URL } from '@/lib/site'

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: PUBLIC_SITE_URL + '/', changeFrequency: 'weekly', priority: 1 },
    { url: PUBLIC_SITE_URL + '/missed-call-text-back', changeFrequency: 'monthly', priority: 0.8 },
    { url: PUBLIC_SITE_URL + '/privacy', changeFrequency: 'yearly', priority: 0.3 },
    { url: PUBLIC_SITE_URL + '/terms', changeFrequency: 'yearly', priority: 0.3 },
    { url: PUBLIC_SITE_URL + '/sms-policy', changeFrequency: 'yearly', priority: 0.3 },
  ]
}
