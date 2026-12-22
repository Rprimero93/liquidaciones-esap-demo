/**
 * API de la demo (Fase 15, D-03): las mismas funciones que la API de PostgREST (db/migraciones/002_api.sql
 * y 003_entorno.sql), pero sobre tablas en memoria. Nada se guarda: al recargar la página vuelve al
 * estado inicial (data/demo.json, que es rpc/leer_datos de la base de pruebas con la semilla).
 * store.js la usa cuando <meta name="liq-api" content="demo">. Cada función corre como una transacción:
 * trabaja sobre una copia de las tablas y solo la adopta si no hubo error.
 * Los errores llevan el mismo código y mensaje que daría PostgreSQL por PostgREST, así store.js los
 * traduce igual. Al cambiar la 002 o la 003 hay que cambiar esto también: test_demo.py compara las dos.
 */

const DEMO_URL = new URL('../../data/demo.json', import.meta.url);
const DEPS_URL = new URL('../../data/dependencias.json', import.meta.url);
// Bogotá no tiene horario de verano: UTC-5 todo el año
const BOGOTA_OFFSET_MS = 5 * 60 * 60 * 1000;
const TABLES = ['contrato', 'contrato_dependencia', 'contrato_paso', 'contrato_alerta', 'bitacora', 'secop_enlace'];

/** Error con la forma de PostgREST: estado HTTP y cuerpo { code, message }. */
export class DemoError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'DemoError';
    this.status = status;
    this.body = { code, message };
  }
}

// Códigos de PostgreSQL que usan la 001-003
const fail = {
  check: (msg) => new DemoError(400, '23514', msg),
  notFound: (msg) => new DemoError(404, 'P0002', msg),
  unique: (msg) => new DemoError(409, '23505', msg),
  foreignKey: (msg) => new DemoError(409, '23503', msg),
  notNull: (msg) => new DemoError(400, '23502', msg),
  param: (msg) => new DemoError(400, '22023', msg),
  privilege: (msg) => new DemoError(403, '42501', msg),
};

let db = null; // tablas en memoria
let catalog = null; // { pasos, alertas, dependencias: Set }
let initial = null; // datos iniciales (forma de leer_datos)
let ready = null;

const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
const emptyDb = () => ({ ...Object.fromEntries(TABLES.map((t) => [t, []])), seq: Object.fromEntries(TABLES.map((t) => [t, 1])) });

/** Carga la demo con los datos dados (las pruebas la usan sin red). */
export function init({ datos, dependencias }) {
  initial = clone(datos);
  catalog = {
    pasos: clone(datos.pasos || []),
    alertas: clone(datos.alertas || []),
    dependencias: new Set((dependencias || []).map((d) => d.id)),
  };
  db = emptyDb();
  importData(db, initial);
  ready = Promise.resolve();
}

/** Lee data/demo.json y el catálogo de dependencias la primera vez. */
function ensureReady() {
  if (!ready) {
    ready = Promise.all([fetch(DEMO_URL), fetch(DEPS_URL)]).then(async ([a, b]) => {
      if (!a.ok || !b.ok) throw new DemoError(503, 'DEMO', 'No se pudieron leer los datos de la demo.');
      init({ datos: await a.json(), dependencias: (await b.json()).dependencias });
    });
  }
  return ready;
}

// --- Apoyo (equivalentes de interno.* en la 002) ---

// btrim de PostgreSQL quita solo espacios, no tabuladores ni saltos de línea
const btrim = (s) => String(s ?? '').replace(/^ +| +$/g, '');
const cleanNumber = (p) => btrim(String(p ?? '').replace(/\s+/g, ' ')).toUpperCase();
// Índice contrato_numero_normalizado_uq: sin espacios ni guiones, en mayúsculas
const numberKey = (n) => String(n ?? '').replace(/[\s-]/g, '').toUpperCase();
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const nullIfEmpty = (v) => (v === undefined || v === null || v === '' ? null : v);

