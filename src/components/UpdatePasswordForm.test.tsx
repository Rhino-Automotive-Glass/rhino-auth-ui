import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { UpdatePasswordForm } from './UpdatePasswordForm'

function createSupabaseClient({
  hasSession = true,
  error = null,
}: {
  hasSession?: boolean
  error?: { message: string; code?: string } | null
} = {}) {
  const getSession = vi.fn().mockResolvedValue({
    data: { session: hasSession ? { access_token: 'token' } : null },
    error: null,
  })
  const updateUser = vi.fn().mockResolvedValue({
    data: { user: error ? null : { id: 'user-1' } },
    error,
  })

  return {
    client: { auth: { getSession, updateUser } } as unknown as SupabaseClient,
    updateUser,
  }
}

async function completeForm(
  user: ReturnType<typeof userEvent.setup>,
  password = 'new-password-123',
  confirmation = password,
) {
  await user.type(await screen.findByLabelText('Nueva contraseña'), password)
  await user.type(screen.getByLabelText('Confirma la nueva contraseña'), confirmation)
}

describe('UpdatePasswordForm', () => {
  it('rejects an expired or missing recovery session', async () => {
    const { client } = createSupabaseClient({ hasSession: false })
    render(<UpdatePasswordForm supabase={client} />)

    expect(await screen.findByText(/ya no es válido/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Nueva contraseña')).not.toBeInTheDocument()
  })

  it('updates the password and reports success', async () => {
    const user = userEvent.setup()
    const onSuccess = vi.fn()
    const { client, updateUser } = createSupabaseClient()
    render(<UpdatePasswordForm supabase={client} onSuccess={onSuccess} />)

    await completeForm(user)
    await user.click(screen.getByRole('button', { name: 'Actualizar contraseña' }))

    expect(updateUser).toHaveBeenCalledWith({ password: 'new-password-123' })
    expect(await screen.findByText(/contraseña se actualizó/)).toBeInTheDocument()
    expect(onSuccess).toHaveBeenCalledOnce()
  })

  it('rejects mismatched passwords before update', async () => {
    const user = userEvent.setup()
    const { client, updateUser } = createSupabaseClient()
    render(<UpdatePasswordForm supabase={client} />)

    await completeForm(user, 'new-password-123', 'different-password')
    await user.click(screen.getByRole('button', { name: 'Actualizar contraseña' }))

    expect(updateUser).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Las contraseñas no coinciden')
  })

  it('enforces the consuming app password minimum', async () => {
    const user = userEvent.setup()
    const { client, updateUser } = createSupabaseClient()
    render(<UpdatePasswordForm supabase={client} minLength={16} />)

    await completeForm(user, 'too-short')
    await user.click(screen.getByRole('button', { name: 'Actualizar contraseña' }))

    expect(updateUser).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('La contraseña debe tener al menos 16 caracteres')
  })

  it('shows a Supabase update error', async () => {
    const user = userEvent.setup()
    const { client } = createSupabaseClient({ error: { message: 'Password rejected', code: 'weak_password' } })
    render(<UpdatePasswordForm supabase={client} />)

    await completeForm(user)
    await user.click(screen.getByRole('button', { name: 'Actualizar contraseña' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('La contraseña es demasiado débil. Elige una más segura.')
  })

  it('recovers when the update request throws', async () => {
    const user = userEvent.setup()
    const onSuccess = vi.fn()
    const getSession = vi.fn().mockResolvedValue({
      data: { session: { access_token: 'token' } },
      error: null,
    })
    const updateUser = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    const client = { auth: { getSession, updateUser } } as unknown as SupabaseClient
    render(<UpdatePasswordForm supabase={client} onSuccess={onSuccess} />)

    await completeForm(user)
    await user.click(screen.getByRole('button', { name: 'Actualizar contraseña' }))

    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Actualizar contraseña' })).toBeEnabled()
    expect(onSuccess).not.toHaveBeenCalled()
  })
})
