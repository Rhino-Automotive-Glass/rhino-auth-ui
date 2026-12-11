import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { SupabaseClient } from '@supabase/supabase-js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { navigateTo } from '../lib/navigation'
import { ResetPasswordScreen } from './ResetPasswordScreen'

vi.mock('../lib/navigation', () => ({ navigateTo: vi.fn() }))

function createSupabaseClient(hasSession: boolean) {
  const getSession = vi.fn().mockResolvedValue({
    data: { session: hasSession ? { access_token: 'token' } : null },
    error: null,
  })
  const updateUser = vi.fn().mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null })
  return { auth: { getSession, updateUser } } as unknown as SupabaseClient
}

async function chooseNewPassword(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByLabelText('Nueva contraseña'), 'new-password-123')
  await user.type(screen.getByLabelText('Confirma la nueva contraseña'), 'new-password-123')
  await user.click(screen.getByRole('button', { name: 'Actualizar contraseña' }))
}

describe('ResetPasswordScreen', () => {
  afterEach(() => {
    vi.mocked(navigateTo).mockReset()
  })

  it('explains an expired link in Spanish and keeps the ways out visible', async () => {
    render(<ResetPasswordScreen supabase={createSupabaseClient(false)} />)

    expect(screen.getByRole('heading', { name: 'Elige una nueva contraseña' })).toBeInTheDocument()
    expect(await screen.findByText(/ya no es válido/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Solicitar un enlace nuevo' })).toHaveAttribute(
      'href',
      '/forgot-password',
    )
    expect(screen.getByRole('link', { name: 'Volver a iniciar sesión' })).toHaveAttribute(
      'href',
      '/login',
    )
  })

  it('goes to the home page after the password is updated', async () => {
    const user = userEvent.setup()
    render(<ResetPasswordScreen supabase={createSupabaseClient(true)} />)

    await chooseNewPassword(user)

    await vi.waitFor(() => expect(navigateTo).toHaveBeenCalledWith('/'))
  })

  it('calls onSuccess instead when the app passes one', async () => {
    const user = userEvent.setup()
    const onSuccess = vi.fn()
    render(<ResetPasswordScreen supabase={createSupabaseClient(true)} onSuccess={onSuccess} />)

    await chooseNewPassword(user)

    await vi.waitFor(() => expect(onSuccess).toHaveBeenCalled())
    expect(navigateTo).not.toHaveBeenCalled()
  })
})
