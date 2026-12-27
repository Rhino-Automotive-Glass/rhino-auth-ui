// @vitest-environment node
// The proxy with a deployment. Synthetic installations A, B, C on the
// platform's local ports, plus a hosted shared shape on the reserved .example TLD.
import { AuthApiError } from '@supabase/supabase-js'
import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthDeploymentError, resolveAuthDeployment, type AuthDeployment } from '../lib/deployment'
import { createAuthProxy, getAuthRedirect, updateAuthSession } from './proxy'

type CookieToSet = { name: string; value: string; options: Record<string, unknown> }

const auth = vi.hoisted(() => ({
  claims: null as Record<string, unknown> | null,
  error: null as unknown,
  cookiesToSet: [] as CookieToSet[],
  headers: undefined as Record<string, string> | undefined,
  clients: [] as { cookieOptions: unknown; readCookies: () => unknown }[],
  getClaimsCalls: 0,
}))

vi.mock('@supabase/ssr', () => ({
  createServerClient: (
    _url: string,
    _key: string,
    {
      cookies,
      cookieOptions,
    }: {
      cookies: { getAll: () => unknown; setAll: (c: CookieToSet[], h?: Record<string, string>) => void }
      cookieOptions?: unknown
    },
  ) => {
    auth.clients.push({ cookieOptions, readCookies: () => cookies.getAll() })
    return {
      auth: {
        async getClaims() {
          auth.getClaimsCalls++
          if (auth.cookiesToSet.length) cookies.setAll(auth.cookiesToSet, auth.headers)
          return { data: auth.claims ? { claims: auth.claims } : null, error: auth.error }
        },
      },
    }
  },
}))

const SUPABASE = { supabaseUrl: 'http://127.0.0.1:54321', supabaseKey: 'synthetic-anon-key' }
const HOSTED_SUPABASE = { supabaseUrl: 'https://abcdefghijklmnopqrst.supabase.co', supabaseKey: 'synthetic-anon-key' }

const A_ACCESS = 'http://localhost:3301'
const A_STOCK = 'http://localhost:3201'
const B_ACCESS = 'http://localhost:3302'
const B_STOCK = 'http://localhost:3202'
const A: AuthDeployment = { customerId: 'customer-a', siteOrigin: A_ACCESS, appOrigins: [A_ACCESS, A_STOCK] }
const A_STOCK_APP: AuthDeployment = { ...A, siteOrigin: A_STOCK }
const B: AuthDeployment = { customerId: 'customer-b', siteOrigin: B_ACCESS, appOrigins: [B_ACCESS, B_STOCK] }
const B_STOCK_APP: AuthDeployment = { ...B, siteOrigin: B_STOCK }
const C: AuthDeployment = { customerId: 'customer-c', siteOrigin: 'http://localhost:3303', appOrigins: ['http://localhost:3303'] }
const PROD_ACCESS = 'https://access.apps.customer-a.example'
const PROD_STOCK = 'https://stock.apps.customer-a.example'
const SHARED: AuthDeployment = {
  customerId: 'customer-a',
  siteOrigin: PROD_STOCK,
  appOrigins: [PROD_ACCESS, PROD_STOCK],
  cookieMode: 'shared',
  cookieDomain: 'apps.customer-a.example',
}

const name = (d: AuthDeployment) => resolveAuthDeployment(d).sessionCookieName
const setPassword = (d: AuthDeployment) => resolveAuthDeployment(d).setPasswordCookieName

function request(url: string, cookie?: string, init: { method?: string; headers?: Record<string, string> } = {}) {
  return new NextRequest(url, {
    method: init.method,
    headers: { ...(cookie ? { cookie } : {}), ...init.headers },
  })
}

