/**
 * Vista Tablero, en dos pestañas. General: KPIs, avance por dependencia (barras horizontales
 * que entran una por una, de mayor a menor, con barrido hacia la derecha) y menú de pérdida de
 * competencia por nivel. Por dirección: las dependencias de la dirección elegida en un selector.
 */
import * as store from '../js/store.js';
import { href } from '../js/router.js';
import { date, escapeHtml, percent } from '../js/format.js';
import { showDependency, showStatus } from './consulta.js';
import { LEVEL_STATUS } from '../js/ui.js';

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

const BAR_STAGGER_MS = 90; // retardo entre barras (escalonado "amplio" de MOTION.md)

// Anillo de progreso (gráfico radial): pista completa + arco del valor, que arranca arriba
const RING_R = 40;
const RING_C = 2 * Math.PI * RING_R;

function ring(value) {
  return `
    <div class="ring" style="--p:${value ?? 0};--c:${RING_C.toFixed(2)}">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle class="ring-track" cx="50" cy="50" r="${RING_R}"></circle>
        <circle class="ring-value" cx="50" cy="50" r="${RING_R}" data-value="${value ?? 0}"></circle>
      </svg>
      <strong class="kpi-value ring-label">${percent(value)}</strong>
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
  const overdue = store.openDeadlines().filter((d) => d.nivel === 'vencido').length;
  return `
    <div class="kpi-row">
      <article class="card kpi" data-kpi="contratos">
        ${kpiLabel('contratos', 'Contratos')}
        <div class="kpi-body">
          <strong class="kpi-value">${all.length}</strong>
        </div>
      </article>
      <article class="card kpi kpi-has-tip" data-kpi="avance" tabindex="0" aria-describedby="tip-avance">
        ${kpiLabel('avance', 'Avance general')}
        <div class="kpi-body">${ring(store.generalProgress())}</div>
        <div class="tooltip kpi-tip" id="tip-avance" role="tooltip">Promedio de los ${withCard} contratos con seguimiento</div>
      </article>
      <article class="card kpi kpi-has-tip" data-kpi="vencidos" tabindex="0" aria-describedby="tip-vencidos">
        ${kpiLabel('vencidos', 'Competencia vencida', 'Vencida')}
        <div class="kpi-body"><strong class="kpi-value">${overdue}</strong></div>
        <div class="tooltip kpi-tip" id="tip-vencidos" role="tooltip">Contratos sin cerrar con la fecha ya pasada</div>
      </article>
    </div>`;
}

/**
 * Gráfica "Estados" (Fase 12, referencia: referencias/fase12_grafica_estados_referencia.png):
 * una barra con un tramo por estado, de ancho proporcional a su cantidad, la cifra con el
 * porcentaje junto a cada tramo, alternando arriba y abajo, y la leyenda debajo (pedido de Ricardo).
 */
function statusChart() {
  const all = store.contracts();
  const counts = Object.fromEntries(STATUS_ORDER.map((s) => [s, all.filter((c) => store.statusOf(c.id) === s).length]));
  const segments = statusSegments(counts);
  return `
    <section class="card status-chart" data-kpi="estados" aria-labelledby="status-chart-title">
      <div class="status-chart-head">
        <h2 class="status-chart-title" id="status-chart-title">${kpiLabel('estados', 'Estados')}</h2>
      </div>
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
            <li data-legend="${s}"><span class="status-swatch" data-status="${s}" aria-hidden="true"></span>${STATUS_NAME[s]}
              <span class="status-legend-count">${counts[s]}</span></li>`).join('')}
        </ul>
    </section>`;
}

/**
 * Rótulos de la gráfica de estados: cada uno arranca en el inicio de su tramo; si choca con el
 * anterior de su misma fila se corre a la derecha, y si se sale de la barra se alinea al borde
 * derecho. Si aun así se tapan, el porcentaje pasa a una segunda línea (is-compact) y, como
 * último recurso (pantallas angostas), los rótulos se ordenan en una cuadrícula bajo la barra (is-stacked).
 */
