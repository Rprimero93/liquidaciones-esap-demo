/**
 * Formulario de contrato (Fase 5): #/nuevo registra un contrato y #/editar/<id> modifica
 * número, contratista, valor, enlace SECOP y dependencias (estas desde la Fase 6; antes se
 * editaban en la Ficha, que ahora solo las muestra). Las fechas se piden al registrar y después
 * se editan en la Ficha, igual que pasos, alertas y bitácora.
 *
 * El formato lo revisa store.validateContract(); los 5 campos obligatorios al registrar, el
 * dsRequired() del Core (Fase 11). Las dos fechas no son obligatorias, pero van juntas (Fase 13):
 * si se llena una, la otra se marca con el mismo aviso, y el plazo para cierre no puede ser anterior
 * a la pérdida de competencia (se marca el plazo). Aquí se muestran los mensajes (aria-invalid + aria-describedby),
 * el foco va al primer campo con error y un aviso lista lo que falta. Al editar solo son
 * obligatorios número y contratista: hay contratos de la semilla sin enlace SECOP ni valor.
 */
import * as store from '../js/store.js';
import { href } from '../js/router.js';
import { escapeHtml } from '../js/format.js';
import { dsMoney, moneyText, parseMoney } from '../components/field/money.js';
import { dsRequired, requiredToast } from '../components/field/required.js';
import { failed, pushToast, toast } from '../js/ui.js';
import { dependencyOptions } from './consulta.js';
import { depTagsHtml } from './ficha.js';

const FIELDS = ['numero', 'contratista', 'valor', 'secop'];

/** Mensaje bajo cada campo obligatorio vacío (los de número y contratista son los del store). */
const MISSING = {
  numero: 'Escribe el número del contrato.',
  contratista: 'Escribe el nombre del contratista.',
  valor: 'Escribe el valor en pesos, mayor que cero.',
  secop: 'Pega el enlace del contrato en SECOP.',
  dependencias: 'Agrega al menos una dependencia.',
  ...store.DATE_MISSING,
};

/** Nombre de cada fecha en el aviso de lo que falta. */
const DATE_LABELS = { perdida_competencia: 'Pérdida de competencia', plazo_cierre: 'Plazo para cierre' };

const REQ_MARK = ' <span class="field-req">(obligatorio)</span>';
const errorLine = (name) => `<p class="field-error" id="e-${name}" data-error="${name}" hidden></p>`;
/** Clave de un control del formulario: su name, su fecha o, si es el dropdown, las dependencias. */
const keyOf = (el) => el.getAttribute('name') || el.dataset.date || 'dependencias';

function textField(name, label, { value = '', required = false, hint = '', placeholder = '', inputmode = '' } = {}) {
  return `
    <div class="field">
      <label class="field-label" for="f-${name}">${label}${required ? REQ_MARK : ''}</label>
      <input id="f-${name}" name="${name}" type="text" autocomplete="off" value="${escapeHtml(value)}"
        ${placeholder ? `placeholder="${escapeHtml(placeholder)}"` : ''} ${inputmode ? `inputmode="${inputmode}"` : ''}
        ${required ? `aria-required="true" data-required-label="${label}"` : ''} aria-describedby="${hint ? `h-${name} ` : ''}e-${name}">
      ${hint ? `<small class="field-hint" id="h-${name}">${hint}</small>` : ''}
      ${errorLine(name)}
    </div>`;
}

function dateField(name, label) {
  return `
    <div class="field">
      <span class="field-label" id="lbl-f-${name}">${label}</span>
      <ds-datepicker data-date="${name}" aria-labelledby="lbl-f-${name}"></ds-datepicker>
      ${errorLine(name)}
    </div>`;
}

/**
 * Muestra los errores de formato y, al registrar, lo que falta (`requireAll`). Deja el foco en el
 * primer campo marcado, en el orden de la página. Devuelve { ok, missing }.
 */
