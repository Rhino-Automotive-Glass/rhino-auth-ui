import { createServerClient } from '@supabase/ssr'
import { isAuthApiError, type SupabaseClient } from '@supabase/supabase-js'
import { NextResponse, type NextRequest } from 'next/server'
import { getAuthRedirectPath, type AuthRouteOptions } from '../lib/auth-routes'
import { getAuthCookieOptions } from '../lib/cookie-domain'
import {
  AuthDeploymentError,
  assertRoutePath,
  assertSupabaseUrl,
  deploymentCookieOptions,
  isDeploymentHost,
  isSessionCookieName,
  resolveAuthDeployment,
  type AuthCookieOptions,
  type AuthDeployment,
  type ResolvedAuthDeployment,
} from '../lib/deployment'
import { canSetPassword } from './set-password'

export interface AuthSessionOptions {
  /** `NEXT_PUBLIC_SUPABASE_URL` */
  supabaseUrl: string
  /** The publishable or anon key. Never the service_role or secret key. */
  supabaseKey: string
  /**
   * This app's installation (see createAuthDeployment). Without it, the
   * legacy behavior of 0.9.x: cookie scope from the request host (the Rhino
   * zone or host-only), default cookie names, no host check.
   *
   * With it: requests whose host is not `deployment.siteOrigin` get a 400
   * and no session work at all; session cookies use the installation's name
   * and scope; redirects go to the site origin.
   */
  deployment?: AuthDeployment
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
  /** The deployment the session was read with; undefined in legacy mode. */
  readonly deployment?: AuthDeployment
  /**
   * True when the request's host is not the deployment's site. `response`
   * is then a 400, `claims` is null, `supabase` is anonymous (it reads and
   * writes no cookies), and getAuthRedirect returns that 400. Return it.
   */
  readonly rejected?: boolean
}

/** Plain-text body of the 400 for a host that is not this app's site. */
const WRONG_HOST_MESSAGE = 'Esta dirección no corresponde a esta aplicación.'

/**
 * Refreshes the Supabase session of a proxy (middleware) request and returns
 * the response that carries the refreshed cookies. Run it before anything
 * else that reads the session.
 */
export async function updateAuthSession(
  request: NextRequest,
  options: AuthSessionOptions,
): Promise<AuthSession> {
  if (options.deployment !== undefined) return updateDeploymentSession(request, options, options.deployment)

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
    let cookieName: string | null = null
    try {
      // supabase-js's default storage key.
      cookieName = `sb-${new URL(options.supabaseUrl).hostname.split('.')[0]}-auth-token`
    } catch {
      // An unparsable URL: nothing to match.
    }
    // Legacy matching, unchanged: the name and anything after `<name>.`.
    if (cookieName) {
      const legacyName = cookieName
      clearSessionCookies(request, response, cookieOptions, (name) =>
        name === legacyName || name.startsWith(`${legacyName}.`),
      )
    }
  }

  return {
    get response() {
      return response
    },
    claims: data?.claims ?? null,
    supabase,
  }
}

