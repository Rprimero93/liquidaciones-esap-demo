/**
 * Vista Ficha — datos del contrato, 12 pasos (clic para marcar/desmarcar),
 * 4 alertas, fechas editables y bitácora. Cada cambio se guarda solo y se
 * confirma con un aviso; la vista se actualiza por secciones, sin repintarse entera.
 *
 * Pasos: se usa <ds-step> SIN <ds-stepper>, con el estado puesto por la app
 * (completed = hecho, current = etapa actual, pending = el resto): el
 * contenedor impone avanzar en orden y el Excel tiene pasos marcados fuera
 * de orden (ej. "Modificación de pólizas — No requiere").
 */
import * as store from '../js/store.js';
import { href } from '../js/router.js';
import { currency, date, escapeHtml, percent } from '../js/format.js';
import { deadlinePill, failed, htmlNode, pushToast, toast } from '../js/ui.js';
import { dsConfirm } from '../components/dialog/dialog.js';
import { dsRequired, requiredToast } from '../components/field/required.js';

export const title = 'Ficha del contrato';

let lastId = null; // la ficha recuerda el último contrato abierto

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Escritura de la Ficha (Fase 13): espera la respuesta de la base, de a una a la vez (un clic
 * mientras otra está en curso se ignora). Si falla, avisa y devuelve null: quien llama vuelve a
 * pintar la sección con lo guardado, así la pantalla queda en el valor anterior.
 */
let busy = false;
async function attempt(task) {
  if (busy) return null;
  busy = true;
  try {
    return (await task()) ?? true;
  } catch (err) {
    failed(err);
    return null;
  } finally {
    busy = false;
  }
}

/** Aviso de un cambio guardado en la Ficha: «Hecho» (info) por defecto; fechas y bitácora, «Guardado». */
function saved(message, undo, variant = 'info') {
  toast(message, { variant, ...(undo ? { action: { label: 'Deshacer', run: undo } } : {}) });
}

/** Enlace a SECOP con la plataforma en el texto; el no verificado en datos.gov.co lo dice. */
function secopLink(c) {
  const s = store.secopOf(c);
  if (!s) return 'Sin enlace';
  const origin = store.registeredInApp(c) ? 'registrado en la app' : 'del Excel';
  const note = s.verificado ? '' : ` <small class="muted" data-secop-unverified>(enlace ${origin}, sin verificar)</small>`;
  return `<a href="${escapeHtml(s.url)}" target="_blank" rel="noopener" data-secop data-platform="${escapeHtml(s.plataforma)}">`
    + `Abrir en ${escapeHtml(s.plataforma)} ↗</a>${note}`;
}

/**
 * Etiquetas de dependencias con «×» para quitarlas, que acompañan a un <ds-dropdown>
 * para agregar otra (selección única, para no apartar el componente de Design_System_Core).
 * Las usa el formulario de contrato (contrato.js), al registrar y al editar; desde la
 * Fase 6 la Ficha solo muestra las dependencias como texto.
 */
export function depTagsHtml(ids) {
  return ids.length
    ? ids.map((id) => {
      const name = escapeHtml(store.dependency(id).nombre);
      return `<span class="dep-tag" data-dep="${escapeHtml(id)}">${name}`
        + `<button type="button" class="dep-remove" data-remove="${escapeHtml(id)}" aria-label="Quitar ${name}">×</button></span>`;
    }).join('')
    : '<span class="muted" data-no-deps>Sin dependencia</span>';
}

/** Dependencias del contrato como texto, separadas por coma (se cambian en «Editar datos»). */
function depsText(c) {
  const names = store.dependenciesOf(c).map((id) => escapeHtml(store.dependency(id).nombre));
  return names.length ? names.join(', ') : '<span class="muted" data-no-deps>Sin dependencia</span>';
}

/**
 * Resumen de la ficha (Fase 6): tarjeta interna con el estado y la pérdida de competencia,
 * cada uno con su etiqueta; los contratos cerrados no llevan la segunda fila. El avance va primero
 * (ajuste de la revisión visual, 2026-12-18).
 */
