'use client'

import { useState, type FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { MIN_PASSWORD_LENGTH } from '../lib/auth-routes'
import { UNEXPECTED_ERROR_MESSAGE, validateNewPassword } from '../lib/messages'
import { FormError, FormNotice, SubmitButton, TextField } from './ui'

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
}

// Supabase Auth error codes this form explains in its own words. Others are
// shown as Supabase words them.
const CHANGE_PASSWORD_ERRORS: Record<string, string> = {
  // Wrong current password. The hosted Supabase Auth sends
  // current_password_invalid; current_password_mismatch is the older name.
  current_password_invalid: 'Your current password is incorrect.',
  current_password_mismatch: 'Your current password is incorrect.',
  current_password_required: 'Enter your current password.',
  reauthentication_needed:
    'For your security, sign out and sign in again, then change your password.',
}

const SESSION_EXPIRED =
  'Your session has expired. Sign in again to change your password.'

/**
 * Password change for a signed-in user, such as on an account settings page.
 * Asks for the current password and sends it to Supabase as
 * `current_password`.
 *
 * Supabase Auth verifies the current password only when the project requires
 * it (Auth security setting UpdatePasswordRequireCurrentPassword). Without
 * that setting the field is not checked, so enable it in the project.
 * Recovery sessions are exempt, so the email reset flow is unaffected.
 *
 * For the email-link reset flow, use ForgotPasswordForm and
 * UpdatePasswordForm instead.
 */
export function ChangePasswordForm({
  supabase,
  onSuccess,
  className = '',
  minLength = MIN_PASSWORD_LENGTH,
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
      setError('Choose a password different from your current one.')
      return
    }

    setLoading(true)

    try {
      const { error: authError } = await supabase.auth.updateUser({
        password,
        current_password: currentPassword,
      })

      if (authError) {
        setError(
          authError.name === 'AuthSessionMissingError'
            ? SESSION_EXPIRED
            : (authError.code && CHANGE_PASSWORD_ERRORS[authError.code]) ||
                authError.message,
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

  if (success) {
    return (
      <FormNotice tone="success" className={className}>
        Your password has been changed.
      </FormNotice>
    )
  }

  return (
    <form
      onSubmit={handleSubmit}
      className={`space-y-5 w-full max-w-sm ${className}`}
      noValidate
    >
      <FormError message={error} />

      <TextField
        id="change-current-password"
        label="Current password"
        type="password"
        autoComplete="current-password"
        value={currentPassword}
        onChange={setCurrentPassword}
        placeholder="••••••••"
      />

      <TextField
        id="change-new-password"
        label="New password"
        type="password"
        autoComplete="new-password"
        value={password}
        onChange={setPassword}
        placeholder="••••••••"
      />

      <TextField
        id="change-confirm-password"
        label="Confirm new password"
        type="password"
        autoComplete="new-password"
        value={confirmPassword}
        onChange={setConfirmPassword}
        placeholder="••••••••"
      />

      <SubmitButton
        loading={loading}
        label="Change password"
        loadingLabel="Changing password..."
      />
    </form>
  )
}
