# Phase 2 authentication contract

The contract between `@rhino-automotive-glass/auth-ui` and the apps of an installation (Access, and Stock when the installation has it). It fixes, from validated settings rather than from requests: the session cookie's name and scope, the hosts each app answers on, email link destinations, post-login destinations and the set-password gate.

- Package version: `0.10.1` and later (0.10.0 refuses its own site on any hostname but `localhost` under `next start` and `next dev`), on GitHub Packages. It was verified as the prerelease `0.10.0-phase2c.1`; the verification record is [`PHASE-2C-VERIFICATION.md`](../PHASE-2C-VERIFICATION.md).
- `0.10.2` tightens the project URL rules: see [Supabase project URL](#supabase-project-url).
- Everything here is additive. An app that passes no `deployment` gets exactly the 0.9.x behavior, the one the Rhino apps use today, plus the redirect fix in [Also in 0.10.0](#also-in-0100-without-a-deployment).
- The Platform's Phase 1C independent approval was pending when this was written. Local development and component tests may proceed; check the Platform's approval record before formal integration.

Contents: [Entry points and names](#entry-points-and-names) · [The deployment](#the-deployment) · [Environment](#environment) · [Supabase project URL](#supabase-project-url) · [Configurations](#configurations) · [Cookies](#cookies) · [Code](#code) · [Behavior](#behavior) · [Deviations from the proposal](#deviations-from-the-proposed-api) · [Local testing of Access and Stock](#local-testing-of-access-and-stock) · [Still needs a real consumer or browser](#still-needs-a-real-consumer-or-browser)

## Entry points and names

| Entry | Use it from | Notes |
| --- | --- | --- |
| `@rhino-automotive-glass/auth-ui/deployment` | `lib/auth/deployment.ts`, `next.config.ts`, any module shared by server and client code | New. No React, no Next.js, no Supabase, no `'use client'` (checked by `check:dist` for the entry and every chunk it loads) |
| `@rhino-automotive-glass/auth-ui/server` | `proxy.ts`, route handlers, server actions, server components | As before, plus the deployment names |
| `@rhino-automotive-glass/auth-ui` | Client components | As before, plus the deployment names. A `'use client'` module: importing a value from it in server code gives a client reference |

New values, exported by all three entries:

| Name | Signature |
| --- | --- |
| `authDeploymentFromEnv` | `(env: AuthDeploymentEnv) => AuthDeployment \| undefined`. `undefined` only for the explicit Rhino legacy mode |
| `createAuthDeployment` | `(input: AuthDeployment) => AuthDeployment`. Validates and returns a frozen, normalized copy |
| `getAuthCookieOptions` | `(host)` as in 0.9.x, returns `{ domain?: string }`; `(host, deployment)` returns `AuthCookieOptions` |
| `getAuthCallbackUrl` | `(deployment, { origin? }) => string`. `${origin}/auth/callback`; `origin` defaults to the site and must be one of the installation's app origins |
| `resolveAuthRedirect` | `(value, deployment, { fallback = '/', allowAppOrigins = false }) => string` |
| `isDeploymentHost` | `(host, deployment) => boolean`. Host header form, any case, default port optional |
| `AuthDeploymentError` | `Error` with `field`; the message names the field or variable, never the value |
| `RHINO_LEGACY_COOKIE_MODE` | `'rhino-legacy'` |

The `/deployment` entry also re-exports `AUTH_COOKIE_DOMAIN`, `safeRedirectPath` and `AUTH_PATHS`.

New types (all entries): `AuthDeployment`, `AuthDeploymentEnv`, `AuthCookieMode`, `AuthCookieOptions`, `ResolveAuthRedirectOptions`; `LoginFormProps` from the main entry.

New options and props:

| Where | Addition |
| --- | --- |
| `createAuthProxy`, `updateAuthSession` | `deployment?: AuthDeployment` |
| `AuthSession` | `deployment?` (resolved), `rejected?: boolean`, `true` for a request to another host |
| `createAuthCallbackHandler` | `deployment?: AuthDeployment` |
| `AuthCallbackFailure.reason` | `'wrong_host'`, `'ambiguous_link'` (deployment mode only) |
| `LoginForm`, `SignupForm`, `ForgotPasswordForm` and their screens | `deployment?: AuthDeployment` |
| `LoginForm`, `LoginScreen` | `allowAppRedirect?: boolean` |

## The deployment

```ts
interface AuthDeployment {
  customerId: string            // 'customer-a'
  siteOrigin: string            // this app: 'https://access.apps.customer-a.example'
  appOrigins: readonly string[] // every app of the installation, the site included
  cookieMode?: 'host-only' | 'shared' // default 'host-only'
  cookieDomain?: string         // only, and required, with 'shared'
}
```

Validation, applied by `createAuthDeployment`, `authDeploymentFromEnv` and every function that takes a deployment:

| Field | Rule |
| --- | --- |
| `customerId` | Lowercase slug, 3–40 characters, starts with a letter, single internal hyphens (the Platform rule). Only `rhino` may use hosts in `rhinoautoglass.mx` |
| Origins | Exact origins written as the browser shows them: `https://host` or `https://host:port`. No credentials, path, query, fragment, trailing dot, explicit default port, percent-encoding, backslash or non-ASCII. No IP addresses |
| HTTP | Only for `http://localhost:<port>` and `http://<name>.localhost:<port>`, the explicit loopback test origins. Not `127.0.0.1` or `[::1]`: Next.js rewrites them to `localhost` in request URLs, while browsers keep separate cookies for them |
| `appOrigins` | 1–16 origins, no duplicates, includes `siteOrigin`, all loopback or none |
| `cookieDomain` | Refused with `host-only`. With `shared`: lowercase DNS name, not an IP, containing every app origin; not a hosting suffix (`vercel.app`, `netlify.app`, `pages.dev`, `supabase.co`, …), not a registrable apex (`customer.example`, `customer.com.mx`), not loopback except a `*.localhost` name for loopback tests, and not the Rhino domain for other customers |

What the package derives from it: the session cookie name, the set-password cookie name, `Secure` (from the site's scheme), the cookie domain, the only host the proxy and callback serve, and every absolute URL it builds.

Nothing is inferred from `Host`, `X-Forwarded-*`, query strings or branding. A request's host is only compared with the site.

## Environment

| Variable | Setting | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_CUSTOMER_ID` | `customerId` | Required |
| `NEXT_PUBLIC_SITE_URL` | `siteOrigin` | Required. Must equal the Access or the Stock URL: Access sets its own URL, Stock its own |
| `NEXT_PUBLIC_ACCESS_URL` | `appOrigins[0]` | Required |
| `NEXT_PUBLIC_STOCK_URL` | `appOrigins[1]` | Only when the installation has Stock. Must differ from the Access URL |
| `NEXT_PUBLIC_AUTH_COOKIE_MODE` | `cookieMode` | `host-only` (default when unset), `shared`, or `rhino-legacy` |
| `NEXT_PUBLIC_AUTH_COOKIE_DOMAIN` | `cookieDomain` | Only with `shared` |
| `NEXT_PUBLIC_SUPABASE_URL` | — | Optional for the package, checked in every mode when passed: see [Supabase project URL](#supabase-project-url) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | — | Not read by the package; the app passes it to Supabase |
| `NEXT_PUBLIC_BRAND_*` | — | Access branding. Never read by the package and never used for access, cookie or redirect decisions |

Empty strings count as unset. A missing or invalid value throws `AuthDeploymentError` with the variable's name (`NEXT_PUBLIC_STOCK_URL: must use https …`); there is no default origin and no production fallback.

`rhino-legacy` requires `NEXT_PUBLIC_CUSTOMER_ID=rhino` and no cookie domain; any URLs present are still validated, the project URL included. It returns `undefined`, and every function given `undefined` behaves as in 0.9.x.

**Build time.** Next.js inlines `NEXT_PUBLIC_` values into client bundles at build time, and only for literal `process.env.NEXT_PUBLIC_X` references, so `lib/auth/deployment.ts` lists each variable by name (verified in a built consumer: no `process.env.NEXT_PUBLIC_*` reference remains in the client chunks). Consequences:

- A build carries its settings. Each environment needs its own values and its own build; promoting a build to another host makes the proxy answer `400` there instead of serving it with the wrong settings.
- Validate in `next.config.ts` so a build with missing or invalid settings fails before anything is inlined (verified: `next build` stops with `AuthDeploymentError: NEXT_PUBLIC_CUSTOMER_ID: is required`).

## Supabase project URL

Since `0.10.2`, one rule for `authDeploymentFromEnv` (every mode, field `NEXT_PUBLIC_SUPABASE_URL`) and for `createAuthProxy` and `updateAuthSession` with a deployment (field `supabaseUrl`). It is a check of the text: no request is ever made.

**Shape.** The project's origin and nothing else, written as the browser shows it: scheme, hostname, any non-default port, and at most one trailing slash. Letter case may differ, as in app origins. Refused:

- credentials, even empty (`https://@host`);
- a path, a query or a fragment, even an empty `?` or `#`;
- dot segments, percent-encoding, backslashes, whitespace, non-ASCII (use punycode);
- what the URL parser would quietly repair: missing or extra slashes, a default, empty or zero-padded port, IPv4 in short, hexadecimal, octal or decimal form, long IPv6 forms;
- a trailing dot, a single-label hostname other than `localhost`, any IP address that is not loopback, and malformed names, under `.localhost` too (`http://.localhost`, `http://a_b.localhost`). App origins follow the same rule for names.

`https://<ref>.supabase.co` and custom domains (`https://auth.customer-a.example`, with or without a port) are accepted. `/auth/v1` and `/rest/v1` are added by supabase-js, never by the setting.

**Local or hosted.** Loopback for a project is `localhost`, `*.localhost`, `127.0.0.0/8` and `[::1]`, over http or https, on any port. App origins stay limited to `localhost` and `*.localhost`. The check reads the name only: a public DNS name that resolves to a loopback or private address cannot be recognized without a lookup, and passes as hosted.

| Apps | Loopback project | Hosted https project | Hosted http project |
| --- | --- | --- | --- |
| Hosted (`https://`), previews included | refused | accepted | refused |
| Loopback test origins | accepted | refused | refused |
| `rhino-legacy`, `NEXT_PUBLIC_SITE_URL` given | as its site URL, by the two rows above | as its site URL | refused |
| `rhino-legacy`, no site URL, and every Access or Stock URL given is loopback | accepted | refused | refused |
| `rhino-legacy`, no site URL otherwise | accepted | accepted | refused |

**Why `rhino-legacy` without a site URL is not compared.** Rhino's production leaves `NEXT_PUBLIC_SITE_URL` unset, and hosted Access and Stock URLs are the addresses of Rhino's apps, not proof of where this build runs: Stock's local test instance keeps `NEXT_PUBLIC_STOCK_URL` on production, for its labels, with a local project. Guessing "hosted" would refuse it; guessing "local" would refuse production. Set `NEXT_PUBLIC_SITE_URL` to have the pair checked.

**Compatibility.** Tightened, so a setting that passed before can now stop a build:

- a project URL that is not a plain origin;
- a loopback app with a hosted project, in deployment mode and in `rhino-legacy` when the site URL is loopback or, without one, when every app URL given is. To run Rhino code locally against the hosted project on purpose, leave `NEXT_PUBLIC_SITE_URL` unset and the app URLs on Rhino's own addresses.
- a hosted project on an IP address or a single-label name.

Apps that pass no `deployment` and do not call `authDeploymentFromEnv` see no change: their proxy still takes any URL, as in 0.9.x. Messages name the field and never repeat the value; since `0.10.2` that includes app origins, whose "must be written canonically" message used to show the corrected origin.

Not the package's job, and still the app's: that the key is a public key of this project, that a customer does not use Rhino's project, and that the URL is present at all.

## Configurations

Synthetic values. Supabase URLs and keys come from each customer's own stack or project; never commit them, and never reuse another project's local stack.

### A: Access with Rhino-compatible Stock (`customer-a`)

```bash
# Access (port 3301)
NEXT_PUBLIC_CUSTOMER_ID=customer-a
NEXT_PUBLIC_SITE_URL=http://localhost:3301
NEXT_PUBLIC_ACCESS_URL=http://localhost:3301
NEXT_PUBLIC_STOCK_URL=http://localhost:3201
NEXT_PUBLIC_AUTH_COOKIE_MODE=host-only
NEXT_PUBLIC_SUPABASE_URL=<customer-a local API URL>
NEXT_PUBLIC_SUPABASE_ANON_KEY=<customer-a local anon key>

# Stock (port 3201): the same, except
NEXT_PUBLIC_SITE_URL=http://localhost:3201
```

### B: Access with standalone Stock (`customer-b`)

```bash
# Access (port 3302)
NEXT_PUBLIC_CUSTOMER_ID=customer-b
NEXT_PUBLIC_SITE_URL=http://localhost:3302
NEXT_PUBLIC_ACCESS_URL=http://localhost:3302
NEXT_PUBLIC_STOCK_URL=http://localhost:3202
NEXT_PUBLIC_AUTH_COOKIE_MODE=host-only
NEXT_PUBLIC_SUPABASE_URL=<customer-b local API URL>
NEXT_PUBLIC_SUPABASE_ANON_KEY=<customer-b local anon key>

# Stock (port 3202): the same, except
NEXT_PUBLIC_SITE_URL=http://localhost:3202
```

### C: Access only (`customer-c`)

```bash
NEXT_PUBLIC_CUSTOMER_ID=customer-c
NEXT_PUBLIC_SITE_URL=http://localhost:3303
NEXT_PUBLIC_ACCESS_URL=http://localhost:3303
# No NEXT_PUBLIC_STOCK_URL: Stock is not part of this installation, and no
# destination on a Stock origin is accepted.
NEXT_PUBLIC_AUTH_COOKIE_MODE=host-only
NEXT_PUBLIC_SUPABASE_URL=<customer-c local API URL>
NEXT_PUBLIC_SUPABASE_ANON_KEY=<customer-c local anon key>
```

### Legacy Rhino

```bash
NEXT_PUBLIC_CUSTOMER_ID=rhino
NEXT_PUBLIC_AUTH_COOKIE_MODE=rhino-legacy
# No NEXT_PUBLIC_AUTH_COOKIE_DOMAIN. Existing variables stay as they are.
```

`deployment` is `undefined`: the session cookie keeps its default name (`sb-<project-ref>-auth-token`), the zone scope (`app.rhinoautoglass.mx` on zone hosts, host-only on `*.vercel.app` and localhost), and the `rhino-auth-set-password` cookie. Rhino SSO across the zone and the `rhino-access.vercel.app` `/api` alias keep working. An app can also stay on 0.9.x-style code with no new variables at all; the deployment mode exists for new customers.

### Hosted, shared session (one sign-in for Access and Stock)

```bash
NEXT_PUBLIC_CUSTOMER_ID=customer-a
NEXT_PUBLIC_SITE_URL=https://access.apps.customer-a.example   # Stock: https://stock.apps.customer-a.example
NEXT_PUBLIC_ACCESS_URL=https://access.apps.customer-a.example
NEXT_PUBLIC_STOCK_URL=https://stock.apps.customer-a.example
NEXT_PUBLIC_AUTH_COOKIE_MODE=shared
NEXT_PUBLIC_AUTH_COOKIE_DOMAIN=apps.customer-a.example
```

`apps.customer-a.example` must be dedicated to this installation's apps: the public website (`customer-a.example`, `www.customer-a.example`) is outside it and never receives the cookie. Refused domains: `vercel.app` and other hosting suffixes, apex domains, the Rhino domain, any domain not containing every app origin.

### Hosted, host-only, and previews

Leave `NEXT_PUBLIC_AUTH_COOKIE_MODE` unset (or `host-only`) and `NEXT_PUBLIC_AUTH_COOKIE_DOMAIN` unset. A preview environment gets its own fixed origin (a branch alias or preview domain) as its `NEXT_PUBLIC_SITE_URL` and app URL; random per-commit preview hosts do not match and get `400`. A preview's origin differs from production's, so its cookie name does too, even under the same customer ID.

### Local shared mode

```bash
NEXT_PUBLIC_SITE_URL=http://access.customer-a.localhost:3301
NEXT_PUBLIC_ACCESS_URL=http://access.customer-a.localhost:3301
NEXT_PUBLIC_STOCK_URL=http://stock.customer-a.localhost:3201
NEXT_PUBLIC_AUTH_COOKIE_MODE=shared
NEXT_PUBLIC_AUTH_COOKIE_DOMAIN=customer-a.localhost
```

Verified in Chrome (2026-12-26): it stores the `Domain=customer-a.localhost` cookie, and one sign-in and one sign-out cover both apps. Other browsers are untested.

## Cookies

| Cookie | Name | Attributes |
| --- | --- | --- |
| Session (host-only) | `sb-<customerId>-<hash of siteOrigin>-auth-token`, chunks `.0`, `.1`, … | `Path=/; SameSite=Lax`, `Secure` on https, no `Domain`, 400 days (Supabase default), readable by JS (Supabase default) |
| Session (shared) | `sb-<customerId>-auth-token`, chunks as above | As above plus `Domain=<cookieDomain>` |
| PKCE verifier | `<session name>-code-verifier` | Same options as the session, written by the browser client, read by the callback |
| Set-password | `sb-<customerId>-<hash of siteOrigin>-set-password` | `HttpOnly; Path=/; SameSite=Lax; Max-Age=1800`, `Secure` on https, always host-only |

For the local profiles:

| App | Session cookie | Set-password cookie |
| --- | --- | --- |
| A Access `localhost:3301` | `sb-customer-a-4ab33efb-auth-token` | `sb-customer-a-4ab33efb-set-password` |
| A Stock `localhost:3201` | `sb-customer-a-a74a6fa0-auth-token` | `sb-customer-a-a74a6fa0-set-password` |
| B Access `localhost:3302` | `sb-customer-b-4bb3408e-auth-token` | `sb-customer-b-4bb3408e-set-password` |
| B Stock `localhost:3202` | `sb-customer-b-aa4a7459-auth-token` | `sb-customer-b-aa4a7459-set-password` |
| C Access `localhost:3303` | `sb-customer-c-4cb34221-auth-token` | `sb-customer-c-4cb34221-set-password` |

Read names from `getAuthCookieOptions(host, deployment).name` instead of hard-coding them; any change of the site origin changes the hash.

Why the hash: browsers ignore ports for cookies, so every app on `localhost` sees every other app's cookies. Without it, two local Supabase stacks on `127.0.0.1` both produce `sb-127-auth-token` and replace each other's session (shown by the session matrix test).

Rules the package keeps:

- Every writer uses the same options: browser client, server client, proxy refresh, proxy clearing, PKCE verifier. The proxy and callback compute them themselves; the app's clients must pass `getAuthCookieOptions(host, deployment)`.
- Only the installation's own names are ever written or deleted. Other installations' cookies, `sb-127-auth-token` and `rhino-auth-set-password` are never touched, even when the browser sends them.
- The proxy clears the session cookies (all chunks) when Supabase reports `refresh_token_not_found`, and deletes the app's set-password cookie when no session is present or a different user is signed in.
- No migration: changing the mode or the site origin changes the name. Users sign in once more; the old cookies are inert and expire on their own. Nothing deletes them, so no installation can clear another's session by mistake.
- Sign-out: `supabase.auth.signOut({ scope: 'local' })` ends this app's session only. The default `global` scope revokes every refresh token of the user in the project; in host-only mode the other app of the installation then keeps working until its access token expires (an hour at most) and is signed out at its next refresh. In shared mode one sign-out ends the shared cookie for all apps.

## Code

All of this was built with `next build` (Next.js 16.5.3, React 19.2.3) in a disposable consumer against the packed tarball and served with `next start`.

### `lib/auth/deployment.ts`

```ts
import { authDeploymentFromEnv } from '@rhino-automotive-glass/auth-ui/deployment'

// Literal process.env references: Next.js inlines NEXT_PUBLIC_ values into
// client bundles at build time only when written out like this.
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

Its type is `AuthDeployment | undefined`; `undefined` means Rhino legacy mode.

### `next.config.ts`

```ts
import type { NextConfig } from 'next'
import { authDeploymentFromEnv, type AuthDeploymentEnv } from '@rhino-automotive-glass/auth-ui/deployment'

// Fails `next build` and `next dev` when the settings are missing or invalid.
authDeploymentFromEnv(process.env as AuthDeploymentEnv)

const nextConfig: NextConfig = {}
export default nextConfig
```

Next.js resolves `next.config.ts` imports as CommonJS, so it calls the package (which has a `require` export) rather than importing the app's TypeScript module. The cast is needed because `process.env`'s type shares no declared key with `AuthDeploymentEnv` (TypeScript error TS2559); `AuthDeploymentEnv` deliberately has no index signature, so a misspelled key in `lib/auth/deployment.ts` is a type error.

### Browser client

```ts
import { createBrowserClient } from '@supabase/ssr'
import { getAuthCookieOptions } from '@rhino-automotive-glass/auth-ui/deployment'
import { deployment } from '@/lib/auth/deployment'

export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      // window is missing while a client component renders on the server;
      // the options then come from the deployment alone.
      cookieOptions: getAuthCookieOptions(
        typeof window === 'undefined' ? undefined : window.location.host,
        deployment,
      ),
    },
  )
}
```

Use `window.location.host` (with the port): on `localhost` the hostname alone cannot tell the apps apart. On a host that is not the site, the call throws instead of writing cookies there.

### Server client

```ts
import { createServerClient } from '@supabase/ssr'
import { cookies, headers } from 'next/headers'
import { getAuthCookieOptions } from '@rhino-automotive-glass/auth-ui/server'
import { deployment } from '@/lib/auth/deployment'

export async function createClient() {
  const cookieStore = await cookies()
  const host = (await headers()).get('host')

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      // Throws AuthDeploymentError for a host that is not the site; the
      // proxy has already answered 400 to such requests.
      cookieOptions: getAuthCookieOptions(host, deployment),
      cookies: {
        getAll() {
          return cookieStore.getAll()
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options))
          } catch {
            // A server component cannot set cookies; the proxy refreshes the session.
          }
        },
      },
    },
  )
}
```

### Proxy

```ts
// proxy.ts
import { createAuthProxy } from '@rhino-automotive-glass/auth-ui/server'
import { deployment } from '@/lib/auth/deployment'

