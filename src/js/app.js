/** Arranque: carga datos, monta la navegación y pinta la vista de la ruta. */
import '../components/sidebar/sidebar.core.js';
import '../components/button/button.core.js';
import '../components/toast/toast.core.js';
import '../components/dropdown/dropdown.core.js';
import '../components/stepper/stepper.core.js';
import '../components/datepicker/datepicker.core.js';
import * as store from './store.js';
import { start } from './router.js';
import * as tablero from '../views/tablero.js?v=20261215'; // versión: el celular no usa el tablero viejo de su caché
import * as consulta from '../views/consulta.js';
import * as ficha from '../views/ficha.js';
import * as respaldo from '../views/respaldo.js';
import { nuevo, editar } from '../views/contrato.js';

import { refreshSource } from './ui.js';

const routes = { tablero, consulta, ficha, respaldo, nuevo, editar };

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
// la barra); en escritorio vuelve al título, a la derecha. Mismo corte que el CSS (768 px)
const sourceEl = document.getElementById('data-source');
const sourceRow = document.getElementById('source-row');
const mobileQuery = matchMedia('(max-width: 768px)');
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

async function main() {
  // Demo publicada (Fase 15): nota en el pie de todas las vistas
  document.getElementById('demo-banner').hidden = !store.isDemo();
  try {
    await store.load();
  } catch (err) {
    viewEl.innerHTML = `<div class="card empty"><p>No se pudieron cargar los datos: ${err.message}</p></div>`;
    console.error(err);
    return;
  }
  // Al cambiar los datos se repinta la vista actual
  store.onChange(() => current && show(current.name, current.view, current.param));
  start(routes, show);
  // Base vacía y datos de la versión anterior en el navegador: se ofrece pasarlos (Fase 14)
  respaldo.offerBrowserMigration();
}

main();
