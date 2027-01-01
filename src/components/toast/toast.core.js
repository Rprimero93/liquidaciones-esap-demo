/**
 * <ds-toast> — aviso flotante (Fase 10, adaptado desde Form_Comisiones).
 * Custom element AUTÓNOMO, Shadow DOM: envuelve un <div role="status"> (no
 * hay elemento nativo equivalente, a diferencia de <ds-button> que envuelve
 * un <button> real). Convención de .core.js: docs/05_BACKEND.md §4.
 *
 * Slots: por defecto (mensaje) + `actions` (opcional — botones, ej.
 * <ds-button density="compact">). El Core NO decide layout de página: no se
 * posiciona a sí mismo como capa fija en el borde de la ventana ni apila
 * varias instancias — eso es responsabilidad de quien lo monta (ver
 * stories/toast.story.js, que muestra la pila corta: 1 en celular, 3 en
 * escritorio), igual que <ds-button> no decide el layout de fila de botones
 * (docs/05_BACKEND.md §9). Tampoco conoce lógica de "confirmación": el
 * consumidor escucha los clicks de lo que slotee en `actions` y llama a
 * `dismiss()` cuando corresponda.
 *
 * Atributos:
 * - `auto-dismiss` (ms, opcional): si es > 0, se autocierra tras ese tiempo.
 *   Fase 31: el conteo se pausa mientras el puntero o el foco están dentro
 *   del aviso (si no, «×» y las acciones se escapan del teclado).
 * - `variant` (Fase 31, opcional): `info` | `success` | `warning` | `error`.
 *   Agrega ícono SVG, brillo del color del tipo a la izquierda (Fase 36: fondo
 *   del tipo con 20 % del color de su texto) y botón «×»
 *   (aria-label «Cerrar aviso»). Sin `variant` el aviso se ve como antes de
 *   la Fase 31 (sin ícono, sin brillo, sin «×»): compatible con las copias
 *   que ya existen. Los colores salen de --color-status-<tipo>-text/-bg del
 *   estilo; el consumidor puede pisarlos con --toast-tone / --toast-glow.
 * - `heading` (Fase 31, opcional): título sobre el mensaje, como texto plano
 *   (nunca se interpreta como HTML).
 * Teclado (Fase 31): Escape cierra el aviso si el foco está dentro.
 * El rol lo decide el consumidor: por defecto `status`/`polite`; para un
 * error urgente puede poner role="alert" antes de insertarlo.
 *
 * Partes: card, icon, title, message, actions, close.
 * Tokens opcionales del consumidor (Fase 31, mismos nombres que la copia de
 * Liquidaciones_ESAP_v2): --toast-bg, --toast-border, --toast-radius,
 * --toast-shadow, --toast-tone, --toast-glow, --toast-glow-size,
 * --toast-icon-bg, --toast-icon-radius, --toast-icon-shadow,
 * --toast-message-color, --toast-close-color, --toast-close-hover.
 *
 * Método público:
 * - `dismiss()`: dispara el evento `close` (bubbles, composed) y se quita a
 *   sí mismo del DOM tras la animación de salida (o de inmediato con
 *   `prefers-reduced-motion: reduce`, que no dispara `animationend`).
 */

// Íconos de trazo por tipo (24×24, currentColor = color del tipo)
const TOAST_ICONS = {
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/>',
  success: '<circle cx="12" cy="12" r="9"/><path d="m8.5 12.5 2.5 2.5 4.5-5"/>',
  warning: '<path d="M10.3 4.2 2.6 17.5A2 2 0 0 0 4.3 20.5h15.4a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0Z"/><path d="M12 9.5v4"/><path d="M12 17h.01"/>',
  error: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5"/><path d="M12 16h.01"/>',
};

