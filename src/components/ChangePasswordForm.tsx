'use client'

import { useState, type FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { MIN_PASSWORD_LENGTH } from '../lib/auth-routes'
import { CAPTCHA_REQUIRED_MESSAGE, captchaMissing, captchaOption } from '../lib/captcha'
import { UNEXPECTED_ERROR_MESSAGE, validateNewPassword } from '../lib/messages'
import type { CaptchaConfig } from '../types'
import { FormError, FormNotice, SubmitButton, TextField } from './ui'
import { authErrorMessage } from '../lib/auth-errors'
import { STRINGS } from '../lib/strings'

export interface ChangePasswordFormProps {
  /** Supabase browser client instance from consuming app */
  supabase: SupabaseClient
  /** Called after the password has been changed successfully */
  onSuccess?: () => void
  /** Additional CSS class names for the form wrapper */
  className?: string
  /**
   * Minimum accepted password length. Use the same value as SignupForm and
   * UpdatePasswordForm, at or above the project's Auth minimum.
   */
  minLength?: number
  /**
   * Turn on when the Supabase project has CAPTCHA protection enabled. The
   * current password is checked with a sign-in, which needs the token.
   */
  captcha?: CaptchaConfig
}

const WRONG_CURRENT_PASSWORD: string = STRINGS.change.wrongCurrent

// Supabase Auth error codes this form explains in its own words. Others go
// through authErrorMessage.
const CHANGE_PASSWORD_ERRORS: Record<string, string> = {
  // Wrong current password. The hosted Supabase Auth sends
  // current_password_invalid; current_password_mismatch is the older name.
  current_password_invalid: WRONG_CURRENT_PASSWORD,
  current_password_mismatch: WRONG_CURRENT_PASSWORD,
  current_password_required: STRINGS.change.currentRequired,
  reauthentication_needed: STRINGS.change.reauthenticate,
}

const SESSION_EXPIRED: string = STRINGS.change.sessionExpired

/**
 * Password change for a signed-in user, such as on an account settings page.
 *
 * The form checks the current password itself, by signing in with it, before
 * it sets the new one. Supabase Auth's own check (the project setting
 * "Require current password when updating") is skipped for sessions that
 * started from an email link (signup confirmation, magic link, recovery), so
 * on its own it would let such a session change the password without knowing
 * it. The new password is then sent with `current_password`, so the project
 * setting still applies as a second check.
 *
 * The sign-in replaces the browser's session with a fresh password session
 * for the same user. Supabase signs out the user's other sessions when the
 * password changes.
 *
 * For the email-link reset flow, use ForgotPasswordForm and
 * UpdatePasswordForm instead.
 */
export function ChangePasswordForm({
  supabase,
  onSuccess,
  className = '',
  minLength = MIN_PASSWORD_LENGTH,
  captcha,
}: ChangePasswordFormProps) {
  const [currentPassword, setCurrentPassword] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)

    if (!currentPassword) {
      setError(CHANGE_PASSWORD_ERRORS.current_password_required)
      return
    }

    const invalid = validateNewPassword(password, confirmPassword, minLength)
    if (invalid) {
      setError(invalid)
      return
    }

    if (password === currentPassword) {
      setError(STRINGS.change.samePassword)
      return
    }

    if (captchaMissing(captcha)) {
      setError(CAPTCHA_REQUIRED_MESSAGE)
      return
    }

    setLoading(true)

    try {
      const verifyError = await verifyCurrentPassword()
      if (verifyError) {
        setError(verifyError)
        return
      }

      const { error: authError } = await supabase.auth.updateUser({
        password,
        current_password: currentPassword,
      })

      if (authError) {
        setError(
          authError.name === 'AuthSessionMissingError'
            ? SESSION_EXPIRED
            : (authError.code && CHANGE_PASSWORD_ERRORS[authError.code]) ||
                authErrorMessage(authError),
        )
        return
      }

      setSuccess(true)
    } catch {
      setError(UNEXPECTED_ERROR_MESSAGE)
      return
    } finally {
      setLoading(false)
    }

    onSuccess?.()
  }

  /**
   * Signs in with the current password. Returns the message to show when it is
   * wrong or cannot be checked, or null when it is correct.
   */
  async function verifyCurrentPassword(): Promise<string | null> {
    const { data, error: userError } = await supabase.auth.getUser()
    // A network failure is not an expired session.
    if (userError?.name === 'AuthRetryableFetchError') return UNEXPECTED_ERROR_MESSAGE
    const account = data?.user
    if (userError || !account) return SESSION_EXPIRED

    const identifier = account.email
      ? { email: account.email }
      : account.phone
        ? { phone: account.phone }
        : null
    if (!identifier) return SESSION_EXPIRED

    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({
        ...identifier,
        password: currentPassword,
        ...(captcha ? { options: captchaOption(captcha) } : {}),
      })
      if (!signInError) return null
      return signInError.code === 'invalid_credentials'
        ? WRONG_CURRENT_PASSWORD
        : authErrorMessage(signInError)
    } finally {
      captcha?.onUsed?.()
    }
  }

  if (success) {
    return (
      <div lang="es">
        <FormNotice tone="success" className={className}>
          {STRINGS.change.changed}
        </FormNotice>
      </div>
    )
  }

  return (
    <form
      lang="es"
      onSubmit={handleSubmit}
      className={`space-y-5 w-full max-w-sm ${className}`}
      noValidate
    >
      <FormError message={error} />

      <TextField
        id="change-current-password"
        label={STRINGS.fields.currentPassword}
        type="password"
        autoComplete="current-password"
        value={currentPassword}
        onChange={setCurrentPassword}
        placeholder="••••••••"
      />

      <TextField
        id="change-new-password"
        label={STRINGS.fields.newPassword}
        type="password"
        autoComplete="new-password"
        value={password}
        onChange={setPassword}
        placeholder="••••••••"
      />

      <TextField
        id="change-confirm-password"
        label={STRINGS.fields.confirmNewPassword}
        type="password"
        autoComplete="new-password"
        value={confirmPassword}
        onChange={setConfirmPassword}
        placeholder="••••••••"
      />

      {captcha?.widget}

      <SubmitButton
        loading={loading}
        label={STRINGS.change.submit}
        loadingLabel={STRINGS.change.submitting}
      />
    </form>
  )
}
