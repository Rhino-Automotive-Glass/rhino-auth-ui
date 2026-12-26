// @vitest-environment node
//
// Session matrix with the real @supabase/ssr and supabase-js: browser clients
// in jsdom windows that share one cookie jar (browser cookie rules: domains,
// Secure, and ports ignored, so localhost:3301 and localhost:3302 see each
// other's cookies), the real proxy and callback handler, and a synthetic
// in-memory Auth endpoint per Supabase project. Both local projects listen on
// the same hostname (127.0.0.1), as two local Supabase stacks do.
//
// Synthetic data only: fake users, fake tokens, no network.
import { createBrowserClient, createServerClient, type CookieOptions } from '@supabase/ssr'
import type { SupabaseClient } from '@supabase/supabase-js'
import { serialize } from 'cookie'
import { CookieJar, JSDOM, type JarCookie } from 'jsdom'
import { NextRequest, type NextResponse } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getAuthCookieOptions } from '../lib/cookie-domain'
import { getAuthCallbackUrl, resolveAuthDeployment, type AuthDeployment } from '../lib/deployment'
import { createAuthCallbackHandler } from '../server/callback'
import { createAuthProxy, updateAuthSession } from '../server/proxy'

// ---------------------------------------------------------------- fake Auth

// Web APIs only (no Node types in this package).
function base64url(bytes: Uint8Array): string {
  let binary = ''
  bytes.forEach((byte) => (binary += String.fromCharCode(byte)))
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
const b64url = (value: unknown) => base64url(new TextEncoder().encode(JSON.stringify(value)))
function decodeJwtPayload(token: string): Record<string, unknown> {
  const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
  const binary = atob(part.padEnd(part.length + ((4 - (part.length % 4)) % 4), '='))
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0))))
}
async function sha256url(text: string): Promise<string> {
  return base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))))
}
const randomUUID = () => crypto.randomUUID()

interface FakeUser {
  id: string
  email: string
  password: string
}

/** A tiny Supabase Auth: password grant, refresh, user, logout, PKCE recovery. */
class FakeAuth {
  readonly users: FakeUser[] = []
  readonly access = new Map<string, string>() // access token → user id
  readonly refresh = new Map<string, string>() // refresh token → user id
  readonly codes = new Map<string, { userId: string; challenge: string }>()
  readonly validated: string[] = [] // access tokens checked by GET /user
  lastCode: string | null = null

  constructor(readonly url: string, readonly name: string) {}

  addUser(user: FakeUser) {
    this.users.push(user)
  }

  private session(userId: string) {
    const user = this.users.find((u) => u.id === userId)!
    const now = Math.floor(Date.now() / 1000)
    const accessToken = [
      b64url({ alg: 'HS256', typ: 'JWT' }),
      b64url({ sub: userId, aud: 'authenticated', role: 'authenticated', email: user.email, iat: now, exp: now + 3600, iss: `${this.url}/auth/v1`, project: this.name }),
      'synthetic-signature',
    ].join('.')
    const refreshToken = `${this.name}-refresh-${randomUUID()}`
    this.access.set(accessToken, userId)
    this.refresh.set(refreshToken, userId)
    return {
      access_token: accessToken,
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: now + 3600,
      refresh_token: refreshToken,
      user: this.userJson(userId),
    }
  }

  private userJson(userId: string) {
    const user = this.users.find((u) => u.id === userId)!
    return { id: user.id, aud: 'authenticated', role: 'authenticated', email: user.email, app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }
  }

  revokeAll(userId: string) {
    for (const [token, id] of this.refresh) if (id === userId) this.refresh.delete(token)
  }

