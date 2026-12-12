import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { SupabaseClient } from '@supabase/supabase-js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { navigateTo } from '../lib/navigation'
import { LoginForm } from './LoginForm'

vi.mock('../lib/navigation', () => ({ navigateTo: vi.fn() }))

function createSupabaseClient(error: { message: string; code?: string } | null = null) {
  const signInWithPassword = vi.fn().mockResolvedValue({
    data: { user: error ? null : { id: 'user-1' }, session: error ? null : { access_token: 'token' } },
    error,
  })

  return {
    client: { auth: { signInWithPassword } } as unknown as SupabaseClient,
    signInWithPassword,
  }
}

async function signIn(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Correo electrónico'), 'user@example.com')
  await user.type(screen.getByLabelText('Contraseña'), 'password-123')
  await user.click(screen.getByRole('button', { name: 'Iniciar sesión' }))
}

describe('LoginForm', () => {
  afterEach(() => {
    vi.mocked(navigateTo).mockReset()
  })

  it('does not submit an invalid email address', async () => {
    const user = userEvent.setup()
    const { client, signInWithPassword } = createSupabaseClient()
    render(<LoginForm supabase={client} />)

    await user.type(screen.getByLabelText('Correo electrónico'), 'not-an-email')
    await user.type(screen.getByLabelText('Contraseña'), 'password-123')
    await user.click(screen.getByRole('button', { name: 'Iniciar sesión' }))

    expect(signInWithPassword).not.toHaveBeenCalled()
  })

  it('signs in and reports success', async () => {
    const user = userEvent.setup()
    const onSuccess = vi.fn()
    const { client, signInWithPassword } = createSupabaseClient()
    render(<LoginForm supabase={client} onSuccess={onSuccess} />)

    await user.type(screen.getByLabelText('Correo electrónico'), 'user@example.com')
    await user.type(screen.getByLabelText('Contraseña'), 'password-123')
    await user.click(screen.getByRole('button', { name: 'Iniciar sesión' }))

    expect(signInWithPassword).toHaveBeenCalledWith({
      email: 'user@example.com',
      password: 'password-123',
    })
    expect(onSuccess).toHaveBeenCalledOnce()
  })

  it('shows a Supabase sign-in error', async () => {
    const user = userEvent.setup()
    const { client } = createSupabaseClient({ message: 'Invalid login credentials', code: 'invalid_credentials' })
    render(<LoginForm supabase={client} />)

    await user.type(screen.getByLabelText('Correo electrónico'), 'user@example.com')
    await user.type(screen.getByLabelText('Contraseña'), 'wrong-password')
    await user.click(screen.getByRole('button', { name: 'Iniciar sesión' }))

    const alertEl = await screen.findByRole('alert')
    expect(alertEl).toHaveTextContent('Correo o contraseña incorrectos.')
    expect(alertEl).not.toHaveTextContent('Invalid login credentials')
  })

  it('navigates the whole page to redirectTo after sign-in', async () => {
    const user = userEvent.setup()
    const { client } = createSupabaseClient()
    render(<LoginForm supabase={client} redirectTo="/dashboard?tab=orders" />)

    await signIn(user)

    expect(navigateTo).toHaveBeenCalledWith('/dashboard?tab=orders')
  })

  it.each([
    ['an off-site URL', 'https://evil.example/login'],
    ['a protocol-relative URL', '//evil.example'],
    ['a javascript: URL', 'javascript:alert(document.cookie)'],
  ])('navigates to "/" instead of %s', async (_label, redirectTo) => {
    const user = userEvent.setup()
    const { client } = createSupabaseClient()
    render(<LoginForm supabase={client} redirectTo={redirectTo} />)

    await signIn(user)

    expect(navigateTo).toHaveBeenCalledWith('/')
  })

  it('keeps the button disabled while the page navigates away', async () => {
    const user = userEvent.setup()
    const { client } = createSupabaseClient()
    render(<LoginForm supabase={client} />)

    await signIn(user)

    expect(navigateTo).toHaveBeenCalledOnce()
    expect(screen.getByRole('button')).toBeDisabled()
  })

  it('re-enables the button when the browser restores the page from history', async () => {
    const user = userEvent.setup()
    const { client } = createSupabaseClient()
    render(<LoginForm supabase={client} />)
    await signIn(user)

    // Back/forward cache restores the page exactly as it was left.
    act(() => {
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
    })

    expect(screen.getByRole('button', { name: 'Iniciar sesión' })).toBeEnabled()
  })

  it('recovers when the sign-in request throws', async () => {
    const user = userEvent.setup()
    const signInWithPassword = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    const client = { auth: { signInWithPassword } } as unknown as SupabaseClient
    render(<LoginForm supabase={client} />)

    await signIn(user)

    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Iniciar sesión' })).toBeEnabled()
    expect(navigateTo).not.toHaveBeenCalled()
  })
})