let tagObserver = null;
function fitStatusTags(container) {
  tagObserver?.disconnect();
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
  tagObserver = new ResizeObserver(fit);
  tagObserver.observe(track);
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
  const target = toDirection
    ? `href="${href('tablero')}" data-top-link="${escapeHtml(r.id)}" aria-label="${escapeHtml(tip)}. Ver sus dependencias en Por dirección"`
    : `href="${href('consulta')}" data-dep="${escapeHtml(r.id)}" aria-label="${escapeHtml(tip)}. Ver sus contratos en Consulta"`;
  return `
    <li class="bar-item${r.contratos ? '' : ' is-empty'}" data-dep-item="${escapeHtml(r.id)}" data-depth="${depth}">
      <div class="bar-row${linked ? '' : ' is-static'}" data-name="${escapeHtml(label)}" data-tip="${escapeHtml(tip)}" style="--depth:${depth}"${linked ? '' : ' tabindex="0"'}>
        <span class="bar-label">${linked
          ? `<a class="bar-link" ${target}>${name}</a>`
          : `<span class="bar-name" aria-label="${escapeHtml(tip)}">${name}</span>`}</span>
        <span class="bar-track"><span class="bar" style="--w:${r.avance ?? 0};--i:${i}" data-value="${r.avance ?? 0}"></span></span>
        <span class="bar-value">${r.contratos ? percent(r.avance) : '—'}</span>
        <small class="bar-count muted" aria-hidden="true">${plural(r.contratos, 'contrato')}</small>
      </div>
    </li>`;
}

function bars() {
  const rows = store.progressByDependency();
  return `
    <section class="card" aria-labelledby="h-resp">
      <h2 class="section-title" id="h-resp">Avance por dependencia</h2>
      <p class="muted hint">Promedio de avance de los contratos con seguimiento de la Dirección Nacional y cada subdirección, con sus unidades. Un contrato compartido cuenta para cada dependencia. Toca una para ver sus dependencias en Por dirección.</p>
      <ol class="bars" data-bars style="--stagger:${BAR_STAGGER_MS}ms">
        ${rows.map((r, i) => barItem(r, i, { toDirection: true })).join('')}
      </ol>
      <div class="tooltip" role="tooltip" data-tooltip hidden></div>
    </section>`;
}

// Dirección o subdirección elegida en la card de detalle; se recuerda al volver al tablero
let selectedTop = '';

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
  return { units, contratos: r.contratos, avance: r.contratos ? r.avance : null };
}

function detailSummary(topId) {
  const s = detailStats(topId);
  return `${plural(s.units, 'dependencia')} a cargo · ${plural(s.contratos, 'contrato')} con seguimiento${s.contratos ? ` · ${percent(s.avance)} de avance promedio` : ''}`;
}

/** Tarjetas sueltas de la dirección elegida (mismo estilo que las KPI de General): dependencias, contratos y anillo de avance. */
function detailKpis(topId) {
  const s = detailStats(topId);
  return `
    <article class="kpi detail-kpi" data-detail-kpi="dependencias">
      ${kpiLabel('dependencias', 'Dependencias')}
      <div class="kpi-body"><strong class="kpi-value">${s.units}</strong><span class="kpi-note">a cargo</span></div>
    </article>
    <article class="kpi detail-kpi" data-detail-kpi="contratos">
      ${kpiLabel('contratos', 'Contratos')}
      <div class="kpi-body"><strong class="kpi-value">${s.contratos}</strong><span class="kpi-note">con seguimiento</span></div>
    </article>
    <article class="kpi detail-kpi" data-detail-kpi="avance">
      ${kpiLabel('avance', 'Avance promedio')}
      <div class="kpi-body">${ring(s.avance)}</div>
    </article>`;
}

