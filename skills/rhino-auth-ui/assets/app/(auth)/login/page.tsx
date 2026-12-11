'use client'

import { LoginScreen } from '@rhino-automotive-glass/auth-ui'
import { createClient } from '@/app/lib/supabase/client'
import { SIGNUP_ENABLED } from '@/app/lib/auth/constants'

// The whole screen comes from the package, in Spanish: heading, callback
// error, form, links and the invitation notice. Write no text here.
export default function LoginPage() {
  return <LoginScreen supabase={createClient()} signupEnabled={SIGNUP_ENABLED} />
}
