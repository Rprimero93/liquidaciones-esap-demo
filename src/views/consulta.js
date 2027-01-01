/**
 * Vista Consulta — búsqueda (número, contratista, dependencia) y filtros por
 * dependencia y estado. Los filtros se recuerdan al ir y volver de la ficha.
 * Filtro por dependencia: una de primer nivel incluye sus unidades; «Sin dependencia»
 * muestra los contratos que no tienen ninguna. El Tablero fija el mismo filtro.
 * La lista va por páginas (Fase 22): se busca y se filtra sobre todos los contratos, y solo se pinta la página.
 */
import * as store from '../js/store.js';
import { href } from '../js/router.js';
import { escapeHtml, percent } from '../js/format.js';
import { dsPagination } from '../components/pagination/pagination.js';

export const title = 'Consulta';

const filters = { q: '', dependencia: '', estado: '' };

const PAGE_SIZE = 25;
let page = 1; // se recuerda al ir y volver de la ficha; cualquier cambio de filtro la devuelve a 1
let pager = null;

/** Valor del filtro para los contratos sin dependencia (no choca con los ids del catálogo, que no llevan «_»). */
export const NO_DEPENDENCY = '_sin_dependencia';

/** Deja la consulta filtrada solo por un estado (lo usa el tablero antes de navegar). */
export function showStatus(status, dependencia = '') {
  page = 1;
  filters.q = '';
  filters.dependencia = dependencia;
  filters.estado = status;
}

/** Deja la consulta filtrada solo por una dependencia y sus unidades (lo usa el tablero antes de navegar). */
export function showDependency(id) {
  page = 1;
  filters.q = '';
  filters.estado = '';
  filters.dependencia = id;
}

