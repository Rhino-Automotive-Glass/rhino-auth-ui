# @rhino-automotive-glass/auth-ui

Shared Supabase email-and-password authentication for Rhino Automotive Glass Next.js App Router projects: the forms, the email-link callback and the proxy (middleware) session and redirect logic.

- `@rhino-automotive-glass/auth-ui` (client): `AuthLayout`, `LoginForm`, `SignupForm`, `ForgotPasswordForm`, `UpdatePasswordForm`, `ChangePasswordForm`, `AuthCallbackError`.
- `@rhino-automotive-glass/auth-ui/server`: `createAuthCallbackHandler`, `createAuthProxy`, `updateAuthSession`, `getAuthRedirect`.

Consuming apps own their pages, Supabase client factories, email templates and authorization (roles, permissions).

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

Consuming app responsibilities:

- Create browser and server Supabase clients.
- Provide `/login`, `/signup`, `/forgot-password`, `/reset-password` and `/auth/callback` routes, using the package.
- Configure Supabase redirect URLs, email templates, password policy, CAPTCHA and SMTP.
- Authorization: roles, permissions, and what a signed-in user without a role may do.

## Supabase clients

Create a browser client in `lib/supabase-browser.ts`:

```ts
import { createBrowserClient } from '@supabase/ssr'

export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
  )
}
```

Use the same variable names in every Vercel environment. Vercel preview deployments need their own environment values.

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

When Supabase answers `email_not_confirmed`, the form explains it and offers **Resend confirmation email**, which calls `supabase.auth.resend({ type: 'signup' })` with the callback URL.

### Signup

```tsx
'use client'

import { SignupForm } from '@rhino-automotive-glass/auth-ui'
import { createClient } from '@/lib/supabase-browser'

export default function SignupPage() {
  const supabase = createClient()

  return <SignupForm supabase={supabase} minLength={8} />
}
```

`SignupForm` detects whether Supabase returned an active session. Projects with Confirm Email enabled show confirmation instructions and a **Resend confirmation email** button; projects with it disabled show an immediately ready account.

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

The reset email links to `${origin}/auth/callback`. The callback verifies the token, stores the recovery session in cookies, and sends `type=recovery` links to `/reset-password`, which renders `UpdatePasswordForm`.

`resetPath` is deprecated. It is only for projects whose Reset Password template still uses Supabase's default `{{ .ConfirmationURL }}` (PKCE code links). It adds `?next=<resetPath>` to the callback URL. Do not pass it with token-hash templates (`{{ .RedirectTo }}?token_hash=…`): the template appends its own `?`, the link ends up with two query strings, and recovery fails. The Rhino apps share token-hash templates, so they never pass it.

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
      minLength={8}
      onSuccess={() => router.replace('/dashboard')}
    />
  )
}
```

`UpdatePasswordForm` checks for a session before showing the form. Expired, consumed, or cross-browser recovery links display an invalid-link state.

Use the same `minLength` for signup, password update and password change. It must be at least the Supabase project's configured minimum.

### Change password (signed-in users)

`UpdatePasswordForm` finishes the email reset flow, and its messages talk about reset links. For a signed-in user changing their password, such as on an account settings page, use `ChangePasswordForm`:

```tsx
'use client'

import { ChangePasswordForm } from '@rhino-automotive-glass/auth-ui'
import { createClient } from '@/lib/supabase-browser'

export default function AccountPasswordPage() {
  const supabase = createClient()

  return <ChangePasswordForm supabase={supabase} minLength={8} />
}
```

It asks for the current password and sends it to Supabase as `current_password` with the new one. Supabase Auth checks it only when the project requires the current password on password updates (Dashboard → Authentication → Sign In / Providers → Email → **Require current password when changing password**; `auth.email.require_current_password` in the CLI config). Enable it, or the field is not verified. Recovery sessions are exempt, so the email reset flow keeps working.

Supabase error codes `current_password_invalid` (wrong current password; older servers say `current_password_mismatch`), `current_password_required` and `reauthentication_needed` (the project's secure password change setting, after 24 hours without signing in) and an expired session are shown as plain messages; other errors are shown as Supabase words them.

Put the page behind the app's sign-in protection. The form does not check for a session first.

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
| `?token_hash=…&type=recovery` or `type=invite` | `verifyOtp`, then `/reset-password` to choose a password. `next` cannot skip this: an invited user has no password yet |
| `?token_hash=…&type=signup` (or `email`, `magiclink`, `email_change`) | `verifyOtp`, then the same-origin `next` parameter, or `/` |
| `?code=…` (PKCE) | `exchangeCodeForSession`, then `next` or `/` |
| `?error=…` from Supabase, a rejected token or code, an unknown type | `/login?error=link_invalid` |
| No token or code | `/login?error=link_incomplete` |

`next` goes through the URL parser and must stay on the same origin, so `//host`, `/\host`, `/%09/host` and `javascript:` fall back to `/`. Failures are logged with `console.error` without the token; pass `onError` to log elsewhere. `loginPath` and `resetPasswordPath` change the two destinations.

