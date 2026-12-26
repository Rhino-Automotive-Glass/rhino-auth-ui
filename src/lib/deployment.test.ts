// @vitest-environment node
// Synthetic installations only. Local ports follow the platform's example
// profiles: A (Access 3301, Stock 3201), B (3302, 3202), C (3303, no Stock).
import { describe, expect, it } from 'vitest'
import { getAuthCookieOptions } from './cookie-domain'
import {
  AuthDeploymentError,
  authDeploymentFromEnv,
  createAuthDeployment,
  getAuthCallbackUrl,
  isDeploymentHost,
  resolveAuthDeployment,
  resolveAuthRedirect,
  resolveEmailRedirect,
  type AuthDeployment,
  type AuthDeploymentEnv,
} from './deployment'

const A_ACCESS = 'http://localhost:3301'
const A_STOCK = 'http://localhost:3201'
const B_ACCESS = 'http://localhost:3302'
const B_STOCK = 'http://localhost:3202'
const C_ACCESS = 'http://localhost:3303'

const A: AuthDeployment = { customerId: 'customer-a', siteOrigin: A_ACCESS, appOrigins: [A_ACCESS, A_STOCK] }
const A_STOCK_APP: AuthDeployment = { ...A, siteOrigin: A_STOCK }
const B: AuthDeployment = { customerId: 'customer-b', siteOrigin: B_ACCESS, appOrigins: [B_ACCESS, B_STOCK] }
const B_STOCK_APP: AuthDeployment = { ...B, siteOrigin: B_STOCK }
const C: AuthDeployment = { customerId: 'customer-c', siteOrigin: C_ACCESS, appOrigins: [C_ACCESS] }

// Hosted shapes on the reserved .example TLD.
const PROD_ACCESS = 'https://access.apps.customer-a.example'
const PROD_STOCK = 'https://stock.apps.customer-a.example'
const PROD_HOST_ONLY: AuthDeployment = {
  customerId: 'customer-a',
  siteOrigin: PROD_ACCESS,
  appOrigins: [PROD_ACCESS, PROD_STOCK],
}
const PROD_SHARED: AuthDeployment = { ...PROD_HOST_ONLY, cookieMode: 'shared', cookieDomain: 'apps.customer-a.example' }

function failure(fn: () => unknown): AuthDeploymentError {
  try {
    fn()
  } catch (error) {
    expect(error).toBeInstanceOf(AuthDeploymentError)
    return error as AuthDeploymentError
  }
  throw new Error('expected AuthDeploymentError')
}

