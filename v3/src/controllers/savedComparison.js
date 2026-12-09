import { tabLabel } from './analysisTabs';
import { MEASURES, splitSheetKey } from './comparison';

/**
 * v6 · La «Comparación» que no se pierde al recargar. Reglas puras.
 *
 * En el navegador se guarda únicamente CÓMO está armada la comparación: qué
 * análisis son fuente (y el nombre del archivo de cada uno, para reconocerlo al
 * volver), qué hojas entran, qué columna de cada hoja se compara, la medida y
 * el tipo de vista. Nunca filas, valores de celdas ni resultados:
 * al volver, todo se recalcula con los archivos cargados.
 *
 * Una comparación que usa una columna oculta por defecto (habilitada por el
 * usuario) no se guarda, igual que los gráficos de «Mi tablero».
 */

export const STORAGE_KEY = 'dashboard-medico.comparacion.v1';
const MAX_SOURCES = 6;       // los análisis que la app deja abrir a la vez
const MAX_SHEETS = 400;      // hojas (de todas las fuentes) con una decisión guardada
const MAX_ACCEPTED = 200;    // sugerencias aceptadas
const MAX_KEY = 300;         // «análisis + hoja»
const MAX_NAME = 200;        // nombre de una variable o de una columna

const text = (v, max = MAX_NAME) => (v === undefined || v === null ? '' : String(v).slice(0, max));
const isAnalysisId = (id) => typeof id === 'string' && /^a\d+$/.test(id);
const entries = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? Object.entries(value) : []);

/** ¿Es la clave de una hoja de un análisis? (las demás se descartan al leer) */
function validKey(key) {
  if (typeof key !== 'string' || key.length > MAX_KEY) return false;
  const { sourceId, sheet } = splitSheetKey(key);
  return isAnalysisId(sourceId) && sheet.length > 0;
}

/** { hoja: columna } solo con hojas válidas; permite '' («no incluir esta hoja») si allowEmpty. */
function cleanColumns(value, allowEmpty) {
  return Object.fromEntries(
    entries(value)
      .filter(([key, column]) => validKey(key) && typeof column === 'string' && (allowEmpty || column.length > 0))
      .slice(0, MAX_SHEETS)
      .map(([key, column]) => [key, text(column)])
  );
}

const cleanChoice = (value) => ({ name: text(value?.name), overrides: cleanColumns(value?.overrides, true) });

/**
 * Solo los campos de configuración, con sus límites; cualquier otro (resultados,
 * filas) se descarta. Lo guardado antes de que existiera `files` se sigue leyendo. Devuelve null si no es una configuración.
 */
export function sanitizeComparison(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.sources)) return null;
  return {
    sources: [...new Set(raw.sources.filter(isAnalysisId))].slice(0, MAX_SOURCES),
    // archivo con el que se armó cada fuente: { [id del análisis]: nombre del archivo }
    files: Object.fromEntries(
      entries(raw.files)
        .filter(([id, name]) => isAnalysisId(id) && raw.sources.includes(id) && typeof name === 'string' && name.length > 0)
        .slice(0, MAX_SOURCES)
        .map(([id, name]) => [id, text(name)])
    ),
    // hojas que el usuario marcó o desmarcó (incluye resúmenes y repetidas excluidas)
    sheets: Object.fromEntries(
      entries(raw.sheets).filter(([key]) => validKey(key)).slice(0, MAX_SHEETS).map(([key, included]) => [key, !!included])
    ),
    x: cleanChoice(raw.x),
    y: cleanChoice(raw.y),
    accepted: (Array.isArray(raw.accepted) ? raw.accepted : [])
      .map((a) => ({ name: text(a?.name), columns: cleanColumns(a?.columns, false) }))
      .filter((a) => a.name && Object.keys(a.columns).length > 0)
      .slice(0, MAX_ACCEPTED),
    measure: MEASURES.some((m) => m.id === raw.measure) ? raw.measure : 'count',
    chart: raw.chart === 'line' ? 'line' : 'bar',
  };
}

/** Lo guardado: { open, config } (open: la pestaña «Comparación» estaba abierta). Ante cualquier error, null. */
export function readSavedComparison(storage) {
  try {
    const parsed = JSON.parse(storage.getItem(STORAGE_KEY) || 'null');
    if (!parsed || parsed.version !== 1) return null;
    const config = sanitizeComparison(parsed.config);
    return config ? { open: !!parsed.open, config } : null;
  } catch {
    return null;
  }
}

/** Guarda la comparación. Sin configuración (o con null) borra lo guardado. */
export function writeSavedComparison(storage, record) {
  try {
    const config = sanitizeComparison(record?.config);
    if (!config) storage.removeItem(STORAGE_KEY);
    else storage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, open: !!record.open, config }));
    return true;
  } catch {
    return false; // sin almacenamiento disponible la app sigue funcionando, solo no recuerda
  }
}

