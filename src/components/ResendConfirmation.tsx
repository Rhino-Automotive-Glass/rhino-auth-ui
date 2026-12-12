'use client'

import { useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { CAPTCHA_REQUIRED_MESSAGE, captchaMissing, captchaOption } from '../lib/captcha'
import { UNEXPECTED_ERROR_MESSAGE } from '../lib/messages'
import type { CaptchaConfig } from '../types'
import { authErrorMessage } from '../lib/auth-errors'
import { STRINGS } from '../lib/strings'

/**
 * "Resend confirmation email" for an account whose signup is not confirmed
 * yet. Shown by LoginForm after `email_not_confirmed` and by SignupForm after
 * a signup that needs confirming.
 */
export function ResendConfirmation({
  supabase,
  email,
  emailRedirectTo,
  captcha,
}: {
  supabase: SupabaseClient
  email: string
  emailRedirectTo: string
  captcha?: CaptchaConfig
}) {
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function resend() {
    setError(null)

    if (captchaMissing(captcha)) {
      setError(CAPTCHA_REQUIRED_MESSAGE)
      return
    }

    setSending(true)

    try {
      const { error: authError } = await supabase.auth.resend({
        type: 'signup',
        email,
        options: { emailRedirectTo, ...captchaOption(captcha) },
      })

      if (authError) {
        setError(authErrorMessage(authError))
        return
      }

      setSent(true)
    } catch {
      setError(UNEXPECTED_ERROR_MESSAGE)
    } finally {
      setSending(false)
      captcha?.onUsed?.()
    }
  }

  if (sent) {
    return (
      <p role="status" className="text-sm text-slate-600">
        {STRINGS.resend.sent}
      </p>
    )
  }

  return (
    <div className="space-y-2">
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <button
        type="button"
        onClick={resend}
        disabled={sending}
        className="text-sm font-medium text-blue-600 hover:text-blue-500 disabled:opacity-50 disabled:pointer-events-none"
      >
        {sending ? STRINGS.resend.sending : STRINGS.resend.button}
      </button>
    </div>
  )
}
