import { BMI_NAME, ROLES } from '../config/healthRanges';
import { UNION_SHEET, isUnion } from './columnMatching';
import { rootSources } from './indicators';
import { HEALTH_NAMES, ROLE_BY_KEY, columnOfRole, guessRole, normTitle, roleOf } from './columnMapping';
import { fieldKind, matrixView } from './matrix';

/**
 * v7 · Qué tiene sentido en cada gráfico (Pastel, Barras, Líneas y Matriz). Reglas puras.
 *
 *   - Pastel: partes de un total. Sirve para contar o sumar; un promedio no se reparte en partes.
 *   - Líneas: unen puntos seguidos, así que el eje X necesita un orden (fecha, número o rangos).
 *   - Sumar edades, presiones o glicemias no dice nada: solo promedio, mediana, mínimo o máximo.
 *   - Medir un campo contra sí mismo siempre da lo mismo.
 *   - En un eje hay una sola medida, con su unidad.
 *
 * Nada se bloquea en silencio: cada regla devuelve el motivo y un arreglo.
 */

export const CHART_WELLS = {
  donut: { x: 'Partes', y: 'Valores' },
  bar: { x: 'Eje X', y: 'Valor Y', series: 'Dividir por' },
  line: { x: 'Eje X', y: 'Valor Y', series: 'Una línea por' },
  heatmap: { x: 'Filas', series: 'Columnas', y: 'Valores' },
};
export const CHART_NAME = { donut: 'Gráfica Pastel', bar: 'Gráfica de Barras', line: 'Líneas', heatmap: 'Matriz X / Y' };
/** Más partes que estas no se distinguen en un pastel. */
export const MAX_SLICES = 8;
/** Títulos de números que nunca se suman entre personas, aunque no estén mapeados. */
const NOT_ADDITIVE = /frecuencia|saturacion|temperatura|colesterol|triglicerid|hemoglobina|creatinina|pulso|indice|promedio|porcentaje|puntaje|puntuacion|tasa|presion|tension|\bano\b|cintura|perimetro/;

const roleFor = (column, sheet, mapping) => roleOf(column.name, sheet, mapping) || guessRole(column)?.role || null;

/** ¿Los grupos de esta columna siguen un orden? (fechas, números y rangos como «Óptima… Grado 3») */
export function isOrdered(column) {
  if (!column) return false;
  if (column.inferred_type === 'date' || column.inferred_type === 'numeric') return true;
  return HEALTH_NAMES.includes(column.name) || (!!column.indicator && (column.values || []).length >= 3);
}

/** ¿Tiene sentido sumar esta columna? Las mediciones de una persona y las razones no se suman. */
export function canSum(column, sheet, mapping) {
  if (!column || column.inferred_type !== 'numeric' || column.indicator) return false;
  return !roleFor(column, sheet, mapping) && !NOT_ADDITIVE.test(normTitle(column.name));
}

/** Operaciones válidas para una columna en un gráfico. */
export function aggsFor(chart, column, sheet, mapping) {
  const sum = canSum(column, sheet, mapping) ? ['sum'] : [];
  return chart === 'donut' ? sum : ['mean', 'median', 'min', 'max', ...sum];
}

/** ¿El usuario mapeó esta hoja? Sin eso no se da por hecho qué es cada columna. */
const inMapping = (sheet, mapping = {}) => !!mapping?.[sheet] || (sheet === UNION_SHEET && Object.keys(mapping || {}).length > 0);

/** Unidad confirmada por el usuario al mapear ('' si no se sabe). */
export function unitOf(name, sheet, mapping) {
  if (!inMapping(sheet, mapping)) return '';
  return name === BMI_NAME ? ROLE_BY_KEY.imc.unit : ROLE_BY_KEY[roleOf(name, sheet, mapping)]?.unit || '';
}

/** Valores posibles de las columnas mapeadas en esta hoja: { columna: [mínimo, máximo] }. */
export function limitsFor(sheet, mapping = {}, columns = []) {
  if (!inMapping(sheet, mapping)) return {};
  const bmi = columns.some((c) => c.name === BMI_NAME) ? { [BMI_NAME]: ROLE_BY_KEY.imc.range } : {};
  return { ...bmi, ...Object.fromEntries(ROLES.filter((r) => r.range)
    .map((r) => [columnOfRole(r.key, sheet, mapping, columns), r])
    .filter(([name, r]) => name && roleOf(name, sheet, mapping) === r.key)
    .map(([name, r]) => [name, r.range])) };
}

