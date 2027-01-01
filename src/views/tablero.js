/**
 * Vista Tablero, en dos pestañas. General: KPIs, contratos por año junto al menú de pérdida de
 * competencia por nivel y, debajo a todo el ancho, avance por dependencia (barras horizontales que
 * entran una por una, de mayor a menor, con barrido hacia la derecha). Por dirección: las mismas gráficas
 * con los contratos de la dirección elegida en un selector, y el avance de sus dependencias.
 */
import * as store from '../js/store.js';
import { href } from '../js/router.js';
import { date, escapeHtml, percent } from '../js/format.js';
import { showDependency, showStatus } from './consulta.js?v=20261231i';
import { LEVEL_STATUS } from '../js/ui.js';
import { reducedMotion } from '../js/motion.js';
import { enterBars, enterCharts, enterDashboard, enterDetailKpis } from './tablero_intro.js?v=20261231';

// Estados de la gráfica "Estados", en el orden de los tramos (cada tramo abre la consulta filtrada)
const STATUS_ORDER = ['cerrado', 'paralizado', 'en-tramite', 'sin-seguimiento'];
const STATUS_NAME = { cerrado: 'Cerrado', paralizado: 'Paralizado', 'en-tramite': 'En trámite', 'sin-seguimiento': 'Sin seguimiento' };
const STATUS_PLURAL = { cerrado: 'Cerrados', paralizado: 'Paralizados', 'en-tramite': 'En trámite', 'sin-seguimiento': 'Sin seguimiento' };

/**
 * Tramos de la gráfica de estados: uno por estado con contratos, en el orden de STATUS_ORDER.
 * `start` y `share` son fracciones del total (0-1); un estado con 0 no tiene tramo.
 * `pos` alterna el rótulo arriba / abajo entre tramos consecutivos, como en la referencia.
 */
export function statusSegments(counts) {
  const total = STATUS_ORDER.reduce((sum, s) => sum + (counts[s] || 0), 0);
  let start = 0;
  return STATUS_ORDER.filter((s) => counts[s] > 0).map((s, i) => {
    const share = counts[s] / total;
    const seg = { status: s, count: counts[s], share, start, pos: i % 2 ? 'bottom' : 'top' };
    start += share;
    return seg;
  });
}

export const title = 'Tablero';

/**
 * Estado de la vista: lo que se recuerda al volver al tablero (pestaña, dirección elegida en «Por
 * dirección» y, por pestaña, el nivel abierto del semáforo) y los observadores de tamaño y eventos de la última vez que se pintó.
 */
const dash = {
  tab: 'general',
  top: '',
  titleObserver: null,
  general: { openLevel: '', tagObserver: null, yearEvents: null },
  direccion: { openLevel: '', tagObserver: null, yearEvents: null },
};

/** Contratos de una pestaña: todos en General; en Por dirección, los de la dirección elegida y sus unidades. */
function contractsIn(tab) {
  if (tab === 'general') return store.contracts();
  const branch = new Set(store.branchOf(dash.top));
  return store.contracts().filter((c) => store.dependenciesOf(c).some((id) => branch.has(id)));
}

/** Los de contractsIn que siguen sin cerrar, con su semáforo, del más urgente al menos urgente. */
function deadlinesIn(tab) {
  const ids = new Set(contractsIn(tab).map((c) => c.id));
  return store.openDeadlines().filter((r) => ids.has(r.contrato.id));
}

// Las gráficas salen en las dos pestañas: sus id llevan la pestaña para no repetirse
const domId = (name, tab) => (tab === 'general' ? name : `${name}-${tab}`);

const BAR_STAGGER_MS = 90; // retardo entre barras (escalonado "amplio" de MOTION.md)

// Medidor de avance (Fase 21; General y Por dirección): medio arco de 0 a 100 %, con un punto en el valor
const GAUGE_ARC = 'M16 98A84 84 0 0 1 184 98';
const GAUGE_LENGTH = Math.PI * 84;

/** .ring, .ring-value y .ring-label son los nombres que usa la entrada animada (tablero_intro.js). */
function gauge(value) {
  return `
    <div class="ring gauge" style="--p:${value ?? 0};--c:${GAUGE_LENGTH.toFixed(2)}">
      <svg viewBox="0 0 200 108" aria-hidden="true">
        <path class="ring-track" d="${GAUGE_ARC}"></path>
        <path class="ring-value" d="${GAUGE_ARC}" data-value="${value ?? 0}"></path>
        <circle class="gauge-knob" cx="16" cy="98" r="9.5"></circle>
      </svg>
      <strong class="kpi-value ring-label">${percent(value)}</strong>
      <span class="gauge-end" aria-hidden="true">0%</span><span class="gauge-end" aria-hidden="true">100%</span>
    </div>`;
}

// Íconos de los títulos de las tarjetas (trazo, mismo estilo que el menú lateral)
const KPI_ICONS = {
  contratos: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  avance: '<path d="M21 12a9 9 0 1 1-9-9"/><path d="M21 12A9 9 0 0 0 12 3v9z"/>',
  estados: '<path d="M10 6h10M10 12h10M10 18h10"/><path d="M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2"/>',
  dependencias: '<rect x="9" y="3" width="6" height="5" rx="1"/><rect x="3" y="16" width="6" height="5" rx="1"/><rect x="15" y="16" width="6" height="5" rx="1"/><path d="M12 8v4M6 16v-4h12v4"/>',
  vencidos: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M5 3 2 6M19 3l3 3"/>',
};

