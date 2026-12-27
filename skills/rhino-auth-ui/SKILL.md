---
name: rhino-auth-ui
description: Use when adding login, signup, forgot-password, reset-password or change-password pages to a Rhino Automotive Glass Next.js app, migrating an app's own auth forms or its hand-copied /auth/callback route, proxy/middleware session code or callback error messages to @rhino-automotive-glass/auth-ui and its /server entry, upgrading an app to a new auth-ui version, adding CAPTCHA to Rhino auth forms, auditing an app's auth-ui integration, setting up a per-customer installation with AuthDeployment (NEXT_PUBLIC_CUSTOMER_ID, NEXT_PUBLIC_AUTH_COOKIE_MODE), or debugging Rhino auth problems such as email links landing in the wrong app, password-reset or invite links failing or showing "no longer valid", users stuck on "Email not confirmed", /auth/callback errors, unstyled auth forms, a 400 "Esta dirección no corresponde a esta aplicación.", AuthDeploymentError at build, or npm install 401/404 from npm.pkg.github.com.
---

# Rhino auth-ui integration

Every Rhino app gets the same auth surface: the same routes, the same callback,
the same layout and the same proxy rules, built from
`@rhino-automotive-glass/auth-ui` (forms) and
`@rhino-automotive-glass/auth-ui/server` (callback handler, proxy helpers).
The logic lives in the package, not in app copies, so a fix released in the
package reaches every app with a version bump.

**Core principle:** the apps share one Supabase project, so they share one Site
URL, one Redirect URL allowlist and one set of email templates. Each app
therefore sends its own callback URL with every email, and its callback route
accepts what those shared templates produce.

**Done means:** a signup email, a recovery email and a failed link all end on
the right page of the app that sent them, on localhost and on a Vercel preview.
A successful build alone does not mean the flows work.

## Rhino apps and per-customer installations

The Standard below is for the Rhino apps: one shared Supabase project, the
shared session under `app.rhinoautoglass.mx`, and no `deployment` anywhere.

Since 0.10.0 the package also serves per-customer installations: Access, and
Stock where the customer has it, with their own Supabase project. Each of
those apps builds one `AuthDeployment` from its `NEXT_PUBLIC_*` settings and
passes it everywhere. For them, `~/dev/rhino-auth-ui/docs/phase-2-auth-contract.md`
replaces the Session cookie, Email callback, Proxy, Invites and `redirectTo`
rows of the Standard, and the order of an app's own proxy logic in step 4. The
rest of this skill still applies.

- **Which one an app is** follows from its settings, never from the request's
  host, headers, query string or branding. `NEXT_PUBLIC_CUSTOMER_ID` set, with
  `NEXT_PUBLIC_AUTH_COOKIE_MODE` other than `rhino-legacy`, means deployment
  mode.
- **A Rhino app** passes no `deployment`. Setting
  `NEXT_PUBLIC_CUSTOMER_ID=rhino` and `NEXT_PUBLIC_AUTH_COOKIE_MODE=rhino-legacy`
  does the same thing explicitly. Moving a Rhino app to deployment mode
  renames its cookies, so every user signs in once more. That is the user's
  decision, never part of an upgrade.
- **Rhino Access passes `deployment` everywhere, and that is correct.** One
  source serves Rhino and customers, so it reads `deployment` from
  `app/lib/installation.ts` (`getInstallation()`), which is `undefined` for
  Rhino. Do not remove it when auditing Access against the Standard, and do
  not add a separate `lib/auth/deployment.ts` there.
- **Settings before code.** An app that validates its installation in
  `next.config.ts` stops building without the two Rhino variables above. Set
  them in its Vercel project (Production, Preview and Development) and in
  `.env.local` before merging the change that needs them. Changing Vercel is
  the user's decision: ask first.
- **New customers** default to host-only cookies (`NEXT_PUBLIC_AUTH_COOKIE_MODE`
  unset). `shared` needs a dedicated domain of that customer in
  `NEXT_PUBLIC_AUTH_COOKIE_DOMAIN`, never a hosting suffix such as
  `vercel.app`, the public website or a domain another customer uses.
- **The assets are the Rhino form.** In deployment mode, add `deployment` to
  the callback, the proxy and the login, signup and forgot-password screens,
  and give the browser client `window.location.host` (with the port), not
  `hostname`. The contract's Code section has each file.

