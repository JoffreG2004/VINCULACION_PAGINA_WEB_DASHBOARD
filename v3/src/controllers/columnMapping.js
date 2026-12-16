import {
  ATE, BMI_NAME, FASTED, FASTING_COLUMN, GLUCOSE, HEALTH_GROUPS, NUTRITION, PRESSURE, ROLES,
} from '../config/healthRanges';
import { sanitizeIndicator } from './indicators';

/**
 * v7 · Mapear columnas: qué columna de CADA hoja es la edad, la presión, la
 * glicemia… Reglas puras. Los Excel cambian de títulos, así que nada depende
 * de un título fijo: se sugiere y el usuario confirma.
 *
 *   mapping: { hoja: { papel: título de la columna } }
 *   groups:  [{ sheet, columns: [{ id, name, inferred_type, min, max }] }]
 */

const STORAGE_KEY = 'dashboard-medico.mapeo.v1';
const MAX_TITLES = 60;
export const ROLE_BY_KEY = Object.fromEntries(ROLES.map((r) => [r.key, r]));
const ROLE_BY_NAME = Object.fromEntries(ROLES.map((r) => [r.name, r.key]));
export const HEALTH_NAMES = HEALTH_GROUPS.map((g) => g.name);

/** Rangos de salud que se pueden calcular con estas columnas. */
export const healthColumns = (columns = []) => HEALTH_GROUPS.filter((g) => columns.some((c) => c.name === g.name));