  async handle(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
    const body = request.method === 'GET' ? {} : await request.json().catch(() => ({}))
    const grant = url.searchParams.get('grant_type')

    if (url.pathname === '/auth/v1/token' && grant === 'password') {
      const user = this.users.find((u) => u.email === body.email && u.password === body.password)
      return user ? json(this.session(user.id)) : json({ error_code: 'invalid_credentials', msg: 'Invalid login credentials' }, 400)
    }
    if (url.pathname === '/auth/v1/token' && grant === 'refresh_token') {
      const userId = this.refresh.get(body.refresh_token)
      if (!userId) return json({ error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token: Refresh Token Not Found' }, 400)
      this.refresh.delete(body.refresh_token)
      return json(this.session(userId))
    }
    if (url.pathname === '/auth/v1/token' && grant === 'pkce') {
      const entry = this.codes.get(body.auth_code)
      const challenge = await sha256url(String(body.code_verifier))
      if (!entry || entry.challenge !== challenge) {
        return json({ error_code: 'bad_code_verifier', msg: 'code challenge does not match previously saved code verifier' }, 400)
      }
      this.codes.delete(body.auth_code)
      return json(this.session(entry.userId))
    }
    if (url.pathname === '/auth/v1/user' && request.method === 'GET') {
      const token = request.headers.get('authorization')?.replace(/^Bearer /, '') ?? ''
      const userId = this.access.get(token)
      this.validated.push(token)
      return userId ? json(this.userJson(userId)) : json({ error_code: 'bad_jwt', msg: 'invalid JWT' }, 403)
    }
    if (url.pathname === '/auth/v1/recover') {
      const user = this.users.find((u) => u.email === body.email)
      if (user) {
        this.lastCode = `${this.name}-code-${randomUUID()}`
        this.codes.set(this.lastCode, { userId: user.id, challenge: body.code_challenge })
      }
      return json({})
    }
    if (url.pathname === '/auth/v1/logout') {
      const token = request.headers.get('authorization')?.replace(/^Bearer /, '') ?? ''
      const userId = this.access.get(token)
      if (userId && url.searchParams.get('scope') !== 'local') this.revokeAll(userId)
      return new Response(null, { status: 204 })
    }
    return json({ msg: `unexpected ${request.method} ${url.pathname}` }, 404)
  }
}

// Two local projects on one hostname, different ports.
const PROJECT_A = new FakeAuth('http://127.0.0.1:54321', 'project-a')
const PROJECT_B = new FakeAuth('http://127.0.0.1:55321', 'project-b')
const PROJECT_HOSTED = new FakeAuth('https://abcdefghijklmnopqrst.supabase.co', 'hosted-a')
const PROJECT_RHINO = new FakeAuth('https://rhinoprojectref00000.supabase.co', 'rhino')
const PROJECTS = [PROJECT_A, PROJECT_B, PROJECT_HOSTED, PROJECT_RHINO]

// The same person in both customers, with the same user id: the worst case.
const OVERLAP = { id: '00000000-0000-4000-8000-000000000001', email: 'shared.person@example.com', password: 'synthetic-pass-1' }
for (const project of PROJECTS) project.addUser({ ...OVERLAP })

async function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = new Request(input, init)
  const project = PROJECTS.find((p) => request.url.startsWith(`${p.url}/`))
  if (!project) throw new Error(`no fake project for ${request.url}`)
  return project.handle(request)
}

// ---------------------------------------------------------------- browser

const A_ACCESS = 'http://localhost:3301'
const A_STOCK = 'http://localhost:3201'
const B_ACCESS = 'http://localhost:3302'
const B_STOCK = 'http://localhost:3202'
const A: AuthDeployment = { customerId: 'customer-a', siteOrigin: A_ACCESS, appOrigins: [A_ACCESS, A_STOCK] }
const A_STOCK_APP: AuthDeployment = { ...A, siteOrigin: A_STOCK }
const B: AuthDeployment = { customerId: 'customer-b', siteOrigin: B_ACCESS, appOrigins: [B_ACCESS, B_STOCK] }

let jar: CookieJar

/** Runs `fn` as code in the page at `url` (window/document globals set). */
async function inPage<T>(url: string, fn: () => Promise<T>): Promise<T> {
  const dom = new JSDOM('<!doctype html>', { url, cookieJar: jar })
  const g = globalThis as Record<string, unknown>
  const previous = { window: g.window, document: g.document }
  g.window = dom.window
  g.document = dom.window.document
  try {
    return await fn()
  } finally {
    g.window = previous.window
    g.document = previous.document
    dom.window.close()
  }
}

/** The app's browser client, exactly as the contract documents it. */
function browserClient(project: FakeAuth, deployment: AuthDeployment | undefined): SupabaseClient {
  const host = (globalThis as { window?: Window }).window?.location.hostname
  return createBrowserClient(project.url, 'synthetic-anon-key', {
    cookieOptions: getAuthCookieOptions(host, deployment),
    isSingleton: false,
  }) as unknown as SupabaseClient
}

async function signInInBrowser(url: string, project: FakeAuth, deployment: AuthDeployment | undefined) {
  return inPage(url, async () => {
    const supabase = browserClient(project, deployment)
    const { error } = await supabase.auth.signInWithPassword({ email: OVERLAP.email, password: OVERLAP.password })
    await supabase.auth.stopAutoRefresh()
    expect(error).toBeNull()
  })
}

const cookieNames = (url: string) =>
  jar.getCookiesSync(url).map((cookie: JarCookie) => cookie.key).sort()

// ---------------------------------------------------------------- server

/** A request as the browser would send it to `url`, Host header included. */
function browserRequest(url: string) {
  const cookie = jar.getCookieStringSync(url)
  return new NextRequest(url, { headers: { host: new URL(url).host, ...(cookie ? { cookie } : {}) } })
}

/** Applies a response's Set-Cookie headers to the browser's jar. */
function receive(url: string, response: NextResponse | Response) {
  for (const header of response.headers.getSetCookie()) jar.setCookieSync(header, url)
}

function proxyFor(project: FakeAuth, deployment: AuthDeployment | undefined) {
  return createAuthProxy({ supabaseUrl: project.url, supabaseKey: 'synthetic-anon-key', deployment })
}

async function visit(url: string, project: FakeAuth, deployment: AuthDeployment | undefined) {
  const response = await proxyFor(project, deployment)(browserRequest(url))
  receive(url, response)
  return response
}

/** The app's server client over one request's cookies (route handler / server action). */
function serverClient(url: string, project: FakeAuth, deployment: AuthDeployment | undefined) {
  const request = browserRequest(url)
  const written: { name: string; value: string; options: CookieOptions }[] = []
  const supabase = createServerClient(project.url, 'synthetic-anon-key', {
    cookieOptions: getAuthCookieOptions(request.headers.get('host'), deployment),
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookies) => {
        written.push(...cookies)
      },
    },
  }) as unknown as SupabaseClient
  const apply = () => written.forEach(({ name, value, options }) => jar.setCookieSync(serialize(name, value, options), url))
  return { supabase, apply }
}