## Before anything else: pre-check

`~/.claude/skills/rhino-auth-ui` is a symlink into a checkout of the
rhino-auth-ui repo, so these instructions come from whatever branch that
checkout is on, while apps install the package from GitHub Packages. Confirm
that the two match before you touch the app:

```bash
bash ~/.claude/skills/rhino-auth-ui/scripts/precheck.sh
```

It checks that the checkout is on `main`, not behind `origin/main`, with no
local commits on `main`, and that the version at `HEAD` is published. It
also reports uncommitted edits under `skills/`.

- **`Result: OK`:** continue.
- **`STOP` lines:** do not start. Show the user each STOP line with its fix and
  wait. Do not switch branches, pull or reset the rhino-auth-ui checkout
  unless the user asks you to: that changes the instructions you are reading
  and can discard their work there. Once it is fixed, run the pre-check again
  and re-read `~/.claude/skills/rhino-auth-ui/SKILL.md`, which may have changed.
- **`WARN` lines:** report them and continue.
- **Exception:** the user says they are testing an unreleased package version
  from a branch. Continue, install the package from an `npm pack` tarball of
  that branch, and open no app pull request that depends on the unpublished
  version.

## Standard (decided once for every app; do not renegotiate per project)

| Decision | Standard |
| --- | --- |
| Package | `@rhino-automotive-glass/auth-ui` 0.10.2 or newer, same version in every app (`npm view @rhino-automotive-glass/auth-ui version`). 0.10.0 fixes an open redirect in 0.9.x: `safeRedirectPath` let dot segments (`/.//host`) through, so the callback's `next` and `LoginForm`'s `redirectTo` could leave the app. Raise apps on 0.9.x; no code change is needed. Needs `@supabase/supabase-js` 2.93+ and `@supabase/ssr` 0.8+ |
| Pages | `/login`, `/forgot-password`, `/reset-password` and `/signup`. Each page renders the package's screen (`LoginScreen`, `ForgotPasswordScreen`, `ResetPasswordScreen`, `SignupScreen`) and nothing else. `/signup` calls `notFound()` while `SIGNUP_ENABLED` is false: every Rhino app is invite-only since 2026-12-10 |
| Layout | `app/(auth)/layout.tsx` renders `AuthLayout` once, with the app's title and Spanish subtitle from App names below |
| Language | Spanish (informal "tú"), all of it from the package: screens, forms, notices, callback messages, and Supabase errors, translated by `error.code` (unknown codes get a generic Spanish message, never Supabase's English). Apps write no login text. `AuthLayout` and `ChangePasswordForm` set `lang="es"`, so apps whose `<html lang>` is `en` still read correctly (decided 2026-12-11) |
| Email callback | `app/auth/callback/route.ts` is `export const GET = createAuthCallbackHandler({ createClient })` from `/server`, with the app's server client factory. It verifies `token_hash` and PKCE `code`; `type=recovery` and `type=invite` always go to `/reset-password`, and so does a PKCE `code` from a password reset (Supabase's default template) |
| `redirectTo` on `SignupForm` / `ForgotPasswordForm` | Omit it. The package default `${origin}/auth/callback` is the standard callback |
| `resetPath` | Never pass it (see Shared Supabase project) |
| Callback failures | The handler redirects to `/login?error=<code>`. The login page renders `<AuthCallbackError />` above `LoginForm`, which shows only the fixed message for the code |
| Proxy | `createAuthProxy` from `/server`, or `updateAuthSession` + `getAuthRedirect` inside an app proxy that has its own logic. Never a hand-written copy of the session refresh or route classes |
| Invites | Server code that sends invites (`auth.admin.inviteUserByEmail`) passes ``redirectTo: `${origin}/auth/callback` ``. The callback sends invited users to `/reset-password` to choose their first password |
| Unconfirmed signups | Built in: `LoginForm` offers "Reenviar correo de confirmación" on `email_not_confirmed`, and `SignupForm` offers it after signup. Nothing to add in the app |
| CAPTCHA | Off. Supabase CAPTCHA protection is project-wide, so it is enabled only after every app passes the `captcha` prop to `LoginForm`, `SignupForm`, `ForgotPasswordForm` and, where the app has one, `ChangePasswordForm` (package README, "CAPTCHA") |
| Change password | Optional `ChangePasswordForm` page behind sign-in (`assets/app/account/password/page.tsx`). Use 0.7.3 or newer: the form checks the current password itself with a sign-in, because Supabase skips its own check for sessions that started from an email link, and the proxy keeps other signed-in users off `/reset-password`, which asks for no current password. Keep "Require current password when changing password" (Email provider settings, enabled 2026-12-07) on as a second check |
| Password length | 6 in every app (decided 2026-12-10), matching the shared project's Auth minimum. `MIN_PASSWORD_LENGTH` (6) from the package, re-exported by `app/lib/auth/constants.ts` and passed to `SignupForm`, `UpdatePasswordForm` and `ChangePasswordForm`. Never hard-code a different value in an app: change the package constant, release, and raise every app. If the production Auth minimum is ever raised above 6, raise the package constant to match first |
| After login | `LoginScreen` (default `redirectTo="/"`), which does a full-page navigation so the proxy sees the new cookies |
| Supabase client | The app's existing browser and server client factories with the anon or publishable key. Never the `service_role` key in browser code |
| Session cookie | Shared across apps under `app.rhinoautoglass.mx` (decided 2026-12-10; package README, "Shared session"). Every `createBrowserClient` passes `cookieOptions: getAuthCookieOptions(typeof window === 'undefined' ? undefined : window.location.hostname)` (main entry). Every cookie-based `createServerClient` passes `cookieOptions: getAuthCookieOptions((await headers()).get('host'))` (`/server` entry), including sign-out routes. The proxy does it itself. Never a custom cookie `name` or `storageKey` |
| Background | `/parabrisas-medallones-van-camioneta-autobuses.webp` in `public/` |
| Authorization | Stays in the app (roles, RBAC, "pending approval"). The package only authenticates. Self-signed-up users have no role |