describe('createAuthDeployment', () => {
  it('normalizes and freezes a valid deployment, host-only by default', () => {
    const deployment = createAuthDeployment({
      customerId: 'customer-a',
      siteOrigin: 'HTTPS://Access.Apps.Customer-A.example/',
      appOrigins: ['https://access.apps.customer-a.example', 'https://STOCK.apps.customer-a.example'],
    })
    expect(deployment).toEqual({
      customerId: 'customer-a',
      siteOrigin: PROD_ACCESS,
      appOrigins: [PROD_ACCESS, PROD_STOCK],
      cookieMode: 'host-only',
    })
    expect(Object.isFrozen(deployment)).toBe(true)
    expect(Object.isFrozen(deployment.appOrigins)).toBe(true)
  })

  it.each([
    ['A Access', A],
    ['A Stock', A_STOCK_APP],
    ['B Access', B],
    ['B Stock', B_STOCK_APP],
    ['C Access only', C],
    ['hosted host-only', PROD_HOST_ONLY],
    ['hosted shared', PROD_SHARED],
    ['loopback shared under .localhost', {
      customerId: 'customer-a',
      siteOrigin: 'http://access.customer-a.localhost:3301',
      appOrigins: ['http://access.customer-a.localhost:3301', 'http://stock.customer-a.localhost:3201'],
      cookieMode: 'shared',
      cookieDomain: 'customer-a.localhost',
    } as AuthDeployment],
    ['Vercel preview, host-only', {
      customerId: 'customer-a',
      siteOrigin: 'https://access-git-feature-team.vercel.app',
      appOrigins: ['https://access-git-feature-team.vercel.app'],
    }],
    ['rhino installation in its own zone', {
      customerId: 'rhino',
      siteOrigin: 'https://app.rhinoautoglass.mx',
      appOrigins: ['https://app.rhinoautoglass.mx', 'https://stock.app.rhinoautoglass.mx'],
      cookieMode: 'shared',
      cookieDomain: 'app.rhinoautoglass.mx',
    } as AuthDeployment],
  ])('accepts %s', (_label, deployment) => {
    expect(() => createAuthDeployment(deployment)).not.toThrow()
  })

  it.each([
    ['too short', 'ab'],
    ['uppercase', 'Customer-A'],
    ['leading digit', '1customer'],
    ['double hyphen', 'customer--a'],
    ['trailing hyphen', 'customer-'],
    ['underscore', 'customer_a'],
    ['too long', `c${'x'.repeat(40)}`],
    ['empty', ''],
  ])('refuses a customerId that is %s', (_label, customerId) => {
    expect(failure(() => createAuthDeployment({ ...A, customerId })).field).toBe('customerId')
  })

  it.each([
    ['a path', 'https://access.customer-a.example/app'],
    ['a dot-segment path', 'https://access.customer-a.example/.'],
    ['an encoded dot segment', 'https://access.customer-a.example/%2e'],
    ['a query', 'https://access.customer-a.example/?x=1'],
    ['an empty query', 'https://access.customer-a.example?'],
    ['a fragment', 'https://access.customer-a.example#x'],
    ['credentials', 'https://user:pass@access.customer-a.example'],
    ['a username', 'https://user@access.customer-a.example'],
    ['plain http on a real host', 'http://access.customer-a.example'],
    ['an explicit default port', 'https://access.customer-a.example:443'],
    ['a trailing dot', 'https://access.customer-a.example.'],
    ['a single-label host', 'https://intranet'],
    ['an IPv4 address', 'https://203.0.113.10'],
    ['an IPv6 address', 'https://[2001:db8::1]'],
    // Next.js rewrites these to localhost in request URLs.
    ['a loopback IPv4 address', 'http://127.0.0.1:3301'],
    ['a loopback IPv6 address', 'http://[::1]:3301'],
    ['a non-HTTP scheme', 'ftp://access.customer-a.example'],
    ['javascript:', 'javascript:alert(1)'],
    ['whitespace', ' https://access.customer-a.example'],
    ['a newline', 'https://access.customer-a\n.example'],
    ['a tab', 'https://access.\tcustomer-a.example'],
    ['a backslash', 'https:\\\\access.customer-a.example'],
    ['non-ASCII (not punycode)', 'https://acceso.cliente-ñ.example'],
    ['a relative URL', '/access'],
    ['a protocol-relative URL', '//access.customer-a.example'],
    ['an empty label', 'https://access..customer-a.example'],
    ['an invalid label', 'https://-access.customer-a.example'],
  ])('refuses a siteOrigin with %s', (_label, siteOrigin) => {
    const error = failure(() => createAuthDeployment({ ...PROD_HOST_ONLY, siteOrigin, appOrigins: [siteOrigin] }))
    expect(error.field).toMatch(/^(siteOrigin|appOrigins\[0\])$/)
    // The message never repeats the value: it may carry credentials.
    expect(error.message).not.toContain('pass')
  })

  it('refuses appOrigins without siteOrigin', () => {
    expect(failure(() => createAuthDeployment({ ...A, appOrigins: [A_STOCK] })).field).toBe('appOrigins')
  })

  it('refuses a repeated app origin, even written differently', () => {
    expect(
      failure(() => createAuthDeployment({ ...PROD_HOST_ONLY, appOrigins: [PROD_ACCESS, 'HTTPS://ACCESS.apps.customer-a.example'] })).field,
    ).toBe('appOrigins')
  })

  it('refuses an empty or oversized appOrigins', () => {
    expect(failure(() => createAuthDeployment({ ...A, appOrigins: [] })).field).toBe('appOrigins')
    const many = Array.from({ length: 17 }, (_, i) => `http://localhost:${4000 + i}`)
    expect(failure(() => createAuthDeployment({ ...A, siteOrigin: many[0], appOrigins: many })).field).toBe('appOrigins')
  })

  it('refuses loopback test origins mixed with real ones', () => {
    expect(
      failure(() => createAuthDeployment({ customerId: 'customer-a', siteOrigin: A_ACCESS, appOrigins: [A_ACCESS, PROD_STOCK] })).field,
    ).toBe('appOrigins')
  })

  it('refuses a cookie domain in host-only mode, and shared mode without one', () => {
    expect(failure(() => createAuthDeployment({ ...PROD_HOST_ONLY, cookieDomain: 'apps.customer-a.example' })).field).toBe('cookieDomain')
    expect(failure(() => createAuthDeployment({ ...PROD_HOST_ONLY, cookieMode: 'shared' })).field).toBe('cookieDomain')
  })

  it('refuses an unknown cookie mode', () => {
    expect(
      failure(() => createAuthDeployment({ ...PROD_HOST_ONLY, cookieMode: 'global' as never })).field,
    ).toBe('cookieMode')
  })

  it.each([
    ['the registrable apex (public website)', 'customer-a.example'],
    ['an apex under a second-level suffix', 'customer.com.mx'],
    ['a shared hosting suffix', 'vercel.app'],
    ['a project on a shared hosting suffix', 'customer-a.vercel.app'],
    ['Supabase', 'customer-a.supabase.co'],
    ['a TLD', 'example'],
    ['a leading dot', '.apps.customer-a.example'],
    ['a trailing dot', 'apps.customer-a.example.'],
    ['an IP address', '203.0.113.10'],
    ['a domain with a port', 'apps.customer-a.example:443'],
    ['an invalid label', 'apps.-customer.example'],
    ['loopback for https origins', 'customer-a.localhost'],
  ])('refuses a shared cookie domain that is %s', (_label, cookieDomain) => {
    expect(failure(() => createAuthDeployment({ ...PROD_SHARED, cookieDomain })).field).toMatch(/^(cookieDomain|appOrigins\[\d\])$/)
  })

  it('refuses a shared domain that does not contain every app', () => {
    const error = failure(() =>
      createAuthDeployment({
        ...PROD_SHARED,
        appOrigins: [PROD_ACCESS, 'https://stock.other-customer.example'],
      }),
    )
    expect(error.field).toBe('appOrigins[1]')
  })

  it('refuses a shared domain whose name merely ends like the apps', () => {
    // evil-apps.customer-a.example is not inside apps.customer-a.example.
    expect(
      failure(() =>
        createAuthDeployment({
          ...PROD_SHARED,
          siteOrigin: 'https://access.evil-apps.customer-a.example',
          appOrigins: ['https://access.evil-apps.customer-a.example'],
        }),
      ).field,
    ).toBe('appOrigins[0]')
  })

  it('accepts mixed-case shared domains and normalizes them', () => {
    expect(createAuthDeployment({ ...PROD_SHARED, cookieDomain: 'Apps.Customer-A.example' }).cookieDomain).toBe(
      'apps.customer-a.example',
    )
  })

  it('refuses loopback shared mode outside .localhost', () => {
    expect(
      failure(() => createAuthDeployment({ ...A, cookieMode: 'shared', cookieDomain: 'localhost' })).field,
    ).toBe('cookieDomain')
  })

  it('keeps every other installation out of the Rhino domain', () => {
    expect(
      failure(() =>
        createAuthDeployment({
          customerId: 'customer-a',
          siteOrigin: 'https://customer-a.app.rhinoautoglass.mx',
          appOrigins: ['https://customer-a.app.rhinoautoglass.mx'],
        }),
      ).field,
    ).toBe('appOrigins[0]')
  })

  it('refuses something that is not a deployment', () => {
    expect(failure(() => createAuthDeployment(null as never)).field).toBe('deployment')
  })
})

