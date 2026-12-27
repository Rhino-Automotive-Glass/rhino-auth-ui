// @vitest-environment node
// The Supabase project URL: one rule for authDeploymentFromEnv (deployment
// and rhino-legacy modes) and for the proxy helpers. Offline: every value is
// synthetic, and fetch fails the test if anything calls it.
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as deploymentEntry from '../deployment'
import * as clientEntry from '../index'
import * as serverEntry from '../server'
import { createAuthProxy, updateAuthSession } from '../server/proxy'
import {
  AuthDeploymentError,
  assertSupabaseUrl,
  authDeploymentFromEnv,
  createAuthDeployment,
  type AuthDeployment,
  type AuthDeploymentEnv,
} from './deployment'

const FIELD = 'NEXT_PUBLIC_SUPABASE_URL'
const REPORTED = 'https://project.example.test/subpath?foo=bar#stuff'
const HOSTED_PROJECT = 'https://project.example.test'
const LOCAL_PROJECT = 'http://127.0.0.1:54321'

const HOSTED_ACCESS = 'https://access.apps.customer-a.example'
const HOSTED_STOCK = 'https://stock.apps.customer-a.example'

const HOSTED: AuthDeploymentEnv = {
  NEXT_PUBLIC_CUSTOMER_ID: 'customer-a',
  NEXT_PUBLIC_SITE_URL: HOSTED_ACCESS,
  NEXT_PUBLIC_ACCESS_URL: HOSTED_ACCESS,
}
const LOCAL: AuthDeploymentEnv = {
  NEXT_PUBLIC_CUSTOMER_ID: 'customer-a',
  NEXT_PUBLIC_SITE_URL: 'http://localhost:3301',
  NEXT_PUBLIC_ACCESS_URL: 'http://localhost:3301',
}
const LEGACY: AuthDeploymentEnv = {
  NEXT_PUBLIC_CUSTOMER_ID: 'rhino',
  NEXT_PUBLIC_AUTH_COOKIE_MODE: 'rhino-legacy',
}
const LEGACY_HOSTED: AuthDeploymentEnv = { ...LEGACY, NEXT_PUBLIC_SITE_URL: 'https://app.rhinoautoglass.mx' }
const LEGACY_LOCAL: AuthDeploymentEnv = { ...LEGACY, NEXT_PUBLIC_SITE_URL: 'http://localhost:3000' }

const withProject = (env: AuthDeploymentEnv, url: string): AuthDeploymentEnv => ({ ...env, [FIELD]: url })

function refusal(fn: () => unknown): AuthDeploymentError {
  try {
    fn()
  } catch (error) {
    expect(error).toBeInstanceOf(AuthDeploymentError)
    return error as AuthDeploymentError
  }
  throw new Error('expected AuthDeploymentError')
}

/** The error names the field and carries none of the value, in any property. */
function expectRefused(fn: () => unknown, field: string, ...secrets: string[]) {
  const error = refusal(fn)
  expect(error.field).toBe(field)
  expect(error.message.startsWith(`${field}: `)).toBe(true)
  const seen = [error.message, String(error), JSON.stringify(error), String((error as { cause?: unknown }).cause ?? '')].join('\n')
  for (const secret of secrets) expect(seen).not.toContain(secret)
  return error
}

const fetchSpy = vi.fn(() => {
  throw new Error('validation must not use the network')
})
beforeEach(() => {
  vi.stubGlobal('fetch', fetchSpy)
})
afterEach(() => {
  expect(fetchSpy).not.toHaveBeenCalled()
  fetchSpy.mockClear()
  vi.unstubAllGlobals()
})