### App names

Each app passes its title and Spanish subtitle to `AuthLayout`:

| App | `title` | `subtitle` |
| --- | --- | --- |
| Rhino Access | Rhino Access | Gestión de usuarios y permisos |
| Rhino Origin | Rhino Origin | Sistema de Formatos de Origen |
| Rhino Code | Rhino Code | Catálogo de códigos de producción |
| Rhino Plan | Rhino Plan | Tablero Kanban |
| Rhino Catalog | Rhino Catalog | Catálogo de productos |
| Rhino Stock | Rhino Stock | Sistema de Inventario |

A new app adds its row here in the same pull request that adds it.

## Shared Supabase project

- **Email templates** build links as
  `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=<type>`. The app's
  callback URL is substituted for `{{ .RedirectTo }}`, so it must not contain a
  query string. `resetPath` adds `?next=/reset-password`, which produces
  `/auth/callback?next=/reset-password?token_hash=…`. That URL has no
  `token_hash` parameter, and the link fails.
- **The Redirect URL allowlist** must contain every origin of the app. If the
  `redirectTo` origin is not allowed, Supabase silently uses the Site URL, which
  belongs to a different Rhino app, and the user lands there.
- **Templates, Site URL and SMTP are shared.** Changing one for one app changes
  it for all of them. Read them; do not edit them.

**Template gate.** Code comments in the apps disagree about the template shape.
Some describe `{{ .SiteURL }}/api/auth/confirm?…`, so do not trust comments.
Before you build anything, find out the real shape from one of these:

- Dashboard → Authentication → Emails, read by you or by the user.
- `GET https://api.supabase.com/v1/projects/<ref>/config/auth` with the user's access token, reading the `mailer_templates_*_content` fields.

Then apply the condition that matches:

- **The templates use `{{ .RedirectTo }}?token_hash=…`:** follow this skill as written.
- **Any template uses `{{ .SiteURL }}` or `{{ .ConfirmationURL }}`:** stop. Report which templates use it. Links from those templates go to one app, or carry the token in a `#fragment` that no route handler can read. Fixing that is a decision across all the apps, and it belongs to the user.
- **You cannot read the templates:** build to this skill. Add "verify email template shape" to the report as a blocking user action, and do not mark the email flows as passed.

The same source shows `password_min_length`, the production Auth minimum used
for `MIN_PASSWORD_LENGTH`.

## Workflow

### 1. Survey the app before writing anything

Start on a clean working tree on a new branch. If `git status` shows unrelated
changes, ask before mixing auth work into them.

Record each of these. The assets use the import paths in the middle column,
which match rhino-access and rhino-origin. In any other app, rewrite every
asset import to that app's own path.