function renderSummary(root, c) {
  const status = store.statusOf(c.id);
  const pill = deadlinePill(c);
  root.querySelector('[data-summary]').innerHTML = `
    <span class="summary-pct"><strong data-avance>${percent(store.progressOf(c.id))}</strong> de avance</span>
    <dl class="status-card">
      <div><dt>Estado</dt><dd><span class="chip" data-status="${status}">${store.statusName(status)}</span></dd></div>
      ${pill ? `<div><dt>Pérdida de competencia</dt><dd>${pill}</dd></div>` : ''}
    </dl>`;
}

function renderSteps(root, c) {
  const box = root.querySelector('[data-steps]');
  if (!c.tiene_tarjeta) {
    box.innerHTML = `
      <p class="muted">Este contrato no tenía tarjeta de seguimiento en el Excel.</p>
      <ds-button data-start>Iniciar seguimiento</ds-button>`;
    box.querySelector('[data-start]').addEventListener('click', async () => {
      if (!await attempt(() => store.startTracking(c.id))) return;
      saved('Seguimiento iniciado: 12 pasos y 4 alertas sin marcar.');
      renderAll(root, c);
    });
    return;
  }
  const rows = store.itemsOf(c.id, 'paso');
  const current = store.currentStep(c.id);
  box.innerHTML = `
    <p class="muted hint">Haz clic en un paso para marcarlo o desmarcarlo.</p>
    <div class="steps" role="list">
      ${store.steps().map((p) => {
        const row = rows.find((r) => r.item === p.id);
        const state = row?.hecho ? 'completed' : (current?.id === p.id ? 'current' : 'pending');
        return `<ds-step data-step="${p.id}" step="${p.id}" state="${state}"
          label="${escapeHtml(row?.etiqueta || p.nombre)}">${state === 'current'
          ? `<p class="step-note">Etapa actual. <ds-button density="compact" data-done="${p.id}">Marcar como completado</ds-button></p>`
          : ''}</ds-step>`;
      }).join('')}
    </div>`;
}

function renderAlerts(root, c) {
  const box = root.querySelector('[data-alerts]');
  if (!c.tiene_tarjeta) { box.innerHTML = '<p class="muted">Sin seguimiento.</p>'; return; }
  const rows = store.itemsOf(c.id, 'alerta');
  box.innerHTML = store.alerts().map((a) => {
    const on = rows.find((r) => r.item === a.id)?.hecho;
    return `<label class="check"><input type="checkbox" data-alert="${a.id}"${on ? ' checked' : ''}>
      <span>${escapeHtml(a.nombre)}</span></label>`;
  }).join('');
}

// Bitácora: se muestran los últimos LOG_PREVIEW eventos; "Ver más" despliega el resto
const LOG_PREVIEW = 5;
let logExpanded = false; // se reinicia al abrir otro contrato

function renderLog(root, c) {
  const all = store.sortedLogOf(c.id);
  const rows = logExpanded ? all : all.slice(0, LOG_PREVIEW);
  const hidden = all.length - LOG_PREVIEW;
  root.querySelector('[data-log-count]').textContent = all.length;
  const more = root.querySelector('[data-log-more]');
  more.hidden = hidden <= 0;
  more.textContent = logExpanded ? 'Ver menos' : `Ver más (${hidden})`;
  more.setAttribute('aria-expanded', String(logExpanded));
  root.querySelector('[data-log]').innerHTML = rows.length
    ? rows.map((b) => `
      <li data-origin="${b.origen}">
        <time class="log-date"${b.fecha ? ` datetime="${b.fecha}"` : ''}>${b.fecha ? date(b.fecha) : 'Sin fecha'}</time>
        <p class="log-text">${escapeHtml(b.texto)}</p>
        <span class="log-origin">${b.origen === 'app' ? 'App' : b.origen === 'nota' ? 'Nota (Excel)' : 'Excel'}</span>
      </li>`).join('')
    : '<li class="muted">Sin registros.</li>';
}

function renderAll(root, c) {
  renderSummary(root, c);
  renderSteps(root, c);
  renderAlerts(root, c);
  renderLog(root, c);
}