describe('session storage names', () => {
  const names = (d: AuthDeployment) => {
    const resolved = resolveAuthDeployment(d)
    return [resolved.sessionCookieName, resolved.setPasswordCookieName]
  }

  it('are distinct for every app of every installation, even on one hostname', () => {
    const all = [A, A_STOCK_APP, B, B_STOCK_APP, C].flatMap(names)
    expect(new Set(all).size).toBe(all.length)
  })

  it('are stable and readable', () => {
    const [session, setPassword] = names(A)
    expect(session).toMatch(/^sb-customer-a-[0-9a-f]{8}-auth-token$/)
    expect(setPassword).toMatch(/^sb-customer-a-[0-9a-f]{8}-set-password$/)
    expect(names({ ...A })).toEqual([session, setPassword])
    // Written differently, the same origin gives the same names.
    expect(names({ ...A, siteOrigin: 'HTTP://LOCALHOST:3301/' })).toEqual([session, setPassword])
  })

  it('in shared mode, one session name for the installation and a set-password name per app', () => {
    const access = resolveAuthDeployment(PROD_SHARED)
    const stock = resolveAuthDeployment({ ...PROD_SHARED, siteOrigin: PROD_STOCK })
    expect(access.sessionCookieName).toBe('sb-customer-a-auth-token')
    expect(stock.sessionCookieName).toBe('sb-customer-a-auth-token')
    expect(access.setPasswordCookieName).not.toBe(stock.setPasswordCookieName)
  })

  it('differ between host-only and shared, so a mode change never reads a cookie of the other scope', () => {
    expect(resolveAuthDeployment(PROD_HOST_ONLY).sessionCookieName).not.toBe(
      resolveAuthDeployment(PROD_SHARED).sessionCookieName,
    )
  })

  it('never collide with the legacy names', () => {
    const all = [A, B, C, PROD_SHARED].flatMap(names)
    expect(all).not.toContain('rhino-auth-set-password')
    expect(all.some((name) => /^sb-[a-z0-9]+-auth-token$/.test(name) && !name.includes('customer'))).toBe(false)
  })
})