/** Título con ícono. `short` (opcional): versión corta que se muestra si la tarjeta es angosta. */
function kpiLabel(key, text, short) {
  const title = short
    ? `<span class="kpi-title-long">${text}</span><span class="kpi-title-short" aria-hidden="true">${short}</span>`
    : text;
  return `<span class="kpi-label"><svg class="kpi-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${KPI_ICONS[key]}</svg>${title}</span>`;
}

function kpis() {
  const all = store.contracts();
  const withCard = all.filter((c) => c.tiene_tarjeta).length;
  const open = store.openDeadlines();
  const overdue = open.filter((d) => d.nivel === 'vencido').length;
  // .kpi-context: línea bajo la cifra (Fase 21)
  return `
    <div class="kpi-row">
      <article class="card kpi" data-kpi="contratos">
        ${kpiLabel('contratos', 'Contratos')}
        <div class="kpi-body">
          <strong class="kpi-value">${all.length}</strong>
          <span class="kpi-context">${open.length} sin cerrar</span>
        </div>
      </article>
      <article class="card kpi kpi-has-tip" data-kpi="avance" tabindex="0" aria-describedby="tip-avance">
        ${kpiLabel('avance', 'Avance general')}
        <div class="kpi-body">${gauge(store.generalProgress())}</div>
        <div class="tooltip kpi-tip" id="tip-avance" role="tooltip">Promedio de los ${withCard} contratos con seguimiento</div>
      </article>
      <article class="card kpi kpi-has-tip" data-kpi="vencidos" tabindex="0" aria-describedby="tip-vencidos">
        ${kpiLabel('vencidos', 'Competencia vencida', 'Vencida')}
        <div class="kpi-body"><strong class="kpi-value">${overdue}</strong><span class="kpi-context">de ${open.length} sin cerrar</span></div>
        <div class="tooltip kpi-tip" id="tip-vencidos" role="tooltip">Contratos sin cerrar con la fecha ya pasada</div>
      </article>
    </div>`;
}

const NO_CONTRACTS = '<p class="muted hint">Esta dirección no tiene contratos asignados.</p>';

/**
 * Gráfica "Estados" (Fase 12, referencia: referencias/fase12_grafica_estados_referencia.png):
 * una barra con un tramo por estado, de ancho proporcional a su cantidad, la cifra con el
 * porcentaje junto a cada tramo, alternando arriba y abajo, y la leyenda debajo (pedido de Ricardo).
 */
function statusChart(tab) {
  const all = contractsIn(tab);
  const counts = Object.fromEntries(STATUS_ORDER.map((s) => [s, all.filter((c) => store.statusOf(c.id) === s).length]));
  const segments = statusSegments(counts);
  return `
    <section class="card status-chart" data-kpi="estados" aria-labelledby="${domId('status-chart-title', tab)}">
      <div class="status-chart-head">
        <h2 class="status-chart-title" id="${domId('status-chart-title', tab)}">${kpiLabel('estados', 'Estados')}</h2>
      </div>
      ${tab === 'direccion' && !all.length ? NO_CONTRACTS : `
      <div class="status-track" data-status-track>
        ${segments.map((g, i) => `
          <a class="status-seg" href="${href('consulta')}" data-status-link="${g.status}" data-pos="${g.pos}"
            style="--start:${g.start};--share:${g.share};--i:${i}"
            aria-label="${STATUS_NAME[g.status]}: ${plural(g.count, 'contrato')} (${percent(g.share)}). Ver en Consulta">
            <span class="status-bar" data-status="${g.status}"></span>
          </a>`).join('')}
        ${segments.map((g) => `
          <span class="status-tag" data-tag="${g.status}" data-pos="${g.pos}" style="--start:${g.start}" aria-hidden="true">
            <strong class="kpi-value">${g.count}</strong>
            <span class="status-tag-note">${STATUS_PLURAL[g.status]}<span class="status-tag-sep"> · </span><span class="status-tag-pct">${percent(g.share)}</span></span>
          </span>`).join('')}
      </div>
        <ul class="status-legend" aria-label="Leyenda">
          ${STATUS_ORDER.map((s) => `
            <li data-legend="${s}"${counts[s] ? '' : ' data-empty-status'}><span class="status-swatch" data-status="${s}" aria-hidden="true"></span>${STATUS_NAME[s]}
              <span class="status-legend-count">${counts[s]}</span></li>`).join('')}
        </ul>`}
    </section>`;
}

/**
 * Rótulos de la gráfica de estados: cada uno arranca en el inicio de su tramo; si choca con el
 * anterior de su misma fila se corre a la derecha, y si se sale de la barra se alinea al borde
 * derecho. Si aun así se tapan, el porcentaje pasa a una segunda línea (is-compact) y, como
 * último recurso (pantallas angostas), los rótulos se ordenan en una cuadrícula bajo la barra (is-stacked).
 */
