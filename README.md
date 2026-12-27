# @rhino-automotive-glass/auth-ui

Shared Supabase email-and-password authentication for Rhino Automotive Glass Next.js App Router projects: the forms, the email-link callback and the proxy (middleware) session and redirect logic.

- `@rhino-automotive-glass/auth-ui` (client): complete Spanish screens `LoginScreen`, `ForgotPasswordScreen`, `ResetPasswordScreen` and `SignupScreen`; `AuthLayout`; the forms they are built from (`LoginForm`, `SignupForm`, `ForgotPasswordForm`, `UpdatePasswordForm`, `ChangePasswordForm`); `AuthCallbackError`.
- `@rhino-automotive-glass/auth-ui/server`: `createAuthCallbackHandler`, `createAuthProxy`, `updateAuthSession`, `getAuthRedirect`.

Consuming apps own their route files, Supabase client factories, email templates and authorization (roles, permissions). The login screens' text is the package's, in Spanish.

## Language

Every string the package shows is Spanish (informal "tú"), defined in `src/lib/strings.ts`: labels, buttons, notices, callback messages and password checks. Supabase errors are translated by `error.code`; a code the package doesn't know shows a generic Spanish message, never Supabase's English text, and a network failure shows the connection message. `AuthLayout` and `ChangePasswordForm` set `lang="es"`, so screen readers use Spanish even in an app whose `<html lang>` is `en`.

## Screens

Each auth route renders one screen inside the app's `AuthLayout`, and nothing else:

```tsx
// app/(auth)/login/page.tsx
'use client'

import { LoginScreen } from '@rhino-automotive-glass/auth-ui'
import { createClient } from '@/lib/supabase-browser'
import { SIGNUP_ENABLED } from '@/lib/auth/constants'

export default function LoginPage() {
  return <LoginScreen supabase={createClient()} signupEnabled={SIGNUP_ENABLED} />
}
```

| Screen | Props | Shows |
| --- | --- | --- |
| `LoginScreen` | `supabase`, `redirectTo` (`"/"`), `signupEnabled` (`false`), `captcha?` | heading, `AuthCallbackError`, `LoginForm`, the forgot-password link, then the signup link or the invitation notice |
| `ForgotPasswordScreen` | `supabase`, `captcha?` | heading and intro, `ForgotPasswordForm`, link back to `/login` |
| `ResetPasswordScreen` | `supabase`, `minLength` (`MIN_PASSWORD_LENGTH`), `onSuccess?` (full-page navigation to `/`) | heading, `UpdatePasswordForm`, links to `/forgot-password` and `/login` |
| `SignupScreen` | `supabase`, `minLength` (`MIN_PASSWORD_LENGTH`), `captcha?` | heading and intro, `SignupForm`, link back to `/login`; render it only while signup is open |

The sections under Pages describe the forms the screens are built from. Render a form directly only where no screen fits, such as `ChangePasswordForm` on an account page.

## Requirements

- Next.js 14 or newer
- React 18 or 19
- Tailwind CSS 4
- `@supabase/supabase-js` 2.93 or newer
- `@supabase/ssr` 0.8 or newer, for the app's own clients and for the `/server` entry
- A production SMTP provider for signup confirmation and password recovery emails

Never expose a Supabase secret or `service_role` key in browser code. Use a publishable key, or a legacy `anon` key when migrating an existing project.

## Install

Configure GitHub Packages in the consuming app's `.npmrc`:

```ini
@rhino-automotive-glass:registry=https://npm.pkg.github.com
```

Authenticate with a GitHub token that has `read:packages`, then install:

```bash
npm install @rhino-automotive-glass/auth-ui
```

Import Tailwind and the package source registration in `app/globals.css`:

```css
@import "tailwindcss";
@import "@rhino-automotive-glass/auth-ui/styles.css";
```

Without the second import, Tailwind does not scan package components and their utility classes are omitted.

## Architecture

Package responsibilities:

- Auth forms with loading, error and success states, CAPTCHA support and resending of confirmation emails.
- Deployment-aware email redirect URLs (`${origin}/auth/callback`).
- The `/auth/callback` route handler: verifies email links, routes recovery and invite links to the set-password page, and sends failures to `/login?error=<code>`.
- The proxy's session refresh and page-redirect decision.
- The session cookie's scope: shared by every app under `app.rhinoautoglass.mx`, host-only elsewhere (see Shared session).
- Since 0.10.0, optional per-installation settings (`AuthDeployment`) that fix the session cookie's name and scope, the email links and the hosts each app answers on (see Deployments).

Consuming app responsibilities:

