'use client'

/**
 * Browser helpers for the signed-in session. The browser never talks to the
 * database; these call the server's sign-in routes under /api/ba.
 */

export type BrowserSession = { user: { id: string; email: string; name: string } } | null

export async function getBrowserSession(): Promise<BrowserSession> {
  try {
    const res = await fetch('/api/ba/get-session', { credentials: 'include', cache: 'no-store' })
    if (!res.ok) return null
    const body = await res.json()
    return body?.user ? { user: body.user } : null
  } catch {
    return null
  }
}

export async function signOut() {
  try {
    await fetch('/api/ba/sign-out', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    })
  } catch {
    /* the redirect below still leaves the protected area */
  }
}

export async function requestPasswordReset(email: string) {
  const res = await fetch('/api/ba/request-password-reset', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, redirectTo: '/reset-password' }),
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    return { error: (body?.message as string) || 'Could not send the reset email.' }
  }
  return { error: null }
}

export async function resetPassword(token: string, newPassword: string) {
  const res = await fetch('/api/ba/reset-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, newPassword }),
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    return { error: (body?.message as string) || 'This reset link has expired. Ask for a new one.' }
  }
  return { error: null }
}