Server code that sends auth emails itself, such as admin invites with `auth.admin.inviteUserByEmail`, passes ``redirectTo: `${origin}/auth/callback` `` too, so invited users land on the set-password page of the app that invited them.

## Proxy

A Rhino proxy refreshes the Supabase session on every request and decides page redirects by route class:

| Class | Paths | Signed out | Signed in |
| --- | --- | --- | --- |
| Guest-only | `/login`, `/signup`, `/forgot-password` | allowed | sent to `/` |
| Open | `/auth/*`, `/reset-password` | allowed | allowed |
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

`updateAuthSession` calls `supabase.auth.getClaims()`, which verifies the JWT locally when the project uses asymmetric signing keys. Refreshed cookies go on `session.response`, and redirects carry them. Cookies from a refresh token the server no longer knows (`refresh_token_not_found`) are cleared, so the user is plainly signed out. Redirects are sent with `Cache-Control: private, no-store`.

Options: `isProtected`, `guestOnlyPaths`, `loginPath`, `homePath`. `getAuthRedirectPath(pathname, signedIn, options)` is the same decision as a pure function.

Import server helpers and constants from `/server` in route handlers and proxies. The main entry is a client module: a server component importing a value from it gets a client reference, not the value.

## CAPTCHA

When the Supabase project has CAPTCHA protection on (Authentication → Attack Protection), every sign-in, signup, password recovery and confirmation resend must carry a token. `LoginForm`, `SignupForm` and `ForgotPasswordForm` take a `captcha` prop; bring the widget that matches the project's provider (hCaptcha or Cloudflare Turnstile):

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

The Rhino apps share one Supabase project, so turning CAPTCHA protection on applies to all of them at once. Ship the `captcha` prop in every app's login, signup and forgot-password pages first, then enable it.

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
  // Plain values for client pages:
  AUTH_PATHS,
  AUTH_CALLBACK_ERRORS,
  MIN_PASSWORD_LENGTH,
  authCallbackErrorMessage,
} from '@rhino-automotive-glass/auth-ui'

import type {
  AuthLayoutProps,
  AuthFormProps,
  SignupFormProps,
  ForgotPasswordFormProps,
  UpdatePasswordFormProps,
  ChangePasswordFormProps,
  CaptchaConfig,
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
} from '@rhino-automotive-glass/auth-ui/server'
```

Common form props:

| Prop | Type | Description |
| --- | --- | --- |
| `supabase` | `SupabaseClient` | Required browser client |
| `redirectTo` | `string` | Login destination or explicit email callback URL, depending on form |
| `onSuccess` | `() => void` | Called after successful Supabase operation |
| `className` | `string` | Extra wrapper classes |
| `captcha` | `CaptchaConfig` | `{ token, widget?, onUsed? }`; login, signup and forgot-password forms |

Form-specific behavior:

| Component | Prop/default | Behavior |
| --- | --- | --- |
| `LoginForm` | `redirectTo="/"` | Same-origin destination after login when `onSuccess` is absent |
| `SignupForm` | `minLength={MIN_PASSWORD_LENGTH}` (8) | Client password floor; email callback defaults to `${origin}/auth/callback` |
| `ForgotPasswordForm` | `resetPath` optional, deprecated | Adds `?next=` for `{{ .ConfirmationURL }}` templates only; breaks token-hash templates |
| `ForgotPasswordForm` | `redirectTo` optional | Overrides complete recovery email callback URL |
| `UpdatePasswordForm` | `minLength={MIN_PASSWORD_LENGTH}` (8) | Client password floor; recovery-link session required |
| `ChangePasswordForm` | `minLength={MIN_PASSWORD_LENGTH}` (8) | Client password floor; sends `current_password` with the new password |

`UpdatePasswordForm` and `ChangePasswordForm` take `supabase`, `onSuccess`, `className` and `minLength`, not `redirectTo`.

Input IDs, for end-to-end tests: `login-email`, `login-password`, `signup-email`, `signup-password`, `signup-confirm-password`, `forgot-email`, `new-password`, `confirm-new-password`, `change-current-password`, `change-new-password`, `change-confirm-password`.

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

`check:dist` loads both entries through the `exports` map with `import` and `require`, checks that the client entry opens with `'use client'` and that the server entry does not (and imports no React), and checks the stylesheet and the type declarations.

Pull requests run these checks. Pushes to `main` run them again, then publish only when `package.json` has a version that is not in GitHub Packages yet. Bump the version to release, then follow the rest of [Changing the package](#changing-the-package).

Package access is restricted to Rhino Automotive Glass organization members and explicitly authorized users.
