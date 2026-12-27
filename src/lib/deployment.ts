// One installation of the apps (one customer, one Supabase project), chosen
// at build or deployment time. Environment-neutral: no React, no Next.js, no
// globals. Imported by the client entry, the server entry and the
// `/deployment` entry, so browser and server code share one implementation.
//
// Nothing here reads process.env or request headers to decide which
// installation this is: the app passes the deployment it was built with.

import { AUTH_PATHS } from './auth-routes'

export type AuthCookieMode = 'host-only' | 'shared'

/**
 * The trusted configuration of one app instance of one installation.
 *
 * Build it once per app from build-time settings (see authDeploymentFromEnv)
 * and pass the same object to the browser client, the server client, the
 * proxy, the callback handler and the forms.
 */
export interface AuthDeployment {
  /**
   * Stable installation ID: lowercase slug, 3–40 characters, starting with a
   * letter, letters, digits and single internal hyphens (`customer-a`).
   * Names the session cookies, so changing it signs everyone out.
   */
  readonly customerId: string
  /** This app's canonical origin, e.g. `https://access.customer.com`. */
  readonly siteOrigin: string
  /**
   * The exact origins of every app of this installation (Access, Stock),
   * including `siteOrigin`. Cross-app destinations must be one of these.
   */
  readonly appOrigins: readonly string[]
  /**
   * `host-only` (default): each app has its own session cookie.
   * `shared`: one session cookie for every app under `cookieDomain`.
   */
  readonly cookieMode?: AuthCookieMode
  /**
   * Required with `shared`, refused with `host-only`: the dedicated domain
   * that contains every app origin of this installation and nothing else
   * (`apps.customer.com`, never `customer.com` or a hosting suffix).
   */
  readonly cookieDomain?: string
}

/** Variables read by authDeploymentFromEnv, by their environment names. */
export interface AuthDeploymentEnv {
  NEXT_PUBLIC_CUSTOMER_ID?: string
  NEXT_PUBLIC_SITE_URL?: string
  NEXT_PUBLIC_ACCESS_URL?: string
  NEXT_PUBLIC_STOCK_URL?: string
  NEXT_PUBLIC_AUTH_COOKIE_MODE?: string
  NEXT_PUBLIC_AUTH_COOKIE_DOMAIN?: string
  /**
   * Optional. When given, in every mode: the project's origin, with no path,
   * query or fragment, https unless it is a loopback project. Loopback apps
   * need a loopback project, and hosted apps a hosted one.
   */
  NEXT_PUBLIC_SUPABASE_URL?: string
}

/**
 * Cookie options for @supabase/ssr's `cookieOptions` (browser and server
 * clients) and for the proxy. `name` is the session storage key.
 */
export interface AuthCookieOptions {
  name?: string
  domain?: string
  path?: string
  sameSite?: 'lax'
  secure?: boolean
}

/** An invalid deployment, setting, destination or host. Never carries a secret. */
export class AuthDeploymentError extends Error {
  /** The setting or argument at fault, e.g. `siteOrigin`. */
  readonly field: string

  constructor(field: string, message: string) {
    super(`${field}: ${message}`)
    this.name = 'AuthDeploymentError'
    this.field = field
  }
}

/**
 * The Rhino zone of the legacy, deployment-less mode (cookie-domain.ts). No
 * other installation may serve an app from it: the Rhino apps there share
 * their session cookie with every host under it.
 */
const RHINO_DOMAIN = 'rhinoautoglass.mx'
const RHINO_CUSTOMER_ID = 'rhino'

/**
 * Hosting suffixes shared by unrelated tenants. A shared cookie on or under
 * one would reach other people's sites. Not exhaustive: the platform vets
 * every shared domain; this only catches the common mistakes.
 */
const SHARED_HOSTING_SUFFIXES: readonly string[] = [
  'vercel.app', 'vercel.dev', 'now.sh', 'netlify.app', 'netlify.com', 'herokuapp.com',
  'github.io', 'gitlab.io', 'pages.dev', 'workers.dev', 'web.app', 'firebaseapp.com',
  'appspot.com', 'azurewebsites.net', 'azurestaticapps.net', 'cloudfront.net',
  'amazonaws.com', 'amplifyapp.com', 'onrender.com', 'fly.dev', 'railway.app',
  'supabase.co', 'supabase.in', 'supabase.com', 'ngrok.io', 'ngrok.app', 'ngrok-free.app',
  'trycloudflare.com', 'loca.lt', 'deno.dev', 'glitch.me', 'repl.co', 'replit.app',
  'surge.sh', 'csb.app', 'vusercontent.net',
]

