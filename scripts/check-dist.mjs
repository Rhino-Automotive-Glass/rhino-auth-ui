// Checks the built package the way consuming apps load it: through the
// package.json "exports" map, from both ESM and CommonJS.
// Run after `npm run build`.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const pkg = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
)

// Installation settings, exported by every entry.
const DEPLOYMENT_FUNCTIONS = [
  'AuthDeploymentError',
  'authDeploymentFromEnv',
  'createAuthDeployment',
  'getAuthCallbackUrl',
  'isDeploymentHost',
  'resolveAuthRedirect',
]

const ENTRIES = {
  // Client entry: components, plus plain values for client pages.
  '.': {
    functions: [
      'AuthCallbackError',
      'AuthLayout',
      'ChangePasswordForm',
      'ForgotPasswordForm',
      'ForgotPasswordScreen',
      'LoginForm',
      'LoginScreen',
      'ResetPasswordScreen',
      'SignupForm',
      'SignupScreen',
      'UpdatePasswordForm',
      'authCallbackErrorMessage',
      'getAuthCookieOptions',
      ...DEPLOYMENT_FUNCTIONS,
    ],
    values: ['AUTH_CALLBACK_ERRORS', 'AUTH_COOKIE_DOMAIN', 'AUTH_PATHS', 'MIN_PASSWORD_LENGTH', 'RHINO_LEGACY_COOKIE_MODE'],
    useClient: true,
  },
  // Server entry: route handler and proxy helpers.
  './server': {
    functions: [
      'authCallbackErrorMessage',
      'createAuthCallbackHandler',
      'createAuthProxy',
      'getAuthCookieOptions',
      'getAuthRedirect',
      'getAuthRedirectPath',
      'isOpenAuthPath',
      'safeRedirectPath',
      'updateAuthSession',
      ...DEPLOYMENT_FUNCTIONS,
    ],
    values: ['AUTH_CALLBACK_ERRORS', 'AUTH_COOKIE_DOMAIN', 'AUTH_PATHS', 'GUEST_ONLY_PATHS', 'MIN_PASSWORD_LENGTH', 'RHINO_LEGACY_COOKIE_MODE'],
    useClient: false,
  },
  // Deployment entry: plain functions for every layer, next.config.ts included.
  './deployment': {
    functions: [...DEPLOYMENT_FUNCTIONS, 'getAuthCookieOptions', 'safeRedirectPath'],
    values: ['AUTH_COOKIE_DOMAIN', 'AUTH_PATHS', 'RHINO_LEGACY_COOKIE_MODE'],
    useClient: false,
    // No Next.js module at all: next.config.ts and plain Node scripts load it.
    noNext: true,
  },
}

/** `entry` and the relative chunks it imports, recursively. */
function withChunks(entry, seen = new Set()) {
  if (seen.has(entry)) return seen
  seen.add(entry)
  const code = readFileSync(entry, 'utf8')
  for (const [, rel] of code.matchAll(/(?:from |require\()["'](\.\/[^"']+)["']/g)) {
    withChunks(fileURLToPath(new URL(rel, `file://${entry}`)), seen)
  }
  return seen
}

const USE_CLIENT = /^\s*(?:(['"])use strict\1;?\s*)?(['"])use client\2/

// Next.js modules must stay imports. Bundled, they bring their own copy of
// Next's router contexts, which the app's router never fills: a bundled
// next/link is a link without the app's router. List every next/* module the
// source imports, so a new one cannot be missed in vite.config.ts.
const NEXT_IMPORT = /from ['"](next(?:\/[\w/-]+)?)['"]/g
const srcFiles = execFileSync('git', ['ls-files', 'src/*.ts', 'src/*.tsx'], { encoding: 'utf8' })
  .split('\n')
  .filter((file) => file && !/\.test\.tsx?$/.test(file))
const nextModules = new Set(
  srcFiles.flatMap((file) =>
    [...readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').matchAll(NEXT_IMPORT)].map((m) => m[1]),
  ),
)

for (const [subpath, spec] of Object.entries(ENTRIES)) {
  const specifier = subpath === '.' ? pkg.name : `${pkg.name}/${subpath.slice(2)}`

  // Self-reference by package name resolves through "exports", like an app does.
  for (const [label, mod] of [
    ['import', await import(specifier)],
    ['require', require(specifier)],
  ]) {
    for (const name of spec.functions) {
      assert.equal(typeof mod[name], 'function', `${label} ${specifier}: ${name} is ${typeof mod[name]}`)
    }
    for (const name of spec.values) {
      assert.ok(mod[name] !== undefined, `${label} ${specifier}: ${name} is missing`)
    }
  }

  // The client entry's components use hooks, so Next.js must treat it as a
  // client module. The server entry must not be one: a route handler or proxy
  // importing it would get client references instead of functions.
  // A directive only counts when it opens the file.
  for (const condition of ['import', 'require']) {
    const entry = condition === 'require'
      ? require.resolve(specifier)
      : fileURLToPath(import.meta.resolve(specifier))
    const source = readFileSync(entry, 'utf8')
    for (const name of nextModules) {
      const escaped = name.replace(/[/]/g, '\\/')
      // The build adds .js (next/navigation.js) for Node ESM resolution.
      const imported = new RegExp(`from ["']${escaped}(?:\\.js)?["']|require\\(["']${escaped}(?:\\.js)?["']\\)`)
      // Only entries whose source uses the module import it.
      if (source.includes(name)) {
        assert.match(source, imported, `${entry} inlines ${name} instead of importing it; add it to external in vite.config.ts`)
      }
    }
    if (spec.noNext) {
      // The entry and every chunk it loads.
      for (const file of withChunks(entry)) {
        const code = readFileSync(file, 'utf8')
        assert.doesNotMatch(code, /from ["']next[/"']|require\(["']next[/"']/, `${file} (loaded by ${entry}) must not import Next.js`)
        assert.doesNotMatch(code, /from ["']@supabase\/|require\(["']@supabase\//, `${file} (loaded by ${entry}) must not import Supabase`)
        assert.doesNotMatch(code, /from ["']react["']|require\(["']react["']\)/, `${file} (loaded by ${entry}) must not import React`)
        assert.doesNotMatch(code, USE_CLIENT, `${file} (loaded by ${entry}) must not be a client module`)
      }
    }
    if (spec.useClient) {
      assert.match(source, USE_CLIENT, `${entry} does not open with a 'use client' directive`)
    } else {
      assert.doesNotMatch(source, USE_CLIENT, `${entry} must not be a client module`)
      assert.doesNotMatch(source, /from ["']react["']|require\(["']react["']\)/, `${entry} must not import React`)
    }
  }

  // Each entry point needs its own type declarations.
  for (const condition of ['import', 'require']) {
    const types = pkg.exports[subpath][condition]?.types
    assert.ok(types, `exports["${subpath}"].${condition}.types is missing`)
    readFileSync(new URL(`../${types}`, import.meta.url), 'utf8')
  }
}

// Tailwind resolves the stylesheet with the "style" condition; bundlers
// importing it from JS use "import"/"require". Both must find it.
const stylesheet = require.resolve(`${pkg.name}/styles.css`)
assert.match(readFileSync(stylesheet, 'utf8'), /@source/)

console.log(`${pkg.name}@${pkg.version}: dist OK`)
