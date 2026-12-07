'use client'

import { Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { authCallbackErrorMessage } from '../lib/callback-errors'
import { FormError } from './ui'

function CallbackErrorMessage() {
  const code = useSearchParams().get('error')
  return code ? <FormError message={authCallbackErrorMessage(code)} /> : null
}

/**
 * Shows why an email link failed, on the login page that the auth callback
 * redirects to as `/login?error=<code>`. Renders only the fixed message for
 * the code, never the query value itself. Carries its own Suspense boundary,
 * which `useSearchParams` needs for the page to build.
 */
export function AuthCallbackError() {
  return (
    <Suspense fallback={null}>
      <CallbackErrorMessage />
    </Suspense>
  )
}
