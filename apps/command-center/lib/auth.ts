import { betterAuth } from 'better-auth'
import { nextCookies } from 'better-auth/next-js'
import { randomUUID } from 'node:crypto'
import { getPool } from './db'
import { escapeHtml, sendEmail } from './email'
import { SITE_NAME, SITE_URL } from './site'

/**
 * Sign-in for Trade Fortress, stored in our own Postgres database (tables
 * "user", "session", "account", "verification"). Replaces Supabase Auth.
 *
 * Better Auth's own routes live under /api/ba (see app/api/ba/[...all]).
 * The app's existing /api/auth/login and /api/signup routes call it on the
 * server so the sign-in screens did not have to change.
 */

export const AUTH_BASE_PATH = '/api/ba'

function baseURL() {
  if (process.env.BETTER_AUTH_URL) return process.env.BETTER_AUTH_URL
  if (process.env.NEXT_PUBLIC_APP_URL) return process.env.NEXT_PUBLIC_APP_URL
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`
  return 'http://localhost:3000'
}

function trustedOrigins() {
  const origins = new Set<string>([SITE_URL, baseURL()])
  if (process.env.VERCEL_URL) origins.add(`https://${process.env.VERCEL_URL}`)
  if (process.env.VERCEL_BRANCH_URL) origins.add(`https://${process.env.VERCEL_BRANCH_URL}`)
  return Array.from(origins)
}

function createAuth() {
  const pool = getPool()
  if (!pool) return null
  return betterAuth({
    appName: SITE_NAME,
    basePath: AUTH_BASE_PATH,
    baseURL: baseURL(),
    secret: process.env.BETTER_AUTH_SECRET,
    trustedOrigins: trustedOrigins(),
    database: pool,
    emailAndPassword: {
      enabled: true,
      // Owners sign up through /api/signup and admins provision accounts, so
      // the public Better Auth sign-up endpoint stays closed.
      disableSignUp: true,
      minPasswordLength: 8,
      maxPasswordLength: 256,
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: 60 * 60,
      sendResetPassword: async ({ user, url }) => {
        await sendEmail({
          to: user.email,
          subject: `Reset your ${SITE_NAME} password`,
          html: `
            <p>Someone asked to reset the password for ${escapeHtml(user.email)}.</p>
            <p><a href="${url}">Choose a new password</a>. This link works for one hour.</p>
            <p>If you did not ask for this, you can ignore this email.</p>
          `,
        })
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
    },
    advanced: {
      // clients.id is a uuid and equals the owner's user id.
      database: { generateId: () => randomUUID() },
    },
    plugins: [nextCookies()],
  })
}

type Auth = NonNullable<ReturnType<typeof createAuth>>
const globalForAuth = globalThis as unknown as { __tfAuth?: Auth | null }

export function getAuth(): Auth | null {
  if (globalForAuth.__tfAuth === undefined || globalForAuth.__tfAuth === null) {
    globalForAuth.__tfAuth = createAuth()
  }
  return globalForAuth.__tfAuth
}

export function authConfigured() {
  return Boolean(process.env.DATABASE_URL && process.env.BETTER_AUTH_SECRET)
}

/** Creates a user with an email + password login, without signing anyone in. */
export async function createPasswordUser(input: { email: string; password: string; name: string }) {
  const auth = getAuth()
  if (!auth) throw new Error('Sign-in is not configured.')
  const ctx = await auth.$context
  const existing = await ctx.internalAdapter.findUserByEmail(input.email.toLowerCase())
  if (existing) {
    const error = new Error('An account already exists for that email.') as Error & { code?: string }
    error.code = 'USER_EXISTS'
    throw error
  }
  const hash = await ctx.password.hash(input.password)
  const user = await ctx.internalAdapter.createUser({
    email: input.email.toLowerCase(),
    name: input.name,
    emailVerified: true,
  }, { method: 'email-password' })
  await ctx.internalAdapter.linkAccount({
    userId: user.id,
    providerId: 'credential',
    accountId: user.id,
    password: hash,
  })
  return user
}

/** Deletes a user and, through foreign keys, their sessions and logins. */
export async function deleteAuthUser(userId: string) {
  const auth = getAuth()
  if (!auth) return
  const ctx = await auth.$context
  await ctx.internalAdapter.deleteUser(userId)
}

/** Replaces a user's password (admin reset). */
export async function setUserPassword(userId: string, password: string) {
  const auth = getAuth()
  if (!auth) throw new Error('Sign-in is not configured.')
  const ctx = await auth.$context
  const hash = await ctx.password.hash(password)
  await ctx.internalAdapter.updatePassword(userId, hash)
}

/**
 * Checks an email + password and, in a route handler, sets the session
 * cookie on the response (through the nextCookies plugin). Returns the
 * signed-in user id, or null when the details are wrong.
 */
export async function signInWithPassword(email: string, password: string, requestHeaders: Headers) {
  const auth = getAuth()
  if (!auth) return null
  try {
    const result = await auth.api.signInEmail({
      body: { email: email.toLowerCase(), password },
      headers: requestHeaders,
    })
    return result?.user?.id ?? null
  } catch {
    return null
  }
}
