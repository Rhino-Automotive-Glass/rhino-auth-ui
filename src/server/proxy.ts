import { createServerClient } from '@supabase/ssr'
import { isAuthApiError, type SupabaseClient } from '@supabase/supabase-js'
import { NextResponse, type NextRequest } from 'next/server'
import { getAuthRedirectPath, type AuthRouteOptions } from '../lib/auth-routes'
import { getAuthCookieOptions } from '../lib/cookie-domain'
import { canSetPassword } from './set-password'

export interface AuthSessionOptions {
  /** `NEXT_PUBLIC_SUPABASE_URL` */
  supabaseUrl: string
  /** The publishable or anon key. Never the service_role or secret key. */
  supabaseKey: string
}

type ClaimsResult = Awaited<ReturnType<SupabaseClient['auth']['getClaims']>>
export type AuthClaims = NonNullable<ClaimsResult['data']>['claims']

export interface AuthSession {
  /**
   * The response to return when the request goes through. It carries the
   * refreshed session cookies; read it after any further Supabase call, since
   * a cookie write replaces it.
   */
  readonly response: NextResponse
  /** Verified JWT claims (`sub` is the user ID), or null when signed out. */
  claims: AuthClaims | null
  /** The request's Supabase client, for app checks such as roles. */
  supabase: SupabaseClient
}

/**
 * Refreshes the Supabase session of a proxy (middleware) request and returns
 * the response that carries the refreshed cookies. Run it before anything
 * else that reads the session.
 */
export async function updateAuthSession(
  request: NextRequest,
  options: AuthSessionOptions,
): Promise<AuthSession> {
  let response = NextResponse.next({ request })
  // On a host in the shared zone the session cookie covers every Rhino app;
  // elsewhere it stays host-only. The app's own clients pass the same options.
  const cookieOptions = getAuthCookieOptions(request.nextUrl.hostname)

  const supabase = createServerClient(options.supabaseUrl, options.supabaseKey, {
    cookieOptions,
    cookies: {
      getAll() {
        return request.cookies.getAll()
      },
      // @supabase/ssr 0.10+ also passes cache headers, so CDNs never cache a
      // response that sets auth cookies. Older versions omit them.
      setAll(cookiesToSet, headers?: Record<string, string>) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
        // A new response, so server components see the updated request cookies.
        response = NextResponse.next({ request })
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        )
        Object.entries(headers ?? {}).forEach(([key, value]) =>
          response.headers.set(key, value),
        )
      },
    },
  })

  // Refreshes the session. Keep nothing between createServerClient and this.
  // getClaims verifies the JWT locally when the project uses asymmetric
  // signing keys, and asks the Auth server otherwise.
  const { data, error } = await supabase.auth.getClaims()

  // A refresh token the server no longer knows leaves cookies that fail on
  // every request. Drop them so the user is plainly signed out.
  if (isAuthApiError(error) && error.code === 'refresh_token_not_found') {
    clearAuthCookies(request, response, options.supabaseUrl, cookieOptions)
  }

  return {
    get response() {
      return response
    },
    claims: data?.claims ?? null,
    supabase,
  }
}

function clearAuthCookies(
  request: NextRequest,
  response: NextResponse,
  supabaseUrl: string,
  cookieOptions: { domain?: string },
) {
  let cookieName: string
  try {
    // supabase-js's default storage key.
    cookieName = `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`
  } catch {
    return
  }

  request.cookies
    .getAll()
    .filter(({ name }) => name === cookieName || name.startsWith(`${cookieName}.`))
    .forEach(({ name }) => {
      request.cookies.delete(name)
      // A deletion without the cookie's domain leaves a domain cookie in place.
      response.cookies.set(name, '', { path: '/', maxAge: 0, ...cookieOptions })
    })
}

/**
 * The page-redirect decision for a session from updateAuthSession: a redirect
 * response, or null to let the request through. Signed-out users on protected
 * paths go to `/login`; signed-in users on guest-only paths go to `/`.
 * `/auth/*` is always open. `/reset-password` is open to signed-out users and
 * to the user a recovery or invite link just signed in (the auth callback's
 * cookie); other signed-in users go to `/`.
 */
export function getAuthRedirect(
  request: NextRequest,
  session: AuthSession,
  options: AuthRouteOptions = {},
): NextResponse | null {
  const path = getAuthRedirectPath(
    request.nextUrl.pathname,
    session.claims !== null,
    options,
    canSetPassword(request, session.claims?.sub),
  )
  if (!path) return null

  const url = request.nextUrl.clone()
  url.pathname = path
  url.search = ''

  const redirect = NextResponse.redirect(url)
  // Carry refreshed session cookies onto the redirect, or the session drops.
  session.response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie))
  redirect.headers.set('Cache-Control', 'private, no-store')
  return redirect
}

/**
 * A complete proxy for an app whose only proxy job is auth:
 *
 * ```ts
 * export const proxy = createAuthProxy({
 *   supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL!,
 *   supabaseKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
 * })
 * ```
 *
 * Apps with their own proxy logic (CORS, API auth, roles) call
 * updateAuthSession and getAuthRedirect themselves instead.
 */
export function createAuthProxy(options: AuthSessionOptions & AuthRouteOptions) {
  return async function proxy(request: NextRequest): Promise<NextResponse> {
    const session = await updateAuthSession(request, options)
    return getAuthRedirect(request, session, options) ?? session.response
  }
}