function fitStatusTags(container, tab) {
  dash[tab].tagObserver?.disconnect();
  const track = container.querySelector('[data-status-track]');
  if (!track) return;
  const tags = [...track.querySelectorAll('.status-tag')];
  const GAP_PX = 12; // separación mínima entre rótulos de una misma fila
  // Ubica los rótulos; devuelve true si alguno queda tapando a otro
  const place = (width) => {
    const end = { top: -Infinity, bottom: -Infinity };
    let clash = false;
    tags.forEach((tag) => {
      const pos = tag.dataset.pos;
      const w = tag.offsetWidth;
      let left = Math.max(parseFloat(tag.style.getPropertyValue('--start')) * width, end[pos] + GAP_PX);
      const atEnd = left > width - w;
      tag.classList.toggle('is-end', atEnd);
      if (atEnd) left = width - w;
      if (left < end[pos] + GAP_PX - 0.5 || left < 0) clash = true;
      tag.style.left = `${Math.max(0, left)}px`;
      end[pos] = left + w;
    });
    return clash;
  };
  let lastWidth = null;
  const fit = () => {
    const width = track.clientWidth;
    if (width === lastWidth) return; // solo el ancho cambia la ubicación (el alto cambia al apilar)
    lastWidth = width;
    track.classList.remove('is-compact', 'is-stacked');
    if (!place(width)) return;
    track.classList.add('is-compact');
    if (!place(width)) return;
    track.classList.replace('is-compact', 'is-stacked');
    tags.forEach((tag) => { tag.style.left = ''; tag.classList.remove('is-end'); });
  };
  dash[tab].tagObserver = new ResizeObserver(fit);
  dash[tab].tagObserver.observe(track);
  fit();
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// Nombre corto para las barras y el selector: «Subdirección» → «Subdir.» (el mensaje flotante y el lector de pantalla dicen el nombre completo)
const shortName = (s) => s.replace(/Subdirección/g, 'Subdir.').replace(/subdirección/g, 'subdir.');

/** Texto del mensaje flotante y del lector de pantalla de una fila. */
function rowTip(r) {
  if (!r.contratos) return `${r.nombre}: sin contratos con seguimiento`;
  return `${r.nombre}: ${percent(r.avance)} de avance promedio · ${plural(r.contratos, 'contrato')}, ${plural(r.cerrados, 'cerrado')}`;
}

/**
 * Fila de barra. depth: sangría (0 = primer nivel de la lista). Con contratos, el nombre
 * enlaza a la Consulta filtrada por `r.id` o, con `toDirection`, a la pestaña «Por dirección»
 * con esa dirección elegida; sin enlace (`link: false`) la fila solo informa.
 * La barra y su porcentaje van a la altura de la primera línea del nombre; el conteo, debajo de la barra.
 */
function barItem(r, i, { depth = 0, link = true, label = r.nombre, toDirection = false } = {}) {
  const tip = rowTip({ ...r, nombre: label });
  const linked = link && r.contratos > 0;
  const name = escapeHtml(shortName(label));
  // Nombre accesible: el texto visible («Subdir. …») y, si está abreviado, también el completo. Sin el
  // visible, quien maneja la app por voz no puede tocar el enlace diciendo lo que lee (WCAG 2.5.3, Fase 18)
  const spoken = escapeHtml(shortName(label) === label ? tip : `${shortName(label)}. ${tip}`);
  const target = toDirection
    ? `href="${href('tablero')}" data-top-link="${escapeHtml(r.id)}" aria-label="${spoken}. Ver sus dependencias en Por dirección"`
    : `href="${href('consulta')}" data-dep="${escapeHtml(r.id)}" aria-label="${spoken}. Ver sus contratos en Consulta"`;
  return `
    <li class="bar-item${r.contratos ? '' : ' is-empty'}" data-dep-item="${escapeHtml(r.id)}" data-depth="${depth}">
      <div class="bar-row${linked ? '' : ' is-static'}" data-name="${escapeHtml(label)}" data-tip="${escapeHtml(tip)}" style="--depth:${depth}"${linked ? '' : ` tabindex="0" role="group" aria-label="${spoken}"`}>
        <span class="bar-label">${linked
          ? `<a class="bar-link" ${target}>${name}</a>`
          : `<span class="bar-name">${name}</span>`}</span>
        <span class="bar-track"><span class="bar" style="--w:${r.avance ?? 0};--i:${i}" data-value="${r.avance ?? 0}"></span></span>
        <span class="bar-value">${r.contratos ? percent(r.avance) : '—'}</span>
        <small class="bar-count muted" aria-hidden="true">${plural(r.contratos, 'contrato')}${r.contratos ? ` · ${plural(r.cerrados, 'cerrado')}` : ''}</small>
      </div>
    </li>`;
}

function bars() {
  const rows = store.progressByDependency();
  return `
    <section class="card dash-wide" aria-labelledby="h-resp">
      <h2 class="section-title" id="h-resp">Avance por dependencia</h2>
      <p class="muted hint">Promedio de avance de los contratos con seguimiento de la Dirección Nacional y cada subdirección, con sus unidades. Un contrato compartido cuenta para cada dependencia. Toca una para ver sus dependencias en Por dirección.</p>
      <ol class="bars" data-bars style="--stagger:${BAR_STAGGER_MS}ms">
        ${rows.map((r, i) => barItem(r, i, { toDirection: true })).join('')}
      </ol>
      <div class="tooltip" role="tooltip" data-tooltip hidden></div>
    </section>`;
}

const directLabel = (top) => `Asignados directo a la ${top.tipo === 'Dirección' ? 'dirección' : 'subdirección'}`;

/**
 * Filas de la card de detalle: las unidades de la dependencia elegida (también las que no
 * tienen contratos, para ver cómo está conformada) y, si hay, los contratos asignados a ella
 * misma. De mayor a menor avance; las unidades de una unidad (Talento Humano) van debajo de ella.
 */
function detailRows(topId) {
  const top = store.dependency(topId);
  const rows = store.progressByDependency(topId).map((r) => ({ r, opts: {} }));
  const direct = store.progressDirect(topId);
  if (direct.contratos) rows.push({ r: direct, opts: { link: false, label: directLabel(top) } });
  rows.sort((a, b) => (b.r.avance ?? -1) - (a.r.avance ?? -1) || b.r.contratos - a.r.contratos);
  const out = [];
  rows.forEach(({ r, opts }) => {
    out.push({ r, opts });
    if (opts.label) return; // la fila de asignados directo no tiene unidades
    store.progressByDependency(r.id).forEach((sub) => out.push({ r: sub, opts: { depth: 1 } }));
  });
  return out;
}

function detailList(topId) {
  const rows = detailRows(topId);
  const units = store.dependencies().filter((d) => d.padre === topId).length;
  const note = units ? '' : '<p class="muted detail-empty">No tiene dependencias a cargo en el inventario.</p>';
  return `${rows.map(({ r, opts }, i) => barItem(r, i, opts)).join('')}${note ? `<li class="detail-note">${note}</li>` : ''}`;
}

function detailStats(topId) {
  const r = store.progressByDependency().find((x) => x.id === topId);
  const units = store.dependencies().filter((d) => store.topLevelOf(d.id) === topId && d.id !== topId).length;
  const open = deadlinesIn('direccion');
  return {
    units,
    total: contractsIn('direccion').length,
    open: open.length,
    overdue: open.filter((d) => d.nivel === 'vencido').length,
    contratos: r.contratos,
    avance: r.contratos ? r.avance : null,
  };
}

function detailSummary(topId) {
  const s = detailStats(topId);
  return `${plural(s.units, 'dependencia')} a cargo · ${plural(s.contratos, 'contrato')} con seguimiento${s.contratos ? ` · ${percent(s.avance)} de avance promedio` : ''} · ${plural(s.total, 'contrato')} en total, ${s.open} sin cerrar y ${s.overdue} con la competencia vencida`;
}

/** Tarjetas sueltas de la dirección elegida, con el estilo de las KPI de General, más la de sus dependencias. */
function detailKpis(topId) {
  const s = detailStats(topId);
  return `
    <article class="kpi detail-kpi" data-detail-kpi="contratos">
      ${kpiLabel('contratos', 'Contratos')}
      <div class="kpi-body"><strong class="kpi-value">${s.total}</strong><span class="kpi-context">${s.open} sin cerrar</span></div>
    </article>
    <article class="kpi detail-kpi" data-detail-kpi="dependencias">
      ${kpiLabel('dependencias', 'Dependencias')}
      <div class="kpi-body"><strong class="kpi-value">${s.units}</strong><span class="kpi-context">a cargo</span></div>
    </article>
    <article class="kpi detail-kpi" data-detail-kpi="avance">
      ${kpiLabel('avance', 'Avance promedio', 'Avance')}
      <div class="kpi-body">${gauge(s.avance)}</div>
    </article>
    <article class="kpi detail-kpi" data-detail-kpi="vencidos">
      ${kpiLabel('vencidos', 'Competencia vencida', 'Vencida')}
      <div class="kpi-body"><strong class="kpi-value">${s.overdue}</strong><span class="kpi-context">de ${s.open} sin cerrar</span></div>
    </article>`;
}

/** Gráficas de la dirección elegida: las mismas de General, con sus contratos. */
const detailCharts = () => `${statusChart('direccion')}<div class="dash-cols">${yearChart('direccion')}${traffic('direccion')}</div>`;

function detail() {
  const tops = store.progressByDependency();
  if (!tops.some((t) => t.id === dash.top)) dash.top = tops[0]?.id || '';
  return `
    <section class="dep-detail" aria-labelledby="h-detalle">
      <div class="card detail-head">
      <h2 class="section-title" id="h-detalle">Dependencias por dirección</h2>
      <div class="field detail-field">
        <span class="field-label" id="lbl-direccion">Dirección o subdirección</span>
        <ds-dropdown data-top-select aria-labelledby="lbl-direccion">
          ${tops.map((t) => `<option value="${escapeHtml(t.id)}"${t.id === dash.top ? ' selected' : ''}>${escapeHtml(shortName(t.nombre))}</option>`).join('')}
        </ds-dropdown>
      </div>
      <p class="sr-only" data-detail-summary aria-live="polite">${detailSummary(dash.top)}</p>
      </div>
      <div class="detail-kpis" data-detail-kpis aria-hidden="true">${detailKpis(dash.top)}</div>
      <div class="detail-charts" data-detail-charts>${detailCharts()}</div>
      <div class="card detail-bars">
      <h2 class="section-title">Avance por dependencia</h2>
      <ol class="bars" data-unit-bars data-top="${escapeHtml(dash.top)}" style="--stagger:${BAR_STAGGER_MS}ms">
        ${detailList(dash.top)}
      </ol>
      <div class="tooltip" role="tooltip" data-tooltip hidden></div>
      </div>
    </section>`;
}

/** Cambia la dirección elegida: vuelve a pintar sus tarjetas, gráficas y barras, y las hace entrar. */
function selectTop(container, id) {
  dash.top = id;
  dash.direccion.openLevel = ''; // el nivel abierto era de la dirección anterior
  const list = container.querySelector('[data-unit-bars]');
  list.classList.remove('is-in');
  list.dataset.top = id;
  list.innerHTML = detailList(id);
  container.querySelector('[data-detail-summary]').textContent = detailSummary(id);
  const kpiBox = container.querySelector('[data-detail-kpis]');
  kpiBox.innerHTML = detailKpis(id);
  enterDetailKpis(kpiBox, 0);
  const charts = container.querySelector('[data-detail-charts]');
  charts.innerHTML = detailCharts();
  bindCharts(charts, 'direccion');
  enterCharts(charts, 0);
  fitStatusTags(charts, 'direccion');
  fitShortTitles(container);
  const dd = container.querySelector('[data-top-select]');
  if (dd.value !== id) dd.value = id; // cuando se llega desde el panel, el selector también cambia
  if (reducedMotion()) {
    list.classList.add('is-in');
    return;
  }
  enterBars(list, 0);
  requestAnimationFrame(() => requestAnimationFrame(() => list.classList.add('is-in')));
}

function bindDetail(container) {
  const dd = container.querySelector('[data-top-select]');
  customElements.whenDefined('ds-dropdown').then(() => { dd.value = dash.top; });
  dd.addEventListener('change', () => { if (dd.value && dd.value !== dash.top) selectTop(container, dd.value); });
}

function daysText(d) {
  if (d.dias === null) return 'Sin fecha registrada';
  if (d.dias < 0) return `Venció hace ${-d.dias} día${d.dias === -1 ? '' : 's'}`;
  if (d.dias === 0) return 'Vence hoy';
  return `Faltan ${d.dias} día${d.dias === 1 ? '' : 's'}`;
}

// Descripción de cada nivel en el menú, en plural, para leerse después de la cantidad
const LEVEL_MENU_TEXT = {
  vencido: 'Vencidos',
  proximo: `Vencen en ${store.DEADLINE_WARN_DAYS} días o menos`,
  'en-plazo': 'En plazo',
  'sin-fecha': 'Sin fecha registrada',
};

const CHEVRON = '<svg class="ds-count-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';

/** Menú del semáforo (estilo lista de ajustes, .ds-count-menu del Core desde la Fase 10): cantidad del nivel, su descripción y «›». */
function levelMenu(rows) {
  return `
    <ul class="ds-count-menu" data-level-menu>
      ${store.DEADLINE_LEVELS.map((l) => {
        const n = rows.filter((r) => r.nivel === l.id).length;
        return `
        <li>
          <button type="button" class="ds-count-row" data-level-open="${l.id}"${n ? '' : ' disabled'}
            aria-label="${n} ${escapeHtml(LEVEL_MENU_TEXT[l.id].toLowerCase())}${n ? ': ver sus contratos' : ''}">
            <span class="ds-pill" data-status="${LEVEL_STATUS[l.id]}" data-level="${l.id}" data-level-count="${l.id}">${n}</span>
            <span class="ds-count-text">${escapeHtml(LEVEL_MENU_TEXT[l.id])}</span>
            ${CHEVRON}
          </button>
        </li>`;
      }).join('')}
    </ul>`;
}

/** Copia invisible del menú: reserva su alto, así las tarjetas no cambian de tamaño al abrir un nivel. */
function menuSpacer() {
  return `
    <ul class="ds-count-menu deadline-spacer" aria-hidden="true">
      ${store.DEADLINE_LEVELS.map((l) => `<li><div class="ds-count-row"><span></span><span class="ds-count-text">${escapeHtml(LEVEL_MENU_TEXT[l.id])}</span>${CHEVRON}</div></li>`).join('')}
    </ul>`;
}

/** Lista de los contratos de un nivel, del más urgente al menos urgente, con «‹ Volver» al menú. */
function levelList(rows, levelId) {
  const shown = rows.filter((r) => r.nivel === levelId);
  return `
    <div class="deadline-open">
    <div class="deadline-head">
      <button type="button" class="ds-back" data-level-back aria-label="Volver a los niveles">${CHEVRON}Volver</button>
      <span class="deadline-count">
        <span class="ds-pill" data-status="${LEVEL_STATUS[levelId]}" data-level="${levelId}">${escapeHtml(LEVEL_MENU_TEXT[levelId])}</span>
        <span class="muted"><span data-deadline-shown>${shown.length}</span> de ${rows.length} sin cerrar</span>
      </span>
    </div>
    <ul class="card list deadline-list" data-deadline-list data-level-shown="${levelId}">
      ${shown.map((r) => `
        <li>
          <a class="list-link" href="${href('ficha', r.contrato.id)}" data-id="${escapeHtml(r.contrato.id)}" data-level="${r.nivel}">
            <span class="list-main">${escapeHtml(r.contrato.id)}</span>
            <span class="list-sub">${escapeHtml(r.contrato.contratista)}
              <small class="list-meta">${r.dias === null ? '' : `${date(r.contrato.perdida_competencia)} · `}${daysText(r)}</small>
            </span>
          </a>
        </li>`).join('')}
    </ul>
    </div>${menuSpacer()}`;
}

function traffic(tab) {
  const rows = deadlinesIn(tab);
  const own = dash[tab];
  if (own.openLevel && !rows.some((r) => r.nivel === own.openLevel)) own.openLevel = ''; // el nivel abierto se quedó sin contratos
  return `
    <section class="card" aria-labelledby="${domId('h-semaforo', tab)}">
      <h2 class="section-title" id="${domId('h-semaforo', tab)}">Pérdida de competencia</h2>
      <p class="muted hint">${rows.length ? `${plural(rows.length, 'contrato')} sin cerrar por nivel de urgencia. Toca un nivel para ver sus contratos, del más urgente al menos urgente.` : 'No hay contratos sin cerrar.'}</p>
      <div class="deadlines" data-deadlines>${own.openLevel ? levelList(rows, own.openLevel) : levelMenu(rows)}</div>
    </section>`;
}

const YEAR_BARS = 6; // barras como máximo: los años más viejos se juntan en la primera

/**
 * Contratos por año, según el año con que termina su número (BOG-732-2016 → 2016). Van todos los años
 * seguidos, también los que no tienen contratos; si pasan de YEAR_BARS, los más viejos se juntan en
 * «≤año». Un número sin año, o con uno imposible, cuenta en «Sin año», que solo sale si hace falta.
 */
export function contractsByYear(list, thisYear = new Date().getFullYear()) {
  const dated = list.map((contract) => {
    const y = Number(/(?:^|\D)(\d{4})\s*$/.exec(contract.numero || contract.id)?.[1]);
    return { contract, year: y >= 1990 && y <= thisYear + 1 ? y : null };
  });
  const row = (label, name, inRow) => {
    const contracts = dated.filter((d) => inRow(d.year)).map((d) => d.contract);
    return { label, name, contracts, count: contracts.length };
  };
  const known = dated.map((d) => d.year).filter((y) => y !== null);
  const rows = [];
  if (known.length) {
    const max = Math.max(...known);
    const min = Math.min(...known);
    const grouped = max - min + 1 > YEAR_BARS;
    const first = grouped ? max - YEAR_BARS + 1 : min;
    for (let y = first; y <= max; y += 1) {
      const older = grouped && y === first;
      rows.push(row(older ? `≤${y}` : String(y), older ? `${y} y años anteriores` : String(y),
        (k) => k !== null && (k === y || (older && k < y))));
    }
  }
  if (known.length < dated.length) rows.push(row('Sin año', 'Sin año en el número', (k) => k === null));
  return rows;
}

// El siglo va aparte: en columnas muy angostas se oculta y queda «19», «20»…
const yearLabel = (label) => label.replace(/(\d\d)(\d\d)$/, '<span class="year-century">$1</span>$2');

/** Cantidad de contratos de cada estado, en el orden de STATUS_ORDER; un estado sin contratos no sale. */
const countByStatus = (list) => STATUS_ORDER
  .map((s) => ({ status: s, count: list.filter((c) => store.statusOf(c.id) === s).length }))
  .filter((s) => s.count);

/** Cuadro flotante de un año: total y cantidad por estado. */
function yearTip(r) {
  const states = countByStatus(r.contracts);
  const [first, second] = [...states].sort((a, b) => b.count - a.count); // los dos estados con más contratos tiñen el fondo
  const tint = (s) => (s ? `var(--estado-${s.status})` : 'transparent');
  return `
    <div class="year-tip-head">
      <span class="year-tip-name">${r.name}</span>
      <span class="year-tip-total"><strong>${r.count}</strong> ${r.count === 1 ? 'contrato' : 'contratos'}</span>
    </div>
    <ul class="year-tip-states"${states.length ? '' : ' hidden'} style="--c1:${tint(first)};--c2:${tint(second)}">
      ${states.map((s) => `<li data-tip-status="${s.status}"><span class="status-swatch" data-status="${s.status}"></span>${STATUS_NAME[s.status]}<strong>${s.count}</strong></li>`).join('')}
    </ul>`;
}

/** Lo mismo que el cuadro, en una frase para el lector de pantalla. */
const yearSpoken = (r) => [`${r.name}: ${plural(r.count, 'contrato')}`,
  ...countByStatus(r.contracts).map((s) => `${STATUS_NAME[s.status]} ${s.count}`)].join(', ');

/** Gráfica «Contratos por año» (Fase 21): barras verticales en orden de año; entran de mayor a menor. */
function yearChart(tab) {
  const rows = contractsByYear(contractsIn(tab));
  const max = Math.max(1, ...rows.map((r) => r.count));
  const rank = rows.map((_, i) => i).sort((a, b) => rows[b].count - rows[a].count || a - b);
  return `
    <section class="card year-card" aria-labelledby="${domId('h-anios', tab)}">
      <h2 class="section-title" id="${domId('h-anios', tab)}">Contratos por año</h2>
      ${rows.length ? `
      <p class="muted hint">Cantidad de contratos según el año de su número.</p>
      <ol class="year-bars" data-year-bars style="--stagger:${BAR_STAGGER_MS}ms">
        ${rows.map((r, i) => `
          <li data-year="${r.label}" data-count="${r.count}"${r.count === max ? ' data-top-year' : ''} style="--h:${r.count / max};--i:${rank.indexOf(i)}">
            <div class="year-col" role="img" tabindex="0" aria-label="${yearSpoken(r)}">
              <span class="year-track"><span class="year-value">${r.count}</span><span class="year-bar"></span></span>
              <span class="year-label">${yearLabel(r.label)}</span>
            </div>
          </li>`).join('')}
      </ol>
      <div class="tooltip year-tip" data-year-tip aria-hidden="true" hidden></div>` : tab === 'direccion' ? NO_CONTRACTS : '<p class="muted hint">Todavía no hay contratos registrados.</p>'}
    </section>`;
}

/**
 * Cuadro flotante de «Contratos por año»: con el cursor, el teclado o un toque sobre una columna. Se
 * cierra al salir, con Escape o al tocar fuera. La columna señalada lleva data-active (el resaltado de app.css).
 */
function bindYearTip(container, tab) {
  dash[tab].yearEvents?.abort();
  const list = container.querySelector('[data-year-bars]');
  if (!list) return;
  dash[tab].yearEvents = new AbortController();
  const { signal } = dash[tab].yearEvents;
  const tip = container.querySelector('[data-year-tip]');
  const card = tip.parentElement;
  const rows = contractsByYear(contractsIn(tab));
  const GAP_PX = 10; // separación entre el cuadro y la columna, y con los bordes de la tarjeta
  const hide = () => {
    tip.hidden = true;
    list.removeAttribute('data-active');
    list.querySelector('li[data-active]')?.removeAttribute('data-active');
  };
  const show = (li) => {
    if (li.hasAttribute('data-active')) return;
    hide();
    list.setAttribute('data-active', '');
    li.setAttribute('data-active', '');
    tip.innerHTML = yearTip(rows[[...list.children].indexOf(li)]);
    tip.hidden = false;
    // Encima de la columna y centrado en ella, sin salirse de la tarjeta ni meterse bajo el encabezado fijo
    const box = card.getBoundingClientRect();
    const col = li.getBoundingClientRect();
    const left = col.left + col.width / 2 - box.left - tip.offsetWidth / 2;
    const top = li.querySelector('.year-value').getBoundingClientRect().top - tip.offsetHeight - GAP_PX;
    const fixed = [document.querySelector('.page-head')];
    if (matchMedia('(max-width: 768px)').matches) fixed.push(document.querySelector('ds-sidebar').shadowRoot.querySelector('[part="sidebar"]')); // en celular el menú va fijo bajo el encabezado
    const headBottom = Math.max(...fixed.map((el) => el.getBoundingClientRect().bottom));
    tip.style.left = `${Math.max(GAP_PX, Math.min(left, box.width - tip.offsetWidth - GAP_PX))}px`;
    tip.style.top = `${Math.max(top, headBottom + GAP_PX) - box.top}px`;
  };
  const onColumn = (e) => {
    const li = e.target.closest('li');
    if (li) show(li);
  };
  list.addEventListener('mouseover', onColumn, { signal });
  list.addEventListener('focusin', onColumn, { signal });
  // Tras un toque, el ratón quieto en otra parte (portátil táctil) no cierra el cuadro
  let touched = false;
  list.addEventListener('pointerdown', (e) => { touched = e.pointerType !== 'mouse'; }, { signal });
  list.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse') touched = false; }, { signal });
  list.addEventListener('mouseleave', () => {
    if (touched) return;
    const focused = list.querySelector('.year-col:focus-visible'); // quien va con el teclado conserva su cuadro
    if (focused) show(focused.closest('li')); else hide();
  }, { signal });
  list.addEventListener('focusout', hide, { signal });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); }, { signal });
  document.addEventListener('pointerdown', (e) => { if (!list.contains(e.target)) hide(); }, { signal });
}