// Not an origin, whatever the deployment. `marker` parts must never be echoed.
const MALFORMED: [string, string][] = [
  ['the reported path, query and fragment', REPORTED],
  ['a path', 'https://project.example.test/marker'],
  ['a REST path', 'https://project.example.test/rest/v1'],
  ['a query', 'https://project.example.test?marker=1'],
  ['a query after the root slash', 'https://project.example.test/?marker=1'],
  ['a fragment', 'https://project.example.test#marker'],
  ['an empty query marker', 'https://project.example.test?'],
  ['an empty query marker after the slash', 'https://project.example.test/?'],
  ['an empty fragment marker', 'https://project.example.test#'],
  ['an empty fragment marker after the slash', 'https://project.example.test/#'],
  ['both empty markers', 'https://project.example.test/?#'],
  ['a dot segment', 'https://project.example.test/.'],
  ['a parent segment', 'https://project.example.test/marker/..'],
  ['an encoded dot segment', 'https://project.example.test/%2e'],
  ['an encoded parent segment', 'https://project.example.test/marker/%2E%2E'],
  ['an encoded slash', 'https://project.example.test/%2f'],
  ['an encoded backslash', 'https://project.example.test/%5c'],
  ['an encoded slash in the host', 'https://project.example.test%2fmarker'],
  ['a percent-encoded host', 'https://pro%6Aect.example.test'],
  ['two trailing slashes', 'https://project.example.test//'],
  ['a trailing backslash', 'https://project.example.test\\'],
  ['a backslash path', 'https://project.example.test\\marker'],
  ['backslashes for slashes', 'https:\\\\project.example.test'],
  ['no slashes', 'https:project.example.test'],
  ['one slash', 'https:/project.example.test'],
  ['three slashes', 'https:///project.example.test'],
  ['a leading space', ' https://project.example.test'],
  ['a trailing space', 'https://project.example.test '],
  ['a trailing newline', 'https://project.example.test\n'],
  ['an inner tab', 'https://project.\texample.test'],
  ['only a space', ' '],
  ['a non-ASCII host', 'https://proyécto.example.test'],
  ['a fullwidth dot', 'https://project。example.test'],
  ['credentials', 'https://user:marker@project.example.test'],
  ['a user name', 'https://marker@project.example.test'],
  ['empty credentials', 'https://@project.example.test'],
  ['empty user and password', 'https://:@project.example.test'],
  ['the default port', 'https://project.example.test:443'],
  ['an empty port', 'https://project.example.test:'],
  ['a zero-padded port', 'https://project.example.test:08443'],
  ['a port out of range', 'https://project.example.test:99999'],
  ['a trailing dot', 'https://project.example.test.'],
  ['an empty label', 'https://project..example.test'],
  ['no scheme', 'project.example.test'],
  ['a scheme-relative URL', '//project.example.test'],
  ['no host', 'https://'],
  ['another scheme', 'ftp://project.example.test'],
  ['a websocket scheme', 'wss://project.example.test'],
  ['a script scheme', 'javascript:marker'],
  ['a database URL', 'postgresql://postgres:marker@db.example.test:5432/postgres'],
  ['words', 'not a url'],
  ['an overlong value', `https://${'a'.repeat(2100)}.example.test`],
  // Loopback written so that it does not look like it.
  ['a short IPv4', 'http://127.1:54321'],
  ['a hexadecimal IPv4', 'http://0x7f.0.0.1:54321'],
  ['a decimal IPv4', 'http://2130706433:54321'],
  ['an octal IPv4', 'http://0177.0.0.1:54321'],
  ['a long IPv6 loopback', 'http://[0:0:0:0:0:0:0:1]:54321'],
  ['loopback with a trailing dot', 'http://localhost.:54321'],
  ['loopback with the default port', 'http://127.0.0.1:80'],
  // Malformed names under .localhost.
  ['an empty label before localhost', 'http://.localhost:54321'],
  ['an empty label within a localhost name', 'http://marker..localhost:54321'],
  ['an underscore in a localhost name', 'http://marker_a.localhost:54321'],
  ['a trailing hyphen in a localhost name', 'http://marker-.localhost:54321'],
]

// Canonical, but not a host a project can have.
const BAD_HOSTS: [string, string][] = [
  ['a private IPv4', 'https://10.0.0.5'],
  ['a public IPv4', 'https://203.0.113.7:8443'],
  ['the unspecified address', 'https://0.0.0.0:54321'],
  ['an IPv6 address', 'https://[2001:db8::1]'],
  ['IPv4-mapped loopback', 'https://[::ffff:7f00:1]:54321'],
  ['a single label', 'https://project'],
  ['an underscore label', 'https://my_project.example.test'],
]