describe('LoginForm with CAPTCHA', () => {
  it('refuses to submit until the CAPTCHA is solved', async () => {
    const user = userEvent.setup()
    const { client, signInWithPassword } = createSupabaseClient()
    render(<LoginForm supabase={client} captcha={{ token: null, widget: <div>captcha widget</div> }} />)

    expect(screen.getByText('captcha widget')).toBeInTheDocument()
    await signIn(user)

    expect(signInWithPassword).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Completa primero la verificación CAPTCHA.')
  })

  it('sends the token and asks for a fresh one after the attempt', async () => {
    const user = userEvent.setup()
    const onUsed = vi.fn()
    const { client, signInWithPassword } = createSupabaseClient({ message: 'Invalid login credentials', code: 'invalid_credentials' })
    render(<LoginForm supabase={client} captcha={{ token: 'captcha-token', onUsed }} />)

    await signIn(user)

    expect(signInWithPassword).toHaveBeenCalledWith({
      email: 'user@example.com',
      password: 'password-123',
      options: { captchaToken: 'captcha-token' },
    })
    expect(onUsed).toHaveBeenCalledOnce()
  })
})

describe('LoginForm with an unconfirmed email', () => {
  function createUnconfirmedClient(resendError: { message: string; code?: string } | null = null) {
    const signInWithPassword = vi.fn().mockResolvedValue({
      data: { user: null, session: null },
      error: { message: 'Email not confirmed', code: 'email_not_confirmed' },
    })
    const resend = vi.fn().mockResolvedValue({ data: {}, error: resendError })
    return {
      client: { auth: { signInWithPassword, resend } } as unknown as SupabaseClient,
      resend,
    }
  }

  it('explains the problem and resends the confirmation email', async () => {
    const user = userEvent.setup()
    const { client, resend } = createUnconfirmedClient()
    render(<LoginForm supabase={client} />)

    await signIn(user)
    expect(await screen.findByRole('alert')).toHaveTextContent('Confirma tu correo antes de iniciar sesión')

    await user.click(screen.getByRole('button', { name: 'Reenviar correo de confirmación' }))

    expect(resend).toHaveBeenCalledWith({
      type: 'signup',
      email: 'user@example.com',
      options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
    })
    expect(await screen.findByRole('status')).toHaveTextContent('te enviamos un enlace nuevo')
  })

  it('shows a resend error such as a rate limit', async () => {
    const user = userEvent.setup()
    const { client } = createUnconfirmedClient({
      message: 'For security purposes, you can only request this after 42 seconds.',
      code: 'over_email_send_rate_limit',
    })
    render(<LoginForm supabase={client} />)

    await signIn(user)
    await user.click(await screen.findByRole('button', { name: 'Reenviar correo de confirmación' }))

    expect(await screen.findByText('Se enviaron demasiados correos. Espera unos minutos e intenta de nuevo.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reenviar correo de confirmación' })).toBeEnabled()
  })

  it('does not offer a resend for other sign-in errors', async () => {
    const user = userEvent.setup()
    const { client } = createSupabaseClient({ message: 'Invalid login credentials', code: 'invalid_credentials' })
    render(<LoginForm supabase={client} />)

    await signIn(user)

    const alertEl = await screen.findByRole('alert')
    expect(alertEl).toHaveTextContent('Correo o contraseña incorrectos.')
    expect(alertEl).not.toHaveTextContent('Invalid login credentials')
    expect(screen.queryByRole('button', { name: 'Reenviar correo de confirmación' })).not.toBeInTheDocument()
  })
})