/**
 * Qué se escribe en el navegador: nada (null) si no hay comparación armada o si
 * usa una columna oculta por defecto; en ese caso también se borra lo anterior.
 */
export function recordToSave({ config = null, usesProtected = false, open = false } = {}) {
  return config && !usesProtected ? { open: !!open, config } : null;
}

// --- Columnas ocultas por defecto ------------------------------------------ //

/**
 * Columnas que usa la comparación: las que entran ahora (xColumns / yColumns:
 * { clave de hoja: columna }) y las que el usuario asoció a mano o aceptó.
 * Devuelve [{ sourceId, sheet, column }].
 */
export function comparisonColumns(config, xColumns = {}, yColumns = {}) {
  const pairs = [
    ...Object.entries(xColumns || {}),
    ...Object.entries(yColumns || {}),
    ...entries(config?.x?.overrides),
    ...entries(config?.y?.overrides),
    ...(config?.accepted || []).flatMap((a) => entries(a.columns)),
  ];
  return pairs.filter(([, column]) => !!column).map(([key, column]) => ({ ...splitSheetKey(key), column }));
}

/**
 * ¿Usa alguna columna oculta por defecto que el usuario habilitó? Entonces no se guarda.
 * protectedBySource: { [id de análisis]: [«hoja::columna»] }.
 */
export function usesProtectedColumn(columns = [], protectedBySource = {}) {
  return columns.some((c) => ((protectedBySource || {})[c.sourceId] || []).includes(`${c.sheet}::${c.column}`));
}

/** Columnas protegidas de cada análisis, tal como las informa cada uno: { [id]: [«hoja::columna»] }. */
export function protectedBySource(selections = {}) {
  return Object.fromEntries(
    Object.entries(selections || {}).map(([id, s]) => [id, Array.isArray(s?.protectedIds) ? s.protectedIds : []])
  );
}

// --- Cada fuente se reconoce por su archivo ---------------------------------- //

/**
 * Una fuente es «el análisis X con el archivo F». Al volver a abrir la app, un
 * análisis solo ocupa el lugar de una fuente guardada si tiene ese mismo
 * archivo; si en su lugar hay otro archivo, la fuente sigue pendiente.
 *
 * state: { files: { [id]: nombre del archivo }, bound: [ids ya reconocidos en esta sesión] }.
 * Devuelve el mismo objeto si nada cambia.
 *  - Fuente sin archivo anotado, o con el mismo archivo: queda reconocida.
 *  - Fuente ya reconocida cuyo análisis cambia de archivo (el usuario cargó otro
 *    en esa pestaña): sigue siendo esa fuente, con el archivo nuevo.
 *  - Lo que deja de ser fuente se olvida.
 */
export function bindSources(state, sourceIds = [], analyses = []) {
  const files = {};
  const bound = [];
  sourceIds.forEach((id) => {
    const analysis = analyses.find((a) => a.id === id);
    const known = state?.files?.[id] || '';
    const wasBound = (state?.bound || []).includes(id);
    if (!analysis) {
      if (known) files[id] = known;
      if (wasBound) bound.push(id);
      return;
    }
    const current = analysis.fileName || '';
    if (wasBound || !known || known === current) {
      if (current || known) files[id] = current || known;
      bound.push(id);
    } else {
      files[id] = known; // hay otro archivo en su lugar: la fuente sigue pendiente
    }
  });
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  return same(files, state?.files || {}) && same(bound, state?.bound || []) ? state : { files, bound };
}

/** Análisis que pueden entrar: se quitan los que ocupan el lugar de una fuente pendiente con otro archivo. */
export function recognizedAnalyses(analyses = [], sourceIds = [], state = null) {
  const bound = new Set(state?.bound || []);
  return analyses.filter((a) => !sourceIds.includes(a.id) || bound.has(a.id) || !state?.files?.[a.id]);
}

/**
 * Qué hacer cuando hay fuentes guardadas que hoy no pueden entrar.
 * unavailable: salida de unavailableSources · ready: cuántas fuentes sí están.
 *  - Si alguna se está recuperando, se espera (problem).
 *  - Con dos o más fuentes disponibles se calcula con ellas y se avisa cuál falta (notice).
 *  - Con menos de dos no hay con qué comparar: se explica qué hacer (problem).
 */
