// Deployment entry: @rhino-automotive-glass/auth-ui/deployment. Plain
// functions with no React, no Next.js and no 'use client', so one module of
// the app (lib/auth/deployment.ts) can build the deployment for the proxy,
// route handlers, server components, client components and next.config.ts.

export {
  AuthDeploymentError,
  RHINO_LEGACY_COOKIE_MODE,
  authDeploymentFromEnv,
  createAuthDeployment,
  getAuthCallbackUrl,
  isDeploymentHost,
  resolveAuthRedirect,
} from './lib/deployment'
export type {
  AuthCookieMode,
  AuthCookieOptions,
  AuthDeployment,
  AuthDeploymentEnv,
  ResolveAuthRedirectOptions,
} from './lib/deployment'
export { AUTH_COOKIE_DOMAIN, getAuthCookieOptions } from './lib/cookie-domain'
export { safeRedirectPath } from './lib/safe-redirect'
export { AUTH_PATHS } from './lib/auth-routes'