/** Minúsculas sin tildes ni espacios repetidos, para comparar texto. */
export function normalize(text) {
  return String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Nombres de las dependencias de un contrato, para la búsqueda. */
function dependencyNames(c) {
  return store.dependenciesOf(c).map((id) => store.dependency(id).nombre);
}

export function matches(c, { q, dependencia, estado }) {
  if (dependencia === NO_DEPENDENCY) {
    if (store.dependenciesOf(c).length) return false;
  } else if (dependencia) {
    const branch = new Set(store.branchOf(dependencia));
    if (!store.dependenciesOf(c).some((id) => branch.has(id))) return false;
  }
  if (estado && store.statusOf(c.id) !== estado) return false;
  if (!q) return true;
  const needle = normalize(q);
  const compact = needle.replace(/[\s-]/g, '');
  const haystack = normalize([c.numero, c.contratista, ...dependencyNames(c)].join(' '));
  return haystack.includes(needle) || c.id.toLowerCase().replace(/-/g, '').includes(compact);
}

function option(value, label, selected, attrs = '') {
  return `<option value="${escapeHtml(value)}"${selected ? ' selected' : ''}${attrs}>${escapeHtml(label)}</option>`;
}

/**
 * Opciones de dependencia en orden de árbol, con una raya por nivel (el dropdown
 * recorta los espacios iniciales del texto). El formulario las usa para «Agregar dependencia».
 * Fase 8: las de primer nivel llevan data-top (negrita) y las unidades data-parent (su madre),
 * para que la búsqueda del dropdown muestre la dependencia madre de una unidad que coincide.
 */
export function dependencyOptions(selected = '', exclude = []) {
  const skip = new Set(exclude);
  return store.dependencyTree()
    .filter(({ dep }) => !skip.has(dep.id))
    .map(({ dep, depth }) => option(dep.id, `${'— '.repeat(depth)}${dep.nombre}`, dep.id === selected,
      dep.padre ? ` data-parent="${escapeHtml(dep.padre)}"` : ' data-top'))
    .join('');
}

const SHORT_NUMBER = 14; // «BOG-1748-2016»: hasta este largo, el número va en una sola línea también en celular

function row(c) {
  const status = store.statusOf(c.id);
  const step = store.currentStep(c.id);
  return `
    <li>
      <a class="list-link" href="${href('ficha', c.id)}" data-id="${escapeHtml(c.id)}">
        <span class="list-main"${c.id.length <= SHORT_NUMBER ? ' data-short' : ''}>${escapeHtml(c.id)}</span>
        <span class="list-sub">${escapeHtml(c.contratista)}
          ${step ? `<small class="list-meta">Etapa: ${escapeHtml(step.nombre)}</small>` : ''}
        </span>
        <span class="cell-status"><span class="chip" data-status="${status}">${store.statusName(status)}</span></span>
        <span class="list-pct">${percent(store.progressOf(c.id))}</span>
      </a>
    </li>`;
}

function update(container) {
  const all = store.contracts();
  const found = all.filter((c) => matches(c, filters));
  const listEl = container.querySelector('[data-list="contratos"]');
  const emptyEl = container.querySelector('[data-empty]');
  container.querySelector('[data-count]').textContent = found.length;
  container.querySelector('[data-total]').textContent = all.length;
  container.querySelector('[data-clear]').hidden = !(filters.q || filters.dependencia || filters.estado);
  const shown = pager.update({ total: found.length, page });
  page = shown.page; // la que existe: si se borró el último contrato de la página, la anterior
  listEl.innerHTML = found.slice(shown.from, shown.to).map(row).join('');
  container.querySelector('[data-table]').hidden = !found.length; // sin filas: se oculta la tabla con su encabezado
  emptyEl.hidden = !!found.length;
  emptyEl.querySelector('p').textContent = all.length
    ? 'Ningún contrato coincide con la búsqueda y los filtros.'
    : 'No hay contratos registrados.';
}

/** Cambio de página: la lista arranca arriba y con el foco, para seguir con Tab en su primera fila. */
function goToPage(container, next) {
  page = next;
  update(container);
  const table = container.querySelector('[data-table]');
  table.focus({ preventScroll: true });
  table.scrollIntoView({ block: 'start' });
}

/** Repinta tras cambiar la búsqueda o un filtro: siempre desde la página 1. */
function applyFilters(container) {
  page = 1;
  update(container);
}

export function render(container) {
  container.innerHTML = `
    <div class="card filters" role="search">
      <label class="field field-search">
        <span class="field-label">Buscar</span>
        <input type="search" data-filter="q" placeholder="Número, contratista o dependencia" autocomplete="off" value="${escapeHtml(filters.q)}">
      </label>
      <div class="field">
        <span class="field-label" id="lbl-dependencia">Dependencia</span>
        <ds-dropdown data-filter="dependencia" placeholder="Todas" aria-labelledby="lbl-dependencia" searchable>
          ${option('', 'Todas', !filters.dependencia)}
          ${dependencyOptions(filters.dependencia)}
          ${option(NO_DEPENDENCY, 'Sin dependencia', filters.dependencia === NO_DEPENDENCY)}
        </ds-dropdown>
      </div>
      <div class="field">
        <span class="field-label" id="lbl-estado">Estado</span>
        <ds-dropdown data-filter="estado" placeholder="Todos" aria-labelledby="lbl-estado">
          ${option('', 'Todos', !filters.estado)}
          ${store.STATUSES.map((s) => option(s.id, s.nombre, s.id === filters.estado)).join('')}
        </ds-dropdown>
      </div>
    </div>
    <div class="result-bar">
      <p class="muted"><span data-count></span> de <span data-total></span> contratos</p>
      <div class="result-actions">
        <ds-button density="compact" data-clear hidden>Limpiar filtros</ds-button>
        <ds-button density="compact" variant="primary" data-new>Nuevo contrato</ds-button>
      </div>
    </div>
    <div class="card table-card" data-table role="group" aria-label="Lista de contratos" tabindex="-1">
      <div class="table-head" aria-hidden="true">
        <span>Contrato</span><span class="th-sub">Contratista / Etapa</span><span class="th-center">Estado</span><span class="th-num">Avance</span>
      </div>
      <ul class="list" data-list="contratos"></ul>
      <nav data-pages aria-label="Páginas de contratos" hidden></nav>
    </div>
    <div class="card empty" data-empty hidden><p></p></div>
  `;

  pager = dsPagination(container.querySelector('[data-pages]'), { pageSize: PAGE_SIZE, onChange: (next) => goToPage(container, next) });
  // Valor inicial de los dropdowns (el atributo selected no lo lee el componente)
  container.querySelectorAll('ds-dropdown[data-filter]').forEach((dd) => {
    customElements.whenDefined('ds-dropdown').then(() => { dd.value = filters[dd.dataset.filter]; });
    dd.addEventListener('change', () => { filters[dd.dataset.filter] = dd.value; applyFilters(container); });
  });
  container.querySelector('input[data-filter="q"]').addEventListener('input', (e) => {
    filters.q = e.target.value;
    applyFilters(container);
  });
  // Registrar un contrato (Fase 5): formulario en su propia ruta
  container.querySelector('[data-new]').addEventListener('click', () => { location.hash = href('nuevo'); });
  container.querySelector('[data-clear]').addEventListener('click', () => {
    Object.keys(filters).forEach((k) => { filters[k] = ''; });
    page = 1;
    render(container);
  });
  update(container);
}