function asDate(v) {
  if (v === undefined || v === null) return null;
  if (!DATE_RE.test(String(v))) throw new DemoError(400, '22007', `invalid input syntax for type date: "${v}"`);
  return String(v);
}

function asNumber(v) {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new DemoError(400, '22P02', `invalid input syntax for type numeric: "${v}"`);
  return n;
}

// Dominio dinero de la 001: hasta 2 decimales y menos de 10^16 en valor absoluto
function checkMoney(v) {
  if (Math.round(v * 100) / 100 !== v || Math.abs(v) >= 1e16) {
    throw fail.check('value for domain dinero violates check constraint "dinero_check"');
  }
}

const now = () => Date.now();
const todayBogota = () => new Date(now() - BOGOTA_OFFSET_MS).toISOString().slice(0, 10);

/** interno.hora_bogota: sin zona se lee como hora de Bogotá. */
function bogotaTime(p) {
  if (!p) return null;
  if (/(Z|[+-]\d\d(:?\d\d)?)$/.test(p)) return Date.parse(p);
  return Date.parse(`${p}Z`) + BOGOTA_OFFSET_MS;
}

const bogotaText = (ms) => new Date(ms - BOGOTA_OFFSET_MS).toISOString().slice(0, 19);

function idOf(t, numero) {
  const c = t.contrato.find((x) => x.numero === numero);
  if (!c) throw fail.notFound(`No existe el contrato ${numero}.`);
  return c.contrato_id;
}

function checkDates(perdida, plazo) {
  if ((perdida === null) !== (plazo === null)) {
    throw fail.check(`Si se llena una de las dos fechas, la otra también: falta ${perdida === null ? 'pérdida de competencia' : 'plazo para cierre'}.`);
  }
  if (plazo !== null && plazo < perdida) {
    throw fail.check('El plazo para cierre no puede ser anterior a la pérdida de competencia.');
  }
}

function checkSecop(secop) {
  const s = btrim(secop);
  if (s !== '' && !/^https?:\/\/\S+$/i.test(s)) throw fail.check('El enlace debe empezar por http:// o https://.');
}

function checkUniqueNumber(t, numero, exceptId = null) {
  const others = t.contrato.filter((c) => c.contrato_id !== exceptId);
  // El número idéntico choca primero con la restricción de la tabla; el normalizado, con el índice
  if (others.some((c) => c.numero === numero)) {
    throw fail.unique('duplicate key value violates unique constraint "contrato_numero_uq"');
  }
  const key = numberKey(numero);
  if (others.some((c) => numberKey(c.numero) === key)) {
    throw fail.unique('duplicate key value violates unique constraint "contrato_numero_normalizado_uq"');
  }
}

/** interno.copia: el contrato con todas sus filas, tal como están. */
function copyOf(t, id) {
  const rows = (table, key) => clone(t[table].filter((r) => r.contrato_id === id).sort((a, b) => a[key] - b[key]));
  return {
    contrato: clone(t.contrato.find((c) => c.contrato_id === id)),
    contrato_dependencia: rows('contrato_dependencia', 'contrato_dependencia_id'),
    contrato_paso: rows('contrato_paso', 'contrato_paso_id'),
    contrato_alerta: rows('contrato_alerta', 'contrato_alerta_id'),
    bitacora: rows('bitacora', 'bitacora_id'),
    secop_enlace: rows('secop_enlace', 'secop_enlace_id'),
  };
}

const answer = (numero, antes) => ({ numero, antes });
const nextId = (t, table) => t.seq[table]++;

/** interno.poner_dependencias: en el orden dado, sin repetir; cada una debe estar en el catálogo. */
function putDependencies(t, id, deps) {
  for (const d of [...new Set(deps || [])]) {
    if (!catalog.dependencias.has(d)) {
      throw fail.foreignKey('insert or update on table "contrato_dependencia" violates foreign key constraint "contrato_dependencia_dependencia_id_fk"');
    }
    t.contrato_dependencia.push({ contrato_dependencia_id: nextId(t, 'contrato_dependencia'), contrato_id: id, dependencia_id: d, creado_en: now() });
  }
}

