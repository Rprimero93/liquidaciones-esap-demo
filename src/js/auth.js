/**
 * Sesión de usuario (Fase 21). Las vistas solo hablan con este módulo; el servicio que guarda las
 * cuentas y comprueba las contraseñas se conecta con setProvider(). Sin servicio conectado, ingresar
 * falla con un aviso claro: aquí nunca se da por iniciada una sesión que nadie comprobó.
 *
 * La contraseña solo pasa de largo hacia el servicio: no se guarda, ni aquí ni en el navegador.
 * Esto decide lo que se MUESTRA. Lo que se PUEDE hacer lo decide la base en cada función.
 *
 * Servicio (provider), funciones asíncronas:
 *   signIn({ email, password })  devuelve { email, name, expiresAt } o lanza AuthError
 *   signOut()                    cierra la sesión en el servicio
 *   requestReset(email)          envía el enlace para crear o cambiar la contraseña
 *   restore()                    opcional: { email, name, expiresAt } de la sesión que sigue vigente al recargar, o null
 *   forget()                     opcional, no asíncrona: borra lo que guardó de una sesión que venció
 * `expiresAt`: vencimiento en milisegundos del reloj de este equipo; si falta, la sesión no vence sola aquí.
 */

/** Fallo del ingreso. `code`: 'credentials' | 'offline' | 'not-configured'. */
export class AuthError extends Error {
  constructor(code) {
    super(MESSAGES[code] || MESSAGES.offline);
    this.name = 'AuthError';
    this.code = code;
  }
}

// 'credentials' no dice cuál de los dos datos falló: decirlo revelaría qué correos tienen cuenta
const MESSAGES = {
  credentials: 'El correo o la contraseña no coinciden.',
  offline: 'No hay conexión con el servicio de ingreso. Intenta de nuevo en unos minutos.',
  'not-configured': 'El ingreso todavía no está conectado.',
};

let provider = null;
let user = null;
let expiresAt = Infinity;
let timer = 0;
const expireListeners = new Set();
// Se compara la hora cada tanto en vez de esperar 12 horas de una vez: si el equipo se suspende, la espera se atrasa
const CHECK_MS = 15000;

export function setProvider(next) {
  end();
  provider = next;
}

/** Cuenta con la sesión iniciada, o null si no hay o ya venció. */
export const currentUser = () => (user && Date.now() < expiresAt ? user : null);

function begin(account) {
  end();
  user = { email: account.email, name: account.name || account.email };
  if (Number.isFinite(account.expiresAt)) {
    expiresAt = account.expiresAt;
    timer = setInterval(checkExpiry, CHECK_MS);
  }
  return user;
}

function end() {
  clearInterval(timer);
  user = null;
  expiresAt = Infinity;
}

function checkExpiry() {
  if (user && Date.now() >= expiresAt) expire();
}
document.addEventListener('visibilitychange', checkExpiry); // al volver a la pestaña, sin esperar el turno

/** La sesión terminó sin que la persona saliera: venció o el servicio ya no la reconoce. */
export function expire() {
  if (!user) return;
  end();
  provider?.forget?.();
  expireListeners.forEach((fn) => fn());
}

export function onExpire(fn) {
  expireListeners.add(fn);
}

/** Llama al servicio; todo fallo sale como AuthError, con su mensaje listo para mostrar. */
async function call(name, arg) {
  if (!provider) throw new AuthError('not-configured');
  try {
    return await provider[name](arg);
  } catch (err) {
    throw err instanceof AuthError ? err : new AuthError('offline');
  }
}

export async function signIn(email, password) {
  const account = await call('signIn', { email: String(email).trim(), password });
  if (!account?.email) throw new AuthError('credentials');
  return begin(account);
}

/** Al abrir la app: recupera la sesión vigente, si el servicio la confirma. Un fallo deja la app sin sesión, sin aviso. */
export async function restore() {
  if (!provider?.restore) return null;
  const account = await call('restore').catch(() => null);
  if (account?.email) begin(account);
  else end();
  return currentUser();
}

/** Cierra la sesión. Si el servicio no responde, la sesión sigue y se avisa. */
export async function signOut() {
  await call('signOut');
  end();
}

export async function requestReset(email) {
  await call('requestReset', String(email).trim());
}
