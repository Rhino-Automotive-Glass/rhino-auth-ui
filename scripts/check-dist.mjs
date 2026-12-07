// Checks the built package the way consuming apps load it: through the
// package.json "exports" map, from both ESM and CommonJS.
// Run after `npm run build`.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const pkg = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
)

const COMPONENTS = [
  'AuthLayout',
  'ChangePasswordForm',
  'ForgotPasswordForm',
  'LoginForm',
  'SignupForm',
  'UpdatePasswordForm',
]

function checkExports(label, mod) {
  for (const name of COMPONENTS) {
    assert.equal(
      typeof mod[name],
      'function',
      `${label}: ${name} is ${typeof mod[name]}, expected a component function`,
    )
  }
}

// Self-reference by package name resolves through "exports", like an app does.
checkExports('import', await import(pkg.name))
checkExports('require', require(pkg.name))

// The components use hooks; Next.js must treat the bundle as a client module.
// A directive only counts when it opens the file.
for (const condition of ['import', 'require']) {
  const entry = condition === 'require'
    ? require.resolve(pkg.name)
    : import.meta.resolve(pkg.name).replace('file://', '')
  const source = readFileSync(entry, 'utf8')
  assert.match(
    source,
    /^\s*(?:(['"])use strict\1;?\s*)?(['"])use client\2/,
    `${entry} does not open with a 'use client' directive`,
  )
}

// Tailwind resolves the stylesheet with the "style" condition; bundlers
// importing it from JS use "import"/"require". Both must find it.
const stylesheet = require.resolve(`${pkg.name}/styles.css`)
assert.match(readFileSync(stylesheet, 'utf8'), /@source/)

// Each entry point needs its own type declarations.
for (const condition of ['import', 'require']) {
  const types = pkg.exports['.'][condition]?.types
  assert.ok(types, `exports["."].${condition}.types is missing`)
  readFileSync(new URL(`../${types}`, import.meta.url), 'utf8')
}

console.log(`${pkg.name}@${pkg.version}: dist OK`)
