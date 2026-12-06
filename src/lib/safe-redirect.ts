/**
 * Returns `value` as a same-origin path (path, query and hash), or `fallback`
 * when it is missing, malformed or leads to another origin.
 *
 * The value is resolved with the URL parser instead of checked by prefix.
 * Prefix checks miss inputs the parser rewrites: it drops tabs and newlines,
 * so "/\t/evil.example" becomes "//evil.example", and it reads "\" as "/".
 * Non-HTTP schemes such as "javascript:" have an opaque origin and are
 * rejected too.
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
  return `${url.pathname}${url.search}${url.hash}`
}