describe('getAuthCookieOptions with a deployment', () => {
  it('host-only: name, path, lax, not secure on loopback http, no domain', () => {
    expect(getAuthCookieOptions('localhost:3301', A)).toEqual({
      name: resolveAuthDeployment(A).sessionCookieName,
      path: '/',
      sameSite: 'lax',
      secure: false,
    })
  })

  it('shared: the installation domain and Secure on https', () => {
    expect(getAuthCookieOptions('stock.apps.customer-a.example', { ...PROD_SHARED, siteOrigin: PROD_STOCK })).toEqual({
      name: 'sb-customer-a-auth-token',
      path: '/',
      sameSite: 'lax',
      secure: true,
      domain: 'apps.customer-a.example',
    })
  })

  it.each([
    ['the Host header', 'localhost:3301'],
    ['window.location.hostname', 'localhost'],
    ['upper case', 'LocalHost:3301'],
    ['no host (server render of a client component)', undefined],
    ['null', null],
  ])('accepts %s', (_label, host) => {
    expect(getAuthCookieOptions(host, A).name).toBe(resolveAuthDeployment(A).sessionCookieName)
  })

  it.each([
    ['a default https port', 'access.apps.customer-a.example:443'],
    ['mixed case', 'ACCESS.apps.Customer-A.example'],
  ])('accepts %s on a hosted site', (_label, host) => {
    expect(() => getAuthCookieOptions(host, PROD_HOST_ONLY)).not.toThrow()
  })

  it.each([
    ['another installation on the same hostname', 'localhost:3302'],
    ['another app of the same installation', 'localhost:3201'],
    ['a foreign host', 'evil.example'],
    ['a trailing dot', 'localhost.:3301'],
    ['a host with a path', 'localhost:3301/x'],
    ['a host with credentials', 'user@localhost:3301'],
    ['an empty host', ''],
  ])('throws for %s', (_label, host) => {
    expect(failure(() => getAuthCookieOptions(host, A)).field).toBe('host')
  })

  it('throws for an invalid deployment', () => {
    expect(() => getAuthCookieOptions('localhost:3301', { ...A, appOrigins: [] })).toThrow(AuthDeploymentError)
  })

  it('keeps the one-argument legacy form unchanged', () => {
    expect(getAuthCookieOptions('code.app.rhinoautoglass.mx')).toEqual({ domain: 'app.rhinoautoglass.mx' })
    expect(getAuthCookieOptions('localhost:3301')).toEqual({})
    expect(getAuthCookieOptions('localhost:3301', undefined)).toEqual({})
  })
})