function showErrors(form, formatErrors, { requireAll = false, deps } = {}) {
  const errors = { ...formatErrors };
  FIELDS.forEach((name) => {
    const input = form.querySelector(`[name="${name}"]`);
    if (errors[name]) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  });
  const picker = (name) => form.querySelector(`ds-datepicker[data-date="${name}"]`);
  // Plazo anterior a la pérdida (ampliación del criterio 6): la marca es propia, no de dsRequired
  markOrder(form, errors.plazo_cierre === store.DATE_ORDER);
  // Después del formato: dsRequired marca solo lo que falta y respeta las marcas de arriba
  // Una fecha cuenta como faltante solo si la otra está llena (regla de las dos fechas)
  const dateGap = () => store.missingDate(picker('perdida_competencia')?.value, picker('plazo_cierre')?.value);
  const dateChecks = Object.keys(DATE_LABELS).filter(picker)
    .map((name) => ({ element: picker(name), label: DATE_LABELS[name], isEmpty: () => dateGap() === name }));
  const missing = !requireAll ? [] : dsRequired(form, {
    custom: [{ element: form.querySelector('[data-dep-add]'), label: 'Dependencia', isEmpty: () => !deps().length }, ...dateChecks],
    focus: false, // el primero puede ser un error de formato, que dsRequired no conoce
  });
  missing.forEach(({ element }) => { errors[keyOf(element)] = MISSING[keyOf(element)]; });
  form.querySelectorAll('[data-error]').forEach((msg) => {
    msg.textContent = errors[msg.dataset.error] || '';
    msg.hidden = !msg.textContent;
  });
  const first = form.querySelector('[aria-invalid="true"]');
  if (first) {
    // Centrado con su etiqueta: en celular, enfocar solo el campo deja la etiqueta bajo la barra fija
    first.closest('.field').scrollIntoView({ block: 'center' });
    // Dropdown y fechas no pasan el foco a su botón interno
    (first.shadowRoot?.querySelector('[part~="trigger"]') ?? first).focus({ preventScroll: true });
  }
  return { ok: !first, missing };
}

/**
 * Marca (o desmarca) el plazo para cierre cuando es anterior a la pérdida de competencia. Solo
 * quita la marca que puso ella (data-order-error), nunca la de dsRequired.
 */
function markOrder(form, on) {
  const dp = form.querySelector('ds-datepicker[data-date="plazo_cierre"]');
  if (!dp) return; // al editar no hay fechas
  const msg = form.querySelector('[data-error="plazo_cierre"]');
  if (on) {
    dp.setAttribute('aria-invalid', 'true');
    dp.setAttribute('data-order-error', '');
    msg.textContent = store.DATE_ORDER;
    msg.hidden = false;
  } else if (dp.hasAttribute('data-order-error')) {
    dp.removeAttribute('aria-invalid');
    dp.removeAttribute('data-order-error');
    msg.textContent = '';
    msg.hidden = true;
  }
}

/** Valores del formulario; al registrar, también las dos fechas (ISO o null). */
function readFields(form) {
  const fields = Object.fromEntries(FIELDS.map((name) => [name, form.querySelector(`[name="${name}"]`).value]));
  form.querySelectorAll('ds-datepicker[data-date]').forEach((dp) => { fields[dp.dataset.date] = dp.value || null; });
  return fields;
}

/** Dependencias elegidas en el formulario (registrar o editar): etiquetas con «×» y dropdown para agregar. */
function mountDeps(form, initial = []) {
  const chosen = [...initial];
  const box = form.querySelector('[data-deps]');
  const add = form.querySelector('[data-dep-add]');
  const paint = () => {
    box.innerHTML = depTagsHtml(chosen);
    add.innerHTML = dependencyOptions('', chosen);
    add.value = '';
  };
  customElements.whenDefined('ds-dropdown').then(paint);
  add.addEventListener('change', () => {
    if (add.value && !chosen.includes(add.value)) chosen.push(add.value);
    paint();
  });
  box.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-remove]');
    if (!btn) return;
    chosen.splice(chosen.indexOf(btn.dataset.remove), 1);
    paint();
    add.focus();
  });
  return () => [...chosen];
}

