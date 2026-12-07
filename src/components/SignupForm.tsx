'use client'

import { useState, type FormEvent } from 'react'
import { AUTH_PATHS, MIN_PASSWORD_LENGTH } from '../lib/auth-routes'
import { CAPTCHA_REQUIRED_MESSAGE, captchaMissing, captchaOption } from '../lib/captcha'
import { UNEXPECTED_ERROR_MESSAGE, validateNewPassword } from '../lib/messages'
import type { AuthFormProps } from '../types'
import { ResendConfirmation } from './ResendConfirmation'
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
  minLength = MIN_PASSWORD_LENGTH,
  captcha,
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

    if (captchaMissing(captcha)) {
      setError(CAPTCHA_REQUIRED_MESSAGE)
      return
    }

    setLoading(true)

    try {
      const { data, error: authError } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: callbackUrl(),
          ...captchaOption(captcha),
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
      captcha?.onUsed?.()
    }

    onSuccess?.()
  }

  // Always send the callback URL explicitly. The shared email templates build
  // links from {{ .RedirectTo }}, so each deployment (production, Vercel
  // preview, localhost) gets its own links back.
  function callbackUrl() {
    return redirectTo ?? `${window.location.origin}${AUTH_PATHS.callback}`
  }

  if (success && !confirmationRequired) {
    return (
      <FormNotice tone="success" className={className}>
        Your account is ready. You can continue.
      </FormNotice>
    )
  }

  if (success) {
    return (
      <div className={`space-y-4 w-full max-w-sm ${className}`}>
        <p
          role="status"
          className="text-sm text-green-700 bg-green-50 border border-green-200 rounded-lg px-4 py-3"
        >
          Check your email for a confirmation link to complete your signup.
        </p>
        {captcha?.widget}
        <ResendConfirmation
          supabase={supabase}
          email={email}
          emailRedirectTo={callbackUrl()}
          captcha={captcha}
        />
      </div>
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

      {captcha?.widget}

      <SubmitButton
        loading={loading}
        label="Create account"
        loadingLabel="Creating account..."
      />
    </form>
  )
}
