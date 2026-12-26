import { after } from 'next/server'
import { requireDb } from '@/lib/db-admin'
import { emailConfigured, sendEmail } from '@/lib/email'
import { sendOwnerAlert, type OwnerAlert } from '@/lib/owner-alerts'

/** Emails the owner once the carrier has its answer. Never holds up or breaks a call or text. */
export function alertOwnerLater(alert: OwnerAlert) {
  after(async () => {
    try {
      await sendOwnerAlert(requireDb(), alert, emailConfigured() ? sendEmail : null)
    } catch (err) {
      console.error('Owner alert failed:', err instanceof Error ? err.message : 'unknown error')
    }
  })
}