beforeEach(() => {
  jar = new CookieJar()
  vi.stubGlobal('fetch', fakeFetch)
  // auth-js opens a BroadcastChannel per storage key in browsers; Node's would
  // keep the worker alive and is not needed here.
  vi.stubGlobal('BroadcastChannel', undefined)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// ---------------------------------------------------------------- tests

describe('why deployments name their cookies (legacy collision)', () => {
  it('two legacy local installations on one hostname use the same session cookie', async () => {
    await signInInBrowser(A_ACCESS, PROJECT_A, undefined)
    await signInInBrowser(B_ACCESS, PROJECT_B, undefined)
    // Both local projects derive sb-127-auth-token: B's sign-in replaced A's.
    expect(cookieNames(A_ACCESS)).toEqual(['sb-127-auth-token'])
  })
})

describe('A and B on one hostname (host-only)', () => {
  const nameA = resolveAuthDeployment(A).sessionCookieName
  const nameAStock = resolveAuthDeployment(A_STOCK_APP).sessionCookieName
  const nameB = resolveAuthDeployment(B).sessionCookieName

  it('keeps two sessions for the same person side by side, each read by its own proxy', async () => {
    await signInInBrowser(A_ACCESS, PROJECT_A, A)
    await signInInBrowser(B_ACCESS, PROJECT_B, B)

    // Ports share cookies: both pages see both sessions.
    expect(cookieNames(A_ACCESS)).toEqual([nameA, nameB].sort())
    expect(cookieNames(B_ACCESS)).toEqual([nameA, nameB].sort())

    const tokenOf = (project: FakeAuth) => project.validated.at(-1)
    const a = await updateAuthSession(browserRequest(`${A_ACCESS}/orders`), {
      supabaseUrl: PROJECT_A.url,
      supabaseKey: 'k',
      deployment: A,
    })
    expect(a.claims?.sub).toBe(OVERLAP.id)
    expect(decodeJwtPayload(tokenOf(PROJECT_A)!).project).toBe('project-a')

    const b = await updateAuthSession(browserRequest(`${B_ACCESS}/orders`), {
      supabaseUrl: PROJECT_B.url,
      supabaseKey: 'k',
      deployment: B,
    })
    expect(b.claims?.sub).toBe(OVERLAP.id)
    expect(decodeJwtPayload(tokenOf(PROJECT_B)!).project).toBe('project-b')
  })

  it('keeps Access and Stock of one installation apart in host-only mode', async () => {
    await signInInBrowser(A_ACCESS, PROJECT_A, A)

    expect((await visit(`${A_ACCESS}/orders`, PROJECT_A, A)).headers.get('location')).toBeNull()
    // A's Stock sees A Access's cookie on localhost but never reads it.
    const stock = await visit(`${A_STOCK}/items`, PROJECT_A, A_STOCK_APP)
    expect(stock.headers.get('location')).toBe(`${A_STOCK}/login`)
    expect(cookieNames(A_STOCK)).toEqual([nameA])
    expect(nameAStock).not.toBe(nameA)
  })

  it('signs out of A only: B’s session survives on the same hostname', async () => {
    await signInInBrowser(A_ACCESS, PROJECT_A, A)
    await signInInBrowser(B_ACCESS, PROJECT_B, B)

    await inPage(A_ACCESS, async () => {
      const supabase = browserClient(PROJECT_A, A)
      await supabase.auth.signOut({ scope: 'local' })
      await supabase.auth.stopAutoRefresh()
    })

    expect(cookieNames(A_ACCESS)).toEqual([nameB])
    expect((await visit(`${A_ACCESS}/orders`, PROJECT_A, A)).headers.get('location')).toBe(`${A_ACCESS}/login`)
    expect((await visit(`${B_ACCESS}/orders`, PROJECT_B, B)).headers.get('location')).toBeNull()
  })

  it('a server-side sign-out (server action) deletes the same cookie', async () => {
    await signInInBrowser(A_ACCESS, PROJECT_A, A)
    await signInInBrowser(B_ACCESS, PROJECT_B, B)

    const { supabase, apply } = serverClient(`${A_ACCESS}/`, PROJECT_A, A)
    await supabase.auth.signOut()
    apply()

    expect(cookieNames(A_ACCESS)).toEqual([nameB])
  })

  it('refreshes an expired session and writes the new cookie under the same name', async () => {
    await signInInBrowser(A_ACCESS, PROJECT_A, A)
    const before = jar.getCookiesSync(A_ACCESS).find((c: JarCookie) => c.key === nameA)?.value

    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + 2 * 60 * 60 * 1000)

    const response = await visit(`${A_ACCESS}/orders`, PROJECT_A, A)
    expect(response.headers.get('location')).toBeNull()
    const after = jar.getCookiesSync(A_ACCESS).find((c: JarCookie) => c.key === nameA)?.value
    expect(after).toBeDefined()
    expect(after).not.toBe(before)
    expect(cookieNames(A_ACCESS)).toEqual([nameA])
  })

  it('clears a stale session of B only (refresh token revoked), never A’s', async () => {
    await signInInBrowser(A_ACCESS, PROJECT_A, A)
    await signInInBrowser(B_ACCESS, PROJECT_B, B)
    PROJECT_B.revokeAll(OVERLAP.id)

    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + 2 * 60 * 60 * 1000)

    const response = await visit(`${B_ACCESS}/orders`, PROJECT_B, B)
    expect(response.headers.get('location')).toBe(`${B_ACCESS}/login`)
    expect(cookieNames(B_ACCESS)).toEqual([nameA])
  })
})