/** Título sin mayúsculas, tildes ni puntuación: «T.A SISTÓLICA» -> «t a sistolica». */
export function normTitle(title) {
  return String(title ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

/** ¿Puede esta columna cumplir el papel por su tipo? */
export function fitsRole(column, role) {
  if (!column || column.name === FASTING_COLUMN) return false;
  return role.kind === 'any' ? column.inferred_type !== 'numeric' : column.inferred_type === role.kind;
}

/** Papel que sugiere un título (o null). `learned`: títulos que el usuario ya confirmó en otro Excel. */
export function guessRole(column, learned = {}) {
  const title = normTitle(column?.name);
  if (!title) return null;
  const known = ROLES.find((r) => (learned[r.key] || []).includes(title) && fitsRole(column, r));
  if (known) return { role: known.key, known: true };
  const found = ROLES.find((r) => r.words.test(title) && fitsRole(column, r));
  return found ? { role: found.key, known: false } : null;
}

/** Sugerencia para todo el archivo. `from`: 'known' (confirmado antes) o 'title' (por el título). */
export function suggestMapping(groups = [], learned = {}) {
  const mapping = {};
  const from = {};
  groups.forEach(({ sheet, columns }) => {
    const row = {};
    const why = {};
    columns.forEach((c) => {
      const hit = guessRole(c, learned);
      if (!hit) return;
      if (row[hit.role] && !(hit.known && why[hit.role] !== 'known')) return;
      row[hit.role] = c.name;
      why[hit.role] = hit.known ? 'known' : 'title';
    });
    mapping[sheet] = row;
    from[sheet] = why;
  });
  return { mapping, from };
}

/** Deja solo lo que sigue existiendo en el archivo cargado y con el tipo correcto. */
export function activeMapping(mapping = {}, groups = []) {
  const out = {};
  groups.forEach(({ sheet, columns }) => {
    const byName = Object.fromEntries(columns.map((c) => [c.name, c]));
    const row = Object.fromEntries(Object.entries(mapping?.[sheet] || {})
      .filter(([key, name]) => ROLE_BY_KEY[key] && fitsRole(byName[name], ROLE_BY_KEY[key])));
    if (Object.keys(row).length > 0) out[sheet] = row;
  });
  return out;
}

export const mappedCount = (mapping = {}) => new Set(Object.values(mapping || {}).flatMap((row) => Object.keys(row))).size;

/** Mapa { nombre común: { hoja: título } } de los papeles que son columnas del archivo. */
export function aliasesOf(mapping = {}) {
  const out = {};
  Object.entries(mapping).forEach(([sheet, row]) => Object.entries(row).forEach(([key, title]) => {
    if (key === 'comida' || !ROLE_BY_KEY[key] || !title) return;
    const name = ROLE_BY_KEY[key].name;
    out[name] = { ...(out[name] || {}), [sheet]: title };
  }));
  return out;
}

/** Columnas unidas que salen del mapeo, con el nombre común en todas las hojas. */
export function mappedVariables(mapping = {}) {
  return Object.entries(aliasesOf(mapping)).map(([name, columns]) => ({ name, columns, mapped: true }));
}

/** ¿Qué es esta columna en esta hoja? (en las hojas unidas las mapeadas ya llevan el nombre común) */
export function roleOf(columnName, sheet, mapping = {}) {
  const row = mapping?.[sheet];
  if (row) return Object.keys(row).find((k) => row[k] === columnName) || null;
  return ROLE_BY_NAME[columnName] || null;
}

/** Nombre de la columna que cumple un papel en esta hoja o en la unión; '' si no hay. */
export function columnOfRole(role, sheet, mapping = {}, columns = []) {
  const name = mapping?.[sheet]?.[role] || ROLE_BY_KEY[role]?.name;
  return columns.some((c) => c.name === name) ? name : '';
}

/** Avisos de una columna elegida: no bloquean, explican. */
export function columnWarning(column, roleKey) {
  const role = ROLE_BY_KEY[roleKey];
  if (!column || !role?.range || column.min === null || column.min === undefined) return '';
  const [lo, hi] = role.range;
  const n = (v) => Number(v).toLocaleString('es-EC', { maximumFractionDigits: 2 });
  if (column.max < lo || column.min > hi) {
    return `Los valores van de ${n(column.min)} a ${n(column.max)}: no parecen de ${role.name.toLowerCase()} (${role.hint}). Revisa la columna.`;
  }
  const odd = [];
  if (column.min < lo) odd.push(n(column.min));
  if (column.max > hi) odd.push(n(column.max));
  return odd.length ? `Hay valores imposibles (${odd.join(' y ')}): en los rangos de salud se cuentan como «sin dato».` : '';
}

/** Problemas de una hoja. `block`: hay que corregirlo antes de confirmar. */
export function sheetProblems(row = {}, columns = []) {
  const byName = Object.fromEntries(columns.map((c) => [c.name, c]));
  const out = [];
  const used = {};
  Object.entries(row).forEach(([key, name]) => {
    if (!name) return;
    if (used[name]) out.push({ block: true, text: `«${name}» está puesta como ${ROLE_BY_KEY[used[name]].name} y como ${ROLE_BY_KEY[key].name}. Deja solo una.` });
    used[name] = key;
  });
  const s = byName[row.sistolica];
  const d = byName[row.diastolica];
  if (s && d && s !== d && s.max < d.max && s.min < d.min) {
    out.push({ block: false, text: 'La presión alta tiene valores menores que la baja: puede que estén al revés.' });
  }
  return out;
}

/** Escala de la estatura en todo el archivo: 1 (metros), 100 (centímetros) o null si se mezclan. */
export function heightScale(mapping = {}, groups = []) {
  const scales = new Set();
  groups.forEach(({ sheet, columns }) => {
    const c = columns.find((x) => x.name === mapping[sheet]?.talla);
    if (c && c.max !== null && c.max !== undefined) scales.add(c.max > 3 ? 100 : 1);
  });
  return scales.size === 1 ? [...scales][0] : null;
}

/** Indicadores de salud que se pueden armar con lo mapeado. Llevan `health: true` para reemplazarlos al volver a mapear. */
export function healthIndicators(mapping = {}, groups = []) {
  const aliases = aliasesOf(mapping);
  const has = (key) => !!aliases[ROLE_BY_KEY[key].name];
  const only = (...keys) => Object.fromEntries(keys.map((k) => ROLE_BY_KEY[k].name).filter((n) => aliases[n]).map((n) => [n, aliases[n]]));
  const part = (key, cuts) => ({ source: ROLE_BY_KEY[key].name, cuts, min: ROLE_BY_KEY[key].range[0], max: ROLE_BY_KEY[key].range[1] });
  const out = [];
  if (has('sistolica') && has('diastolica')) {
    out.push({
      id: 'salud-presion', name: PRESSURE.name, type: 'grade', labels: PRESSURE.labels, missing_label: PRESSURE.missing,
      parts: [part('sistolica', PRESSURE.systolic), part('diastolica', PRESSURE.diastolic)], aliases: only('sistolica', 'diastolica'),
    });
  }
  if (has('glicemia')) {
    const meal = Object.values(mapping).some((row) => row.comida);
    out.push({
      id: 'salud-glicemia', name: GLUCOSE.name, type: 'grade', labels: GLUCOSE.labels, missing_label: GLUCOSE.missing,
      parts: [part('glicemia', GLUCOSE.unknown)], aliases: only('glicemia'),
      ...(meal ? { by: { column: FASTING_COLUMN, cases: [{ values: [FASTED], cuts: GLUCOSE.fasted }, { values: [ATE], cuts: GLUCOSE.ate }] } } : {}),
    });
  }
  const scale = heightScale(mapping, groups);
  const ratio = !has('imc') && has('peso') && has('talla') && scale;
  if (ratio) {
    out.push({ id: 'salud-imc', name: BMI_NAME, type: 'ratio', a: 'Peso', b: 'Estatura', power: 2, b_scale: scale, aliases: only('peso', 'talla') });
  }
  if (has('imc') || ratio) {
    out.push({
      id: 'salud-nutricion', name: NUTRITION.name, type: 'grade', labels: NUTRITION.labels, missing_label: NUTRITION.missing,
      parts: [{ ...part('imc', NUTRITION.cuts), source: ratio ? BMI_NAME : 'IMC' }], aliases: has('imc') ? only('imc') : {},
    });
  }
  return out.map((d) => sanitizeIndicator({ ...d, health: true }));
}

/** Los indicadores del usuario más los de salud que salen del mapeo nuevo. */
export function mergeHealthIndicators(current = [], mapping = {}, groups = []) {
  const health = healthIndicators(mapping, groups);
  const names = new Set(health.map((d) => d.name));
  return [...current.filter((d) => !d.health && !names.has(d.name)), ...health];
}

// --- Lo que se guarda en el navegador: solo títulos que el usuario confirmó -- //

const text = (v, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '');

export function sanitizeMapping(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw).slice(0, MAX_TITLES).map(([sheet, row]) => [
    text(sheet),
    Object.fromEntries(Object.entries(row && typeof row === 'object' ? row : {})
      .filter(([k, v]) => ROLE_BY_KEY[k] && text(v)).map(([k, v]) => [k, text(v)])),
  ]).filter(([sheet, row]) => sheet && Object.keys(row).length > 0));
}

