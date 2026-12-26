import type { EmailOtpType, SupabaseClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { AUTH_PATHS } from '../lib/auth-routes'
import type { AuthCallbackErrorCode } from '../lib/callback-errors'
import {
  assertRoutePath,
  isDeploymentHost,
  resolveAuthDeployment,
  resolveAuthRedirect,
  type AuthDeployment,
  type ResolvedAuthDeployment,
} from '../lib/deployment'
import { safeRedirectPath } from '../lib/safe-redirect'
import { allowSetPassword } from './set-password'

const EMAIL_OTP_TYPES: readonly EmailOtpType[] = [
  'signup',
  'invite',
  'magiclink',
  'recovery',
  'email_change',
  'email',
]

/**
 * Link types whose session still has to choose a password. A recovery link is
 * a forgotten password; an invited user has never had one.
 */
const SET_PASSWORD_TYPES: readonly EmailOtpType[] = ['recovery', 'invite']

/** Query parameters a deployment refuses to see twice. */
const SINGLE_VALUED = ['token_hash', 'type', 'code', 'next'] as const

export interface AuthCallbackFailure {
  /**
   * Which step failed. `wrong_host` and `ambiguous_link` only occur with a
   * deployment.
   */
  reason:
    | 'link_error'
    | 'unsupported_type'
    | 'verify_failed'
    | 'exchange_failed'
    | 'missing_token'
    | 'wrong_host'
    | 'ambiguous_link'
  /** Link type, when the link had one. */
  type?: string | null
  /** Supabase error code, status and message, when Supabase reported one. */
  code?: string | null
  status?: number | null
  message?: string | null
}

export interface AuthCallbackOptions {
  /**
   * The app's server Supabase client factory, the one that reads and writes
   * cookies through `cookies()` from `next/headers`. Called once per request.
   * With a deployment, it must pass `getAuthCookieOptions(host, deployment)`.
   */
  createClient: () => SupabaseClient | Promise<SupabaseClient>
  /** Where recovery and invite links land. Default `/reset-password`. */
  resetPasswordPath?: string
  /** Where failed links land, as `?error=<code>`. Default `/login`. */
  loginPath?: string
  /**
   * Receives every failure, for logging. Never includes the token.
   * Default: `console.error`.
   */
  onError?: (failure: AuthCallbackFailure) => void
  /**
   * This app's installation. Without it, the 0.9.x behavior: destinations
   * on the request's own origin.
   *
   * With it: a request whose host is not `deployment.siteOrigin` gets a 400
   * before any Supabase call; every destination is built from the site
   * origin; `next` must stay on it; a link repeating `token_hash`, `type`,
   * `code` or `next` is refused; the set-password cookie gets the
   * installation's name; responses are `Cache-Control: private, no-store`.
   */
  deployment?: AuthDeployment
}

/**
 * The GET handler for `app/auth/callback/route.ts`:
 *
 * ```ts
 * export const GET = createAuthCallbackHandler({ createClient })
 * ```
 *
 * Handles the links the shared email templates send
 * (`{{ .RedirectTo }}?token_hash=…&type=…`, verified with verifyOtp) and PKCE
 * codes (`?code=…`). Recovery and invite links go to the set-password page;
 * others go to the same-origin `next` parameter, or `/`. Failures go to
 * `/login?error=link_invalid|link_incomplete`.
 *
 * Links that lead to the set-password page also get a short-lived cookie for
 * the user they signed in. The proxy (getAuthRedirect) opens that page to a
 * signed-in user only while the cookie names them.
 */
export function createAuthCallbackHandler(options: AuthCallbackOptions) {
  const resetPasswordPath = options.resetPasswordPath ?? AUTH_PATHS.resetPassword
  const loginPath = options.loginPath ?? AUTH_PATHS.login
  const report =
    options.onError ??
    ((failure: AuthCallbackFailure) => console.error('Auth callback failed', failure))

  // Validated once, when the route module loads.
  const resolved = options.deployment === undefined ? undefined : resolveAuthDeployment(options.deployment)
  if (resolved) {
    assertRoutePath(resetPasswordPath, 'resetPasswordPath')
    assertRoutePath(loginPath, 'loginPath')
  }

  function finish(response: NextResponse) {
    if (resolved) response.headers.set('Cache-Control', 'private, no-store')
    return response
  }

  /** `path` on `origin`, checked after normalization; `/` otherwise. */
  function destination(path: string, origin: string) {
    const url = new URL(path, origin)
    return url.origin === new URL(origin).origin ? url : new URL(AUTH_PATHS.home, origin)
  }

  function fail(origin: string, errorCode: AuthCallbackErrorCode, failure: AuthCallbackFailure) {
    report(failure)
    const url = destination(loginPath, origin)
    url.searchParams.set('error', errorCode)
    return finish(NextResponse.redirect(url))
  }

  return async function GET(request: Request): Promise<NextResponse> {
    const requestUrl = new URL(request.url)
    const { searchParams } = requestUrl

    const hostHeader = request.headers.get('host')
    if (
      resolved &&
      options.deployment &&
      (!isDeploymentHost(requestUrl.host, options.deployment) ||
        (hostHeader !== null && !isDeploymentHost(hostHeader, options.deployment)))
    ) {
      // No exchange and no cookies for a host this app does not serve, and
      // no redirect built from it.
      report({ reason: 'wrong_host' })
      return finish(
        new NextResponse('Esta dirección no corresponde a esta aplicación.', {
          status: 400,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        }),
      )
    }

    const origin = resolved ? resolved.siteOrigin : requestUrl.origin
    const next = nextPath(searchParams.get('next'), origin, resolved, options.deployment)
    const tokenHash = searchParams.get('token_hash')
    const type = searchParams.get('type')
    const code = searchParams.get('code')

    // Expired or rejected links report themselves with these and no token.
    if (searchParams.has('error')) {
      return fail(origin, 'link_invalid', {
        reason: 'link_error',
        code: searchParams.get('error_code') ?? searchParams.get('error'),
        message: searchParams.get('error_description'),
      })
    }

    if (resolved && SINGLE_VALUED.some((name) => searchParams.getAll(name).length > 1)) {
      return fail(origin, 'link_invalid', { reason: 'ambiguous_link', type })
    }

    if (tokenHash && type) {
      if (!EMAIL_OTP_TYPES.includes(type as EmailOtpType)) {
        return fail(origin, 'link_invalid', { reason: 'unsupported_type', type })
      }

      const supabase = await options.createClient()
      const { data, error } = await supabase.auth.verifyOtp({
        token_hash: tokenHash,
        type: type as EmailOtpType,
      })

      if (error) {
        return fail(origin, 'link_invalid', {
          reason: 'verify_failed',
          type,
          code: error.code ?? null,
          status: error.status ?? null,
          message: error.message,
        })
      }

      // `next` cannot skip choosing a password.
      if (SET_PASSWORD_TYPES.includes(type as EmailOtpType)) {
        const response = NextResponse.redirect(destination(resetPasswordPath, origin))
        allowSetPassword(response, data.user?.id, origin, resolved)
        return finish(response)
      }
      return finish(NextResponse.redirect(destination(next, origin)))
    }

    if (code) {
      const supabase = await options.createClient()
      const { data, error } = await supabase.auth.exchangeCodeForSession(code)

      if (error) {
        return fail(origin, 'link_invalid', {
          reason: 'exchange_failed',
          code: error.code ?? null,
          status: error.status ?? null,
          message: error.message,
        })
      }

      // A reset email from Supabase's default template links here with only
      // ?code=, no type. supabase-js remembers that the code came from
      // resetPasswordForEmail and reports redirectType 'recovery'. Like a
      // recovery token hash, next cannot skip choosing a password.
      const isRecovery = 'redirectType' in data && data.redirectType === 'recovery'
      const target = destination(isRecovery ? resetPasswordPath : next, origin)
      const response = NextResponse.redirect(target)
      // A PKCE recovery link reaches the set-password page that way, or through
      // next (ForgotPasswordForm's deprecated resetPath). Only a link started in
      // this browser can be exchanged, so next cannot grant this to a stranger.
      if (target.pathname === resetPasswordPath) {
        allowSetPassword(response, data.user?.id, origin, resolved)
      }
      return finish(response)
    }

    return fail(origin, 'link_incomplete', { reason: 'missing_token', type })
  }
}

/** The `next` destination: a path that stays on the site origin, or `/`. */
function nextPath(
  value: string | null,
  origin: string,
  resolved: ResolvedAuthDeployment | undefined,
  deployment: AuthDeployment | undefined,
): string {
  if (resolved && deployment) return resolveAuthRedirect(value, deployment)
  return safeRedirectPath(value, origin)
}
