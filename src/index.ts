export { AuthLayout } from './components/AuthLayout'
export type { AuthLayoutProps } from './components/AuthLayout'
export { LoginForm } from './components/LoginForm'
export { SignupForm } from './components/SignupForm'
export type { SignupFormProps } from './components/SignupForm'
export { ForgotPasswordForm } from './components/ForgotPasswordForm'
export type { ForgotPasswordFormProps } from './components/ForgotPasswordForm'
export { UpdatePasswordForm } from './components/UpdatePasswordForm'
export type { UpdatePasswordFormProps } from './components/UpdatePasswordForm'
export { ChangePasswordForm } from './components/ChangePasswordForm'
export type { ChangePasswordFormProps } from './components/ChangePasswordForm'
export { AuthCallbackError } from './components/AuthCallbackError'
export type { AuthFormProps, CaptchaConfig } from './types'

// Plain values for client pages. Server code (route handlers, proxy) imports
// them from '@rhino-automotive-glass/auth-ui/server': this entry is a client
// module, so a server component would get a client reference, not the value.
export { AUTH_PATHS, MIN_PASSWORD_LENGTH } from './lib/auth-routes'
// For the app's browser client (client code only, like everything here).
export { AUTH_COOKIE_DOMAIN, getAuthCookieOptions } from './lib/cookie-domain'
export { AUTH_CALLBACK_ERRORS, authCallbackErrorMessage } from './lib/callback-errors'
export type { AuthCallbackErrorCode } from './lib/callback-errors'
