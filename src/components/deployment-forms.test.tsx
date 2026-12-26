// Forms and screens with a deployment. jsdom serves the page from
// http://localhost:3000, while the synthetic deployment's site is
// http://localhost:3301: every email link must use the configured site, never
// the page's own origin.
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { navigateTo } from '../lib/navigation'
import type { AuthDeployment } from '../lib/deployment'
import { ForgotPasswordForm } from './ForgotPasswordForm'
import { ForgotPasswordScreen } from './ForgotPasswordScreen'
import { LoginForm } from './LoginForm'
import { LoginScreen } from './LoginScreen'
import { SignupForm } from './SignupForm'
import { SignupScreen } from './SignupScreen'

vi.mock('../lib/navigation', () => ({ navigateTo: vi.fn() }))
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }))

const A_ACCESS = 'http://localhost:3301'
const A_STOCK = 'http://localhost:3201'
const A: AuthDeployment = { customerId: 'customer-a', siteOrigin: A_ACCESS, appOrigins: [A_ACCESS, A_STOCK] }
const UNEXPECTED = 'Algo salió mal. Revisa tu conexión e intenta de nuevo.'

function client(overrides: Record<string, unknown> = {}) {
  const auth = {
    resetPasswordForEmail: vi.fn().mockResolvedValue({ data: {}, error: null }),
    signUp: vi.fn().mockResolvedValue({ data: { session: null, user: { id: 'u' } }, error: null }),
    signInWithPassword: vi.fn().mockResolvedValue({ data: {}, error: null }),
    resend: vi.fn().mockResolvedValue({ data: {}, error: null }),
    ...overrides,
  }
  return { supabase: { auth } as unknown as SupabaseClient, auth }
}

beforeEach(() => {
  vi.mocked(navigateTo).mockReset()
})

describe('ForgotPasswordForm with a deployment', () => {
  async function submit(ui: React.ReactElement) {
    const user = userEvent.setup()
    render(ui)
    await user.type(screen.getByLabelText('Correo electrónico'), 'user@example.com')
    await user.click(screen.getByRole('button', { name: 'Enviar enlace' }))
  }

  it('sends the configured site’s callback, not the page’s origin', async () => {
    const { supabase, auth } = client()
    await submit(<ForgotPasswordForm supabase={supabase} deployment={A} />)
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith('user@example.com', {
      redirectTo: `${A_ACCESS}/auth/callback`,
    })
  })

  it('accepts an explicit callback on another app of the installation', async () => {
    const { supabase, auth } = client()
    await submit(<ForgotPasswordForm supabase={supabase} deployment={A} redirectTo={`${A_STOCK}/auth/callback`} />)
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith('user@example.com', {
      redirectTo: `${A_STOCK}/auth/callback`,
    })
  })

  it.each([
    ['a foreign origin', 'https://evil.example/auth/callback'],
    ['another installation', 'http://localhost:3302/auth/callback'],
    ['the page’s own origin outside the deployment', 'http://localhost:3000/auth/callback'],
    ['a relative path', '/auth/callback'],
  ])('sends nothing for %s', async (_label, redirectTo) => {
    const { supabase, auth } = client()
    const onUsed = vi.fn()
    await submit(
      <ForgotPasswordForm
        supabase={supabase}
        deployment={A}
        redirectTo={redirectTo}
        captcha={{ token: 't', onUsed }}
      />,
    )
    expect(auth.resetPasswordForEmail).not.toHaveBeenCalled()
    expect(await screen.findByRole('alert')).toHaveTextContent(UNEXPECTED)
    // The CAPTCHA token was not spent.
    expect(onUsed).not.toHaveBeenCalled()
  })

  it('keeps the deprecated resetPath, on the site origin', async () => {
    const { supabase, auth } = client()
    await submit(<ForgotPasswordForm supabase={supabase} deployment={A} resetPath="/reset-password" />)
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith('user@example.com', {
      redirectTo: `${A_ACCESS}/auth/callback?next=%2Freset-password`,
    })
  })

  it('refuses a malformed resetPath', async () => {
    const { supabase, auth } = client()
    await submit(<ForgotPasswordForm supabase={supabase} deployment={A} resetPath="//evil.example" />)
    expect(auth.resetPasswordForEmail).not.toHaveBeenCalled()
  })

  it('ForgotPasswordScreen passes the deployment through', async () => {
    const { supabase, auth } = client()
    await submit(<ForgotPasswordScreen supabase={supabase} deployment={A} />)
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith('user@example.com', {
      redirectTo: `${A_ACCESS}/auth/callback`,
    })
  })

  it('without a deployment, still uses the page’s origin (0.9.x)', async () => {
    const { supabase, auth } = client()
    await submit(<ForgotPasswordForm supabase={supabase} />)
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith('user@example.com', {
      redirectTo: 'http://localhost:3000/auth/callback',
    })
  })
})

