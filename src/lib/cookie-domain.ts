/**
 * The zone every Rhino app is served from in production, with Rhino Access at
 * its top (`app.rhinoautoglass.mx`) and each other app one level below
 * (`code.app.rhinoautoglass.mx`). A session cookie scoped to it is read by
 * every app, so one sign-in covers them all. The public site
 * (`rhinoautoglass.mx`, `www`) is outside it and never receives the cookie.
 */
export const AUTH_COOKIE_DOMAIN = 'app.rhinoautoglass.mx'

/**
 * Cookie options for the app's Supabase clients and the proxy: the shared
 * zone as the cookie domain when `host` is in it, otherwise nothing, so the
 * cookie stays host-only as before.
 *
 * The domain must only be set on hosts in the zone: a browser rejects a cookie
 * whose domain does not match the page, which would break sign-in on
 * `*.vercel.app`, preview deployments and localhost.
 *
 * Pass `request.nextUrl.hostname` in route handlers and the proxy,
 * `(await headers()).get('host')` in the server client, and
 * `window.location.hostname` in the browser client (undefined while a client
 * component renders on the server).
 */
export function getAuthCookieOptions(host: string | null | undefined): { domain?: string } {
  if (!host) return {}

  let name = host.trim().toLowerCase()
  // A bracketed IPv6 literal is never in the zone; its colons are not a port.
  if (name.startsWith('[')) return {}
  name = name.replace(/:\d+$/, '').replace(/\.$/, '')

  return name === AUTH_COOKIE_DOMAIN || name.endsWith(`.${AUTH_COOKIE_DOMAIN}`)
    ? { domain: AUTH_COOKIE_DOMAIN }
    : {}
}
