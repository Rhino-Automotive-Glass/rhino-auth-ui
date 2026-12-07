// Reference proxy for a Rhino app whose pages all require sign-in.
// Next 16: proxy.ts exporting `proxy`. Next 14/15: middleware.ts exporting
// `middleware`, same body.
//
// App already has a proxy with its own logic (CORS, API auth, roles)? Keep it
// and call updateAuthSession + getAuthRedirect from the package where its
// session refresh and page redirects were; see the package README, "Proxy".

import { createAuthProxy } from '@rhino-automotive-glass/auth-ui/server'

export const proxy = createAuthProxy({
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL!,
  // The app's existing public key variable (anon or publishable).
  supabaseKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  // Only part of the app needs sign-in? e.g.
  // isProtected: (path) => path.startsWith('/admin'),
})

export const config = {
  // Next.js reads this statically, so it stays in the app.
  // Static images excluded: the AuthLayout background must load signed out.
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico)$).*)',
  ],
}
