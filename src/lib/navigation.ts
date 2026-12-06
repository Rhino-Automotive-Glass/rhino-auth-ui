/**
 * Full-page navigation, so server code (proxy, layouts) sees the auth cookies
 * the browser client just set. Kept in its own module because jsdom cannot
 * navigate: tests replace this function.
 */
export function navigateTo(url: string): void {
  window.location.assign(url)
}