/**
 * Deja un gráfico coherente. Devuelve { patch, notes }:
 *   patch: lo que hay que cambiar (vacío si ya está bien);
 *   notes: por qué, solo para lo que el usuario notaría.
 */
export function settle(config, chart, columns, { sheet = '', mapping = {} } = {}) {
  const byName = Object.fromEntries(columns.map((c) => [c.name, c]));
  const next = { ...config, chart };
  const notes = [];
  const ordered = columns.filter(isOrdered);

  if (!byName[next.x]) next.x = columns[0]?.name || '';
  if (next.series && !byName[next.series]) next.series = '';

  if (chart === 'line' && !isOrdered(byName[next.x])) {
    const age = columnOfRole('edad', sheet, mapping, columns) || columns.find((c) => guessRole(c)?.role === 'edad')?.name;
    const better = columns.find((c) => c.inferred_type === 'date')?.name || age || ordered.find((c) => c.name !== next.y)?.name;
    if (better) {
      notes.push(`Una línea necesita un eje con orden (fecha, edad o rangos). «${next.x}» no lo tiene, por eso se usa «${better}».`);
      if (!next.series || next.series === better) next.series = next.x;
      next.x = better;
    }
  }
  if (chart === 'donut') next.series = '';
  if (next.series === next.x) next.series = '';

  if (next.y !== 'count') {
    const y = byName[next.y];
    const aggs = y?.inferred_type === 'numeric' ? aggsFor(chart, y, sheet, mapping) : [];
    if (next.y === next.x || next.y === next.series) {
      notes.push(`Medir «${next.y}» contra sí mismo siempre da lo mismo: se muestra la cantidad de registros.`);
      next.y = 'count';
    } else if (aggs.length === 0) {
      if (y && chart === 'donut') notes.push(`Un pastel reparte un total en partes, y «${next.y}» no se puede repartir: se muestra la cantidad de registros.`);
      next.y = 'count';
    } else if (!aggs.includes(next.agg)) {
      if (next.agg === 'sum') notes.push(`Sumar «${next.y}» de varias personas no tiene sentido: se muestra el promedio.`);
      next.agg = aggs[0];
    }
  }
  const additive = next.y === 'count' || next.agg === 'sum';
  if (!additive || chart === 'heatmap' || chart === 'donut') next.pct = false; // el pastel ya muestra los porcentajes
  if (chart !== 'heatmap' && (!additive || !next.series || next.share === 'all')) next.share = '';
  if (next.share) next.pct = false;
  // «Top» y «de mayor a menor» romperían la secuencia de una línea, de las edades o de los rangos
  if (chart === 'line' || chart === 'heatmap' || chart === 'donut' || isOrdered(byName[next.x])) {
    next.top = 0;
    if (chart !== 'donut' || isOrdered(byName[next.x])) next.order = '';
  }
  const patch = Object.fromEntries(Object.entries(next).filter(([k, v]) => (config[k] ?? '') !== (v ?? '')));
  return { patch, notes };
}

/**
 * Poner un campo en un lugar del gráfico. Devuelve { patch, message, fix, go }:
 *   fix: lugar donde sí va · go: { chart, patch } si hay otro gráfico que lo muestra bien.
 */
