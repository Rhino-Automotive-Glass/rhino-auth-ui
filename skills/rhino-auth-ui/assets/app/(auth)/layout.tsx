import { AuthLayout } from '@rhino-automotive-glass/auth-ui'

// One AuthLayout for every auth page, so titles and background never drift.
// The image must exist in public/. Title and subtitle: the app's row in
// SKILL.md's App names table (the subtitle is Spanish).
export default function AuthRootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <AuthLayout
      backgroundImage="/parabrisas-medallones-van-camioneta-autobuses.webp"
      backgroundAlt="Rhino Automotive Glass"
      title="Rhino App Name"
      subtitle="Descripción de la app en español (see SKILL.md, App names)"
    >
      {children}
    </AuthLayout>
  )
}
