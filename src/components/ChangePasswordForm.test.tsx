import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { ChangePasswordForm } from './ChangePasswordForm'

type FakeAuthError = { message: string; code?: string; name?: string }

type FakeUser = { id: string; email?: string; phone?: string }

function createSupabaseClient(
  error: FakeAuthError | null = null,
  {
    signInError = null,
    user = { id: 'user-1', email: 'user@example.com' },
    userError = null,
  }: {
    signInError?: FakeAuthError | null
    user?: FakeUser | null
    userError?: FakeAuthError | null
  } = {},
) {
  const getUser = vi.fn().mockResolvedValue({ data: { user }, error: userError })
  const signInWithPassword = vi.fn().mockResolvedValue({
    data: signInError ? { user: null, session: null } : { user, session: {} },
    error: signInError,
  })
  const updateUser = vi.fn().mockResolvedValue({
    data: { user: error ? null : { id: 'user-1' } },
    error,
  })

  return {
    client: { auth: { getUser, signInWithPassword, updateUser } } as unknown as SupabaseClient,
    getUser,
    signInWithPassword,
    updateUser,
  }
}

async function completeForm(
  user: ReturnType<typeof userEvent.setup>,
  values: { current?: string; password?: string; confirmation?: string } = {},
) {
  const password = values.password ?? 'new-password-123'
  if (values.current !== '') {
    await user.type(screen.getByLabelText('Contraseña actual'), values.current ?? 'old-password-123')
  }
  await user.type(screen.getByLabelText('Nueva contraseña'), password)
  await user.type(screen.getByLabelText('Confirma la nueva contraseña'), values.confirmation ?? password)
}

const submit = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole('button', { name: 'Cambiar contraseña' }))