export function placeInChart(config, chart, well, column, ctx = {}) {
  if (!column) return { patch: null, message: '' };
  const name = column.name;
  const label = CHART_WELLS[chart];
  const kind = fieldKind(column, ctx.sheet, ctx.mapping);
  if (well === 'y') {
    const fix = chart === 'line' && !isOrdered(column) ? 'series' : 'x';
    if (column.inferred_type !== 'numeric') {
      return { patch: null, fix, message: `«${name}» no es un número, por eso no se puede medir. Va en ${label[fix]}.` };
    }
    const aggs = aggsFor(chart, column, ctx.sheet, ctx.mapping);
    if (aggs.length === 0) {
      return {
        patch: null, go: { chart: 'bar', patch: { y: name, agg: 'mean' } },
        message: `Un pastel reparte un total en partes, y el promedio de «${name}» no se puede repartir. Las barras sí lo muestran bien.`,
      };
    }
    if (name === config.x || name === config.series) {
      return { patch: null, message: `«${name}» ya está en ${label[name === config.x ? 'x' : 'series']}. Medirlo contra sí mismo siempre da lo mismo.` };
    }
    return { patch: { y: name, agg: aggs[0] }, message: `${label.y} muestra ${aggs[0] === 'sum' ? 'la suma' : 'el promedio'} de «${name}».` };
  }
  if (well === 'x' && chart === 'line' && !isOrdered(column)) {
    return {
      patch: null, fix: 'series', go: { chart: 'bar', patch: { x: name } },
      message: `«${name}» no tiene un orden, y una línea haría parecer que un grupo lleva al otro. Ponlo en «${label.series}» o usa barras.`,
    };
  }
  if (config[well] === name) return { patch: null, message: `«${name}» ya está en ${label[well]}.` };
  const other = well === 'x' ? 'series' : 'x';
  let patch = { [well]: name };
  if (config[other] === name) {
    if (!config[well]) return { patch: null, message: `«${name}» ya está en ${label[other]}.` };
    patch = { x: config.series, series: config.x };
  }
  const fixed = settle({ ...config, ...patch }, chart, ctx.columns || [column], ctx);
  if (patch.series && chart === 'line' && fixed.patch.x) {
    return { patch: null, message: `«${patch.x}» no tiene un orden y no puede ir en ${label.x}.` };
  }
  return {
    patch: { ...patch, ...fixed.patch },
    message: [`«${name}» quedó en ${label[well]}.`, ...fixed.notes].join(' '),
    kind,
  };
}

/** Lugar natural de un campo al pulsarlo, según el gráfico. */
export function chartWell(chart, config, column, kind) {
  if (chart === 'donut') return 'x';
  if (kind === 'measure') return 'y';
  if (chart === 'line') return isOrdered(column) ? 'x' : 'series';
  return kind === 'level' ? 'series' : 'x';
}

/** Aviso (no bloquea) cuando dos campos salen del mismo dato: el resultado es obvio, no un hallazgo. */
export function tautology(config, indicators = []) {
  const used = [...new Set([config.x, config.chart === 'donut' ? '' : config.series, config.y === 'count' ? '' : config.y].filter(Boolean))];
  const sheet = isUnion(config) ? null : config.sheet_name;
  const defs = Object.fromEntries(indicators.map((d) => [d.name, d]));
  const roots = (name) => (defs[name] ? rootSources(defs[name], indicators, sheet) : [name]);
  for (let i = 0; i < used.length; i += 1) {
    for (let j = i + 1; j < used.length; j += 1) {
      const shared = roots(used[i]).find((r) => roots(used[j]).includes(r));
      if (shared) return `«${used[i]}» y «${used[j]}» salen del mismo dato («${shared}»): siempre van a aparecer relacionados, no es un hallazgo.`;
    }
  }
  return '';
}

/** Aviso cuando los campos están al revés: se mide lo que describe a la persona y se agrupa por la medición. */
export function swapAdvice(config, chart, kindX, kindY) {
  if (chart === 'donut' || chart === 'heatmap' || config.y === 'count' || kindY !== 'describe' || kindX !== 'measure') return '';
  return `Están al revés: «${config.y}» describe a la persona y va en Eje X; «${config.x}» es una medición y va en Valor Y.`;
}

/**
 * Pasar a otro tipo de gráfico con los mismos campos. La matriz cruza dos campos contando;
 * en barras y líneas ese mismo cruce se lee mejor como el promedio de la medición.
 */
export function convertChart(config, chart, columns, ctx = {}) {
  const next = { ...config };
  const series = columns.find((c) => c.name === config.series);
  if (config.chart === 'heatmap' && (chart === 'bar' || chart === 'line') && config.y === 'count'
    && series && fieldKind(series, ctx.sheet, ctx.mapping) === 'measure' && series.inferred_type === 'numeric') {
    Object.assign(next, { y: series.name, agg: 'mean', series: '', share: '' });
  }
  if (chart === 'heatmap' && config.chart !== 'heatmap' && !config.series && config.y !== 'count') {
    Object.assign(next, { series: config.y, y: 'count' });
  }
  const { patch, notes } = settle(next, chart, columns, ctx);
  const full = { ...next, ...patch };
  return { patch: Object.fromEntries(Object.entries(full).filter(([k, v]) => config[k] !== v)), notes };
}

