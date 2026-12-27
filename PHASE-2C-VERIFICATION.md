# Phase 2C verification: shared authentication package

Technical verification of `@rhino-automotive-glass/auth-ui` `0.10.0-phase2c.1`, released as `0.10.0`: the additive deployment contract that Access and Stock will use. The contract itself, with configuration and code examples, is in [`docs/phase-2-auth-contract.md`](docs/phase-2-auth-contract.md).

**Status.** Technical verification by the author. No independent review is recorded here. The maintainer asked for the release, so it was merged and published as `0.10.0` (see [Release](#release)). The Platform's Phase 1C independent approval was still **pending** at release time. Nothing here claims or changes that approval, and the Phase 1C release lock and migrations were not touched.

## Verified artifact

Everything below was run against this local prerelease pack:

| Field | Value |
| --- | --- |
| Tarball | `.local/phase-2c/rhino-automotive-glass-auth-ui-0.10.0-phase2c.1.tgz`, git-ignored, never published |
| Version | `0.10.0-phase2c.1` |
| SHA-256 | `6e975ce2c0d8dfa1ed7903885e305bf5ead3297bb022960c0f980a9852218bde` |
| npm shasum (SHA-1) | `f0676cab21dc46915f1012b7fae06141b3b1b5dd` |
| npm integrity | `sha512-RzHo6dx4O+v+QV2v2Iu2GwLjnRpI5Bl6x+HJMkpdD5J5O9syMgGIwxyeuImqGkNabfN/PJXQoSS4lccOvUvQ4w==` |
| Size | 57,482 bytes, 19 files (`README.md`, `package.json`, `dist/*`) |

`.local/` is in `.gitignore` (added in this change). An earlier pack of the same version (SHA-256 `4d2b234c…9e3b`) was superseded by the SignupForm fix below and deleted.

## Baseline and environment

| Item | Value |
| --- | --- |
| Package baseline | `08af9b6` (`main`, 0.9.2); the work is on branch `feat/deployment-contract` |
| Platform | `5a249bb`, read only (`docs/phase-2-handoff.md`, `PHASE-1C-VERIFICATION.md`, `docs/customer-configuration.md`, `profiles/*.example.json`) |
| Access | `f1372c2`, read only (proxy, callback, `siteUrl.ts`, clients, sign-out, branding, `next.config.ts`, platform docs); no environment files |
| Stock | read only (proxy, sign-out action, Playwright config); its checkout moved to `80d51a0` on 2026-12-26 while this work ran (the brief named `b54a26c`); no environment files |
| Tooling | Node 26.8.1, npm 11.19.0, macOS (Darwin 27.2.0), TypeScript 5.9.3, Vitest 5.1.2, jsdom 30.1.3 |
| Package test dependencies | Next.js 16.5.1, React 18.3.1, `@supabase/ssr` 0.8.0, `@supabase/supabase-js` 2.120.0 |
| Disposable consumer | Next.js 16.5.3, React 19.2.3 (the versions Access uses), same Supabase versions |

Next.js guides read before coding, from `node_modules/next/dist/docs/`: environment variables (build-time inlining of `NEXT_PUBLIC_` values), the `proxy` file convention, `next.config.ts` (TypeScript config, CommonJS resolution). Source read for behavior: `next/dist/server/web/next-url.js` (rewrites `127.0.0.1` and `[::1]` to `localhost`), `spec-extension/request.js`, and `@supabase/ssr` 0.8.0's cookie option merging and storage key.

## Commands and results

Final run, in the repository root:

| Command | Result |
| --- | --- |
| `npm run typecheck` | Pass |
| `npm test` | Pass: 525 tests in 23 files |
| `npm run build` | Pass |
| `npm run check:dist` | `@rhino-automotive-glass/auth-ui@0.10.0-phase2c.1: dist OK` |
| `npm run check:skill` | Pass |
| `npm pack --dry-run` | 19 files: `README.md`, `package.json`, `dist/*` (three entries, ESM and CJS, `.d.ts` and `.d.cts`, `styles.css`); no tests, sources or `.local` |
| `npm pack --pack-destination .local/phase-2c` | The artifact above |

## Tests

| | Files | Tests |
| --- | --- | --- |
| Baseline `08af9b6`, run from a `git archive` copy | 18 | 213, all pass |
| Now | 23 | 525, all pass |

The 18 existing test files still pass. The only edit to any of them is 8 added cases in `src/lib/safe-redirect.test.ts`; `git diff --numstat` shows 0 deleted lines in existing test files.

| New file | Tests | Covers |
| --- | --- | --- |
| `src/lib/deployment.test.ts` | 178 | Validation of every field and variable, cookie names and options, host matching, redirect resolution, callback and email URLs, `authDeploymentFromEnv` for A, B, C, shared, legacy and every refusal |
| `src/server/callback-deployment.test.ts` | 48 | Wrong host and spoofed `Host` before any exchange, token-hash and PKCE recovery and invite, `next` handling including dot segments, repeated parameters, failure codes, set-password cookie attributes, configuration errors |
| `src/server/proxy-deployment.test.ts` | 41 | Host checks (URL and `Host` header), cookie names and options, neighbours' cookies untouched, stale-session and set-password clearing, redirects from the configured origin, configuration errors |
| `src/components/deployment-forms.test.tsx` | 23 | Forgot-password, signup and login forms and screens with a deployment: site callback rather than the page origin, refusals send nothing and keep the CAPTCHA token, `allowAppRedirect`, legacy behavior |
| `src/test/session-matrix.test.ts` | 14 | Real `@supabase/ssr` and supabase-js clients in jsdom windows sharing one cookie jar, against an in-memory synthetic Auth service per project; two projects on `127.0.0.1`. Legacy collision, A and B side by side, Access and Stock separated, sign-out (browser and server), refresh, stale refresh tokens, PKCE recovery with verifier cookies, shared mode, legacy Rhino scope |

Tests that the checks can fail:

- The 0.9.2 `safe-redirect.ts` (from `git show 08af9b6:…`) fails 7 of the new safe-redirect tests.
- Mutations, each restored byte for byte (`cmp`) afterwards. Each was caught by the given number of failing tests:

  | Mutation | Failing tests |
  | --- | --- |
  | Host-only cookie name without the app hash | 4 |
  | Names without the customer ID | 11 |
  | Proxy host check removed | 10 |
  | `safeRedirectPath` re-check removed | 8 |
  | Callback host check removed | 6 |
  | SignupForm CAPTCHA ordering reverted | 1 |

Fixtures: synthetic customers (`customer-a`, `customer-b`, `customer-c`), `*.example` and `localhost` origins, fake users, fake tokens. Tests make no network requests: Supabase is mocked or `fetch` is replaced by the in-memory service, which throws for any other URL.

## Disposable consumer smoke tests

Two disposable consumers, outside the repository: `new` installed the final tarball, and `old` installed the published 0.9.2 tarball. Neither touches any sibling checkout.

| Check | Result |
| --- | --- |
| `npm install <tarball>` | Lockfile integrity equals the artifact's sha512 |
| ESM `import` and CJS `require` of all entries | Pass. Export counts: main 24 (0.9.2: 17), `/server` 21 (14), `/deployment` 11. On 0.9.2, `/deployment` gives `ERR_PACKAGE_PATH_NOT_EXPORTED`, as expected |
| 0.9.2-style code (`legacy-usage.tsx`: one-argument `getAuthCookieOptions`, `createAuthProxy` and `createAuthCallbackHandler` without deployment, `updateAuthSession` + `getAuthRedirect`, every form and screen) | Compiles unchanged against both tarballs. Checked with `moduleResolution` set to `bundler` and to `nodenext`, under ESM and CJS |
| New API under `nodenext`, ESM and CJS | Compiles against the new tarball; fails against 0.9.2, as expected |
| `next build` of a Next.js 16.5.3 app with A Access settings, using the contract: `lib/auth/deployment.ts`, the `next.config.ts` check, both clients, `createAuthProxy`, callback, login, signup and forgot-password screens, server-action and route sign-out | Pass. Client chunks contain the inlined values and no `process.env.NEXT_PUBLIC_*` reference |
| `next build` with no settings | Fails: `AuthDeploymentError: NEXT_PUBLIC_CUSTOMER_ID: is required` |
| `next build` with `shared` on `vercel.app` | Fails: `NEXT_PUBLIC_AUTH_COOKIE_DOMAIN: must not be on a shared hosting suffix` |
| Same calls, old vs new (13 hosts × 2 entries, 13 redirect values, a 36-case route matrix, 9 open paths, 30 callback links, 10 proxy requests with real `@supabase/ssr` and stubbed `fetch`) | Identical, except the 5 outputs listed below, all from the open-redirect fix |

The five differences:

| Input | 0.9.2 | 0.10.0 |
| --- | --- | --- |
| `safeRedirectPath('/.//evil.example')` | `//evil.example` | `/` |
| `safeRedirectPath('/%2e//evil.example')` | `//evil.example` | `/` |
| `safeRedirectPath('/x/..//evil.example')` | `//evil.example` | `/` |
| Callback `https://app.example/auth/callback?token_hash=h&type=signup&next=/.//evil.example` | `Location: https://evil.example/` | `Location: https://app.example/` |
| The same link on `http://localhost:3000` | `Location: http://evil.example/` | `Location: http://localhost:3000/` |

### `next start` request matrix

The final build of the A Access consumer was served on `127.0.0.1:3301`, with its Supabase URL on a port confirmed free (`127.0.0.1:54399`). Requests were sent with curl and explicit `Host` headers.

| Request | Status | Location | Cache-Control | Set-Cookie |
| --- | --- | --- | --- | --- |
| Site, signed out, `/` | 307 | `/login` | `private, no-store` | none |
| Site, `/login` | 200 | — | Next.js dynamic default | none |
| Site host in capitals | 307 | `/login` | `private, no-store` | none |
| Host `127.0.0.1:3301` | 400 | — | `private, no-store` | none |
| Host `[::1]:3301` | 400 | — | `private, no-store` | none |
| Host `localhost:3302` (B) | 400 | — | `private, no-store` | none |
| Host `localhost:3201` (A Stock) | 400 | — | `private, no-store` | none |
| Host `evil.example` | 400 | — | `private, no-store` | none |
| Host `localhost:3301/x` | 400 | — | `private, no-store` | none |
| Host `localhost.:3301` | 400 | — | `private, no-store` | none |
| `X-Forwarded-Host: evil.example` | 307 | `/login` | `private, no-store` | none |
| Callback via Host `127.0.0.1` | 400 | — | `private, no-store` | none |
| Callback, no parameters | 307 | `http://localhost:3301/login?error=link_incomplete` | `private, no-store` | none |
| Callback, `type` repeated | 307 | `…/login?error=link_invalid` | `private, no-store` | none |
| Callback, `code` repeated | 307 | `…/login?error=link_invalid` | `private, no-store` | none |
| Callback, Supabase `?error=` | 307 | `…/login?error=link_invalid` | `private, no-store` | none |
| Callback, token, Supabase unreachable | 307 | `…/login?error=link_invalid` | `private, no-store` | none |
| Only other installations' cookies (B, A Stock, `sb-127-auth-token`) | 307 | `/login` | `private, no-store` | none |
| Stale set-password cookies (A, B, legacy), signed out | 404 (consumer has no page) | — | Next.js default | Deletes `sb-customer-a-4ab33efb-set-password` only |
| Unparseable A session cookie | 307 | `/login` | `private, no-store` | none |
| `POST /api/signout`, Host `evil.example` | 400 | — | `private, no-store` | none |

The server logged the failure reasons `missing_token`, `ambiguous_link` (twice), `link_error` and `verify_failed` (`status: 0`, `fetch failed`), with no token values. The server was stopped afterwards; nothing listens on 3301.

## Scenarios

### Passed

| Scenario | Evidence |
| --- | --- |
| Legacy callers (0.9.2-style code, no deployment) | 213 existing tests, consumer compile on both tarballs, old/new differential |
| Two independently configured customers (A, B) with the same user | Session matrix: both sessions coexist, each proxy validates against its own project |
| Overlapping local ports and one hostname | Session matrix (legacy names collide; deployment names do not); proxy, callback and `next start` refuse other ports |
| Two local Supabase projects on `127.0.0.1` | Session matrix |
| Access and Stock of one installation, host-only | Session matrix and proxy tests: separate cookies, neither reads the other's |
| Dedicated shared domain | Unit tests and session matrix: one cookie for both apps, not sent to the apex, `www`, another customer or http |
| Host-only previews; unrelated domains | Unit tests: preview origins get their own names; foreign hosts and domains refused |
| Callback failures, ambiguous links, wrong host | Callback tests, `next start` matrix |
| Token-hash recovery and invite; PKCE recovery (0.9.2 fix kept) | Callback tests, session matrix (real verifier cookies) |
| Refresh, stale sessions, `refresh_token_not_found` | Session matrix and proxy tests |
| Password setup gate and stale set-password cleanup | Proxy tests, session matrix, `next start` matrix |
| Sign-out (browser, server action, local and shared scope) | Session matrix |
| Alternate host casing, default and explicit ports, trailing dots, malformed hosts, IP literals | Unit, proxy and callback tests; `next start` matrix |
| Invalid domains (hosting suffixes, apex, Rhino domain for others, outside the apps) | Unit tests, `next build` refusal |
| Malformed paths and redirects that change origin when parsed again | Unit, safe-redirect, callback and form tests; differential |
| Browser and server exports, ESM and CJS, types | Consumer checks, `check:dist` |
| Build-time settings (inlining, failure on missing or invalid values) | Consumer `next build` |

### Failed

None in the final run. The failures met along the way are listed under Failed attempts and retries.

### Untested

- A real browser: two simultaneous sessions on `localhost` ports, real cookie sizes and chunking, real email links.
- Shared mode with a `*.localhost` cookie domain in a real browser.
- Hosted HTTPS and Vercel: `Secure` cookies, a dedicated shared domain on TLS, preview aliases, Vercel's `Host` handling.
- Real Supabase Auth stacks: verification, exchange and invites with real tokens and mail.
- Access and Stock integration: their proxies and `/api` handling, `siteUrl.ts` and invites, branding separation, their own test suites, and identical inventory IDs across customers (an app and database concern).
- Email templates and Supabase redirect allowlists per installation.

## Failed attempts and retries

1. `ReferenceError: B_STOCK_APP is not defined` in a new proxy test. A missing fixture; added.
2. The proxy accepted Host `127.0.0.1:3301` for a `localhost` site (307, expected 400). Next.js's `NextURL` rewrites `127.0.0.1` and `[::1]` to `localhost`, so the URL alone cannot tell them apart. Fix: the proxy and callback also check the raw `Host` header, and app origins may only be `localhost` or `*.localhost` (IP loopback origins refused).
3. A test expected `400` for `http://stock.apps.customer-a.example:443`. `:443` is the default port of the https site, so accepting it is correct; the test was wrong and now expects the redirect.
4. Form tests: wrong field labels, a missing `next/navigation` mock and a wrong error text, all in the test file; fixed.
5. `npm run typecheck`: the session matrix used Node-only APIs and untyped `jsdom`, and the package has neither `@types/node` nor `@types/jsdom`. Switched to Web APIs, plus a small local declaration (`src/test/jsdom.d.ts`), which is not part of `dist`.
6. Consumer `next build`:
   - TS2559 for `authDeploymentFromEnv(process.env)` in `next.config.ts`. Documented a cast. The type stays strict so that misspelled keys fail.
   - `URLPatternInput` errors came from Next.js's own declarations under `skipLibCheck: false`. Used Next.js's default, `true`.
7. Harness errors in my scripts, none in the package:
   - zsh's `path` variable overwrote `PATH`;
   - Node ESM needs `next/server.js`;
   - `AuthLayout` requires `title` and `backgroundImage`;
   - `--types ''` is invalid;
   - a name-listing script passed Stock's host to Access's deployment, and the refusal was correct.
8. Reviewing the docs found that SignupForm computed its callback URL inside the request's `try`, so a refused `redirectTo` still called `captcha.onUsed()`. Moved the computation before the request, as in ForgotPasswordForm, added a test, re-ran the full gate and repacked.

### Incident: one request reached an unrelated local stack

During the first `next start` run, the consumer's synthetic Supabase URL was `http://127.0.0.1:54321`, and I had not checked who listened there. Another project's local Supabase stack, unrelated to this work, was listening.

- What it received: one `POST /auth/v1/verify` with the fake token hash `synthetic` and `type=recovery`, from the callback-with-token case. It answered `403 otp_expired`.
- What did not happen: no sign-in and no other request.
- Effect on that stack: a failed verification creates no session and should change no data. It may have left a line in that stack's auth log. I have not inspected that stack.

Afterwards I only looked up which container owned the port (`lsof`, `docker ps`) and sent it nothing more. The final run used a port confirmed free beforehand. The local testing procedure in the contract now says to confirm a stack's ownership before using it.

## Files changed

Modified:

| File | Change |
| --- | --- |
| `src/lib/cookie-domain.ts` | `getAuthCookieOptions(host, deployment?)` overloads; the one-argument path is the 0.9.2 logic unchanged |
| `src/lib/safe-redirect.ts` | Re-parses the result (open-redirect fix) |
| `src/server/proxy.ts` | Optional `deployment`: host checks, deployment cookie names and options, scoped clearing, set-password cleanup, rejected sessions, origin-built redirects |
| `src/server/callback.ts` | Optional `deployment`: host checks before any client, site-origin destinations, ambiguous links, no-store, validated paths |
| `src/server/set-password.ts` | Per-deployment set-password cookie name; legacy name kept |
| `src/components/LoginForm.tsx`, `SignupForm.tsx`, `ForgotPasswordForm.tsx` | `deployment` (and `allowAppRedirect` on login); email URLs from the deployment, computed before any request |
| `src/components/LoginScreen.tsx`, `SignupScreen.tsx`, `ForgotPasswordScreen.tsx` | Pass the new props through |
| `src/types.ts`, `src/index.ts`, `src/server/index.ts` | New props, names and types |
| `vite.config.ts`, `package.json`, `package-lock.json` | `./deployment` entry (ESM, CJS, types); version `0.10.0-phase2c.1` for verification, `0.10.0` for release |
| `scripts/check-dist.mjs` | Checks the third entry and every chunk it loads: no React, Next.js, Supabase or `'use client'` |
| `scripts/skill-check/tsconfig.json` | Maps the `/deployment` entry, so a skill asset may import it |
| `skills/rhino-auth-ui/SKILL.md` | 0.10.0 as the minimum, the redirect fix, deployment-mode rules and failures (release step) |
| `src/lib/safe-redirect.test.ts` | 8 added cases |
| `README.md` | Deployments section, new names, the redirect fix, the `check:dist` description |
| `.gitignore` | `.local/` |

New:
- `src/lib/deployment.ts`
- `src/deployment.ts`
- `src/test/jsdom.d.ts`
- the five test files above
- `docs/phase-2-auth-contract.md`
- this file

Not changed:
- the skill's assets and pre-check script
- the CI and publish workflows
- the peer dependency ranges
- any sibling checkout

## Compatibility

- **Additive.** Every 0.9.2 export keeps its name and signature. The one-argument `getAuthCookieOptions` still returns `{ domain?: string }`. Peer ranges are unchanged.
- **Only behavior change without a deployment:** the redirect fix (5 differences above).
- **Rhino** keeps 0.9.x behavior with no code change, or explicitly with `rhino-legacy`.
  - Rhino SSO across `app.rhinoautoglass.mx`, the `vercel.app` `/api` alias and the `rhino-auth-set-password` cookie are unchanged.
  - Moving Rhino to deployment mode later would rename its cookies, so users would sign in once more. A recovery link opened just before that deploy would carry the legacy set-password cookie, which the new name does not honor, so that user would have to request a new link.
- **Union types grew.** `AuthCallbackFailure.reason` gains `wrong_host` and `ambiguous_link`, and `AuthSession` gains optional fields. An app with an exhaustive `switch` on `reason` would need two more cases. Neither Access's nor Stock's callback route uses `onError`.
- **In deployment mode**, an app answers only on its configured origin. Aliases need platform-level redirects, or legacy mode.

## Rollback

- **Package:** depend on `^0.9.2` again (exact 0.9.x behavior, but without the redirect fix), or keep 0.10.0 and stop passing `deployment`.
- **Apps on deployment mode:** returning to legacy changes cookie names back. Users sign in again; the deployment cookies are left to expire.
- **Published version:** GitHub Packages does not take the same version twice, so a fix ships as `0.10.1`. Apps pinned to `^0.9.2` are unaffected by the release until they are raised.
- **Prerelease artifact:** it was local only. If an app worktree installed it, remove the `file:` dependency and restore the lockfile.

## Handoff requirements for the app agents

1. Install `@rhino-automotive-glass/auth-ui@^0.10.0` in your own worktree or branch.
2. Follow [Local testing of Access and Stock](docs/phase-2-auth-contract.md#local-testing-of-access-and-stock). Use synthetic users, the Platform's profile stacks only, an untracked `.env.local`, and no secrets in reports.
3. Pass the same deployment to the browser client, server client, proxy, callback and forms. Every server email (invites) uses `getAuthCallbackUrl`. Branding variables never feed access, cookie or redirect decisions.
4. Choose a sign-out scope deliberately: `local` per app; `global` signs the user out of the installation's other app at its next refresh.
5. Check the Phase 1C approval record before formal integration. It was pending at release time.
6. Report back whatever lands in Untested above, especially the two-session browser test and real recovery and invite links.

## Release

At the maintainer's request on 2026-12-26, on branch `feat/deployment-contract`:

1. Version `0.10.0` in `package.json` and the lockfile. The lockfile had still recorded `0.9.2`.
2. `skills/rhino-auth-ui/SKILL.md`:
   - 0.10.0 is the minimum version, because of the redirect fix;
   - a section on Rhino apps and per-customer installations: deployment mode, `rhino-legacy`, host-only by default;
   - per-customer checks in Verify;
   - four new Common mistakes;
   - the `/deployment` entry under Package changes.

   `scripts/skill-check/tsconfig.json` maps the `/deployment` entry.
3. Full gate on the release tree. `npm run typecheck`, `npm run build`, `npm run check:dist` (`@rhino-automotive-glass/auth-ui@0.10.0: dist OK`) and `npm run check:skill` pass. `npm test` passes 525 tests in 23 files. `npm pack --dry-run` lists 19 files.
4. The release `dist/` and `README.md` are byte-identical to the verified tarball's (`diff -r`). `package.json` differs only in `version`. The checks above therefore hold for the published package.
5. Pull request, CI, merge to `main`. The publish workflow publishes `0.10.0` because the version is new.

Not done here:
- an independent review of the change;
- raising the Rhino apps to `^0.10.0` for the redirect fix, which needs no code changes, each in its own pull request;
- Access and Stock moving to `^0.10.0` when they adopt the contract;
- deleting `.local/phase-2c/`.

## Limitations

- The session matrix uses jsdom's cookie jar (tough-cookie) and a synthetic Auth service, not a browser or GoTrue.
- `next start` checks covered one installation (A Access) and requests without a real session.
- Shared mode was verified only by unit tests and jsdom; `*.localhost` cookie domains are unverified in browsers.
- The hosting-suffix and second-level-suffix lists are curated, not the full Public Suffix List. A shared domain on a public suffix missing from them passes the apex check as long as it contains every app origin; choosing a dedicated, trusted domain remains the operator's responsibility.
- The README's main examples and the skill's assets show the Rhino usage (no deployment). Deployment usage is in the README's Deployments section and in the contract.

## Addendum: browser test and 0.10.1 (2026-12-26)

The released 0.10.0 was tested in Chrome with five builds of a disposable Next.js 16.5.3 consumer, two disposable Supabase Auth servers (GoTrue v2.197.0, one per customer) and a local mail catcher.

**Passed on 0.10.0:** two customers signed in side by side with the same email; Access and Stock separate; local and global sign-out; a session in 4 cookie chunks; token refresh; token-hash and PKCE recovery through real mail; an invite from Access to Stock; signup confirmation; the redirect refusals; other installations' cookies untouched.

**Failed on 0.10.0:** shared mode on `access.customer-a.localhost`. Every request got the wrong-host `400`. The proxy and callback required both the request URL and the `Host` header to name the site, but `next start` and `next dev` build the URL from the hostname the server is bound to (default `localhost`). The earlier tests used only `localhost` origins or URLs that already matched. With the server bound to the site's hostname (`-H`), shared mode passed.

**Fix in 0.10.1:** the `Host` header decides; the URL is used only when the header is missing. Redirects take scheme, hostname and port from the deployment. Apps that pass no `deployment` are unaffected.

**Corrected in the contract:** an A link opened on B's port is answered by B with `link_invalid`, not `400`.

**Still untested:** hosted HTTPS and Vercel, a real reverse proxy, browsers other than Chrome, and Access and Stock themselves.
