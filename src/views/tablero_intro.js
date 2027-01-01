/**
 * Coreografía de entrada del Tablero (Fase 17: salió de tablero.js, sin cambiar nada de lo que se ve).
 * Usa el motor de js/motion.js. La entrada completa corre solo la primera vez que se pinta el
 * tablero tras cargar la página; las barras, las tarjetas y las gráficas de «Por dirección» vuelven a entrar al
 * cambiar de dirección (selectTop de tablero.js).
 */
import { countUp, enter, INTRO, reducedMotion } from '../js/motion.js';

// La entrada ya corrió en esta carga de la página, y el observador que espera las secciones
const entrance = { done: false, observer: null };

/** Barras de una lista: entran una por una, de mayor a menor, con barrido a la derecha; la cifra cuenta con su barra. */
export function enterBars(list, start) {
  list.querySelectorAll(':scope > .bar-item > .bar-row').forEach((row, k) => {
    const b = start + k * INTRO.amplio;
    enter(row.querySelector('.bar-label'), 'slide', Math.max(0, b - 50));
    enter(row.querySelector('.bar-value'), 'fade-rise', b);
    countUp(row.querySelector('.bar-value'), b, INTRO.bar);
  });
}

/** Cifras que cuentan y anillo que se llena (sin animación si se pidió movimiento reducido). */
export function enterDetailKpis(box, delay) {
  const ringEl = box.querySelector('.ring');
  if (reducedMotion()) {
    ringEl.classList.add('is-in');
    return;
  }
  box.querySelectorAll('.kpi-value:not(.ring-label)').forEach((v, j) => countUp(v, delay + j * INTRO.estandar, INTRO.firma));
  if (ringEl.querySelector('.ring-value').dataset.value > 0) countUp(ringEl.querySelector('.ring-label'), delay + 2 * INTRO.estandar, INTRO.firma);
  ringEl.style.setProperty('--ring-delay', `${delay}ms`);
  requestAnimationFrame(() => requestAnimationFrame(() => ringEl.classList.add('is-in')));
}

/**
 * Gráficas de una sección que las tenga: tramos de Estados (barren a la derecha), contratos por año (una por una,
 * de mayor a menor según --i, hacia arriba) y filas del semáforo (menú o lista del nivel abierto) en cascada.
 */
export function enterCharts(root, start) {
  const chart = root.querySelector('.status-chart');
  const years = root.querySelector('[data-year-bars]');
  const lists = [chart, years].filter(Boolean);
  if (reducedMotion()) {
    lists.forEach((l) => l.classList.add('is-in'));
    return;
  }
  chart?.querySelectorAll('.kpi-value').forEach((v, j) => countUp(v, start + j * INTRO.estandar, INTRO.firma));
  years?.querySelectorAll('li').forEach((li) => {
    const b = start + Number(li.style.getPropertyValue('--i')) * INTRO.amplio;
    enter(li.querySelector('.year-value'), 'fade-rise', b);
    countUp(li.querySelector('.year-value'), b, INTRO.bar);
  });
  [...root.querySelectorAll('.ds-count-menu:not([aria-hidden]) li, .deadline-list li')].slice(0, INTRO.rows)
    .forEach((li, k) => enter(li, 'slide', start + k * INTRO.estandar));
  // Dos cuadros: recién pintadas, sin ellos aparecerían llenas en lugar de crecer
  setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => lists.forEach((l) => l.classList.add('is-in')))), start);
}

/**
 * Animación de entrada solo la primera vez que se pinta el tablero tras cargar la página; al volver
 * desde otra vista (o al repintar por un cambio de datos) todo aparece ya armado.
 */
export function enterDashboard(container) {
  entrance.observer?.disconnect();
  const animate = !entrance.done && !reducedMotion();
  entrance.done = true;
  if (animate) {
    intro(container);
    return;
  }
  container.querySelectorAll('.dash-cols').forEach((el) => el.classList.add('dash-static'));
  container.querySelector('.kpi-row').classList.add('dash-static');
  container.querySelectorAll('.status-chart').forEach((el) => el.classList.add('dash-static', 'is-in'));
  container.querySelectorAll('[data-bars], [data-unit-bars], [data-year-bars]').forEach((l) => l.classList.add('is-in'));
  container.querySelectorAll('.ring').forEach((r) => r.classList.add('is-in'));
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
  const sections = [...container.querySelectorAll('#panel-general .dash-cols section, .dep-detail')];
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
    enterCharts(sec, inner); // 6. Contratos por año, semáforo y, en Por dirección, Estados
  };
  entrance.observer = new IntersectionObserver((entries) => {
    entries.filter((e) => e.isIntersecting).forEach((e) => {
      entrance.observer.unobserve(e.target);
      startSection(e.target, sections.indexOf(e.target));
    });
  }, { threshold: 0.1 });
  sections.forEach((sec) => entrance.observer.observe(sec));
}
