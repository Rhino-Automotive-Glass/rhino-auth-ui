// Route conventions shared by every Rhino app. Environment-neutral: imported
// by the client entry and by the server entry (proxy, callback handler).

/**
 * Default minimum password length for SignupForm, UpdatePasswordForm and
 * ChangePasswordForm. Matches the shared Supabase project's Auth minimum (6),
 * the standard for every Rhino app.
 */
export const MIN_PASSWORD_LENGTH = 6

export const AUTH_PATHS = {
  login: '/login',
  signup: '/signup',
  forgotPassword: '/forgot-password',
  /** Where recovery and invite links land to choose a password. */
  resetPassword: '/reset-password',
  /** Default email callback (`${origin}/auth/callback`). */
  callback: '/auth/callback',
  home: '/',
} as const

/** Signed-out users may open these; signed-in users are sent home. */
export const GUEST_ONLY_PATHS: readonly string[] = [
  AUTH_PATHS.login,
  AUTH_PATHS.signup,
  AUTH_PATHS.forgotPassword,
]

/**
 * Reachable signed out: email links arrive without a session. Signed-in users
 * may open `/reset-password` only with a session from a recovery or invite
 * link (see getAuthRedirectPath).
 */
export function isOpenAuthPath(pathname: string): boolean {
  return pathname.startsWith('/auth/') || pathname === AUTH_PATHS.resetPassword
}

export interface AuthRouteOptions {
  /**
   * Which paths need a session. Default: every path that is neither
   * guest-only nor an open auth path. An app that protects only part of the
   * site passes e.g. `(path) => path.startsWith('/admin')`.
   */
  isProtected?: (pathname: string) => boolean
  /** Paths signed-in users are sent away from. Default GUEST_ONLY_PATHS. */
  guestOnlyPaths?: readonly string[]
  /** Where signed-out users are sent. Default `/login`. */
  loginPath?: string
  /**
   * Where signed-in users on guest-only pages, or on `/reset-password` without
   * a recovery or invite session, are sent. Default `/`.
   */
  homePath?: string
}

/**
 * The page-redirect decision of a Rhino proxy: the path to send this request
 * to, or null to let it through.
 *
 * `canSetPassword` says the session came from a recovery or invite link.
 * Only such a session may open `/reset-password`, which sets a password
 * without asking for the current one. Any other signed-in user changes it on
 * the account page (ChangePasswordForm). getAuthRedirect derives it from the
 * cookie the auth callback sets.
 */
export function getAuthRedirectPath(
  pathname: string,
  signedIn: boolean,
  options: AuthRouteOptions = {},
  canSetPassword = false,
): string | null {
  const guestOnly = (options.guestOnlyPaths ?? GUEST_ONLY_PATHS).includes(pathname)
  const home = options.homePath ?? AUTH_PATHS.home

  if (signedIn) {
    if (guestOnly) return home
    if (pathname === AUTH_PATHS.resetPassword && !canSetPassword) return home
    return null
  }
  if (guestOnly || isOpenAuthPath(pathname)) return null

  const isProtected = options.isProtected ? options.isProtected(pathname) : true
  return isProtected ? (options.loginPath ?? AUTH_PATHS.login) : null
}
