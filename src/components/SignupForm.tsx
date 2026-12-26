'use client'

import { useState, type FormEvent } from 'react'
import { AUTH_PATHS, MIN_PASSWORD_LENGTH } from '../lib/auth-routes'
import { CAPTCHA_REQUIRED_MESSAGE, captchaMissing, captchaOption } from '../lib/captcha'
import { UNEXPECTED_ERROR_MESSAGE, validateNewPassword } from '../lib/messages'
import type { AuthFormProps } from '../types'
import { ResendConfirmation } from './ResendConfirmation'
import { FormError, FormNotice, SubmitButton, TextField } from './ui'
import { authErrorMessage } from '../lib/auth-errors'
import { resolveEmailRedirect } from '../lib/deployment'
import { STRINGS } from '../lib/strings'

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
  deployment,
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

    // Before any request: a refused redirectTo sends nothing and leaves the
    // CAPTCHA token unspent.
    let emailRedirectTo: string
    try {
      emailRedirectTo = callbackUrl()
    } catch {
      setError(UNEXPECTED_ERROR_MESSAGE)
      return
    }

    setLoading(true)

    try {
      const { data, error: authError } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo,
          ...captchaOption(captcha),
        },
      })

      if (authError) {
        setError(authErrorMessage(authError))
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
  // preview, localhost) gets its own links back. With a deployment, the
  // configured site origin, never the page's; a redirectTo off the
  // installation throws, which the form reports as an unexpected error.
  function callbackUrl() {
    if (deployment) return resolveEmailRedirect(redirectTo, deployment)
    return redirectTo ?? `${window.location.origin}${AUTH_PATHS.callback}`
  }

  if (success && !confirmationRequired) {
    return (
      <FormNotice tone="success" className={className}>
        {STRINGS.signup.ready}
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
          {STRINGS.signup.checkEmail}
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
        label={STRINGS.fields.email}
        type="email"
        autoComplete="email"
        value={email}
        onChange={setEmail}
        placeholder={STRINGS.fields.emailPlaceholder}
      />

      <TextField
        id="signup-password"
        label={STRINGS.fields.password}
        type="password"
        autoComplete="new-password"
        value={password}
        onChange={setPassword}
        placeholder="••••••••"
      />

      <TextField
        id="signup-confirm-password"
        label={STRINGS.fields.confirmPassword}
        type="password"
        autoComplete="new-password"
        value={confirmPassword}
        onChange={setConfirmPassword}
        placeholder="••••••••"
      />

      {captcha?.widget}

      <SubmitButton
        loading={loading}
        label={STRINGS.signup.submit}
        loadingLabel={STRINGS.signup.submitting}
      />
    </form>
  )
}
