/**
 * Formato del archivo de respaldo: armar el sobre, nombrar el archivo y validar
 * lo que se importa. No toca localStorage ni la vista (eso es de store.js y de
 * views/respaldo.js).
 *
 * Sobre: { formato, version, exportado, origen, datos } — `datos` es el estado
 * tal como lo guarda store.js. Al importar también se acepta un seed.json
 * suelto (las 6 claves sin sobre), para cargar una extracción nueva del Excel.
 *
 * v2: los contratos llevan `dependencias: [id]` y ya no `responsable`. Un respaldo
 * de la v1 (version 1) o una semilla de la v1 se migran al importar: se descarta
 * el responsable y cada contrato conserva las dependencias que ya tenía en la app.
 */
export const FORMAT = 'liquidaciones_esap.respaldo';
export const VERSION = 2;
const LEGACY_VERSIONS = [1];

const KEYS = ['meta', 'pasos', 'alertas', 'contratos', 'avances', 'bitacora'];

/** Fecha local con desfase horario (ej. 2026-11-23T14:30:00-05:00). */
function localIso(d) {
  const pad = (n) => String(Math.abs(n)).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
    + `${off >= 0 ? '+' : '-'}${pad(Math.trunc(off / 60))}:${pad(off % 60)}`;
}

export function buildBackup(data, source, now = new Date()) {
  return { formato: FORMAT, version: VERSION, exportado: localIso(now), origen: source, datos: data };
}

export function backupFileName(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `liquidaciones_esap_v2_respaldo_${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
    + `_${pad(now.getHours())}${pad(now.getMinutes())}.json`;
}

export const serialize = (backup) => JSON.stringify(backup, null, 2);

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Lista de problemas del estado (vacía = válido). knownDeps: Set de ids del catálogo, si se quiere verificar. */
export function validateData(d, knownDeps = null) {
  if (!isObject(d)) return ['el contenido no es un objeto JSON'];
  const missing = KEYS.filter((k) => !(k in d));
  if (missing.length) return [`faltan claves: ${missing.join(', ')}`];
  const errors = [];
  if (!isObject(d.meta)) errors.push('"meta" debe ser un objeto');
  KEYS.slice(1).forEach((k) => { if (!Array.isArray(d[k])) errors.push(`"${k}" debe ser una lista`); });
  if (errors.length) return errors;

  const ids = new Set();
  d.contratos.forEach((c, i) => {
    if (!isObject(c) || typeof c.id !== 'string' || !c.id) errors.push(`el contrato ${i + 1} no tiene id`);
    else ids.add(c.id);
  });
  if (!d.pasos.length) errors.push('no hay pasos definidos');
  const orphanAvances = d.avances.filter((a) => !isObject(a) || !ids.has(a.contrato)).length;
  const orphanLog = d.bitacora.filter((b) => !isObject(b) || !ids.has(b.contrato)).length;
  if (orphanAvances) errors.push(`${orphanAvances} avances apuntan a contratos que no existen`);
  if (orphanLog) errors.push(`${orphanLog} entradas de bitácora apuntan a contratos que no existen`);
  const badDeps = d.contratos.filter((c) => isObject(c) && !(Array.isArray(c.dependencias)
    && c.dependencias.every((id) => typeof id === 'string'))).length;
  if (badDeps) errors.push(`${badDeps} contratos sin lista de dependencias válida`);
  if (knownDeps && !badDeps) {
    const unknown = new Set(d.contratos.flatMap((c) => c.dependencias || []).filter((id) => !knownDeps.has(id)));
    if (unknown.size) errors.push(`dependencias que no están en el catálogo: ${[...unknown].slice(0, 3).join(', ')}`);
  }
  return errors;
}

/**
 * Pasa datos de la v1 a la v2 (en una copia): quita `responsable` y, si el contrato no
 * trae `dependencias`, toma las del mismo contrato en los datos actuales (o ninguna).
 * Devuelve { datos, migrado } — migrado = true si algún contrato cambió.
 */
export function migrate(d, current = null) {
  if (!isObject(d) || !Array.isArray(d.contratos)) return { datos: d, migrado: false };
  const currentDeps = new Map((current?.contratos || []).map((c) => [c.id, c.dependencias || []]));
  let migrado = false;
  const contratos = d.contratos.map((c) => {
    if (!isObject(c) || (!('responsable' in c) && Array.isArray(c.dependencias))) return c;
    migrado = true;
    const { responsable, ...rest } = c; // eslint-disable-line no-unused-vars
    if (!Array.isArray(rest.dependencias)) rest.dependencias = [...(currentDeps.get(c.id) || [])];
    return rest;
  });
  return { datos: migrado ? { ...d, contratos } : d, migrado };
}

/**
 * Lee el texto de un archivo y devuelve { datos, tipo: 'respaldo' | 'semilla',
 * exportado, migrado }. Lanza Error con un mensaje legible si el archivo no sirve.
 * current: estado actual (para conservar dependencias al migrar desde la v1);
 * knownDeps: Set de ids del catálogo de dependencias.
 */
export function parseBackup(text, { current = null, knownDeps = null } = {}) {
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('El archivo no es un JSON válido.');
  }
  let datos;
  let tipo;
  if (isObject(json) && 'formato' in json) {
    if (json.formato !== FORMAT) throw new Error('El archivo no es un respaldo de Liquidaciones ESAP.');
    if (json.version !== VERSION && !LEGACY_VERSIONS.includes(json.version)) {
      throw new Error(`Versión de respaldo no compatible (${json.version}).`);
    }
    datos = json.datos;
    tipo = 'respaldo';
  } else {
    datos = json;
    tipo = 'semilla';
  }
  const migration = migrate(datos, current);
  datos = migration.datos;
  const errors = validateData(datos, knownDeps);
  if (errors.length) throw new Error(`El archivo no tiene el formato esperado: ${errors.slice(0, 3).join('; ')}.`);
  return { datos, tipo, exportado: tipo === 'respaldo' ? json.exportado || null : null, migrado: migration.migrado };
}

/** Cifras para el resumen y la confirmación. */
export function summarize(d) {
  return {
    contratos: d.contratos.length,
    conSeguimiento: d.contratos.filter((c) => c.tiene_tarjeta).length,
    bitacora: d.bitacora.length,
    bitacoraApp: d.bitacora.filter((b) => b.origen === 'app').length,
  };
}
