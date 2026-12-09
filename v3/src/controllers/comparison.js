/**
 * v6 · Comparación entre análisis. Reglas puras: qué análisis pueden ser
 * fuente, qué hojas entran, qué columna de cada hoja se compara, cómo se arma
 * el pedido al servidor y cómo se escribe cada valor del resultado.
 *
 * Aquí no se calcula ningún agregado: cantidades, porcentajes, promedios,
 * medianas y sumas los devuelve el servidor.
 */
import { tabLabel } from './analysisTabs';
import { CHART_COLORS, fmtNum } from '../views/builder/palette';

export const MEASURES = [
  { id: 'count', label: 'Cantidad', hint: 'Cuántos registros hay en cada grupo.' },
  { id: 'pct', label: 'Porcentaje', hint: 'Qué parte de los registros de cada análisis cae en cada grupo.' },
  { id: 'mean', label: 'Promedio', hint: 'Promedio de una columna numérica en cada grupo.' },
  { id: 'median', label: 'Mediana', hint: 'Valor central de una columna numérica en cada grupo.' },
  { id: 'sum', label: 'Suma', hint: 'Suma de una columna numérica en cada grupo.' },
];

/** Promedio, mediana y suma necesitan además una columna numérica que medir. */
export const needsMeasuredColumn = (measure) => ['mean', 'median', 'sum'].includes(measure);

/** Color de cada análisis: el mismo en la leyenda, el gráfico y la tabla. */
export const seriesColor = (index) => CHART_COLORS[index % CHART_COLORS.length];

const SEP = '\u001f';
/** Clave de una hoja dentro de la comparación: cada par (análisis, hoja) es distinto. */
export const sheetKey = (sourceId, sheet) => `${sourceId}${SEP}${sheet}`;
/** El análisis y la hoja de una clave: { sourceId, sheet }. */
export function splitSheetKey(key) {
  const text = String(key ?? '');
  const at = text.indexOf(SEP);
  return at === -1 ? { sourceId: '', sheet: '' } : { sourceId: text.slice(0, at), sheet: text.slice(at + 1) };
}

const MAX_LABEL = 80;   // lo que acepta el servidor para el nombre de un análisis
const MAX_NAME = 200;   // y para el nombre de una variable

/**
 * Análisis que pueden ser fuente: los que tienen archivo cargado y al menos una
 * columna elegida. selections: { [id]: { fileId, fileName, groups: [{ sheet, columns: [{ name }] }] } }.
 * Devuelve [{ id, label, fileId, fileName, expired, sheets: [{ sheet_name, columns: [títulos] }] }].
 */
export function eligibleAnalyses(tabs = [], selections = {}) {
  // Dos análisis con el mismo nombre se distinguen con un número: «archivo (2)»
  const seen = {};
  const uniqueLabel = (tab) => {
    const base = tabLabel(tab);
    seen[base] = (seen[base] || 0) + 1;
    return seen[base] === 1 ? base : `${base} (${seen[base]})`;
  };
  return tabs.flatMap((tab) => {
    const selection = (selections || {})[tab.id];
    if (!tab.fileId || !selection) return [];
    const sheets = (selection.groups || [])
      .map((g) => ({ sheet_name: g.sheet, columns: (g.columns || []).map((c) => c.name) }))
      .filter((s) => s.columns.length > 0);
    if (sheets.length === 0) return [];
    return [{
      id: tab.id,
      label: uniqueLabel(tab),
      fileId: selection.fileId || tab.fileId,
      indicators: selection.indicators || [], // v6 · indicadores definidos en ese análisis
      fileName: selection.fileName || tab.fileName || '',
      expired: !!tab.expired,
      sheets,
    }];
  });
}

/** Fuentes marcadas al abrir la comparación: los análisis cuya sesión sigue viva. */
export function defaultSources(analyses = []) {
  return analyses.filter((a) => !a.expired).map((a) => a.id);
}

