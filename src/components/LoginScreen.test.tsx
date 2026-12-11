import { render, screen } from '@testing-library/react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LoginScreen, type LoginScreenProps } from './LoginScreen'

const searchParams = vi.hoisted(() => ({ current: new URLSearchParams() }))
vi.mock('next/navigation', () => ({ useSearchParams: () => searchParams.current }))
vi.mock('../lib/navigation', () => ({ navigateTo: vi.fn() }))

const client = { auth: { signInWithPassword: vi.fn() } } as unknown as SupabaseClient

function renderScreen(props: Partial<LoginScreenProps> = {}, query = '') {
  searchParams.current = new URLSearchParams(query)
  return render(<LoginScreen supabase={client} {...props} />)
}

describe('LoginScreen', () => {
  afterEach(() => {
    searchParams.current = new URLSearchParams()
  })

  it('shows the Spanish heading, the form and the forgot-password link', () => {
    renderScreen()

    expect(screen.getByRole('heading', { name: 'Bienvenido' })).toBeInTheDocument()
    expect(screen.getByText('Inicia sesión para continuar')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Iniciar sesión' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '¿Olvidaste tu contraseña?' })).toHaveAttribute(
      'href',
      '/forgot-password',
    )
  })

  it('shows the invitation notice and no signup link while signup is closed', () => {
    const { container } = renderScreen()

    expect(
      screen.getByText('El acceso es por invitación. Pide a un administrador que te invite.'),
    ).toBeInTheDocument()
    expect(container.querySelector('a[href="/signup"]')).toBeNull()
  })

  it('links to signup instead when signup is enabled', () => {
    renderScreen({ signupEnabled: true })

    expect(screen.getByRole('link', { name: 'Regístrate' })).toHaveAttribute('href', '/signup')
    expect(screen.queryByText(/El acceso es por invitación/)).toBeNull()
  })

  it('shows the fixed callback message and never the ?error= text', () => {
    renderScreen({}, `error=${encodeURIComponent('Call 555-0100 to verify')}`)

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Ese enlace no es válido o ya expiró. Solicita uno nuevo y usa el correo más reciente.',
    )
    expect(document.body).not.toHaveTextContent('555-0100')
  })
})
