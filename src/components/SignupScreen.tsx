'use client'

import Link from 'next/link'
import type { SupabaseClient } from '@supabase/supabase-js'
import { MIN_PASSWORD_LENGTH } from '../lib/auth-routes'
import { STRINGS } from '../lib/strings'
import type { CaptchaConfig } from '../types'
import type { AuthDeployment } from '../lib/deployment'
import { SignupForm } from './SignupForm'
import { ScreenHeading, screenLinkClass } from './screen-parts'

export interface SignupScreenProps {
  supabase: SupabaseClient
  /** Default `MIN_PASSWORD_LENGTH`. */
  minLength?: number
  captcha?: CaptchaConfig
  /** This app's installation; see AuthFormProps.deployment. */
  deployment?: AuthDeployment
}

/**
 * The whole `/signup` screen, in Spanish. Rhino apps are invite-only: an app
 * renders this only while its `SIGNUP_ENABLED` is true, and calls `notFound()`
 * otherwise.
 */
export function SignupScreen({
  supabase,
  minLength = MIN_PASSWORD_LENGTH,
  captcha,
  deployment,
}: SignupScreenProps) {
  return (
    <div className="space-y-6">
      <ScreenHeading title={STRINGS.signup.heading} intro={STRINGS.signup.intro} />
      <SignupForm
        supabase={supabase}
        minLength={minLength}
        captcha={captcha}
        deployment={deployment}
        className="max-w-none"
      />
      <p className="text-center text-sm text-slate-600">
        {STRINGS.signup.haveAccount}{' '}
        <Link href="/login" className={screenLinkClass}>
          {STRINGS.signup.login}
        </Link>
      </p>
    </div>
  )
}
