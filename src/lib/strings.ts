/**
 * Every user-visible string in the package, in Spanish (informal "tú",
 * Mexican Spanish). Rhino login screens are Spanish in every app, so there is
 * no other language. Components, messages and error tables read from here;
 * apps do not write login-screen text of their own.
 */
export const STRINGS = {
  fields: {
    email: 'Correo electrónico',
    emailPlaceholder: 'tu@ejemplo.com',
    password: 'Contraseña',
    confirmPassword: 'Confirma la contraseña',
    currentPassword: 'Contraseña actual',
    newPassword: 'Nueva contraseña',
    confirmNewPassword: 'Confirma la nueva contraseña',
  },
  links: {
    backToLogin: 'Volver a iniciar sesión',
    requestNewLink: 'Solicitar un enlace nuevo',
  },
  login: {
    heading: 'Bienvenido',
    intro: 'Inicia sesión para continuar',
    submit: 'Iniciar sesión',
    submitting: 'Iniciando sesión...',
    forgotPassword: '¿Olvidaste tu contraseña?',
    invitationOnly: 'El acceso es por invitación. Pide a un administrador que te invite.',
    noAccount: '¿No tienes una cuenta?',
    signup: 'Regístrate',
  },
  signup: {
    heading: 'Crea tu cuenta',
    intro: 'Un administrador asignará tu rol después de que te registres',
    submit: 'Crear cuenta',
    submitting: 'Creando cuenta...',
    ready: 'Tu cuenta está lista. Puedes continuar.',
    checkEmail: 'Revisa tu correo: te enviamos un enlace para confirmar tu registro.',
    haveAccount: '¿Ya tienes una cuenta?',
    login: 'Inicia sesión',
  },
  forgot: {
    heading: 'Restablece tu contraseña',
    intro: 'Te enviaremos un enlace por correo para elegir una nueva',
    submit: 'Enviar enlace',
    submitting: 'Enviando enlace...',
    sent: 'Si existe una cuenta con ese correo, en breve recibirás un enlace para restablecer tu contraseña.',
  },
  reset: {
    heading: 'Elige una nueva contraseña',
    submit: 'Actualizar contraseña',
    submitting: 'Actualizando contraseña...',
    checking: 'Verificando tu enlace...',
    invalidLink:
      'Este enlace para restablecer tu contraseña ya no es válido. Puede haber expirado, ya se usó o se abrió en otro navegador. Solicita uno nuevo.',
    updated: 'Tu contraseña se actualizó. Ya puedes iniciar sesión con ella.',
  },
  change: {
    submit: 'Cambiar contraseña',
    submitting: 'Cambiando contraseña...',
    changed: 'Tu contraseña se cambió.',
    wrongCurrent: 'Tu contraseña actual es incorrecta.',
    currentRequired: 'Escribe tu contraseña actual.',
    reauthenticate:
      'Por seguridad, cierra sesión y vuelve a iniciarla; después cambia tu contraseña.',
    sessionExpired: 'Tu sesión expiró. Inicia sesión de nuevo para cambiar tu contraseña.',
    samePassword: 'Elige una contraseña distinta a la actual.',
  },
  resend: {
    button: 'Reenviar correo de confirmación',
    sending: 'Enviando correo de confirmación...',
    sent: 'Si esa cuenta aún necesita confirmarse, te enviamos un enlace nuevo. Revisa tu bandeja de entrada y la carpeta de spam.',
  },
  callback: {
    linkInvalid:
      'Ese enlace no es válido o ya expiró. Solicita uno nuevo y usa el correo más reciente.',
    linkIncomplete: 'Ese enlace está incompleto. Abre el enlace más reciente de tu correo.',
  },
  errors: {
    unexpected: 'Algo salió mal. Revisa tu conexión e intenta de nuevo.',
    generic: 'No se pudo completar la solicitud. Intenta de nuevo.',
    passwordsDoNotMatch: 'Las contraseñas no coinciden.',
    passwordTooShort: (minLength: number) =>
      `La contraseña debe tener al menos ${minLength} caracteres.`,
    captchaRequired: 'Completa primero la verificación CAPTCHA.',
    emailNotConfirmed:
      'Confirma tu correo antes de iniciar sesión. Usa el enlace del correo de confirmación.',
  },
  /** Supabase Auth error codes (AuthError.code) shown in our own words. */
  authCodes: {
    invalid_credentials: 'Correo o contraseña incorrectos.',
    email_not_confirmed:
      'Confirma tu correo antes de iniciar sesión. Usa el enlace del correo de confirmación.',
    over_email_send_rate_limit:
      'Se enviaron demasiados correos. Espera unos minutos e intenta de nuevo.',
    over_request_rate_limit: 'Demasiados intentos. Espera unos minutos e intenta de nuevo.',
    weak_password: 'La contraseña es demasiado débil. Elige una más segura.',
    same_password: 'Elige una contraseña distinta a la actual.',
    user_already_exists: 'Ya existe una cuenta con ese correo.',
    email_exists: 'Ya existe una cuenta con ese correo.',
    signup_disabled: 'El registro está cerrado. Pide a un administrador que te invite.',
    email_address_invalid: 'Ese correo no es válido.',
    validation_failed: 'Revisa los datos e intenta de nuevo.',
    session_not_found: 'Tu sesión expiró. Inicia sesión de nuevo.',
    reauthentication_needed:
      'Por seguridad, cierra sesión y vuelve a iniciarla; después cambia tu contraseña.',
    captcha_failed: 'La verificación CAPTCHA falló. Intenta de nuevo.',
  },
} as const