/** interno.crear_seguimiento: los pasos y las alertas del catálogo, sin marcar. */
function createTracking(t, id) {
  for (const p of catalog.pasos) {
    t.contrato_paso.push({ contrato_paso_id: nextId(t, 'contrato_paso'), contrato_id: id, paso_id: p.id, hecho: false, etiqueta: null, actualizado_en: now() });
  }
  for (const a of catalog.alertas) {
    t.contrato_alerta.push({ contrato_alerta_id: nextId(t, 'contrato_alerta'), contrato_id: id, alerta_id: a.id, hecho: false, etiqueta: null, actualizado_en: now() });
  }
}

function removeContract(t, id) {
  TABLES.forEach((table) => { t[table] = t[table].filter((r) => r.contrato_id !== id); });
}

// --- Funciones de la API ---

function readData(t) {
  const byId = (a, b) => a.contrato_id - b.contrato_id;
  const contracts = [...t.contrato].sort(byId);
  const numberOf = new Map(contracts.map((c) => [c.contrato_id, c.numero]));
  const created = contracts.map((c) => c.creado_en).filter((x) => x !== null && x !== undefined);
  const items = [
    ...t.contrato_paso.map((p) => ({ cid: p.contrato_id, orden: 0, tipo: 'paso', item: p.paso_id, hecho: p.hecho, etiqueta: p.etiqueta })),
    ...t.contrato_alerta.map((x) => ({ cid: x.contrato_id, orden: 1, tipo: 'alerta', item: x.alerta_id, hecho: x.hecho, etiqueta: x.etiqueta })),
  ].sort((a, b) => a.cid - b.cid || a.orden - b.orden || a.item - b.item);
  return {
    meta: { fuente: 'base', version_app: 2, generado: created.length ? bogotaText(Math.min(...created)) : null },
    pasos: clone(catalog.pasos).sort((a, b) => a.id - b.id),
    alertas: clone(catalog.alertas).sort((a, b) => a.id - b.id),
    contratos: contracts.map((c) => ({
      id: c.numero,
      numero: c.numero,
      contratista: c.contratista,
      valor: c.valor,
      perdida_competencia: c.perdida_competencia,
      plazo_cierre: c.plazo_cierre,
      plazo_cierre_texto: c.plazo_cierre_texto ?? '',
      secop: c.secop ?? '',
      origen_registro: c.origen_registro,
      tiene_tarjeta: t.contrato_paso.some((p) => p.contrato_id === c.contrato_id),
      dependencias: t.contrato_dependencia.filter((d) => d.contrato_id === c.contrato_id)
        .sort((a, b) => a.contrato_dependencia_id - b.contrato_dependencia_id).map((d) => d.dependencia_id),
    })),
    avances: items.map((a) => ({ contrato: numberOf.get(a.cid), tipo: a.tipo, item: a.item, hecho: a.hecho, etiqueta: a.etiqueta ?? '' })),
    bitacora: [...t.bitacora].sort((a, b) => a.bitacora_id - b.bitacora_id)
      .map((b) => ({ contrato: numberOf.get(b.contrato_id), fecha: b.fecha, texto: b.texto, origen: b.origen })),
  };
}