/** Formas de ver un conteo. Dividido por otro campo, el % dentro de cada grupo permite comparar grupos de distinto tamaño. */
export function sharesFor(config) {
  if (config.chart === 'donut') return [];
  const base = [['', 'Cantidad'], ['all', '% del total']];
  return config.series ? [...base, ['row', `% dentro de cada ${config.x}`], ['col', `% dentro de cada ${config.series}`]] : base;
}

/**
 * Resultado con el porcentaje dentro de cada grupo ('row': cada valor del eje X suma 100;
 * 'col': cada color suma 100). Se calcula con lo visible, igual que en la matriz. Si de un grupo
 * queda a la vista una sola parte porque las demás están ocultas, no hay porcentaje: sería un 100 % falso.
 */
export function sharedResult(result, share) {
  if (!result?.labels?.length || !['row', 'col'].includes(share) || result.series.length < 2) return result;
  const view = matrixView(result, share);
  if (!view.share) return result;
  const group = (i, j) => (share === 'row' ? view.cells.map((col) => col[i]) : view.cells[j]);
  const few = (i, j) => group(i, j).some((c) => c.flag === 's') && group(i, j).filter((c) => c.raw).length < 2;
  return {
    ...result, pct: true, share,
    y_label: `% dentro de cada ${share === 'row' ? result.x_label : result.series_label}`,
    partial: view.total.partial,
    series: result.series.map((s, j) => ({
      ...s,
      values: view.cells[j].map((c, i) => (c.value === null || few(i, j) ? null : Math.round(c.value * 10) / 10)),
      flags: view.cells[j].map((c, i) => (c.flag || (few(i, j) ? 'few' : ''))),
    })),
  };
}

/**
 * Escala del eje Y: { domain, note }.
 * Las barras siempre parten de cero (su largo es el valor). En una línea de promedios el cero
 * no existe en la vida real (nadie tiene presión 0): se acerca, se avisa y nunca menos del 20 % del valor.
 */
export function yScale(type, result) {
  if (result.share) return { domain: [0, 100], note: '' };
  const values = result.series.flatMap((s) => s.values).filter((v) => v !== null && v !== undefined);
  const additive = result.agg === 'count' || result.agg === 'sum';
  if (!values.length || type !== 'line' || additive) return { domain: [0, 'auto'], note: '' };
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  if (lo < 0) return { domain: ['auto', 'auto'], note: '' };
  const span = Math.max(hi - lo, hi * 0.2);
  const mid = (hi + lo) / 2;
  lo = mid - span * 0.6;
  hi = mid + span * 0.6;
  const step = 10 ** Math.floor(Math.log10(span || 1)) / (span / 10 ** Math.floor(Math.log10(span || 1)) < 3 ? 2 : 1);
  const from = Math.max(0, Math.floor(lo / step) * step);
  const to = Math.ceil(hi / step) * step;
  const n = (v) => v.toLocaleString('es-EC', { maximumFractionDigits: 2 });
  return { domain: [from, to], note: from > 0 ? `El eje empieza en ${n(from)}, no en cero, para que se vea el cambio.` : '' };
}

/** Nombre de un eje con su unidad: «Promedio de Presión diastólica (mmHg)». */
export const withUnit = (label, unit) => (unit && !label.toLowerCase().includes(unit.toLowerCase()) ? `${label} (${unit})` : label);

const ARTICLE = { mean: 'el', min: 'el', max: 'el', median: 'la', sum: 'la', count: 'la' };

/**
 * Cómo se lee el gráfico, en palabras y con un ejemplo de los mismos datos.
 * show(v): el número como se ve en el gráfico. Devuelve { how, example }.
 */
