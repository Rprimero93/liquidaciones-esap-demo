/**
 * <ds-dropdown> — selector estilo "glass" con panel flotante (Fase 12,
 * adaptado desde Form_Comisiones). Custom element AUTÓNOMO y
 * FORM-ASSOCIATED (participa en <form> como un <select> real, vía
 * ElementInternals) — a diferencia del original, que necesitaba un
 * <input type="hidden"> aparte emparejado a mano por id.
 * Convención de .core.js: docs/05_BACKEND.md §4.
 *
 * Opciones: hijos livianos <option value="...">Texto</option> — reutiliza
 * la etiqueta nativa como fuente de datos (no se renderiza tal cual; este
 * componente solo lee su value/textContent y dibuja su propia lista dentro
 * del Shadow DOM). Se releen solas por MutationObserver: reemplaza a la
 * función global `llenarDropdown()` del original — basta con mutar los
 * <option> hijos (ej. `dropdown.innerHTML = '<option>...</option>'`).
 *
 * Panel flotante: en vez de "moverlo a <body>" (el truco del original para
 * escapar de un ancestro con overflow:hidden y evitar un glitch de
 * backdrop-filter), usa la Popover API (`popover="manual"`) — promueve el
 * panel a la "top layer" del navegador sin sacarlo del Shadow DOM (mantiene
 * el CSS encapsulado) y sin depender de qué ancestro lo contenga. La
 * posición (arriba/abajo del trigger) se sigue calculando a mano con
 * getBoundingClientRect(), igual que el original. Requiere un navegador con
 * Popover API (Chrome/Edge 114+, Firefox 125+, Safari 17+) — sin polyfill,
 * mismo criterio de "sin dependencias externas" de docs/05_BACKEND.md §4.
 *
 * A diferencia del original (que reubicaba el panel enganchándose a
 * `.ui-stepper__panel` específicamente), la reubicación por animación de un
 * ancestro es genérica: escucha `transitionend`/`animationend` en captura
 * mientras está abierto, sin que este componente conozca a Stepper ni a
 * ningún otro en particular.
 *
 * Validación: `required` se reporta vía ElementInternals — el estado de
 * error se ve con `:user-invalid` (pseudo-clase nativa), no con una clase
 * `.has-error` puesta a mano. `formResetCallback` limpia el valor;
 * `formDisabledCallback`/atributo `disabled` deshabilitan el trigger.
 *
 * Fase 35 (llevado desde la copia de Liquidaciones_ESAP_v2, su Fase 8):
 * - Atributo `searchable`: caja de búsqueda arriba del panel que filtra las opciones al
 *   escribir, sin distinguir mayúsculas ni tildes y sin contar la sangría «— ». Si una opción
 *   tiene `data-parent="<value>"` y coincide, se muestran también sus antecesoras.
 * - `<option data-top>`: la opción se ve en negrita (primer nivel de un árbol).
 * - Teclado (todos los dropdowns, D8): flecha abajo en el disparador abre; las flechas recorren
 *   las opciones visibles (y vuelven a la búsqueda desde la primera); Enter en la búsqueda elige
 *   la primera visible; al cerrar con el foco dentro del panel, vuelve al disparador.
 * - Estructura (D7): el panel contiene .search, .list (role=listbox) y .no-results.
 */
class DsDropdown extends HTMLElement {
  static formAssociated = true;

  static get observedAttributes() {
    return ['required', 'placeholder', 'disabled', 'aria-describedby', 'aria-invalid', 'searchable']; // Fase 26: aria-*; Fase 35: searchable
  }

  constructor() {
    super();
    this._internals = this.attachInternals();
    this.addEventListener('invalid', () => this._setUserInvalid(true)); // Fase 26
    this._value = '';
    this._open = false;
  }

  connectedCallback() {
    if (!this.shadowRoot) this._build();
    this._syncOptions();
    // Fase 19 (corrige la Fase 12; lo anotó Asistente_SGI): value asignado antes de insertar
    if (this._pendingValue !== undefined) {
      const pendiente = this._pendingValue;
      this._pendingValue = undefined;
      this._selectValue(pendiente, { emit: false });
    }
    // Fase 19: disabled puesto antes de insertar (atributo o <fieldset disabled>)
    this._trigger.disabled = this.matches(':disabled');
    this._updateValidity();
    this._observer = new MutationObserver(() => this._syncOptions());
    this._observer.observe(this, { childList: true });
    this._syncAria(); // Fase 26
  }

