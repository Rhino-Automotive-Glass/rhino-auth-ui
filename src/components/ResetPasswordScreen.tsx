'use client'

import Link from 'next/link'
import type { SupabaseClient } from '@supabase/supabase-js'
import { MIN_PASSWORD_LENGTH } from '../lib/auth-routes'
import { navigateTo } from '../lib/navigation'
import { STRINGS } from '../lib/strings'
import { UpdatePasswordForm } from './UpdatePasswordForm'
import { ScreenHeading, screenLinkClass } from './screen-parts'

export interface ResetPasswordScreenProps {
  supabase: SupabaseClient
  /** Default `MIN_PASSWORD_LENGTH`. */
  minLength?: number
  /** Default: a full-page navigation to `/`. */
  onSuccess?: () => void
}

function goHome() {
  navigateTo('/')
}

/**
 * The whole `/reset-password` screen, in Spanish: the second half of a
 * recovery or invite link. Without a recovery session the form explains the
 * link is no longer valid, and the links stay visible.
 */
export function ResetPasswordScreen({
  supabase,
  minLength = MIN_PASSWORD_LENGTH,
  onSuccess = goHome,
}: ResetPasswordScreenProps) {
  return (
    <div className="space-y-6">
      <ScreenHeading title={STRINGS.reset.heading} />
      <UpdatePasswordForm
        supabase={supabase}
        minLength={minLength}
        onSuccess={onSuccess}
        className="max-w-none"
      />
      <div className="flex flex-col items-center gap-2 text-sm">
        <Link href="/forgot-password" className={screenLinkClass}>
          {STRINGS.links.requestNewLink}
        </Link>
        <Link href="/login" className={screenLinkClass}>
          {STRINGS.links.backToLogin}
        </Link>
      </div>
    </div>
  )
}