describe('password recovery with PKCE (verifier cookie agreement)', () => {
  const setPasswordA = resolveAuthDeployment(A).setPasswordCookieName

  async function requestReset(url: string, project: FakeAuth, deployment: AuthDeployment | undefined) {
    return inPage(url, async () => {
      const supabase = browserClient(project, deployment)
      const redirectTo = deployment ? getAuthCallbackUrl(deployment) : `${url}/auth/callback`
      const { error } = await supabase.auth.resetPasswordForEmail(OVERLAP.email, { redirectTo })
      await supabase.auth.stopAutoRefresh()
      expect(error).toBeNull()
      return project.lastCode!
    })
  }

  async function openLink(siteUrl: string, code: string, project: FakeAuth, deployment: AuthDeployment | undefined) {
    const linkUrl = `${siteUrl}/auth/callback?code=${encodeURIComponent(code)}`
    const { supabase, apply } = serverClient(linkUrl, project, deployment)
    const GET = createAuthCallbackHandler({ createClient: () => supabase, deployment, onError: () => {} })
    const response = await GET(browserRequest(linkUrl))
    apply()
    receive(linkUrl, response)
    return response.headers.get('location')
  }

  it('A’s link still works after B asks for a reset on the same hostname', async () => {
    const codeA = await requestReset(A_ACCESS, PROJECT_A, A)
    await requestReset(B_ACCESS, PROJECT_B, B)

    expect(await openLink(A_ACCESS, codeA, PROJECT_A, A)).toBe(`${A_ACCESS}/reset-password`)
    expect(cookieNames(A_ACCESS)).toContain(setPasswordA)

    // The proxy opens /reset-password to that user, with A's own cookie.
    const page = await visit(`${A_ACCESS}/reset-password`, PROJECT_A, A)
    expect(page.headers.get('location')).toBeNull()

    // B's proxy never honors A's permission.
    await signInInBrowser(B_ACCESS, PROJECT_B, B)
    expect((await visit(`${B_ACCESS}/reset-password`, PROJECT_B, B)).headers.get('location')).toBe(`${B_ACCESS}/`)
  })

  it('legacy names collide: B’s reset request replaces A’s verifier', async () => {
    const codeA = await requestReset(A_ACCESS, PROJECT_A, undefined)
    await requestReset(B_ACCESS, PROJECT_B, undefined)
    expect(await openLink(A_ACCESS, codeA, PROJECT_A, undefined)).toBe(`${A_ACCESS}/login?error=link_invalid`)
  })

  it('a link opened on another app’s host is refused before the exchange', async () => {
    const codeA = await requestReset(A_ACCESS, PROJECT_A, A)
    const linkUrl = `${A_STOCK}/auth/callback?code=${codeA}`
    const createClient = vi.fn()
    const GET = createAuthCallbackHandler({ createClient, deployment: A, onError: () => {} })
    expect((await GET(browserRequest(linkUrl))).status).toBe(400)
    expect(createClient).not.toHaveBeenCalled()
    // The code is still unused: the right host can still exchange it.
    expect(await openLink(A_ACCESS, codeA, PROJECT_A, A)).toBe(`${A_ACCESS}/reset-password`)
  })
})