export const proxy = createAuthProxy({
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL!,
  supabaseKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  deployment,
  // Access today: isProtected: (path) => !path.startsWith('/api/'),
})

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico)$).*)'],
}
```

With its own logic:

```ts
import { getAuthRedirect, updateAuthSession } from '@rhino-automotive-glass/auth-ui/server'
import type { NextRequest } from 'next/server'
import { deployment } from '@/lib/auth/deployment'

export async function proxy(request: NextRequest) {
  // Run this first: it is also the host check. App logic placed before it
  // (CORS, /api/* tokens) runs on any host; guard it with isDeploymentHost.
  const session = await updateAuthSession(request, {
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL!,
    supabaseKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    deployment,
  })
  if (session.rejected) return session.response // 400: not this app's host

  // …the app's own handling…

  const redirect = getAuthRedirect(request, session, { isProtected: (path) => !path.startsWith('/api/') })
  if (redirect) return redirect
  return session.response
}
```

`createAuthProxy` validates the deployment, the Supabase URL and the route options when the module loads.

### Callback

```ts
// app/auth/callback/route.ts
import { createAuthCallbackHandler } from '@rhino-automotive-glass/auth-ui/server'
import { createClient } from '@/lib/supabase/server'
import { deployment } from '@/lib/auth/deployment'