function register(t, a) {
  const numero = cleanNumber(a.p_numero);
  const valor = asNumber(a.p_valor);
  const deps = a.p_dependencias || [];
  const missing = [];
  if (numero === '') missing.push('número');
  if (btrim(a.p_contratista) === '') missing.push('contratista');
  if ((valor ?? 0) === 0) missing.push('valor');
  if (btrim(a.p_secop) === '') missing.push('enlace SECOP');
  if (deps.length === 0) missing.push('dependencia');
  if (missing.length) throw fail.check(`Faltan datos obligatorios: ${missing.join(', ')}.`);
  if (valor < 0) throw fail.check('El valor no puede ser negativo.');
  checkSecop(a.p_secop);
  const perdida = asDate(a.p_perdida_competencia);
  const plazo = asDate(a.p_plazo_cierre);
  checkDates(perdida, plazo);
  checkMoney(valor);
  checkUniqueNumber(t, numero);
  const id = nextId(t, 'contrato');
  t.contrato.push({
    contrato_id: id, numero, contratista: btrim(a.p_contratista), valor, perdida_competencia: perdida, plazo_cierre: plazo,
    plazo_cierre_texto: null, secop: btrim(a.p_secop), origen_registro: 'app', creado_en: now(), actualizado_en: now(),
  });
  putDependencies(t, id, deps);
  createTracking(t, id);
  t.bitacora.push({ bitacora_id: nextId(t, 'bitacora'), contrato_id: id, fecha: todayBogota(), texto: 'Contrato registrado.', origen: 'app', creado_en: now() });
  return answer(numero, null);
}

function edit(t, a) {
  const id = idOf(t, a.p_numero);
  const before = copyOf(t, id);
  const numero = cleanNumber(a.p_nuevo_numero);
  const noContractor = btrim(a.p_contratista) === '';
  if (numero === '' || noContractor) {
    throw fail.check(`Faltan datos obligatorios: ${[numero === '' ? 'número' : null, noContractor ? 'contratista' : null].filter(Boolean).join(', ')}.`);
  }
  const valor = asNumber(a.p_valor);
  if (valor === null || valor < 0) throw fail.check('El valor debe ser un número mayor o igual a cero.');
  checkSecop(a.p_secop);
  checkMoney(valor);
  checkUniqueNumber(t, numero, id);
  const c = t.contrato.find((x) => x.contrato_id === id);
  const secop = nullIfEmpty(btrim(a.p_secop));
  if (c.numero !== numero || c.contratista !== btrim(a.p_contratista) || c.valor !== valor || c.secop !== secop) {
    Object.assign(c, { numero, contratista: btrim(a.p_contratista), valor, secop, actualizado_en: now() });
  }
  const current = t.contrato_dependencia.filter((d) => d.contrato_id === id)
    .sort((x, y) => x.contrato_dependencia_id - y.contrato_dependencia_id).map((d) => d.dependencia_id);
  const wanted = a.p_dependencias || [];
  if (JSON.stringify(current) !== JSON.stringify(wanted)) {
    t.contrato_dependencia = t.contrato_dependencia.filter((d) => d.contrato_id !== id);
    putDependencies(t, id, wanted);
  }
  return answer(numero, before);
}

function remove(t, a) {
  const id = idOf(t, a.p_numero);
  const before = copyOf(t, id);
  removeContract(t, id);
  return answer(a.p_numero, before);
}

function undo(t, a) {
  const copy = a.p_copia || {};
  const id = copy.contrato?.contrato_id;
  if (id === undefined || id === null) throw fail.param('La copia no trae el contrato.');
  const mixed = TABLES.slice(1).some((table) => (copy[table] || []).some((r) => r.contrato_id !== id));
  if (mixed) throw fail.param('La copia mezcla filas de otro contrato.');
  removeContract(t, id);
  checkUniqueNumber(t, copy.contrato.numero);
  t.contrato.push(clone(copy.contrato));
  TABLES.slice(1).forEach((table) => {
    t[table].push(...clone(copy[table] || []));
    // las identidades no se mueven al insertar con clave propia (igual que en PostgreSQL)
  });
  return answer(copy.contrato.numero, null);
}

