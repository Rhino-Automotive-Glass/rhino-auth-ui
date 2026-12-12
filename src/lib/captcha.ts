import type { CaptchaConfig } from '../types'
import { STRINGS } from './strings'

export const CAPTCHA_REQUIRED_MESSAGE: string = STRINGS.errors.captchaRequired

/** True when the form must not submit yet: CAPTCHA is on and unsolved. */
export function captchaMissing(captcha: CaptchaConfig | undefined): boolean {
  return Boolean(captcha) && !captcha?.token
}

/**
 * The `captchaToken` option for a Supabase auth call. Empty without CAPTCHA,
 * so requests from apps that do not use it are unchanged.
 */
export function captchaOption(
  captcha: CaptchaConfig | undefined,
): { captchaToken?: string } {
  return captcha?.token ? { captchaToken: captcha.token } : {}
}
