import type { ReactNode } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * CAPTCHA for forms that Supabase's CAPTCHA protection guards (sign-in,
 * signup, password recovery, resending confirmation). Bring your own widget
 * (hCaptcha or Cloudflare Turnstile, matching the Supabase project setting).
 */
export interface CaptchaConfig {
  /** Token from the widget, or null until the user has solved it. */
  token: string | null
  /** The widget, rendered above the submit button. */
  widget?: ReactNode
  /**
   * Called after every request that sent the token. Supabase accepts a token
   * once, so reset the widget here and clear the token.
   */
  onUsed?: () => void
}

export interface AuthFormProps {
  /** Supabase browser client instance from consuming app */
  supabase: SupabaseClient
  /**
   * Login destination or explicit email callback URL, depending on the form.
   * Email callback URLs must be allowed by the Supabase project's Redirect URLs.
   */
  redirectTo?: string
  /** Called after a successful auth action */
  onSuccess?: () => void
  /** Additional CSS class names for the form wrapper */
  className?: string
  /**
   * Turn on when the Supabase project has CAPTCHA protection enabled. The
   * form refuses to submit until `captcha.token` is set.
   */
  captcha?: CaptchaConfig
}
