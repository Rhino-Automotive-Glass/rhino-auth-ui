// The part of jsdom's API the session matrix uses. jsdom ships no types and
// the package does not depend on @types/jsdom.
declare module 'jsdom' {
  export interface JarCookie {
    key: string
    value: string
    domain: string | null
    path: string | null
    secure: boolean
    httpOnly: boolean
    sameSite: string
    hostOnly: boolean | null
  }

  export class CookieJar {
    constructor()
    getCookiesSync(url: string): JarCookie[]
    getCookieStringSync(url: string): string
    setCookieSync(cookie: string, url: string): unknown
  }

  export class JSDOM {
    constructor(html?: string, options?: { url?: string; cookieJar?: CookieJar })
    readonly window: Window & typeof globalThis
  }
}