- Create browser and server Supabase clients.
- Provide `/login`, `/signup`, `/forgot-password`, `/reset-password` and `/auth/callback` routes, using the package.
- Configure Supabase redirect URLs, email templates, password policy, CAPTCHA and SMTP.
- Authorization: roles, permissions, and what a signed-in user without a role may do.

## Supabase clients

Create a browser client in `lib/supabase-browser.ts`:

```ts
import { createBrowserClient } from '@supabase/ssr'
import { getAuthCookieOptions } from '@rhino-automotive-glass/auth-ui'

export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      // window is missing while a client component renders on the server.
      cookieOptions: getAuthCookieOptions(
        typeof window === 'undefined' ? undefined : window.location.hostname,
      ),
    },
  )
}
```

And a server client in `lib/supabase-server.ts`, importing the helper from `/server`:

```ts
import { createServerClient } from '@supabase/ssr'
import { cookies, headers } from 'next/headers'
import { getAuthCookieOptions } from '@rhino-automotive-glass/auth-ui/server'

export async function createClient() {
  const cookieStore = await cookies()
  const host = (await headers()).get('host')

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookieOptions: getAuthCookieOptions(host),
      cookies: {
        getAll() {
          return cookieStore.getAll()
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options),
            )
          } catch {
            // A server component cannot set cookies; the proxy refreshes the session.
          }
        },
      },
    },
  )
}
```

Every other `createServerClient` or `createBrowserClient` in the app that uses the session cookie (a sign-out route, for example) passes the same `cookieOptions`. A client created only with a Bearer token needs none.

Use the same variable names in every Vercel environment. Vercel preview deployments need their own environment values.

## Shared session

Since 0.8.0, the Rhino apps share one sign-in in production. They are served from one zone: Rhino Access at `app.rhinoautoglass.mx`, each other app at `<name>.app.rhinoautoglass.mx`. On those hosts `getAuthCookieOptions(host)` returns `{ domain: 'app.rhinoautoglass.mx' }` (`AUTH_COOKIE_DOMAIN`), so the Supabase session cookie covers every app:

- Signing in to one app signs you in to all of them.
- Signing out of one app signs you out of all of them.

The public site (`rhinoautoglass.mx`, `www`) is outside the zone and never receives the cookie.

On every other host it returns `{}` and the cookie stays host-only, exactly as before. That covers `*.vercel.app`, preview deployments and localhost. A browser rejects a cookie whose domain does not match the page, so the domain must never be set there.

The proxy applies the options itself. The app's browser and server clients must pass them too (see Supabase clients). One client without them writes a host-only cookie on a zone host, which sits beside the shared one under the same name and confuses sign-in and sign-out. For the same reason, every app ships 0.8.0 with its clients updated before its zone domain goes live, so the first cookie written on the new host is already the shared one.

All apps share one Supabase project and the default cookie name (`sb-<project-ref>-auth-token`), so they read the same session. Never set a custom `cookieOptions.name` or `storageKey` in one app.

## Deployments