| Find | Path in assets | Other layouts seen |
| --- | --- | --- |
| App root | `app/` (access) | `src/app/` (catalog, origin, plan) |
| Browser client factory | `@/app/lib/supabase/client` | `@/lib/supabase/client` (plan), `@/lib/supabase-browser` (catalog) |
| Server client factory (uses `cookies()`) | `@/app/lib/supabase/server` | `@/lib/supabase/server` |
| Auth constants file (`SIGNUP_ENABLED`, `MIN_PASSWORD_LENGTH` re-export) | `@/app/lib/auth/constants` | Create it beside the Supabase clients |
| Proxy | `proxy.ts` exporting `proxy` | Default export; `middleware.ts` exporting `middleware` (origin, and any app before Next 16) |

Also note the following:

- Next.js 14+, React 18/19 and Tailwind CSS 4 (`@import "tailwindcss"` in `globals.css`). Tailwind 3 does not work with the package.
- `@theme` overrides of `blue` or `slate` in `globals.css`. The package uses those Tailwind colours, so an override recolours the forms. That is acceptable; check it visually. App classes such as `.btn` or `.input-base` do not affect the package.
- Existing auth routes, such as `/api/auth/callback`, `/api/auth/confirm` or `/auth/error`, and any server code that passes `redirectTo` or `emailRedirectTo` to Supabase (signup actions, admin invites).
- Local auth forms and server actions (`signIn`, `signUp`) that the package replaces.
- E2E tests that select auth inputs (`#email`, `#password`) or depend on local form behaviour.
- Login screens are Spanish in every app, whatever the app's own UI language: the package supplies all their text.

### 2. Install

1. Create `.npmrc`:
   ```ini
   @rhino-automotive-glass:registry=https://npm.pkg.github.com
   //npm.pkg.github.com/:_authToken=${NPM_TOKEN}
   ```
2. For local installs, run `export NPM_TOKEN=$(gh auth token)`. The token needs `read:packages`; add it with `gh auth refresh -h github.com -s read:packages`. Then run `npm install @rhino-automotive-glass/auth-ui`.
3. If any GitHub Actions workflow runs `npm ci` or `npm install`, give that step the token. This is an in-repo edit, so make it:
   ```yaml
   - run: npm ci
     env:
       NPM_TOKEN: ${{ secrets.NPM_TOKEN }}
   ```
4. Adding the `NPM_TOKEN` secret to the GitHub repo, and adding `NPM_TOKEN` to Vercel (Production, Preview and Development), are outward-facing changes. Ask the user first, or list them as user actions. Without the secret, CI and Vercel builds fail with a 401 from npm.pkg.github.com.
5. In `globals.css`, put the package import directly after Tailwind. Without it, Tailwind does not scan the package and the forms render unstyled:
   ```css
   @import "tailwindcss";
   @import "@rhino-automotive-glass/auth-ui/styles.css";
   ```

### 3. Copy the assets

These assets are complete files. Copy each one to the same path in the app.
Where the app already has a file at that path, replace it. Then rewrite the
imports and the title strings.

| Asset | Notes |
| --- | --- |
| `assets/app/lib/auth/constants.ts` | Merge into the app's constants file. Delete local copies of `AUTH_CALLBACK_ERRORS`, `authCallbackErrorMessage`, `GUEST_ONLY_PATHS`, `isOpenAuthPath` and `safeNextPath`; import them from the package if anything still needs them |
| `assets/app/(auth)/layout.tsx` | Set `title` and `subtitle` from the app's row in App names |
| `assets/app/(auth)/login/page.tsx` | |
| `assets/app/(auth)/signup/page.tsx` | Keep it: it 404s while `SIGNUP_ENABLED` is false, and reopening only needs the constant and the Supabase setting |
| `assets/app/(auth)/forgot-password/page.tsx` | |
| `assets/app/(auth)/reset-password/page.tsx` | |
| `assets/app/auth/callback/route.ts` | Rewrite only the `createClient` import to the app's server client factory |
| `assets/proxy.ts` | Only when the app has no proxy; otherwise see step 4 |
| `assets/app/account/password/page.tsx` | Optional. Move it to where the app keeps account settings |

If the app has a page outside the `(auth)` group at the same path, such as
`app/login/page.tsx`, move it. Two pages that resolve to the same route fail the
build.

