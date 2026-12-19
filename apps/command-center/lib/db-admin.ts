import { createDb, type Db } from './db-query'
import { getPool } from './db'
import { getSessionUser } from './session'

/**
 * Server-only database access. Every caller runs in a route or server
 * component that has already checked who is signed in, and scopes its
 * queries by client_id. Never import this from a 'use client' file.
 */
export function getAdmin(): Db | null {
  const pool = getPool()
  if (!pool) return null
  return createDb((text, values) => pool.query(text, values))
}

export async function isAdminSession() {
  const user = await getSessionUser()
  if (!user) return false
  const admin = getAdmin()
  if (!admin) return false
  const { data } = await admin.from('clients').select('role').eq('id', user.id).maybeSingle()
  return data?.role === 'admin'
}

/** Like getAdmin(), but throws when DATABASE_URL is missing. */
export function requireDb(): Db {
  const db = getAdmin()
  if (!db) throw new Error('Database not configured. Set DATABASE_URL.')
  return db
}