export const GET = createAuthCallbackHandler({ createClient, deployment })
```

### Pages

```tsx
'use client'
import { ForgotPasswordScreen, LoginScreen, SignupScreen } from '@rhino-automotive-glass/auth-ui'
import { deployment } from '@/lib/auth/deployment'
import { createClient } from '@/lib/supabase/client'

export function Login({ redirectTo }: { redirectTo?: string }) {
  // redirectTo usually comes from ?next=; anything off the site becomes '/'.
  return <LoginScreen supabase={createClient()} deployment={deployment} redirectTo={redirectTo} />
}
export function ForgotPassword() {
  // The email links to the site's /auth/callback, never to window.location.origin.
  return <ForgotPasswordScreen supabase={createClient()} deployment={deployment} />
}
export function Signup() {
  return <SignupScreen supabase={createClient()} deployment={deployment} />
}
```

`/reset-password` (`ResetPasswordScreen` or `UpdatePasswordForm`) needs no deployment prop: it uses the recovery session the callback stored.

### Sign-out

```ts
'use server'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'

export async function signOut() {
  const supabase = await createClient()
  await supabase.auth.signOut({ scope: 'local' }) // this app only; see Cookies
  redirect('/login')
}
```

### Invitations and other emails sent by the server

```ts
import { getAuthCallbackUrl } from '@rhino-automotive-glass/auth-ui/server'
import { deployment } from '@/lib/auth/deployment'