  disconnectedCallback() {
    this._descObserver?.disconnect(); // Fase 26
    this._observer?.disconnect();
    this._closePanel();
    document.removeEventListener('click', this._onDocClick, true);
    window.removeEventListener('scroll', this._onScroll, true);
    document.removeEventListener('transitionend', this._onAncestorTransition, true);
    document.removeEventListener('animationend', this._onAncestorTransition, true);
  }

  attributeChangedCallback(name) {
    if (!this._trigger) return; // upgrade: attributeChangedCallback puede llegar antes que connectedCallback
    if (name === 'required') this._updateValidity();
    if (name === 'placeholder') this._syncValueDisplay();
    if (name === 'aria-describedby' || name === 'aria-invalid') this._syncAria(); // Fase 26
    if (name === 'searchable') { // Fase 35: se pone y se quita en vivo
      this._search.hidden = !this.hasAttribute('searchable');
      if (this._search.hidden) { this._search.value = ''; this._filter(); }
    }
    if (name === 'disabled') {
      this._trigger.disabled = this.hasAttribute('disabled');
      if (this.hasAttribute('disabled')) this._closePanel();
    }
  }

  // Fase 26: el foco está en el botón interno (Shadow DOM), así que una referencia ARIA puesta
  // en el host no le llega. Se le pasan la descripción (p. ej. el mensaje .ds-field-error) y
  // aria-invalid. La descripción se copia como texto en aria-description y se vuelve a copiar
  // cuando el mensaje cambia: Chrome 158 no usa ariaDescribedByElements hacia fuera del Shadow
  // DOM. Y no aplica :user-invalid a un custom element de formulario al intentar enviar, así que
  // el componente lleva su propio estado :state(user-invalid) (ver _setUserInvalid).
  _syncAria() {
    if (!this._trigger) return;
    const raiz = this.getRootNode();
    const ids = (this.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    const els = ids.map((id) => raiz.getElementById?.(id) || document.getElementById(id)).filter(Boolean);
    this._descObserver?.disconnect();
    const copiar = () => {
      const texto = els.map((el) => el.textContent.trim()).filter(Boolean).join(' ');
      if (texto) this._trigger.setAttribute('aria-description', texto);
      else this._trigger.removeAttribute('aria-description');
    };
    copiar();
    if (els.length) {
      this._descObserver = new MutationObserver(copiar);
      els.forEach((el) => this._descObserver.observe(el, { childList: true, characterData: true, subtree: true }));
    }
    // inválido si la app lo dice (aria-invalid) o si falló la validación nativa (estado propio)
    const invalido = this.getAttribute('aria-invalid') === 'true' || this._internals.states.has('user-invalid');
    if (invalido) this._trigger.setAttribute('aria-invalid', 'true');
    else this._trigger.removeAttribute('aria-invalid');
  }

  // Fase 26: equivalente propio de :user-invalid (ver comentario de _syncAria)
  _setUserInvalid(on) {
    if (on) this._internals.states.add('user-invalid');
    else this._internals.states.delete('user-invalid');
    this._syncAria();
  }

  get value() {
    return this._value;
  }

  set value(v) {
    if (!this._panel) { this._pendingValue = v ?? ''; this._value = v ?? ''; return; } // Fase 19: aún sin construir
    this._selectValue(v ?? '', { emit: false });
  }

  formResetCallback() {
    this._selectValue('', { emit: false });
    this._setUserInvalid(false); // Fase 26
  }

  formDisabledCallback(disabled) {
    if (!this._trigger) return; // Fase 19: antes de insertar; connectedCallback lo aplica
    this._trigger.disabled = disabled;
    if (disabled) this._closePanel();
  }

  _build() {
    const shadow = this.attachShadow({ mode: 'open' });
    shadow.innerHTML = `
      <style>
        :host { display: block; position: relative; width: 100%; }
        .trigger {
          appearance: none;
          -webkit-appearance: none;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: var(--dropdown-trigger-gap);
          width: 100%;
          box-sizing: border-box;
          padding-inline: var(--dropdown-trigger-padding-inline);
          padding-block: var(--dropdown-trigger-padding-block);
          min-height: var(--field-min-height, var(--target-size-min)); /* Fase 23: alto común de campo */
          font: inherit;
          font-size: var(--font-size-md, 1rem);
          color: var(--color-text, inherit);
          text-align: left;
          cursor: pointer;
          background: var(--field-bg, var(--color-surface-alt, transparent));
          border: var(--field-border-width, 1px) solid var(--color-border, currentColor);
          border-radius: var(--field-radius, var(--radius-sm, 4px));
          backdrop-filter: blur(var(--surface-blur, 0));
          -webkit-backdrop-filter: blur(var(--surface-blur, 0));
          transition:
            background var(--motion-duration-fast, .15s) var(--motion-easing-standard, ease),
            border-color var(--motion-duration-fast, .15s) var(--motion-easing-standard, ease),
            box-shadow var(--motion-duration-fast, .15s) var(--motion-easing-standard, ease);
        }
        /* Fase 17: borde de campo al pasar el cursor; sin el token, el mismo borde de reposo.
           Va antes de :user-invalid y [data-open] para que esos estados sigan ganando. */
        .trigger:hover:not(:disabled) {
          border-color: var(--field-border-hover, var(--color-border, currentColor));
          /* Fase 22: relleno de hover; sin el token, el mismo fondo de reposo */
          background: var(--field-bg-hover, var(--field-bg, var(--color-surface-alt, transparent)));
        }
        .trigger:disabled {
          opacity: .5;
          cursor: not-allowed;
        }
        .trigger:focus-visible:not(:disabled) { /* Fase 22: misma especificidad que el hover, para ganarle */
          /* Fase 17: con los tokens de campo, borde de acento + halo en vez del contorno */
          outline: var(--field-focus-outline, var(--focus-offset-sm, 2px) solid var(--color-focus, currentColor));
          outline-offset: var(--focus-offset-sm, 2px);
          border-color: var(--field-border-focus, var(--color-border, currentColor));
          box-shadow: var(--field-focus-halo, none);
          background: var(--field-bg, var(--color-surface-alt, transparent)); /* Fase 22: el foco gana al hover */
        }
        /* Fase 26: estado de error — validación nativa (:user-invalid) o decidido por la app
           (aria-invalid="true" en el host). Misma especificidad que hover y foco y declarado
           después: el error se mantiene con el cursor encima y con foco. Sin los tokens
           (glassmorphism, neumorfismo), el borde #ff8080 de siempre y el fondo de reposo. */
        :host(:is(:user-invalid, :state(user-invalid), [aria-invalid="true"])) .trigger {
          border-color: var(--field-error-border, #ff8080);
          background: var(--field-error-bg, var(--field-bg, var(--color-surface-alt, transparent)));
        }
        :host(:is(:user-invalid, :state(user-invalid), [aria-invalid="true"])) .trigger:focus-visible:not(:disabled) {
          box-shadow: var(--field-error-halo, var(--field-focus-halo, none));
        }
        :host(:is(:user-invalid, :state(user-invalid), [aria-invalid="true"])) .value[data-empty] {
          color: var(--field-error-placeholder, var(--field-placeholder, var(--color-text-muted, inherit)));
        }
        :host([data-open]) .trigger {
          background: var(--color-surface, transparent);
          border-color: var(--color-accent, currentColor);
        }
        .value[data-empty] {
          color: var(--field-placeholder, var(--color-text-muted, inherit)); /* Fase 17 */
        }
        .chevron {
          flex-shrink: 0;
          transition: transform var(--motion-duration-fast, .15s) var(--motion-easing-standard, ease);
        }
        :host([data-open]) .chevron {
          transform: rotate(180deg);
        }
        .panel {
          position: fixed;
          inset: auto;
          margin: 0;
          z-index: var(--layer-dropdown, 200);
          box-sizing: border-box;
          max-height: var(--dropdown-panel-max-height);
          overflow-y: auto;
          padding: var(--dropdown-panel-padding);
          list-style: none;
          display: flex;
          flex-direction: column;
          gap: var(--space-1);
          background: var(--color-surface-panel, var(--color-surface, #fff));
          border: 1px solid var(--color-border, currentColor);
          border-radius: var(--radius-sm, 4px);
          backdrop-filter: blur(var(--surface-blur, 0));
          -webkit-backdrop-filter: blur(var(--surface-blur, 0));
        }
        /* Fase 18 (corrige la Fase 12; lo halló Liquidaciones_ESAP): el display:flex
           de arriba anulaba el display:none que el navegador da a un popover cerrado,
           así que el panel cerrado seguía en pantalla y tapaba los clics de debajo. */
        .panel:not(:popover-open) {
          display: none;
        }
        /* Fase 35: lista y búsqueda dentro del panel (antes el panel era la lista); la lista
           repite el gap del panel, así un dropdown sin búsqueda mide igual que antes */
        .list {
          display: flex;
          flex-direction: column;
          gap: var(--space-1);
          margin: 0;
          padding: 0;
          list-style: none;
        }
        /* Fase 35 (D9): la caja toma los tokens de campo del estilo, como .ds-field. El color del
           panel va debajo del relleno del campo para que, fija arriba, no se transparenten las
           opciones que pasan por detrás. */
        .search {
          position: sticky;
          top: calc(-1 * var(--dropdown-panel-padding, 0px));
          z-index: 1;
          box-sizing: border-box;
          width: 100%;
          min-height: var(--target-size-comfort, 2.75rem); /* 44 px: objetivo táctil (criterio 6) */
          padding-inline: var(--dropdown-option-padding-inline);
          font: inherit;
          font-size: var(--font-size-sm, .875rem);
          color: var(--color-text, inherit);
          background:
            linear-gradient(var(--field-bg, var(--color-surface-alt, transparent)), var(--field-bg, var(--color-surface-alt, transparent))),
            var(--color-surface-panel, var(--color-surface, #fff));
          border: var(--field-border-width, 1px) solid var(--color-border, currentColor);
          border-radius: var(--field-radius, var(--radius-sm, 4px));
          transition:
            border-color var(--motion-duration-fast, .15s) var(--motion-easing-standard, ease),
            box-shadow var(--motion-duration-fast, .15s) var(--motion-easing-standard, ease);
        }
        .search::placeholder {
          color: var(--field-placeholder, var(--color-text-muted, inherit));
          opacity: 1;
        }
        .search:focus-visible {
          outline: var(--field-focus-outline, var(--focus-offset-sm, 2px) solid var(--color-focus, currentColor));
          outline-offset: calc(-1 * var(--focus-offset-sm, 2px));
          border-color: var(--field-border-focus, var(--color-border, currentColor));
          box-shadow: var(--field-focus-halo, none);
        }
        .search[hidden], .no-results[hidden], li[hidden] { display: none; }
        .no-results {
          margin: 0;
          padding-inline: var(--dropdown-option-padding-inline);
          padding-block: var(--dropdown-option-padding-block);
          font-size: var(--font-size-sm, .875rem);
          color: var(--color-text-muted, inherit);
        }
        .option {
          display: flex;
          align-items: center;
          justify-content: space-between;
          width: 100%;
          box-sizing: border-box;
          padding-inline: var(--dropdown-option-padding-inline);
          padding-block: var(--dropdown-option-padding-block);
          font: inherit;
          font-size: var(--font-size-sm, .875rem);
          color: var(--color-text, inherit);
          text-align: left;
          background: transparent;
          border: 1px solid transparent;
          border-radius: var(--radius-sm, 4px);
          cursor: pointer;
          transition: background var(--motion-duration-fast, .15s) var(--motion-easing-standard, ease);
        }
        .option:hover {
          background: var(--color-hover, var(--color-surface-alt, transparent)); /* Fase 17 */
          box-shadow:
            var(--surface-inner-top, 0 0 transparent),
            var(--surface-inner-bottom, 0 0 transparent),
            var(--surface-inner-glow, 0 0 transparent);
        }
        .option[aria-selected="true"] {
          background: var(--color-accent-surface, var(--color-surface-alt, transparent));
          border-color: var(--color-accent, currentColor);
          font-weight: var(--font-weight-medium, 500);
        }
        .option[data-top] { /* Fase 35: primer nivel de un árbol */
          font-weight: var(--font-weight-bold, 600);
        }
        .option[aria-selected="true"]::after {
          content: '✓';
          margin-inline-start: var(--spacing-inline-sm, .5rem);
        }
        .option:focus-visible {
          outline: var(--focus-offset-sm, 2px) solid var(--color-focus, currentColor);
          outline-offset: var(--focus-offset-sm, 2px);
        }
      </style>
      <button type="button" class="trigger" part="trigger" aria-haspopup="listbox" aria-expanded="false">
        <span class="value" part="value" data-empty></span>
        <span class="chevron" part="chevron" aria-hidden="true">▾</span>
      </button>
      <div class="panel" part="panel" popover="manual">
        <input type="search" class="search" part="search" placeholder="Buscar…" aria-label="Buscar en la lista"
          autocomplete="off" spellcheck="false" hidden>
        <ul class="list" part="list" role="listbox" aria-label="Opciones"></ul>
        <p class="no-results" role="status" hidden>No hay resultados</p>
      </div>
    `;
    this._trigger = shadow.querySelector('.trigger');
    this._valueEl = shadow.querySelector('.value');
    this._panel = shadow.querySelector('.panel');
    this._list = shadow.querySelector('.list');
    this._search = shadow.querySelector('.search');
    this._noResults = shadow.querySelector('.no-results');
    this._search.hidden = !this.hasAttribute('searchable');
    this._search.addEventListener('input', () => this._filter());
    this._panel.addEventListener('keydown', (e) => this._onPanelKey(e));

    this._trigger.addEventListener('click', () => this._togglePanel());
    // Fase 35: flecha abajo en el disparador abre el panel y entra a la búsqueda o a la opción elegida
    this._trigger.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowDown') return;
      e.preventDefault();
      if (!this._open) this._openPanel();
      if (!this._open) return; // deshabilitado
      if (this._search.hidden) {
        const opts = this._visibleOptions();
        (opts.find((o) => o.dataset.value === this._value) || opts[0])?.focus({ preventScroll: true });
      } else this._search.focus({ preventScroll: true });
    });
    this._panel.addEventListener('click', (e) => {
      const opt = e.target.closest('[data-value]');
      if (opt) this._selectValue(opt.dataset.value, { emit: true });
    });
    this._panel.addEventListener('toggle', (e) => {
      // El navegador puede cerrar el popover por su cuenta (ej. Escape) —
      // mantiene _open/aria-expanded sincronizados en ese caso.
      if (e.newState === 'closed' && this._open) this._closePanel();
    });

