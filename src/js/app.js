/** Arranque: carga datos, monta la navegación y pinta la vista de la ruta. */
import '../components/sidebar/sidebar.core.js';
import '../components/button/button.core.js';
import '../components/toast/toast.core.js';
import '../components/dropdown/dropdown.core.js';
import '../components/stepper/stepper.core.js';
import '../components/datepicker/datepicker.core.js';
import * as store from './store.js';
import * as auth from './auth.js';
import { start } from './router.js';
import * as tablero from '../views/tablero.js?v=20261231i'; // versión: el celular no usa el tablero viejo de su caché
import * as consulta from '../views/consulta.js?v=20261231i';
import * as ficha from '../views/ficha.js';
import * as respaldo from '../views/respaldo.js';
import { nuevo, editar } from '../views/contrato.js';
import * as ingresar from '../views/ingresar.js';

import { escapeHtml } from './format.js';
import { MOBILE_QUERY, refreshSource, toast } from './ui.js';

const routes = { tablero, consulta, ficha, respaldo, nuevo, editar, ingresar };

const viewEl = document.getElementById('view');
const titleEl = document.getElementById('page-title');

function markActive(name) {
  document.querySelectorAll('ds-sidebar a[data-route]').forEach((a) => {
    if (a.dataset.route === name) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}

// Alto del título fijo en --page-head-h: en celular la navbar va fija justo debajo y el alto
// cambia con el ancho (la insignia de origen baja a otra línea)
const headEl = document.querySelector('.page-head');
new ResizeObserver(() => {
  document.documentElement.style.setProperty('--page-head-h', `${headEl.offsetHeight}px`);
}).observe(headEl);

// Insignia de origen: en celular va debajo de la navbar, con el contenido (en el título fijo la tapaba
// la barra); en escritorio vuelve al título, a la derecha
const sourceEl = document.getElementById('data-source');
const sourceRow = document.getElementById('source-row');
const mobileQuery = matchMedia(MOBILE_QUERY);
function placeSource() {
  (mobileQuery.matches ? sourceRow : headEl).appendChild(sourceEl);
}
mobileQuery.addEventListener('change', placeSource);
placeSource();

let current = null;
function show(name, view, param) {
  current = { name, view, param };
  markActive(view.nav || name); // el formulario de contrato marca la vista de donde sale
  titleEl.textContent = view.title;
  document.title = `${view.title} — Liquidaciones ESAP`;
  refreshSource();
  view.render(viewEl, param);
}

/** Quita el esqueleto de carga de index.html (Fase 21); solo está al abrir la app. */
const endLoading = () => document.getElementById('loading')?.remove();

const showLoadError = (err) => {
  endLoading();
  viewEl.innerHTML = `<div class="card empty"><p>No se pudieron cargar los datos: ${escapeHtml(err.message)}</p></div>`;
  console.error(err);
};

/**
 * La sesión venció con la página abierta: se avisa, se vuelven a leer los datos (sin sesión llegan solo
 * los públicos) y se repinta. Un formulario de contrato a medio llenar no se repinta: se perdería lo escrito.
 */
async function sessionExpired() {
  toast('Vuelve a ingresar para hacer cambios.', { variant: 'warning', title: 'Tu sesión terminó', ms: 0 });
  let error = null;
  try { await store.load(); } catch (err) { error = err; }
  if (!current || current.view === nuevo || current.view === editar) return;
  if (error) showLoadError(error); // ni siquiera sin conexión siguen a la vista los datos privados
  else show(current.name, current.view, current.param);
}

async function main() {
  // Demo publicada (Fase 15): nota en el pie de todas las vistas
  document.getElementById('demo-banner').hidden = !store.isDemo();
  try {
    await store.load();
  } catch (err) {
    showLoadError(err);
    return;
  }
  auth.onExpire(sessionExpired);
  await auth.restore(); // sesión vigente de antes de recargar (sin servicio conectado, no hace nada)
  // Al cambiar los datos se repinta la vista actual
  store.onChange(() => current && show(current.name, current.view, current.param));
  endLoading();
  start(routes, show);
  // Base vacía y datos de la versión anterior en el navegador: se ofrece pasarlos (Fase 14)
  respaldo.offerBrowserMigration();
}

main();
