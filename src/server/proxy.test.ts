// @vitest-environment node
import { AuthApiError } from '@supabase/supabase-js'
import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createAuthProxy, updateAuthSession } from './proxy'

type CookieToSet = { name: string; value: string; options: Record<string, unknown> }

// What the fake Supabase client does when the proxy refreshes the session.
const auth = vi.hoisted(() => ({
  claims: null as Record<string, unknown> | null,
  error: null as unknown,
  cookiesToSet: [] as CookieToSet[],
  headers: undefined as Record<string, string> | undefined,
  cookieOptions: undefined as unknown,
}))

vi.mock('@supabase/ssr', () => ({
  createServerClient: (
    _url: string,
    _key: string,
    {
      cookies,
      cookieOptions,
    }: {
      cookies: { setAll: (c: CookieToSet[], h?: Record<string, string>) => void }
      cookieOptions?: unknown
    },
  ) => {
    auth.cookieOptions = cookieOptions
    return {
      auth: {
        async getClaims() {
          if (auth.cookiesToSet.length) cookies.setAll(auth.cookiesToSet, auth.headers)
          return { data: auth.claims ? { claims: auth.claims } : null, error: auth.error }
        },
      },
    }
  },
}))

const OPTIONS = { supabaseUrl: 'https://abcd1234.supabase.co', supabaseKey: 'anon-key' }
const ORIGIN = 'https://app.example.com'
const ZONE_ORIGIN = 'https://code.app.rhinoautoglass.mx'

function request(path: string, cookie?: string, origin = ORIGIN) {
  return new NextRequest(`${origin}${path}`, cookie ? { headers: { cookie } } : undefined)
}

describe('createAuthProxy', () => {
  beforeEach(() => {
    auth.claims = null
    auth.error = null
    auth.cookiesToSet = []
    auth.headers = undefined
    auth.cookieOptions = undefined
  })

  it('sends signed-out users on protected pages to /login', async () => {
    const response = await createAuthProxy(OPTIONS)(request('/orders?page=2'))

    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toBe(`${ORIGIN}/login`)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
  })

  it.each(['/login', '/signup', '/forgot-password', '/reset-password', '/auth/callback'])(
    'lets signed-out users open %s',
    async (path) => {
      const response = await createAuthProxy(OPTIONS)(request(path))
      expect(response.headers.get('location')).toBeNull()
    },
  )

  it('sends signed-in users away from guest-only pages', async () => {
    auth.claims = { sub: 'user-1' }
    const response = await createAuthProxy(OPTIONS)(request('/login'))
    expect(response.headers.get('location')).toBe(`${ORIGIN}/`)
  })

  it('sends signed-in users away from /reset-password without the set-password cookie', async () => {
    auth.claims = { sub: 'user-1' }
    const response = await createAuthProxy(OPTIONS)(request('/reset-password'))
    expect(response.headers.get('location')).toBe(`${ORIGIN}/`)
  })

  it('opens /reset-password when the set-password cookie names the signed-in user', async () => {
    auth.claims = { sub: 'user-1' }
    const response = await createAuthProxy(OPTIONS)(
      request('/reset-password', 'rhino-auth-set-password=user-1'),
    )
    expect(response.headers.get('location')).toBeNull()
  })

  it('ignores a set-password cookie for another user', async () => {
    auth.claims = { sub: 'user-1' }
    const response = await createAuthProxy(OPTIONS)(
      request('/reset-password', 'rhino-auth-set-password=user-2'),
    )
    expect(response.headers.get('location')).toBe(`${ORIGIN}/`)
  })

  it('lets signed-in users through, with refreshed cookies and cache headers', async () => {
    auth.claims = { sub: 'user-1' }
    auth.cookiesToSet = [{ name: 'sb-abcd1234-auth-token', value: 'fresh', options: { path: '/' } }]
    auth.headers = { 'Cache-Control': 'private, no-cache, no-store, must-revalidate, max-age=0' }

    const response = await createAuthProxy(OPTIONS)(request('/orders'))

    expect(response.headers.get('location')).toBeNull()
    expect(response.cookies.get('sb-abcd1234-auth-token')?.value).toBe('fresh')
    expect(response.headers.get('cache-control')).toContain('no-store')
  })

  it('carries refreshed cookies onto a redirect', async () => {
    auth.claims = { sub: 'user-1' }
    auth.cookiesToSet = [{ name: 'sb-abcd1234-auth-token', value: 'fresh', options: { path: '/' } }]

    const response = await createAuthProxy(OPTIONS)(request('/signup'))

    expect(response.headers.get('location')).toBe(`${ORIGIN}/`)
    expect(response.cookies.get('sb-abcd1234-auth-token')?.value).toBe('fresh')
  })

  it('protects only what isProtected selects', async () => {
    const proxy = createAuthProxy({ ...OPTIONS, isProtected: (path) => path.startsWith('/admin') })

    expect((await proxy(request('/catalog'))).headers.get('location')).toBeNull()
    expect((await proxy(request('/admin'))).headers.get('location')).toBe(`${ORIGIN}/login`)
  })
})

describe('updateAuthSession', () => {
  beforeEach(() => {
    auth.claims = null
    auth.error = null
    auth.cookiesToSet = []
    auth.headers = undefined
    auth.cookieOptions = undefined
  })

  it('clears auth cookies when the refresh token is unknown', async () => {
    auth.error = new AuthApiError('Invalid Refresh Token: Refresh Token Not Found', 400, 'refresh_token_not_found')

    const session = await updateAuthSession(
      request(
        '/orders',
        'sb-abcd1234-auth-token.0=a; sb-abcd1234-auth-token.1=b; other=keep',
      ),
      OPTIONS,
    )

    expect(session.claims).toBeNull()
    const cleared = session.response.cookies.getAll().map(({ name, value }) => [name, value])
    expect(cleared).toEqual([
      ['sb-abcd1234-auth-token.0', ''],
      ['sb-abcd1234-auth-token.1', ''],
    ])
    expect(session.response.cookies.get('sb-abcd1234-auth-token.0')?.domain).toBeUndefined()
  })

  it('clears stale cookies with the zone domain on a zone host', async () => {
    auth.error = new AuthApiError('Invalid Refresh Token: Refresh Token Not Found', 400, 'refresh_token_not_found')

    const session = await updateAuthSession(
      request(
        '/orders',
        'sb-abcd1234-auth-token.0=a; sb-abcd1234-auth-token.1=b; other=keep',
        ZONE_ORIGIN,
      ),
      OPTIONS,
    )

    for (const name of ['sb-abcd1234-auth-token.0', 'sb-abcd1234-auth-token.1']) {
      const cookie = session.response.cookies.get(name)
      expect(cookie?.value).toBe('')
      expect(cookie?.domain).toBe('app.rhinoautoglass.mx')
    }
  })

  it('scopes session cookies to the shared zone on a zone host', async () => {
    await updateAuthSession(request('/', undefined, ZONE_ORIGIN), OPTIONS)
    expect(auth.cookieOptions).toEqual({ domain: 'app.rhinoautoglass.mx' })
  })

  it('keeps session cookies host-only outside the zone', async () => {
    await updateAuthSession(request('/'), OPTIONS)
    expect(auth.cookieOptions).toEqual({})
  })

  it('returns the claims of a signed-in user', async () => {
    auth.claims = { sub: 'user-1', email: 'user@example.com' }
    const session = await updateAuthSession(request('/'), OPTIONS)
    expect(session.claims).toEqual({ sub: 'user-1', email: 'user@example.com' })
  })
})
