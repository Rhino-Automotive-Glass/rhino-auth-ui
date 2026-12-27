// @vitest-environment node
// The callback with a deployment. Synthetic installations only.
import type { SupabaseClient } from '@supabase/supabase-js'
import { NextRequest } from 'next/server'
import { describe, expect, it, vi } from 'vitest'
import { AuthDeploymentError, resolveAuthDeployment, type AuthDeployment } from '../lib/deployment'
import { createAuthCallbackHandler, type AuthCallbackOptions } from './callback'

const A_ACCESS = 'http://localhost:3301'
const A_STOCK = 'http://localhost:3201'
const B_ACCESS = 'http://localhost:3302'
const A: AuthDeployment = { customerId: 'customer-a', siteOrigin: A_ACCESS, appOrigins: [A_ACCESS, A_STOCK] }
const A_STOCK_APP: AuthDeployment = { ...A, siteOrigin: A_STOCK }
const B: AuthDeployment = { customerId: 'customer-b', siteOrigin: B_ACCESS, appOrigins: [B_ACCESS] }
const PROD_ACCESS = 'https://access.apps.customer-a.example'
const PROD: AuthDeployment = {
  customerId: 'customer-a',
  siteOrigin: PROD_ACCESS,
  appOrigins: [PROD_ACCESS, 'https://stock.apps.customer-a.example'],
  cookieMode: 'shared',
  cookieDomain: 'apps.customer-a.example',
}

function setup(
  deployment: AuthDeployment,
  {
    verifyError = null,
    exchangeError = null,
    redirectType = null,
    extra = {},
  }: {
    verifyError?: { message: string; code?: string; status?: number } | null
    exchangeError?: { message: string; code?: string; status?: number } | null
    redirectType?: string | null
    extra?: Partial<AuthCallbackOptions>
  } = {},
) {
  const user = { id: 'user-1', email: 'user@example.com' }
  const result = (error: unknown) =>
    error
      ? { data: { user: null, session: null }, error }
      : { data: { user, session: { access_token: 'jwt', user } }, error: null }
  const verifyOtp = vi.fn().mockResolvedValue(result(verifyError))
  const exchanged = result(exchangeError)
  const exchangeCodeForSession = vi.fn().mockResolvedValue(
    exchangeError ? exchanged : { ...exchanged, data: { ...exchanged.data, redirectType } },
  )
  const createClient = vi.fn(
    async () => ({ auth: { verifyOtp, exchangeCodeForSession } }) as unknown as SupabaseClient,
  )
  const onError = vi.fn()
  const GET = createAuthCallbackHandler({ createClient, onError, deployment, ...extra })
  return { GET, verifyOtp, exchangeCodeForSession, createClient, onError }
}

function get(url: string, host?: string) {
  return new NextRequest(url, host ? { headers: { host } } : undefined)
}

async function location(GET: (r: Request) => Promise<Response>, url: string) {
  const response = await GET(get(url, new URL(url).host))
  expect(response.status).toBe(307)
  expect(response.headers.get('cache-control')).toBe('private, no-store')
  return response.headers.get('location')
}

const setPasswordName = (d: AuthDeployment) => resolveAuthDeployment(d).setPasswordCookieName

describe('host check', () => {
  it.each([
    ['another installation on the same hostname', `${B_ACCESS}/auth/callback?token_hash=h&type=recovery`, undefined],
    ['another app of the installation', `${A_STOCK}/auth/callback?code=c`, undefined],
    ['a foreign host', 'http://evil.example/auth/callback?token_hash=h&type=signup', undefined],
    ['127.0.0.1 (only the Host header shows it)', `${A_ACCESS}/auth/callback?token_hash=h&type=recovery`, '127.0.0.1:3301'],
    ['a spoofed Host header', `${A_ACCESS}/auth/callback?code=c`, 'evil.example'],
  ])('answers 400 before any exchange for %s', async (_label, url, host) => {
    const { GET, createClient, onError } = setup(A)
    const response = await GET(get(url, host ?? new URL(url).host))

    expect(response.status).toBe(400)
    expect(response.headers.get('location')).toBeNull()
    expect(response.headers.get('set-cookie')).toBeNull()
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(createClient).not.toHaveBeenCalled()
    expect(onError).toHaveBeenCalledWith({ reason: 'wrong_host' })
    expect(JSON.stringify(onError.mock.calls)).not.toMatch(/token_hash|"h"|"c"/)
  })

  // `next start` and `next dev` build request.url from the bind hostname.
  it.each(['http://localhost:3000', 'http://0.0.0.0:3000'])(
    'serves the site named by the Host header when the URL carries the bind address %s',
    async (bind) => {
      const { GET, verifyOtp } = setup(PROD)
      const response = await GET(
        get(`${bind}/auth/callback?token_hash=h&type=recovery`, 'access.apps.customer-a.example'),
      )
      expect(response.status).toBe(307)
      expect(response.headers.get('location')).toBe(`${PROD_ACCESS}/reset-password`)
      expect(response.cookies.get(setPasswordName(PROD))?.secure).toBe(true)
      expect(verifyOtp).toHaveBeenCalledOnce()
    },
  )

  it('refuses the bind address itself as the Host of a hosted site', async () => {
    const { GET, createClient } = setup(PROD)
    const response = await GET(get('http://localhost:3000/auth/callback?code=c', 'localhost:3000'))
    expect(response.status).toBe(400)
    expect(createClient).not.toHaveBeenCalled()
  })

  it('accepts the site in another case', async () => {
    const { GET } = setup(A)
    expect(await location(GET, 'http://LOCALHOST:3301/auth/callback?token_hash=h&type=signup')).toBe(`${A_ACCESS}/`)
  })
})

