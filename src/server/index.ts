// Server entry: @rhino-automotive-glass/auth-ui/server. For route handlers
// and proxy.ts / middleware.ts. No 'use client' directive and no React.

export { createAuthCallbackHandler } from './callback'
export type { AuthCallbackFailure, AuthCallbackOptions } from './callback'
export { createAuthProxy, getAuthRedirect, updateAuthSession } from './proxy'
export type { AuthClaims, AuthSession, AuthSessionOptions } from './proxy'
export {
  AUTH_PATHS,
  GUEST_ONLY_PATHS,
  MIN_PASSWORD_LENGTH,
  getAuthRedirectPath,
  isOpenAuthPath,
} from '../lib/auth-routes'
export type { AuthRouteOptions } from '../lib/auth-routes'
export { AUTH_CALLBACK_ERRORS, authCallbackErrorMessage } from '../lib/callback-errors'
export type { AuthCallbackErrorCode } from '../lib/callback-errors'
export { safeRedirectPath } from '../lib/safe-redirect'
export { AUTH_COOKIE_DOMAIN, getAuthCookieOptions } from '../lib/cookie-domain'
export {
  AuthDeploymentError,
  RHINO_LEGACY_COOKIE_MODE,
  authDeploymentFromEnv,
  createAuthDeployment,
  getAuthCallbackUrl,
  isDeploymentHost,
  resolveAuthRedirect,
} from '../lib/deployment'
export type {
  AuthCookieMode,
  AuthCookieOptions,
  AuthDeployment,
  AuthDeploymentEnv,
  ResolveAuthRedirectOptions,
} from '../lib/deployment'