describe('SignupForm with a deployment', () => {
  async function submit(ui: React.ReactElement) {
    const user = userEvent.setup()
    render(ui)
    await user.type(screen.getByLabelText('Correo electrónico'), 'user@example.com')
    await user.type(screen.getByLabelText('Contraseña', { exact: true }), 'secret-1')
    await user.type(screen.getByLabelText('Confirma la contraseña'), 'secret-1')
    await user.click(screen.getByRole('button', { name: 'Crear cuenta' }))
  }

  it('sends the configured site’s callback for signup and for resending', async () => {
    const user = userEvent.setup()
    const { supabase, auth } = client()
    await submit(<SignupForm supabase={supabase} deployment={A} />)

    expect(auth.signUp).toHaveBeenCalledWith({
      email: 'user@example.com',
      password: 'secret-1',
      options: { emailRedirectTo: `${A_ACCESS}/auth/callback` },
    })

    await user.click(await screen.findByRole('button', { name: 'Reenviar correo de confirmación' }))
    expect(auth.resend).toHaveBeenCalledWith({
      type: 'signup',
      email: 'user@example.com',
      options: { emailRedirectTo: `${A_ACCESS}/auth/callback` },
    })
  })

  it('refuses a callback outside the installation, without spending the CAPTCHA token', async () => {
    const { supabase, auth } = client()
    const onUsed = vi.fn()
    await submit(
      <SignupForm
        supabase={supabase}
        deployment={A}
        redirectTo="https://evil.example/auth/callback"
        captcha={{ token: 't', onUsed }}
      />,
    )
    expect(auth.signUp).not.toHaveBeenCalled()
    expect(await screen.findByRole('alert')).toHaveTextContent(UNEXPECTED)
    expect(onUsed).not.toHaveBeenCalled()
  })

  it('SignupScreen passes the deployment through', async () => {
    const { supabase, auth } = client()
    await submit(<SignupScreen supabase={supabase} deployment={A} />)
    expect(auth.signUp.mock.calls[0][0].options.emailRedirectTo).toBe(`${A_ACCESS}/auth/callback`)
  })
})

describe('LoginForm with a deployment', () => {
  async function signIn(ui: React.ReactElement) {
    const user = userEvent.setup()
    render(ui)
    await user.type(screen.getByLabelText('Correo electrónico'), 'user@example.com')
    await user.type(screen.getByLabelText('Contraseña', { exact: true }), 'secret-1')
    await user.click(screen.getByRole('button', { name: 'Iniciar sesión' }))
    return user
  }

  it.each([
    ['a same-origin path', '/orders?tab=open', '/orders?tab=open'],
    ['the site as an absolute URL', `${A_ACCESS}/orders`, '/orders'],
    ['a dot-segment bypass', '/.//evil.example', '/'],
    ['a foreign origin', 'https://evil.example/', '/'],
    ['another app, not allowed', `${A_STOCK}/items`, '/'],
  ])('navigates to %s → %j', async (_label, redirectTo, expected) => {
    const { supabase } = client()
    await signIn(<LoginForm supabase={supabase} deployment={A} redirectTo={redirectTo} />)
    expect(navigateTo).toHaveBeenCalledWith(expected)
  })

  it('follows another app of the installation only with allowAppRedirect', async () => {
    const { supabase } = client()
    await signIn(<LoginForm supabase={supabase} deployment={A} redirectTo={`${A_STOCK}/items`} allowAppRedirect />)
    expect(navigateTo).toHaveBeenCalledWith(`${A_STOCK}/items`)
  })

  it('still refuses other installations with allowAppRedirect', async () => {
    const { supabase } = client()
    await signIn(
      <LoginForm supabase={supabase} deployment={A} redirectTo="http://localhost:3202/items" allowAppRedirect />,
    )
    expect(navigateTo).toHaveBeenCalledWith('/')
  })

  it('resends confirmation to the configured site', async () => {
    const { supabase, auth } = client({
      signInWithPassword: vi.fn().mockResolvedValue({
        data: {},
        error: { message: 'Email not confirmed', code: 'email_not_confirmed' },
      }),
    })
    const user = await signIn(<LoginForm supabase={supabase} deployment={A} />)
    await user.click(await screen.findByRole('button', { name: 'Reenviar correo de confirmación' }))
    expect(auth.resend.mock.calls[0][0].options.emailRedirectTo).toBe(`${A_ACCESS}/auth/callback`)
  })

  it('LoginScreen passes the deployment and allowAppRedirect through', async () => {
    const { supabase } = client()
    await signIn(<LoginScreen supabase={supabase} deployment={A} redirectTo={`${A_STOCK}/x`} allowAppRedirect />)
    expect(navigateTo).toHaveBeenCalledWith(`${A_STOCK}/x`)
  })

  it('without a deployment, the 0.9.x same-origin rule (now also against dot segments)', async () => {
    const { supabase } = client()
    await signIn(<LoginForm supabase={supabase} redirectTo="/.//evil.example" />)
    expect(navigateTo).toHaveBeenCalledWith('/')
  })
})
