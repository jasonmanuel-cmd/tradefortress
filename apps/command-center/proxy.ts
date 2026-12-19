import { getSessionCookie } from 'better-auth/cookies'
import { NextResponse, type NextRequest } from 'next/server'

const PROTECTED_PREFIXES = ['/crm', '/admin']

function isProtected(pathname: string) {
  return PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  )
}

/**
 * Next.js proxy (formerly middleware).
 *
 * Responsibilities:
 *  1. Block anonymous visitors from /crm and /admin before any page renders.
 *  2. Send already-signed-in visitors away from the sign-in screen.
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl

  if (!process.env.DATABASE_URL || !process.env.BETTER_AUTH_SECRET) {
    if (isProtected(pathname)) {
      return NextResponse.redirect(new URL('/signon?setup=required', request.url))
    }
    return NextResponse.next({ request })
  }

  // A fast check for the session cookie only. Every protected page and API
  // route still verifies the session against the database before it shows
  // or changes anything, so a forged cookie gets nothing.
  const signedIn = Boolean(getSessionCookie(request))

  if (!signedIn && isProtected(pathname)) {
    const signInUrl = new URL('/signon', request.url)
    signInUrl.searchParams.set('next', `${pathname}${search}`)
    if (pathname.startsWith('/admin')) signInUrl.searchParams.set('admin', '1')
    return NextResponse.redirect(signInUrl)
  }

  if (signedIn && pathname === '/signon') {
    const target = request.nextUrl.searchParams.get('next')
    const safeTarget = target && target.startsWith('/') && !target.startsWith('//') ? target : '/crm'
    return NextResponse.redirect(new URL(safeTarget, request.url))
  }

  return NextResponse.next({ request })
}

export const config = {
  matcher: [
    // Skip API routes, static assets, and image optimisation.
    '/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|mp4|ico)$).*)',
  ],
}
