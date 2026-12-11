import { render, screen } from '@testing-library/react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { SignupScreen } from './SignupScreen'

const client = { auth: { signUp: vi.fn() } } as unknown as SupabaseClient

describe('SignupScreen', () => {
  it('shows the Spanish heading, form and the way back to sign-in', () => {
    render(<SignupScreen supabase={client} />)

    expect(screen.getByRole('heading', { name: 'Crea tu cuenta' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Crear cuenta' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Inicia sesión' })).toHaveAttribute('href', '/login')
  })
})
