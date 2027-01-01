/**
 * Paginación — dsPagination() (Fase 22 de Liquidaciones_ESAP_v2; candidata al Core).
 *
 * Función sobre un <nav> vacío, sin Shadow DOM: pinta «‹ 1 2 3 ›» con botones nativos.
 * El aspecto sale de pagination.css (clase .ds-pagination), que el consumidor carga.
 * No conoce los datos: recibe cuántos elementos hay y avisa qué página se pidió.
 *
 * Uso:
 *   import { dsPagination } from './components/pagination/pagination.js';
 *   const pager = dsPagination(nav, { pageSize: 25, onChange: (page) => pintar(page) });
 *   const { page, from, to } = pager.update({ total: 749, page: 2 }); // 2, 25, 50 → filas.slice(25, 50)
 *
 * update() ajusta la página a las que existen (si se borró la última fila, queda en la anterior)
 * y oculta el <nav> cuando todo cabe en una. onChange solo se llama por una acción de la persona.
 *
 * Accesibilidad: el <nav> necesita aria-label; la página actual lleva aria-current="page".
 * En un contenedor angosto los números se cambian por «Página 2 de 30» (pagination.css).
 * Al cambiar de página, mover el foco al inicio de la lista es del consumidor.
 */
const CHEVRON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>';
const MAX_SLOTS = 7; // números y «…» a la vista: siempre los mismos, para que las flechas no se muevan

/** Páginas a la vista; null es un «…». Siempre están la primera, la última y la actual con sus vecinas. */
export function pageSlots(page, pages) {
  const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  if (pages <= MAX_SLOTS) return range(1, pages);
  if (page <= 4) return [...range(1, 5), null, pages];
  if (page >= pages - 3) return [1, null, ...range(pages - 4, pages)];
  return [1, null, page - 1, page, page + 1, null, pages];
}

export function dsPagination(nav, { pageSize, onChange }) {
  nav.classList.add('ds-pagination');
  nav.addEventListener('click', (e) => {
    const button = e.target.closest('button[data-page]');
    if (button && !button.hasAttribute('aria-current')) onChange(Number(button.dataset.page));
  });

  return {
    update({ total, page }) {
      const pages = Math.max(1, Math.ceil(total / pageSize));
      const now = Math.min(Math.max(1, page), pages);
      const from = (now - 1) * pageSize;
      const to = Math.min(from + pageSize, total);
      const number = (p) => (p === null
        ? '<li class="ds-page-gap" aria-hidden="true">…</li>'
        : `<li><button type="button" class="ds-page" data-page="${p}" aria-label="Página ${p}"${p === now ? ' aria-current="page"' : ''}>${p}</button></li>`);
      const arrow = (kind, label, p) => `<button type="button" class="ds-page" data-${kind} data-page="${p}" aria-label="${label}"${p < 1 || p > pages ? ' disabled' : ''}>${CHEVRON}</button>`;
      nav.hidden = pages === 1;
      nav.innerHTML = pages === 1 ? '' : `
        <span class="ds-page-range">${from + 1}-${to} de ${total}</span>
        <div class="ds-page-controls">
          ${arrow('prev', 'Página anterior', now - 1)}
          <ol class="ds-page-list">${pageSlots(now, pages).map(number).join('')}</ol>
          <span class="ds-page-status">Página ${now} de ${pages}</span>
          ${arrow('next', 'Página siguiente', now + 1)}
        </div>`;
      return { page: now, pages, from, to };
    },
  };
}
