/**
 * Capa de datos (Fase 13): los datos viven en PostgreSQL y se leen y escriben por la API
 * (PostgREST, docker-compose.yml; funciones en db/migraciones/002_api.sql).
 * Al abrir se lee todo con rpc/leer_datos. Cada escritura llama a su función SQL y espera la
 * respuesta: si la base la acepta, se vuelve a leer el estado; si falla, el estado no cambia y
 * la función lanza un StoreError con el mensaje para el aviso. Las vistas nunca llaman a la API
 * directo: todo pasa por aquí. localStorage ya no se escribe: desde la Fase 14 solo se lee la copia que
 * guardaba la versión anterior, para pasarla a una base vacía (migrateBrowser), y nunca se borra.
 */
// Valor en pesos escrito por el usuario ('$ 25.000.000,50' → 25000000.5; '' = 0; null si no es válido)
import { parseMoney } from '../components/field/money.js';
// Formato y validación de los datos (los mismos de un respaldo), para la copia del navegador
import { migrate as migrateLegacy, validateData } from './backup.js';
// API en memoria de la demo publicada (Fase 15, D-03): mismas funciones, nada se guarda
import * as demoApi from './demo_api.js';

const SEED_URL = new URL('../../data/seed.json', import.meta.url);
// Dirección de la API: <meta name="liq-api"> de index.html o, si no está, la de docker-compose.yml
const API_URL = (globalThis.document?.querySelector('meta[name="liq-api"]')?.content || 'http://127.0.0.1:3013')
  .replace(/\/+$/, '');
// Si la API no contesta en este tiempo, la operación se da por fallida
const API_TIMEOUT_MS = 10000;
// Demo publicada (Fase 15): <meta name="liq-api" content="demo"> usa demo_api.js en lugar de la API
const DEMO = API_URL === 'demo';

let state = null;
// Marca de la base (003_entorno.sql): 'definitiva', 'pruebas' o 'sin marcar'
let env = 'sin marcar';
// La insignia de origen: desde la Fase 13 los datos salen de la base; en la demo, de demo_api.js
const source = DEMO ? 'demo' : 'base';
const listeners = new Set();

/** Error de lectura o escritura, con el mensaje listo para el aviso. `offline`: la API o la base no respondió. */
export class StoreError extends Error {
  constructor(message, { code = '', offline = false } = {}) {
    super(message);
    this.name = 'StoreError';
    this.code = code;
    this.offline = offline;
  }
}

const NOT_SAVED = 'El cambio no se guardó.';

/** Mensaje en español para un error de la API: los de las funciones de la 002 ya vienen en español. */
function apiMessage(status, body) {
  const code = body?.code || '';
  const text = body?.message || '';
  if (code.startsWith('PGRST0')) return `La base de datos no responde. ${NOT_SAVED}`; // PostgREST sin conexión a la base
  // Sin permiso para la función: la sesión venció entre abrir la página y guardar (Fase 21)
  if (code === '42501' && /^permission denied/.test(text)) return `Ingresa con tu cuenta para hacer cambios. ${NOT_SAVED}`;
  if (code === '23505' && text.startsWith('duplicate key')) return 'Ya existe un contrato con ese número.';
  if (code === '23503') return 'Una de las dependencias no está en el catálogo.';
  if (code === '23514' && /dinero/.test(text)) return 'El valor admite hasta 2 decimales.';
  if (text && !/^[a-z]/.test(text)) return text; // mensajes propios (empiezan en mayúscula y en español)
  return `La base rechazó el cambio (${code || status}). ${NOT_SAVED}`;
}