/** Every cookie on the request of another installation or app on this hostname. */
const NEIGHBOURS = [
  `${name(A_STOCK_APP)}=a-stock`,
  `${name(B)}.0=b-access-0`,
  `${name(B)}.1=b-access-1`,
  `${name(B_STOCK_APP)}=b-stock`,
  `${name(C)}=c-access`,
  `${setPassword(B)}=user-1`,
  'sb-127-auth-token=legacy-local',
  'rhino-auth-set-password=user-1',
].join('; ')

beforeEach(() => {
  auth.claims = null
  auth.error = null
  auth.cookiesToSet = []
  auth.headers = undefined
  auth.clients = []
  auth.getClaimsCalls = 0
})

describe('host check', () => {
  it.each([
    ['another installation on the same hostname', `${B_ACCESS}/orders`],
    ['another app of the installation', `${A_STOCK}/orders`],
    ['a foreign host', 'http://evil.example/orders'],
    ['a trailing-dot host', 'http://localhost.:3301/orders'],
  ])('answers 400 without touching the session for %s', async (_label, url) => {
    const response = await createAuthProxy({ ...SUPABASE, deployment: A })(
      request(url, `${name(A)}=a-access; ${NEIGHBOURS}`, { headers: { host: new URL(url).host } }),
    )

    expect(response.status).toBe(400)
    expect(response.headers.get('location')).toBeNull()
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(response.headers.get('set-cookie')).toBeNull()
    expect(await response.text()).toBe('Esta dirección no corresponde a esta aplicación.')
    expect(auth.getClaimsCalls).toBe(0)
  })

  it.each([
    // NextURL rewrites 127.0.0.1 to localhost; only the Host header differs.
    ['127.0.0.1 for a localhost site', '127.0.0.1:3301'],
    ['[::1] for a localhost site', '[::1]:3301'],
    ['a Host header for another installation', 'localhost:3302'],
    ['a malformed Host header', 'localhost:3301/evil'],
  ])('answers 400 for %s', async (_label, host) => {
    const response = await createAuthProxy({ ...SUPABASE, deployment: A })(
      request(`${A_ACCESS}/orders`, `${name(A)}=a`, { headers: { host } }),
    )
    expect(response.status).toBe(400)
    expect(auth.getClaimsCalls).toBe(0)
  })

  it('accepts the site’s Host header in any case', async () => {
    const response = await createAuthProxy({ ...SUPABASE, deployment: A })(
      request(`${A_ACCESS}/login`, undefined, { headers: { host: 'LocalHost:3301' } }),
    )
    expect(response.status).toBe(200)
  })

  it('gives a rejected session an anonymous client and null claims', async () => {
    auth.claims = { sub: 'user-1' }
    const session = await updateAuthSession(request(`${B_ACCESS}/`, `${name(A)}=a`), { ...SUPABASE, deployment: A })

    expect(session.rejected).toBe(true)
    expect(session.claims).toBeNull()
    expect(session.response.status).toBe(400)
    expect(auth.clients.at(-1)?.readCookies()).toEqual([])
    expect(getAuthRedirect(request(`${B_ACCESS}/`), session)).toBe(session.response)
  })

  it.each([
    ['upper-case host', 'http://LOCALHOST:3301/orders'],
    ['the site itself', `${A_ACCESS}/orders`],
  ])('accepts %s', async (_label, url) => {
    auth.claims = { sub: 'user-1' }
    const response = await createAuthProxy({ ...SUPABASE, deployment: A })(request(url))
    expect(response.status).toBe(200)
  })

  it('accepts an explicit default port on a hosted site', async () => {
    const response = await createAuthProxy({ ...HOSTED_SUPABASE, deployment: SHARED })(
      request('https://stock.apps.customer-a.example:443/login'),
    )
    expect(response.status).toBe(200)
  })
})

