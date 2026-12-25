/**
 * Self-serve trials are paused until texting, email and billing are live.
 * To reopen: set NEXT_PUBLIC_TRIALS_OPEN=true and redeploy.
 * Existing accounts and admin-created accounts are not affected.
 */
export const TRIALS_OPEN = process.env.NEXT_PUBLIC_TRIALS_OPEN === 'true'

export const SCORECARD_URL = 'https://www.chaoticallyorganizedai.com/intake?pkg=scorecard'

/** The main button on public pages. */
export const PRIMARY_CTA = TRIALS_OPEN
  ? { href: '/start-trial', label: 'Start free trial' }
  : { href: SCORECARD_URL, label: 'Get my free Scorecard' }