const LOCAL_PROJECTS = [
  'http://127.0.0.1:54321',
  'http://127.0.0.1:54321/',
  'http://127.0.0.2:59611',
  'http://localhost:54321',
  'http://LOCALHOST:54321',
  'http://customer-a.localhost:54321',
  'http://[::1]:54321',
  'http://127.0.0.1',
  'https://127.0.0.1:54321',
  'https://localhost:54321',
]

const HOSTED_PROJECTS = [
  'https://abcdefghijklmnopqrst.supabase.co',
  'https://abcdefghijklmnopqrst.supabase.co/',
  'https://auth.customer-a.example',
  'https://supabase.apps.customer-a.com.mx',
  'https://project.example.test:8443',
  'HTTPS://Project.Example.test',
  'https://xn--proycto-dya.example.test',
]

describe('the reported cases', () => {
  it('refuses a project URL with a path, query and fragment', () => {
    expectRefused(() => authDeploymentFromEnv(withProject(HOSTED, REPORTED)), FIELD, 'subpath', 'foo', 'stuff', 'project.example')
  })

  it('refuses a loopback app with a remote https project', () => {
    expectRefused(() => authDeploymentFromEnv(withProject(LOCAL, HOSTED_PROJECT)), FIELD, 'project.example')
    // The Stock app of an installation, as Stock passes it.
    const stock = { ...LOCAL, NEXT_PUBLIC_SITE_URL: 'http://localhost:3201', NEXT_PUBLIC_STOCK_URL: 'http://localhost:3201' }
    expectRefused(() => authDeploymentFromEnv(withProject(stock, HOSTED_PROJECT)), FIELD, 'project.example')
  })

  it('refuses both in rhino-legacy', () => {
    expectRefused(() => authDeploymentFromEnv(withProject(LEGACY, REPORTED)), FIELD, 'subpath', 'foo', 'stuff', 'project.example')
    expectRefused(() => authDeploymentFromEnv(withProject(LEGACY_LOCAL, HOSTED_PROJECT)), FIELD, 'project.example')
  })
})