describe('isDeploymentHost', () => {
  it.each([
    ['localhost:3301', true],
    ['LOCALHOST:3301', true],
    ['localhost', false],
    ['localhost:3302', false],
    ['localhost:03301', false],
    ['127.0.0.1:3301', false],
    ['localhost.:3301', false],
    [' localhost:3301', false],
    ['localhost:3301 ', false],
    ['localhost:3301@evil.example', false],
  ])('%j → %s for A Access', (host, expected) => {
    expect(isDeploymentHost(host, A)).toBe(expected)
  })

  it.each([
    ['access.apps.customer-a.example', true],
    ['access.apps.customer-a.example:443', true],
    ['access.apps.customer-a.example:80', false],
    ['access.apps.customer-a.example:8443', false],
    ['stock.apps.customer-a.example', false],
    ['access.apps.customer-a.example.evil.example', false],
  ])('%j → %s for a hosted site', (host, expected) => {
    expect(isDeploymentHost(host, PROD_HOST_ONLY)).toBe(expected)
  })

  it('refuses missing hosts', () => {
    expect(isDeploymentHost(null, A)).toBe(false)
    expect(isDeploymentHost(undefined, A)).toBe(false)
  })
})

describe('resolveAuthRedirect', () => {
  it.each([
    ['/orders', '/orders'],
    ['/orders?tab=open#recent', '/orders?tab=open#recent'],
    [`${A_ACCESS}/settings`, '/settings'],
    ['HTTP://LOCALHOST:3301/settings', '/settings'],
    ['/a/../b', '/b'],
  ])('keeps the same-origin destination %j', (value, expected) => {
    expect(resolveAuthRedirect(value, A)).toBe(expected)
  })

  it.each([
    ['missing', undefined],
    ['null', null],
    ['empty', ''],
    ['protocol-relative', '//evil.example'],
    ['backslash', '/\\evil.example'],
    ['tab', '/\t/evil.example'],
    ['newline', '/\n/evil.example'],
    ['dot segment to //', '/.//evil.example'],
    ['encoded dot segment to //', '/%2e//evil.example'],
    ['parent segment to //', '/x/..//evil.example'],
    ['encoded parent segment to //', '/%2E%2E//evil.example'],
    ['leading space', ' /orders'],
    ['trailing space', '/orders '],
    ['absolute off-site', 'https://evil.example/'],
    ['credentials', 'http://user:pass@localhost:3301/orders'],
    ['javascript:', 'javascript:alert(1)'],
    ['data:', 'data:text/html,x'],
    ['another app without allowAppOrigins', `${A_STOCK}/items`],
    ['another installation', `${B_ACCESS}/`],
    ['another port', 'http://localhost:9999/'],
    ['https on the http site', 'https://localhost:3301/'],
    ['oversized', `/${'x'.repeat(2050)}`],
  ])('falls back for %s', (_label, value) => {
    expect(resolveAuthRedirect(value as string | undefined, A)).toBe('/')
  })

  it('accepts the installation’s other apps only when allowed, as absolute URLs', () => {
    expect(resolveAuthRedirect(`${A_STOCK}/items?x=1`, A, { allowAppOrigins: true })).toBe(`${A_STOCK}/items?x=1`)
    expect(resolveAuthRedirect(`${B_STOCK}/items`, A, { allowAppOrigins: true })).toBe('/')
    expect(resolveAuthRedirect('//localhost:3201/items', A, { allowAppOrigins: true })).toBe(`${A_STOCK}/items`)
    expect(resolveAuthRedirect(`${A_STOCK}//evil.example`, A, { allowAppOrigins: true })).toBe('/')
    // Paths still resolve on this app.
    expect(resolveAuthRedirect('/orders', A, { allowAppOrigins: true })).toBe('/orders')
  })

  it('uses a custom fallback, which must itself be a safe path', () => {
    expect(resolveAuthRedirect('//evil.example', A, { fallback: '/dashboard' })).toBe('/dashboard')
    expect(failure(() => resolveAuthRedirect('/x', A, { fallback: '//evil.example' })).field).toBe('fallback')
  })

  it('never returns something that changes origin when parsed again', () => {
    const inputs = ['/.//a.example', '/%2e%2e//a.example', '/./\\a.example', '/x/%2E%2E//a.example', '/%5C%5Ca.example']
    for (const value of inputs) {
      const result = resolveAuthRedirect(value, A)
      expect(new URL(result, A_ACCESS).origin).toBe(A_ACCESS)
    }
  })
})

