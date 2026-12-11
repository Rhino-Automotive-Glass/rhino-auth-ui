'use client'

// Optional: password change for signed-in users. Put it wherever the app keeps
// account settings, behind sign-in. Not in the (auth) group: AuthLayout is for
// signed-out pages. The form is Spanish (lang="es"), so the heading is too.
import { ChangePasswordForm } from '@rhino-automotive-glass/auth-ui'
import { createClient } from '@/app/lib/supabase/client'
import { MIN_PASSWORD_LENGTH } from '@/app/lib/auth/constants'

export default function ChangePasswordPage() {
  const supabase = createClient()

  return (
    <div lang="es" className="mx-auto max-w-sm space-y-6 py-10">
      <h1 className="text-2xl font-bold text-slate-900">Cambiar contraseña</h1>
      <ChangePasswordForm supabase={supabase} minLength={MIN_PASSWORD_LENGTH} />
    </div>
  )
}