/** Cifras que cuentan y anillo que se llena (sin animación si se pidió movimiento reducido). */
function enterDetailKpis(box, delay) {
  const ringEl = box.querySelector('.ring');
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    ringEl.classList.add('is-in');
    return;
  }
  box.querySelectorAll('.kpi-value:not(.ring-label)').forEach((v, j) => countUp(v, delay + j * INTRO.estandar, INTRO.firma));
  if (ringEl.querySelector('.ring-value').dataset.value > 0) countUp(ringEl.querySelector('.ring-label'), delay + 2 * INTRO.estandar, INTRO.firma);
  ringEl.style.setProperty('--ring-delay', `${delay}ms`);
  requestAnimationFrame(() => requestAnimationFrame(() => ringEl.classList.add('is-in')));
}

function detail() {
  const tops = store.progressByDependency();
  if (!tops.some((t) => t.id === selectedTop)) selectedTop = tops[0]?.id || '';
  return `
    <section class="dep-detail" aria-labelledby="h-detalle">
      <div class="card detail-head">
      <h2 class="section-title" id="h-detalle">Dependencias por dirección</h2>
      <div class="field detail-field">
        <span class="field-label" id="lbl-direccion">Dirección o subdirección</span>
        <ds-dropdown data-top-select aria-labelledby="lbl-direccion">
          ${tops.map((t) => `<option value="${escapeHtml(t.id)}"${t.id === selectedTop ? ' selected' : ''}>${escapeHtml(shortName(t.nombre))}</option>`).join('')}
        </ds-dropdown>
      </div>
      <p class="sr-only" data-detail-summary aria-live="polite">${detailSummary(selectedTop)}</p>
      </div>
      <div class="detail-kpis" data-detail-kpis aria-hidden="true">${detailKpis(selectedTop)}</div>
      <div class="card detail-bars">
      <ol class="bars" data-unit-bars data-top="${escapeHtml(selectedTop)}" style="--stagger:${BAR_STAGGER_MS}ms">
        ${detailList(selectedTop)}
      </ol>
      <div class="tooltip" role="tooltip" data-tooltip hidden></div>
      </div>
    </section>`;
}

/** Barras de una lista: entran una por una, de mayor a menor, con barrido a la derecha; la cifra cuenta con su barra. */
function enterBars(list, start) {
  list.querySelectorAll(':scope > .bar-item > .bar-row').forEach((row, k) => {
    const b = start + k * INTRO.amplio;
    enter(row.querySelector('.bar-label'), 'slide', Math.max(0, b - 50));
    enter(row.querySelector('.bar-value'), 'fade-rise', b);
    countUp(row.querySelector('.bar-value'), b, INTRO.bar);
  });
}

/** Cambia la dependencia de la card de detalle y hace entrar sus barras. */
function selectTop(container, id) {
  selectedTop = id;
  const list = container.querySelector('[data-unit-bars]');
  list.classList.remove('is-in');
  list.dataset.top = id;
  list.innerHTML = detailList(id);
  container.querySelector('[data-detail-summary]').textContent = detailSummary(id);
  const kpiBox = container.querySelector('[data-detail-kpis]');
  kpiBox.innerHTML = detailKpis(id);
  enterDetailKpis(kpiBox, 0);
  const dd = container.querySelector('[data-top-select]');
  if (dd.value !== id) dd.value = id; // cuando se llega desde el panel, el selector también cambia
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    list.classList.add('is-in');
    return;
  }
  enterBars(list, 0);
  requestAnimationFrame(() => requestAnimationFrame(() => list.classList.add('is-in')));
}

function bindDetail(container) {
  const dd = container.querySelector('[data-top-select]');
  customElements.whenDefined('ds-dropdown').then(() => { dd.value = selectedTop; });
  dd.addEventListener('change', () => { if (dd.value && dd.value !== selectedTop) selectTop(container, dd.value); });
}

function daysText(d) {
  if (d.dias === null) return 'Sin fecha registrada';
  if (d.dias < 0) return `Venció hace ${-d.dias} día${d.dias === -1 ? '' : 's'}`;
  if (d.dias === 0) return 'Vence hoy';
  return `Faltan ${d.dias} día${d.dias === 1 ? '' : 's'}`;
}

// Nivel del semáforo abierto ('' = menú de niveles); se recuerda al volver de una ficha
let openLevel = '';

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

