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
    await user.type(screen.getByLabelText('Current password'), values.current ?? 'old-password-123')
  }
  await user.type(screen.getByLabelText('New password'), password)
  await user.type(screen.getByLabelText('Confirm new password'), values.confirmation ?? password)
}

const submit = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole('button', { name: 'Change password' }))

describe('ChangePasswordForm', () => {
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
    expect(await screen.findByRole('status')).toHaveTextContent('Your password has been changed.')
    expect(onSuccess).toHaveBeenCalledOnce()
  })

  it('requires the current password', async () => {
    const user = userEvent.setup()
    const { client, updateUser } = createSupabaseClient()
    render(<ChangePasswordForm supabase={client} />)

    await completeForm(user, { current: '' })
    await submit(user)

    expect(updateUser).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Enter your current password.')
  })

  it('enforces the consuming app password minimum', async () => {
    const user = userEvent.setup()
    const { client, updateUser } = createSupabaseClient()
    render(<ChangePasswordForm supabase={client} minLength={16} />)

    await completeForm(user, { password: 'too-short' })
    await submit(user)

    expect(updateUser).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Password must be at least 16 characters.')
  })

  it('rejects mismatched passwords', async () => {
    const user = userEvent.setup()
    const { client, updateUser } = createSupabaseClient()
    render(<ChangePasswordForm supabase={client} />)

    await completeForm(user, { confirmation: 'different-password' })
    await submit(user)

    expect(updateUser).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Passwords do not match.')
  })

  it('rejects reusing the current password', async () => {
    const user = userEvent.setup()
    const { client, updateUser } = createSupabaseClient()
    render(<ChangePasswordForm supabase={client} />)

    await completeForm(user, { current: 'same-password-1', password: 'same-password-1' })
    await submit(user)

    expect(updateUser).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('different from your current one')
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

    expect(await screen.findByRole('alert')).toHaveTextContent('Your current password is incorrect.')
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

    expect(await screen.findByRole('alert')).toHaveTextContent('Request rate limit reached')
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

    expect(await screen.findByRole('alert')).toHaveTextContent('Your session has expired.')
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

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong.')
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

    expect(screen.getByRole('alert')).toHaveTextContent('Complete the CAPTCHA check first.')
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
    ['current_password_invalid', 'Your current password is incorrect.'],
    ['current_password_mismatch', 'Your current password is incorrect.'],
    ['current_password_required', 'Enter your current password.'],
    ['reauthentication_needed', 'sign out and sign in again'],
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

    expect(await screen.findByRole('alert')).toHaveTextContent('Your session has expired.')
  })

  it('shows other Supabase errors unchanged', async () => {
    const user = userEvent.setup()
    const { client } = createSupabaseClient({ message: 'Password is too weak', code: 'weak_password' })
    render(<ChangePasswordForm supabase={client} />)

    await completeForm(user)
    await submit(user)

    expect(await screen.findByRole('alert')).toHaveTextContent('Password is too weak')
  })

  it('recovers when the sign-in check throws, and still reports the CAPTCHA token used', async () => {
    const user = userEvent.setup()
    const onUsed = vi.fn()
    const { client, signInWithPassword, updateUser } = createSupabaseClient()
    signInWithPassword.mockRejectedValue(new TypeError('Failed to fetch'))
    render(<ChangePasswordForm supabase={client} captcha={{ token: 'captcha-token', onUsed }} />)

    await completeForm(user)
    await submit(user)

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong.')
    expect(updateUser).not.toHaveBeenCalled()
    expect(onUsed).toHaveBeenCalledOnce()
    expect(screen.getByRole('button', { name: 'Change password' })).toBeEnabled()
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
    expect(screen.getByRole('button', { name: 'Change password' })).toBeEnabled()
    expect(onSuccess).not.toHaveBeenCalled()
  })
})
