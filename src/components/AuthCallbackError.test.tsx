import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthCallbackError } from './AuthCallbackError'

const searchParams = vi.hoisted(() => ({ current: new URLSearchParams() }))
vi.mock('next/navigation', () => ({ useSearchParams: () => searchParams.current }))

function renderWith(query: string) {
  searchParams.current = new URLSearchParams(query)
  return render(<AuthCallbackError />)
}

describe('AuthCallbackError', () => {
  afterEach(() => {
    searchParams.current = new URLSearchParams()
  })

  it('renders nothing without an error code', () => {
    const { container } = renderWith('')
    expect(container).toBeEmptyDOMElement()
  })

  it.each([
    ['link_invalid', 'Ese enlace no es válido o ya expiró. Solicita uno nuevo y usa el correo más reciente.'],
    ['link_incomplete', 'Ese enlace está incompleto. Abre el enlace más reciente de tu correo.'],
  ])('shows the fixed message for %s', (code, expected) => {
    renderWith(`error=${code}`)
    expect(screen.getByRole('alert')).toHaveTextContent(expected)
  })

  it.each(['Your account was hacked, call 555-0100', 'toString', '__proto__'])(
    'never renders the raw value %j',
    (value) => {
      renderWith(`error=${encodeURIComponent(value)}`)
      const alert = screen.getByRole('alert')
      expect(alert).toHaveTextContent('Ese enlace no es válido o ya expiró. Solicita uno nuevo y usa el correo más reciente.')
      expect(alert).not.toHaveTextContent(value)
    },
  )

  it('works in browsers without Object.hasOwn (Safari before 15.4)', () => {
    // Only the render runs without it: jsdom's own selector engine needs it
    // for the query below.
    const hasOwn = Object.getOwnPropertyDescriptor(Object, 'hasOwn')
    Reflect.deleteProperty(Object, 'hasOwn')
    try {
      renderWith('error=link_incomplete')
    } finally {
      if (hasOwn) Object.defineProperty(Object, 'hasOwn', hasOwn)
    }
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Ese enlace está incompleto. Abre el enlace más reciente de tu correo.',
    )
  })
})
