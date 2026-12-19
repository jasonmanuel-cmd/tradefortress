import { headers } from 'next/headers'
import { authConfigured, getAuth } from './auth'
import { getAdmin } from './db-admin'

export type SessionUser = { id: string; email: string | null }

export function sessionConfigured() {
  return authConfigured()
}

/**
 * Reads the signed-in user from the session cookie. Returns null when sign-in
 * is not configured or the caller is anonymous.
 */
export async function getSessionUser(): Promise<SessionUser | null> {
  const auth = getAuth()
  if (!auth) return null
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return null
    return { id: session.user.id, email: session.user.email ?? null }
  } catch {
    return null
  }
}

export type ClientRecord = {
  id: string
  business_name: string
  owner_name: string | null
  email: string
  status: string
  role: string
  plan_tier: string
  monthly_fee: number | null
  payment_status: string
  trial_ends_at?: string | null
  stripe_customer_id?: string | null
  stripe_subscription_id?: string | null
}

export async function getClientRecord(userId: string): Promise<ClientRecord | null> {
  const admin = getAdmin()
  if (!admin) return null
  const { data } = await admin.from('clients').select('*').eq('id', userId).maybeSingle()
  return (data as ClientRecord | null) ?? null
}

/** Same shape as the old Supabase `auth.getUser()` result, so routes keep their checks. */
export async function getAuthUser(): Promise<{ data: { user: SessionUser | null }; error: { message: string } | null }> {
  const user = await getSessionUser()
  return { data: { user }, error: user ? null : { message: 'Not authenticated' } }
}
