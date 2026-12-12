import { describe, expect, it } from 'vitest'
import { authErrorMessage } from './auth-errors'

const GENERIC = 'No se pudo completar la solicitud. Intenta de nuevo.'
const CONNECTION = 'Algo salió mal. Revisa tu conexión e intenta de nuevo.'

describe('authErrorMessage', () => {
  it('translates wrong credentials', () => {
    expect(authErrorMessage({ code: 'invalid_credentials' })).toBe(
      'Correo o contraseña incorrectos.',
    )
  })

  it('translates an unconfirmed email', () => {
    expect(authErrorMessage({ code: 'email_not_confirmed' })).toBe(
      'Confirma tu correo antes de iniciar sesión. Usa el enlace del correo de confirmación.',
    )
  })

  it.each([
    'over_email_send_rate_limit',
    'over_request_rate_limit',
    'weak_password',
    'same_password',
    'user_already_exists',
    'email_exists',
    'signup_disabled',
    'email_address_invalid',
    'validation_failed',
    'session_not_found',
    'reauthentication_needed',
    'captcha_failed',
  ])('has its own Spanish message for %s', (code) => {
    const message = authErrorMessage({ code })
    expect(message).not.toBe(GENERIC)
    expect(message).not.toBe(CONNECTION)
    expect(message.length).toBeGreaterThan(10)
  })

  it.each([
    ['an unknown code', { code: 'some_future_code' }],
    ['no code', {}],
    ['null', null],
    ['undefined', undefined],
  ])('falls back to the generic Spanish message for %s', (_label, error) => {
    expect(authErrorMessage(error)).toBe(GENERIC)
  })

  it('never returns the English message Supabase sent', () => {
    const english = 'Something new went wrong on our side'
    expect(authErrorMessage({ code: 'some_future_code', message: english } as never)).toBe(
      GENERIC,
    )
  })

  it('treats a network failure as a connection problem', () => {
    expect(authErrorMessage({ name: 'AuthRetryableFetchError' })).toBe(CONNECTION)
  })

  it('works in browsers without Object.hasOwn (Safari before 15.4)', () => {
    const hasOwn = Object.getOwnPropertyDescriptor(Object, 'hasOwn')
    Reflect.deleteProperty(Object, 'hasOwn')
    try {
      expect(authErrorMessage({ code: 'invalid_credentials' })).toBe(
        'Correo o contraseña incorrectos.',
      )
      expect(authErrorMessage({ code: 'some_future_code' })).toBe(GENERIC)
    } finally {
      if (hasOwn) Object.defineProperty(Object, 'hasOwn', hasOwn)
    }
  })
})
