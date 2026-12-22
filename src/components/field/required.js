/**
 * Campos obligatorios — dsRequired() y requiredToast() (Fase 36). Pedido desde
 * Liquidaciones_ESAP_v2 (su Fase 11: campos obligatorios al registrar un contrato).
 *
 * Función sobre un <form> normal, no un componente (decisión D1 de la reapertura
 * 2026-12-21, segunda): revisa los campos obligatorios, los marca con el estado de
 * error de la Fase 26 (aria-invalid="true", que ya pintan field.css, <ds-dropdown> y
 * <ds-datepicker>), enfoca el primero y devuelve la lista de lo que falta. Funciona
 * con o sin `novalidate` en el formulario: no usa la validación del navegador.
 *
 * Campos que revisa (con `required` o `aria-required="true"`): <input> de texto,
 * <textarea>, <select>, <ds-dropdown> y <ds-datepicker>. Un campo realzado con
 * dsMoney() cuenta como vacío si vale $ 0 (decisión D2). No se exigen los campos
 * deshabilitados, ocultos ni los de un <fieldset disabled>. Límite: casillas
 * (checkbox) y opciones (radio) no se revisan; si hacen falta, van como `custom`.
 *
 * Uso:
 *   import { dsRequired, clearRequired, requiredToast } from './components/field/required.js';
 *   const missing = dsRequired(form, {
 *     custom: [{ element: grupo, label: 'Dependencia', isEmpty: () => tags.length === 0 }],
 *   });
 *   if (missing.length) { pila.append(requiredToast(missing)); return; }
 *
 * dsRequired(form, { custom = [], focus = true }):
 *   custom   revisiones propias del consumidor: { element, label, isEmpty }. `element`
 *            es lo que se marca y se enfoca; `isEmpty()` dice si falta.
 *   focus    false para no mover el foco ni desplazar la página.
 *   Devuelve [{ element, label }] en el orden del documento ([] si no falta nada).
 *
 * Nombre de cada campo, en este orden: data-required-label, aria-label,
 * aria-labelledby, su <label> (for= o envolvente) y por último name.
 *
 * La marca se quita sola cuando el usuario corrige el campo (eventos input y
 * change). La función nunca quita un aria-invalid que no puso ella: si el
 * consumidor ya lo había puesto, lo deja como está.
 *
 * clearRequired(form): quita las marcas que puso dsRequired (ej. al limpiar el formulario).
 *
 * requiredToast(missing, { heading, ms }): devuelve un <ds-toast variant="warning">
 * con la lista como frase (decisión D3), sin insertarlo: dónde se apila lo decide el
 * consumidor. Con la lista vacía devuelve null. Requiere <ds-toast> registrado
 * (components/toast/toast.core.js): este archivo no lo importa, igual que dialog.js
 * con <ds-button>.
 */
import { isMoneyField, parseMoney } from './money.js';

const FIELDS = 'input, textarea, select, ds-dropdown, ds-datepicker';
const SKIP_TYPES = new Set(['hidden', 'checkbox', 'radio', 'button', 'submit', 'reset', 'image', 'file']);
const MARK = 'data-ds-required'; // este aria-invalid lo puso dsRequired

// Por formulario: entradas marcadas por la función, para quitar la marca al corregir
const marked = new WeakMap();

const isRequired = (el) => el.hasAttribute('required') || el.getAttribute('aria-required') === 'true';

/** Se exige solo si está habilitado y visible. */
function isActive(el) {
  if (el.matches(':disabled') || el.hasAttribute('disabled')) return false;
  if (el.closest('[hidden], fieldset[disabled]')) return false;
  return typeof el.checkVisibility === 'function' ? el.checkVisibility() : el.getClientRects().length > 0;
}

/** Vacío: sin texto (o solo espacios); en un campo de moneda, $ 0. */
function isEmptyField(el) {
  if (isMoneyField(el)) return parseMoney(el.value) === 0;
  return String(el.value ?? '').trim() === '';
}

const clean = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();

