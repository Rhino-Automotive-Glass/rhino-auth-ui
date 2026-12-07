'use client'

import { useEffect, useState, type FormEvent } from 'react'
import { AUTH_PATHS } from '../lib/auth-routes'
import { CAPTCHA_REQUIRED_MESSAGE, captchaMissing, captchaOption } from '../lib/captcha'
import { UNEXPECTED_ERROR_MESSAGE } from '../lib/messages'
import { navigateTo } from '../lib/navigation'
import { safeRedirectPath } from '../lib/safe-redirect'
import type { AuthFormProps } from '../types'
import { ResendConfirmation } from './ResendConfirmation'
import { FormError, SubmitButton, TextField } from './ui'

const EMAIL_NOT_CONFIRMED_MESSAGE =
  'Confirm your email address before signing in. Use the link in the confirmation email.'

export function LoginForm({
  supabase,
  redirectTo,
  onSuccess,
  className = '',
  captcha,
}: AuthFormProps) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  // The address that signed in before confirming its signup, so the user can
  // ask for a new confirmation email.
  const [unconfirmedEmail, setUnconfirmedEmail] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  // A successful sign-in leaves the button disabled while the page unloads.
  // If the user comes back with the Back button, the back/forward cache
  // restores that state; re-enable the form.
  useEffect(() => {
    function handlePageShow(event: PageTransitionEvent) {
      if (event.persisted) setLoading(false)
    }

    window.addEventListener('pageshow', handlePageShow)
    return () => window.removeEventListener('pageshow', handlePageShow)
  }, [])

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setUnconfirmedEmail(null)

    if (captchaMissing(captcha)) {
      setError(CAPTCHA_REQUIRED_MESSAGE)
      return
    }

    setLoading(true)

    try {
      const { error: authError } = await supabase.auth.signInWithPassword({
        email,
        password,
        ...(captcha ? { options: captchaOption(captcha) } : {}),
      })

      if (authError) {
        if (authError.code === 'email_not_confirmed') {
          setError(EMAIL_NOT_CONFIRMED_MESSAGE)
          setUnconfirmedEmail(email)
        } else {
          setError(authError.message)
        }
        setLoading(false)
        return
      }
    } catch {
      setError(UNEXPECTED_ERROR_MESSAGE)
      setLoading(false)
      return
    } finally {
      captcha?.onUsed?.()
    }

    if (onSuccess) {
      setLoading(false)
      onSuccess()
      return
    }

    // Leave the button disabled: the page is about to unload. Only same-origin
    // destinations are followed, so an app that forwards a ?next= query value
    // here cannot be turned into an open redirect or a javascript: URL.
    navigateTo(safeRedirectPath(redirectTo, window.location.origin))
  }

  return (
    <form
      onSubmit={handleSubmit}
      className={`space-y-5 w-full max-w-sm ${className}`}
    >
      <FormError message={error} />

      {unconfirmedEmail && (
        <ResendConfirmation
          supabase={supabase}
          email={unconfirmedEmail}
          emailRedirectTo={`${window.location.origin}${AUTH_PATHS.callback}`}
          captcha={captcha}
        />
      )}

      <TextField
        id="login-email"
        label="Email"
        type="email"
        autoComplete="email"
        value={email}
        onChange={setEmail}
        placeholder="you@example.com"
      />

      <TextField
        id="login-password"
        label="Password"
        type="password"
        autoComplete="current-password"
        value={password}
        onChange={setPassword}
        placeholder="••••••••"
      />

      {captcha?.widget}

      <SubmitButton loading={loading} label="Sign in" loadingLabel="Signing in..." />
    </form>
  )
}