/** Lista de los contratos de un nivel, del más urgente al menos urgente, con «‹ Volver» al menú. */
function levelList(rows, levelId) {
  const shown = rows.filter((r) => r.nivel === levelId);
  return `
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
    </ul>`;
}

function traffic() {
  const rows = store.openDeadlines();
  if (openLevel && !rows.some((r) => r.nivel === openLevel)) openLevel = ''; // el nivel abierto se quedó sin contratos
  return `
    <section class="card" aria-labelledby="h-semaforo">
      <h2 class="section-title" id="h-semaforo">Pérdida de competencia</h2>
      <p class="muted hint">${rows.length} contratos sin cerrar por nivel de urgencia. Toca un nivel para ver sus contratos, del más urgente al menos urgente.</p>
      <div data-deadlines>${openLevel ? levelList(rows, openLevel) : levelMenu(rows)}</div>
    </section>`;
}

function bindLevels(container) {
  const rows = store.openDeadlines();
  const box = container.querySelector('[data-deadlines]');
  box.addEventListener('click', (e) => {
    const open = e.target.closest('[data-level-open]');
    if (open && !open.disabled) {
      openLevel = open.dataset.levelOpen;
      box.innerHTML = levelList(rows, openLevel);
      box.querySelector('[data-level-back]').focus();
      return;
    }
    if (e.target.closest('[data-level-back]')) {
      const was = openLevel;
      openLevel = '';
      box.innerHTML = levelMenu(rows);
      box.querySelector(`[data-level-open="${was}"]`)?.focus(); // el foco vuelve a la fila que se abrió
    }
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

// Pestañas del tablero; la elegida se recuerda al volver al tablero
const TABS = [
  { id: 'general', label: 'General' },
  { id: 'direccion', label: 'Por dirección' },
];
let selectedTab = 'general';

function tabs() {
  return `
    <div class="dash-tabs" role="tablist" aria-label="Vistas del tablero">
      ${TABS.map((t) => `
        <button type="button" role="tab" class="dash-tab" id="tab-${t.id}" data-tab="${t.id}" aria-controls="panel-${t.id}"
          aria-selected="${t.id === selectedTab}" tabindex="${t.id === selectedTab ? 0 : -1}">${t.label}</button>`).join('')}
    </div>`;
}

const panel = (id, html) => `<div class="dash-panel" role="tabpanel" id="panel-${id}" aria-labelledby="tab-${id}" data-panel="${id}"${id === selectedTab ? '' : ' hidden'}>${html}</div>`;

/** Pestañas con el patrón ARIA: clic o flechas / Inicio / Fin cambian de pestaña (activación automática). */
function bindTabs(container) {
  const list = container.querySelector('[role="tablist"]');
  const buttons = [...list.querySelectorAll('[role="tab"]')];
  const select = (btn, focus) => {
    selectedTab = btn.dataset.tab;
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
    + panel('general', `${kpis()}${statusChart()}<div class="dash-cols">${bars()}${traffic()}</div>`)
    + panel('direccion', detail());
  bindTabs(container);
  container.querySelectorAll('[data-bars], [data-unit-bars]').forEach((list) => {
    bindTooltip(list.closest('section'));
    bindDependencyLinks(list, container);
  });
  bindLevels(container);
  bindDetail(container);
  // Tramos de la gráfica Estados → Consulta filtrada por ese estado
  container.querySelectorAll('[data-status-link]').forEach((a) => {
    a.addEventListener('click', () => showStatus(a.dataset.statusLink));
  });
  // Animación de entrada solo la primera vez que se pinta el tablero tras cargar la página;
  // al volver desde otra vista (o al repintar por un cambio de datos) todo aparece ya armado
  introObserver?.disconnect();
  const animate = !introDone && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  introDone = true;
  if (animate) {
    intro(container);
  } else {
    container.querySelector('.dash-cols').classList.add('dash-static');
    container.querySelector('.kpi-row').classList.add('dash-static');
    container.querySelector('.status-chart').classList.add('dash-static', 'is-in');
    container.querySelectorAll('[data-bars], [data-unit-bars]').forEach((l) => l.classList.add('is-in'));
    container.querySelectorAll('.ring').forEach((r) => r.classList.add('is-in'));
  }
  // Después de marcar las barras como armadas: medir antes fija su ancho en 0 y las haría barrer al volver
  fitShortTitles(container);
  fitStatusTags(container);
}

/*
 * Coreografía de entrada (propuesta aprobada con GIF el 2026-12-15). Tokens de
 * Herramientas/Motion/Motion_Graphics/nucleo/MOTION.md: revelado 420 ms, firma 900 ms (cifras que
 * cuentan), barra 600 ms, escalonado amplio 90 ms (tarjetas, barras), estándar 60 ms (chips),
 * ajustado 40 ms (filas); easing "entrada" (expo.out). Las clases intro-* están en app.css.
 */
const INTRO = {
  reveal: 420, firma: 900, bar: 600,
  amplio: 90, estandar: 60, ajustado: 40,
  kpi0: 250, // las tarjetas KPI entran tras el encabezado
  sec0: 770, // las dos secciones, tras las KPI (kpi0 + 3 × amplio + 250)
  rows: 14, // filas del semáforo con entrada escalonada (el resto aparece con su sección)
};
let introDone = false;
let introObserver = null;

const easeOutExpo = (x) => (x >= 1 ? 1 : 1 - 2 ** (-10 * x));

/** Marca un elemento con una entrada (rise | slide | fade-rise | pop) que arranca a los `delay` ms. */
function enter(el, kind, delay) {
  if (!el) return;
  el.style.setProperty('--d', `${Math.round(delay)}ms`);
  el.classList.add(`intro-${kind}`);
  // Se quita al terminar: el encabezado es fijo y no debe repetir la entrada
  const done = (e) => {
    if (e.target !== el) return; // el evento sube desde los hijos que también animan
    el.removeEventListener('animationend', done);
    el.classList.remove(`intro-${kind}`);
    el.style.removeProperty('--d');
  };
  el.addEventListener('animationend', done);
}

/**
 * Cifra que cuenta desde 0 hasta su texto final, con el mismo formato (decimales y separador).
 * Mientras cuenta, #view lleva aria-busy para que el lector de pantalla no anuncie cada número.
 */
let counting = 0;
function countUp(el, delay, duration) {
  if (!el) return;
  // Si la cifra ya está contando (p. ej., la entrada de la pestaña y el cambio de dirección a la vez),
  // su texto es un valor intermedio: se parte del final guardado y el conteo anterior se abandona
  const final = el.dataset.countFinal ?? el.textContent;
  const m = final.match(/[\d.,]+/);
  if (!m) return;
  el.dataset.countFinal = final;
  const id = (el.countId = (el.countId || 0) + 1);
  const decimals = (m[0].split(',')[1] || '').length;
  const value = parseFloat(m[0].replace(/\./g, '').replace(',', '.'));
  const view = document.getElementById('view');
  const show = (x) => {
    el.textContent = final.replace(m[0], x.toLocaleString('es-CO', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }));
  };
  counting += 1;
  view.setAttribute('aria-busy', 'true');
  show(0);
  const t0 = performance.now() + delay;
  const step = (now) => {
    const replaced = el.countId !== id; // otro conteo tomó esta cifra
    const p = easeOutExpo(Math.max(0, (now - t0) / duration));
    if (!replaced && p < 1) { show(value * p); requestAnimationFrame(step); return; }
    if (!replaced) {
      el.textContent = final;
      delete el.dataset.countFinal;
    }
    counting -= 1;
    if (!counting) view.removeAttribute('aria-busy');
  };
  requestAnimationFrame(step);
}

function intro(container) {
  const t0 = performance.now();
  const I = INTRO;

  // 1. Encabezado: símbolo, título, tema e insignia de origen
  enter(document.querySelector('.brand-symbol'), 'pop', 0);
  enter(document.getElementById('page-title'), 'slide', I.estandar);
  enter(document.querySelector('.page-head .eyebrow'), 'slide', 2 * I.estandar);
  enter(document.getElementById('data-source'), 'fade-rise', 3 * I.estandar);

  // 2. Tarjetas KPI de izquierda a derecha; 3. sus cifras cuentan cuando la tarjeta casi se asentó
  container.querySelectorAll('.kpi-row > .kpi').forEach((card, i) => {
    const d = I.kpi0 + i * I.amplio;
    enter(card, 'rise', d);
    enter(card.querySelector('.kpi-label'), 'slide', d + 80);
    card.querySelectorAll('.kpi-value').forEach((v, j) => countUp(v, d + 150 + j * I.estandar, I.firma));
  });
  // 3b. Gráfica Estados: entra tras las tarjetas; los tramos barren a la derecha uno por uno
  const chart = container.querySelector('.status-chart');
  if (chart) {
    const d = I.kpi0 + 3 * I.amplio;
    enter(chart, 'rise', d);
    chart.querySelectorAll('.kpi-value').forEach((v, j) => countUp(v, d + 300 + j * I.estandar, I.firma));
    setTimeout(() => chart.classList.add('is-in'), d + 300);
  }
  const ring = container.querySelector('.ring');
  if (ring) {
    ring.style.setProperty('--ring-delay', `${I.kpi0 + I.amplio + 150}ms`);
    requestAnimationFrame(() => requestAnimationFrame(() => ring.classList.add('is-in')));
  }

  // 4. Secciones: entran tras las KPI o, si están fuera de la pantalla (celular) o en la otra pestaña, al aparecer
  const sections = [...container.querySelectorAll('.dash-cols section, .dep-detail')];
  sections.forEach((sec) => sec.classList.add('intro-wait'));
  const startSection = (sec, i) => {
    const d = Math.max(0, I.sec0 + i * I.amplio - (performance.now() - t0));
    sec.classList.remove('intro-wait');
    enter(sec, 'rise', d);
    enter(sec.querySelector('.section-title'), 'slide', d + 80);
    enter(sec.querySelector('.hint'), 'fade-rise', d + 140);
    const inner = d + 300; // lo de adentro arranca cuando la tarjeta ya está casi en su lugar
    const bars = sec.querySelector('[data-bars], [data-unit-bars]');
    if (bars) {
      // 5. Barras: receta fija (una por una, de mayor a menor, barrido a la derecha)
      enter(sec.querySelector('.detail-field'), 'fade-rise', d + 140);
      const kpiBox = sec.querySelector('[data-detail-kpis]');
      if (kpiBox) {
        kpiBox.querySelectorAll('.detail-kpi').forEach((k, j) => enter(k, 'rise', d + 200 + j * I.amplio));
        enterDetailKpis(kpiBox, d + 350);
      }
      enterBars(bars, inner);
      setTimeout(() => bars.classList.add('is-in'), inner);
    }
    // 6. Semáforo: filas del menú (o de la lista del nivel abierto) en cascada
    [...sec.querySelectorAll('.ds-count-menu li, .deadline-list li')].slice(0, I.rows)
      .forEach((li, k) => enter(li, 'slide', inner + k * I.estandar));
  };
  introObserver = new IntersectionObserver((entries) => {
    entries.filter((e) => e.isIntersecting).forEach((e) => {
      introObserver.unobserve(e.target);
      startSection(e.target, sections.indexOf(e.target));
    });
  }, { threshold: 0.1 });
  sections.forEach((sec) => introObserver.observe(sec));
}

/**
 * Títulos con versión corta: si el largo no cabe en el ancho disponible de la tarjeta,
 * se marca la etiqueta con .is-short. Se vuelve a medir cada vez que la tarjeta cambia de ancho.
 */
let titleObserver = null;
function fitShortTitles(container) {
  titleObserver?.disconnect();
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
  titleObserver = new ResizeObserver(fit);
  labels.forEach((l) => titleObserver.observe(l.closest('.kpi')));
  fit();
}
