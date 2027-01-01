/**
 * Vista Ingresar (Fase 21): #/ingresar. Página de acceso del Core (.ds-auth) sobre js/auth.js.
 * Consultar no pide ingresar; la cuenta es para crear, editar y eliminar. Sin registro público:
 * las cuentas las crea el administrador, y cada persona define su contraseña con el enlace que
 * le llega al correo («Crear o recuperar contraseña»).
 */
import * as auth from '../js/auth.js';
import { escapeHtml } from '../js/format.js';
import { toast } from '../js/ui.js';
import { dsRequired } from '../components/field/required.js';

export const title = 'Acceso'; // sin letras que bajen: chocarían con el subtítulo del encabezado

const MISSING = { email: 'Escribe tu correo.', password: 'Escribe tu contraseña.' };
const BAD_EMAIL = 'Escribe el correo completo, por ejemplo nombre@entidad.gov.co.';

const panel = () => `
  <section class="ds-auth-panel" aria-labelledby="h-auth">
    <h2 class="ds-auth-heading" id="h-auth">Liquidación de contratos</h2>
    <p class="ds-auth-text">La consulta es abierta. Ingresa para registrar, editar o eliminar contratos.</p>
  </section>`;

const formHtml = () => `
  <form class="ds-auth-form" data-auth-form novalidate aria-labelledby="h-auth-form">
    <h3 class="ds-auth-title" id="h-auth-form">Ingresa con tu cuenta</h3>
    <div class="ds-auth-field">
      <label for="f-email">Correo</label>
      <input id="f-email" name="email" class="ds-field" type="email" required autocomplete="username"
        autocapitalize="none" spellcheck="false" aria-describedby="e-email">
      <p class="ds-field-error" id="e-email" data-error="email"></p>
    </div>
    <div class="ds-auth-field">
      <label for="f-password">Contraseña</label>
      <input id="f-password" name="password" class="ds-field" type="password" required
        autocomplete="current-password" aria-describedby="e-password">
      <p class="ds-field-error" id="e-password" data-error="password"></p>
    </div>
    <label class="ds-check"><input type="checkbox" data-show> Mostrar contraseña</label>
    <p class="ds-field-error" data-auth-error role="alert"></p>
    <div class="ds-auth-actions">
      <ds-button variant="primary" data-submit>Ingresar</ds-button>
      <button type="button" class="auth-link" data-reset-password>Crear o recuperar contraseña</button>
    </div>
  </form>`;

const sessionHtml = (user) => `
  <div class="ds-auth-form" data-session>
    <h3 class="ds-auth-title" tabindex="-1">Sesión iniciada</h3>
    <p class="auth-user">${escapeHtml(user.name)}</p>
    <div class="ds-auth-actions">
      <ds-button data-sign-out>Salir</ds-button>
    </div>
  </div>`;

export function render(container) {
  const user = auth.currentUser();
  container.innerHTML = `
    <div class="ds-auth">
      ${panel()}
      <div class="ds-auth-main">${user ? sessionHtml(user) : formHtml()}</div>
    </div>`;
  if (user) mountSession(container);
  else mountForm(container);
}

function mountSession(container) {
  container.querySelector('[data-sign-out]').addEventListener('click', async () => {
    try {
      await auth.signOut();
    } catch (err) {
      toast(err.message, { variant: 'error', title: 'No se pudo salir' });
      return;
    }
    render(container);
    container.querySelector('#f-email').focus();
  });
}

function mountForm(container) {
  const form = container.querySelector('[data-auth-form]');
  const { email, password } = form.elements;
  const general = form.querySelector('[data-auth-error]');
  const messageOf = (name) => form.querySelector(`[data-error="${name}"]`);
  let busy = false; // un envío a la vez: mientras el servicio responde, otro clic o Enter no cuenta

  const showError = (input, text) => {
    input.setAttribute('aria-invalid', 'true');
    messageOf(input.name).textContent = text;
  };
  const clearError = (input) => {
    input.removeAttribute('aria-invalid');
    messageOf(input.name).textContent = '';
  };

  /** Revisa los campos dados; marca los que fallan y enfoca el primero. */
  function valid(inputs) {
    general.textContent = '';
    inputs.forEach(clearError);
    const missing = dsRequired(form, { focus: false }).map((m) => m.element);
    // Al pedir el enlace solo cuenta el correo: se quita la marca de la contraseña vacía
    [email, password].filter((i) => !inputs.includes(i)).forEach(clearError);
    inputs.filter((i) => missing.includes(i)).forEach((i) => showError(i, MISSING[i.name]));
    if (email.value.trim() && !email.checkValidity()) showError(email, BAD_EMAIL);
    const first = inputs.find((i) => i.getAttribute('aria-invalid') === 'true');
    first?.focus();
    return !first;
  }

  /** Corre una llamada al servicio, con los botones ocupados y el error en su línea. */
  async function run(task) {
    busy = true;
    form.setAttribute('aria-busy', 'true');
    try {
      await task();
      return true;
    } catch (err) {
      general.textContent = err.message;
      return false;
    } finally {
      busy = false;
      form.removeAttribute('aria-busy');
    }
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy || !valid([email, password])) return;
    const ok = await run(() => auth.signIn(email.value, password.value));
    password.value = '';
    if (!form.isConnected) return; // cambió de vista mientras el servicio respondía
    if (!ok) { password.focus(); return; }
    render(container);
    container.querySelector('[data-session] h3').focus();
  });

  form.querySelector('[data-reset-password]').addEventListener('click', async () => {
    if (busy || !valid([email])) return;
    if (!(await run(() => auth.requestReset(email.value)))) return;
    // Mismo aviso exista o no la cuenta: no revela qué correos están registrados
    toast('Si el correo tiene una cuenta, te llegará un enlace para definir la contraseña.', { title: 'Revisa tu correo', ms: 8000 });
  });

  form.querySelector('[data-show]').addEventListener('change', (e) => {
    password.type = e.target.checked ? 'text' : 'password';
  });
  form.addEventListener('input', (e) => { if (messageOf(e.target.name)) clearError(e.target); });
  // <ds-button> vive en Shadow DOM: ni su clic ni Enter envían el formulario solos
  form.querySelector('[data-submit]').addEventListener('click', () => form.requestSubmit());
  form.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('.ds-field')) { e.preventDefault(); form.requestSubmit(); }
  });
}