export function pendingPlan(unavailable = [], ready = 0) {
  const loading = unavailable.find((u) => u.kind === 'loading');
  if (loading) return { problem: `espera a que termine de recuperarse «${loading.label}».`, notice: '' };
  if (unavailable.length === 0) return { problem: '', notice: '' };
  const names = unavailable.map((u) => `«${u.label}»`).join(', ');
  if (ready < 2) {
    const have = ready === 1 ? 'solo hay una fuente disponible' : 'no hay ninguna fuente disponible';
    return {
      problem: `hacen falta al menos dos fuentes y ${have}, porque ${unavailable.length === 1 ? 'falta' : 'faltan'} ${names}. ${unavailable[0].reason} También puedes marcar otro análisis en «1 · Fuentes y hojas».`,
      notice: '',
    };
  }
  return {
    problem: '',
    notice: unavailable.length === 1
      ? `Esta comparación se calculó sin ${names}, que estaba entre las fuentes y ahora no se puede usar. Los valores corresponden solo a las ${ready} fuentes disponibles. En «1 · Fuentes y hojas» está el motivo y cómo resolverlo.`
      : `Esta comparación se calculó sin ${names}, que estaban entre las fuentes y ahora no se pueden usar. Los valores corresponden solo a las ${ready} fuentes disponibles. En «1 · Fuentes y hojas» está el motivo de cada una y cómo resolverlo.`,
  };
}

// --- Fuentes guardadas que ahora no se pueden usar -------------------------- //

/**
 * Fuentes de la comparación que hoy no pueden entrar, con su motivo en lenguaje
 * simple: [{ id, label, kind, reason }]. Las demás fuentes no se tocan.
 *
 * analyses: los que sí pueden ser fuente · tabs: pestañas abiertas ·
 * selections: lo que informa cada análisis ({ fileId, groups, resuming }).
 * files: { [id]: nombre del archivo con el que se armó la fuente }; con él se
 *   nombra la fuente por su archivo y no por su posición.
 * kind: 'missing' (ya no está abierto) · 'loading' (se está recuperando) ·
 *       'expired' (sin archivo cargado: su sesión expiró) · 'no-columns' ·
 *       'other-file' (su pestaña tiene ahora otro archivo).
 */
export function unavailableSources(sourceIds = [], analyses = [], tabs = [], selections = {}, files = {}) {
  const usable = new Set(analyses.map((a) => a.id));
  return sourceIds.filter((id) => !usable.has(id)).map((id) => {
    const tab = tabs.find((t) => t.id === id);
    if (!tab) {
      const label = (files || {})[id] || `Análisis ${String(id).slice(1)}`;
      return {
        id, label, kind: 'missing',
        reason: `«${label}» ya no está abierto: se cerró o no tenía gráficos guardados en «Mi tablero» al recargar la página. Quítalo de la comparación; las demás fuentes siguen como estaban. Si quieres compararlo de nuevo, carga ese archivo en un análisis nuevo y márcalo como fuente.`,
      };
    }
    const label = tabLabel(tab);
    const selection = (selections || {})[id];
    const expected = (files || {})[id] || '';
    const current = selection?.fileName || tab.fileName || '';
    if (expected && current && current !== expected && tab.fileId && !tab.expired && !selection?.resuming) {
      return {
        id, label: expected, kind: 'other-file',
        reason: `Esta comparación se armó con el archivo «${expected}», y la pestaña «${label}» tiene ahora otro archivo. Carga «${expected}» en esa pestaña, o quítalo de la comparación para poder usar el archivo actual.`,
      };
    }
    if (!selection || selection.resuming) {
      return { id, label, kind: 'loading', reason: `Recuperando «${label}»…` };
    }
    if (!tab.fileId || tab.expired) {
      return {
        id, label, kind: 'expired',
        reason: `«${label}» ya no tiene su archivo cargado (su sesión expiró). Vuelve a cargar su archivo en su pestaña, o quítalo de la comparación.`,
      };
    }
    return {
      id, label, kind: 'no-columns',
      reason: `«${label}» todavía no tiene columnas elegidas. Elígelas en su Paso 2, o quítalo de la comparación.`,
    };
  });
}

/**
 * Quita una fuente de la comparación junto con todo lo que era solo suyo (sus
 * hojas y sus columnas asociadas). El resto de la configuración se conserva.
 */
export function removeSource(config, id) {
  const others = (map) => Object.fromEntries(entries(map).filter(([key]) => splitSheetKey(key).sourceId !== id));
  return {
    ...config,
    sources: (config.sources || []).filter((s) => s !== id),
    sheets: others(config.sheets),
    x: { name: config.x?.name || '', overrides: others(config.x?.overrides) },
    y: { name: config.y?.name || '', overrides: others(config.y?.overrides) },
    accepted: (config.accepted || [])
      .map((a) => ({ ...a, columns: others(a.columns) }))
      .filter((a) => Object.keys(a.columns).length > 0),
  };
}