describe('one rule for every caller', () => {
  const hosted = createAuthDeployment({ customerId: 'customer-a', siteOrigin: HOSTED_ACCESS, appOrigins: [HOSTED_ACCESS] })
  const local = createAuthDeployment({ customerId: 'customer-a', siteOrigin: 'http://localhost:3301', appOrigins: ['http://localhost:3301'] })

  it.each([...MALFORMED, ...BAD_HOSTS])('refuses %s everywhere, with the same message', async (_label, value) => {
    // 'https://' alone is also in the messages' own example.
    const secrets = ['marker', 'project.example', value.trim()].filter((part) => part && part !== 'https://' && value.includes(part))
    for (const [env, deployment] of [[HOSTED, hosted], [LOCAL, local]] as [AuthDeploymentEnv, AuthDeployment][]) {
      const fromEnv = expectRefused(() => authDeploymentFromEnv(withProject(env, value)), FIELD, ...secrets)
      const direct = expectRefused(() => assertSupabaseUrl(value, deployment), 'supabaseUrl', ...secrets)
      const proxy = expectRefused(
        () => createAuthProxy({ supabaseUrl: value, supabaseKey: 'synthetic', deployment }),
        'supabaseUrl',
        ...secrets,
      )
      const session = await updateAuthSession(new NextRequest(`${deployment.siteOrigin}/`), {
        supabaseUrl: value,
        supabaseKey: 'synthetic',
        deployment,
      }).then(
        () => undefined,
        (error: AuthDeploymentError) => error,
      )
      const rule = (error: AuthDeploymentError) => error.message.slice(error.field.length)
      expect(rule(direct)).toBe(rule(fromEnv))
      expect(proxy.message).toBe(direct.message)
      expect(session?.message).toBe(direct.message)
    }
    for (const env of [LEGACY, LEGACY_HOSTED, LEGACY_LOCAL]) {
      expectRefused(() => authDeploymentFromEnv(withProject(env, value)), FIELD, ...secrets)
    }
  })

  it.each(LOCAL_PROJECTS)('%s fits loopback apps only', (value) => {
    expect(authDeploymentFromEnv(withProject(LOCAL, value))?.customerId).toBe('customer-a')
    expect(() => assertSupabaseUrl(value, local)).not.toThrow()
    expect(() => createAuthProxy({ supabaseUrl: value, supabaseKey: 'synthetic', deployment: local })).not.toThrow()
    expect(authDeploymentFromEnv(withProject(LEGACY_LOCAL, value))).toBeUndefined()

    expectRefused(() => authDeploymentFromEnv(withProject(HOSTED, value)), FIELD, value)
    expectRefused(() => assertSupabaseUrl(value, hosted), 'supabaseUrl', value)
    expectRefused(() => createAuthProxy({ supabaseUrl: value, supabaseKey: 'synthetic', deployment: hosted }), 'supabaseUrl', value)
    expectRefused(() => authDeploymentFromEnv(withProject(LEGACY_HOSTED, value)), FIELD, value)
  })

  it.each(HOSTED_PROJECTS)('%s fits hosted apps only', (value) => {
    expect(authDeploymentFromEnv(withProject(HOSTED, value))?.customerId).toBe('customer-a')
    expect(() => assertSupabaseUrl(value, hosted)).not.toThrow()
    expect(() => createAuthProxy({ supabaseUrl: value, supabaseKey: 'synthetic', deployment: hosted })).not.toThrow()
    expect(authDeploymentFromEnv(withProject(LEGACY_HOSTED, value))).toBeUndefined()

    expectRefused(() => authDeploymentFromEnv(withProject(LOCAL, value)), FIELD, value)
    expectRefused(() => assertSupabaseUrl(value, local), 'supabaseUrl', value)
    expectRefused(() => createAuthProxy({ supabaseUrl: value, supabaseKey: 'synthetic', deployment: local }), 'supabaseUrl', value)
    expectRefused(() => authDeploymentFromEnv(withProject(LEGACY_LOCAL, value)), FIELD, value)
  })

  it('refuses plain http to a hosted project in every mode', () => {
    for (const env of [HOSTED, LOCAL, LEGACY, LEGACY_HOSTED, LEGACY_LOCAL]) {
      expectRefused(() => authDeploymentFromEnv(withProject(env, 'http://project.example.test')), FIELD, 'project.example')
    }
  })

  it.each([undefined, null, '', 42, {}])('the proxy needs a string (%s)', (value) => {
    expectRefused(
      () => createAuthProxy({ supabaseUrl: value as never, supabaseKey: 'synthetic', deployment: hosted }),
      'supabaseUrl',
    )
  })

  it('the client, server and deployment entries agree', () => {
    const env = [HOSTED, LOCAL, LEGACY, LEGACY_HOSTED, LEGACY_LOCAL]
    const urls = [REPORTED, HOSTED_PROJECT, LOCAL_PROJECT, `${HOSTED_PROJECT}?`, 'https://10.0.0.5']
    const outcome = (entry: { authDeploymentFromEnv: typeof authDeploymentFromEnv }, input: AuthDeploymentEnv) => {
      try {
        return JSON.stringify(entry.authDeploymentFromEnv(input)) ?? 'legacy'
      } catch (error) {
        return (error as Error).message
      }
    }
    for (const base of env) {
      for (const url of urls) {
        const input = withProject(base, url)
        const expected = outcome(deploymentEntry, input)
        expect(outcome(clientEntry, input)).toBe(expected)
        expect(outcome(serverEntry, input)).toBe(expected)
      }
    }
  })
})

