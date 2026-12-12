import { render, screen } from '@testing-library/react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { ForgotPasswordScreen } from './ForgotPasswordScreen'

const client = { auth: { resetPasswordForEmail: vi.fn() } } as unknown as SupabaseClient

describe('ForgotPasswordScreen', () => {
  it('shows the Spanish heading, intro, form and the way back to sign-in', () => {
    render(<ForgotPasswordScreen supabase={client} />)

    expect(screen.getByRole('heading', { name: 'Restablece tu contraseña' })).toBeInTheDocument()
    expect(
      screen.getByText('Te enviaremos un enlace por correo para elegir una nueva'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Enviar enlace' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Volver a iniciar sesión' })).toHaveAttribute(
      'href',
      '/login',
    )
  })
})
