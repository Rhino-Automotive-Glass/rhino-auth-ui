// @vitest-environment node
import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { createAuthCallbackHandler } from './callback'

const ORIGIN = 'https://app.example.com'

function setup({
  verifyError = null,
  exchangeError = null,
}: {
  verifyError?: { message: string; code?: string; status?: number } | null
  exchangeError?: { message: string; code?: string; status?: number } | null
} = {}) {
  const verifyOtp = vi.fn().mockResolvedValue({ data: {}, error: verifyError })
  const exchangeCodeForSession = vi.fn().mockResolvedValue({ data: {}, error: exchangeError })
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
        auth: { verifyOtp: vi.fn().mockResolvedValue({ error: null }) },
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