function mark(t, a) {
  const id = idOf(t, a.p_numero);
  const before = copyOf(t, id);
  let row;
  if (a.p_tipo === 'paso') row = t.contrato_paso.find((p) => p.contrato_id === id && p.paso_id === a.p_item);
  else if (a.p_tipo === 'alerta') row = t.contrato_alerta.find((x) => x.contrato_id === id && x.alerta_id === a.p_item);
  else throw fail.param(`Tipo desconocido: ${a.p_tipo}.`);
  if (!row) throw fail.notFound(`El contrato ${a.p_numero} no tiene el ${a.p_tipo} ${a.p_item}.`);
  const done = a.p_hecho ?? false;
  if (row.hecho !== done) Object.assign(row, { hecho: done, actualizado_en: now() });
  return answer(a.p_numero, before);
}

function setDates(t, a) {
  const id = idOf(t, a.p_numero);
  const before = copyOf(t, id);
  const perdida = asDate(a.p_perdida_competencia);
  const plazo = asDate(a.p_plazo_cierre);
  checkDates(perdida, plazo);
  const c = t.contrato.find((x) => x.contrato_id === id);
  if (c.perdida_competencia !== perdida || c.plazo_cierre !== plazo) {
    Object.assign(c, { perdida_competencia: perdida, plazo_cierre: plazo, actualizado_en: now() });
  }
  return answer(a.p_numero, before);
}

function addLog(t, a) {
  const id = idOf(t, a.p_numero);
  const before = copyOf(t, id);
  if (btrim(a.p_texto) === '') throw fail.check('Faltan datos obligatorios: observación.');
  t.bitacora.push({ bitacora_id: nextId(t, 'bitacora'), contrato_id: id, fecha: asDate(a.p_fecha), texto: btrim(a.p_texto), origen: 'app', creado_en: now() });
  return answer(a.p_numero, before);
}

function startTracking(t, a) {
  const id = idOf(t, a.p_numero);
  const before = copyOf(t, id);
  if (t.contrato_paso.some((p) => p.contrato_id === id)) throw fail.unique(`El contrato ${a.p_numero} ya tiene seguimiento.`);
  createTracking(t, id);
  return answer(a.p_numero, before);
}