describe('shared mode on a dedicated domain (hosted shape)', () => {
  const ACCESS = 'https://access.apps.customer-a.example'
  const STOCK = 'https://stock.apps.customer-a.example'
  const SHARED_ACCESS: AuthDeployment = {
    customerId: 'customer-a',
    siteOrigin: ACCESS,
    appOrigins: [ACCESS, STOCK],
    cookieMode: 'shared',
    cookieDomain: 'apps.customer-a.example',
  }
  const SHARED_STOCK: AuthDeployment = { ...SHARED_ACCESS, siteOrigin: STOCK }

  it('one sign-in covers Access and Stock, never the public site or another customer', async () => {
    await signInInBrowser(ACCESS, PROJECT_HOSTED, SHARED_ACCESS)

    const [cookie] = jar.getCookiesSync(STOCK)
    expect(cookie).toMatchObject({ key: 'sb-customer-a-auth-token', domain: 'apps.customer-a.example', secure: true, sameSite: 'lax' })
    expect((await visit(`${STOCK}/items`, PROJECT_HOSTED, SHARED_STOCK)).headers.get('location')).toBeNull()

    expect(cookieNames('https://customer-a.example/')).toEqual([])
    expect(cookieNames('https://www.customer-a.example/')).toEqual([])
    expect(cookieNames('https://access.customer-b.example/')).toEqual([])
    expect(cookieNames('http://stock.apps.customer-a.example/')).toEqual([]) // Secure
  })

  it('signing out in Stock signs out of Access too', async () => {
    await signInInBrowser(ACCESS, PROJECT_HOSTED, SHARED_ACCESS)
    const { supabase, apply } = serverClient(`${STOCK}/`, PROJECT_HOSTED, SHARED_STOCK)
    await supabase.auth.signOut({ scope: 'local' })
    apply()

    expect(cookieNames(ACCESS)).toEqual([])
    expect((await visit(`${ACCESS}/orders`, PROJECT_HOSTED, SHARED_ACCESS)).headers.get('location')).toBe(`${ACCESS}/login`)
  })

  it('a browser on a preview host cannot write the shared cookie (host check)', async () => {
    await expect(
      inPage('https://access-git-x-team.vercel.app/', async () => browserClient(PROJECT_HOSTED, SHARED_ACCESS)),
    ).rejects.toThrow(/host/)
  })
})

describe('legacy Rhino behavior, unchanged (no deployment)', () => {
  const NAME = 'sb-rhinoprojectref00000-auth-token'

  it('shares the session across the zone and keeps vercel.app host-only', async () => {
    await signInInBrowser('https://code.app.rhinoautoglass.mx', PROJECT_RHINO, undefined)
    const [cookie] = jar.getCookiesSync('https://app.rhinoautoglass.mx')
    expect(cookie).toMatchObject({ key: NAME, domain: 'app.rhinoautoglass.mx' })
    expect((await visit('https://app.rhinoautoglass.mx/orders', PROJECT_RHINO, undefined)).headers.get('location')).toBeNull()
    expect(cookieNames('https://rhinoautoglass.mx/')).toEqual([])

    await signInInBrowser('https://rhino-access.vercel.app', PROJECT_RHINO, undefined)
    const hostOnly = jar.getCookiesSync('https://rhino-access.vercel.app').find((c: JarCookie) => c.key === NAME)
    expect(hostOnly?.hostOnly).toBe(true)
    expect(cookieNames('https://rhino-stock.vercel.app')).toEqual([])
  })
})