describe('destinations', () => {
  it.each([
    ['signup', '/'],
    ['email', '/'],
    ['magiclink', '/'],
    ['email_change', '/'],
    ['recovery', '/reset-password'],
    ['invite', '/reset-password'],
  ])('a %s token hash goes to %s on the site origin', async (type, path) => {
    const { GET, verifyOtp } = setup(A)
    expect(await location(GET, `${A_ACCESS}/auth/callback?token_hash=h&type=${type}`)).toBe(`${A_ACCESS}${path}`)
    expect(verifyOtp).toHaveBeenCalledWith({ token_hash: 'h', type })
  })

  it('Stock’s callback lands in Stock', async () => {
    const { GET } = setup(A_STOCK_APP)
    expect(await location(GET, `${A_STOCK}/auth/callback?token_hash=h&type=invite`)).toBe(`${A_STOCK}/reset-password`)
  })

  it('follows a same-origin next', async () => {
    const { GET } = setup(A)
    expect(await location(GET, `${A_ACCESS}/auth/callback?token_hash=h&type=signup&next=%2Forders%3Ftab%3Dopen`)).toBe(
      `${A_ACCESS}/orders?tab=open`,
    )
  })

  it.each([
    ['//evil.example'],
    ['/\\evil.example'],
    ['/%09/evil.example'],
    ['/.//evil.example'],
    ['/%2e//evil.example'],
    ['/x/..//evil.example'],
    ['https://evil.example/'],
    ['javascript:alert(1)'],
    [encodeURIComponent(`${A_STOCK}/items`)],
    [encodeURIComponent(`${B_ACCESS}/`)],
    [encodeURIComponent('http://user:pass@localhost:3301/x')],
  ])('ignores the off-site or ambiguous next %j', async (next) => {
    const { GET } = setup(A)
    expect(await location(GET, `${A_ACCESS}/auth/callback?token_hash=h&type=signup&next=${next}`)).toBe(`${A_ACCESS}/`)
  })

  it('never lets next skip choosing a password (token hash and PKCE)', async () => {
    expect(await location(setup(A).GET, `${A_ACCESS}/auth/callback?token_hash=h&type=recovery&next=/dashboard`)).toBe(
      `${A_ACCESS}/reset-password`,
    )
    expect(
      await location(setup(A, { redirectType: 'recovery' }).GET, `${A_ACCESS}/auth/callback?code=c&next=/dashboard`),
    ).toBe(`${A_ACCESS}/reset-password`)
  })

  it('exchanges a PKCE code and follows next', async () => {
    const { GET, exchangeCodeForSession } = setup(A)
    expect(await location(GET, `${A_ACCESS}/auth/callback?code=c&next=/settings`)).toBe(`${A_ACCESS}/settings`)
    expect(exchangeCodeForSession).toHaveBeenCalledWith('c')
  })

  it('honors custom paths', async () => {
    const { GET } = setup(A, { extra: { loginPath: '/entrar', resetPasswordPath: '/cuenta/contrasena' } })
    expect(await location(GET, `${A_ACCESS}/auth/callback?token_hash=h&type=recovery`)).toBe(`${A_ACCESS}/cuenta/contrasena`)
    expect(await location(GET, `${A_ACCESS}/auth/callback`)).toBe(`${A_ACCESS}/entrar?error=link_incomplete`)
  })
})

