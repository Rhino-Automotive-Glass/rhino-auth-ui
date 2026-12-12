import { STRINGS } from './strings'

/** Shown when a Supabase call throws instead of returning an error. */
export const UNEXPECTED_ERROR_MESSAGE: string = STRINGS.errors.unexpected

export const PASSWORDS_DO_NOT_MATCH: string = STRINGS.errors.passwordsDoNotMatch

export function passwordTooShort(minLength: number): string {
  return STRINGS.errors.passwordTooShort(minLength)
}

/**
 * Client-side checks shared by every form that sets a password, in one order,
 * so signup, reset and change report the same problem for the same input.
 */
export function validateNewPassword(
  password: string,
  confirmation: string,
  minLength: number,
): string | null {
  if (password.length < minLength) return passwordTooShort(minLength)
  if (password !== confirmation) return PASSWORDS_DO_NOT_MATCH
  return null
}