/** El mapeo sin las columnas con datos personales que el usuario habilitó (esas no se guardan). */
export function savableMapping(mapping = {}, protectedIds = new Set()) {
  return sanitizeMapping(Object.fromEntries(Object.entries(mapping).map(([sheet, row]) => [
    sheet, Object.fromEntries(Object.entries(row).filter(([, title]) => !protectedIds.has(`${sheet}::${title}`))),
  ])));
}

export function readLearned(storage) {
  try {
    const raw = JSON.parse(storage.getItem(STORAGE_KEY) || '{}');
    return Object.fromEntries(ROLES.filter((r) => Array.isArray(raw?.[r.key]))
      .map((r) => [r.key, raw[r.key].map((t) => text(t)).filter(Boolean).slice(0, MAX_TITLES)]));
  } catch {
    return {};
  }
}

/** Recuerda los títulos confirmados para sugerirlos en el próximo Excel. */
export function rememberTitles(storage, mapping = {}) {
  const learned = readLearned(storage);
  Object.values(mapping).forEach((row) => Object.entries(row).forEach(([key, title]) => {
    const t = normTitle(title);
    if (!t) return;
    // el último papel confirmado para un título reemplaza al anterior
    Object.keys(learned).forEach((k) => { learned[k] = learned[k].filter((x) => x !== t); });
    learned[key] = [t, ...(learned[key] || [])].slice(0, MAX_TITLES);
  }));
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(learned));
  } catch { /* sin almacenamiento la app sigue, solo no recuerda */ }
  return learned;
}
