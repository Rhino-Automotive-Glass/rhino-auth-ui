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
  ])('falls back to "/" for %s', (_label, value) => {
    expect(safeRedirectPath(value, ORIGIN)).toBe('/')
  })
})
