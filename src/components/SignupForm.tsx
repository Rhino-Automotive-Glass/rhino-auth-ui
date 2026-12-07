'use client'

import { useState, type FormEvent } from 'react'
import { UNEXPECTED_ERROR_MESSAGE, validateNewPassword } from '../lib/messages'
import type { AuthFormProps } from '../types'
import { FormError, FormNotice, SubmitButton, TextField } from './ui'

export interface SignupFormProps extends AuthFormProps {
  /** Minimum accepted password length. Match the consuming project's Auth policy. */
  minLength?: number
}

export function SignupForm({
  supabase,
  redirectTo,
  onSuccess,
  className = '',
  minLength = 8,
}: SignupFormProps) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)
  const [confirmationRequired, setConfirmationRequired] = useState(true)
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)

    const invalid = validateNewPassword(password, confirmPassword, minLength)
    if (invalid) {
      setError(invalid)
      return
    }

    setLoading(true)

    // Always send the callback URL explicitly. The shared email templates
    // build links from {{ .RedirectTo }}, so each deployment (production,
    // Vercel preview, localhost) gets its own links back.
    const emailRedirectTo =
      redirectTo ?? `${window.location.origin}/auth/callback`

    try {
      const { data, error: authError } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo,
        },
      })

      if (authError) {
        setError(authError.message)
        return
      }

      setConfirmationRequired(!data.session)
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
        {confirmationRequired
          ? 'Check your email for a confirmation link to complete your signup.'
          : 'Your account is ready. You can continue.'}
      </FormNotice>
    )
  }

  return (
    <form
      onSubmit={handleSubmit}
      className={`space-y-5 w-full max-w-sm ${className}`}
    >
      <FormError message={error} />

      <TextField
        id="signup-email"
        label="Email"
        type="email"
        autoComplete="email"
        value={email}
        onChange={setEmail}
        placeholder="you@example.com"
      />

      <TextField
        id="signup-password"
        label="Password"
        type="password"
        autoComplete="new-password"
        value={password}
        onChange={setPassword}
        placeholder="••••••••"
      />

      <TextField
        id="signup-confirm-password"
        label="Confirm password"
        type="password"
        autoComplete="new-password"
        value={confirmPassword}
        onChange={setConfirmPassword}
        placeholder="••••••••"
      />

      <SubmitButton
        loading={loading}
        label="Create account"
        loadingLabel="Creating account..."
      />
    </form>
  )
}
