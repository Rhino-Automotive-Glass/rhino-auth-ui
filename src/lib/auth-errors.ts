import { STRINGS } from './strings'

/** The parts of a Supabase AuthError this module reads. */
export interface AuthErrorLike {
  code?: string
  name?: string
}

/**
 * Spanish message for a Supabase Auth error. Known codes get their own
 * message; a network failure gets the connection message; anything else gets
 * a generic one. Supabase's English `message` is never shown.
 */
export function authErrorMessage(error: AuthErrorLike | null | undefined): string {
  if (error?.name === 'AuthRetryableFetchError') return STRINGS.errors.unexpected
  const code = error?.code
  // hasOwnProperty.call, not Object.hasOwn: Safari before 15.4 lacks it.
  if (code && Object.prototype.hasOwnProperty.call(STRINGS.authCodes, code)) {
    return STRINGS.authCodes[code as keyof typeof STRINGS.authCodes]
  }
  return STRINGS.errors.generic
}