// Lands on this app's /reset-password:
const redirectTo = getAuthCallbackUrl(deployment!)
// Or on Stock's, from Access; throws when Stock is not part of the installation:
const toStock = getAuthCallbackUrl(deployment!, { origin: process.env.NEXT_PUBLIC_STOCK_URL! })

await admin.auth.admin.inviteUserByEmail(email, { redirectTo })
```

In legacy mode (`deployment` undefined) Access keeps its current `getSiteUrl()` / `INVITE_APP_URL` logic. Each `…/auth/callback` must also be in the Supabase project's redirect URL allowlist.

### Links to the other app

```ts
import { resolveAuthRedirect } from '@rhino-automotive-glass/auth-ui/deployment'

// The absolute URL when it is an app of this installation, otherwise '/'.
const href = resolveAuthRedirect(candidate, deployment!, { allowAppOrigins: true })
```

Pass `allowAppRedirect` to `LoginForm` or `LoginScreen` only on a page that may send users on to the other app after signing in.

## Behavior

### Proxy

| Request | Result |
| --- | --- |
| The `Host` header (the URL host when there is none) is not the site (another port, `127.0.0.1`, `[::1]`, another app of the installation, a foreign or malformed host, a trailing dot) | `400`, body `Esta dirección no corresponde a esta aplicación.`, `Cache-Control: private, no-store`. No cookie is read or written; `session.rejected` is `true`, `session.claims` `null` |
| Site, signed out, protected path | Redirect to the site's login path, `Cache-Control: private, no-store` |
| Site, signed in, guest-only path | Redirect to the home path |
| Site, `/reset-password` | Allowed while the app's set-password cookie names the signed-in user (30 minutes after a recovery or invite link); otherwise home |
| Expired session | Refreshed; new cookies under the same name on the response and on redirects |
| `refresh_token_not_found` | The installation's session cookies (all chunks) are deleted; treated as signed out |

`Host` is compared after lowercasing and removing the default port. The request URL is not compared when a `Host` header is present, because `next start` and `next dev` build it from the hostname the server is bound to. A reverse proxy in front of the app must pass the public `Host` through. `X-Forwarded-Host` is not read; under `next start` it did not change the request URL either. Redirects are built from the site origin; `next start` sends same-origin redirects with a relative `Location` (`/login`), which the browser resolves against the site, the only host that gets one.

### Callback

| Link | Result |
| --- | --- |
| Request for another host | `400` before any Supabase call; `onError({ reason: 'wrong_host' })` |
| A repeated `token_hash`, `type`, `code` or `next` | `/login?error=link_invalid` before any Supabase call; `reason: 'ambiguous_link'` |
| `token_hash` + `type=recovery` or `invite` | `verifyOtp`, then the site's `/reset-password` with the app's set-password cookie; `next` cannot skip it |
| `token_hash` + `signup`, `email`, `magiclink`, `email_change` | `verifyOtp`, then `next` (same origin, checked after normalization) or `/` |
| `code` (PKCE) from a password reset (`redirectType: 'recovery'`) | `exchangeCodeForSession`, then `/reset-password` with the set-password cookie (the 0.9.2 fix, kept) |
| Other `code` | `exchangeCodeForSession`, then `next` or `/` |
| `?error=` from Supabase, a rejected token or code, an unsupported type | `/login?error=link_invalid` |
| Nothing to verify | `/login?error=link_incomplete` |

All destinations are on the site origin; responses carry `Cache-Control: private, no-store`. Error codes and the Spanish messages are unchanged. `resetPasswordPath` and `loginPath` must be plain same-origin paths (no query, fragment or dot segments) or the handler throws when created.

### Redirect values

`resolveAuthRedirect` and the forms refuse: values over 2048 characters, control characters, backslashes, surrounding spaces, schemes other than http(s), credentials, `//host`, and paths that leave the origin when parsed again (`/.//host`, `/%2e//host`, `/x/..//host`). Same-origin absolute URLs become paths. Another app origin of the installation is returned as an absolute URL only with `allowAppOrigins`. Everything else becomes the fallback (`/`).