/** Nombre visible del campo para la lista del aviso. */
function labelOf(el) {
  const own = el.getAttribute('data-required-label') || el.getAttribute('aria-label');
  if (clean(own)) return clean(own);
  const ids = clean(el.getAttribute('aria-labelledby'));
  if (ids) {
    const text = ids.split(' ').map((id) => el.ownerDocument.getElementById(id)?.textContent ?? '').join(' ');
    if (clean(text)) return clean(text);
  }
  const label = (el.id && el.ownerDocument.querySelector(`label[for="${CSS.escape(el.id)}"]`)) || el.closest('label');
  if (label && clean(label.textContent)) return clean(label.textContent);
  return clean(el.getAttribute('name'));
}

/** A dónde va el foco: Dropdown y Datepicker no delegan el foco del host a su botón. */
function focusTarget(el) {
  return el.shadowRoot?.querySelector('[part~="trigger"]') ?? el;
}

function mark(el) {
  if (el.getAttribute('aria-invalid') === 'true' && !el.hasAttribute(MARK)) return; // la puso el consumidor
  el.setAttribute('aria-invalid', 'true');
  el.setAttribute(MARK, '');
}

function unmark(el) {
  if (!el.hasAttribute(MARK)) return;
  el.removeAttribute(MARK);
  el.removeAttribute('aria-invalid');
}

/** Un oyente por formulario: al corregir un campo marcado, se le quita la marca. */
function watch(form) {
  if (marked.has(form)) return;
  marked.set(form, []);
  const onEdit = (e) => {
    const path = e.composedPath();
    marked.set(form, marked.get(form).filter((entry) => {
      if (!path.includes(entry.element) || entry.isEmpty()) return true;
      unmark(entry.element);
      return false;
    }));
  };
  form.addEventListener('input', onEdit);
  form.addEventListener('change', onEdit);
}

export function dsRequired(form, { custom = [], focus = true } = {}) {
  const entries = [...form.querySelectorAll(FIELDS)]
    .filter((el) => isRequired(el) && !(el.localName === 'input' && SKIP_TYPES.has(el.type)) && isActive(el))
    .map((el) => ({ element: el, label: labelOf(el), isEmpty: () => isEmptyField(el) }));
  for (const c of custom) {
    if (!c?.element || typeof c.isEmpty !== 'function' || !isActive(c.element)) continue;
    entries.push({ element: c.element, label: clean(c.label) || labelOf(c.element), isEmpty: c.isEmpty });
  }
  // Orden del documento (las revisiones propias se intercalan donde están en la página)
  entries.sort((a, b) => (a.element.compareDocumentPosition(b.element) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));

  watch(form);
  const missing = entries.filter((entry) => entry.isEmpty());
  // Marcas propias de campos que ya no faltan (ej. valor puesto por código): se quitan
  marked.get(form).forEach((entry) => { if (!missing.some((m) => m.element === entry.element)) unmark(entry.element); });
  missing.forEach((entry) => mark(entry.element));
  marked.set(form, missing);

  if (missing.length && focus) {
    const first = missing[0].element;
    first.scrollIntoView({ block: 'center' });
    focusTarget(first).focus({ preventScroll: true });
  }
  return missing.map(({ element, label }) => ({ element, label }));
}

/** Quita todas las marcas que puso dsRequired en el formulario (ej. al limpiarlo); las del consumidor quedan. */
export function clearRequired(form) {
  (marked.get(form) ?? []).forEach((entry) => unmark(entry.element));
  if (marked.has(form)) marked.set(form, []);
}

/** «A», «A y B», «A, B y C». */
const joinNames = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} y ${names.at(-1)}`);

export function requiredToast(missing, { heading = 'Faltan campos obligatorios', ms } = {}) {
  if (!missing?.length) return null;
  const names = missing.map((m) => clean(m.label) || 'campo sin nombre');
  const text = names.length === 1
    ? `Falta 1 campo obligatorio: ${names[0]}.`
    : `Faltan ${names.length} campos obligatorios: ${joinNames(names)}.`;
  const el = document.createElement('ds-toast');
  el.setAttribute('variant', 'warning');
  el.setAttribute('heading', heading);
  if (ms > 0) el.setAttribute('auto-dismiss', String(ms));
  el.append(document.createTextNode(text)); // texto plano, nunca HTML
  return el;
}
