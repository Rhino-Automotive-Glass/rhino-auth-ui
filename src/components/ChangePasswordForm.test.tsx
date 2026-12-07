import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { ChangePasswordForm } from './ChangePasswordForm'

type FakeAuthError = { message: string; code?: string; name?: string }

function createSupabaseClient(error: FakeAuthError | null = null) {
  const updateUser = vi.fn().mockResolvedValue({
    data: { user: error ? null : { id: 'user-1' } },
    error,
  })

  return {
    client: { auth: { updateUser } } as unknown as SupabaseClient,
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
  it('sends the current password with the new one and reports success', async () => {
    const user = userEvent.setup()
    const onSuccess = vi.fn()
    const { client, updateUser } = createSupabaseClient()
    render(<ChangePasswordForm supabase={client} onSuccess={onSuccess} />)

    await completeForm(user)
    await submit(user)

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

  it('recovers when the update request throws', async () => {
    const user = userEvent.setup()
    const onSuccess = vi.fn()
    const updateUser = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    const client = { auth: { updateUser } } as unknown as SupabaseClient
    render(<ChangePasswordForm supabase={client} onSuccess={onSuccess} />)

    await completeForm(user)
    await submit(user)

    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Change password' })).toBeEnabled()
    expect(onSuccess).not.toHaveBeenCalled()
  })
})