Email redirects (`redirectTo` on the signup and forgot-password forms with a deployment) must be absolute URLs on an app origin; anything else shows the form's generic error, sends no request and leaves the CAPTCHA token unspent.

### Also in 0.10.0, without a deployment

`safeRedirectPath` now parses the result again, so `/.//evil.example`, `/%2e//evil.example` and `/x/..//evil.example` fall back to `/`. In 0.9.2 they returned `//evil.example`; through the callback's `next`, `0.9.2` redirected `…/auth/callback?token_hash=…&type=signup&next=/.//evil.example` to `https://evil.example/` (reproduced against the published 0.9.2 tarball). This is the only behavior change for apps that pass no deployment.

## Deviations from the proposed API

1. `NEXT_PUBLIC_AUTH_COOKIE_MODE` takes a third value, `rhino-legacy`, the explicit opt-in to 0.9.x behavior. Rhino's two-host setup (zone plus the `rhino-access.vercel.app` `/api` alias) cannot be one strict origin, and an implicit fallback would hide misconfiguration.
2. A third entry point, `/deployment`: one module must build the deployment for the proxy, route handlers, client components and `next.config.ts`, and neither existing entry can be imported by all of them.
3. Helpers beyond `getAuthCookieOptions(host, deployment)`: `authDeploymentFromEnv`, `createAuthDeployment`, `getAuthCallbackUrl`, `resolveAuthRedirect`, `isDeploymentHost`, `AuthDeploymentError`, `RHINO_LEGACY_COOKIE_MODE`.
4. `deployment` props on the login, signup and forgot-password forms and screens, and `allowAppRedirect` on `LoginForm` and `LoginScreen`: the browser cannot otherwise know the site or the trusted destinations.
5. `AuthSession.deployment` and `AuthSession.rejected`, and failure reasons `wrong_host` and `ambiguous_link`.
6. The host-only session name includes a hash of the site origin, not only the customer ID, so Access and Stock on one hostname (or any two local apps) keep separate sessions.
7. Loopback origins are `localhost` and `*.localhost` only; `127.0.0.1` and `[::1]` are refused.
8. No `cookieName` override: the name always follows from the settings.