describe('failures keep their codes', () => {
  it('a rejected token hash', async () => {
    const { GET, onError } = setup(A, { verifyError: { message: 'Token has expired or is invalid', code: 'otp_expired', status: 403 } })
    expect(await location(GET, `${A_ACCESS}/auth/callback?token_hash=secret-hash&type=recovery`)).toBe(
      `${A_ACCESS}/login?error=link_invalid`,
    )
    expect(onError).toHaveBeenCalledWith({
      reason: 'verify_failed',
      type: 'recovery',
      code: 'otp_expired',
      status: 403,
      message: 'Token has expired or is invalid',
    })
    expect(JSON.stringify(onError.mock.calls)).not.toContain('secret-hash')
  })

  it('a failed code exchange', async () => {
    const { GET } = setup(A, { exchangeError: { message: 'invalid flow state' } })
    expect(await location(GET, `${A_ACCESS}/auth/callback?code=c`)).toBe(`${A_ACCESS}/login?error=link_invalid`)
  })

  it('a Supabase link error, without calling Supabase', async () => {
    const { GET, createClient } = setup(A)
    expect(await location(GET, `${A_ACCESS}/auth/callback?error=access_denied&error_code=otp_expired`)).toBe(
      `${A_ACCESS}/login?error=link_invalid`,
    )
    expect(createClient).not.toHaveBeenCalled()
  })

  it('an unsupported type', async () => {
    const { GET, verifyOtp } = setup(A)
    expect(await location(GET, `${A_ACCESS}/auth/callback?token_hash=h&type=sms`)).toBe(`${A_ACCESS}/login?error=link_invalid`)
    expect(verifyOtp).not.toHaveBeenCalled()
  })

  it('an incomplete link', async () => {
    const { GET } = setup(A)
    expect(await location(GET, `${A_ACCESS}/auth/callback?type=recovery`)).toBe(`${A_ACCESS}/login?error=link_incomplete`)
  })

  it.each([
    ['token_hash', '?token_hash=h1&token_hash=h2&type=recovery'],
    ['type', '?token_hash=h&type=signup&type=recovery'],
    ['code', '?code=c1&code=c2'],
    ['next', '?token_hash=h&type=signup&next=/a&next=//evil.example'],
  ])('a link repeating %s, before any exchange', async (_label, query) => {
    const { GET, createClient, onError } = setup(A)
    expect(await location(GET, `${A_ACCESS}/auth/callback${query}`)).toBe(`${A_ACCESS}/login?error=link_invalid`)
    expect(createClient).not.toHaveBeenCalled()
    expect(onError.mock.calls[0][0]).toMatchObject({ reason: 'ambiguous_link' })
  })
})

describe('set-password cookie', () => {
  async function cookies(deployment: AuthDeployment, url: string, options: Parameters<typeof setup>[1] = {}) {
    const { GET } = setup(deployment, options)
    const response = await GET(get(url, new URL(url).host))
    return response.cookies
  }

  it.each(['recovery', 'invite'])('is this app’s, host-only, for a %s link', async (type) => {
    const jar = await cookies(A, `${A_ACCESS}/auth/callback?token_hash=h&type=${type}`)
    expect(jar.get(setPasswordName(A))).toMatchObject({
      value: 'user-1',
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/',
      maxAge: 1800,
    })
    expect(jar.get(setPasswordName(A))?.domain).toBeUndefined()
    expect(jar.get('rhino-auth-set-password')).toBeUndefined()
  })

  it('is Secure and still host-only on an https shared deployment', async () => {
    const jar = await cookies(PROD, `${PROD_ACCESS}/auth/callback?token_hash=h&type=recovery`)
    const cookie = jar.get(setPasswordName(PROD))
    expect(cookie).toMatchObject({ value: 'user-1', secure: true })
    expect(cookie?.domain).toBeUndefined()
  })

  it('is set for a PKCE recovery code', async () => {
    const jar = await cookies(A, `${A_ACCESS}/auth/callback?code=c`, { redirectType: 'recovery' })
    expect(jar.get(setPasswordName(A))?.value).toBe('user-1')
  })

  it.each(['signup', 'magiclink'])('is not set for a %s link', async (type) => {
    const jar = await cookies(A, `${A_ACCESS}/auth/callback?token_hash=h&type=${type}`)
    expect(jar.getAll()).toEqual([])
  })

  it('is not set when the link is rejected', async () => {
    const jar = await cookies(A, `${A_ACCESS}/auth/callback?token_hash=h&type=recovery`, {
      verifyError: { message: 'Token has expired or is invalid' },
    })
    expect(jar.getAll()).toEqual([])
  })
})

describe('configuration errors fail when the handler is created', () => {
  const createClient = async () => ({}) as SupabaseClient
  it.each([
    ['an invalid deployment', { deployment: { ...A, appOrigins: [A_STOCK] } }],
    ['a protocol-relative login path', { deployment: A, loginPath: '//evil.example' }],
    ['a reset path with a query', { deployment: A, resetPasswordPath: '/reset-password?x=1' }],
    ['a relative reset path', { deployment: A, resetPasswordPath: 'reset-password' }],
  ])('%s', (_label, options) => {
    expect(() => createAuthCallbackHandler({ createClient, ...options })).toThrow(AuthDeploymentError)
  })
})
