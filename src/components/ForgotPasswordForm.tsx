'use client'

import { useState, type FormEvent } from 'react'
import { AUTH_PATHS } from '../lib/auth-routes'
import { CAPTCHA_REQUIRED_MESSAGE, captchaMissing, captchaOption } from '../lib/captcha'
import { UNEXPECTED_ERROR_MESSAGE } from '../lib/messages'
import type { AuthFormProps } from '../types'
import { FormError, FormNotice, SubmitButton, TextField } from './ui'
import { authErrorMessage } from '../lib/auth-errors'
import { STRINGS } from '../lib/strings'
import { resolveEmailRedirect } from '../lib/deployment'

export interface ForgotPasswordFormProps extends AuthFormProps {
  /**
   * App route that renders UpdatePasswordForm after PKCE recovery.
   * When set, it is passed to `/auth/callback` as the `next` query parameter.
   *
   * @deprecated Breaks token-hash email templates
   * (`{{ .RedirectTo }}?token_hash=…`), which the Rhino apps share: the
   * template appends its own `?`, so the link carries two query strings and
   * recovery fails. Omit it and let `/auth/callback` send `type=recovery` to
   * `/reset-password`. Only for projects whose Reset Password template still
   * uses `{{ .ConfirmationURL }}`.
   */
  resetPath?: string
}

export function ForgotPasswordForm({
  supabase,
  redirectTo,
  onSuccess,
  className = '',
  resetPath,
  captcha,
  deployment,
}: ForgotPasswordFormProps) {
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)

    if (captchaMissing(captcha)) {
      setError(CAPTCHA_REQUIRED_MESSAGE)
      return
    }

    // Always send the callback URL explicitly, so the reset link returns to
    // the deployment that asked for it: with a deployment, its configured
    // site origin, never the page's.
    let emailRedirectTo: string
    try {
      emailRedirectTo = deployment
        ? resolveEmailRedirect(redirectTo, deployment, resetPath)
        : legacyCallbackUrl(redirectTo, resetPath)
    } catch {
      // A redirectTo or resetPath outside the installation: send nothing.
      setError(UNEXPECTED_ERROR_MESSAGE)
      return
    }

    setLoading(true)

    try {
      const { error: authError } = await supabase.auth.resetPasswordForEmail(
        email,
        { redirectTo: emailRedirectTo, ...captchaOption(captcha) }
      )

      if (authError) {
        setError(authErrorMessage(authError))
        return
      }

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

  function legacyCallbackUrl(explicit: string | undefined, next: string | undefined) {
    const callbackUrl = new URL(AUTH_PATHS.callback, window.location.origin)
    if (next) callbackUrl.searchParams.set('next', next)
    return explicit ?? callbackUrl.toString()
  }

  if (success) {
    return (
      <FormNotice tone="success" className={className}>
        {STRINGS.forgot.sent}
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
        id="forgot-email"
        label={STRINGS.fields.email}
        type="email"
        autoComplete="email"
        value={email}
        onChange={setEmail}
        placeholder={STRINGS.fields.emailPlaceholder}
      />

      {captcha?.widget}

      <SubmitButton
        loading={loading}
        label={STRINGS.forgot.submit}
        loadingLabel={STRINGS.forgot.submitting}
      />
    </form>
  )
}