describe('getAuthCallbackUrl', () => {
  it('is this app’s callback on its configured origin', () => {
    expect(getAuthCallbackUrl(A)).toBe(`${A_ACCESS}/auth/callback`)
    expect(getAuthCallbackUrl(A_STOCK_APP)).toBe(`${A_STOCK}/auth/callback`)
    expect(getAuthCallbackUrl(PROD_SHARED)).toBe(`${PROD_ACCESS}/auth/callback`)
  })

  it('may name another app of the installation (invitations into Stock)', () => {
    expect(getAuthCallbackUrl(A, { origin: A_STOCK })).toBe(`${A_STOCK}/auth/callback`)
  })

  it.each([
    ['another installation', B_STOCK],
    ['a path', `${A_STOCK}/x`],
    ['a foreign origin', 'https://evil.example'],
  ])('refuses %s', (_label, origin) => {
    expect(failure(() => getAuthCallbackUrl(A, { origin })).field).toBe('origin')
  })
})

describe('resolveEmailRedirect', () => {
  it('defaults to this app’s callback, with the deprecated resetPath as next', () => {
    expect(resolveEmailRedirect(undefined, A)).toBe(`${A_ACCESS}/auth/callback`)
    expect(resolveEmailRedirect(undefined, A, '/reset-password')).toBe(
      `${A_ACCESS}/auth/callback?next=%2Freset-password`,
    )
    expect(resolveEmailRedirect(undefined, A, '')).toBe(`${A_ACCESS}/auth/callback`)
  })

  it('accepts an absolute URL on an app of the installation', () => {
    expect(resolveEmailRedirect(`${A_STOCK}/auth/callback`, A)).toBe(`${A_STOCK}/auth/callback`)
  })

  it.each([
    ['a relative path', '/auth/callback'],
    ['another installation', `${B_ACCESS}/auth/callback`],
    ['a foreign origin', 'https://evil.example/auth/callback'],
    ['credentials', 'http://u:p@localhost:3301/auth/callback'],
    ['a fragment', `${A_ACCESS}/auth/callback#x`],
    ['a double-slash path', `${A_ACCESS}//evil.example`],
    ['whitespace', ` ${A_ACCESS}/auth/callback`],
  ])('refuses %s', (_label, redirectTo) => {
    expect(failure(() => resolveEmailRedirect(redirectTo, A)).field).toBe('redirectTo')
  })

  it('refuses a malformed resetPath', () => {
    expect(failure(() => resolveEmailRedirect(undefined, A, '//evil.example')).field).toBe('resetPath')
  })
})

