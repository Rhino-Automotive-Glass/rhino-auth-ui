'use client'

import { notFound } from 'next/navigation'
import { SignupScreen } from '@rhino-automotive-glass/auth-ui'
import { createClient } from '@/app/lib/supabase/client'
import { SIGNUP_ENABLED } from '@/app/lib/auth/constants'

// Rhino apps are invite-only: /signup is not found while SIGNUP_ENABLED is
// false. The Supabase project's sign-ups setting must be on as well to reopen.
export default function SignupPage() {
  if (!SIGNUP_ENABLED) notFound()
  return <SignupScreen supabase={createClient()} />
}
