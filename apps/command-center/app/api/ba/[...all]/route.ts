import { toNextJsHandler } from 'better-auth/next-js'
import { NextResponse } from 'next/server'
import { getAuth } from '@/lib/auth'

const notConfigured = () => NextResponse.json({ error: 'Sign-in is not configured.' }, { status: 503 })

async function handle(request: Request) {
  const auth = getAuth()
  if (!auth) return notConfigured()
  return auth.handler(request)
}

export const { GET, POST } = toNextJsHandler(handle)