describe('session cookies', () => {
  it('uses the installation’s name, scope and attributes (host-only)', async () => {
    await updateAuthSession(request(`${A_ACCESS}/`), { ...SUPABASE, deployment: A })
    expect(auth.clients.at(-1)?.cookieOptions).toEqual({
      name: name(A),
      path: '/',
      sameSite: 'lax',
      secure: false,
    })
  })

  it('uses the shared domain and Secure in shared mode', async () => {
    await updateAuthSession(request(`${PROD_STOCK}/`), { ...HOSTED_SUPABASE, deployment: SHARED })
    expect(auth.clients.at(-1)?.cookieOptions).toEqual({
      name: 'sb-customer-a-auth-token',
      path: '/',
      sameSite: 'lax',
      secure: true,
      domain: 'apps.customer-a.example',
    })
  })

  it('passes refreshed cookies and cache headers through', async () => {
    auth.claims = { sub: 'user-1' }
    auth.cookiesToSet = [{ name: name(A), value: 'fresh', options: { path: '/', sameSite: 'lax' } }]
    auth.headers = { 'Cache-Control': 'private, no-cache, no-store, must-revalidate, max-age=0' }

    const response = await createAuthProxy({ ...SUPABASE, deployment: A })(request(`${A_ACCESS}/orders`))

    expect(response.cookies.get(name(A))?.value).toBe('fresh')
    expect(response.headers.get('cache-control')).toContain('no-store')
  })

  it('carries refreshed cookies onto a redirect to the site origin', async () => {
    auth.claims = { sub: 'user-1' }
    auth.cookiesToSet = [{ name: name(A), value: 'fresh', options: { path: '/' } }]

    const response = await createAuthProxy({ ...SUPABASE, deployment: A })(request(`${A_ACCESS}/login?next=/x`))

    expect(response.headers.get('location')).toBe(`${A_ACCESS}/`)
    expect(response.cookies.get(name(A))?.value).toBe('fresh')
    expect(response.headers.get('cache-control')).toBe('private, no-store')
  })

  it('clears only this installation’s stale session, never a neighbour’s', async () => {
    auth.error = new AuthApiError('Invalid Refresh Token: Refresh Token Not Found', 400, 'refresh_token_not_found')

    const session = await updateAuthSession(
      request(`${A_ACCESS}/orders`, `${name(A)}.0=a0; ${name(A)}.1=a1; ${name(A)}-code-verifier=v; ${NEIGHBOURS}`),
      { ...SUPABASE, deployment: A },
    )

    expect(session.claims).toBeNull()
    const cleared = session.response.cookies.getAll().map(({ name: n, value }) => [n, value])
    expect(cleared).toEqual([
      [`${name(A)}.0`, ''],
      [`${name(A)}.1`, ''],
    ])
    for (const cookie of session.response.cookies.getAll()) {
      expect(cookie).toMatchObject({ path: '/', maxAge: 0, sameSite: 'lax', secure: false })
      expect(cookie.domain).toBeUndefined()
    }
  })

  it('clears a stale shared session with its domain', async () => {
    auth.error = new AuthApiError('Invalid Refresh Token: Refresh Token Not Found', 400, 'refresh_token_not_found')

    const session = await updateAuthSession(
      request(`${PROD_STOCK}/`, 'sb-customer-a-auth-token=stale; sb-customer-b-auth-token=other'),
      { ...HOSTED_SUPABASE, deployment: SHARED },
    )

    const cookie = session.response.cookies.get('sb-customer-a-auth-token')
    expect(cookie).toMatchObject({ value: '', domain: 'apps.customer-a.example', maxAge: 0, secure: true })
    expect(session.response.cookies.get('sb-customer-b-auth-token')).toBeUndefined()
  })

  it('reads with the deployment for every app of A and B on one hostname', async () => {
    for (const deployment of [A, A_STOCK_APP, B, B_STOCK_APP]) {
      await updateAuthSession(request(`${deployment.siteOrigin}/`, NEIGHBOURS), { ...SUPABASE, deployment })
      expect((auth.clients.at(-1)?.cookieOptions as { name: string }).name).toBe(name(deployment))
    }
  })
})