    this._onDocClick = (e) => {
      if (!this._open) return;
      const path = e.composedPath();
      if (!path.includes(this._trigger) && !path.includes(this._panel)) this._closePanel();
    };
    this._onScroll = () => {
      if (!this._open) return;
      // Fase 35: al enfocar la búsqueda el teclado del celular puede desplazar la página: se reubica
      if (this.shadowRoot.activeElement === this._search) this._positionPanel();
      else this._closePanel();
    };
    this._onAncestorTransition = () => {
      if (this._open) this._positionPanel();
    };
    this.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this._open) {
        this._closePanel();
        this._trigger.focus();
      }
    });

    document.addEventListener('click', this._onDocClick, true);
    window.addEventListener('scroll', this._onScroll, true);
    document.addEventListener('transitionend', this._onAncestorTransition, true);
    document.addEventListener('animationend', this._onAncestorTransition, true);

    this._syncValueDisplay();
  }

  _syncOptions() {
    const options = Array.from(this.querySelectorAll(':scope > option'));
    this._list.innerHTML = '';
    options.forEach((opt) => {
      const value = opt.getAttribute('value') ?? opt.textContent.trim();
      const li = document.createElement('li');
      li.setAttribute('role', 'presentation');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'option';
      btn.setAttribute('role', 'option');
      btn.dataset.value = value;
      btn.textContent = opt.textContent.trim();
      btn.setAttribute('aria-selected', String(value === this._value));
      if (opt.hasAttribute('data-top')) btn.dataset.top = ''; // Fase 35
      if (opt.dataset.parent) btn.dataset.parent = opt.dataset.parent; // Fase 35
      li.appendChild(btn);
      this._list.appendChild(li);
    });
    this._filter();
    this._syncValueDisplay();
  }

  /** Fase 35: minúsculas sin tildes ni rayas de sangría, para comparar texto en la búsqueda. */
  static _normalize(text) {
    return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/^[—\s]+/, '').toLowerCase().replace(/\s+/g, ' ').trim();
  }

  /**
   * Fase 35: filtra la lista con el texto de la búsqueda: muestra las opciones que lo contienen
   * y las antecesoras (data-parent) de cada una; sin coincidencias, «No hay resultados».
   */
  _filter() {
    const needle = DsDropdown._normalize(this._search?.value);
    const buttons = Array.from(this._list.querySelectorAll('[data-value]'));
    const byValue = new Map(buttons.map((b) => [b.dataset.value, b]));
    const shown = new Set();
    buttons.forEach((b) => {
      if (needle && !DsDropdown._normalize(b.textContent).includes(needle)) return;
      for (let cur = b; cur && !shown.has(cur); cur = byValue.get(cur.dataset.parent)) shown.add(cur);
    });
    buttons.forEach((b) => { b.parentElement.hidden = !shown.has(b); });
    this._noResults.hidden = shown.size > 0 || !buttons.length;
  }

  _visibleOptions() {
    return Array.from(this._list.querySelectorAll('li:not([hidden]) [data-value]'));
  }

  /** Fase 35: flechas entre las opciones visibles; Enter en la búsqueda elige la primera visible. */
  _onPanelKey(e) {
    const opts = this._visibleOptions();
    const active = this.shadowRoot.activeElement;
    const i = opts.indexOf(active);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      opts[Math.min(i + 1, opts.length - 1)]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (i > 0) opts[i - 1].focus();
      else if (!this._search.hidden) this._search.focus();
    } else if (e.key === 'Enter' && active === this._search) {
      e.preventDefault();
      if (opts[0]) this._selectValue(opts[0].dataset.value, { emit: true });
    }
  }

  _syncValueDisplay() {
    if (!this._valueEl) return;
    const options = Array.from(this.querySelectorAll(':scope > option'));
    const selected = options.find((o) => (o.getAttribute('value') ?? o.textContent.trim()) === this._value);
    if (selected) {
      this._valueEl.textContent = selected.textContent.trim();
      this._valueEl.removeAttribute('data-empty');
    } else {
      this._valueEl.textContent = this.getAttribute('placeholder') || 'Seleccione...';
      this._valueEl.setAttribute('data-empty', '');
    }
  }

  _selectValue(value, { emit }) {
    this._value = value;
    this._internals.setFormValue(value);
    this._list.querySelectorAll('[data-value]').forEach((btn) => {
      btn.setAttribute('aria-selected', String(btn.dataset.value === value));
    });
    this._syncValueDisplay();
    this._updateValidity();
    if (emit) {
      this._closePanel();
      this.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
    }
  }

  _updateValidity() {
    if (!this._internals) return;
    if (this.hasAttribute('required') && !this._value) {
      this._internals.setValidity({ valueMissing: true }, 'Seleccioná una opción.', this._trigger);
    } else {
      this._internals.setValidity({});
      if (this._internals.states.has('user-invalid')) this._setUserInvalid(false); // Fase 26
    }
  }

  _togglePanel() {
    if (this._open) this._closePanel();
    else this._openPanel();
  }

  _openPanel() {
    if (this.hasAttribute('disabled')) return;
    this._open = true;
    this.setAttribute('data-open', '');
    this._trigger.setAttribute('aria-expanded', 'true');
    this._panel.showPopover();
    this._positionPanel();
    // Fase 35: con búsqueda, el foco va a la caja (vacía); sin ella, queda donde estaba
    if (!this._search.hidden) {
      this._search.value = '';
      this._filter();
      this._search.focus({ preventScroll: true });
    }
  }

  _closePanel() {
    if (!this._open) return;
    this._open = false;
    this.removeAttribute('data-open');
    this._trigger.setAttribute('aria-expanded', 'false');
    // Fase 35: si el foco estaba en el panel (búsqueda u opción), vuelve al disparador
    const focusInside = this._panel.contains(this.shadowRoot.activeElement);
    if (this._panel.matches(':popover-open')) this._panel.hidePopover();
    if (focusInside) this._trigger.focus({ preventScroll: true });
  }

  _positionPanel() {
    const rect = this._trigger.getBoundingClientRect();
    this._panel.style.left = `${rect.left}px`;
    this._panel.style.width = `${rect.width}px`;
    // 4px: mismo criterio que un hairline border (button.core.js usa "1px"
    // sin token) — separación mínima entre trigger y panel, geometría de
    // posicionamiento en runtime, no una decisión de spacing del sistema.
    this._panel.style.top = `${rect.bottom + 4}px`;

    const panelRect = this._panel.getBoundingClientRect();
    if (panelRect.bottom > window.innerHeight) {
      this._panel.style.top = `${rect.top - panelRect.height - 4}px`;
    }
  }
}

customElements.define('ds-dropdown', DsDropdown);
