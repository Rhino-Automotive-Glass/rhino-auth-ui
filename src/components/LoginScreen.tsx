'use client'

import Link from 'next/link'
import type { SupabaseClient } from '@supabase/supabase-js'
import { STRINGS } from '../lib/strings'
import type { CaptchaConfig } from '../types'
import type { AuthDeployment } from '../lib/deployment'
import { AuthCallbackError } from './AuthCallbackError'
import { LoginForm } from './LoginForm'
import { ScreenHeading, screenLinkClass } from './screen-parts'

export interface LoginScreenProps {
  supabase: SupabaseClient
  /** Where to go after signing in. Default `/`. */
  redirectTo?: string
  /** Show the signup link instead of the invitation notice. Default false. */
  signupEnabled?: boolean
  captcha?: CaptchaConfig
  /** This app's installation; see AuthFormProps.deployment. */
  deployment?: AuthDeployment
  /** See LoginFormProps.allowAppRedirect. Default false. */
  allowAppRedirect?: boolean
}

/**
 * The whole `/login` screen: heading, callback error, form and links, all in
 * Spanish. Render it inside `AuthLayout`; the app writes no text of its own.
 */
export function LoginScreen({
  supabase,
  redirectTo = '/',
  signupEnabled = false,
  captcha,
  deployment,
  allowAppRedirect = false,
}: LoginScreenProps) {
  return (
    <div className="space-y-6">
      <ScreenHeading title={STRINGS.login.heading} intro={STRINGS.login.intro} />

      {/* /auth/callback sends failed email links here as ?error=<code>. Shows
          the fixed message for the code, never the raw value. */}
      <AuthCallbackError />

      <LoginForm
        supabase={supabase}
        redirectTo={redirectTo}
        captcha={captcha}
        deployment={deployment}
        allowAppRedirect={allowAppRedirect}
        className="max-w-none"
      />

      <div className="flex flex-col items-center gap-2 text-sm">
        <Link href="/forgot-password" className={screenLinkClass}>
          {STRINGS.login.forgotPassword}
        </Link>
        {signupEnabled ? (
          <p className="text-slate-600">
            {STRINGS.login.noAccount}{' '}
            <Link href="/signup" className={screenLinkClass}>
              {STRINGS.login.signup}
            </Link>
          </p>
        ) : (
          <p className="text-center text-slate-600">{STRINGS.login.invitationOnly}</p>
        )}
      </div>
    </div>
  )
}
