import { describe, expect, it } from 'vitest'
import { AUTH_COOKIE_DOMAIN, getAuthCookieOptions } from './cookie-domain'

describe('getAuthCookieOptions', () => {
  it('names the shared zone', () => {
    expect(AUTH_COOKIE_DOMAIN).toBe('app.rhinoautoglass.mx')
  })

  it.each([
    'app.rhinoautoglass.mx',
    'code.app.rhinoautoglass.mx',
    'Code.App.RhinoAutoGlass.MX',
    'code.app.rhinoautoglass.mx:443',
    'app.rhinoautoglass.mx.',
  ])('scopes cookies to the zone on %s', (host) => {
    expect(getAuthCookieOptions(host)).toEqual({ domain: 'app.rhinoautoglass.mx' })
  })

  it.each([
    'rhino-access.vercel.app',
    'localhost:3000',
    'rhinoautoglass.mx',
    'www.rhinoautoglass.mx',
    'evil-app.rhinoautoglass.mx',
    'app.rhinoautoglass.mx.evil.com',
    '[::1]:3000',
    '',
  ])('keeps cookies host-only on %s', (host) => {
    expect(getAuthCookieOptions(host)).toEqual({})
  })

  it.each([null, undefined])('keeps cookies host-only without a host (%s)', (host) => {
    expect(getAuthCookieOptions(host)).toEqual({})
  })
})
