/**
 * Diálogo de confirmación — dsConfirm() (Fase 33). Llevado al Core desde
 * confirmDialog() de Liquidaciones_ESAP_v2 (js/ui.js, Fases 5 y 8).
 *
 * Función sobre un <dialog> nativo abierto con showModal(), no un custom
 * element (decisión D1 de la reapertura 2026-12-21): el modal nativo ya deja
 * inerte el resto de la página, cierra con Escape y tiene rol de diálogo.
 * El aspecto sale de dialog.css (clase .ds-dialog), que el consumidor carga.
 *
 * Requiere <ds-button> registrado (components/button/button.core.js): este
 * archivo no lo importa para no registrarlo dos veces si el consumidor ya lo
 * cargó desde otra ruta.
 *
 * Uso:
 *   import { dsConfirm } from './components/dialog/dialog.js';
 *   const ok = await dsConfirm({
 *     heading: 'Eliminar contrato',
 *     message: 'Se borra el contrato 123-2026. No se puede deshacer.',
 *     confirmLabel: 'Eliminar',
 *     variant: 'danger',
 *   });
 *
 * Opciones:
 *   heading       título (texto plano, nunca HTML).
 *   message       texto plano (se pone en un <p>) o un nodo del DOM para
 *                 contenido rico (párrafos, listas); nunca una cadena HTML.
 *   confirmLabel  texto del botón de confirmar (por defecto «Aceptar»).
 *   cancelLabel   texto del botón de cancelar (por defecto «Cancelar»).
 *   variant       'danger' para acciones destructivas; si no, 'primary'.
 *   extra         { label, run } — botón a la izquierda que ejecuta
 *                 run(boton) sin cerrar el diálogo (ej. «Exportar antes»).
 *
 * Devuelve una promesa: true al confirmar; false al cancelar con el botón,
 * con Escape o con un clic fuera de la tarjeta. El foco arranca en
 * «Cancelar» (lo seguro ante una acción destructiva), queda dentro del
 * diálogo con Tab y Shift+Tab, y vuelve al elemento que lo abrió al cerrar.
 * El <dialog> se agrega dentro del contenedor [data-accent] de quien lo abre
 * (o al <body>), así toma el acento 2 cuando corresponde.
 */
let counter = 0;

// <ds-button> no delega el foco del host: se enfoca su <button> interno
const focusButton = (host) => (host.shadowRoot?.querySelector('button') ?? host).focus();

// Elemento con el foco, entrando en los Shadow DOM (el opener puede ser el <button> de un <ds-button>)
const deepActive = () => {
  let a = document.activeElement;
  while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
  return a;
};

export function dsConfirm({
  heading,
  message,
  confirmLabel = 'Aceptar',
  cancelLabel = 'Cancelar',
  variant,
  extra,
} = {}) {
  const id = `ds-dialog-${++counter}`;
  const opener = deepActive();

  const dlg = document.createElement('dialog');
  dlg.className = 'ds-dialog';
  dlg.setAttribute('aria-labelledby', `${id}-title`);
  dlg.setAttribute('aria-describedby', `${id}-body`);

  const title = document.createElement('h2');
  title.className = 'ds-dialog-title';
  title.id = `${id}-title`;
  title.textContent = heading ?? '';

  const body = document.createElement('div');
  body.className = 'ds-dialog-body';
  body.id = `${id}-body`;
  if (message instanceof Node) body.append(message);
  else if (message != null && message !== '') {
    const p = document.createElement('p');
    p.textContent = String(message);
    body.append(p);
  }

  const actions = document.createElement('div');
  actions.className = 'ds-dialog-actions';
  const button = (role, label) => {
    const b = document.createElement('ds-button');
    b.dataset.dialog = role;
    b.textContent = label;
    return b;
  };
  const extraBtn = extra ? button('extra', extra.label) : null;
  const cancelBtn = button('cancel', cancelLabel);
  const confirmBtn = button('confirm', confirmLabel);
  confirmBtn.setAttribute('variant', variant === 'danger' ? 'danger' : 'primary');
  if (extraBtn) actions.append(extraBtn);
  actions.append(cancelBtn, confirmBtn);

  dlg.append(title, body, actions);
  // Se agrega dentro del contenedor con data-accent de quien lo abre (si lo hay), para que
  // herede la variante de acento (Fase 21); el modal se pinta encima de todo igual.
  let host = opener;
  while (host && host.getRootNode() instanceof ShadowRoot) host = host.getRootNode().host;
  (host?.closest?.('[data-accent]') ?? document.body).append(dlg);

  return new Promise((resolve) => {
    let done = false;
    const close = (value) => {
      if (done) return;
      done = true;
      dlg.close();
      dlg.remove();
      // Devuelve el foco a quien abrió el diálogo, si sigue en la página
      if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus();
      resolve(value);
    };

    // Escape: el navegador dispara 'cancel'; se cierra por esta misma vía
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(false); });

    dlg.addEventListener('click', (e) => {
      // Clic fuera de la tarjeta (sobre el fondo oscurecido). Se mide el
      // rectángulo: un clic en el relleno de la tarjeta también tiene como
      // destino el <dialog> y no debe cerrarlo.
      if (e.target === dlg) {
        const r = dlg.getBoundingClientRect();
        const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
        if (!inside && (e.clientX !== 0 || e.clientY !== 0)) close(false);
        return;
      }
      const btn = e.target.closest('[data-dialog]');
      if (!btn) return;
      if (btn.dataset.dialog === 'extra') extra.run(btn);
      else close(btn.dataset.dialog === 'confirm');
    });

    // Foco atrapado: Tab desde el último botón vuelve al primero y Shift+Tab
    // desde el primero va al último (sin esto, el foco sale a la barra del navegador).
    dlg.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      const items = [...actions.querySelectorAll('ds-button')].filter((b) => !b.hasAttribute('disabled'));
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement?.closest?.('ds-button');
      if (!e.shiftKey && active === last) { e.preventDefault(); focusButton(first); }
      else if (e.shiftKey && active === first) { e.preventDefault(); focusButton(last); }
    });

    dlg.showModal();
    focusButton(cancelBtn);
  });
}
