/**
 * Motor de animación de entrada (Fase 17: salió de views/tablero.js, sin cambiar nada de lo que se ve).
 * Tokens de Herramientas/Motion/Motion_Graphics/nucleo/MOTION.md (coreografía aprobada con GIF el
 * 2026-12-15): revelado 420 ms, firma 900 ms (cifras que cuentan), barra 600 ms, escalonado amplio
 * 90 ms (tarjetas, barras), estándar 60 ms (chips), ajustado 40 ms (filas); easing "entrada"
 * (expo.out). Las clases intro-* están en app.css.
 */
export const INTRO = {
  reveal: 420, firma: 900, bar: 600,
  amplio: 90, estandar: 60, ajustado: 40,
  kpi0: 250, // las tarjetas KPI entran tras el encabezado
  sec0: 770, // las dos secciones, tras las KPI (kpi0 + 3 × amplio + 250)
  rows: 14, // filas del semáforo con entrada escalonada (el resto aparece con su sección)
};

/** El usuario pidió movimiento reducido: todo aparece ya armado. */
export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const easeOutExpo = (x) => (x >= 1 ? 1 : 1 - 2 ** (-10 * x));

/** Marca un elemento con una entrada (rise | slide | fade-rise | pop) que arranca a los `delay` ms. */
export function enter(el, kind, delay) {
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

// Cifras contando en este momento: mientras haya alguna, #view lleva aria-busy
let counting = 0;

/**
 * Cifra que cuenta desde 0 hasta su texto final, con el mismo formato (decimales y separador).
 * Mientras cuenta, #view lleva aria-busy para que el lector de pantalla no anuncie cada número.
 */
export function countUp(el, delay, duration) {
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