### 4. Proxy

The session refresh and the page-redirect decision come from
`@rhino-automotive-glass/auth-ui/server`. Route classes:

- **Guest-only** (`/login`, `/signup`, `/forgot-password`): signed-out users can open them; signed-in users go to `/`.
- **Open** (`/auth/*`): reachable with or without a session. Email links arrive without one.
- **Set password** (`/reset-password`): open signed out. Signed in, only for 30 minutes after a recovery or invite link, through the cookie the package callback sets; other signed-in users go to `/`. So the package proxy needs the package callback: with a hand-written callback, recovery and invite links bounce to `/`.
- **Everything else** that the app protects: signed-out users go to `/login`.

Then:

- **The app's proxy only does auth** (it creates a Supabase client, calls `getUser`/`getClaims` and redirects): replace it with `assets/proxy.ts` (`createAuthProxy`). Keep the app's export style (`proxy` on Next 16, `middleware` in `middleware.ts` before that) and its public key variable name.
- **The proxy has its own logic** (CORS, `OPTIONS`, Bearer-token auth, `/api/*` handling, roles): keep that logic and its order. Replace only its Supabase client setup and `getUser` call with `updateAuthSession(request, { supabaseUrl, supabaseKey })`, and its page-redirect block with `getAuthRedirect(request, session, options)`. Return `session.response` when nothing redirects. `session.claims?.sub` is the user ID for role checks.
  - **In deployment mode the order changes:** pass `deployment` and call `updateAuthSession` first, because it is also the host check. Then `if (session.rejected) return session.response`, before CORS, `/api/*` or token handling. Logic that must stay ahead of it needs its own `isDeploymentHost(request.headers.get('host'), deployment)` guard.
- **The app protects only some paths**, such as only `/admin`: pass `isProtected: (path) => path.startsWith('/admin')`.
- The matcher stays in the app (Next.js reads `config` statically) and must exclude static images. Otherwise a redirecting proxy blocks the `AuthLayout` background on the login page.
- Delete app helpers the package now covers, such as a hand-written `updateSession` or stale refresh-token cookie clearing (`refresh_token_not_found`).

### 5. Migrate existing auth code (only when the app had its own)

- Delete local `LoginForm` and `SignupForm` components, the `signIn` and `signUp` server actions, and the helpers that only they used. Keep `signOut`.
- Point any server-side `redirectTo` or `emailRedirectTo` (admin invites, signup actions) at `${origin}/auth/callback`.
- Replace a hand-written `app/auth/callback/route.ts` with the asset (`createAuthCallbackHandler`), and a login page `CallbackError` component with `<AuthCallbackError />`.
- Keep old email-link routes (`/api/auth/confirm`, `/api/auth/callback`) for at least 24 hours after deploy, so links that were already sent still work. Record their removal as a follow-up and remove them from the proxy's public list at the same time.
- An old `/auth/error` page becomes unused. Delete it, or leave it and say so.
- Update the E2E selectors. The package IDs are `login-email`, `login-password`, `signup-email`, `signup-password`, `signup-confirm-password`, `forgot-email`, `new-password`, `confirm-new-password`, `change-current-password`, `change-new-password` and `change-confirm-password`. The buttons are "Iniciar sesión", "Crear cuenta", "Enviar enlace", "Actualizar contraseña", "Cambiar contraseña" and "Reenviar correo de confirmación". Supabase errors are translated by code: "Invalid login credentials" shows as "Correo o contraseña incorrectos.", "Email not confirmed" as "Confirma tu correo antes de iniciar sesión…".
- Remove test cases, not whole files, that exercise only deleted code, such as server-action errors on login or `NEXT_REDIRECT` flashes. List each removed case in the report.
- Tests for old email-link routes: port each case to `/auth/callback` now. Expect `/login?error=link_invalid` or `link_incomplete` and the fixed messages, and expect `type=recovery` and `type=invite` to go to `/reset-password`. Add a case for `/login?error=<arbitrary text>` showing the generic message. The old tests stay until the old routes are deleted.

### 6. Supabase dashboard (read-only unless the user approves)

- **Authentication → URL Configuration → Redirect URLs** must contain `https://<production-domain>/**`, a preview pattern scoped to the Vercel project (`https://<project>-*-<team>.vercel.app/**`) and `http://localhost:3000/**`. Adding entries changes a shared project, so ask the user first.
- **Authentication → Emails:** settled by the template gate in Shared Supabase project. Do not edit the templates.