0.10.0 adds an optional `AuthDeployment`: the settings of one installation (a customer's Access, and Stock when it has one). Without it, every function behaves exactly as in 0.9.x, which is what the Rhino apps keep using. With it:

- The session cookie gets a name of the installation's own, and a scope chosen in the settings rather than from the request host.
- Email links (signup, recovery, resend, invites) go to the configured site, never to the page's or request's origin.
- The proxy and the callback answer `400` to any host other than the configured site, before reading cookies or exchanging a code.
- Post-login destinations stay on the site; another app of the same installation only with `allowAppRedirect`.

```ts
// lib/auth/deployment.ts: one module, imported by the proxy, route handlers and client components.
import { authDeploymentFromEnv } from '@rhino-automotive-glass/auth-ui/deployment'

// Literal process.env references: Next.js inlines NEXT_PUBLIC_ values at build time.
export const deployment = authDeploymentFromEnv({
  NEXT_PUBLIC_CUSTOMER_ID: process.env.NEXT_PUBLIC_CUSTOMER_ID,
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
  NEXT_PUBLIC_ACCESS_URL: process.env.NEXT_PUBLIC_ACCESS_URL,
  NEXT_PUBLIC_STOCK_URL: process.env.NEXT_PUBLIC_STOCK_URL,
  NEXT_PUBLIC_AUTH_COOKIE_MODE: process.env.NEXT_PUBLIC_AUTH_COOKIE_MODE,
  NEXT_PUBLIC_AUTH_COOKIE_DOMAIN: process.env.NEXT_PUBLIC_AUTH_COOKIE_DOMAIN,
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
})
```

Then pass `deployment` everywhere the package takes it: `getAuthCookieOptions(host, deployment)` in both Supabase clients, `createAuthProxy({ …, deployment })` or `updateAuthSession(request, { …, deployment })` with `getAuthRedirect`, `createAuthCallbackHandler({ createClient, deployment })`, and the `deployment` prop of the forms and screens. Server code that sends its own auth emails uses `getAuthCallbackUrl(deployment)` (or `getAuthCallbackUrl(deployment, { origin })` for another app of the installation).

| Setting | Variable | Rule |
| --- | --- | --- |
| `customerId` | `NEXT_PUBLIC_CUSTOMER_ID` | Lowercase slug, 3–40 characters |
| `siteOrigin` | `NEXT_PUBLIC_SITE_URL` | This app's origin; must equal the Access or Stock URL |
| `appOrigins` | `NEXT_PUBLIC_ACCESS_URL`, `NEXT_PUBLIC_STOCK_URL` (only with Stock) | Exact origins: https, no path, query, fragment or credentials. `http://localhost` and `http://*.localhost` only for local tests |
| `cookieMode` | `NEXT_PUBLIC_AUTH_COOKIE_MODE` | `host-only` (the default) or `shared` |
| — | `NEXT_PUBLIC_SUPABASE_URL` | Optional; checked when given: the project's origin only (no path, query, fragment or credentials). Hosted apps need a hosted https project, local test apps a loopback one |
| `cookieDomain` | `NEXT_PUBLIC_AUTH_COOKIE_DOMAIN` | Only with `shared`: a dedicated subdomain containing every app origin; never a hosting suffix such as `vercel.app`, an apex domain or the Rhino domain |

Missing or invalid settings throw `AuthDeploymentError` naming the variable, never its value; there is no fallback. `NEXT_PUBLIC_AUTH_COOKIE_MODE=rhino-legacy` with `NEXT_PUBLIC_CUSTOMER_ID=rhino` returns `undefined`, the explicit choice of 0.9.x behavior.

Session cookie: `sb-<customerId>-<site hash>-auth-token` in host-only mode, so each app of each installation has its own even when several run on `localhost` ports, which share cookies; `sb-<customerId>-auth-token` with the configured domain in shared mode. The set-password cookie is per app and always host-only. Changing the mode changes the name: users sign in once more, and old cookies are left to expire, never deleted.

The full contract, with examples and the configuration of each installation shape, is in `docs/phase-2-auth-contract.md` in this repository.

## Pages

### Login

```tsx
'use client'

import { AuthCallbackError, LoginForm } from '@rhino-automotive-glass/auth-ui'
import { createClient } from '@/lib/supabase-browser'

export default function LoginPage() {
  const supabase = createClient()

  return (
    <>
      <AuthCallbackError />
      <LoginForm supabase={supabase} redirectTo="/dashboard" />
    </>
  )
}
```

Successful login performs a full-page navigation to `redirectTo`. Pass `onSuccess` when the app needs custom navigation instead.

Only same-origin destinations are followed. Another origin, `//host`, or a `javascript:` URL falls back to `/`, so passing a `?next=` query value through is safe.

Put `<AuthCallbackError />` above the form. When `/auth/callback` sends a failed email link to `/login?error=<code>`, it shows the fixed message for that code, never the query value itself: anyone can craft a `/login?error=…` link. It brings its own Suspense boundary for `useSearchParams`.

When Supabase answers `email_not_confirmed`, the form explains it and offers **Reenviar correo de confirmación**, which calls `supabase.auth.resend({ type: 'signup' })` with the callback URL.

### Signup

```tsx
'use client'

import { SignupForm } from '@rhino-automotive-glass/auth-ui'
import { createClient } from '@/lib/supabase-browser'

export default function SignupPage() {
  const supabase = createClient()

  return <SignupForm supabase={supabase} minLength={6} />
}
```

`SignupForm` detects whether Supabase returned an active session. Projects with Confirm Email enabled show confirmation instructions and a **Reenviar correo de confirmación** button; projects with it disabled show an immediately ready account.

### Forgot password

```tsx
'use client'

import { ForgotPasswordForm } from '@rhino-automotive-glass/auth-ui'
import { createClient } from '@/lib/supabase-browser'

export default function ForgotPasswordPage() {
  const supabase = createClient()

  return <ForgotPasswordForm supabase={supabase} />
}
```

The reset email links to `${origin}/auth/callback`. The callback verifies the token, stores the recovery session in cookies, and sends `type=recovery` links to `/reset-password`, which renders `UpdatePasswordForm`. A `?code=` link from Supabase's default `{{ .ConfirmationURL }}` template goes there too: supabase-js reports a code that came from a password reset as `redirectType: 'recovery'` (since 0.9.2).

`resetPath` is deprecated and, since 0.9.2, not needed even with Supabase's default `{{ .ConfirmationURL }}` template (PKCE code links): the callback recognises a recovery code itself. It adds `?next=<resetPath>` to the callback URL. Do not pass it with token-hash templates (`{{ .RedirectTo }}?token_hash=…`): the template appends its own `?`, the link ends up with two query strings, and recovery fails. The Rhino apps share token-hash templates, so they never pass it.

### Update password

```tsx
'use client'

import { UpdatePasswordForm } from '@rhino-automotive-glass/auth-ui'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase-browser'

export default function ResetPasswordPage() {
  const supabase = createClient()
  const router = useRouter()

  return (
    <UpdatePasswordForm
      supabase={supabase}
      minLength={6}
      onSuccess={() => router.replace('/dashboard')}
    />
  )
}
```

`UpdatePasswordForm` checks for a session before showing the form. Expired, consumed, or cross-browser recovery links display an invalid-link state. It sets the password without asking for the current one, so the proxy lets signed-in users reach `/reset-password` only from a recovery or invite link (see Proxy).

Use the same `minLength` for signup, password update and password change. It must be at least the Supabase project's configured minimum. `MIN_PASSWORD_LENGTH` (6) is the default and matches the shared Rhino project's minimum.

### Change password (signed-in users)

`UpdatePasswordForm` finishes the email reset flow, and its messages talk about reset links. For a signed-in user changing their password, such as on an account settings page, use `ChangePasswordForm`:

```tsx
'use client'

import { ChangePasswordForm } from '@rhino-automotive-glass/auth-ui'
import { createClient } from '@/lib/supabase-browser'

export default function AccountPasswordPage() {
  const supabase = createClient()

  return <ChangePasswordForm supabase={supabase} minLength={6} />
}
```

On submit, the form does three things:

1. **Checks the current password itself.** It signs in with the signed-in user's email (or phone) and the current password. If that fails, nothing changes; a wrong password shows "Your current password is incorrect."
2. **Sets the new password** with `updateUser`.
3. **Sends the current password along** as `current_password`, so Supabase's own check applies too when the project has it on (Dashboard → Authentication → Sign In / Providers → Email → **Require current password when changing password**; `auth.email.require_current_password` in the CLI config).

Supabase's own check is skipped for sessions that started from an email link (signup confirmation, magic link, recovery): in such a session it accepts a wrong current password (seen on the hosted project in auth-ui 0.7.1). The form's sign-in closes that gap for this form. It is a check in the browser, not a security boundary: whoever already holds the session can call Supabase Auth directly without it.

The other in-app way to set a password, `/reset-password`, asks for no current password. Since 0.7.3 the proxy opens it to a signed-in user only right after a recovery or invite link (see Proxy), so a session from anything else cannot use it either.

Side effects:

- The sign-in replaces the browser's session with a fresh password session for the same user.
- Supabase signs out the user's other sessions when the password changes.
- In an account with MFA, the new session has to step up again.
- An account that has never set a password has to use the email reset flow instead.

The email reset flow (`UpdatePasswordForm`) is separate and does not ask for the current password.

Errors are shown as follows:

| Case | Message shown |
| --- | --- |
| Wrong current password (from the sign-in, or Supabase's `current_password_invalid`; older servers say `current_password_mismatch`) | "Your current password is incorrect." |
| `current_password_required` | "Enter your current password." |
| `reauthentication_needed` (the project's secure password change setting, after 24 hours without signing in) | Asks the user to sign out and sign in again |
| Expired session | "Your session has expired…" |
| Any other error | Supabase's own text |

With CAPTCHA protection on, pass `captcha` (see CAPTCHA), because the check is a sign-in.

Put the page behind the app's sign-in protection. Without a session, the form only reports that the session has expired.

## Auth callback

`app/auth/callback/route.ts`, with the app's own server client factory (the one that uses `cookies()` from `next/headers`):

```ts
import { createAuthCallbackHandler } from '@rhino-automotive-glass/auth-ui/server'
import { createClient } from '@/lib/supabase/server'

export const GET = createAuthCallbackHandler({ createClient })
```

It handles:

| Link | Result |
| --- | --- |
| `?token_hash=…&type=recovery` or `type=invite` | `verifyOtp`, then `/reset-password` to choose a password, with the set-password cookie (see Proxy). `next` cannot skip this: an invited user has no password yet |
| `?token_hash=…&type=signup` (or `email`, `magiclink`, `email_change`) | `verifyOtp`, then the same-origin `next` parameter, or `/` |
| `?code=…` (PKCE) | `exchangeCodeForSession`. A code from a password reset (`redirectType: 'recovery'`) goes to `/reset-password` with the set-password cookie, and `next` cannot skip it; any other code goes to `next` or `/` |
| `?error=…` from Supabase, a rejected token or code, an unknown type | `/login?error=link_invalid` |
| No token or code | `/login?error=link_incomplete` |

`next` goes through the URL parser and must stay on the same origin, so `//host`, `/\host`, `/%09/host` and `javascript:` fall back to `/`. Since 0.10.0 the path is parsed again after normalization, so dot segments such as `/.//host` and `/%2e//host`, which became `//host` and left the origin in 0.9.x, fall back to `/` too. Failures are logged with `console.error` without the token; pass `onError` to log elsewhere. `loginPath` and `resetPasswordPath` change the two destinations.

Server code that sends auth emails itself, such as admin invites with `auth.admin.inviteUserByEmail`, passes ``redirectTo: `${origin}/auth/callback` `` too, so invited users land on the set-password page of the app that invited them. With a deployment, use `getAuthCallbackUrl(deployment)` instead of the request's origin.

With `deployment`, the handler also answers `400` (`onError` reason `wrong_host`) to a request for any host other than the site, refuses links that repeat `token_hash`, `type`, `code` or `next` (`link_invalid`, reason `ambiguous_link`), builds every destination on the site origin, and sends `Cache-Control: private, no-store`.

## Proxy

A Rhino proxy refreshes the Supabase session on every request and decides page redirects by route class:

| Class | Paths | Signed out | Signed in |
| --- | --- | --- | --- |
| Guest-only | `/login`, `/signup`, `/forgot-password` | allowed | sent to `/` |
| Open | `/auth/*` | allowed | allowed |
| Set password | `/reset-password` | allowed (the form reports an invalid link) | allowed for 30 minutes after a recovery or invite link, for the user it signed in; otherwise sent to `/` |
| Protected | everything else (or what `isProtected` selects) | sent to `/login` | allowed |

An app whose proxy only does auth (`proxy.ts` on Next.js 16, `middleware.ts` exporting `middleware` before that):

```ts
import { createAuthProxy } from '@rhino-automotive-glass/auth-ui/server'

export const proxy = createAuthProxy({
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL!,
  supabaseKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
})

// Next.js reads `config` statically, so it stays in the app.
// Static images are excluded: the AuthLayout background must load signed out.
export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico)$).*)',
  ],
}
```

An app with its own proxy logic (CORS, API tokens, roles) keeps it and uses the two parts:

```ts
import { getAuthRedirect, updateAuthSession } from '@rhino-automotive-glass/auth-ui/server'
import type { NextRequest } from 'next/server'

export async function proxy(request: NextRequest) {
  // …the app's own handling that must run first (CORS, OPTIONS, /api/*)…

  const session = await updateAuthSession(request, {
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL!,
    supabaseKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  })

  const redirect = getAuthRedirect(request, session, {
    // Only /admin needs a session in this app.
    isProtected: (path) => path.startsWith('/admin'),
  })
  if (redirect) return redirect

  // session.claims.sub is the user ID, for role checks.
  return session.response
}
```

`updateAuthSession` calls `supabase.auth.getClaims()`, which verifies the JWT locally when the project uses asymmetric signing keys. Refreshed cookies go on `session.response`, and redirects carry them. Cookies from a refresh token the server no longer knows (`refresh_token_not_found`) are cleared, so the user is plainly signed out. Both the refreshed cookies and the clearing use `getAuthCookieOptions(request.nextUrl.hostname)`, so on a zone host they carry the shared domain (see Shared session). Redirects are sent with `Cache-Control: private, no-store`.

`/reset-password` sets a password without asking for the current one, so a signed-in user may open it only while the `rhino-auth-set-password` cookie names them. `createAuthCallbackHandler` sets that cookie (httpOnly, 30 minutes) after a recovery or invite link, for the user the link signed in. An app that uses `getAuthRedirect` or `createAuthProxy` therefore needs the package callback too; with a hand-written one, recovery and invite links bounce to `/`.

With `deployment`, `updateAuthSession` checks the `Host` header (the request URL when there is none) against the site before reading any cookie. Another host gets a `400` response, `session.rejected` is `true` and `session.claims` is `null`; `getAuthRedirect` returns that response. Cookies are read and written under the deployment's name and scope, the set-password cookie is the app's own, and a stale set-password cookie is deleted after sign-out or when another user signs in.

Options: `isProtected`, `guestOnlyPaths`, `loginPath`, `homePath`, `deployment`. `getAuthRedirectPath(pathname, signedIn, options, canSetPassword)` is the same decision as a pure function; `canSetPassword` is what `getAuthRedirect` reads from the cookie.

Import server helpers and constants from `/server` in route handlers and proxies. The main entry is a client module: a server component importing a value from it gets a client reference, not the value.

## CAPTCHA

When the Supabase project has CAPTCHA protection on (Authentication → Attack Protection), every sign-in, signup, password recovery and confirmation resend must carry a token. `LoginForm`, `SignupForm`, `ForgotPasswordForm` and `ChangePasswordForm` (its current-password check is a sign-in) take a `captcha` prop; bring the widget that matches the project's provider (hCaptcha or Cloudflare Turnstile):

```tsx
'use client'

import { useRef, useState } from 'react'
import HCaptcha from '@hcaptcha/react-hcaptcha'
import { LoginForm } from '@rhino-automotive-glass/auth-ui'
import { createClient } from '@/lib/supabase-browser'

export default function LoginPage() {
  const supabase = createClient()
  const captchaRef = useRef<HCaptcha>(null)
  const [token, setToken] = useState<string | null>(null)

  return (
    <LoginForm
      supabase={supabase}
      redirectTo="/"
      captcha={{
        token,
        widget: (
          <HCaptcha
            ref={captchaRef}
            sitekey={process.env.NEXT_PUBLIC_HCAPTCHA_SITE_KEY!}
            onVerify={setToken}
          />
        ),
        // Supabase accepts each token once: get a new one after every attempt.
        onUsed: () => {
          captchaRef.current?.resetCaptcha()
          setToken(null)
        },
      }}
    />
  )
}
```

With `captcha` set, the form refuses to submit until `token` is set. Without it, requests are unchanged.

The Rhino apps share one Supabase project, so turning CAPTCHA protection on applies to all of them at once. Ship the `captcha` prop in every app's login, signup, forgot-password and change-password pages first, then enable it.

## Email templates

Link each template to the callback with a token hash, for example:

```text
{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=email
```

For Reset Password, use:

```text
{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery
```

`{{ .RedirectTo }}` is the callback URL the form sent, so each link returns to the app that sent it. Unlike a PKCE code, a token hash also works when the link is opened in a different browser from the one that requested it. Omit `resetPath` with these templates; the callback routes `type=recovery` to `/reset-password`.

Templates that use `{{ .SiteURL }}` send every app's users to the one app at the Site URL.

## Vercel and Supabase configuration

Add every trusted deployment pattern under Supabase Authentication → URL Configuration → Redirect URLs:

```text
https://your-production-domain.com/**
https://*-your-vercel-team.vercel.app/**
http://localhost:3000/**
```

Prefer exact production domains. Scope preview wildcards to your Vercel team or project.

Configure custom SMTP before production. Supabase's default sender is rate-limited, best-effort, and restricted to authorized team addresses.

## AuthLayout

```tsx
import { AuthLayout } from '@rhino-automotive-glass/auth-ui'

export default function AuthRootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <AuthLayout
      backgroundImage="/auth-background.webp"
      backgroundAlt="Company background"
      title="My App"
      subtitle="Secure account access"
    >
      {children}
    </AuthLayout>
  )
}
```

The image must exist in the consuming app's `public` directory.

## API

```ts
import {
  AuthLayout,
  LoginForm,
  SignupForm,
  ForgotPasswordForm,
  UpdatePasswordForm,
  ChangePasswordForm,
  AuthCallbackError,
  // Complete Spanish screens:
  LoginScreen,
  ForgotPasswordScreen,
  ResetPasswordScreen,
  SignupScreen,
  // Plain values for client pages:
  AUTH_PATHS,
  AUTH_CALLBACK_ERRORS,
  MIN_PASSWORD_LENGTH,
  authCallbackErrorMessage,
  // For the browser client:
  AUTH_COOKIE_DOMAIN,
  getAuthCookieOptions,
  // Deployments (0.10.0):
  AuthDeploymentError,
  RHINO_LEGACY_COOKIE_MODE,
  authDeploymentFromEnv,
  createAuthDeployment,
  getAuthCallbackUrl,
  isDeploymentHost,
  resolveAuthRedirect,
} from '@rhino-automotive-glass/auth-ui'

import type {
  AuthLayoutProps,
  AuthFormProps,
  SignupFormProps,
  ForgotPasswordFormProps,
  UpdatePasswordFormProps,
  ChangePasswordFormProps,
  LoginScreenProps,
  ForgotPasswordScreenProps,
  ResetPasswordScreenProps,
  SignupScreenProps,
  CaptchaConfig,
  LoginFormProps,
  AuthCookieMode,
  AuthCookieOptions,
  AuthDeployment,
  AuthDeploymentEnv,
  ResolveAuthRedirectOptions,
} from '@rhino-automotive-glass/auth-ui'

import {
  createAuthCallbackHandler,
  createAuthProxy,
  updateAuthSession,
  getAuthRedirect,
  getAuthRedirectPath,
  isOpenAuthPath,
  safeRedirectPath,
  AUTH_PATHS,
  AUTH_CALLBACK_ERRORS,
  GUEST_ONLY_PATHS,
  MIN_PASSWORD_LENGTH,
  authCallbackErrorMessage,
  // For the server client:
  AUTH_COOKIE_DOMAIN,
  getAuthCookieOptions,
  // Deployments (0.10.0), same names as the main entry:
  AuthDeploymentError,
  RHINO_LEGACY_COOKIE_MODE,
  authDeploymentFromEnv,
  createAuthDeployment,
  getAuthCallbackUrl,
  isDeploymentHost,
  resolveAuthRedirect,
} from '@rhino-automotive-glass/auth-ui/server'

// Neutral entry (0.10.0): no React, no Next.js, no 'use client'. For a module
// shared by server and client code, and for next.config.ts.
import {
  authDeploymentFromEnv,
  createAuthDeployment,
  getAuthCallbackUrl,
  getAuthCookieOptions,
  isDeploymentHost,
  resolveAuthRedirect,
  safeRedirectPath,
  AuthDeploymentError,
  RHINO_LEGACY_COOKIE_MODE,
  AUTH_COOKIE_DOMAIN,
  AUTH_PATHS,
} from '@rhino-automotive-glass/auth-ui/deployment'
```

Common form props:

| Prop | Type | Description |
| --- | --- | --- |
| `supabase` | `SupabaseClient` | Required browser client |
| `redirectTo` | `string` | Login destination or explicit email callback URL, depending on form |
| `onSuccess` | `() => void` | Called after successful Supabase operation |
| `className` | `string` | Extra wrapper classes |
| `captcha` | `CaptchaConfig` | `{ token, widget?, onUsed? }`; login, signup, forgot-password and change-password forms |
| `deployment` | `AuthDeployment` | Since 0.10.0; login, signup and forgot-password forms and screens. Email links use the configured site; an explicit `redirectTo` outside the installation shows an error and sends nothing |

Form-specific behavior:

| Component | Prop/default | Behavior |
| --- | --- | --- |
| `LoginForm` | `redirectTo="/"` | Same-origin destination after login when `onSuccess` is absent |
| `LoginForm` | `allowAppRedirect` optional, with `deployment` | Also follows an absolute `redirectTo` on another app origin of the installation |
| `SignupForm` | `minLength={MIN_PASSWORD_LENGTH}` (6) | Client password floor; email callback defaults to `${origin}/auth/callback` |
| `ForgotPasswordForm` | `resetPath` optional, deprecated | Adds `?next=` for `{{ .ConfirmationURL }}` templates only; breaks token-hash templates |
| `ForgotPasswordForm` | `redirectTo` optional | Overrides complete recovery email callback URL |
| `UpdatePasswordForm` | `minLength={MIN_PASSWORD_LENGTH}` (6) | Client password floor; recovery-link session required |
| `ChangePasswordForm` | `minLength={MIN_PASSWORD_LENGTH}` (6) | Client password floor; checks the current password with a sign-in, then sends it as `current_password` with the new one |

`UpdatePasswordForm` and `ChangePasswordForm` take `supabase`, `onSuccess`, `className` and `minLength`, not `redirectTo`. `ChangePasswordForm` also takes `captcha`.

Input IDs, for end-to-end tests: `login-email`, `login-password`, `signup-email`, `signup-password`, `signup-confirm-password`, `forgot-email`, `new-password`, `confirm-new-password`, `change-current-password`, `change-new-password`, `change-confirm-password`. Button names: "Iniciar sesión", "Crear cuenta", "Enviar enlace", "Actualizar contraseña", "Cambiar contraseña", "Reenviar correo de confirmación".

## Claude Code skill

`skills/rhino-auth-ui/` is the Claude Code skill for integrating this package into Rhino apps. It contains:

- the standard every app follows;
- the shared Supabase project rules;
- a step-by-step integration and migration workflow, and the flows to verify;
- a pre-check script;
- the page, callback and proxy files it copies into apps (`assets/`).

### Install

The skill is used from the app repos, so install it as a personal skill, linked to this checkout:

```bash
ln -s ~/dev/rhino-auth-ui/skills/rhino-auth-ui ~/.claude/skills/rhino-auth-ui
```

Run `/reload-skills`, or start a new session, if an open session does not list it.

### Use

Open Claude Code in an **app** repo, such as `~/dev/rhino-plan`, not here. Then either:

- describe the task, and Claude loads the skill when it matches: "migrate this app to auth-ui 0.7.0", "add a change-password page", "reset links land in the wrong app", "users are stuck on Email not confirmed";
- or call it by name: `/rhino-auth-ui migrate this app to 0.7.0`.

Claude first runs the pre-check. It then surveys the app, installs the package and copies the assets. It updates the proxy and removes copied auth code, checks the Supabase dashboard without changing it, and verifies the flows. Its report says what passed and what you still need to do, such as Supabase settings or email flows it could not run.

### How it stays in sync

```text
~/.claude/skills/rhino-auth-ui  ──symlink──▶  ~/dev/rhino-auth-ui/skills/rhino-auth-ui/
                                               (files of the branch checked out here)
```

- There is no copy or build step. Claude reads `SKILL.md` and the assets from this checkout's working tree whenever it uses the skill, so uncommitted edits are live at once.
- It follows this **local checkout**, not GitHub. Skill changes merged on GitHub reach you only after `git pull` here.
- `npm run check:skill` (run in CI) typechecks the assets against the built package, so an asset that uses a renamed or removed export fails the pull request. It also syntax-checks the pre-check script. Nothing checks the text of `SKILL.md`: update it in the same pull request as the package change it describes.

### Which branch

Two repos are involved, on different branches:

| Repo | Branch | Why |
| --- | --- | --- |
| The app being changed | A new feature branch | The skill's work becomes a pull request in that app |
| This repo (`~/dev/rhino-auth-ui`) | `main`, pulled | Apps install the published package from GitHub Packages. The skill's instructions match it only when this checkout is on the `main` that was published |

The package code apps use changes only when a version bump is merged to `main` and published. The skill's instructions change whenever this checkout changes branch. If this checkout is on a feature branch, every Claude session on the machine, in every app, reads that branch's instructions, which may describe a version no app can install yet. If you check out a commit from before the skill was added to the repo, the symlink points to nothing and the skill disappears.

### Pre-check

Before it touches an app, the skill runs:

```bash
bash ~/.claude/skills/rhino-auth-ui/scripts/precheck.sh
```

| Check | Result |
| --- | --- |
| This checkout is on `main` | STOP otherwise |
| Not behind `origin/main` (it fetches first) | STOP otherwise |
| No local commits on `main` that are not on `origin/main` | STOP otherwise |
| The `package.json` version at `HEAD` is published (`npm view`; without a `read:packages` token, the publish workflow run for `HEAD`) | STOP otherwise |
| Uncommitted changes under `skills/` | WARN: they are live in the skill |

On a STOP, Claude reports the fix and waits. It does not switch branches or pull this checkout unless you ask. The one exception: you are deliberately testing an unreleased version, with an `npm pack` tarball.

### Changing the package

Keep this checkout on `main` for the skill, and do package work in a separate worktree:

1. `git -C ~/dev/rhino-auth-ui worktree add -b <branch> ../rhino-auth-ui-<branch> origin/main`, then `npm ci` in the worktree.
2. Change `src/`, bump the version in `package.json`, and update `skills/rhino-auth-ui/` in the same pull request.
3. To try the change in an app before release, install an `npm pack` tarball from the worktree. Open no app pull request against an unpublished version.
4. Merge. The publish workflow releases the version if it was bumped. Then `git -C ~/dev/rhino-auth-ui pull --ff-only`, and `git -C ~/dev/rhino-auth-ui worktree remove ../rhino-auth-ui-<branch>`.
5. Raise every app to the new version, each in its own branch and pull request. On `0.x` versions, `^0.7.0` allows only `0.7.x`, so apps do not pick up `0.8.0` on their own.

To develop the skill itself, you can work on a branch in the main checkout instead: you see your edits in app sessions immediately. Switch back to `main` when done; the pre-check stops the skill until you do.

## Verification and publishing

```bash
npm run typecheck
npm test
npm run build
npm run check:dist
npm run check:skill
npm pack --dry-run
```

`check:dist` loads the three entries through the `exports` map with `import` and `require`, checks that the client entry opens with `'use client'` and that the server entry does not (and imports no React), checks that the `/deployment` entry and every chunk it loads import no React, Next.js or Supabase and carry no `'use client'`, and checks the stylesheet and the type declarations.

Pull requests run these checks. Pushes to `main` run them again, then publish only when `package.json` has a version that is not in GitHub Packages yet. Bump the version to release, then follow the rest of [Changing the package](#changing-the-package).

Package access is restricted to Rhino Automotive Glass organization members and explicitly authorized users.
