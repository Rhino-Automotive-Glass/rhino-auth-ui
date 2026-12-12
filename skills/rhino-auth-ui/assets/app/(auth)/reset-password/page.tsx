'use client'

import { ResetPasswordScreen } from '@rhino-automotive-glass/auth-ui'
import { createClient } from '@/app/lib/supabase/client'

// Second half of a recovery or invite link. After the update the screen goes
// to / with a full-page navigation.
export default function ResetPasswordPage() {
  return <ResetPasswordScreen supabase={createClient()} />
}