describe('reset-password gate', () => {
  it('opens /reset-password while this app’s set-password cookie names the user', async () => {
    auth.claims = { sub: 'user-1' }
    const response = await createAuthProxy({ ...SUPABASE, deployment: A })(
      request(`${A_ACCESS}/reset-password`, `${name(A)}=s; ${setPassword(A)}=user-1`),
    )
    expect(response.headers.get('location')).toBeNull()
    expect(response.cookies.get(setPassword(A))).toBeUndefined()
  })

  it.each([
    ['the legacy cookie', 'rhino-auth-set-password=user-1'],
    ['another installation’s cookie', `${setPassword(B)}=user-1`],
    ['another app’s cookie', `${setPassword(A_STOCK_APP)}=user-1`],
  ])('ignores %s', async (_label, cookie) => {
    auth.claims = { sub: 'user-1' }
    const response = await createAuthProxy({ ...SUPABASE, deployment: A })(
      request(`${A_ACCESS}/reset-password`, `${name(A)}=s; ${cookie}`),
    )
    expect(response.headers.get('location')).toBe(`${A_ACCESS}/`)
  })

  it('drops its set-password cookie when another user is signed in', async () => {
    auth.claims = { sub: 'user-2' }
    const response = await createAuthProxy({ ...SUPABASE, deployment: A })(
      request(`${A_ACCESS}/reset-password`, `${name(A)}=s; ${setPassword(A)}=user-1; ${setPassword(B)}=user-1`),
    )
    expect(response.headers.get('location')).toBe(`${A_ACCESS}/`)
    expect(response.cookies.get(setPassword(A))).toMatchObject({ value: '', maxAge: 0, httpOnly: true, path: '/' })
    expect(response.cookies.get(setPassword(B))).toBeUndefined()
  })

  it('drops its set-password cookie after sign-out (no session cookie left)', async () => {
    const response = await createAuthProxy({ ...SUPABASE, deployment: A })(
      request(`${A_ACCESS}/login`, `${setPassword(A)}=user-1; ${NEIGHBOURS}`),
    )
    expect(response.cookies.get(setPassword(A))).toMatchObject({ value: '', maxAge: 0 })
    expect(response.cookies.getAll()).toHaveLength(1)
  })

  it('drops it with a stale session', async () => {
    auth.error = new AuthApiError('Invalid Refresh Token: Refresh Token Not Found', 400, 'refresh_token_not_found')
    const session = await updateAuthSession(
      request(`${A_ACCESS}/reset-password`, `${name(A)}=stale; ${setPassword(A)}=user-1`),
      { ...SUPABASE, deployment: A },
    )
    expect(session.response.cookies.get(setPassword(A))?.value).toBe('')
    expect(session.response.cookies.get(name(A))?.value).toBe('')
  })

  it('keeps it while the session check fails for another reason', async () => {
    auth.error = new Error('network down')
    const session = await updateAuthSession(
      request(`${A_ACCESS}/reset-password`, `${name(A)}=s; ${setPassword(A)}=user-1`),
      { ...SUPABASE, deployment: A },
    )
    expect(session.response.cookies.get(setPassword(A))).toBeUndefined()
  })
})