/**
 * Quita de las fuentes los análisis que ya no existen (se cerraron o se
 * quedaron sin archivo o sin columnas). Las demás fuentes no se tocan.
 *
 * before (opcional): los análisis que había justo antes. Con él solo salen las
 * fuentes que estaban y dejaron de estar; una fuente guardada que todavía no
 * volvió (por ejemplo, tras recargar la página) se conserva.
 */
export function dropMissingSources(sourceIds = [], analyses = [], before = null) {
  const alive = new Set(analyses.map((a) => a.id));
  const was = before ? new Set(before.map((a) => a.id)) : null;
  const gone = (id) => !alive.has(id) && (!was || was.has(id));
  return {
    kept: sourceIds.filter((id) => !gone(id)),
    removed: sourceIds.filter(gone),
  };
}

const chosen = (analyses, sourceIds) => analyses.filter((a) => sourceIds.includes(a.id));

/** Pedido de hojas y columnas de las fuentes elegidas (solo las columnas que cada análisis eligió). */
export function sourcesRequest(analyses = [], sourceIds = []) {
  return chosen(analyses, sourceIds).map((a) => ({
    id: a.id, file_id: a.fileId, sheets: a.sheets, ...(a.indicators?.length ? { indicators: a.indicators } : {}),
  }));
}

/** Una hoja entra por defecto, salvo que parezca un consolidado o resumen (contaría dos veces). */
export function isSheetIncluded(choice = {}, key, sheet) {
  return key in choice ? !!choice[key] : !sheet.is_possible_summary_sheet;
}

/** Deja fuera una hoja de una fuente (por ejemplo, la repetida en otro archivo). */
export function excludeSheet(choice = {}, sourceId, sheet) {
  return { ...choice, [sheetKey(sourceId, sheet)]: false };
}

/**
 * Motivo por el que una fuente elegida no se puede usar, por análisis:
 * { [id]: texto }. described: respuesta del servidor con las fuentes;
 * expiredFiles: { [id]: fileId } de las sesiones que el servidor dio por expiradas.
 */
export function sourceProblems(analyses = [], sourceIds = [], described = null, expiredFiles = {}) {
  const out = {};
  chosen(analyses, sourceIds).forEach((a) => {
    const info = (described?.sources || []).find((s) => s.id === a.id);
    if (a.expired || (info && info.active === false) || expiredFiles[a.id] === a.fileId) {
      out[a.id] = `La sesión de «${a.label}» expiró. Vuelve a cargar su archivo en su pestaña, o quítalo y elige otra fuente.`;
    } else if (info && (info.sheets || []).every((s) => (s.columns || []).length === 0)) {
      out[a.id] = `«${a.label}» no tiene columnas que se puedan comparar. Elige otras columnas en su Paso 2, o quítalo y elige otra fuente.`;
    }
  });
  return out;
}

/**
 * Hojas de las fuentes elegidas, una fila por análisis y hoja:
 * [{ key, sourceId, sourceLabel, sheet, rows, summary, included, columns: [{ name, kind, norm, unit }] }].
 */
export function sheetRows(analyses = [], sourceIds = [], described = null, choice = {}) {
  return chosen(analyses, sourceIds).flatMap((a) => {
    const info = (described?.sources || []).find((s) => s.id === a.id);
    if (!info || info.active === false) return [];
    return (info.sheets || []).filter((s) => (s.columns || []).length > 0).map((s) => {
      const key = sheetKey(a.id, s.sheet_name);
      return {
        key,
        sourceId: a.id,
        sourceLabel: a.label,
        sheet: s.sheet_name,
        rows: s.rows,
        summary: !!s.is_possible_summary_sheet,
        included: isSheetIncluded(choice, key, s),
        columns: s.columns,
      };
    });
  });
}