async function toggleStep(root, c, item) {
  const row = store.itemsOf(c.id, 'paso').find((r) => r.item === item);
  if (!row) return;
  const before = row.hecho;
  const name = store.steps().find((p) => p.id === item).nombre;
  const change = await attempt(() => store.setItem(c.id, 'paso', item, !before));
  renderSummary(root, c);
  renderSteps(root, c);
  if (!change) return;
  saved(`Paso ${item} ${before ? 'desmarcado' : 'marcado como hecho'}: ${name}.`, async () => {
    await attempt(() => store.undo(change));
    renderSummary(root, c);
    renderSteps(root, c);
  });
}

function closingHint(c) {
  // Texto original del Excel cuando la fecha no se pudo leer (ej. "31/06/2022")
  return !c.plazo_cierre && c.plazo_cierre_texto
    ? `<small class="muted">En el Excel: "${escapeHtml(c.plazo_cierre_texto)}"</small>` : '';
}

export function render(container, id) {
  const c = store.contract(id || lastId);
  if (!c) {
    container.innerHTML = `
      <div class="card empty">
        <p>Elige un contrato en <a href="${href('consulta')}">Consulta</a> para ver su ficha.</p>
      </div>`;
    return;
  }
  if (c.id !== lastId) logExpanded = false;
  lastId = c.id;
  container.innerHTML = `
    <div class="ficha" data-contrato="${escapeHtml(c.id)}">
      <article class="card ficha-head">
        <div class="ficha-title">
          <div>
            <h2 class="card-title">${escapeHtml(c.id)}</h2>
            <p class="muted">${escapeHtml(c.contratista)}</p>
          </div>
          <div class="summary" data-summary></div>
        </div>
        <dl class="facts">
          <div class="facts-wide">
            <dt>Dependencia</dt>
            <dd data-deps>${depsText(c)}</dd>
          </div>
          <div><dt>Valor</dt><dd>${currency(c.valor)}</dd></div>
          <div><dt>SECOP</dt><dd>${secopLink(c)}</dd></div>
        </dl>
        <div class="ficha-actions">
          <ds-button density="compact" data-edit>Editar datos</ds-button>
          <ds-button density="compact" variant="danger" data-delete>Eliminar contrato</ds-button>
        </div>
      </article>

      <section class="card" aria-labelledby="h-fechas">
        <h3 class="section-title" id="h-fechas">Fechas</h3>
        <div class="date-grid">
          <div class="field">
            <span class="field-label" id="lbl-pc">Pérdida de competencia</span>
            <ds-datepicker data-date="perdida_competencia" aria-labelledby="lbl-pc"${c.perdida_competencia ? ` value="${c.perdida_competencia}"` : ''}></ds-datepicker>
            <p class="field-error" data-date-error="perdida_competencia" hidden></p>
          </div>
          <div class="field">
            <span class="field-label" id="lbl-pl">Plazo para cierre</span>
            <ds-datepicker data-date="plazo_cierre" aria-labelledby="lbl-pl"${c.plazo_cierre ? ` value="${c.plazo_cierre}"` : ''}></ds-datepicker>
            <p class="field-error" data-date-error="plazo_cierre" hidden></p>
            ${closingHint(c)}
          </div>
        </div>
      </section>

      <div class="ficha-cols">
        <section class="card" aria-labelledby="h-pasos">
          <h3 class="section-title" id="h-pasos">Pasos de la liquidación</h3>
          <div data-steps></div>
        </section>
        <section class="card" aria-labelledby="h-alertas">
          <h3 class="section-title" id="h-alertas">Alertas</h3>
          <div class="checks" data-alerts></div>
        </section>
      </div>

      <section class="card" aria-labelledby="h-bitacora">
        <h3 class="section-title" id="h-bitacora">Bitácora <span class="muted">(<span data-log-count></span>)</span></h3>
        <form class="log-form" data-log-form>
          <div class="field">
            <span class="field-label" id="lbl-lf">Fecha</span>
            <ds-datepicker data-log-date aria-labelledby="lbl-lf" value="${todayIso()}"></ds-datepicker>
          </div>
          <label class="field log-field">
            <span class="field-label">Observación</span>
            <textarea data-log-text rows="2" placeholder="Qué pasó, quién, qué sigue"></textarea>
          </label>
          <ds-button type="submit" data-log-add>Agregar</ds-button>
        </form>
        <ol class="log" data-log id="log-list"></ol>
        <div class="log-more"><ds-button density="compact" data-log-more aria-controls="log-list" hidden></ds-button></div>
      </section>
    </div>`;

  const root = container.querySelector('.ficha');
  renderAll(root, c);

  // Editar datos (formulario aparte) y eliminar (con confirmación)
  root.querySelector('[data-edit]').addEventListener('click', () => { location.hash = href('editar', c.id); });
  root.querySelector('[data-delete]').addEventListener('click', () => deleteContract(c));

  // Pasos: clic en el encabezado o en "Marcar como completado"
  root.querySelector('[data-steps]').addEventListener('ds-step-select', (e) => {
    toggleStep(root, c, Number(e.target.dataset.step));
  });
  root.querySelector('[data-steps]').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-done]');
    if (btn) toggleStep(root, c, Number(btn.dataset.done));
  });

  // Alertas
  root.querySelector('[data-alerts]').addEventListener('change', async (e) => {
    const item = Number(e.target.dataset.alert);
    if (!item) return;
    const on = e.target.checked;
    const change = await attempt(() => store.setItem(c.id, 'alerta', item, on));
    renderSummary(root, c);
    if (!change) { renderAlerts(root, c); return; } // la casilla vuelve a lo guardado
    saved(`Alerta ${on ? 'activada' : 'desactivada'}: ${store.alerts().find((a) => a.id === item).nombre}.`, async () => {
      await attempt(() => store.undo(change));
      renderSummary(root, c);
      renderAlerts(root, c);
    });
  });

  // Fechas (Fase 13, paso 4): cada una se guarda sola, pero van juntas. Con una sola llena no se
  // guarda nada: la otra se marca con el aviso de la Fase 11 y las dos se guardan al elegir la segunda
  const dateBox = root.querySelector('[aria-labelledby="h-fechas"]');
  const pickers = [...dateBox.querySelectorAll('ds-datepicker[data-date]')];
  const pickerOf = (field) => pickers.find((dp) => dp.dataset.date === field);
  const LABELS = { perdida_competencia: 'Pérdida de competencia', plazo_cierre: 'Plazo para cierre' };
  const gap = () => store.missingDate(pickerOf('perdida_competencia').value, pickerOf('plazo_cierre').value);
  let gapToast = null;
  const showGap = () => {
    const name = gap();
    dateBox.querySelectorAll('[data-date-error]').forEach((msg) => {
      msg.textContent = msg.dataset.dateError === name ? store.DATE_MISSING[name] : '';
      msg.hidden = !msg.textContent;
    });
    // Marca de error con dsRequired (se quita sola al elegir la fecha que falta)
    const missing = dsRequired(dateBox, {
      custom: pickers.map((dp) => ({ element: dp, label: LABELS[dp.dataset.date], isEmpty: () => gap() === dp.dataset.date })),
      focus: !!name,
    });
    if (gapToast?.isConnected) gapToast.dismiss();
    gapToast = missing.length ? pushToast(requiredToast(missing, { heading: 'Falta la otra fecha', ms: 8000 })) : null;
  };
  // Plazo anterior a la pérdida (ampliación del criterio 6): no se guarda, se marca el plazo y se
  // avisa. La marca es propia (data-order-error); dsRequired no la quita. Va después de showGap(),
  // que vacía los mensajes. Devuelve true si el orden está mal
  let orderToast = null;
  const showOrder = ({ warn = true } = {}) => {
    const plazo = pickerOf('plazo_cierre');
    const msg = dateBox.querySelector('[data-date-error="plazo_cierre"]');
    const bad = store.datesOutOfOrder(pickerOf('perdida_competencia').value, plazo.value);
    if (orderToast?.isConnected) orderToast.dismiss();
    orderToast = null;
    if (bad) {
      plazo.setAttribute('aria-invalid', 'true');
      plazo.setAttribute('data-order-error', '');
      msg.textContent = store.DATE_ORDER;
      msg.hidden = false;
      if (warn) orderToast = toast(store.DATE_ORDER, { variant: 'warning', title: 'No se guardaron las fechas', ms: 8000 });
    } else if (plazo.hasAttribute('data-order-error')) {
      plazo.removeAttribute('aria-invalid');
      plazo.removeAttribute('data-order-error');
    }
    return bad;
  };
  // Un respaldo importado puede traer el plazo antes de la pérdida (decisión A): se marca al abrir
  showOrder({ warn: false });
  pickers.forEach((dp) => {
    dp.addEventListener('change', async () => {
      if (gap()) { showGap(); return; } // todavía no se guarda
      showGap(); // quita la marca y el aviso, si los había
      if (showOrder()) return; // no se guarda hasta que el plazo sea igual o posterior
      // Las dos cambian juntas cuando la primera esperaba a la segunda
      const both = pickers.every((p) => p.value !== (c[p.dataset.date] || ''));
      const ok = await attempt(() => store.setDates(c.id, pickerOf('perdida_competencia').value, pickerOf('plazo_cierre').value));
      if (!ok) {
        pickers.forEach((p) => { p.value = c[p.dataset.date] || ''; });
        return;
      }
      renderSummary(root, c); // la píldora de competencia sigue a la fecha
      const one = dp.dataset.date === 'plazo_cierre' ? 'plazo para cierre' : 'pérdida de competencia';
      saved(both
        ? `Fechas guardadas: pérdida de competencia ${date(c.perdida_competencia)} y plazo para cierre ${date(c.plazo_cierre)}.`
        : `Fecha guardada: ${one} ${date(dp.value)}.`, null, 'success');
    });
  });

  // Bitácora
  root.querySelector('[data-log-more]').addEventListener('click', () => {
    logExpanded = !logExpanded;
    renderLog(root, c);
  });
  const form = root.querySelector('[data-log-form]');
  const text = form.querySelector('[data-log-text]');
  form.querySelector('[data-log-add]').addEventListener('click', () => form.requestSubmit());
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!text.value.trim()) { text.focus(); toast('Escribe la observación antes de agregarla.', { variant: 'warning' }); return; }
    // Si falla, el texto se queda en la caja para volver a intentarlo
    if (!await attempt(() => store.addLog(c.id, form.querySelector('[data-log-date]').value, text.value))) return;
    text.value = '';
    renderLog(root, c);
    saved('Observación agregada a la bitácora.', null, 'success');
  });
}