## Local testing of Access and Stock

For the app agents. The package side is done; this is what to run in each app.

1. Work in a separate worktree or branch of the app, never in another agent's checkout. Read the approval record before formal integration.
2. Install the published package into that worktree (the `.npmrc` and `NPM_TOKEN` setup is in the [README](../README.md)):
   ```bash
   npm install @rhino-automotive-glass/auth-ui@^0.10.2
   ```
   To test an unreleased change instead, install an `npm pack` tarball of the package branch into the worktree, and do not commit the resulting `file:` dependency.
3. Add `lib/auth/deployment.ts`, the `next.config.ts` check, both Supabase clients, the proxy, the callback and the `deployment` props as in [Code](#code). Replace Access's `siteUrl.ts` origin logic with `getAuthCallbackUrl` in deployment mode; keep it for legacy mode.
4. Start the Platform's local stacks for the profile under test, following the Platform docs. Confirm that the Supabase URL you use belongs to that profile's stack (for example by its container names) before sending it anything: another project's stack may already listen on the default port `54321`.
5. Put the profile's settings ([Configurations](#configurations)) in an untracked `.env.local` of the worktree, with that stack's URL and anon key. Never commit it or paste it into reports.
6. Start each app on its profile port, for example `npx next dev -p 3301` for A Access and `-p 3201` for A Stock; B on 3302/3202; C on 3303.
7. Request checks (expected results in brackets):
   ```bash
   curl -sI http://localhost:3301/                                         # [307 Location /login]
   curl -sI http://localhost:3301/ -H 'Host: 127.0.0.1:3301'                # [400]
   curl -sI http://localhost:3301/ -H 'Host: localhost:3302'                # [400]
   curl -sI 'http://localhost:3301/auth/callback'                          # [307 /login?error=link_incomplete]
   curl -sI 'http://localhost:3301/auth/callback?code=a&code=b'            # [307 /login?error=link_invalid]
   curl -sI http://localhost:3301/ -H 'Cookie: sb-customer-b-4bb3408e-auth-token=x'  # [307 /login, no Set-Cookie]
   ```
8. Browser checks, in one browser profile with synthetic users from the local stacks and the stacks' local mail viewer:
   - Sign in to A Access and to B Access with the same email: both stay signed in; the cookies are the names in [Cookies](#cookies).
   - A Stock asks for its own sign-in (host-only). Signing out of A Access with `scope: 'local'` leaves B Access and A Stock signed in.
   - Forgot password on A Access: the email link opens `http://localhost:3301/auth/callback…` and lands on `/reset-password`; the new password works; once the 30 minutes have passed, or after another user signs in, `/reset-password` sends a signed-in user home.
   - Invite a user from A Access to Stock: the link lands on A Stock's `/reset-password`.
   - Open an A link with B's port: that is B's own address, so B refuses the token (`/login?error=link_invalid`) and the link still works in A. The same link on `127.0.0.1`: `400`. Visit `/login?next=//evil.example` and `/login?next=/.//evil.example`, sign in: you land on `/`.
   - Identical inventory IDs in A and B: each app shows only its own customer's data (an app and database check, outside this package).
9. Tear down: stop only the servers and stacks you started, by process ID; delete `.env.local` if you created it; restore `package.json` and the lockfile.

## Still needs a real consumer or browser

- Browsers other than Chrome. In Chrome, two simultaneous sessions on `localhost` ports, cookie chunking, sign-out, invites and both kinds of recovery link pass against real Supabase Auth servers (see the addendum in `PHASE-2C-VERIFICATION.md`).
- Shared mode with a `*.localhost` cookie domain in browsers other than Chrome.
- Hosted HTTPS: `Secure` cookies and a dedicated shared domain on real TLS; Vercel's `Host` handling and preview aliases.
- Access and Stock themselves: their own proxies (Stock's custom proxy, Access's `/api` handling), `siteUrl.ts`, admin invites, branding kept separate, and their test suites (Playwright uses `localhost:3100` for Stock today).
- A complete Supabase stack per customer: the browser test used real Auth servers, without the database API or row-level security.
