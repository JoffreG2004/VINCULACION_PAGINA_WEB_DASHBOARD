import { missingColumns } from './hiddenColumns';
import { SHEET_FIELD, isUnion, unionSourceColumns } from './columnMatching';
import { rootSources, sanitizeIndicators } from './indicators';
import { sanitizeMapping } from './columnMapping';

/**
 * v6 · «Mi tablero» que no se pierde al recargar. Reglas puras.
 *
 * En el navegador se guarda únicamente la CONFIGURACIÓN de cada gráfico (hoja,
 * columnas, medida, filtros, título y tipo), por análisis. Nunca filas ni
 * resultados: al volver, los gráficos se recalculan con el archivo cargado.
 *
 * Un gráfico que usa una columna oculta por defecto (habilitada por el usuario)
 * no se guarda: sus filtros podrían contener datos personales.
 */

export const STORAGE_KEY = 'dashboard-medico.tableros.v1';
const MAX_CHARTS = 60;

const text = (v, max = 200) => (v === undefined || v === null ? '' : String(v).slice(0, max));

/** Cómo se unieron las hojas de un gráfico de varias hojas: solo nombres de hojas y de columnas. */
function sanitizeUnion(union = {}) {
  return {
    sheets: (Array.isArray(union.sheets) ? union.sheets : []).slice(0, 60).map((s) => text(s)),
    variables: (Array.isArray(union.variables) ? union.variables : []).slice(0, 400).map((v) => ({
      name: text(v?.name),
      columns: Object.fromEntries(
        Object.entries(v?.columns && typeof v.columns === 'object' ? v.columns : {}).slice(0, 60).map(([s, c]) => [text(s), text(c)])
      ),
    })),
  };
}

/** v7 · valores posibles de las columnas mapeadas: solo títulos y dos números. */
function sanitizeLimits(limits) {
  return Object.fromEntries(Object.entries(limits).slice(0, 40)
    .filter(([k, v]) => k && Array.isArray(v) && v.length === 2 && v.every(Number.isFinite)).map(([k, v]) => [text(k), v]));
}

/** Solo los campos de configuración; cualquier otro (resultados, filas) se descarta. */
export function sanitizeConfig(config = {}) {
  return {
    ...(isUnion(config) && config.union ? { union: sanitizeUnion(config.union) } : {}),
    ...(Array.isArray(config.indicators) && config.indicators.length ? { indicators: sanitizeIndicators(config.indicators) } : {}),
    sheet_name: text(config.sheet_name),
    chart: text(config.chart, 20),
    x: text(config.x),
    y: text(config.y) || 'count',
    agg: text(config.agg, 20) || 'mean',
    series: text(config.series),
    top: Number(config.top) || 0,
    order: text(config.order, 20),
    pct: !!config.pct,
    ...(['row', 'col', 'all'].includes(config.share) ? { share: config.share } : {}), // v7 · matriz en porcentaje
    ...(config.limits && typeof config.limits === 'object' && Object.keys(config.limits).length ? { limits: sanitizeLimits(config.limits) } : {}),
    ...(config.units?.x || config.units?.y ? { units: { x: text(config.units.x, 12), y: text(config.units.y, 12) } } : {}),
    filters: (Array.isArray(config.filters) ? config.filters : []).slice(0, 10).map((f) => ({
      col: text(f.col),
      op: text(f.op, 20),
      values: (Array.isArray(f.values) ? f.values : []).map((v) => text(v)),
      value: text(f.value),
      value2: text(f.value2),
    })),
  };
}

/** Lo que se guarda de un gráfico del tablero. */
export function chartRecord(item) {
  return { id: item.id, title: text(item.title, 300), config: sanitizeConfig(item.config) };
}

const columnId = (sheet, name) => `${sheet}::${name}`;

/** Identificadores (hoja::columna) de las columnas que usa un gráfico. */
/** Columnas del archivo que usa un gráfico: las de sus indicadores se cambian por las que hay detrás. */
export function fileColumnNames(config) {
  const defs = config.indicators || [];
  const byName = Object.fromEntries(defs.map((d) => [d.name, d]));
  return [...new Set(missingColumns(config, []).flatMap((n) => (byName[n] ? rootSources(byName[n], defs, isUnion(config) ? null : config.sheet_name) : [n])))];
}

export function usedColumnIds(config) {
  const names = fileColumnNames(config);
  if (isUnion(config)) {
    // varias hojas unidas: las columnas reales de cada hoja que hay detrás
    return unionSourceColumns(config.union, names).map((c) => columnId(c.sheet, c.column));
  }
  return names.map((name) => columnId(config.sheet_name, name));
}

/** ¿Usa alguna columna oculta por defecto? Entonces no se guarda en el navegador. */
export function usesProtectedColumn(config, protectedIds) {
  return usedColumnIds(config).some((id) => protectedIds.has(id));
}

/**
 * ¿Se puede recuperar el gráfico con las columnas elegidas ahora?
 * Devuelve '' si se puede, o el motivo en lenguaje simple.
 * groups: [{ sheet, columns: [{ name }] }] (las del constructor de gráficos).
 */
