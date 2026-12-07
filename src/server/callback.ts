import type { EmailOtpType, SupabaseClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { AUTH_PATHS } from '../lib/auth-routes'
import type { AuthCallbackErrorCode } from '../lib/callback-errors'
import { safeRedirectPath } from '../lib/safe-redirect'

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

export interface AuthCallbackFailure {
  /** Which step failed. */
  reason:
    | 'link_error'
    | 'unsupported_type'
    | 'verify_failed'
    | 'exchange_failed'
    | 'missing_token'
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
 */
export function createAuthCallbackHandler(options: AuthCallbackOptions) {
  const resetPasswordPath = options.resetPasswordPath ?? AUTH_PATHS.resetPassword
  const loginPath = options.loginPath ?? AUTH_PATHS.login
  const report =
    options.onError ??
    ((failure: AuthCallbackFailure) => console.error('Auth callback failed', failure))

  function fail(
    origin: string,
    errorCode: AuthCallbackErrorCode,
    failure: AuthCallbackFailure,
  ) {
    report(failure)
    const url = new URL(loginPath, origin)
    url.searchParams.set('error', errorCode)
    return NextResponse.redirect(url)
  }

  return async function GET(request: Request): Promise<NextResponse> {
    const { searchParams, origin } = new URL(request.url)
    const next = safeRedirectPath(searchParams.get('next'), origin)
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

    if (tokenHash && type) {
      if (!EMAIL_OTP_TYPES.includes(type as EmailOtpType)) {
        return fail(origin, 'link_invalid', { reason: 'unsupported_type', type })
      }

      const supabase = await options.createClient()
      const { error } = await supabase.auth.verifyOtp({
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
      const destination = SET_PASSWORD_TYPES.includes(type as EmailOtpType)
        ? resetPasswordPath
        : next
      return NextResponse.redirect(new URL(destination, origin))
    }

    if (code) {
      const supabase = await options.createClient()
      const { error } = await supabase.auth.exchangeCodeForSession(code)

      if (error) {
        return fail(origin, 'link_invalid', {
          reason: 'exchange_failed',
          code: error.code ?? null,
          status: error.status ?? null,
          message: error.message,
        })
      }

      return NextResponse.redirect(new URL(next, origin))
    }

    return fail(origin, 'link_incomplete', { reason: 'missing_token', type })
  }
}
