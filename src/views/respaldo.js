/**
 * Vista Respaldo — exportar los datos a un archivo JSON, importarlos de vuelta
 * y restablecer a los datos de prueba (semilla; solo en la base de pruebas, Fase 14).
 * También pasa a una base vacía la copia que la versión anterior dejó en el navegador (Fase 14).
 * Formato en js/backup.js.
 */
import * as store from '../js/store.js';
import * as backup from '../js/backup.js';
import { failed, htmlNode, toast } from '../js/ui.js';
import { dsConfirm } from '../components/dialog/dialog.js';
import { escapeHtml } from '../js/format.js';

export const title = 'Respaldo';

const SOURCE_TEXT = {
  base: 'los datos de la base',
  semilla: 'los datos de prueba, sin cambios',
  local: 'los datos guardados en este navegador',
  demo: 'los datos inventados de la demo; los cambios duran hasta que recargues la página',
};

const dateTime = new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeStyle: 'short' });

function figures(s) {
  return `${s.contratos} contratos (${s.conSeguimiento} con seguimiento) · ${s.bitacora} entradas de bitácora`
    + (s.bitacoraApp ? ` (${s.bitacoraApp} ${s.bitacoraApp === 1 ? 'agregada' : 'agregadas'} en la app)` : '');
}

/** Descarga unos datos como archivo de respaldo; devuelve el nombre del archivo. */
function download(data, source, suffix = '') {
  const now = new Date();
  const text = backup.serialize(backup.buildBackup(data, source, now));
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = backup.backupFileName(now).replace(/\.json$/, `${suffix}.json`);
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return a.download;
}

/** Descarga el estado actual como archivo de respaldo. */
export const exportBackup = () => download(store.getState(), store.getSource());

/** Descarga la copia del navegador (la que guardaba la versión anterior de la app). */
const downloadBrowserCopy = (datos) => download(datos, 'local', '_navegador');

/** Hay copia del navegador para pasar: la base no tiene contratos y el navegador sí. */
export function browserCopyToMigrate() {
  // La demo no pasa datos del navegador (Fase 15)
  if (store.isDemo()) return null;
  return store.contracts().length ? null : store.browserCopy();
}

/**
 * Ofrece pasar a la base la copia del navegador (Fase 14). Solo con la base sin contratos; si el
 * usuario cancela no pasa nada y se vuelve a ofrecer al abrir la app. La copia nunca se borra.
 * Devuelve true si se pasaron los datos.
 */
export async function offerBrowserMigration() {
  const copy = browserCopyToMigrate();
  if (!copy) return false;
  if (copy.errores.length) {
    toast(`Este navegador tiene datos de la versión anterior, pero no se pueden pasar a la base: ${copy.errores.slice(0, 3).join('; ')}.`,
      { variant: 'error', title: 'Datos del navegador' });
    return false;
  }
  const ok = await dsConfirm({
    heading: 'Pasar los datos de este navegador a la base',
    message: htmlNode(`
      <p>La base de datos está vacía y este navegador tiene los datos que guardó la versión anterior de la app.</p>
      <dl class="confirm-compare">
        <dt>Navegador</dt><dd data-compare="navegador">${figures(backup.summarize(copy.datos))}</dd>
      </dl>
      <p>Se copian a la base. La copia del navegador no se borra.</p>
      <p class="muted">Si quieres, descárgala antes como respaldo.</p>`),
    confirmLabel: 'Pasar a la base',
    extra: {
      label: 'Descargar copia',
      run: (btn) => { downloadBrowserCopy(copy.datos); btn.textContent = 'Copia descargada ✓'; },
    },
  });
  if (!ok) return false;
  try {
    await store.migrateBrowser(copy.datos);
  } catch (err) {
    failed(err, err.offline ? undefined : 'No se pasaron los datos');
    return false;
  }
  toast(`${copy.datos.contratos.length} contratos pasados a la base. La copia del navegador sigue guardada.`,
    { variant: 'success', title: 'Datos pasados' });
  return true;
}

async function importFile(file) {
  let parsed;
  try {
    parsed = backup.parseBackup(await file.text(), {
      current: store.getState(),
      knownDeps: new Set(store.dependencyIds()),
    });
  } catch (err) {
    toast(`«${file.name}»: ${err.message}`, { variant: 'error', title: 'No se importó el respaldo' });
    return;
  }
  const incoming = backup.summarize(parsed.datos);
  const current = backup.summarize(store.getState());
  const when = parsed.exportado && !Number.isNaN(Date.parse(parsed.exportado))
    ? `exportado el ${dateTime.format(new Date(parsed.exportado))}`
    : parsed.tipo === 'semilla' ? 'datos de prueba (semilla, sin sobre de respaldo)' : 'sin fecha de exportación';
  const ok = await dsConfirm({
    heading: 'Importar respaldo',
    message: htmlNode(`
      <p><strong>${escapeHtml(file.name)}</strong> — ${escapeHtml(when)}</p>
      <dl class="confirm-compare">
        <dt>Archivo</dt><dd data-compare="archivo">${figures(incoming)}</dd>
        <dt>Datos actuales</dt><dd data-compare="actual">${figures(current)}</dd>
      </dl>
      ${parsed.migrado ? '<p class="muted" data-migrado>Es un archivo de la versión 1: se descarta el responsable y cada contrato conserva las dependencias que ya tiene en la app.</p>' : ''}
      <p>Los datos actuales se reemplazan por los del archivo.</p>`),
    confirmLabel: 'Importar',
  });
  if (!ok) return;
  try {
    await store.replace(parsed.datos);
  } catch (err) {
    failed(err, err.offline ? undefined : 'No se importó el respaldo');
    return;
  }
  toast('Respaldo importado.', { variant: 'success' });
}