function bindLevels(container, tab) {
  const rows = deadlinesIn(tab);
  const box = container.querySelector('[data-deadlines]');
  box.addEventListener('click', (e) => {
    const open = e.target.closest('[data-level-open]');
    if (open && !open.disabled) {
      dash[tab].openLevel = open.dataset.levelOpen;
      box.innerHTML = levelList(rows, dash[tab].openLevel);
      box.querySelector('[data-level-back]').focus();
      return;
    }
    if (e.target.closest('[data-level-back]')) {
      const was = dash[tab].openLevel;
      dash[tab].openLevel = '';
      box.innerHTML = levelMenu(rows);
      box.querySelector(`[data-level-open="${was}"]`)?.focus(); // el foco vuelve a la fila que se abrió
    }
  });
  // Con el teclado, el contrato enfocado queda entero dentro de la lista: el margen que lo aparta del título
  // fijo (app.css) es casi tan alto como ella y lo dejaba cortado abajo
  box.addEventListener('focusin', (e) => {
    const list = e.target.closest('[data-deadline-list]');
    if (!list || !e.target.matches(':focus-visible')) return;
    requestAnimationFrame(() => { // después del desplazamiento propio del navegador
      const hidden = e.target.getBoundingClientRect().bottom - list.getBoundingClientRect().bottom + 1;
      if (hidden > 0) list.scrollTop += hidden;
    });
  });
}

