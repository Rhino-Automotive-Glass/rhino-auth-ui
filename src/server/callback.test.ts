// @vitest-environment node
import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { createAuthCallbackHandler } from './callback'

const ORIGIN = 'https://app.example.com'

function setup({
  verifyError = null,
  exchangeError = null,
  redirectType = null,
}: {
  verifyError?: { message: string; code?: string; status?: number } | null
  exchangeError?: { message: string; code?: string; status?: number } | null
  // supabase-js marks a PKCE code started by resetPasswordForEmail 'recovery'.
  redirectType?: string | null
} = {}) {
  // supabase-js returns { user, session } on success and nulls on failure.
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
  const GET = createAuthCallbackHandler({ createClient, onError })
  return { GET, verifyOtp, exchangeCodeForSession, createClient, onError }
}

async function call(GET: (request: Request) => Promise<Response>, query: string) {
  const response = await GET(new Request(`${ORIGIN}/auth/callback${query}`))
  expect(response.status).toBe(307)
  return response.headers.get('location')
}

describe('createAuthCallbackHandler', () => {
  it.each([
    ['signup', '/'],
    ['email', '/'],
    ['magiclink', '/'],
    ['email_change', '/'],
    ['recovery', '/reset-password'],
    ['invite', '/reset-password'],
  ])('verifies a %s token hash and redirects to %s', async (type, destination) => {
    const { GET, verifyOtp } = setup()

    expect(await call(GET, `?token_hash=hash-1&type=${type}`)).toBe(`${ORIGIN}${destination}`)
    expect(verifyOtp).toHaveBeenCalledWith({ token_hash: 'hash-1', type })
  })

  it('follows a same-origin next after a token hash', async () => {
    const { GET } = setup()
    expect(await call(GET, '?token_hash=h&type=signup&next=%2Forders%3Ftab%3Dopen')).toBe(
      `${ORIGIN}/orders?tab=open`,
    )
  })

  it('never lets next skip choosing a password', async () => {
    const { GET } = setup()
    expect(await call(GET, '?token_hash=h&type=recovery&next=/dashboard')).toBe(
      `${ORIGIN}/reset-password`,
    )
  })

  it.each([
    ['//evil.example'],
    ['/\\evil.example'],
    ['/%09/evil.example'],
    ['https://evil.example/'],
    ['javascript:alert(1)'],
  ])('ignores an off-site next %j', async (next) => {
    const { GET } = setup()
    expect(await call(GET, `?token_hash=h&type=signup&next=${next}`)).toBe(`${ORIGIN}/`)
  })

  it('exchanges a PKCE code', async () => {
    const { GET, exchangeCodeForSession } = setup()
    expect(await call(GET, '?code=pkce-1&next=/settings')).toBe(`${ORIGIN}/settings`)
    expect(exchangeCodeForSession).toHaveBeenCalledWith('pkce-1')
  })

  // Supabase's default email template sends ?code= links with no type. The
  // code itself says it came from a password reset.
  it.each(['', '&next=/dashboard'])(
    'sends a PKCE recovery link to the set-password page (query: code%s)',
    async (extra) => {
      const { GET } = setup({ redirectType: 'recovery' })
      expect(await call(GET, `?code=pkce-1${extra}`)).toBe(`${ORIGIN}/reset-password`)
    },
  )

  it('sends a rejected token hash to login with a fixed code and logs no token', async () => {
    const { GET, onError } = setup({
      verifyError: { message: 'Token has expired or is invalid', code: 'otp_expired', status: 403 },
    })

    expect(await call(GET, '?token_hash=secret-hash&type=recovery')).toBe(
      `${ORIGIN}/login?error=link_invalid`,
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

  it('sends a failed code exchange to login', async () => {
    const { GET } = setup({ exchangeError: { message: 'invalid flow state' } })
    expect(await call(GET, '?code=pkce-1')).toBe(`${ORIGIN}/login?error=link_invalid`)
  })

  it('reports Supabase link errors without calling Supabase', async () => {
    const { GET, createClient } = setup()
    expect(
      await call(GET, '?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid'),
    ).toBe(`${ORIGIN}/login?error=link_invalid`)
    expect(createClient).not.toHaveBeenCalled()
  })

  it('rejects an unsupported link type', async () => {
    const { GET, verifyOtp } = setup()
    expect(await call(GET, '?token_hash=h&type=sms')).toBe(`${ORIGIN}/login?error=link_invalid`)
    expect(verifyOtp).not.toHaveBeenCalled()
  })

  it('reports an incomplete link', async () => {
    const { GET } = setup()
    expect(await call(GET, '?type=recovery')).toBe(`${ORIGIN}/login?error=link_incomplete`)
  })

  it('honors custom login and reset paths', async () => {
    const createClient = async () =>
      ({
        auth: {
          verifyOtp: vi.fn().mockResolvedValue({
            data: { user: { id: 'user-1' }, session: null },
            error: null,
          }),
        },
      }) as unknown as SupabaseClient
    const GET = createAuthCallbackHandler({
      createClient,
      loginPath: '/sign-in',
      resetPasswordPath: '/account/password',
      onError: () => {},
    })

    expect(await call(GET, '?token_hash=h&type=recovery')).toBe(`${ORIGIN}/account/password`)
    expect(await call(GET, '')).toBe(`${ORIGIN}/sign-in?error=link_incomplete`)
  })
})

// The proxy opens /reset-password to a signed-in user only while this cookie
// names them, so a session that did not come from a recovery or invite link
// cannot set a password there without the current one.
describe('set-password cookie', () => {
  async function setPasswordCookie(query: string, origin = ORIGIN) {
    const { GET } = setup()
    const response = await GET(new Request(`${origin}/auth/callback${query}`))
    return response.cookies.get('rhino-auth-set-password')
  }

  it.each(['recovery', 'invite'])('is set for the user of a %s link', async (type) => {
    expect(await setPasswordCookie(`?token_hash=h&type=${type}`)).toMatchObject({
      value: 'user-1',
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 1800,
    })
  })

  it.each(['signup', 'email', 'magiclink', 'email_change'])(
    'is not set for a %s link',
    async (type) => {
      expect(await setPasswordCookie(`?token_hash=h&type=${type}`)).toBeUndefined()
    },
  )

  it('is not set when the recovery link is rejected', async () => {
    const { GET } = setup({ verifyError: { message: 'Token has expired or is invalid' } })
    const response = await GET(new Request(`${ORIGIN}/auth/callback?token_hash=h&type=recovery`))
    expect(response.cookies.get('rhino-auth-set-password')).toBeUndefined()
  })

  it('is not marked Secure on plain http (localhost)', async () => {
    const cookie = await setPasswordCookie('?token_hash=h&type=recovery', 'http://localhost:3000')
    expect(cookie?.value).toBe('user-1')
    expect(cookie?.secure).toBeFalsy()
  })

  // The deprecated resetPath flow: a PKCE recovery link continues to the
  // set-password page through next.
  it('is set for a PKCE link that continues to the set-password page', async () => {
    expect((await setPasswordCookie('?code=pkce-1&next=/reset-password'))?.value).toBe('user-1')
  })

  it('is not set for a PKCE link that continues elsewhere', async () => {
    expect(await setPasswordCookie('?code=pkce-1&next=/settings')).toBeUndefined()
  })

  it('is set for a PKCE recovery link with no next', async () => {
    const { GET } = setup({ redirectType: 'recovery' })
    const response = await GET(new Request(`${ORIGIN}/auth/callback?code=pkce-1`))
    expect(response.cookies.get('rhino-auth-set-password')?.value).toBe('user-1')
  })
})
