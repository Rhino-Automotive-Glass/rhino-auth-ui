import { STRINGS } from './strings'

/**
 * The auth callback redirects failed email links to `/login?error=<code>`.
 * The login page shows only these fixed messages, never the raw query value:
 * anyone can craft a `/login?error=...` link, so echoing it would let them
 * write on the page.
 */
export const AUTH_CALLBACK_ERRORS = {
  link_invalid: STRINGS.callback.linkInvalid,
  link_incomplete: STRINGS.callback.linkIncomplete,
} as const

export type AuthCallbackErrorCode = keyof typeof AUTH_CALLBACK_ERRORS

/** Fixed message for a callback error code; unknown codes get the generic one. */
export function authCallbackErrorMessage(code: string): string {
  // Object.hasOwn: "toString" and friends must not resolve to prototype members.
  return Object.hasOwn(AUTH_CALLBACK_ERRORS, code)
    ? AUTH_CALLBACK_ERRORS[code as AuthCallbackErrorCode]
    : AUTH_CALLBACK_ERRORS.link_invalid
}
