import { isSameOriginPath } from './deployment'

/**
 * Returns `value` as a same-origin path (path, query and hash), or `fallback`
 * when it is missing, malformed or leads to another origin.
 *
 * The value is resolved with the URL parser instead of checked by prefix.
 * Prefix checks miss inputs the parser rewrites: it drops tabs and newlines,
 * so "/\t/evil.example" becomes "//evil.example", and it reads "\" as "/".
 * Non-HTTP schemes such as "javascript:" have an opaque origin and are
 * rejected too.
 *
 * The resolved path is checked again: dot segments can normalize to a
 * protocol-relative path ("/.//evil.example" resolves to "//evil.example",
 * which a browser or a second `new URL` reads as another host). Since 0.10.0
 * such values fall back instead of being returned.
 */
export function safeRedirectPath(
  value: string | null | undefined,
  origin: string,
  fallback = '/',
): string {
  if (!value) return fallback

  let url: URL
  try {
    url = new URL(value, origin)
  } catch {
    return fallback
  }

  if (url.origin !== new URL(origin).origin) return fallback
  const path = `${url.pathname}${url.search}${url.hash}`
  return isSameOriginPath(path, origin) ? path : fallback
}
