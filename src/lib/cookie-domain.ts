import { deploymentCookieOptions, type AuthCookieOptions, type AuthDeployment } from './deployment'

/**
 * The zone every Rhino app is served from in production, with Rhino Access at
 * its top (`app.rhinoautoglass.mx`) and each other app one level below
 * (`code.app.rhinoautoglass.mx`). A session cookie scoped to it is read by
 * every app, so one sign-in covers them all. The public site
 * (`rhinoautoglass.mx`, `www`) is outside it and never receives the cookie.
 */
export const AUTH_COOKIE_DOMAIN = 'app.rhinoautoglass.mx'

/**
 * Cookie options for the app's Supabase clients and the proxy.
 *
 * Without a deployment (legacy mode, unchanged since 0.8.0): the shared Rhino
 * zone as the cookie domain when `host` is in it, otherwise nothing, so the
 * cookie stays host-only. The domain must only be set on hosts in the zone:
 * a browser rejects a cookie whose domain does not match the page, which
 * would break sign-in on `*.vercel.app`, preview deployments and localhost.
 *
 * With a deployment: the installation's session cookie name, `path: '/'`,
 * `sameSite: 'lax'`, `secure` on https, and the deployment's `cookieDomain`
 * in shared mode. The result depends only on the deployment, never on the
 * request; `host` is checked against the deployment's site instead, and a
 * host that is not this app's site throws AuthDeploymentError, so no client
 * ever writes auth cookies for a host it does not serve. Pass `undefined`
 * where no host is known (a client component rendering on the server).
 *
 * Pass `(await headers()).get('host')` in the server client and
 * `window.location.host` in the browser client (undefined while a client
 * component renders on the server). With a deployment do not pass
 * `request.nextUrl.host`: Next.js may build it from the server's bind address.
 */
export function getAuthCookieOptions(host: string | null | undefined): { domain?: string }
export function getAuthCookieOptions(
  host: string | null | undefined,
  deployment: AuthDeployment | undefined,
): AuthCookieOptions
export function getAuthCookieOptions(
  host: string | null | undefined,
  deployment?: AuthDeployment,
): AuthCookieOptions {
  if (deployment !== undefined) return deploymentCookieOptions(host, deployment)
  return legacyCookieOptions(host)
}

function legacyCookieOptions(host: string | null | undefined): { domain?: string } {
  if (!host) return {}

  let name = host.trim().toLowerCase()
  // A bracketed IPv6 literal is never in the zone; its colons are not a port.
  if (name.startsWith('[')) return {}
  name = name.replace(/:\d+$/, '').replace(/\.$/, '')

  return name === AUTH_COOKIE_DOMAIN || name.endsWith(`.${AUTH_COOKIE_DOMAIN}`)
    ? { domain: AUTH_COOKIE_DOMAIN }
    : {}
}