/** Eventos de las gráficas de una pestaña. La cifra y la leyenda de un estado hacen lo mismo que su tramo. Un tramo de Estados abre la Consulta por ese estado y, en Por dirección, también por ella. */
function bindCharts(root, tab) {
  bindYearTip(root, tab);
  bindLevels(root, tab);
  root.querySelectorAll('[data-status-link]').forEach((a) => {
    a.addEventListener('click', () => showStatus(a.dataset.statusLink, tab === 'direccion' ? dash.top : ''));
  });
  // Solo para cursor y toque: con teclado o lector de pantalla se usa el tramo, que es el enlace
  root.querySelector('.status-chart').addEventListener('click', (e) => {
    const el = e.target.closest('[data-tag], [data-legend]');
    if (el) root.querySelector(`[data-status-link="${el.dataset.tag || el.dataset.legend}"]`)?.click();
  });
}

/** Mensaje flotante de las barras de una sección, por delegación: cubre también las filas que se pintan después. */
function bindTooltip(section) {
  const tip = section.querySelector('[data-tooltip]');
  const box = tip.parentElement;
  const list = section.querySelector('[data-bars], [data-unit-bars]');
  const show = (row, x, y) => {
    tip.textContent = row.dataset.tip;
    tip.hidden = false;
    const b = box.getBoundingClientRect();
    tip.style.left = `${Math.min(x - b.left + 12, b.width - tip.offsetWidth - 8)}px`;
    tip.style.top = `${y - b.top + 16}px`;
  };
  const hide = () => { tip.hidden = true; };
  list.addEventListener('mousemove', (e) => {
    const row = e.target.closest('.bar-row');
    if (row) show(row, e.clientX, e.clientY); else hide();
  });
  list.addEventListener('mouseleave', hide);
  list.addEventListener('focusin', (e) => {
    const row = e.target.closest('.bar-row');
    if (!row) return;
    const r = row.querySelector('.bar-track').getBoundingClientRect();
    show(row, r.left, r.bottom - 8);
  });
  list.addEventListener('focusout', hide);
}