function renderForm(container, c) {
  const editing = !!c;
  const v = editing ? store.contractFields(c) : { numero: '', contratista: '', valor: 0, secop: '' };
  const back = editing ? href('ficha', c.id) : href('consulta');
  container.innerHTML = `
    <form class="card contract-form" data-contract-form novalidate aria-labelledby="h-form">
      <h2 class="card-title" id="h-form">${editing ? `Editar datos de ${escapeHtml(c.id)}` : 'Registrar un contrato'}</h2>
      <div class="form-grid">
        ${textField('numero', 'Número del contrato', { value: v.numero, required: true, placeholder: 'Ej. BOG-123-2026',
          hint: editing ? 'Si lo cambias, la ficha, los pasos y la bitácora pasan al número nuevo.' : '' })}
        ${textField('contratista', 'Contratista', { value: v.contratista, required: true })}
        ${textField('valor', 'Valor en pesos', { value: moneyText(v.valor), required: !editing, placeholder: 'Ej. $ 25.000.000', inputmode: 'decimal' })}
        ${textField('secop', 'Enlace SECOP', { value: v.secop, required: !editing, placeholder: 'https://…', inputmode: 'url' })}
      </div>
      <div class="field form-wide">
        <span class="field-label" id="lbl-f-deps">Dependencia${editing ? '' : REQ_MARK}</span>
        <div class="deps-field">
          <div class="dep-tags" data-deps role="group" aria-labelledby="lbl-f-deps"></div>
          <ds-dropdown data-dep-add placeholder="Agregar dependencia" aria-label="Agregar dependencia" aria-describedby="e-dependencias" searchable></ds-dropdown>
        </div>
        ${errorLine('dependencias')}
      </div>
      ${editing ? '' : `
      <div class="date-grid form-wide">
        ${dateField('perdida_competencia', 'Pérdida de competencia')}
        ${dateField('plazo_cierre', 'Plazo para cierre')}
      </div>
      <p class="muted form-note">El contrato arranca con los ${store.steps().length} pasos y las ${store.alerts().length} alertas sin marcar.</p>`}
      <div class="form-actions">
        <ds-button data-cancel>Cancelar</ds-button>
        <ds-button variant="primary" data-submit>${editing ? 'Guardar cambios' : 'Registrar contrato'}</ds-button>
      </div>
    </form>`;

  const form = container.querySelector('[data-contract-form]');
  const deps = mountDeps(form, editing ? store.dependenciesOf(c) : []);
  // Campo «Valor en pesos» (Fase 8): desde la Fase 10, el realce dsMoney() del Core
  dsMoney(form.querySelector('[name="valor"]'));

  // El botón vive en el Shadow DOM de <ds-button>: no envía el formulario solo
  form.querySelector('[data-submit]').addEventListener('click', () => form.requestSubmit());
  form.querySelector('[data-cancel]').addEventListener('click', () => { location.hash = back; });
  // Enter en una caja de texto guarda (sin botón de envío nativo no hay envío implícito)
  form.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('input[type="text"]')) { e.preventDefault(); form.requestSubmit(); }
  });
  // Al corregir un campo se le quitan la marca de error y el mensaje. Mientras siga vacío (o en
  // $ 0) se quedan, igual que la marca de dsRequired
  const isBlank = (el) => {
    if (el.matches('[data-dep-add]')) return !deps().length;
    return keyOf(el) === 'valor' ? parseMoney(el.value) === 0 : !String(el.value ?? '').trim();
  };
  // Aviso de lo que falta: se reemplaza en cada intento y se cierra al completar lo que listaba. En
  // celular tapa los últimos campos y el botón: ahí se cierra con la primera corrección (el mensaje
  // de cada campo sigue)
  let missingToast = null;
  let missingFields = [];
  const closeMissing = () => { if (missingToast?.isConnected) missingToast.dismiss(); missingToast = null; };
  const onFix = (e) => {
    const el = e.target;
    const compact = matchMedia('(max-width: 768px)').matches;
    if (missingToast && !isBlank(el) && (compact || !missingFields.some(isBlank))) closeMissing();
    const msg = form.querySelector(`[data-error="${keyOf(el)}"]`);
    if (!msg || msg.hidden || isBlank(el)) return;
    el.removeAttribute('aria-invalid');
    msg.textContent = ''; // el dropdown copia este texto como su descripción accesible
    msg.hidden = true;
  };
  form.addEventListener('input', onFix);
  // Dropdown y fechas avisan con change. En una caja de texto, change llega al salir del campo:
  // quitaría un error que showErrors() acaba de poner al mover el foco (guardar con Enter)
  // En las fechas, el error de orden se queda mientras el plazo siga antes de la pérdida y se
  // quita al corregir cualquiera de las dos
  const dateValue = (name) => form.querySelector(`ds-datepicker[data-date="${name}"]`)?.value;
  form.addEventListener('change', (e) => {
    if (e.target.matches('input')) return;
    const outOfOrder = store.datesOutOfOrder(dateValue('perdida_competencia'), dateValue('plazo_cierre'));
    if (e.target.dataset?.date && outOfOrder && form.querySelector('[data-order-error]')) return;
    onFix(e);
    if (!outOfOrder) markOrder(form, false);
  });

  // Envío a la base (Fase 13): uno a la vez; mientras espera, otro clic o Enter no envía de nuevo
  let sending = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (sending) return;
    const fields = readFields(form);
    const { ok, missing } = showErrors(form, store.validateContract(fields, editing ? c.id : null), { requireAll: !editing, deps });
    closeMissing();
    missingFields = missing.map((m) => m.element);
    if (missing.length) missingToast = pushToast(requiredToast(missing, { ms: 8000 }));
    if (!ok) return;
    sending = true;
    try {
      if (editing) await saveEdit(c, fields, deps());
      else await register(form, fields, deps());
    } finally {
      sending = false;
    }
  });

  if (!editing) form.querySelector('[name="numero"]').focus();
}