/**
 * Two-label public suffixes (`com.mx`): a domain directly below one is a
 * registrable apex, usually the public website. Not exhaustive.
 */
const SECOND_LEVEL_SUFFIXES: readonly string[] = [
  'com.mx', 'net.mx', 'org.mx', 'edu.mx', 'gob.mx', 'co.uk', 'org.uk', 'ac.uk', 'gov.uk',
  'com.br', 'net.br', 'org.br', 'com.ar', 'com.co', 'com.pe', 'com.ec', 'com.gt', 'com.ve',
  'com.uy', 'com.py', 'com.bo', 'com.sv', 'com.hn', 'com.ni', 'com.pa', 'com.do', 'com.cu',
  'com.au', 'net.au', 'org.au', 'co.nz', 'co.jp', 'co.kr', 'com.cn', 'com.tw', 'com.hk',
  'com.sg', 'co.in', 'co.za', 'com.es', 'com.tr',
]

const CUSTOMER_ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/
// Visible ASCII only: no spaces, tabs, newlines or non-ASCII, which the URL
// parser would silently drop or rewrite.
const VISIBLE_ASCII = /^[\x21-\x7e]+$/
const MAX_URL_LENGTH = 2048
const MAX_APP_ORIGINS = 16

/** A deployment after validation, with everything derived from it. */
export interface ResolvedAuthDeployment {
  readonly customerId: string
  readonly siteOrigin: string
  /** `URL.host` of siteOrigin: hostname, and the port unless default. */
  readonly siteHost: string
  readonly siteHostname: string
  readonly appOrigins: readonly string[]
  readonly cookieMode: AuthCookieMode
  readonly cookieDomain?: string
  /** True when every origin is a loopback test origin. */
  readonly loopback: boolean
  /** Secure cookies: siteOrigin is https. */
  readonly secure: boolean
  readonly sessionCookieName: string
  readonly setPasswordCookieName: string
}

/**
 * Loopback names an app origin may use: `localhost` and `*.localhost`. Not
 * 127.0.0.1 or [::1]: Next.js rewrites those to `localhost` in request URLs,
 * so the host check could not tell them apart, while browsers keep separate
 * cookies for each.
 */
function isLoopbackAppHostname(hostname: string): boolean {
  return hostname === 'localhost' || (hostname.endsWith('.localhost') && isValidDnsName(hostname))
}

/** Any loopback host, for the Supabase URL (the CLI serves 127.0.0.1). */
function isLoopbackHostname(hostname: string): boolean {
  return isLoopbackAppHostname(hostname) || /^127(?:\.\d{1,3}){3}$/.test(hostname) || hostname === '[::1]'
}

function isValidDnsName(name: string): boolean {
  return name.length <= 253 && name.split('.').every((label) => LABEL.test(label))
}

function within(hostname: string, domain: string): boolean {
  return hostname === domain || hostname.endsWith(`.${domain}`)
}

/**
 * The URL of an origin already written canonically (letter case may differ,
 * one trailing slash is optional), or an error: no credentials, path, query,
 * fragment, default port, dot segments, whitespace or non-ASCII (use
 * punycode), and nothing the URL parser would silently rewrite. Shared by app
 * origins and the Supabase project URL, whose host rules differ. Messages
 * never repeat the value.
 */
function parseCanonicalOrigin(value: unknown, field: string): URL {
  if (typeof value !== 'string' || value === '') {
    throw new AuthDeploymentError(field, 'is required')
  }
  if (value.length > MAX_URL_LENGTH || !VISIBLE_ASCII.test(value) || value.includes('\\')) {
    throw new AuthDeploymentError(field, 'must be an ASCII origin without spaces or backslashes')
  }

  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new AuthDeploymentError(field, 'must be an absolute origin such as https://app.example.com')
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new AuthDeploymentError(field, 'must use https')
  }
  if (url.username || url.password || value.includes('@')) {
    throw new AuthDeploymentError(field, 'must not contain credentials')
  }
  if (/[?#]/.test(value) || url.pathname !== '/') {
    throw new AuthDeploymentError(field, 'must be an origin, with no path, query or fragment')
  }
  if (value.toLowerCase().replace(/\/$/, '') !== url.origin) {
    // Default ports, dot segments and other forms the parser rewrites.
    throw new AuthDeploymentError(field, 'must be written canonically: scheme, hostname and any non-default port, as the browser shows them')
  }

  if (url.hostname.endsWith('.')) {
    throw new AuthDeploymentError(field, 'must not end the hostname with a dot')
  }
  return url
}