### 7. Verify

Run the app's build, lint and tests. Then run these flows on localhost. When the
flows are done, repeat at least the recovery flow on a preview deployment.

| Flow | Expected |
| --- | --- |
| Signed out, open `/` | Redirected to `/login`, background visible, forms styled |
| Wrong password | "Correo o contraseña incorrectos." in the form |
| Correct password | Lands on `/`; opening `/login` now redirects to `/` |
| Signed out, open `/forgot-password` | Page renders (not redirected) |
| Request reset → email link | Link is `<this app>/auth/callback?token_hash=…&type=recovery` → `/reset-password` → new password → `/` |
| Signed in with a password, open `/reset-password` | Redirected to `/` |
| Open the same recovery link again | `/login?error=link_invalid` with the fixed message |
| Admin invite (if the app sends them) → email link | `/reset-password` → first password → `/` |
| Sign in with an unconfirmed account | "Confirma tu correo…" and a working "Reenviar correo de confirmación" |
| `/login?error=anything-else` | Generic fixed message; the raw value is never displayed |
| Signup (if enabled) → email link | Lands on `/`. The app's authorization handles a user with no role |

In a per-customer installation, also run the request and browser checks in
the contract's "Local testing of Access and Stock".

Report what passed and what was not run. Email flows that you could not run
yourself go on the report as user actions, never as passed.

## Common mistakes

| Mistake | Result | Standard |
| --- | --- | --- |
| `resetPath="/reset-password"` | Recovery link has two `?` and fails | Omit `resetPath`; the callback routes `type=recovery` |
| Hand-written callback route or proxy | Drifts from the standard; earlier copies kept a bypassable `safeNextPath` | `createAuthCallbackHandler`, `createAuthProxy` / `updateAuthSession` + `getAuthRedirect` from `/server` |
| Importing `MIN_PASSWORD_LENGTH` or other values from the main entry in server code | The main entry is a client module; a server component gets a client reference, not the value | Server code imports from `@rhino-automotive-glass/auth-ui/server` |
| Enabling CAPTCHA in Supabase before every app sends tokens | Sign-in, signup, reset and change password fail in the apps without the `captcha` prop | Ship `captcha` in all apps first |
| Domain missing from Redirect URLs | Email links open a different Rhino app (the Site URL) | Allowlist production, preview and localhost |
| Package proxy with a hand-written callback | Recovery and invite links bounce from `/reset-password` to `/`: only the package callback sets the set-password cookie | `createAuthCallbackHandler` with `createAuthProxy` or `getAuthRedirect` |
| `AuthLayout` in every page | Titles and backgrounds drift between pages | Render it once in `app/(auth)/layout.tsx` |
| App text around a package form (own heading, links, notices) | Screens drift and mix languages: Origin and Stock showed Spanish headings around English forms | Render the package's screen; the page file holds nothing else |
| Proxy public list has only `/login` and `/signup` | `/forgot-password` and email links bounce to `/login` | Guest-only plus open route classes |
| Rendering `searchParams.get('error')` text | Anyone can put their own text on the login page with a crafted link | `<AuthCallbackError />` |
| Different `minLength` on signup and reset | Users can set passwords that sign-in or reset rejects | One `MIN_PASSWORD_LENGTH` |
| Missing `styles.css` import | Unstyled forms | Import it after `tailwindcss` |
| Editing a shared email template for one app | Breaks auth emails in every other app | Read-only; report mismatches |
| A Supabase client without `cookieOptions: getAuthCookieOptions(...)` | On `*.app.rhinoautoglass.mx` it writes a host-only cookie beside the shared one, with the same name: sign-in and sign-out stop agreeing between apps | Pass it in every browser and cookie-based server client, before the app's zone domain goes live |
| Setting `domain` by hand, or on every host | The browser rejects the cookie on `*.vercel.app`, previews and localhost, and sign-in fails there | `getAuthCookieOptions`, which sets it only on zone hosts |
| A `deployment` passed to some of the clients, the proxy, the callback and the forms, but not all | They use different cookie names: sign-in loops back to `/login`, or the callback's session is invisible to the proxy | One `lib/auth/deployment.ts`, imported by both Supabase clients, the proxy, the callback, the forms and server code that sends invites (`getAuthCallbackUrl`) |
| Reading the settings with `process.env[name]` or by passing `process.env` in client code | Next.js inlines `NEXT_PUBLIC_*` values only for literal `process.env.NEXT_PUBLIC_X` references, so the browser bundle gets nothing and throws `AuthDeploymentError` | Name each variable literally, as in the contract's `lib/auth/deployment.ts`; validate in `next.config.ts` so a bad build fails |
| CORS, `/api/*` or token handling ahead of `updateAuthSession` in a per-customer app's proxy, or ignoring `session.rejected` | That logic answers on any host, so the host check is bypassed | `updateAuthSession` first, then return `session.response` when `session.rejected` |
| A per-customer app on 0.10.0 with any hostname but `localhost` | `400` on its own address under `next start` and `next dev` | 0.10.1 or newer; behind a reverse proxy, pass the public `Host` through |
| Opening a per-customer app on `127.0.0.1`, another port or an alias | `400` "Esta dirección no corresponde a esta aplicación." from the proxy and callback | The exact `NEXT_PUBLIC_SITE_URL` origin (`http://localhost:<port>` locally); an alias needs a platform redirect |
| `NEXT_PUBLIC_SUPABASE_URL` with a path or query, or a local app with a hosted project (and the reverse) | Since 0.10.2 the build stops with `AuthDeploymentError: NEXT_PUBLIC_SUPABASE_URL: …` in apps that call `authDeploymentFromEnv` | The project's origin only (`https://<ref>.supabase.co`); local apps use a loopback project, hosted apps a hosted one (contract, "Supabase project URL") |
| One build promoted to another host or customer | `NEXT_PUBLIC_*` values are inlined at build time, so the app answers `400` on the new host | One build per environment, with that environment's settings |