/** Las hojas que entran, con la forma que espera el emparejado de columnas (cada fila es una «hoja»). */
export function matchingSheets(rows = []) {
  return rows.filter((r) => r.included).map((r) => ({ sheet_name: r.key, columns: r.columns }));
}

/** En un texto, cambia la clave interna de cada hoja por «hoja» de «análisis». */
export function friendlyText(text, rows = []) {
  return rows.reduce(
    (out, r) => out.split(`«${r.key}»`).join(`«${r.sheet}» de «${r.sourceLabel}»`),
    String(text || '')
  );
}

/**
 * Qué columna de cada hoja entra. selection: { name, overrides: { clave: columna | '' } }.
 * Parte de la variable elegida (mismo título y tipo, o una asociación aceptada)
 * y aplica lo que el usuario cambió a mano; '' significa «no incluir esta hoja».
 * Solo devuelve columnas que existen en su hoja (y numéricas si onlyNumeric).
 */
export function resolveColumns(selection, variables = [], rows = [], { onlyNumeric = false } = {}) {
  const base = variables.find((v) => v.name === selection?.name)?.columns || {};
  const overrides = selection?.overrides || {};
  const out = {};
  rows.filter((r) => r.included).forEach((r) => {
    const wanted = r.key in overrides ? overrides[r.key] : base[r.key];
    const column = wanted && r.columns.find((c) => c.name === wanted && (!onlyNumeric || c.kind === 'num'));
    if (column) out[r.key] = column.name;
  });
  return out;
}

/**
 * ¿Está completa la configuración? Devuelve '' si se puede pedir la comparación,
 * o qué falta elegir. xColumns / yColumns: { clave de hoja: columna }.
 */
export function configProblem({ analyses = [], sourceIds = [], problems = {}, rows = [], xColumns = {}, yColumns = {}, measure = 'count' }) {
  const sources = chosen(analyses, sourceIds);
  if (sources.length < 2) return 'Elige al menos dos análisis en «1 · Fuentes y hojas».';
  const broken = sources.find((a) => problems[a.id]);
  if (broken) return problems[broken.id];
  const emptySource = sources.find((a) => !rows.some((r) => r.sourceId === a.id && r.included));
  if (emptySource) return `Marca al menos una hoja de «${emptySource.label}», o quítalo de las fuentes.`;
  if (Object.keys(xColumns).length === 0) return 'Elige qué variable comparar en «2 · Qué comparar».';
  const noVariable = sources.find((a) => !rows.some((r) => r.sourceId === a.id && xColumns[r.key]));
  if (noVariable) return `Indica en qué columna de «${noVariable.label}» está la variable a comparar (sección 2).`;
  if (needsMeasuredColumn(measure)) {
    const missing = rows.find((r) => xColumns[r.key] && !yColumns[r.key]);
    if (missing) {
      return `Elige la columna numérica a medir en la hoja «${missing.sheet}» de «${missing.sourceLabel}» (sección 3), o deja esa hoja fuera.`;
    }
  }
  return '';
}

/**
 * Pedido de comparación para el servidor. Solo viajan las hojas que tienen
 * columna asociada; las claves internas vuelven a ser nombres de hoja.
 */
export function compareRequest({ analyses = [], sourceIds = [], rows = [], xColumns = {}, yColumns = {}, measure = 'count', xName = '', yName = '' }) {
  const withY = needsMeasuredColumn(measure);
  return {
    measure,
    x_name: String(xName || '').slice(0, MAX_NAME),
    y_name: withY ? String(yName || '').slice(0, MAX_NAME) : '',
    sources: chosen(analyses, sourceIds).map((a) => {
      const used = rows.filter((r) => r.sourceId === a.id && r.included && xColumns[r.key]);
      return {
        id: a.id,
        file_id: a.fileId,
        ...(a.indicators?.length ? { indicators: a.indicators } : {}),
        label: a.label.slice(0, MAX_LABEL),
        sheets: used.map((r) => r.sheet),
        x: Object.fromEntries(used.map((r) => [r.sheet, xColumns[r.key]])),
        y: withY ? Object.fromEntries(used.filter((r) => yColumns[r.key]).map((r) => [r.sheet, yColumns[r.key]])) : {},
      };
    }),
  };
}

