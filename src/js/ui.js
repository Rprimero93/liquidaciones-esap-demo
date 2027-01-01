/** Piezas de interfaz compartidas por las vistas: aviso flotante e insignia de origen de datos. */
import * as store from './store.js';

// 'base' desde la Fase 13; 'demo': la demo publicada (Fase 15), con datos inventados en memoria.
// El origen no cambia mientras la app está abierta (store.getSource)
const SOURCE_LABEL = { base: 'Datos de la base', demo: 'Demo: datos inventados' };

/** Corte de celular, el mismo del CSS (768 px). */
export const MOBILE_QUERY = '(max-width: 768px)';

/** Pinta la insignia de origen de datos. */
export function refreshSource() {
  const el = document.getElementById('data-source');
  if (!el) return;
  el.textContent = SOURCE_LABEL[store.getSource()];
  el.dataset.source = store.getSource();
}

/**
 * HTML ya escapado → nodo para el `message` de dsConfirm() (Fase 10), que no acepta cadenas
 * HTML. Se arma con un <template>: el contenido no se ejecuta ni se pinta hasta insertarlo.
 */
export function htmlNode(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  return tpl.content;
}

/** Título por defecto de cada tipo de aviso (Fase 6, plan aprobado por Ricardo). */
const TOAST_TITLES = {
  success: 'Guardado',
  info: 'Hecho',
  warning: 'Falta un dato',
  error: 'No se pudo guardar',
};

/**
 * Aviso flotante. `variant`: success | info | warning | error (ícono, color y
 * título por defecto); `title` reemplaza el título del tipo. `action` opcional:
 * { label, run } — agrega un botón (ej. "Deshacer") que ejecuta run() y cierra
 * el aviso. Los errores se anuncian con role="alert" y duran más.
 */
export function toast(message, { variant = 'info', title, ms, action } = {}) {
  const el = document.createElement('ds-toast');
  el.setAttribute('variant', variant);
  el.setAttribute('heading', title || TOAST_TITLES[variant] || '');
  el.setAttribute('auto-dismiss', String(ms ?? (variant === 'error' ? 8000 : 4000)));
  if (variant === 'error') { el.setAttribute('role', 'alert'); el.setAttribute('aria-live', 'assertive'); }
  el.append(message);
  if (action) {
    const btn = document.createElement('ds-button');
    btn.setAttribute('density', 'compact');
    btn.setAttribute('slot', 'actions');
    btn.textContent = action.label;
    btn.addEventListener('click', () => { action.run(); el.dismiss(); });
    el.append(btn);
  }
  return pushToast(el);
}

/**
 * Aviso de una lectura o escritura que falló (StoreError de store.js, Fase 13): el cambio no
 * quedó guardado. Sin conexión con la base lleva su propio título.
 */
export function failed(err, title) {
  console.warn(err);
  return toast(err?.message || 'El cambio no se guardó.', {
    variant: 'error',
    title: err?.offline ? 'Sin conexión con la base' : (title || 'No se pudo guardar'),
  });
}

/**
 * Corre una lectura o escritura del store; si falla, avisa con failed() (`title` es el título del
 * aviso cuando la base sí respondió). Devuelve { ok, value }.
 */
export async function guard(task, title) {
  try {
    return { ok: true, value: await task() };
  } catch (err) {
    failed(err, title);
    return { ok: false };
  }
}

/**
 * Marca (o desmarca) el plazo para cierre cuando es anterior a la pérdida de competencia, con su
 * mensaje en `msg`. Solo quita la marca que puso ella (data-order-error), nunca la de dsRequired.
 */
export function markDateOrder(picker, msg, on) {
  if (on) {
    picker.setAttribute('aria-invalid', 'true');
    picker.setAttribute('data-order-error', '');
    msg.textContent = store.DATE_ORDER;
    msg.hidden = false;
  } else if (picker.hasAttribute('data-order-error')) {
    picker.removeAttribute('aria-invalid');
    picker.removeAttribute('data-order-error');
    msg.textContent = '';
    msg.hidden = true;
  }
}

/** Agrega a la pila un <ds-toast> ya armado (el de toast() o el requiredToast() del Core, Fase 11). */
export function pushToast(el) {
  const stack = document.getElementById('toast-stack');
  stack.append(el);
  // Pila corta (Fase 6): los avisos con título e ícono son más altos y, apilados, tapaban
  // controles de la página en celular. Se cierran los más viejos: 1 visible en celular, 3 en escritorio
  const max = matchMedia(MOBILE_QUERY).matches ? 1 : 3;
  const live = [...stack.querySelectorAll('ds-toast:not([closing])')];
  live.slice(0, Math.max(0, live.length - max)).forEach((t) => t.dismiss());
  return el;
}

/**
 * Píldora de pérdida de competencia (Fase 6): mismo nivel y color que el panel del
 * Tablero (store.deadlineOf). Va debajo del estado; los contratos cerrados no la llevan
 * (devuelve ''). El texto visible no basta solo (dice «En plazo»): el prefijo oculto
 * y el title dicen a qué se refiere. Desde la Fase 10 es la .ds-pill del Core (pill.css);
 * data-level se conserva para las pruebas y data-status da el color.
 */
export function deadlinePill(c) {
  if (store.statusOf(c.id) === 'cerrado') return '';
  const { dias, nivel } = store.deadlineOf(c);
  const level = store.DEADLINE_LEVELS.find((l) => l.id === nivel);
  const text = nivel === 'proximo'
    ? (dias === 0 ? 'Vence hoy' : `Vence en ${dias} ${dias === 1 ? 'día' : 'días'}`)
    : level.nombre;
  return `<span class="ds-pill" data-status="${LEVEL_STATUS[nivel]}" data-level="${nivel}" data-deadline-pill title="Pérdida de competencia: ${text.toLowerCase()}">`
    + `<span class="ds-pill-icon" aria-hidden="true">${level.icono}</span>`
    + `<span class="ds-visually-hidden">Pérdida de competencia: </span>${text}</span>`;
}

/** Nivel de pérdida de competencia → estado de la .ds-pill del Core (color de la píldora). */
export const LEVEL_STATUS = { vencido: 'danger', proximo: 'warn', 'en-plazo': 'ok', 'sin-fecha': 'none' };