async function resetData() {
  const ok = await dsConfirm({
    heading: 'Restablecer a los datos de prueba',
    message: htmlNode(`
      <p>Los datos de la base se reemplazan por los datos de prueba.
      Los cambios hechos en la app (contratos, pasos, alertas, fechas y observaciones) se pierden.</p>
      <p class="muted">Si quieres conservarlos, exporta un respaldo antes.</p>`),
    confirmLabel: 'Restablecer',
    extra: {
      label: 'Exportar antes',
      run: (btn) => { exportBackup(); btn.textContent = 'Respaldo descargado ✓'; },
    },
  });
  if (!ok) return;
  try {
    await store.reset();
  } catch (err) {
    failed(err, err.offline ? undefined : 'No se restablecieron los datos');
    return;
  }
  toast('Datos restablecidos a los de prueba.', { variant: 'info' });
}

export function render(container) {
  const source = store.getSource();
  const copy = browserCopyToMigrate();
  container.innerHTML = `
    <div class="card backup-summary" data-backup-summary>
      <h2 class="card-title">Datos actuales</h2>
      <p>La app muestra ${SOURCE_TEXT[source]}.</p>
      <p class="muted">${figures(backup.summarize(store.getState()))}</p>
    </div>
    ${copy ? `<div class="card backup-summary" data-browser-copy>
      <h2 class="card-title">Datos del navegador</h2>
      <p>La base está vacía y este navegador tiene los datos de la versión anterior de la app${copy.errores.length ? '' : `: ${figures(backup.summarize(copy.datos))}`}.</p>
      ${copy.errores.length
        ? `<p class="muted">No se pueden pasar a la base: ${escapeHtml(copy.errores.slice(0, 3).join('; '))}.</p>`
        : '<ds-button data-migrate>Pasar a la base…</ds-button>'}
    </div>` : ''}
    <div class="backup-cols">
      <section class="card backup-card">
        <h2 class="card-title">Exportar</h2>
        <p class="muted">Descarga un archivo JSON con todos los datos: contratos, pasos, alertas, fechas y bitácora.</p>
        <ds-button data-export>Exportar respaldo</ds-button>
      </section>
      ${store.isDemo() ? '' : `<section class="card backup-card">
        <h2 class="card-title">Importar</h2>
        <p class="muted">Carga un respaldo exportado por la app (o el archivo de datos de prueba <code>seed.json</code>). Reemplaza los datos actuales, previa confirmación.</p>
        <ds-button data-import>Importar archivo…</ds-button>
        <input type="file" accept=".json,application/json" data-import-file hidden>
      </section>`}
      ${store.isTestBase() ? `<section class="card backup-card" data-reset-card>
        <h2 class="card-title">Restablecer</h2>
        <p class="muted">${store.isDemo()
    ? 'Vuelve a los datos iniciales de la demo y descarta los cambios de esta visita.'
    : 'Vuelve a los datos de prueba y descarta los cambios guardados en la base de pruebas.'}</p>
        <ds-button data-reset${source === 'semilla' ? ' disabled' : ''}>Restablecer datos</ds-button>
        ${source === 'semilla' ? '<p class="backup-note muted">Ya se muestran los datos de prueba.</p>' : ''}
      </section>` : ''}
    </div>`;

  const input = container.querySelector('[data-import-file]');
  container.querySelector('[data-export]').addEventListener('click', () => {
    toast(`Respaldo exportado: ${exportBackup()}`, { variant: 'success', title: 'Exportado' });
  });
  // En la demo no hay importar (Fase 15)
  container.querySelector('[data-import]')?.addEventListener('click', () => input.click());
  input?.addEventListener('change', () => {
    const file = input.files[0];
    input.value = ''; // permite volver a elegir el mismo archivo
    if (file) importFile(file);
  });
  // Restablecer solo existe en la base de pruebas (en la definitiva borraría los datos reales)
  container.querySelector('[data-reset]')?.addEventListener('click', resetData);
  container.querySelector('[data-migrate]')?.addEventListener('click', offerBrowserMigration);
}