/**
 * Guarda «Editar datos» (datos y dependencias en una sola operación de la base) y abre la Ficha con
 * «Deshacer». Si la base no lo acepta, el formulario se queda como está, con el aviso.
 */
async function saveEdit(c, fields, deps) {
  const oldId = c.id;
  let saved;
  try {
    saved = await store.updateContract(oldId, fields, deps);
  } catch (err) {
    failed(err);
    return;
  }
  const newId = saved.id;
  location.hash = href('ficha', newId);
  toast(newId === oldId ? 'Datos del contrato guardados.' : `Datos guardados. El contrato ahora es ${newId}.`, {
    variant: 'success',
    action: {
      label: 'Deshacer',
      run: async () => {
        try { await store.undo(saved.change); } catch (err) { failed(err); return; }
        if (location.hash === href('ficha', oldId)) store.notify();
        else location.hash = href('ficha', oldId);
      },
    },
  });
}

/** Registra el contrato en la base y abre su Ficha. Si la base no lo acepta, el formulario se queda con lo escrito. */
async function register(form, fields, deps) {
  fields.dependencias = deps;
  let id;
  try {
    id = await store.createContract(fields);
  } catch (err) {
    failed(err, err.offline ? undefined : 'No se pudo registrar');
    return;
  }
  location.hash = href('ficha', id);
  toast(`Contrato registrado: ${id}.`, { variant: 'success' });
}

/** Ruta #/nuevo — en el menú lateral se marca la Consulta, de donde sale el botón. */
export const nuevo = {
  title: 'Nuevo contrato',
  nav: 'consulta',
  render: (container) => renderForm(container, null),
};

/** Ruta #/editar/<id> — en el menú lateral se marca la Ficha. */
export const editar = {
  title: 'Editar contrato',
  nav: 'ficha',
  render(container, id) {
    const c = store.contract(id);
    if (!c) {
      container.innerHTML = `
        <div class="card empty">
          <p>Ese contrato no existe. Elige uno en <a href="${href('consulta')}">Consulta</a>.</p>
        </div>`;
      return;
    }
    renderForm(container, c);
  },
};