describe('installations', () => {
  const REF_A = 'https://aaaaaaaaaaaaaaaaaaaa.supabase.co'

  it('Access only, and Access plus Stock', () => {
    const plain = authDeploymentFromEnv(HOSTED)
    expect(authDeploymentFromEnv(withProject(HOSTED, REF_A))).toEqual(plain)
    for (const site of [HOSTED_ACCESS, HOSTED_STOCK]) {
      const env = { ...HOSTED, NEXT_PUBLIC_SITE_URL: site, NEXT_PUBLIC_STOCK_URL: HOSTED_STOCK }
      expect(authDeploymentFromEnv(withProject(env, REF_A))).toEqual(authDeploymentFromEnv(env))
      expectRefused(() => authDeploymentFromEnv(withProject(env, LOCAL_PROJECT)), FIELD, '127.0.0.1')
    }
  })

  it('A and B side by side, each with its own local project', () => {
    const a = authDeploymentFromEnv(withProject(LOCAL, 'http://127.0.0.1:57321'))
    const b = authDeploymentFromEnv({
      NEXT_PUBLIC_CUSTOMER_ID: 'customer-b',
      NEXT_PUBLIC_SITE_URL: 'http://localhost:3202',
      NEXT_PUBLIC_ACCESS_URL: 'http://localhost:3302',
      NEXT_PUBLIC_STOCK_URL: 'http://localhost:3202',
      NEXT_PUBLIC_SUPABASE_URL: 'http://localhost:57421',
    })
    expect([a?.customerId, b?.customerId]).toEqual(['customer-a', 'customer-b'])
  })

  it('a preview is hosted: its project must be too', () => {
    const preview = 'https://customer-a-access-git-main.vercel.app'
    const env = { ...HOSTED, NEXT_PUBLIC_SITE_URL: preview, NEXT_PUBLIC_ACCESS_URL: preview }
    expect(authDeploymentFromEnv(withProject(env, REF_A))?.siteOrigin).toBe(preview)
    expectRefused(() => authDeploymentFromEnv(withProject(env, LOCAL_PROJECT)), FIELD)
    expectRefused(() => authDeploymentFromEnv(withProject(env, `${REF_A}/auth/v1`)), FIELD, 'aaaa')
  })

  it('shared mode, hosted and on .localhost', () => {
    const shared = {
      ...HOSTED,
      NEXT_PUBLIC_STOCK_URL: HOSTED_STOCK,
      NEXT_PUBLIC_AUTH_COOKIE_MODE: 'shared',
      NEXT_PUBLIC_AUTH_COOKIE_DOMAIN: 'apps.customer-a.example',
    }
    // The project may share the customer's domain; it is never an app origin.
    expect(authDeploymentFromEnv(withProject(shared, 'https://auth.customer-a.example'))?.cookieMode).toBe('shared')
    expectRefused(() => authDeploymentFromEnv(withProject(shared, LOCAL_PROJECT)), FIELD)
    const localShared = {
      NEXT_PUBLIC_CUSTOMER_ID: 'customer-a',
      NEXT_PUBLIC_SITE_URL: 'http://access.customer-a.localhost:3301',
      NEXT_PUBLIC_ACCESS_URL: 'http://access.customer-a.localhost:3301',
      NEXT_PUBLIC_AUTH_COOKIE_MODE: 'shared',
      NEXT_PUBLIC_AUTH_COOKIE_DOMAIN: 'customer-a.localhost',
    }
    expect(authDeploymentFromEnv(withProject(localShared, LOCAL_PROJECT))?.cookieDomain).toBe('customer-a.localhost')
    expectRefused(() => authDeploymentFromEnv(withProject(localShared, HOSTED_PROJECT)), FIELD)
  })

  it('the URL stays optional, and an app origin still may not be a loopback IP', () => {
    expect(authDeploymentFromEnv(HOSTED)?.customerId).toBe('customer-a')
    expect(authDeploymentFromEnv(withProject(HOSTED, ''))?.customerId).toBe('customer-a')
    expect(authDeploymentFromEnv(LEGACY)).toBeUndefined()
    const ip = 'http://127.0.0.1:3301'
    const env = { ...LOCAL, NEXT_PUBLIC_SITE_URL: ip, NEXT_PUBLIC_ACCESS_URL: ip }
    expectRefused(() => authDeploymentFromEnv(withProject(env, LOCAL_PROJECT)), 'NEXT_PUBLIC_SITE_URL', '3301')
  })
})