/** Llama a una función de la API (POST /rpc/<nombre>) y devuelve su respuesta JSON. */
async function rpc(name, args = {}) {
  if (DEMO) return demoRpc(name, args);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), API_TIMEOUT_MS);
  let res;
  try {
    res = await fetch(`${API_URL}/rpc/${name}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(args),
      signal: ctrl.signal,
    });
  } catch {
    throw new StoreError(`No hay conexión con la base de datos. ${NOT_SAVED}`, { offline: true });
  } finally {
    clearTimeout(timer);
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    throw new StoreError(apiMessage(res.status, body), { code: body?.code || String(res.status), offline: res.status >= 500 });
  }
  return body;
}

/** Igual que rpc(), contra la API en memoria de la demo: mismos errores y mismos mensajes. */
async function demoRpc(name, args) {
  try {
    return await demoApi.call(name, args);
  } catch (err) {
    if (!(err instanceof demoApi.DemoError)) throw err;
    throw new StoreError(apiMessage(err.status, err.body), { code: err.body.code, offline: err.status >= 500 });
  }
}

async function readSeed() {
  const res = await fetch(SEED_URL);
  if (!res.ok) throw new Error(`No se pudo leer la semilla (${res.status})`);
  return res.json();
}

/**
 * Toma el estado leído de la base. Los contratos que ya estaban conservan su objeto (se
 * actualizan en el lugar): la Ficha guarda una referencia al suyo y no debe quedar con datos viejos.
 */
function adopt(fresh) {
  const old = new Map((state?.contratos || []).map((c) => [c.id, c]));
  fresh.contratos = fresh.contratos.map((n) => {
    const o = old.get(n.id);
    if (!o) return n;
    Object.keys(o).forEach((k) => { if (!(k in n)) delete o[k]; });
    return Object.assign(o, n);
  });
  state = fresh;
}

/** Vuelve a leer todo después de una escritura que la base ya aceptó. */
async function refresh() {
  try {
    adopt(await rpc('leer_datos'));
  } catch (err) {
    throw new StoreError('El cambio quedó guardado, pero no se pudo volver a leer la base: recarga la página.',
      { code: err.code, offline: err.offline });
  }
}

/**
 * Enlaces SECOP verificados en datos.gov.co (scripts/consultar_secop.py). Van aparte del
 * estado: no se guardan en la base ni en el respaldo, y mandan sobre el enlace del Excel.
 */
const SECOP_URL = new URL('../../data/secop.json', import.meta.url);
let secopLinks = {};

async function readSecop() {
  try {
    const res = await fetch(SECOP_URL);
    secopLinks = res.ok ? (await res.json()).contratos || {} : {};
  } catch {
    secopLinks = {}; // sin tabla: se usa el enlace del Excel
  }
}

/** Dirección web (http o https): la única que se ofrece como enlace, nunca javascript: ni data: (Fase 18). */
const isWebUrl = (url) => /^https?:\/\/\S/i.test(url || '');

/** Enlace SECOP de un contrato: { url, plataforma, verificado } o null si no hay. */
export function secopOf(c) {
  const v = secopLinks[c.id];
  if (isWebUrl(v?.url)) return { url: v.url, plataforma: v.plataforma, verificado: !!v.verificado };
  if (!isWebUrl(c.secop)) return null;
  const plataforma = c.secop.includes('contratos.gov.co') ? 'SECOP I' : 'SECOP II';
  return { url: c.secop, plataforma, verificado: false };
}

/** El contrato se registró en la app (no viene del Excel). La base lo dice con origen_registro; la semilla, con fila_excel vacía. */
export function registeredInApp(c) {
  return c.origen_registro ? c.origen_registro === 'app' : c.fila_excel === null;
}

/**
 * Catálogo de dependencias de la ESAP (scripts/extraer_dependencias.py). Como SECOP,
 * va aparte del estado que lee la app. Cada contrato guarda solo los ids de sus
 * dependencias (`dependencias: [id]`).
 */
const DEPS_URL = new URL('../../data/dependencias.json', import.meta.url);
let depList = [];
let depById = new Map();

async function readDependencies() {
  const res = await fetch(DEPS_URL);
  if (!res.ok) throw new Error(`No se pudo leer el catálogo de dependencias (${res.status})`);
  depList = (await res.json()).dependencias || [];
  depById = new Map(depList.map((d) => [d.id, d]));
}

/** Carga el catálogo y todos los datos de la base. Si la API no responde, lanza un error con el motivo. */
export async function load() {
  // Todo se pide a la vez (Fase 21, V2); el catálogo se revisa primero para dar el mismo error de siempre
  const data = Promise.all([rpc('leer_datos'), rpc('entorno').catch(() => 'sin marcar')]);
  data.catch(() => {}); // si falla antes que el catálogo, el error lo recoge el await de abajo
  await Promise.all([readSecop(), readDependencies()]);
  try {
    [state, env] = await data;
  } catch (err) {
    throw new Error(err.offline
      ? `no hay conexión con la base de datos (${API_URL}). Revisa que Docker esté encendido y que corra «docker compose up -d».`
      : err.message);
  }
  return state;
}

export function onChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export const getState = () => state;
export const getSource = () => source;
export const getEnv = () => env;
/** Demo publicada (Fase 15): datos inventados en memoria, sin importar ni migrar. */
export const isDemo = () => DEMO;
/** Base de pruebas o demo: solo en ellas vale «Restablecer» (en la definitiva borraría los datos reales). */
export const isTestBase = () => env === 'pruebas' || env === 'demo';

// --- Consultas de solo lectura ---

export const contracts = () => state.contratos;
export const steps = () => state.pasos;
export const alerts = () => state.alertas;
export const contract = (id) => state.contratos.find((c) => c.id === id) || null;

// Avances agrupados por contrato: con los 749 contratos de SECOP, filtrar la lista entera en cada
// consulta hacía cuadrático el tablero. Se rearma cuando cambia la lista: cada lectura la reemplaza entera
let itemsIndex = { avances: null, byContract: new Map() };

export function itemsOf(id, type) {
  if (itemsIndex.avances !== state.avances) {
    const byContract = new Map();
    state.avances.forEach((a) => {
      if (!byContract.has(a.contrato)) byContract.set(a.contrato, []);
      byContract.get(a.contrato).push(a);
    });
    itemsIndex = { avances: state.avances, byContract };
  }
  return (itemsIndex.byContract.get(id) || []).filter((a) => a.tipo === type);
}

/** Pasos hechos de un contrato; null si no tiene tarjeta. */
function doneSteps(id) {
  const rows = itemsOf(id, 'paso');
  return rows.length ? rows.filter((r) => r.hecho).length : null;
}

/** Avance 0..1 de un contrato (pasos hechos / total de pasos); null si no tiene tarjeta. */
export function progressOf(id) {
  const done = doneSteps(id);
  return done === null ? null : done / state.pasos.length;
}

/**
 * Promedio de avance de varios contratos. Se calcula con enteros (pasos hechos /
 * pasos posibles) y no sumando fracciones: sumar 0,58333… da errores de punto
 * flotante que cambian el redondeo (68,75 % se mostraba 68,7 %).
 */
function averageProgress(ids) {
  const done = ids.map(doneSteps).filter((v) => v !== null);
  return done.length ? done.reduce((a, b) => a + b, 0) / (done.length * state.pasos.length) : null;
}

/** Promedio del avance de todos los contratos con tarjeta. */
export function generalProgress() {
  return averageProgress(state.contratos.map((c) => c.id)) ?? 0;
}

export function logOf(id) {
  return state.bitacora.filter((b) => b.contrato === id);
}

// --- Datos derivados (no se guardan: se calculan de los avances) ---

// --- Dependencias (catálogo de solo lectura) ---

/** Todas las dependencias en el orden del inventario. */
export const dependencies = () => depList;
export const dependency = (id) => depById.get(id) || null;
export const dependencyIds = () => depList.map((d) => d.id);

/** Dependencias de primer nivel (Dirección Nacional y Subdirecciones Nacionales). */
export const topDependencies = () => depList.filter((d) => d.padre === null);

/** Id de la dependencia de primer nivel de una unidad (null si no existe). */
export function topLevelOf(id) {
  let d = dependency(id);
  while (d && d.padre) d = dependency(d.padre);
  return d ? d.id : null;
}

/** Catálogo en orden de árbol: cada dependencia seguida de sus unidades, con su profundidad (0 = primer nivel). */
export function dependencyTree() {
  const out = [];
  const walk = (parentId, depth) => {
    depList.filter((d) => d.padre === parentId).forEach((d) => {
      out.push({ dep: d, depth });
      walk(d.id, depth + 1);
    });
  };
  walk(null, 0);
  return out;
}

/** Ids de una dependencia y de todas las unidades que cuelgan de ella. */
export function branchOf(id) {
  const ids = [id];
  for (let i = 0; i < ids.length; i += 1) {
    depList.forEach((d) => { if (d.padre === ids[i]) ids.push(d.id); });
  }
  return ids;
}

/** Ids de las dependencias de un contrato que existen en el catálogo. */
export function dependenciesOf(c) {
  return (c.dependencias || []).filter((id) => depById.has(id));
}

const PARALYZED_ALERT = 1; // "Proceso paralizado por falta de información"

export const STATUSES = [
  { id: 'en-tramite', nombre: 'En trámite' },
  { id: 'paralizado', nombre: 'Paralizado' },
  { id: 'cerrado', nombre: 'Cerrado' },
  { id: 'sin-seguimiento', nombre: 'Sin seguimiento' },
];

/** Estado derivado: sin tarjeta > 12/12 pasos > alerta de paralizado activa > en trámite. */
export function statusOf(id) {
  const progress = progressOf(id);
  if (progress === null) return 'sin-seguimiento';
  if (progress === 1) return 'cerrado';
  const paralyzed = itemsOf(id, 'alerta').some((a) => a.item === PARALYZED_ALERT && a.hecho);
  return paralyzed ? 'paralizado' : 'en-tramite';
}

export const statusName = (status) => STATUSES.find((s) => s.id === status)?.nombre || status;

// --- Edición (Fase 13): cada función escribe en la base por su función SQL y espera la respuesta ---

/**
 * Último cambio de cada contrato que se puede deshacer: { numero, antes }, con `antes` la copia que
 * devuelve la base. Solo el más reciente vale: deshacer uno anterior repondría la copia vieja y
 * borraría también lo que vino después.
 */
const lastChange = new Map();

/** Escribe con la función `name`, recuerda la copia para deshacer y vuelve a leer el estado. */
async function write(name, args) {
  const result = await rpc(name, args);
  const change = result?.antes ? { numero: result.numero, antes: result.antes } : null;
  if (result?.numero) {
    if (change) lastChange.set(change.numero, change);
    else lastChange.delete(result.numero);
  }
  await refresh();
  return { result, change };
}

/**
 * Deshace un cambio (el que devolvió una función de edición): la base repone el contrato
 * exactamente como estaba. Solo el cambio más reciente de cada contrato se puede deshacer.
 */
export async function undo(change) {
  if (!change || lastChange.get(change.numero) !== change) {
    throw new StoreError('Ese cambio ya no se puede deshacer: después hubo otro cambio en el mismo contrato.');
  }
  await rpc('deshacer', { p_copia: change.antes });
  lastChange.delete(change.numero);
  const before = change.antes.contrato?.numero;
  if (before && before !== change.numero) lastChange.delete(before);
  await refresh();
}

/** Avisa a la vista actual que los datos cambiaron (ej. al deshacer una eliminación). */
export function notify() {
  listeners.forEach((fn) => fn(state));
}

/** Ids del catálogo en el orden del inventario, sin repetir ni ids desconocidos. */
function orderedDeps(ids) {
  const wanted = new Set(ids || []);
  return depList.map((d) => d.id).filter((d) => wanted.has(d));
}

/** Marca o desmarca un paso o una alerta. Devuelve el cambio para deshacer. */
export async function setItem(id, type, item, done) {
  return (await write('marcar', { p_numero: id, p_tipo: type, p_item: item, p_hecho: !!done })).change;
}

/**
 * Pérdida de competencia y plazo para cierre (ISO o vacías), que se guardan juntas: la base
 * acepta las dos vacías o las dos llenas (criterio 6). Devuelve el cambio para deshacer.
 */
export async function setDates(id, perdida, plazo) {
  const gap = missingDate(perdida, plazo);
  if (gap) throw new StoreError(DATE_MISSING[gap]);
  if (datesOutOfOrder(perdida, plazo)) throw new StoreError(DATE_ORDER);
  return (await write('fijar_fechas', {
    p_numero: id, p_perdida_competencia: perdida || null, p_plazo_cierre: plazo || null,
  })).change;
}

/** Agrega una entrada a la bitácora (origen 'app' para distinguirla de las del Excel). */
export async function addLog(id, fecha, texto) {
  const text = String(texto || '').trim();
  if (!text) throw new StoreError('Escribe la observación antes de agregarla.');
  return (await write('agregar_bitacora', { p_numero: id, p_fecha: fecha || null, p_texto: text })).change;
}

/** Crea los pasos y alertas (todos sin marcar) de un contrato que no tenía tarjeta en el Excel. */
export async function startTracking(id) {
  return (await write('iniciar_seguimiento', { p_numero: id })).change;
}

// --- Registrar, modificar y eliminar contratos (Fase 5) ---

/** Número como se guarda: sin espacios sobrantes y en mayúsculas. */
export const cleanNumber = (text) => String(text || '').trim().replace(/\s+/g, ' ').toUpperCase();

/** Clave para comparar números: sin mayúsculas, espacios ni guiones (BOG-123-2026 = bog 123 2026). */
const numberKey = (text) => cleanNumber(text).replace(/[\s-]/g, '');

/** Contrato que ya usa ese número (sin contar `exceptId`, el que se está editando), o null. */
export function numberTaken(numero, exceptId = null) {
  const key = numberKey(numero);
  return state.contratos.find((c) => c.id !== exceptId && numberKey(c.numero || c.id) === key) || null;
}

/** Mensaje de la fecha que falta cuando la otra está llena (las dos van juntas, Fase 13). */
export const DATE_MISSING = {
  perdida_competencia: 'Elige también la pérdida de competencia: las dos fechas van juntas.',
  plazo_cierre: 'Elige también el plazo para cierre: las dos fechas van juntas.',
};

/** Nombre de cada fecha: etiquetas de la Ficha y del formulario, y avisos. */
export const DATE_LABELS = { perdida_competencia: 'Pérdida de competencia', plazo_cierre: 'Plazo para cierre' };

/** Mensaje de número y contratista vacíos: la revisión del formulario y el aviso de lo que falta (contrato.js). */
export const FIELD_MISSING = {
  numero: 'Escribe el número del contrato.',
  contratista: 'Escribe el nombre del contratista.',
};

/**
 * Regla de las fechas (criterio 6 de la Fase 13): vacías las dos o llenas las dos. Devuelve el
 * nombre de la que falta ('perdida_competencia' o 'plazo_cierre') o null si el par es válido.
 */
export function missingDate(perdida, plazo) {
  const a = !!String(perdida ?? '').trim();
  const b = !!String(plazo ?? '').trim();
  if (a === b) return null;
  return a ? 'plazo_cierre' : 'perdida_competencia';
}

/** Mensaje del plazo para cierre anterior a la pérdida de competencia (igual que la base). */
export const DATE_ORDER = 'El plazo para cierre no puede ser anterior a la pérdida de competencia.';

/**
 * Orden de las fechas (ampliación del criterio 6, 2026-12-21): true si las dos están llenas y el
 * plazo para cierre es anterior a la pérdida de competencia. Fechas iguales se aceptan.
 */
export function datesOutOfOrder(perdida, plazo) {
  const a = String(perdida ?? '').trim();
  const b = String(plazo ?? '').trim();
  return !!a && !!b && b < a; // ISO yyyy-mm-dd: el orden de texto es el de las fechas
}

/**
 * Revisa los datos del formulario de contrato. Devuelve { campo: mensaje } con los errores
 * (vacío si todo está bien), en el orden de los campos del formulario.
 * Con las fechas del registro, aplica también la regla de las dos fechas.
 */
export function validateContract(fields, exceptId = null) {
  const errors = {};
  const numero = cleanNumber(fields.numero);
  if (!numero) errors.numero = FIELD_MISSING.numero;
  else {
    const other = numberTaken(numero, exceptId);
    if (other) errors.numero = `Ya existe un contrato con ese número (${other.id}).`;
  }
  if (!String(fields.contratista || '').trim()) errors.contratista = FIELD_MISSING.contratista;
  if (parseMoney(fields.valor) === null) errors.valor = 'Escribe el valor en pesos, con números y hasta 2 decimales (ej. 25.000.000,50).';
  const secop = String(fields.secop || '').trim();
  if (secop && !/^https?:\/\/\S+$/i.test(secop)) errors.secop = 'El enlace debe empezar por http:// o https://.';
  const gap = missingDate(fields.perdida_competencia, fields.plazo_cierre);
  if (gap) errors[gap] = DATE_MISSING[gap];
  else if (datesOutOfOrder(fields.perdida_competencia, fields.plazo_cierre)) errors.plazo_cierre = DATE_ORDER;
  return errors;
}

const INVALID = 'Revisa los datos del formulario: hay campos con errores.';

/**
 * Registra un contrato nuevo. La base crea su seguimiento (12 pasos y 4 alertas sin marcar) y la
 * entrada «Contrato registrado» de la bitácora, y exige los 5 obligatorios. Devuelve el id (= número).
 */
export async function createContract(fields) {
  if (Object.keys(validateContract(fields)).length) throw new StoreError(INVALID);
  const { result } = await write('registrar_contrato', {
    p_numero: cleanNumber(fields.numero),
    p_contratista: String(fields.contratista).trim(),
    p_valor: parseMoney(fields.valor),
    p_secop: String(fields.secop || '').trim(),
    p_dependencias: orderedDeps(fields.dependencias),
    p_perdida_competencia: fields.perdida_competencia || null,
    p_plazo_cierre: fields.plazo_cierre || null,
  });
  return result.numero;
}

/** Datos del contrato que edita el formulario «Editar datos». */
export function contractFields(c) {
  return { numero: c.numero || c.id, contratista: c.contratista || '', valor: c.valor || 0, secop: c.secop || '' };
}

/**
 * Modifica número, contratista, valor, enlace SECOP y dependencias en una sola operación. Si cambia
 * el número, el id cambia con él (pasos y bitácora siguen al contrato). Devuelve { id, change }:
 * el id nuevo y el cambio para deshacer.
 */
export async function updateContract(id, fields, dependencias) {
  if (!contract(id)) throw new StoreError(`No existe el contrato ${id}.`);
  if (Object.keys(validateContract(fields, id)).length) throw new StoreError(INVALID);
  const { result, change } = await write('editar_contrato', {
    p_numero: id,
    p_nuevo_numero: cleanNumber(fields.numero),
    p_contratista: String(fields.contratista).trim(),
    p_valor: parseMoney(fields.valor),
    p_secop: String(fields.secop || '').trim(),
    p_dependencias: orderedDeps(dependencias),
  });
  return { id: result.numero, change };
}

/** Elimina un contrato con sus pasos, alertas y bitácora. Devuelve el cambio para deshacer. */
export async function removeContract(id) {
  if (!contract(id)) throw new StoreError(`No existe el contrato ${id}.`);
  return (await write('eliminar_contrato', { p_numero: id })).change;
}

/**
 * Cambia todos los datos de una vez con la función `name` (importar, migrar, restablecer): ya no hay
 * nada que deshacer; vuelve a leer la base y avisa a la vista.
 */
async function replaceAll(name, args) {
  await rpc(name, args);
  lastChange.clear();
  await refresh();
  notify();
}

/**
 * Reemplaza todos los datos de la base por los de un respaldo (importar) y avisa a la vista.
 * Si la base rechaza una fila, no cambia nada.
 */
export async function replace(data) {
  await replaceAll('importar', { p_datos: data });
}

// Clave con que la app guardaba los datos en este navegador hasta la Fase 13
const BROWSER_KEY = 'liquidaciones_esap_v2';

/**
 * Copia que la versión anterior de la app dejó en este navegador (localStorage), solo para leerla:
 * { datos, errores } o null si no hay copia o no trae contratos. errores (lista) dice por qué no sirve.
 */
export function browserCopy() {
  let raw = null;
  try {
    raw = localStorage.getItem(BROWSER_KEY);
  } catch { /* sin almacenamiento */ }
  if (!raw) return null;
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return { datos: null, errores: ['la copia no es un JSON válido'] };
  }
  const datos = migrateLegacy(data, null).datos;
  const errores = validateData(datos, new Set(dependencyIds()));
  if (!errores.length && !datos.contratos.length) return null;
  return { datos, errores };
}

/**
 * Pasa la copia del navegador a la base (rpc/migrar_navegador). La base la rechaza si ya tiene
 * contratos, así que no pisa datos aunque otra pestaña haya migrado antes. La copia no se borra.
 */
export async function migrateBrowser(data) {
  await replaceAll('migrar_navegador', { p_datos: data });
}

/** Vuelve a los datos de prueba: la base recibe data/seed.json. */
export async function reset() {
  await replaceAll('restablecer', { p_datos: await readSeed() });
  return state;
}

/** Bitácora ordenada: más reciente primero; las entradas sin fecha al final, en su orden original. */
export function sortedLogOf(id) {
  const rows = logOf(id).map((b, i) => ({ ...b, _i: i }));
  return rows.sort((a, b) => {
    if (a.fecha && b.fecha) return b.fecha.localeCompare(a.fecha) || b._i - a._i;
    if (a.fecha) return -1;
    if (b.fecha) return 1;
    return a._i - b._i;
  });
}

// --- Tablero ---

/**
 * Avance promedio por dependencia: hijas directas de `parentId` (null = primer nivel).
 * Cada dependencia suma los contratos con seguimiento de toda su rama; un contrato
 * compartido cuenta una vez por dependencia. Las que no tienen contratos con
 * seguimiento quedan con avance null, al final.
 */
export function progressByDependency(parentId = null) {
  const tracked = state.contratos.filter((c) => progressOf(c.id) !== null);
  return depList
    .filter((d) => d.padre === parentId)
    .map((d) => {
      const branch = new Set(branchOf(d.id));
      const ids = tracked.filter((c) => dependenciesOf(c).some((id) => branch.has(id))).map((c) => c.id);
      return progressRow(d.id, d.nombre, ids);
    })
    .sort((a, b) => (b.avance ?? -1) - (a.avance ?? -1) || b.contratos - a.contratos
      || a.nombre.localeCompare(b.nombre, 'es'));
}

/**
 * Avance de los contratos con seguimiento asignados a la dependencia misma, no a sus unidades
 * (ej. un contrato de la Subdirección de Proyección Institucional sin unidad). Misma forma que
 * una fila de progressByDependency.
 */
export function progressDirect(id) {
  const ids = state.contratos
    .filter((c) => progressOf(c.id) !== null && dependenciesOf(c).includes(id))
    .map((c) => c.id);
  return progressRow(id, dependency(id)?.nombre || id, ids);
}

/** Fila de avance de una dependencia con los contratos `ids` (todos con seguimiento). */
function progressRow(id, nombre, ids) {
  return {
    id,
    nombre,
    contratos: ids.length,
    cerrados: ids.filter((cid) => progressOf(cid) === 1).length,
    avance: averageProgress(ids),
  };
}

/** Umbral en días para "próximo a vencer" en el semáforo de pérdida de competencia. */
export const DEADLINE_WARN_DAYS = 90;

export const DEADLINE_LEVELS = [
  { id: 'vencido', nombre: 'Vencido', icono: '✕' },
  { id: 'proximo', nombre: `Menos de ${DEADLINE_WARN_DAYS} días`, icono: '!' },
  { id: 'en-plazo', nombre: 'En plazo', icono: '✓' },
  { id: 'sin-fecha', nombre: 'Sin fecha', icono: '–' },
];

/** Días hasta la pérdida de competencia (negativo = ya pasó) y nivel del semáforo. */
export function deadlineOf(c, today = new Date()) {
  if (!c.perdida_competencia) return { dias: null, nivel: 'sin-fecha' };
  const [y, m, d] = c.perdida_competencia.split('-').map(Number);
  const start = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const dias = Math.round((Date.UTC(y, m - 1, d) - start) / 86400000);
  const nivel = dias < 0 ? 'vencido' : dias <= DEADLINE_WARN_DAYS ? 'proximo' : 'en-plazo';
  return { dias, nivel };
}

/** Contratos sin cerrar con su semáforo, del más urgente al menos urgente (sin fecha al final). */
export function openDeadlines(today = new Date()) {
  return state.contratos
    .filter((c) => statusOf(c.id) !== 'cerrado')
    .map((c) => ({ contrato: c, ...deadlineOf(c, today) }))
    .sort((a, b) => (a.dias ?? Infinity) - (b.dias ?? Infinity));
}

/** Etapa actual: primer paso sin marcar (null si no hay tarjeta o ya cerró). */
export function currentStep(id) {
  const pending = itemsOf(id, 'paso').filter((r) => !r.hecho).sort((a, b) => a.item - b.item)[0];
  return pending ? state.pasos.find((p) => p.id === pending.item) : null;
}