describe('authDeploymentFromEnv', () => {
  const env = (overrides: AuthDeploymentEnv): AuthDeploymentEnv => ({
    NEXT_PUBLIC_CUSTOMER_ID: 'customer-a',
    NEXT_PUBLIC_SITE_URL: A_ACCESS,
    NEXT_PUBLIC_ACCESS_URL: A_ACCESS,
    NEXT_PUBLIC_STOCK_URL: A_STOCK,
    ...overrides,
  })

  it('maps A Access, A Stock, B and C', () => {
    expect(authDeploymentFromEnv(env({}))).toEqual({
      customerId: 'customer-a',
      siteOrigin: A_ACCESS,
      appOrigins: [A_ACCESS, A_STOCK],
      cookieMode: 'host-only',
    })
    expect(authDeploymentFromEnv(env({ NEXT_PUBLIC_SITE_URL: A_STOCK }))?.siteOrigin).toBe(A_STOCK)
    expect(
      authDeploymentFromEnv({
        NEXT_PUBLIC_CUSTOMER_ID: 'customer-b',
        NEXT_PUBLIC_SITE_URL: B_STOCK,
        NEXT_PUBLIC_ACCESS_URL: B_ACCESS,
        NEXT_PUBLIC_STOCK_URL: B_STOCK,
        NEXT_PUBLIC_AUTH_COOKIE_MODE: 'host-only',
      }),
    ).toMatchObject({ customerId: 'customer-b', siteOrigin: B_STOCK })
    expect(
      authDeploymentFromEnv({
        NEXT_PUBLIC_CUSTOMER_ID: 'customer-c',
        NEXT_PUBLIC_SITE_URL: C_ACCESS,
        NEXT_PUBLIC_ACCESS_URL: C_ACCESS,
        NEXT_PUBLIC_STOCK_URL: '',
      }),
    ).toEqual({ customerId: 'customer-c', siteOrigin: C_ACCESS, appOrigins: [C_ACCESS], cookieMode: 'host-only' })
  })

  it('maps shared mode with its domain', () => {
    expect(
      authDeploymentFromEnv({
        NEXT_PUBLIC_CUSTOMER_ID: 'customer-a',
        NEXT_PUBLIC_SITE_URL: PROD_STOCK,
        NEXT_PUBLIC_ACCESS_URL: PROD_ACCESS,
        NEXT_PUBLIC_STOCK_URL: PROD_STOCK,
        NEXT_PUBLIC_AUTH_COOKIE_MODE: 'shared',
        NEXT_PUBLIC_AUTH_COOKIE_DOMAIN: 'apps.customer-a.example',
        NEXT_PUBLIC_SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co',
      }),
    ).toEqual({ ...PROD_SHARED, siteOrigin: PROD_STOCK })
  })

  it('returns undefined only for the explicit Rhino compatibility mode', () => {
    expect(
      authDeploymentFromEnv({ NEXT_PUBLIC_CUSTOMER_ID: 'rhino', NEXT_PUBLIC_AUTH_COOKIE_MODE: 'rhino-legacy' }),
    ).toBeUndefined()
    expect(
      authDeploymentFromEnv({
        NEXT_PUBLIC_CUSTOMER_ID: 'rhino',
        NEXT_PUBLIC_AUTH_COOKIE_MODE: 'rhino-legacy',
        NEXT_PUBLIC_SITE_URL: 'https://app.rhinoautoglass.mx',
        NEXT_PUBLIC_STOCK_URL: 'https://rhino-stock.vercel.app',
      }),
    ).toBeUndefined()
  })

  it.each<[string, AuthDeploymentEnv, string]>([
    ['no settings at all (no production fallback)', {}, 'NEXT_PUBLIC_CUSTOMER_ID'],
    ['rhino-legacy for another customer', { NEXT_PUBLIC_CUSTOMER_ID: 'customer-a', NEXT_PUBLIC_AUTH_COOKIE_MODE: 'rhino-legacy' }, 'NEXT_PUBLIC_AUTH_COOKIE_MODE'],
    ['rhino-legacy without a customer', { NEXT_PUBLIC_AUTH_COOKIE_MODE: 'rhino-legacy' }, 'NEXT_PUBLIC_AUTH_COOKIE_MODE'],
    ['rhino-legacy with a cookie domain', { NEXT_PUBLIC_CUSTOMER_ID: 'rhino', NEXT_PUBLIC_AUTH_COOKIE_MODE: 'rhino-legacy', NEXT_PUBLIC_AUTH_COOKIE_DOMAIN: 'app.rhinoautoglass.mx' }, 'NEXT_PUBLIC_AUTH_COOKIE_DOMAIN'],
    ['rhino-legacy with a malformed URL', { NEXT_PUBLIC_CUSTOMER_ID: 'rhino', NEXT_PUBLIC_AUTH_COOKIE_MODE: 'rhino-legacy', NEXT_PUBLIC_SITE_URL: 'https://app.rhinoautoglass.mx/login' }, 'NEXT_PUBLIC_SITE_URL'],
    ['a missing site URL', { NEXT_PUBLIC_CUSTOMER_ID: 'customer-a', NEXT_PUBLIC_ACCESS_URL: A_ACCESS }, 'NEXT_PUBLIC_SITE_URL'],
    ['a missing Access URL', { NEXT_PUBLIC_CUSTOMER_ID: 'customer-a', NEXT_PUBLIC_SITE_URL: A_ACCESS }, 'NEXT_PUBLIC_ACCESS_URL'],
    ['a site URL that is neither app', { ...{ NEXT_PUBLIC_CUSTOMER_ID: 'customer-a', NEXT_PUBLIC_ACCESS_URL: A_ACCESS, NEXT_PUBLIC_STOCK_URL: A_STOCK }, NEXT_PUBLIC_SITE_URL: B_ACCESS }, 'NEXT_PUBLIC_SITE_URL'],
    ['Stock on Access’s origin', { NEXT_PUBLIC_CUSTOMER_ID: 'customer-a', NEXT_PUBLIC_SITE_URL: A_ACCESS, NEXT_PUBLIC_ACCESS_URL: A_ACCESS, NEXT_PUBLIC_STOCK_URL: A_ACCESS }, 'NEXT_PUBLIC_STOCK_URL'],
    ['an unknown cookie mode', { NEXT_PUBLIC_CUSTOMER_ID: 'customer-a', NEXT_PUBLIC_SITE_URL: A_ACCESS, NEXT_PUBLIC_ACCESS_URL: A_ACCESS, NEXT_PUBLIC_AUTH_COOKIE_MODE: 'host_only' }, 'NEXT_PUBLIC_AUTH_COOKIE_MODE'],
    ['a domain with host-only', { NEXT_PUBLIC_CUSTOMER_ID: 'customer-a', NEXT_PUBLIC_SITE_URL: A_ACCESS, NEXT_PUBLIC_ACCESS_URL: A_ACCESS, NEXT_PUBLIC_AUTH_COOKIE_DOMAIN: 'customer-a.localhost' }, 'NEXT_PUBLIC_AUTH_COOKIE_DOMAIN'],
    ['shared without a domain', { NEXT_PUBLIC_CUSTOMER_ID: 'customer-a', NEXT_PUBLIC_SITE_URL: PROD_ACCESS, NEXT_PUBLIC_ACCESS_URL: PROD_ACCESS, NEXT_PUBLIC_AUTH_COOKIE_MODE: 'shared' }, 'NEXT_PUBLIC_AUTH_COOKIE_DOMAIN'],
    ['an invalid customer id', { NEXT_PUBLIC_CUSTOMER_ID: 'Customer A', NEXT_PUBLIC_SITE_URL: A_ACCESS, NEXT_PUBLIC_ACCESS_URL: A_ACCESS }, 'NEXT_PUBLIC_CUSTOMER_ID'],
    ['an invalid Stock URL', { NEXT_PUBLIC_CUSTOMER_ID: 'customer-a', NEXT_PUBLIC_SITE_URL: A_ACCESS, NEXT_PUBLIC_ACCESS_URL: A_ACCESS, NEXT_PUBLIC_STOCK_URL: 'localhost:3201' }, 'NEXT_PUBLIC_STOCK_URL'],
    ['a site URL with whitespace', { NEXT_PUBLIC_CUSTOMER_ID: 'customer-a', NEXT_PUBLIC_SITE_URL: `${A_ACCESS} `, NEXT_PUBLIC_ACCESS_URL: A_ACCESS }, 'NEXT_PUBLIC_SITE_URL'],
    ['a production app with a loopback project', { NEXT_PUBLIC_CUSTOMER_ID: 'customer-a', NEXT_PUBLIC_SITE_URL: PROD_ACCESS, NEXT_PUBLIC_ACCESS_URL: PROD_ACCESS, NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321' }, 'NEXT_PUBLIC_SUPABASE_URL'],
    ['a project URL with credentials', { NEXT_PUBLIC_CUSTOMER_ID: 'customer-a', NEXT_PUBLIC_SITE_URL: A_ACCESS, NEXT_PUBLIC_ACCESS_URL: A_ACCESS, NEXT_PUBLIC_SUPABASE_URL: 'http://u:p@127.0.0.1:54321' }, 'NEXT_PUBLIC_SUPABASE_URL'],
    ['a shared domain outside the apps', { NEXT_PUBLIC_CUSTOMER_ID: 'customer-a', NEXT_PUBLIC_SITE_URL: PROD_ACCESS, NEXT_PUBLIC_ACCESS_URL: PROD_ACCESS, NEXT_PUBLIC_STOCK_URL: 'https://stock.other.example', NEXT_PUBLIC_AUTH_COOKIE_MODE: 'shared', NEXT_PUBLIC_AUTH_COOKIE_DOMAIN: 'apps.customer-a.example' }, 'NEXT_PUBLIC_STOCK_URL'],
  ])('refuses %s, naming the variable', (_label, input, variable) => {
    const error = failure(() => authDeploymentFromEnv(input))
    expect(error.field).toBe(variable)
    expect(error.message.startsWith(`${variable}: `)).toBe(true)
  })

  it('accepts a loopback project for local test apps', () => {
    expect(() =>
      authDeploymentFromEnv({
        NEXT_PUBLIC_CUSTOMER_ID: 'customer-a',
        NEXT_PUBLIC_SITE_URL: A_ACCESS,
        NEXT_PUBLIC_ACCESS_URL: A_ACCESS,
        NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
      }),
    ).not.toThrow()
  })

  it('refuses a non-object', () => {
    expect(failure(() => authDeploymentFromEnv(undefined as never)).field).toBe('env')
  })
})