/** public.importar: reemplaza los contratos y sus filas; claves por posición y horas = meta.generado. */
function importData(t, datos) {
  const d = datos || {};
  if (![d.contratos, d.avances, d.bitacora].every(Array.isArray)) {
    throw fail.param('Los datos deben traer las listas contratos, avances y bitacora.');
  }
  const hour = bogotaTime(d.meta?.generado) ?? now();
  const fresh = emptyDb();
  const idByAppId = new Map();
  d.contratos.forEach((c, i) => {
    const n = i + 1;
    idByAppId.set(c.id, n);
    let valor = asNumber(c.valor) ?? 0;
    if (Math.round(valor * 100) / 100 === valor) valor = Math.round(valor * 100) / 100;
    checkMoney(valor);
    const numero = c.numero ?? c.id;
    if (numero === null || numero === undefined) throw fail.notNull('null value in column "numero" of relation "contrato" violates not-null constraint');
    checkUniqueNumber(fresh, numero);
    let origin;
    if ('origen_registro' in c) origin = c.origen_registro;
    else origin = c.fila_excel === undefined || c.fila_excel === null ? 'app' : 'excel';
    if (origin !== 'excel' && origin !== 'app') throw fail.check('new row for relation "contrato" violates check constraint "contrato_origen_registro_ck"');
    fresh.contrato.push({
      contrato_id: n, numero, contratista: c.contratista ?? null, valor,
      perdida_competencia: asDate(nullIfEmpty(c.perdida_competencia)), plazo_cierre: asDate(nullIfEmpty(c.plazo_cierre)),
      plazo_cierre_texto: nullIfEmpty(c.plazo_cierre_texto), secop: nullIfEmpty(c.secop), origen_registro: origin,
      creado_en: hour, actualizado_en: hour,
    });
  });
  let k = 0;
  d.contratos.forEach((c, i) => {
    for (const dep of c.dependencias || []) {
      if (!catalog.dependencias.has(dep)) {
        throw fail.foreignKey('insert or update on table "contrato_dependencia" violates foreign key constraint "contrato_dependencia_dependencia_id_fk"');
      }
      if (fresh.contrato_dependencia.some((x) => x.contrato_id === i + 1 && x.dependencia_id === dep)) {
        throw fail.unique('duplicate key value violates unique constraint "contrato_dependencia_contrato_id_dependencia_id_uq"');
      }
      fresh.contrato_dependencia.push({ contrato_dependencia_id: ++k, contrato_id: i + 1, dependencia_id: dep, creado_en: hour });
    }
  });
  const contractOf = (appId, table) => {
    const id = idByAppId.get(appId);
    if (id === undefined) throw fail.notNull(`null value in column "contrato_id" of relation "${table}" violates not-null constraint`);
    return id;
  };
  let p = 0;
  let x = 0;
  for (const a of d.avances) {
    const isStep = a.tipo === 'paso';
    const table = isStep ? 'contrato_paso' : 'contrato_alerta';
    const id = contractOf(a.contrato, table);
    const item = Number(a.item);
    const known = (isStep ? catalog.pasos : catalog.alertas).some((r) => r.id === item);
    if (!known) throw fail.foreignKey(`insert or update on table "${table}" violates foreign key constraint "${table}_${isStep ? 'paso' : 'alerta'}_id_fk"`);
    const key = isStep ? 'paso_id' : 'alerta_id';
    if (fresh[table].some((r) => r.contrato_id === id && r[key] === item)) {
      throw fail.unique(`duplicate key value violates unique constraint "${table}_uq"`);
    }
    const row = { contrato_id: id, [key]: item, hecho: a.hecho ?? false, etiqueta: nullIfEmpty(a.etiqueta), actualizado_en: hour };
    if (isStep) fresh.contrato_paso.push({ contrato_paso_id: ++p, ...row });
    else fresh.contrato_alerta.push({ contrato_alerta_id: ++x, ...row });
  }
  d.bitacora.forEach((b, i) => {
    const id = contractOf(b.contrato, 'bitacora');
    if (b.origen !== 'observacion' && b.origen !== 'app') {
      throw fail.check('new row for relation "bitacora" violates check constraint "bitacora_origen_ck"');
    }
    fresh.bitacora.push({ bitacora_id: i + 1, contrato_id: id, fecha: asDate(nullIfEmpty(b.fecha)), texto: b.texto, origen: b.origen, creado_en: hour });
  });
  const counts = {};
  TABLES.forEach((table) => {
    t[table] = fresh[table];
    const key = `${table}_id`;
    t.seq[table] = t[table].reduce((m, r) => Math.max(m, r[key]), 0) + 1;
    counts[table] = t[table].length;
  });
  return counts;
}

const FUNCTIONS = {
  leer_datos: (t) => readData(t),
  entorno: () => 'demo',
  registrar_contrato: register,
  editar_contrato: edit,
  eliminar_contrato: remove,
  deshacer: undo,
  marcar: mark,
  fijar_fechas: setDates,
  agregar_bitacora: addLog,
  iniciar_seguimiento: startTracking,
  importar: (t, a) => importData(t, a.p_datos),
  // En la demo, restablecer vuelve a los datos que recibe (la app envía la semilla)
  restablecer: (t, a) => importData(t, a.p_datos),
  migrar_navegador: () => { throw fail.privilege('La demo no pasa datos del navegador.'); },
};

/**
 * Llama a una función como POST /rpc/<nombre>: devuelve la respuesta (copia) o lanza un DemoError.
 * Corre sobre una copia de las tablas y la adopta solo si terminó sin error.
 */
export async function call(name, args = {}) {
  await ensureReady();
  const fn = FUNCTIONS[name];
  if (!fn) throw new DemoError(404, 'PGRST202', `Could not find the function public.${name}`);
  const draft = clone(db);
  const result = fn(draft, args || {});
  db = draft;
  return clone(result);
}

/** Datos iniciales de la demo (forma de leer_datos), para comparar en las pruebas. */
export const initialData = () => clone(initial);
