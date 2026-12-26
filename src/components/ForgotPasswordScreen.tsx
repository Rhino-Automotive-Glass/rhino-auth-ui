'use client'

import Link from 'next/link'
import type { SupabaseClient } from '@supabase/supabase-js'
import { STRINGS } from '../lib/strings'
import type { CaptchaConfig } from '../types'
import type { AuthDeployment } from '../lib/deployment'
import { ForgotPasswordForm } from './ForgotPasswordForm'
import { ScreenHeading, screenLinkClass } from './screen-parts'

export interface ForgotPasswordScreenProps {
  supabase: SupabaseClient
  captcha?: CaptchaConfig
  /** This app's installation; see AuthFormProps.deployment. */
  deployment?: AuthDeployment
}

/**
 * The whole `/forgot-password` screen, in Spanish. The form sends no
 * redirectTo, so the email link returns to this app's `/auth/callback`.
 */
export function ForgotPasswordScreen({ supabase, captcha, deployment }: ForgotPasswordScreenProps) {
  return (
    <div className="space-y-6">
      <ScreenHeading title={STRINGS.forgot.heading} intro={STRINGS.forgot.intro} />
      <ForgotPasswordForm
        supabase={supabase}
        captcha={captcha}
        deployment={deployment}
        className="max-w-none"
      />
      <Link href="/login" className={`block text-center text-sm ${screenLinkClass}`}>
        {STRINGS.links.backToLogin}
      </Link>
    </div>
  )
}