/** Avisos de hojas repetidas que siguen vigentes: las dos hojas entran en la comparación. */
export function activeRepeated(repeated = [], rows = []) {
  const row = (side) => rows.find((r) => r.sourceId === side.source && r.sheet === side.sheet && r.included);
  return repeated.flatMap((item) => {
    const a = row(item.a);
    const b = row(item.b);
    return a && b ? [{ a, b, overlap: item.overlap_pct }] : [];
  });
}

/**
 * Texto de un valor del resultado. «n/d» es dato no disponible (no es cero) y
 * «<3» es un grupo oculto por tener pocos registros.
 */
export function formatCell(value, flag, result = {}) {
  if (flag === 's') return '<3';
  if (flag === 'nd' || value === null || value === undefined) return 'n/d';
  const decimals = result.agg === 'count' && !result.pct ? 0 : 1;
  const number = fmtNum(value, decimals);
  if (result.pct) return `${number} %`;
  return result.unit ? `${number} ${result.unit}` : number;
}

/** Título del resultado: la medida y la variable, con sus unidades si se conocen. */
export function resultTitle(result) {
  const unit = result.unit && !result.pct ? ` (${result.unit})` : '';
  const xUnit = result.x_unit ? ` (${result.x_unit})` : '';
  return `${result.y_label}${unit} según ${result.x_label}${xUnit}`;
}

/** Tabla resumen: una fila por grupo y una columna por análisis, más los registros de cada uno. */
export function summaryTable(result) {
  return {
    columns: result.series.map((s) => s.name),
    rows: result.labels.map((label, i) => ({
      label,
      cells: result.series.map((s) => ({ flag: s.flags?.[i] || '', text: formatCell(s.values[i], s.flags?.[i] || '', result) })),
    })),
    totals: result.series.map((s) => fmtNum(s.total)),
    // registros que no entran por no tener dato en la variable (null si ninguna fuente tiene)
    noValue: result.series.some((s) => s.no_value > 0) ? result.series.map((s) => fmtNum(s.no_value || 0)) : null,
  };
}

/** Notas al pie del resultado: qué significan «n/d» y «<3», y qué quedó fuera del cálculo. */
export function resultNotes(result) {
  const flags = result.series.flatMap((s) => s.flags || []);
  const notes = [];
  if (flags.includes('nd')) {
    notes.push('«n/d» significa dato no disponible: ese análisis no tiene registros en ese grupo. No es un cero y por eso no se dibuja.');
  }
  if (flags.includes('s') || result.suppressed > 0) {
    notes.push(`«<3» son grupos con menos de ${result.min_group || 3} registros: se ocultan por privacidad y no se dibujan.`);
  }
  if (result.y_non_numeric > 0) {
    notes.push(
      result.y_non_numeric === 1
        ? '1 valor no numérico quedó fuera del cálculo.'
        : `${fmtNum(result.y_non_numeric)} valores no numéricos quedaron fuera del cálculo.`
    );
  }
  result.series.filter((s) => s.no_value > 0).forEach((s) => {
    notes.push(
      `«${s.name}»: ${s.no_value === 1 ? '1 registro no tiene' : `${fmtNum(s.no_value)} registros no tienen`} dato en «${result.x_label}» `
      + `y no ${s.no_value === 1 ? 'entra' : 'entran'} en la comparación. Por eso se analizan ${fmtNum(s.total)} de los ${fmtNum(s.rows)} registros de sus hojas.`
    );
  });
  if (result.hidden_x > 0) {
    notes.push(`Se muestran los grupos principales; ${fmtNum(result.hidden_x)} más no aparecen.`);
  }
  return notes;
}