class DsToast extends HTMLElement {
  connectedCallback() {
    if (this.shadowRoot) return; // ya montado (reconexión al DOM)
    const variant = TOAST_ICONS[this.getAttribute('variant')] ? this.getAttribute('variant') : null;
    const shadow = this.attachShadow({ mode: 'open' });
    shadow.innerHTML = `
      <style>
        :host {
          display: block;
          box-sizing: border-box;
          position: relative;
          z-index: var(--layer-toast, 500);
          max-width: min(90vw, var(--toast-max-width));
          animation: ds-toast-in var(--motion-duration-fast, .15s) var(--motion-easing-standard, ease);
        }
        :host([closing]) {
          animation: ds-toast-out var(--motion-duration-fast, .15s) var(--motion-easing-standard, ease) forwards;
        }
        /* Color de cada tipo: tokens de estado del estilo (respaldo legible si el estilo no los define).
           Fase 36: el brillo es el fondo claro del tipo con un 20 % del color de su texto (más
           intenso; llevado desde el app.css de Liquidaciones_ESAP_v2). --toast-glow sigue ganando. */
        :host([variant="info"])    { --_tone: var(--color-status-info-text, var(--color-text));   --_bg: var(--color-status-info-bg, transparent); }
        :host([variant="success"]) { --_tone: var(--color-status-ok-text, var(--color-text));     --_bg: var(--color-status-ok-bg, transparent); }
        :host([variant="warning"]) { --_tone: var(--color-status-warn-text, var(--color-text));   --_bg: var(--color-status-warn-bg, transparent); }
        :host([variant="error"])   { --_tone: var(--color-status-danger-text, var(--color-text)); --_bg: var(--color-status-danger-bg, transparent); }
        :host([variant]) { --_glow: color-mix(in srgb, var(--_tone) 20%, var(--_bg)); }
        .card {
          box-sizing: border-box;
          display: flex;
          align-items: center;
          gap: var(--toast-content-gap);
          background: var(--toast-bg, var(--color-surface-panel, var(--color-surface, #fff)));
          border: 1px solid var(--toast-border, var(--color-border, currentColor));
          border-radius: var(--toast-radius, var(--radius-md, 4px));
          padding-inline: var(--toast-padding-inline);
          padding-block: var(--toast-padding-block);
          backdrop-filter: blur(var(--surface-blur, 0));
          -webkit-backdrop-filter: blur(var(--surface-blur, 0));
          box-shadow:
            var(--toast-shadow, var(--shadow-lg, none)),
            var(--surface-inner-top, 0 0 transparent),
            var(--surface-inner-bottom, 0 0 transparent);
        }
        /* Con tipo: ancho fijo, contenido arriba y brillo del tipo detrás del ícono */
        :host([variant]) { width: min(90vw, var(--toast-max-width)); }
        :host([variant]) .card {
          align-items: flex-start;
          background:
            radial-gradient(var(--toast-glow-size, 9rem 9rem) at 0 50%, var(--toast-glow, var(--_glow, transparent)), transparent 70%),
            var(--toast-bg, var(--color-surface-panel, var(--color-surface, #fff)));
        }
        .icon {
          flex-shrink: 0;
          display: grid;
          place-items: center;
          width: var(--toast-icon-box, 2.5rem);
          height: var(--toast-icon-box, 2.5rem);
          border-radius: var(--toast-icon-radius, var(--radius-md, 4px));
          background: var(--toast-icon-bg, var(--color-surface, #fff));
          box-shadow: var(--toast-icon-shadow, none);
          color: var(--toast-tone, var(--_tone, var(--color-text, inherit)));
        }
        .icon svg { width: 1.375rem; height: 1.375rem; }
        .body {
          flex: 1;
          min-width: 0;
          display: flex;
          flex-direction: column;
          gap: var(--space-1, .25rem);
        }
        /* Sin tipo el cuerpo se comporta como antes: mensaje y acciones en fila */
        :host(:not([variant])) .body { flex-direction: row; align-items: center; gap: var(--toast-content-gap); }
        .title {
          margin: 0;
          font-family: var(--font-family-base, inherit);
          font-size: var(--font-size-md, 1rem);
          font-weight: var(--font-weight-bold, 600);
          line-height: 1.3;
          color: var(--color-text, inherit);
        }
        .msg {
          flex: 1;
          margin: 0;
          font-family: var(--font-family-base, inherit);
          font-size: var(--font-size-sm, .875rem);
          color: var(--toast-message-color, var(--color-text, inherit));
          overflow-wrap: anywhere;
        }
        :host([variant]) .msg { line-height: 1.45; }
        .actions {
          display: flex;
          gap: var(--toast-actions-gap);
          flex-shrink: 0;
        }
        :host([variant]) .actions { margin-top: var(--space-1, .25rem); }
        .close {
          flex-shrink: 0;
          display: grid;
          place-items: center;
          width: var(--target-size-min, 24px);
          height: var(--target-size-min, 24px);
          min-width: 1.75rem;
          min-height: 1.75rem;
          margin: calc(-1 * var(--space-1, .25rem)) calc(-1 * var(--space-1, .25rem)) 0 0;
          padding: 0;
          border: 0;
          border-radius: var(--radius-md, 4px);
          background: transparent;
          color: var(--toast-close-color, var(--color-text-muted, var(--color-text, inherit)));
          cursor: pointer;
        }
        .close svg { width: 1.125rem; height: 1.125rem; }
        .close:hover { background: var(--toast-close-hover, var(--color-surface-alt, transparent)); color: var(--color-text, inherit); }
        .close:focus-visible { outline: var(--focus-offset-sm, 2px) solid var(--color-focus, currentColor); outline-offset: 1px; }
        .icon[hidden], .title[hidden], .actions[hidden], .close[hidden] { display: none; }
        @keyframes ds-toast-in {
          from { opacity: 0; transform: translateY(var(--space-2, .5rem)); }
          to   { opacity: 1; transform: translateY(0); }
        }
        @keyframes ds-toast-out {
          from { opacity: 1; transform: translateY(0); }
          to   { opacity: 0; transform: translateY(var(--space-2, .5rem)); }
        }
        @media (prefers-reduced-motion: reduce) {
          :host, :host([closing]) { animation: none; }
        }
      </style>
      <div class="card" part="card">
        <span class="icon" part="icon" aria-hidden="true" hidden>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${variant ? TOAST_ICONS[variant] : ''}</svg>
        </span>
        <div class="body">
          <p class="title" part="title" hidden></p>
          <p class="msg" part="message"><slot></slot></p>
          <div class="actions" part="actions" hidden><slot name="actions"></slot></div>
        </div>
        <button class="close" part="close" type="button" aria-label="Cerrar aviso" hidden>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>
        </button>
      </div>
    `;

    // ARIA: el host es el nodo real en el árbol de accesibilidad — se
    // completa solo si el consumidor no lo pisó a mano.
    if (!this.hasAttribute('role')) this.setAttribute('role', 'status');
    if (!this.hasAttribute('aria-live')) this.setAttribute('aria-live', 'polite');

    // Ícono y «×» solo con tipo (Fase 31, D1)
    const closeBtn = shadow.querySelector('.close');
    if (variant) {
      shadow.querySelector('.icon').hidden = false;
      closeBtn.hidden = false;
    }
    closeBtn.addEventListener('click', () => this.dismiss());

    // Título: texto plano del atributo (nunca HTML)
    const heading = this.getAttribute('heading');
    const titleEl = shadow.querySelector('.title');
    if (heading) { titleEl.textContent = heading; titleEl.hidden = false; }

    // El slot "actions" no debe dejar un gap vacío cuando nadie sloteó nada.
    const actionsSlot = shadow.querySelector('slot[name="actions"]');
    const actionsWrap = shadow.querySelector('.actions');
    const syncActions = () => {
      actionsWrap.hidden = actionsSlot.assignedElements().length === 0;
    };
    actionsSlot.addEventListener('slotchange', syncActions);
    syncActions();

    // Escape cierra si el foco está dentro (el keydown del Shadow DOM llega al host)
    this.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); this.dismiss(); }
    });

    // Cierre automático con pausa: mientras el puntero o el foco están dentro no corre
    this._ms = Number(this.getAttribute('auto-dismiss'));
    this._hover = false;
    this._focus = false;
    const sync = () => (this._hover || this._focus ? this._pause() : this._start());
    this.addEventListener('pointerenter', () => { this._hover = true; sync(); });
    this.addEventListener('pointerleave', () => { this._hover = false; sync(); });
    this.addEventListener('focusin', () => { this._focus = true; sync(); });
    this.addEventListener('focusout', (e) => {
      if (!this.contains(e.relatedTarget) && !shadow.contains(e.relatedTarget)) { this._focus = false; sync(); }
    });
    this._start();
  }

  _start() {
    clearTimeout(this._timer);
    if (this._ms > 0 && !this._dismissing) this._timer = setTimeout(() => this.dismiss(), this._ms);
  }

  _pause() {
    clearTimeout(this._timer);
  }

  disconnectedCallback() {
    clearTimeout(this._timer);
  }

  dismiss() {
    if (this._dismissing) return;
    this._dismissing = true;
    clearTimeout(this._timer);
    this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
    this.setAttribute('closing', '');
    const finish = () => this.remove();
    // Con prefers-reduced-motion la animación de salida queda anulada
    // (ver <style> arriba) y 'animationend' nunca llegaría a disparar.
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      finish();
    } else {
      this.addEventListener('animationend', finish, { once: true });
    }
  }
}

customElements.define('ds-toast', DsToast);