/**
 * Eliminar: confirmación con lo que se pierde; al confirmar se vuelve a la Consulta con un aviso
 * «Deshacer», que repone el contrato, sus avances y su bitácora en sus posiciones.
 */
async function deleteContract(c) {
  const steps = store.itemsOf(c.id, 'paso').filter((r) => r.hecho).length;
  const log = store.logOf(c.id).length;
  const ok = await dsConfirm({
    heading: 'Eliminar contrato',
    message: htmlNode(`<p>Se eliminará <strong>${escapeHtml(c.id)}</strong> (${escapeHtml(c.contratista)}) con su seguimiento`
      + ` (${steps} de ${store.steps().length} pasos hechos) y ${log} ${log === 1 ? 'entrada' : 'entradas'} de bitácora.</p>`
      + '<p>Podrás deshacerlo desde el aviso que aparece al eliminar.</p>'),
    confirmLabel: 'Eliminar',
    variant: 'danger',
  });
  if (!ok) return;
  let change;
  try {
    change = await store.removeContract(c.id);
  } catch (err) {
    failed(err, err.offline ? undefined : 'No se pudo eliminar');
    return;
  }
  lastId = null;
  location.hash = href('consulta');
  toast(`Contrato eliminado: ${c.id}.`, {
    variant: 'info',
    action: {
      label: 'Deshacer',
      run: async () => {
        try { await store.undo(change); } catch (err) { failed(err); return; }
        store.notify();
      },
    },
  });
}

export const currentId = () => lastId;