## Package changes

When an app needs behaviour that the package lacks, such as a new prop or label
translation, change the package, not the app. The repo is
`~/dev/rhino-auth-ui`. Client components and their tests are in
`src/components/`; the server entry (callback handler, proxy helpers) is in
`src/server/`; values shared by both are in `src/lib/`. The `/deployment` entry
(`src/deployment.ts`, over `src/lib/deployment.ts`) has no React or Next.js,
so the proxy, route handlers, client components and `next.config.ts` can all
import it; `check:dist` fails if that changes. Pull requests run
typecheck, tests (React 18 and 19), build, `check:dist` and `check:skill`. A
push to `main` runs them again and publishes to GitHub Packages only when the
version is new, so bump the version in the PR, then raise every app to the
same version.

### How this skill stays in sync

- This skill lives in that repo at `skills/rhino-auth-ui/`, and
  `~/.claude/skills/rhino-auth-ui` is a symlink to it. Every session on the
  machine reads the files on disk in that checkout. There is no copy step:
  uncommitted edits are live at once, and changes merged on GitHub arrive only
  with `git pull`.
- The checked-out branch decides which instructions every app session sees.
  Keep that checkout on `main`, pulled; the pre-check enforces it.
- `check:skill` typechecks the assets against the built package, so an asset
  that uses a renamed or removed export fails the pull request. Nothing checks
  this file's text: update it in the same pull request as the package change
  it describes.

### Changing the package

1. Work in a separate worktree, not by switching the main checkout, which the
   skill reads:
   `git -C ~/dev/rhino-auth-ui worktree add -b <branch> ../rhino-auth-ui-<branch> origin/main`.
2. In that worktree, change `src/`, bump the version in `package.json`, and
   update `skills/rhino-auth-ui/` in the same pull request.
3. To try the change in an app before release, install an `npm pack` tarball
   from the worktree. Do not open app pull requests against an unpublished
   version.
4. Merge. The publish workflow releases the version only if it was bumped.
   Then `git -C ~/dev/rhino-auth-ui pull --ff-only` on `main`, and
   `git -C ~/dev/rhino-auth-ui worktree remove ../rhino-auth-ui-<branch>`.
5. Raise every app to the new version in its own branch and pull request.
   Apps on `^0.x.y` do not pick up a new minor version on their own.

Apps integrated before 0.7.0 copied `app/auth/callback/route.ts`, the route
classes and the callback error messages. Some copies kept a prefix-check
`safeNextPath` that `?next=/%09/evil.example` can bypass. When you touch such
an app, replace the copies with the package (steps 3 to 5).
