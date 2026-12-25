export type SendEmailArgs = {
  to: string
  subject: string
  html: string
  replyTo?: string
  /** Resend sends only one email per key, however often it is asked. */
  idempotencyKey?: string
}
export type SendEmail = (args: SendEmailArgs) => Promise<boolean>

export function emailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim() && process.env.RESEND_FROM_EMAIL?.trim())
}

/**
 * Sends transactional email through Resend's REST API.
 * Returns false (and logs) when email is not configured or delivery fails so
 * that a signup is never rolled back because of a notification problem.
 */
export async function sendEmail({ to, subject, html, replyTo, idempotencyKey }: SendEmailArgs): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY?.trim()
  const from = process.env.RESEND_FROM_EMAIL?.trim()
  if (!apiKey || !from) return false

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      },
      body: JSON.stringify({ from, to: [to], subject, html, reply_to: replyTo }),
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    })

    if (!response.ok) {
      console.error('Resend delivery failed:', response.status, await response.text())
      return false
    }
    return true
  } catch (error) {
    console.error('Resend request error:', error)
    return false
  }
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}