/**
 * Clic en una dependencia (nombre o cualquier otra parte de su fila): en el panel, abre la
 * pestaña «Por dirección» con esa dirección elegida; en la card, la Consulta filtrada por ella.
 * Las filas sin enlace (sin contratos o asignados directo) solo informan.
 */
function bindDependencyLinks(list, container) {
  list.addEventListener('click', (e) => {
    const link = e.target.closest('.bar-row')?.querySelector('.bar-link');
    if (!link) return;
    if (link.dataset.topLink) {
      e.preventDefault();
      const tab = container.querySelector('#tab-direccion');
      tab.click();
      selectTop(container, link.dataset.topLink);
      tab.focus(); // también desplaza la vista a las pestañas
      return;
    }
    showDependency(link.dataset.dep);
    if (e.target.closest('.bar-link')) return; // el enlace navega solo
    e.preventDefault();
    location.hash = link.getAttribute('href');
  });
}

// Pestañas del tablero (la elegida se recuerda en dash.tab)
const TABS = [
  { id: 'general', label: 'General' },
  { id: 'direccion', label: 'Por dirección' },
];

function tabs() {
  return `
    <div class="dash-tabs" role="tablist" aria-label="Vistas del tablero">
      ${TABS.map((t) => `
        <button type="button" role="tab" class="dash-tab" id="tab-${t.id}" data-tab="${t.id}" aria-controls="panel-${t.id}"
          aria-selected="${t.id === dash.tab}" tabindex="${t.id === dash.tab ? 0 : -1}">${t.label}</button>`).join('')}
    </div>`;
}