async function updateDeploymentSession(
  request: NextRequest,
  options: AuthSessionOptions,
  deployment: AuthDeployment,
): Promise<AuthSession> {
  const resolved = resolveAuthDeployment(deployment)
  assertSupabaseUrl(options.supabaseUrl, deployment)

  // Nothing is read, refreshed or written for a host this app does not
  // serve: not the session, not the set-password cookie.
  if (!isRequestForDeployment(request, deployment)) {
    return {
      response: wrongHostResponse(),
      claims: null,
      supabase: createServerClient(options.supabaseUrl, options.supabaseKey, {
        cookies: { getAll: () => [], setAll: () => {} },
      }),
      deployment,
      rejected: true,
    }
  }

  let response = NextResponse.next({ request })
  const cookieOptions = deploymentCookieOptions(request.nextUrl.host, deployment)

  const supabase = createServerClient(options.supabaseUrl, options.supabaseKey, {
    cookieOptions,
    cookies: {
      getAll() {
        return request.cookies.getAll()
      },
      setAll(cookiesToSet, headers?: Record<string, string>) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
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
  const { data, error } = await supabase.auth.getClaims()

  // Only this installation's own cookie name is ever cleared: on localhost,
  // other installations' cookies arrive on the same request.
  if (isAuthApiError(error) && error.code === 'refresh_token_not_found') {
    clearSessionCookies(request, response, cookieOptions, (name) =>
      isSessionCookieName(name, resolved.sessionCookieName),
    )
  }

  const claims = data?.claims ?? null
  clearStaleSetPassword(request, response, claims, resolved)

  return {
    get response() {
      return response
    },
    claims,
    supabase,
    deployment,
    rejected: false,
  }
}

/**
 * Both the URL Next.js parsed and the raw Host header must name the site.
 * NextURL rewrites 127.0.0.1 and [::1] to localhost, so only the header
 * tells those apart.
 */
function isRequestForDeployment(request: NextRequest, deployment: AuthDeployment): boolean {
  const header = request.headers.get('host')
  return (
    isDeploymentHost(request.nextUrl.host, deployment) &&
    (header === null || isDeploymentHost(header, deployment))
  )
}

function wrongHostResponse(): NextResponse {
  return new NextResponse(WRONG_HOST_MESSAGE, {
    status: 400,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'private, no-store',
    },
  })
}

function clearSessionCookies(
  request: NextRequest,
  response: NextResponse,
  cookieOptions: AuthCookieOptions,
  isSessionCookie: (name: string) => boolean,
) {
  // `name` is the storage key, not an attribute: passed on, it would rename
  // the chunk being deleted.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { name: _storageKey, ...attributes } = cookieOptions

  request.cookies
    .getAll()
    .filter(({ name }) => isSessionCookie(name))
    .forEach(({ name }) => {
      request.cookies.delete(name)
      // A deletion without the cookie's domain leaves a domain cookie in place.
      response.cookies.set(name, '', { ...attributes, path: '/', maxAge: 0 })
    })
}

/**
 * Drops a set-password cookie that no longer belongs to the session: after
 * sign-out (no session cookie left), or when another user is signed in.
 */
function clearStaleSetPassword(
  request: NextRequest,
  response: NextResponse,
  claims: AuthClaims | null,
  resolved: ResolvedAuthDeployment,
) {
  const name = resolved.setPasswordCookieName
  const value = request.cookies.get(name)?.value
  if (value === undefined) return

  const hasSession = request.cookies
    .getAll()
    .some((cookie) => isSessionCookieName(cookie.name, resolved.sessionCookieName))
  if (hasSession && (claims === null || claims.sub === value)) return

  response.cookies.set(name, '', {
    httpOnly: true,
    secure: resolved.secure,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  })
}

/** Deployment mode only: route options must be plain same-origin paths. */
function assertRouteOptions(options: AuthRouteOptions) {
  if (options.loginPath !== undefined) assertRoutePath(options.loginPath, 'loginPath')
  if (options.homePath !== undefined) assertRoutePath(options.homePath, 'homePath')
  options.guestOnlyPaths?.forEach((path, index) => assertRoutePath(path, `guestOnlyPaths[${index}]`))
  if (options.isProtected !== undefined && typeof options.isProtected !== 'function') {
    throw new AuthDeploymentError('isProtected', 'must be a function')
  }
}

/**
 * The page-redirect decision for a session from updateAuthSession: a redirect
 * response, or null to let the request through. Signed-out users on protected
 * paths go to `/login`; signed-in users on guest-only paths go to `/`.
 * `/auth/*` is always open. `/reset-password` is open to signed-out users and
 * to the user a recovery or invite link just signed in (the auth callback's
 * cookie); other signed-in users go to `/`.
 *
 * With a deployment (taken from the session), a rejected host returns the
 * session's 400, and redirects always point at the deployment's site origin.
 */
export function getAuthRedirect(
  request: NextRequest,
  session: AuthSession,
  options: AuthRouteOptions = {},
): NextResponse | null {
  if (session.rejected) return session.response

  const resolved = session.deployment === undefined ? undefined : resolveAuthDeployment(session.deployment)
  if (resolved) assertRouteOptions(options)

  const path = getAuthRedirectPath(
    request.nextUrl.pathname,
    session.claims !== null,
    options,
    canSetPassword(request, session.claims?.sub, resolved),
  )
  if (!path) return null

  const url = request.nextUrl.clone()
  url.pathname = path
  url.search = ''
  if (resolved) {
    // The host was already checked; build the destination from the trusted
    // origin anyway, and check it after normalization.
    const site = new URL(resolved.siteOrigin)
    url.hash = ''
    url.protocol = site.protocol
    url.host = site.host
    if (new URL(url.href).origin !== resolved.siteOrigin) {
      throw new AuthDeploymentError('redirect', 'resolved outside the site origin')
    }
  }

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
 *   deployment: authDeployment, // optional; see AuthSessionOptions
 * })
 * ```
 *
 * Apps with their own proxy logic (CORS, API auth, roles) call
 * updateAuthSession and getAuthRedirect themselves instead.
 *
 * With a deployment, the deployment, the Supabase URL and the route options
 * are validated here, when the proxy module loads, so a bad configuration
 * fails at once instead of on the first request.
 */
export function createAuthProxy(options: AuthSessionOptions & AuthRouteOptions) {
  if (options.deployment !== undefined) {
    resolveAuthDeployment(options.deployment)
    assertSupabaseUrl(options.supabaseUrl, options.deployment)
    assertRouteOptions(options)
  }
  return async function proxy(request: NextRequest): Promise<NextResponse> {
    const session = await updateAuthSession(request, options)
    return getAuthRedirect(request, session, options) ?? session.response
  }
}
