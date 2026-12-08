import type { NextRequest, NextResponse } from 'next/server'

/**
 * Set by the auth callback after a recovery or invite link, for the user the
 * link signed in. While it names the signed-in user, the proxy lets them open
 * `/reset-password`, which sets a password without asking for the current
 * one. Without it, a session from any other source (a password sign-in, a
 * magic link, a signup confirmation) could set a new password there.
 */
const SET_PASSWORD_COOKIE = 'rhino-auth-set-password'

/** How long after opening the link the user may choose a password. */
const SET_PASSWORD_WINDOW_SECONDS = 30 * 60

export function allowSetPassword(
  response: NextResponse,
  userId: string | undefined,
  origin: string,
): void {
  if (!userId) return
  response.cookies.set(SET_PASSWORD_COOKIE, userId, {
    httpOnly: true,
    // Plain http only on localhost; browsers may refuse Secure cookies there.
    secure: new URL(origin).protocol === 'https:',
    sameSite: 'lax',
    path: '/',
    maxAge: SET_PASSWORD_WINDOW_SECONDS,
  })
}

/** True when the request carries the set-password cookie for this user. */
export function canSetPassword(request: NextRequest, userId: string | undefined): boolean {
  return Boolean(userId) && request.cookies.get(SET_PASSWORD_COOKIE)?.value === userId
}