describe('redirects', () => {
  it('sends signed-out users to the site’s /login, dropping the query', async () => {
    const response = await createAuthProxy({ ...SUPABASE, deployment: A })(request(`${A_ACCESS}/orders?page=2#x`))
    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toBe(`${A_ACCESS}/login`)
  })

  it.each([
    ['plain http', 'http://stock.apps.customer-a.example/orders'],
    ['plain http on port 443', 'http://stock.apps.customer-a.example:443/orders'],
  ])('builds the destination from the configured origin, not the request’s scheme (%s)', async (_label, url) => {
    // A TLS proxy that forwards plain http: the redirect stays https.
    const response = await createAuthProxy({ ...HOSTED_SUPABASE, deployment: SHARED })(request(url))
    expect(response.headers.get('location')).toBe(`${PROD_STOCK}/login`)
  })

  it('refuses another port on the hosted site', async () => {
    const response = await createAuthProxy({ ...HOSTED_SUPABASE, deployment: SHARED })(
      request('https://stock.apps.customer-a.example:8443/orders'),
    )
    expect(response.status).toBe(400)
  })

  it('honors custom route options', async () => {
    const proxy = createAuthProxy({
      ...SUPABASE,
      deployment: A,
      loginPath: '/entrar',
      isProtected: (path) => path.startsWith('/admin'),
    })
    expect((await proxy(request(`${A_ACCESS}/catalog`))).headers.get('location')).toBeNull()
    expect((await proxy(request(`${A_ACCESS}/admin`))).headers.get('location')).toBe(`${A_ACCESS}/entrar`)
  })
})

describe('configuration errors fail when the proxy is created', () => {
  it.each([
    ['an invalid deployment', { ...SUPABASE, deployment: { ...A, siteOrigin: 'http://localhost:3301/app' } }],
    ['a loopback project for a hosted deployment', { ...SUPABASE, deployment: SHARED }],
    ['a plain-http hosted project', { ...SUPABASE, supabaseUrl: 'http://project.example', deployment: SHARED }],
    ['a protocol-relative login path', { ...SUPABASE, deployment: A, loginPath: '//evil.example' }],
    ['a login path with a query', { ...SUPABASE, deployment: A, loginPath: '/login?x=1' }],
    ['a dot-segment home path', { ...SUPABASE, deployment: A, homePath: '/./' }],
    ['a backslash guest path', { ...SUPABASE, deployment: A, guestOnlyPaths: ['/login', '/\\evil'] }],
  ])('%s', (_label, options) => {
    expect(() => createAuthProxy(options)).toThrow(AuthDeploymentError)
  })

  it('getAuthRedirect checks route options too', async () => {
    const session = await updateAuthSession(request(`${A_ACCESS}/orders`), { ...SUPABASE, deployment: A })
    expect(() => getAuthRedirect(request(`${A_ACCESS}/orders`), session, { loginPath: 'login' })).toThrow(
      AuthDeploymentError,
    )
  })
})

// `next start` and `next dev` build request.url from the hostname the server
// is bound to (default localhost), not from the Host header.
describe('a request URL built from the bind address', () => {
  const host = 'stock.apps.customer-a.example'
  const proxy = createAuthProxy({ ...HOSTED_SUPABASE, deployment: SHARED })

  it.each(['http://localhost:3000', 'http://0.0.0.0:3000', PROD_STOCK])(
    'serves the site when the Host header names it (%s)',
    async (bind) => {
      const response = await proxy(request(`${bind}/login`, undefined, { headers: { host } }))
      expect(response.status).toBe(200)
      expect(auth.clients).toHaveLength(1)
    },
  )

  it('redirects to the site origin, without the bind address or port', async () => {
    const response = await proxy(request('http://localhost:3000/orders?x=1', undefined, { headers: { host } }))
    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toBe(`${PROD_STOCK}/login`)
  })

  it.each(['evil.example', 'access.apps.customer-a.example', 'localhost:3000', ''])(
    'answers 400 for Host %j, whatever the URL says',
    async (wrong) => {
      for (const url of ['http://localhost:3000/orders', `${PROD_STOCK}/orders`]) {
        const response = await proxy(request(url, undefined, { headers: { host: wrong } }))
        expect(response.status).toBe(400)
      }
      expect(auth.clients.every(({ cookieOptions }) => cookieOptions === undefined)).toBe(true)
      expect(auth.getClaimsCalls).toBe(0)
    },
  )

  it('checks the URL when there is no Host header', async () => {
    expect((await proxy(request(`${PROD_STOCK}/login`))).status).toBe(200)
    expect((await proxy(request('http://localhost:3000/login'))).status).toBe(400)
  })
})