/** A public host: a fully qualified DNS name, not an IP address. */
function assertPublicHostname(hostname: string, field: string): void {
  if (IPV4.test(hostname) || hostname.startsWith('[')) {
    throw new AuthDeploymentError(field, 'must use a hostname, not an IP address')
  }
  if (!hostname.includes('.') || !isValidDnsName(hostname)) {
    throw new AuthDeploymentError(field, 'must use a fully qualified hostname')
  }
}

/** The origin of one of the installation's apps, or an error. */
function parseOrigin(value: unknown, field: string): { origin: string; url: URL; loopback: boolean } {
  const url = parseCanonicalOrigin(value, field)
  const hostname = url.hostname
  const loopback = isLoopbackAppHostname(hostname)
  if (isLoopbackHostname(hostname) && !loopback) {
    throw new AuthDeploymentError(field, 'must use localhost, not a loopback IP address')
  }
  if (!loopback) assertPublicHostname(hostname, field)
  if (url.protocol === 'http:' && !loopback) {
    throw new AuthDeploymentError(field, 'must use https (http only for loopback test origins)')
  }

  return { origin: url.origin, url, loopback }
}

function validateCookieDomain(value: unknown, loopback: boolean): string {
  const field = 'cookieDomain'
  if (typeof value !== 'string' || value === '') {
    throw new AuthDeploymentError(field, 'is required when cookieMode is shared')
  }
  const domain = value.toLowerCase()
  if (domain.startsWith('.') || domain.endsWith('.') || !isValidDnsName(domain)) {
    throw new AuthDeploymentError(field, 'must be a plain domain name such as apps.customer.com')
  }
  if (IPV4.test(domain)) {
    throw new AuthDeploymentError(field, 'must not be an IP address')
  }

  const labels = domain.split('.')
  if (loopback) {
    // Local shared-session tests: <customer>.localhost and below.
    if (!domain.endsWith('.localhost') || labels.length < 2) {
      throw new AuthDeploymentError(field, 'must be below .localhost for loopback test origins')
    }
    return domain
  }

  if (domain.endsWith('.localhost') || domain === 'localhost') {
    throw new AuthDeploymentError(field, 'must not be a loopback domain for https origins')
  }
  if (SHARED_HOSTING_SUFFIXES.some((suffix) => within(domain, suffix))) {
    throw new AuthDeploymentError(field, 'must not be on a shared hosting suffix')
  }
  const lastTwo = labels.slice(-2).join('.')
  const apexLabels = SECOND_LEVEL_SUFFIXES.includes(lastTwo) ? 3 : 2
  if (labels.length <= apexLabels) {
    // An apex usually hosts the public website, which must never receive
    // the session cookie.
    throw new AuthDeploymentError(field, 'must be a dedicated subdomain, not a registrable apex domain')
  }
  return domain
}

/**
 * FNV-1a, 32 bits, as 8 hex digits. Deterministic in every runtime, so the
 * browser and the server derive the same cookie names.
 */
