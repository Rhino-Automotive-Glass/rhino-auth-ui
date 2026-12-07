'use client'

import { useEffect, useState, type FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { MIN_PASSWORD_LENGTH } from '../lib/auth-routes'
import { UNEXPECTED_ERROR_MESSAGE, validateNewPassword } from '../lib/messages'
import { FormError, FormNotice, SubmitButton, TextField } from './ui'

export interface UpdatePasswordFormProps {
  /** Supabase browser client instance from consuming app */
  supabase: SupabaseClient
  /** Called after the password has been changed successfully */
  onSuccess?: () => void
  /** Additional CSS class names for the form wrapper */
  className?: string
  /**
   * Minimum accepted password length. Keep this at or above the project's
   * Auth `minimum_password_length`, or the form will accept passwords the
   * server then rejects.
   */
  minLength?: number
}

/**
 * Second half of the password reset flow: the user has followed the link in
 * their recovery email, holds a recovery session, and sets a new password here.
 *
 * ForgotPasswordForm only sends the email. Without this form the flow dead-ends
 * — the recipient lands authenticated but with no way to change anything.
 *
 * Its messages talk about reset links. For a signed-in user changing their
 * password from a settings page, use ChangePasswordForm.
 */
export function UpdatePasswordForm({
  supabase,
  onSuccess,
  className = '',
  minLength = MIN_PASSWORD_LENGTH,
}: UpdatePasswordFormProps) {
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)
  const [loading, setLoading] = useState(false)
  // updateUser silently targets nobody without a session. Recovery links are
  // single-use and expire, and are often opened in a different browser than the
  // one that requested them, so check before showing a form that cannot work.
  const [hasSession, setHasSession] = useState<boolean | null>(null)

  useEffect(() => {
    let cancelled = false

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!cancelled) setHasSession(Boolean(data.session))
      })
      .catch(() => {
        if (!cancelled) setHasSession(false)
      })

    return () => {
      cancelled = true
    }
  }, [supabase])

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)

    const invalid = validateNewPassword(password, confirmPassword, minLength)
    if (invalid) {
      setError(invalid)
      return
    }

    setLoading(true)

    try {
      const { error: authError } = await supabase.auth.updateUser({ password })

      if (authError) {
        setError(authError.message)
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

  if (hasSession === null) {
    return (
      <FormNotice tone="muted" className={className}>
        Checking your reset link...
      </FormNotice>
    )
  }

  if (!hasSession) {
    return (
      <FormNotice tone="error" className={className}>
        This password reset link is no longer valid. It may have expired, been
        used already, or been opened in a different browser. Request a new one.
      </FormNotice>
    )
  }

  if (success) {
    return (
      <FormNotice tone="success" className={className}>
        Your password has been updated. You can now sign in with it.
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
        id="new-password"
        label="New password"
        type="password"
        autoComplete="new-password"
        value={password}
        onChange={setPassword}
        placeholder="••••••••"
      />

      <TextField
        id="confirm-new-password"
        label="Confirm new password"
        type="password"
        autoComplete="new-password"
        value={confirmPassword}
        onChange={setConfirmPassword}
        placeholder="••••••••"
      />

      <SubmitButton
        loading={loading}
        label="Update password"
        loadingLabel="Updating password..."
      />
    </form>
  )
}
