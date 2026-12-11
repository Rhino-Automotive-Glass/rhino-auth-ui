'use client'

import { ForgotPasswordScreen } from '@rhino-automotive-glass/auth-ui'
import { createClient } from '@/app/lib/supabase/client'

// No redirectTo and no resetPath: the email link returns to this app's
// /auth/callback, which sends type=recovery to /reset-password.
export default function ForgotPasswordPage() {
  return <ForgotPasswordScreen supabase={createClient()} />
}
