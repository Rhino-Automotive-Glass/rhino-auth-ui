import { describe, expect, it } from 'vitest'
import { safeRedirectPath } from './safe-redirect'

const ORIGIN = 'https://app.example.com'

describe('safeRedirectPath', () => {
  it.each([
    ['/dashboard', '/dashboard'],
    ['/dashboard?tab=orders#recent', '/dashboard?tab=orders#recent'],
    ['https://app.example.com/settings', '/settings'],
  ])('keeps same-origin destination %j', (value, expected) => {
    expect(safeRedirectPath(value, ORIGIN)).toBe(expected)
  })

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['protocol-relative', '//evil.example'],
    ['backslash', '/\\evil.example'],
    ['tab before second slash', '/\t/evil.example'],
    ['newline before second slash', '/\n/evil.example'],
    ['absolute off-site', 'https://evil.example/login'],
    ['javascript scheme', 'javascript:alert(document.cookie)'],
    ['data scheme', 'data:text/html,<script>alert(1)</script>'],
    // Before 0.10.0 these resolved to "//evil.example", a protocol-relative
    // path that a browser (or a second `new URL`) reads as another host.
    ['dot segment', '/.//evil.example'],
    ['encoded dot segment', '/%2e//evil.example'],
    ['parent segment', '/x/..//evil.example'],
    ['encoded parent segment', '/%2E%2E//evil.example'],
    ['dot segment and backslash', '/./\\evil.example'],
  ])('falls back to "/" for %s', (_label, value) => {
    expect(safeRedirectPath(value, ORIGIN)).toBe('/')
  })

  it('keeps ordinary dot segments that stay on the origin', () => {
    expect(safeRedirectPath('/a/../b?x=1', ORIGIN)).toBe('/b?x=1')
  })

  it('honors a custom fallback', () => {
    expect(safeRedirectPath('/.//evil.example', ORIGIN, '/home')).toBe('/home')
  })

  it('never returns a path that leaves the origin when parsed again', () => {
    for (const value of ['/.//a.example', '/%2e%2e//a.example', '/./\\a.example', '//a.example', '/\t/a.example']) {
      expect(new URL(safeRedirectPath(value, ORIGIN), ORIGIN).origin).toBe(ORIGIN)
    }
  })
})