const panel = (id, html) => `<div class="dash-panel" role="tabpanel" id="panel-${id}" aria-labelledby="tab-${id}" data-panel="${id}"${id === dash.tab ? '' : ' hidden'}>${html}</div>`;

/** Pestañas con el patrón ARIA: clic o flechas / Inicio / Fin cambian de pestaña (activación automática). */
function bindTabs(container) {
  const list = container.querySelector('[role="tablist"]');
  const buttons = [...list.querySelectorAll('[role="tab"]')];
  const select = (btn, focus) => {
    dash.tab = btn.dataset.tab;
    buttons.forEach((b) => {
      const on = b === btn;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      container.querySelector(`#${b.getAttribute('aria-controls')}`).hidden = !on;
    });
    if (focus) btn.focus();
  };
  list.addEventListener('click', (e) => {
    const btn = e.target.closest('[role="tab"]');
    if (btn) select(btn, false);
  });
  list.addEventListener('keydown', (e) => {
    const i = buttons.indexOf(document.activeElement);
    const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: buttons.length - 1 }[e.key];
    if (i < 0 || next === undefined) return;
    e.preventDefault();
    select(buttons[(next + buttons.length) % buttons.length], true);
  });
}

export function render(container) {
  container.innerHTML = `${tabs()}`
    + panel('general', `${kpis()}${statusChart('general')}<div class="dash-cols">${yearChart('general')}${traffic('general')}${bars()}</div>`)
    + panel('direccion', detail());
  bindTabs(container);
  container.querySelectorAll('[data-bars], [data-unit-bars]').forEach((list) => {
    bindTooltip(list.closest('section'));
    bindDependencyLinks(list, container);
  });
  const panels = TABS.map((t) => [container.querySelector(`#panel-${t.id}`), t.id]);
  panels.forEach(([el, tab]) => bindCharts(el, tab));
  bindDetail(container);
  // Entrada animada solo la primera vez tras cargar la página (tablero_intro.js)
  enterDashboard(container);
  // Después de marcar las barras como armadas: medir antes fija su ancho en 0 y las haría barrer al volver
  fitShortTitles(container);
  panels.forEach(([el, tab]) => fitStatusTags(el, tab));
}

/**
 * Títulos con versión corta: si el largo no cabe en el ancho disponible de la tarjeta,
 * se marca la etiqueta con .is-short. Se vuelve a medir cada vez que la tarjeta cambia de ancho.
 */
function fitShortTitles(container) {
  dash.titleObserver?.disconnect();
  const labels = [...container.querySelectorAll('.kpi-label')].filter((l) => l.querySelector('.kpi-title-long'));
  const SAFETY_PX = 4; // margen para que el título no quede justo al borde
  const fit = () => labels.forEach((label) => {
    const card = label.closest('.kpi');
    const s = getComputedStyle(card);
    const room = card.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
    // Ancho que necesita el título largo: texto + ícono + espacio entre ambos
    const icon = label.querySelector('.kpi-icon').getBoundingClientRect().width;
    const gap = parseFloat(getComputedStyle(label).columnGap) || 0;
    const text = label.querySelector('.kpi-title-long').scrollWidth;
    label.classList.toggle('is-short', text + icon + gap + SAFETY_PX > room);
  });
  dash.titleObserver = new ResizeObserver(fit);
  labels.forEach((l) => dash.titleObserver.observe(l.closest('.kpi')));
  fit();
}