export function readingText(type, result, units = null, show = String) {
  if (!result?.labels?.length) return { how: '', example: '' };
  const label = result.y_label.charAt(0).toLowerCase() + result.y_label.slice(1);
  const article = result.share || result.pct ? 'el' : ARTICLE[result.agg] || 'el';
  const measure = withUnit(`${article} ${label}`, result.pct ? '' : units?.y);
  const many = result.series.length > 1;
  const x = `«${result.x_label}»`;
  let how;
  if (type === 'donut') {
    how = `El círculo completo es el total. Cada parte es un grupo de ${x}: mientras más grande, ${result.agg === 'count' ? 'más registros tiene' : 'mayor es su suma'}.`;
  } else if (type === 'line') {
    how = `De izquierda a derecha (eje X) avanza ${x}. La altura de cada punto (eje Y) es ${measure}.`;
  } else {
    how = `Abajo (eje X) están los grupos de ${x}. La altura de cada barra (eje Y) es ${measure}.`;
  }
  if (many && type !== 'donut') how += ` Cada color es un grupo de «${result.series_label}».`;
  // el ejemplo usa el valor más alto que está a la vista
  let best = null;
  result.series.forEach((s, j) => s.values.forEach((v, i) => {
    if (v !== null && v !== undefined && s.name !== 'Otros' && result.labels[i] !== 'Otros' && (best === null || v > best.v)) best = { v, i, j };
  }));
  if (!best) return { how, example: '' };
  const group = `«${result.labels[best.i]}»${many && type !== 'donut' ? ` y «${result.series[best.j].name}»` : ''}`;
  const unit = result.pct ? '' : result.agg === 'count' ? ' registros' : units?.y ? ` ${units.y}` : '';
  return { how, example: `Por ejemplo, en ${group} ${type === 'donut' ? 'hay' : `${article} ${label} es`} ${show(best.v)}${unit}.` };
}

/** Escala común para varios gráficos comparados: el mismo máximo (y mínimo) en todos. */
export function sharedScale(type, results) {
  const list = results.filter((r) => r?.series);
  if (!list.length) return { domain: [0, 'auto'], note: '' };
  const scale = yScale(type, { ...list[0], series: list.flatMap((r) => r.series) });
  if (scale.domain[1] !== 'auto') return scale;
  const max = Math.max(0, ...list.flatMap((r) => r.series).flatMap((x) => x.values).filter((v) => v !== null && v !== undefined));
  if (scale.domain[0] !== 0 || max === 0) return { ...scale, domain: [scale.domain[0], max === 0 ? 1 : 'auto'] };
  const unit = 10 ** Math.floor(Math.log10(max));
  const top = [1, 1.5, 2, 3, 4, 5, 6, 8, 10].map((k) => k * unit).find((k) => k >= max);
  return { ...scale, domain: [0, top] };
}

/** ¿Las partes siguen un orden? Los rangos traen sus límites desde el servidor. */
export const isSlicedInOrder = (result) => !!result.x_bounds;

/** Pocas partes se entienden: las más pequeñas se juntan en una sola. Los rangos con orden no se tocan. */
export function slices(rows, ordered) {
  if (ordered || rows.length <= MAX_SLICES) return rows;
  const sorted = [...rows].sort((a, b) => b.value - a.value);
  const rest = sorted.slice(MAX_SLICES - 1);
  return [...sorted.slice(0, MAX_SLICES - 1), { name: `Otros (${rest.length} grupos)`, value: rest.reduce((a, r) => a + r.value, 0), grouped: true }];
}

/** Los mismos campos en otra hoja, buscados por lo que son aunque allí tengan otro título. */
export function chartInSheet(config, columns, sheet, mapping) {
  const translate = (name) => {
    const role = name && roleOf(name, config.sheet_name, mapping);
    return (role && columnOfRole(role, sheet, mapping, columns)) || (columns.some((c) => c.name === name) ? name : '');
  };
  const next = { ...config, x: translate(config.x), series: translate(config.series), y: config.y === 'count' ? 'count' : translate(config.y) || 'count' };
  if (!next.x) next.x = (columns.find((c) => fieldKind(c, sheet, mapping) === 'describe') || columns[0])?.name || '';
  const { patch } = settle(next, config.chart, columns, { sheet, mapping });
  return { x: next.x, series: next.series, y: next.y, ...patch };
}