describe('ChangePasswordForm', () => {
  it('marks its text as Spanish, even inside an English page', () => {
    const { client } = createSupabaseClient()
    const { container } = render(<ChangePasswordForm supabase={client} />)
    expect(container.firstElementChild).toHaveAttribute('lang', 'es')
  })

  it('marks the success notice as Spanish too', async () => {
    const user = userEvent.setup()
    const { client } = createSupabaseClient()
    render(<ChangePasswordForm supabase={client} />)

    await completeForm(user)
    await submit(user)

    const notice = await screen.findByText('Tu contraseña se cambió.')
    expect(notice.closest('[lang="es"]')).not.toBeNull()
  })

  it('checks the current password by signing in, then sends it with the new one', async () => {
    const user = userEvent.setup()
    const onSuccess = vi.fn()
    const { client, signInWithPassword, updateUser } = createSupabaseClient()
    render(<ChangePasswordForm supabase={client} onSuccess={onSuccess} />)

    await completeForm(user)
    await submit(user)

    expect(signInWithPassword).toHaveBeenCalledWith({
      email: 'user@example.com',
      password: 'old-password-123',
    })
    expect(signInWithPassword.mock.invocationCallOrder[0]).toBeLessThan(
      updateUser.mock.invocationCallOrder[0],
    )
    expect(updateUser).toHaveBeenCalledWith({
      password: 'new-password-123',
      current_password: 'old-password-123',
    })
    expect(await screen.findByRole('status')).toHaveTextContent('Tu contraseña se cambió.')
    expect(onSuccess).toHaveBeenCalledOnce()
  })

  it('requires the current password', async () => {
    const user = userEvent.setup()
    const { client, updateUser } = createSupabaseClient()
    render(<ChangePasswordForm supabase={client} />)

    await completeForm(user, { current: '' })
    await submit(user)

    expect(updateUser).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Escribe tu contraseña actual.')
  })

  it('enforces the consuming app password minimum', async () => {
    const user = userEvent.setup()
    const { client, updateUser } = createSupabaseClient()
    render(<ChangePasswordForm supabase={client} minLength={16} />)

    await completeForm(user, { password: 'too-short' })
    await submit(user)

    expect(updateUser).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('La contraseña debe tener al menos 16 caracteres.')
  })

  it('rejects mismatched passwords', async () => {
    const user = userEvent.setup()
    const { client, updateUser } = createSupabaseClient()
    render(<ChangePasswordForm supabase={client} />)

    await completeForm(user, { confirmation: 'different-password' })
    await submit(user)

    expect(updateUser).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Las contraseñas no coinciden.')
  })

  it('rejects reusing the current password', async () => {
    const user = userEvent.setup()
    const { client, updateUser } = createSupabaseClient()
    render(<ChangePasswordForm supabase={client} />)

    await completeForm(user, { current: 'same-password-1', password: 'same-password-1' })
    await submit(user)

    expect(updateUser).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('distinta a la actual')
  })

  // Supabase Auth skips its current-password check for sessions that started
  // from an email link (seen on the hosted project), so the form's own check
  // is what stops a wrong current password there.
  it('rejects a wrong current password without changing anything', async () => {
    const user = userEvent.setup()
    const onSuccess = vi.fn()
    const { client, updateUser } = createSupabaseClient(null, {
      signInError: { message: 'Invalid login credentials', code: 'invalid_credentials' },
    })
    render(<ChangePasswordForm supabase={client} onSuccess={onSuccess} />)

    await completeForm(user)
    await submit(user)

    expect(await screen.findByRole('alert')).toHaveTextContent('Tu contraseña actual es incorrecta.')
    expect(updateUser).not.toHaveBeenCalled()
    expect(onSuccess).not.toHaveBeenCalled()
  })

  it('shows other sign-in errors unchanged and does not change the password', async () => {
    const user = userEvent.setup()
    const { client, updateUser } = createSupabaseClient(null, {
      signInError: { message: 'Request rate limit reached', code: 'over_request_rate_limit' },
    })
    render(<ChangePasswordForm supabase={client} />)

    await completeForm(user)
    await submit(user)

    expect(await screen.findByRole('alert')).toHaveTextContent('Demasiados intentos. Espera unos minutos e intenta de nuevo.')
    expect(updateUser).not.toHaveBeenCalled()
  })

  it('checks a phone-only account with its phone number', async () => {
    const user = userEvent.setup()
    const { client, signInWithPassword, updateUser } = createSupabaseClient(null, {
      user: { id: 'user-2', email: '', phone: '15550100' },
    })
    render(<ChangePasswordForm supabase={client} />)

    await completeForm(user)
    await submit(user)

    expect(signInWithPassword).toHaveBeenCalledWith({
      phone: '15550100',
      password: 'old-password-123',
    })
    expect(updateUser).toHaveBeenCalled()
  })

  it.each([
    ['there is no session', { user: null, userError: { message: 'Auth session missing!', name: 'AuthSessionMissingError' } }],
    ['the account has neither email nor phone', { user: { id: 'user-3' } }],
  ])('asks to sign in again when %s', async (_case, options) => {
    const user = userEvent.setup()
    const { client, signInWithPassword, updateUser } = createSupabaseClient(null, options)
    render(<ChangePasswordForm supabase={client} />)

    await completeForm(user)
    await submit(user)

    expect(await screen.findByRole('alert')).toHaveTextContent('Tu sesión expiró.')
    expect(signInWithPassword).not.toHaveBeenCalled()
    expect(updateUser).not.toHaveBeenCalled()
  })

  it('reports a network failure while loading the account as a connection problem', async () => {
    const user = userEvent.setup()
    const { client, signInWithPassword, updateUser } = createSupabaseClient(null, {
      user: null,
      userError: { message: 'Failed to fetch', name: 'AuthRetryableFetchError' },
    })
    render(<ChangePasswordForm supabase={client} />)

    await completeForm(user)
    await submit(user)

    expect(await screen.findByRole('alert')).toHaveTextContent('Algo salió mal.')
    expect(signInWithPassword).not.toHaveBeenCalled()
    expect(updateUser).not.toHaveBeenCalled()
  })

  it('renders the CAPTCHA widget and refuses to submit without a token', async () => {
    const user = userEvent.setup()
    const { client, getUser, updateUser } = createSupabaseClient()
    render(<ChangePasswordForm supabase={client} captcha={{ token: null, widget: <div>captcha widget</div> }} />)

    expect(screen.getByText('captcha widget')).toBeInTheDocument()
    await completeForm(user)
    await submit(user)

    expect(screen.getByRole('alert')).toHaveTextContent('Completa primero la verificación CAPTCHA.')
    expect(getUser).not.toHaveBeenCalled()
    expect(updateUser).not.toHaveBeenCalled()
  })

  it('sends the CAPTCHA token with the sign-in check and reports it used', async () => {
    const user = userEvent.setup()
    const onUsed = vi.fn()
    const { client, signInWithPassword } = createSupabaseClient()
    render(<ChangePasswordForm supabase={client} captcha={{ token: 'captcha-token', onUsed }} />)

    await completeForm(user)
    await submit(user)

    expect(signInWithPassword).toHaveBeenCalledWith({
      email: 'user@example.com',
      password: 'old-password-123',
      options: { captchaToken: 'captcha-token' },
    })
    expect(onUsed).toHaveBeenCalledOnce()
  })

  it.each([
    // Supabase Auth returns current_password_invalid for a wrong current
    // password (seen on the hosted project); current_password_mismatch is the
    // name in older docs, kept in case a server version sends it.
    ['current_password_invalid', 'Tu contraseña actual es incorrecta.'],
    ['current_password_mismatch', 'Tu contraseña actual es incorrecta.'],
    ['current_password_required', 'Escribe tu contraseña actual.'],
    ['reauthentication_needed', 'cierra sesión y vuelve a iniciarla'],
  ])('explains Supabase error code %s', async (code, expected) => {
    const user = userEvent.setup()
    const { client } = createSupabaseClient({
      message: 'Current password required when setting new password.',
      code,
    })
    render(<ChangePasswordForm supabase={client} />)

    await completeForm(user)
    await submit(user)

    expect(await screen.findByRole('alert')).toHaveTextContent(expected)
  })

  it('explains a missing session', async () => {
    const user = userEvent.setup()
    const { client } = createSupabaseClient({
      message: 'Auth session missing!',
      name: 'AuthSessionMissingError',
    })
    render(<ChangePasswordForm supabase={client} />)

    await completeForm(user)
    await submit(user)

    expect(await screen.findByRole('alert')).toHaveTextContent('Tu sesión expiró.')
  })

  it('shows other Supabase errors unchanged', async () => {
    const user = userEvent.setup()
    const { client } = createSupabaseClient({ message: 'Password is too weak', code: 'weak_password' })
    render(<ChangePasswordForm supabase={client} />)

    await completeForm(user)
    await submit(user)

    expect(await screen.findByRole('alert')).toHaveTextContent('La contraseña es demasiado débil. Elige una más segura.')
  })

  it('recovers when the sign-in check throws, and still reports the CAPTCHA token used', async () => {
    const user = userEvent.setup()
    const onUsed = vi.fn()
    const { client, signInWithPassword, updateUser } = createSupabaseClient()
    signInWithPassword.mockRejectedValue(new TypeError('Failed to fetch'))
    render(<ChangePasswordForm supabase={client} captcha={{ token: 'captcha-token', onUsed }} />)

    await completeForm(user)
    await submit(user)

    expect(await screen.findByRole('alert')).toHaveTextContent('Algo salió mal.')
    expect(updateUser).not.toHaveBeenCalled()
    expect(onUsed).toHaveBeenCalledOnce()
    expect(screen.getByRole('button', { name: 'Cambiar contraseña' })).toBeEnabled()
  })

  it('recovers when the update request throws', async () => {
    const user = userEvent.setup()
    const onSuccess = vi.fn()
    const { client, updateUser } = createSupabaseClient()
    updateUser.mockRejectedValue(new TypeError('Failed to fetch'))
    render(<ChangePasswordForm supabase={client} onSuccess={onSuccess} />)

    await completeForm(user)
    await submit(user)

    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cambiar contraseña' })).toBeEnabled()
    expect(onSuccess).not.toHaveBeenCalled()
  })
})