export function restoreProblem(config, groups = []) {
  if (isUnion(config)) return unionRestoreProblem(config, groups);
  const group = groups.find((g) => g.sheet === config.sheet_name);
  if (!group) return `La hoja «${config.sheet_name}» no está en el archivo cargado o no tiene columnas elegidas.`;
  const known = new Set(group.columns.map((c) => c.name));
  const missing = fileColumnNames(config).filter((n) => !known.has(n));
  if (missing.length === 0) return '';
  const list = missing.map((n) => `«${n}»`).join(', ');
  return missing.length === 1
    ? `Falta la columna ${list}: no está en el archivo cargado o no la elegiste en el Paso 2.`
    : `Faltan las columnas ${list}: no están en el archivo cargado o no las elegiste en el Paso 2.`;
}

function unionRestoreProblem(config, groups) {
  const sheets = config.union?.sheets || [];
  if (sheets.length < 2) return 'Este gráfico unía varias hojas y esa unión ya no está disponible.';
  const bySheet = Object.fromEntries(groups.map((g) => [g.sheet, new Set(g.columns.map((c) => c.name))]));
  const lost = sheets.find((s) => !bySheet[s]);
  if (lost) return `La hoja «${lost}» no está en el archivo cargado o no tiene columnas elegidas.`;
  const names = fileColumnNames(config).filter((n) => n !== SHEET_FIELD);
  const defined = new Set((config.union.variables || []).map((v) => v.name));
  const undefinedName = names.find((n) => !defined.has(n));
  if (undefinedName) return `Falta la columna unida «${undefinedName}».`;
  const gone = unionSourceColumns(config.union, names).find((c) => !bySheet[c.sheet].has(c.column));
  return gone
    ? `Falta la columna «${gone.column}» de la hoja «${gone.sheet}»: no está en el archivo cargado o no la elegiste en el Paso 2.`
    : '';
}

/** Cuántos gráficos guardados usan columnas que el archivo cargado no tiene. */
export function countUnavailable(charts = [], fileColumnIds = new Set()) {
  return charts.filter((c) => usedColumnIds(c.config).some((id) => !fileColumnIds.has(id))).length;
}

/** Columnas del Paso 2 que conviene dejar elegidas para recuperar el tablero. */
export function columnsToSelect(saved) {
  if (!saved) return [];
  const fromCharts = (saved.charts || []).flatMap((c) => usedColumnIds(c.config));
  return [...new Set([...(saved.selected || []), ...fromCharts])];
}

// --- Lectura y escritura en el navegador ---------------------------------- //

function cleanRecord(raw) {
  if (!raw || typeof raw !== 'object') return null;
  // v6 · indicadores definidos por el usuario en este análisis (solo su regla, nunca datos)
  const indicators = sanitizeIndicators(raw.indicators);
  const charts = (Array.isArray(raw.charts) ? raw.charts : [])
    .filter((c) => c && typeof c === 'object' && c.config)
    .slice(0, MAX_CHARTS)
    .map((c, i) => ({ id: Number(c.id) || i + 1, title: text(c.title, 300), config: sanitizeConfig(c.config) }));
  // v7 · qué columna es cada concepto en cada hoja (solo títulos)
  const mapping = sanitizeMapping(raw.mapping);
  const mapped = Object.keys(mapping).length > 0;
  if (charts.length === 0 && indicators.length === 0 && !mapped) return null;
  return {
    ...(mapped ? { mapping } : {}),
    ...(indicators.length ? { indicators } : {}),
    name: text(raw.name, 40),
    fileId: text(raw.fileId, 64),
    fileName: text(raw.fileName, 255),
    selected: (Array.isArray(raw.selected) ? raw.selected : []).slice(0, 2000).map((s) => text(s, 500)),
    charts,
  };
}

/** Todos los tableros guardados: { [idDeAnálisis]: registro }. Ante cualquier error, vacío. */
export function readSaved(storage) {
  try {
    const parsed = JSON.parse(storage.getItem(STORAGE_KEY) || 'null');
    if (!parsed || parsed.version !== 1 || typeof parsed.analyses !== 'object') return {};
    const out = {};
    Object.entries(parsed.analyses).forEach(([id, raw]) => {
      const record = /^a\d+$/.test(id) ? cleanRecord(raw) : null;
      if (record) out[id] = record;
    });
    return out;
  } catch {
    return {};
  }
}

/** Guarda el tablero de un análisis. Sin gráficos (o con null) lo borra. */
export function writeSaved(storage, analysisId, record) {
  try {
    const analyses = readSaved(storage);
    const clean = cleanRecord(record);
    if (clean) analyses[analysisId] = clean;
    else delete analyses[analysisId];
    if (Object.keys(analyses).length === 0) storage.removeItem(STORAGE_KEY);
    else storage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, analyses }));
    return true;
  } catch {
    return false; // sin almacenamiento disponible la app sigue funcionando, solo no recuerda
  }
}

/** El almacenamiento del navegador, o null si no se puede usar. */
export function browserStorage() {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}