describe('rhino-legacy without a site URL', () => {
  const RHINO_ACCESS = 'https://app.rhinoautoglass.mx'
  const RHINO_STOCK = 'https://stock.app.rhinoautoglass.mx'

  it('does not guess where the app runs: either kind of project passes', () => {
    // Rhino's production leaves NEXT_PUBLIC_SITE_URL unset, and so does a
    // developer on a local stack. The URLs of Rhino's apps are destinations.
    for (const url of [HOSTED_PROJECT, LOCAL_PROJECT]) {
      expect(authDeploymentFromEnv(withProject(LEGACY, url))).toBeUndefined()
      expect(
        authDeploymentFromEnv(withProject({ ...LEGACY, NEXT_PUBLIC_ACCESS_URL: RHINO_ACCESS, NEXT_PUBLIC_STOCK_URL: RHINO_STOCK }, url)),
      ).toBeUndefined()
    }
  })

  it.each(['NEXT_PUBLIC_ACCESS_URL', 'NEXT_PUBLIC_STOCK_URL'] as const)('a loopback %s marks a local test', (name) => {
    const env = { ...LEGACY, [name]: 'http://localhost:3201' }
    expect(authDeploymentFromEnv(withProject(env, LOCAL_PROJECT))).toBeUndefined()
    expectRefused(() => authDeploymentFromEnv(withProject(env, HOSTED_PROJECT)), FIELD, 'project.example')
  })

  it('app URLs that disagree decide nothing', () => {
    // A local Access beside Rhino's hosted Stock: a mistake in the app URLs,
    // for the app to report, not in the project URL.
    const env = { ...LEGACY, NEXT_PUBLIC_ACCESS_URL: 'http://localhost:3301', NEXT_PUBLIC_STOCK_URL: RHINO_STOCK }
    for (const url of [HOSTED_PROJECT, LOCAL_PROJECT]) {
      expect(authDeploymentFromEnv(withProject(env, url))).toBeUndefined()
    }
    expectRefused(() => authDeploymentFromEnv(withProject(env, REPORTED)), FIELD, 'subpath')
  })

  it('with a site URL, the site decides', () => {
    const env = { ...LEGACY_LOCAL, NEXT_PUBLIC_ACCESS_URL: RHINO_ACCESS }
    expect(authDeploymentFromEnv(withProject(env, LOCAL_PROJECT))).toBeUndefined()
    expectRefused(() => authDeploymentFromEnv(withProject(env, HOSTED_PROJECT)), FIELD)
  })
})

describe('apps that pass no deployment', () => {
  it('keep the 0.9.x behavior: the proxy does not validate the URL', () => {
    expect(() => createAuthProxy({ supabaseUrl: `${HOSTED_PROJECT}/subpath`, supabaseKey: 'synthetic' })).not.toThrow()
    expect(() => createAuthProxy({ supabaseUrl: undefined as never, supabaseKey: 'synthetic' })).not.toThrow()
  })
})

describe('app origins', () => {
  it.each(['http://.localhost:3301', 'http://marker..localhost:3301', 'http://marker_a.localhost:3301', 'http://marker-.localhost:3301'])(
    'a malformed localhost name is refused (%s)',
    (value) => {
      expectRefused(
        () => authDeploymentFromEnv({ ...LOCAL, NEXT_PUBLIC_SITE_URL: value, NEXT_PUBLIC_ACCESS_URL: value }),
        'NEXT_PUBLIC_SITE_URL',
        'marker',
      )
      expectRefused(() => authDeploymentFromEnv({ ...LEGACY, NEXT_PUBLIC_STOCK_URL: value }), 'NEXT_PUBLIC_STOCK_URL', 'marker')
    },
  )

  it.each([
    'https://access.marker.example:443',
    'https://access.marker.example/.',
    'https:access.marker.example',
  ])('an origin that is not canonical is refused without echoing it (%s)', (value) => {
    expectRefused(
      () => authDeploymentFromEnv({ ...HOSTED, NEXT_PUBLIC_SITE_URL: value, NEXT_PUBLIC_ACCESS_URL: value }),
      'NEXT_PUBLIC_SITE_URL',
      'marker',
    )
    expectRefused(
      () => createAuthDeployment({ customerId: 'customer-a', siteOrigin: value, appOrigins: [value] }),
      'siteOrigin',
      'marker',
    )
  })
})