function shortHash(text: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

/**
 * Validates a deployment and derives its cookie names. Throws
 * AuthDeploymentError. Called by every helper that takes a deployment, so a
 * plain object literal is checked exactly like one from createAuthDeployment.
 */
export function resolveAuthDeployment(deployment: AuthDeployment): ResolvedAuthDeployment {
  if (!deployment || typeof deployment !== 'object') {
    throw new AuthDeploymentError('deployment', 'must be an object')
  }

  const { customerId } = deployment
  if (
    typeof customerId !== 'string' ||
    customerId.length < 3 ||
    customerId.length > 40 ||
    !CUSTOMER_ID.test(customerId)
  ) {
    throw new AuthDeploymentError(
      'customerId',
      'must be a lowercase slug of 3–40 characters starting with a letter (letters, digits, single hyphens)',
    )
  }

  const site = parseOrigin(deployment.siteOrigin, 'siteOrigin')

  const rawOrigins = deployment.appOrigins
  if (!Array.isArray(rawOrigins) || rawOrigins.length === 0) {
    throw new AuthDeploymentError('appOrigins', 'must list every app origin, siteOrigin included')
  }
  if (rawOrigins.length > MAX_APP_ORIGINS) {
    throw new AuthDeploymentError('appOrigins', `must list at most ${MAX_APP_ORIGINS} origins`)
  }
  const apps = rawOrigins.map((value, index) => parseOrigin(value, `appOrigins[${index}]`))
  const appOrigins = apps.map(({ origin }) => origin)
  if (new Set(appOrigins).size !== appOrigins.length) {
    throw new AuthDeploymentError('appOrigins', 'must not list an origin twice')
  }
  if (!appOrigins.includes(site.origin)) {
    throw new AuthDeploymentError('appOrigins', 'must include siteOrigin')
  }

  const loopbackCount = apps.filter(({ loopback }) => loopback).length
  if (loopbackCount !== 0 && loopbackCount !== apps.length) {
    // A local test origin next to a real one is a configuration mistake.
    throw new AuthDeploymentError('appOrigins', 'must be all loopback test origins or all https origins')
  }
  const loopback = loopbackCount === apps.length

  if (customerId !== RHINO_CUSTOMER_ID) {
    for (const [index, { url }] of apps.entries()) {
      if (within(url.hostname, RHINO_DOMAIN)) {
        throw new AuthDeploymentError(`appOrigins[${index}]`, 'is in the Rhino domain, which only the rhino installation may use')
      }
    }
  }

  const cookieMode = deployment.cookieMode ?? 'host-only'
  if (cookieMode !== 'host-only' && cookieMode !== 'shared') {
    throw new AuthDeploymentError('cookieMode', 'must be host-only or shared')
  }

  let cookieDomain: string | undefined
  if (cookieMode === 'host-only') {
    if (deployment.cookieDomain !== undefined) {
      throw new AuthDeploymentError('cookieDomain', 'is only allowed with cookieMode shared')
    }
  } else {
    cookieDomain = validateCookieDomain(deployment.cookieDomain, loopback)
    if (customerId !== RHINO_CUSTOMER_ID && within(cookieDomain, RHINO_DOMAIN)) {
      throw new AuthDeploymentError('cookieDomain', 'is in the Rhino domain, which only the rhino installation may use')
    }
    for (const [index, { url }] of apps.entries()) {
      if (!within(url.hostname, cookieDomain)) {
        throw new AuthDeploymentError(`appOrigins[${index}]`, 'must be inside cookieDomain when cookieMode is shared')
      }
    }
  }

  const appKey = shortHash(site.origin)
  return {
    customerId,
    siteOrigin: site.origin,
    siteHost: site.url.host,
    siteHostname: site.url.hostname,
    appOrigins,
    cookieMode,
    cookieDomain,
    loopback,
    secure: site.url.protocol === 'https:',
    // Shared: one name for every app of the installation. Host-only: one per
    // app, so apps on the same hostname (localhost ports share cookies) never
    // read or clear each other's session.
    sessionCookieName:
      cookieMode === 'shared' ? `sb-${customerId}-auth-token` : `sb-${customerId}-${appKey}-auth-token`,
    setPasswordCookieName: `sb-${customerId}-${appKey}-set-password`,
  }
}

/**
 * Validates and normalizes a deployment (canonical origins, cookieMode
 * filled in) and returns a frozen copy. Throws AuthDeploymentError.
 */
export function createAuthDeployment(input: AuthDeployment): AuthDeployment {
  const resolved = resolveAuthDeployment(input)
  return Object.freeze({
    customerId: resolved.customerId,
    siteOrigin: resolved.siteOrigin,
    appOrigins: Object.freeze([...resolved.appOrigins]),
    cookieMode: resolved.cookieMode,
    ...(resolved.cookieDomain ? { cookieDomain: resolved.cookieDomain } : {}),
  })
}

/** NEXT_PUBLIC_AUTH_COOKIE_MODE value of the explicit Rhino compatibility mode. */
export const RHINO_LEGACY_COOKIE_MODE = 'rhino-legacy'

/**
 * The deployment described by the standard build-time variables:
 *
 * | Variable | Use |
 * | --- | --- |
 * | `NEXT_PUBLIC_CUSTOMER_ID` | customerId (required) |
 * | `NEXT_PUBLIC_SITE_URL` | siteOrigin: this app's origin (required) |
 * | `NEXT_PUBLIC_ACCESS_URL` | Access's origin (required) |
 * | `NEXT_PUBLIC_STOCK_URL` | Stock's origin, only when Stock is enabled |
 * | `NEXT_PUBLIC_AUTH_COOKIE_MODE` | `host-only` (default), `shared`, or `rhino-legacy` |
 * | `NEXT_PUBLIC_AUTH_COOKIE_DOMAIN` | cookieDomain, with `shared` only |
 * | `NEXT_PUBLIC_SUPABASE_URL` | optional; checked, not returned |
 *
 * Pass the variables with literal names, so Next.js inlines them into client
 * bundles (`process.env[name]` and `process.env` itself are not inlined):
 *
 * ```ts
 * authDeploymentFromEnv({
 *   NEXT_PUBLIC_CUSTOMER_ID: process.env.NEXT_PUBLIC_CUSTOMER_ID,
 *   NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
 *   // …
 * })
 * ```
 *
 * Returns `undefined` only for the explicit Rhino compatibility mode
 * (`NEXT_PUBLIC_AUTH_COOKIE_MODE=rhino-legacy` with
 * `NEXT_PUBLIC_CUSTOMER_ID=rhino`): the package's legacy behavior, exactly
 * as in 0.9.x. URLs given in that mode are still validated. Missing or
 * invalid settings throw AuthDeploymentError; there is no fallback to Rhino,
 * VERCEL_URL or request headers. Empty strings count as unset. Messages name
 * the variable, never its value.
 */
export function authDeploymentFromEnv(env: AuthDeploymentEnv): AuthDeployment | undefined {
  if (!env || typeof env !== 'object') {
    throw new AuthDeploymentError('env', 'must be an object of NEXT_PUBLIC_* values')
  }
  const read = (name: keyof AuthDeploymentEnv): string | undefined => {
    const value = env[name]
    if (value === undefined || value === null || value === '') return undefined
    if (typeof value !== 'string') throw new AuthDeploymentError(name, 'must be a string')
    return value
  }

  const mode = read('NEXT_PUBLIC_AUTH_COOKIE_MODE')
  const customerId = read('NEXT_PUBLIC_CUSTOMER_ID')
  const cookieDomain = read('NEXT_PUBLIC_AUTH_COOKIE_DOMAIN')

  if (mode === RHINO_LEGACY_COOKIE_MODE) {
    if (customerId !== RHINO_CUSTOMER_ID) {
      throw new AuthDeploymentError('NEXT_PUBLIC_AUTH_COOKIE_MODE', 'rhino-legacy requires NEXT_PUBLIC_CUSTOMER_ID=rhino')
    }
    if (cookieDomain !== undefined) {
      throw new AuthDeploymentError('NEXT_PUBLIC_AUTH_COOKIE_DOMAIN', 'must be unset with rhino-legacy (the legacy zone is built in)')
    }
    // Origins are not used in this mode, but a typo still fails the build.
    const isLocal = (name: 'NEXT_PUBLIC_SITE_URL' | 'NEXT_PUBLIC_ACCESS_URL' | 'NEXT_PUBLIC_STOCK_URL') => {
      const value = read(name)
      return value === undefined ? undefined : parseOrigin(value, name).loopback
    }
    const siteLocal = isLocal('NEXT_PUBLIC_SITE_URL')
    const appsLocal = [isLocal('NEXT_PUBLIC_ACCESS_URL'), isLocal('NEXT_PUBLIC_STOCK_URL')].filter(
      (value) => value !== undefined,
    )
    const projectUrl = read('NEXT_PUBLIC_SUPABASE_URL')
    if (projectUrl !== undefined) {
      const project = parseProjectOrigin(projectUrl, 'NEXT_PUBLIC_SUPABASE_URL')
      // The site URL is optional here and Rhino's production leaves it unset.
      // Without it, app URLs that are all loopback still mark a local test,
      // but a hosted one does not say where this app runs (it may be a link
      // to another Rhino app), so the project is not compared with anything.
      const local = siteLocal ?? (appsLocal.length > 0 && appsLocal.every(Boolean) ? true : undefined)
      if (local !== undefined) assertProjectFits(project, local, 'NEXT_PUBLIC_SUPABASE_URL')
    }
    return undefined
  }

  if (mode !== undefined && mode !== 'host-only' && mode !== 'shared') {
    throw new AuthDeploymentError('NEXT_PUBLIC_AUTH_COOKIE_MODE', 'must be host-only, shared or rhino-legacy')
  }
  if (customerId === undefined) {
    throw new AuthDeploymentError('NEXT_PUBLIC_CUSTOMER_ID', 'is required')
  }

  const site = parseOrigin(read('NEXT_PUBLIC_SITE_URL'), 'NEXT_PUBLIC_SITE_URL').origin
  const access = parseOrigin(read('NEXT_PUBLIC_ACCESS_URL'), 'NEXT_PUBLIC_ACCESS_URL').origin
  const stockValue = read('NEXT_PUBLIC_STOCK_URL')
  const stock = stockValue === undefined ? undefined : parseOrigin(stockValue, 'NEXT_PUBLIC_STOCK_URL').origin

  if (stock === access) {
    throw new AuthDeploymentError('NEXT_PUBLIC_STOCK_URL', 'must differ from NEXT_PUBLIC_ACCESS_URL')
  }
  if (site !== access && site !== stock) {
    throw new AuthDeploymentError('NEXT_PUBLIC_SITE_URL', 'must equal NEXT_PUBLIC_ACCESS_URL or NEXT_PUBLIC_STOCK_URL')
  }

  const wrap = <T>(build: () => T): T => {
    try {
      return build()
    } catch (error) {
      if (error instanceof AuthDeploymentError) {
        const name = ENV_NAMES[error.field]
        if (name) throw new AuthDeploymentError(name, error.message.slice(error.field.length + 2))
      }
      throw error
    }
  }

  const deployment = wrap(() =>
    createAuthDeployment({
      customerId,
      siteOrigin: site,
      appOrigins: stock === undefined ? [access] : [access, stock],
      cookieMode: (mode ?? 'host-only') as AuthCookieMode,
      ...(cookieDomain === undefined ? {} : { cookieDomain }),
    }),
  )

  const supabaseUrl = read('NEXT_PUBLIC_SUPABASE_URL')
  if (supabaseUrl !== undefined) assertSupabaseUrl(supabaseUrl, deployment, 'NEXT_PUBLIC_SUPABASE_URL')
  return deployment
}

const ENV_NAMES: Record<string, string> = {
  customerId: 'NEXT_PUBLIC_CUSTOMER_ID',
  siteOrigin: 'NEXT_PUBLIC_SITE_URL',
  appOrigins: 'NEXT_PUBLIC_ACCESS_URL',
  'appOrigins[0]': 'NEXT_PUBLIC_ACCESS_URL',
  'appOrigins[1]': 'NEXT_PUBLIC_STOCK_URL',
  cookieMode: 'NEXT_PUBLIC_AUTH_COOKIE_MODE',
  cookieDomain: 'NEXT_PUBLIC_AUTH_COOKIE_DOMAIN',
}

/**
 * The Supabase project's origin, or an error: canonical like an app origin,
 * https on a fully qualified hostname (`<ref>.supabase.co` or a custom
 * domain), or http or https on a loopback host for local projects. Unlike an
 * app, a local project may be on 127.0.0.1 or [::1], as the Supabase CLI
 * serves it. Never uses the network.
 */
function parseProjectOrigin(value: unknown, field: string): { loopback: boolean } {
  const url = parseCanonicalOrigin(value, field)
  const loopback = isLoopbackHostname(url.hostname)
  if (!loopback) {
    assertPublicHostname(url.hostname, field)
    if (url.protocol !== 'https:') {
      throw new AuthDeploymentError(field, 'must use https (http only for a loopback project)')
    }
  }
  return { loopback }
}

/** Local apps use a local project, hosted apps a hosted one. */
function assertProjectFits(project: { loopback: boolean }, appsLoopback: boolean, field: string): void {
  if (project.loopback === appsLoopback) return
  throw new AuthDeploymentError(
    field,
    appsLoopback
      ? 'must be a loopback project for loopback app origins'
      : 'must be an https project URL, not a loopback project, for https app origins',
  )
}

/**
 * The Supabase URL must be a project origin that fits the deployment: a
 * hosted (https) deployment never talks to a local project, and a local test
 * deployment never to a hosted one.
 */
export function assertSupabaseUrl(
  supabaseUrl: unknown,
  deployment: AuthDeployment,
  field = 'supabaseUrl',
): void {
  const { loopback } = resolveAuthDeployment(deployment)
  assertProjectFits(parseProjectOrigin(supabaseUrl, field), loopback, field)
}

const REQUEST_HOST = /^(\[[0-9a-f:.]+\]|[a-z0-9-]+(?:\.[a-z0-9-]+)*)(?::(\d{1,5}))?$/

/**
 * `host` lowercased, with the port dropped when it is the default for the
 * site's scheme, and whether it named a port at all; null when it is not a
 * plain host[:port].
 */
function normalizeHost(host: string, secure: boolean): { host: string; hasPort: boolean } | null {
  const lower = host.toLowerCase()
  const match = REQUEST_HOST.exec(lower)
  if (!match) return null
  const [, hostname, port] = match
  if (port === undefined) return { host: hostname, hasPort: false }
  const defaultPort = secure ? '443' : '80'
  return { host: port === defaultPort ? hostname : `${hostname}:${port}`, hasPort: true }
}

/**
 * True when `host` (a Host header or `URL.host`: hostname and optional port)
 * is this app's site. Case-insensitive; a default port is ignored; anything
 * else (another port, a trailing dot, another app of the installation, a
 * malformed value) is refused.
 */
export function isDeploymentHost(host: string | null | undefined, deployment: AuthDeployment): boolean {
  const resolved = resolveAuthDeployment(deployment)
  return typeof host === 'string' && normalizeHost(host, resolved.secure)?.host === resolved.siteHost
}

/**
 * Whether a request is for this app's site: its Host header, which is what
 * the browser asked for, must name it. The request URL decides only when
 * there is no Host header. Next.js does not take the URL from the header:
 * `next start` and `next dev` build it from the hostname the server is bound
 * to (default localhost), and NextURL rewrites 127.0.0.1 and [::1] to
 * localhost. Nothing is ever built from either value.
 */
export function isRequestForDeployment(headers: Headers, urlHost: string, deployment: AuthDeployment): boolean {
  return isDeploymentHost(headers.get('host') ?? urlHost, deployment)
}

/** Cookie options for a deployment; see getAuthCookieOptions. */
export function deploymentCookieOptions(
  host: string | null | undefined,
  deployment: AuthDeployment,
): AuthCookieOptions {
  const resolved = resolveAuthDeployment(deployment)
  if (host !== null && host !== undefined) {
    const normalized = normalizeHost(host, resolved.secure)
    // window.location.hostname has no port; a Host header has one unless
    // it is the default.
    const ours =
      normalized !== null &&
      (normalized.host === resolved.siteHost ||
        (!normalized.hasPort && normalized.host === resolved.siteHostname))
    if (!ours) {
      throw new AuthDeploymentError('host', 'is not this deployment’s site; no auth cookies are written for it')
    }
  }
  return {
    name: resolved.sessionCookieName,
    path: '/',
    sameSite: 'lax',
    secure: resolved.secure,
    ...(resolved.cookieDomain ? { domain: resolved.cookieDomain } : {}),
  }
}

/**
 * True when `path` is a path on `origin` that stays there when parsed again:
 * it starts with exactly one slash and the parser cannot turn it into
 * `//host` (dot segments such as `/.//host` normalize to that).
 */
export function isSameOriginPath(path: string, origin: string): boolean {
  if (!path.startsWith('/') || path.startsWith('//') || path.startsWith('/\\')) return false
  try {
    return new URL(path, origin).origin === new URL(origin).origin
  } catch {
    return false
  }
}

/** A route option such as loginPath: a plain same-origin path, or an error. */
export function assertRoutePath(path: unknown, field: string): string {
  if (
    typeof path !== 'string' ||
    !VISIBLE_ASCII.test(path) ||
    /[?#\\]/.test(path) ||
    !isSameOriginPath(path, 'https://route.invalid') ||
    new URL(path, 'https://route.invalid').pathname !== path
  ) {
    throw new AuthDeploymentError(field, 'must be a plain same-origin path such as /login')
  }
  return path
}

export interface ResolveAuthRedirectOptions {
  /** Returned for anything refused. Default `/`. Must be a same-origin path. */
  fallback?: string
  /**
   * Also accept an absolute URL on another app of this installation
   * (`appOrigins`), returned as an absolute URL. Default false: only paths
   * on siteOrigin.
   */
  allowAppOrigins?: boolean
}

/**
 * Where to send the user after signing in or opening an email link:
 * `value` as a path on this app's site, or, with `allowAppOrigins`, an
 * absolute URL on another app of the installation; otherwise `fallback`.
 *
 * Refused: missing values, control characters, backslashes, surrounding
 * spaces, credentials, non-HTTP schemes, unknown origins and any path that
 * would change origin when parsed again (`/.//host`). The result is checked
 * after normalization.
 */
export function resolveAuthRedirect(
  value: string | null | undefined,
  deployment: AuthDeployment,
  options: ResolveAuthRedirectOptions = {},
): string {
  const resolved = resolveAuthDeployment(deployment)
  const fallback = options.fallback ?? AUTH_PATHS.home
  if (!isSameOriginPath(fallback, resolved.siteOrigin)) {
    throw new AuthDeploymentError('fallback', 'must be a same-origin path')
  }

  if (typeof value !== 'string' || value === '' || value.length > MAX_URL_LENGTH) return fallback
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\]/.test(value) || value.trim() !== value) return fallback

  let url: URL
  try {
    url = new URL(value, resolved.siteOrigin)
  } catch {
    return fallback
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return fallback
  if (url.username || url.password) return fallback

  if (url.origin === resolved.siteOrigin) {
    const path = `${url.pathname}${url.search}${url.hash}`
    return isSameOriginPath(path, resolved.siteOrigin) ? path : fallback
  }

  if (options.allowAppOrigins && resolved.appOrigins.includes(url.origin)) {
    if (url.pathname.startsWith('//')) return fallback
    const href = url.href
    return new URL(href).origin === url.origin ? href : fallback
  }

  return fallback
}

/**
 * The email callback URL (`<origin>/auth/callback`) for signup, recovery,
 * resend and invitation emails: this app's by default, or another app of the
 * installation's with `origin` (for example, Access inviting users to land in
 * Stock). Throws AuthDeploymentError for an origin outside the installation.
 * The URL must also be in the Supabase project's Redirect URLs.
 */
export function getAuthCallbackUrl(
  deployment: AuthDeployment,
  options: { origin?: string } = {},
): string {
  const resolved = resolveAuthDeployment(deployment)
  let target = resolved.siteOrigin
  if (options.origin !== undefined) {
    const origin = parseOrigin(options.origin, 'origin').origin
    if (!resolved.appOrigins.includes(origin)) {
      throw new AuthDeploymentError('origin', 'is not an app origin of this installation')
    }
    target = origin
  }
  return `${target}${AUTH_PATHS.callback}`
}

/**
 * An app-supplied email redirect (a form's `redirectTo`), checked against the
 * deployment: an absolute http(s) URL on one of the installation's apps, with
 * no credentials or fragment and a path that stays on that origin. Without
 * one, this app's callback. Throws AuthDeploymentError.
 */
export function resolveEmailRedirect(
  redirectTo: string | undefined,
  deployment: AuthDeployment,
  next?: string,
): string {
  const resolved = resolveAuthDeployment(deployment)
  if (redirectTo === undefined) {
    const url = new URL(AUTH_PATHS.callback, resolved.siteOrigin)
    if (next) url.searchParams.set('next', assertRoutePath(next, 'resetPath'))
    return url.toString()
  }

  if (typeof redirectTo !== 'string' || !VISIBLE_ASCII.test(redirectTo) || redirectTo.includes('\\')) {
    throw new AuthDeploymentError('redirectTo', 'must be an absolute URL on an app of this installation')
  }
  let url: URL
  try {
    url = new URL(redirectTo)
  } catch {
    throw new AuthDeploymentError('redirectTo', 'must be an absolute URL on an app of this installation')
  }
  if (
    (url.protocol !== 'https:' && url.protocol !== 'http:') ||
    url.username ||
    url.password ||
    url.hash ||
    !resolved.appOrigins.includes(url.origin) ||
    !isSameOriginPath(`${url.pathname}${url.search}`, url.origin)
  ) {
    throw new AuthDeploymentError('redirectTo', 'must be an absolute URL on an app of this installation')
  }
  return url.toString()
}

const CHUNK = /^(.*)[.](0|[1-9][0-9]*)$/

/**
 * Whether a cookie name is the session cookie or one of its chunks
 * (`name.0`, `name.1`), the way @supabase/ssr splits large sessions.
 */
export function isSessionCookieName(name: string, sessionCookieName: string): boolean {
  return name === sessionCookieName || CHUNK.exec(name)?.[1] === sessionCookieName
}
