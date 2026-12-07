// Route conventions shared by every Rhino app. Environment-neutral: imported
// by the client entry and by the server entry (proxy, callback handler).

/** Default minimum password length for SignupForm, UpdatePasswordForm and ChangePasswordForm. */
export const MIN_PASSWORD_LENGTH = 8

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
 * Reachable with or without a session: email links arrive signed out, and a
 * recovery session counts as signed in.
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
  /** Where signed-in users on guest-only pages are sent. Default `/`. */
  homePath?: string
}

/**
 * The page-redirect decision of a Rhino proxy: the path to send this request
 * to, or null to let it through.
 */
export function getAuthRedirectPath(
  pathname: string,
  signedIn: boolean,
  options: AuthRouteOptions = {},
): string | null {
  const guestOnly = (options.guestOnlyPaths ?? GUEST_ONLY_PATHS).includes(pathname)

  if (signedIn) return guestOnly ? (options.homePath ?? AUTH_PATHS.home) : null
  if (guestOnly || isOpenAuthPath(pathname)) return null

  const isProtected = options.isProtected ? options.isProtected(pathname) : true
  return isProtected ? (options.loginPath ?? AUTH_PATHS.login) : null
}
