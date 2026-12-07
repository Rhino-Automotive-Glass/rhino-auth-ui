import { describe, expect, it } from 'vitest'
import { getAuthRedirectPath, isOpenAuthPath } from './auth-routes'

describe('getAuthRedirectPath', () => {
  it.each([
    // [pathname, signedIn, expected]
    ['/', false, '/login'],
    ['/orders/42', false, '/login'],
    ['/login', false, null],
    ['/signup', false, null],
    ['/forgot-password', false, null],
    ['/reset-password', false, null],
    ['/auth/callback', false, null],
    ['/', true, null],
    ['/orders/42', true, null],
    ['/login', true, '/'],
    ['/signup', true, '/'],
    ['/forgot-password', true, '/'],
    ['/reset-password', true, null],
    ['/auth/callback', true, null],
  ] as const)('%s signed in=%s → %s', (pathname, signedIn, expected) => {
    expect(getAuthRedirectPath(pathname, signedIn)).toBe(expected)
  })

  it('protects only what isProtected selects', () => {
    const options = { isProtected: (path: string) => path.startsWith('/admin') }
    expect(getAuthRedirectPath('/catalog', false, options)).toBeNull()
    expect(getAuthRedirectPath('/admin/users', false, options)).toBe('/login')
    expect(getAuthRedirectPath('/login', true, options)).toBe('/')
  })

  it('uses custom paths', () => {
    const options = { guestOnlyPaths: ['/sign-in'], loginPath: '/sign-in', homePath: '/dashboard' }
    expect(getAuthRedirectPath('/reports', false, options)).toBe('/sign-in')
    expect(getAuthRedirectPath('/sign-in', true, options)).toBe('/dashboard')
  })
})

describe('isOpenAuthPath', () => {
  it.each([
    ['/auth/callback', true],
    ['/auth/anything', true],
    ['/reset-password', true],
    ['/authors', false],
    ['/reset-password/extra', false],
  ])('%s → %s', (pathname, expected) => {
    expect(isOpenAuthPath(pathname)).toBe(expected)
  })
})
