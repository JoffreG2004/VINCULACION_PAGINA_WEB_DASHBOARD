import { SHEET_FIELD } from './columnMatching';
import { HEALTH_NAMES, ROLE_BY_KEY, columnOfRole, guessRole, roleOf } from './columnMapping';

/**
 * v7 · Reglas de la matriz X / Y (Filas, Columnas y Valores), sin pantalla.
 *
 * Como en Power BI, cada campo tiene un lugar natural:
 *   - lo que describe a la persona (edad, sexo, lugar, fecha) va en Filas;
 *   - las mediciones (presión, glicemia, peso) van en Columnas;
 *   - Valores es un conteo o la operación sobre un NÚMERO: un texto no entra.
 */

export const WELL_LABEL = { x: 'Filas', series: 'Columnas', y: 'Valores' };
/** Formas de ver los números de la matriz. */
export const SHARES = [['', 'Cantidad'], ['row', '% de la fila'], ['col', '% de la columna'], ['all', '% del total']];

/** 'describe' (a la persona) · 'measure' (medición) · 'level' (rango de salud o indicador). */
export function fieldKind(column, sheet, mapping) {
  if (!column) return null;
  if (HEALTH_NAMES.includes(column.name)) return 'level';
  const role = roleOf(column.name, sheet, mapping) || guessRole(column)?.role;
  if (role && ROLE_BY_KEY[role]) return ROLE_BY_KEY[role].describe || role === 'comida' ? 'describe' : 'measure';
  if (column.indicator) return column.inferred_type === 'numeric' ? 'measure' : 'level';
  return column.inferred_type === 'numeric' ? 'measure' : 'describe';
}

export const KIND_TEXT = { describe: 'describe a la persona', measure: 'es una medición', level: 'es un rango' };

/**
 * Poner un campo en un lugar. Devuelve { patch, message, fix }:
 *   patch:   cambio para el gráfico, o null si no se permite;
 *   message: qué pasó o por qué no se puede;
 *   fix:     lugar correcto que se ofrece con un botón ('x' | 'series'), si no se pudo.
 */
export function placeField(config, well, column, kind) {
  if (!column) return { patch: null, message: '' };
  const name = column.name;
  if (well === 'y') {
    if (column.inferred_type !== 'numeric') {
      const fix = kind === 'describe' ? 'x' : 'series';
      return {
        patch: null, fix,
        message: `«${name}» no es un número, por eso no se puede promediar ni sumar. Va en ${WELL_LABEL[fix]}.`,
      };
    }
    if (name === config.x || name === config.series) {
      return { patch: null, message: `«${name}» ya está en ${WELL_LABEL[name === config.x ? 'x' : 'series']}. Medirlo contra sí mismo siempre da lo mismo.` };
    }
    return { patch: { y: name, agg: 'mean' }, message: `Valores muestra el promedio de «${name}».` };
  }
  const other = well === 'x' ? 'series' : 'x';
  if (config[well] === name) return { patch: null, message: `«${name}» ya está en ${WELL_LABEL[well]}.` };
  if (config[other] === name) {
    // ya estaba en el otro lado: se intercambian (el mismo campo no puede ir en los dos)
    if (!config[well]) {
      return { patch: null, message: `«${name}» ya está en ${WELL_LABEL[other]}. Pon otro campo en ${WELL_LABEL[well]}.` };
    }
    return { patch: { x: config.series, series: config.x }, message: 'Se intercambiaron Filas y Columnas.' };
  }
  return { patch: { [well]: name }, message: `«${name}» quedó en ${WELL_LABEL[well]}.` };
}

/** Lugar natural de un campo al pulsarlo en la lista. */
export function naturalWell(config, kind) {
  if (kind === 'describe') return 'x';
  if (kind === 'measure') return 'series';
  return config.series ? 'x' : 'series';
}

/** Aviso cuando los campos están al revés (la medición en Filas y la descripción en Columnas). */
export function orientationAdvice(config, kindX, kindSeries) {
  if (!config?.x || !config?.series || kindX === 'describe' || kindSeries !== 'describe') return '';
  return `Están al revés: «${config.series}» ${KIND_TEXT.describe} y va en Filas; «${config.x}» ${KIND_TEXT[kindX]} y va en Columnas.`;
}

/** Campos con que se abre la matriz la primera vez. */
export function defaultMatrix(columns, sheet, mapping) {
  const kindOf = (c) => fieldKind(c, sheet, mapping);
  const pick = (role) => columnOfRole(role, sheet, mapping, columns)
    || columns.find((c) => guessRole(c)?.role === role)?.name || '';
  const x = pick('edad') || pick('sexo') || columns.find((c) => kindOf(c) === 'describe' && c.name !== SHEET_FIELD)?.name || columns[0]?.name || '';
  const series = [pick('diastolica'), pick('sistolica'), pick('glicemia'),
    columns.find((c) => kindOf(c) === 'measure' && c.name !== x)?.name,
    columns.find((c) => c.name !== x)?.name].find((n) => n && n !== x) || '';
  return { x, series, y: 'count' };
}

/** La misma matriz en otra hoja: cada campo se busca por lo que es, aunque allí tenga otro título. */
export function matrixInSheet(config, columns, sheet, mapping) {
  const translate = (name) => {
    const role = name && roleOf(name, config.sheet_name, mapping);
    return (role && columnOfRole(role, sheet, mapping, columns)) || (columns.some((c) => c.name === name) ? name : '');
  };
  const x = translate(config.x);
  const series = translate(config.series);
  if (!x || !series || x === series) return defaultMatrix(columns, sheet, mapping);
  const y = config.y === 'count' ? 'count' : translate(config.y) || 'count';
  return { x, series, y };
}

/** Qué significa el número de cada celda, con un ejemplo de lo que se ve. `show` da formato a los valores. */
export function matrixReading(result, share, show) {
  const view = matrixView(result, share);
  const what = { row: 'el porcentaje dentro de su fila', col: 'el porcentaje dentro de su columna', all: 'el porcentaje del total' }[view.share]
    || (result.agg === 'count' ? 'cuántos registros hay' : `${{ mean: 'el promedio', sum: 'la suma', median: 'la mediana', min: 'el mínimo', max: 'el máximo' }[result.agg]} de «${result.y_label.replace(/^.*? de /, '')}»`);
  const flags = new Set(view.cells.flat().map((c) => c.flag));
  let best = null;
  view.cells.forEach((col, j) => col.forEach((c, i) => {
    if (c.value !== null && (!best || c.value > best.value)) best = { value: c.value, i, j };
  }));
  return {
    how: `Cada fila es un grupo de «${result.x_label}» y cada columna un grupo de «${result.series_label}». El número de la celda es ${what}.`,
    example: best ? `Por ejemplo, donde se cruzan «${result.labels[best.i]}» y «${result.series[best.j].name}» sale ${show(best.value, view)}, el valor más alto.` : '',
    marks: [flags.has('s') && '«<3»: hay menos de 3 personas y se oculta por privacidad.', flags.has('nd') && '«–»: no hay datos.'].filter(Boolean).join(' '),
  };
}

/** Totales y porcentajes con lo que está a la vista. `partial`: hay celdas ocultas detrás. */
export function matrixView(result, share = '') {
  const additive = result.agg === 'count' || result.agg === 'sum';
  const rows = result.labels.length;
  const cells = result.series.map((s) => result.labels.map((_, i) => {
    const raw = s.values[i] ?? null;
    const flag = s.flags?.[i] || (raw === null ? 's' : '');
    return { raw: flag ? null : raw, flag };
  }));
  const sum = (list) => list.reduce((a, c) => a + (c.raw || 0), 0);
  const hidden = (list) => list.some((c) => c.flag === 's');
  const rowCells = (i) => cells.map((col) => col[i]);
  const rowTotals = Array.from({ length: rows }, (_, i) => ({ value: sum(rowCells(i)), partial: hidden(rowCells(i)) }));
  const colTotals = cells.map((col) => ({ value: sum(col), partial: hidden(col) }));
  const total = { value: rowTotals.reduce((a, r) => a + r.value, 0), partial: rowTotals.some((r) => r.partial) };
  const active = additive ? share || '' : '';
  const base = (i, j) => ({ row: rowTotals[i].value, col: colTotals[j].value, all: total.value })[active];
  const shown = cells.map((col, j) => col.map((c, i) => {
    if (c.raw === null || !active) return { ...c, value: c.raw };
    const b = base(i, j);
    return { ...c, value: b ? (c.raw / b) * 100 : 0 };
  }));
  return { cells: shown, rowTotals, colTotals, total, additive, share: active };
}

/** Escala de color compartida: [mínimo, máximo] de lo que se ve. */
export function colorRange(views) {
  const values = views.flatMap((v) => v.cells.flat()).map((c) => c.value).filter((v) => v !== null && v !== undefined);
  if (!values.length) return [0, 1];
  const additive = views.every((v) => v.additive);
  return [additive ? 0 : Math.min(...values), Math.max(...values)];
}

/**
 * Filtros que reproducen una celda. null si no se puede
 * (por ejemplo «Otros», que junta varios valores).
 */
export function cellFilters(result, i, j, colsByName) {
  const side = (name, label, bounds) => {
    const col = colsByName[name];
    if (!col) return null;
    if (col.inferred_type === 'categorical') {
      return label !== 'Otros' && (col.values || []).includes(label) ? [{ col: name, op: 'in', values: [label], value: '', value2: '' }] : null;
    }
    if (!bounds) return null;
    const upper = col.inferred_type === 'date' ? 'lte' : 'lt';
    return [['gte', bounds.from], [upper, bounds.to]].filter(([, v]) => v !== null && v !== undefined)
      .map(([op, v]) => ({ col: name, op, values: [], value: String(v), value2: '' }));
  };
  const a = side(result.x_label, result.labels[i], result.x_bounds?.[i]);
  if (!result.series_label) return a; // barras, líneas o pastel sin dividir
  const b = side(result.series_label, result.series[j]?.name, result.series_bounds?.[j]);
  return a && b ? [...a, ...b] : null;
}

/** Acomoda el resultado de un panel a las mismas filas y columnas que la matriz principal. */
export function alignTo(main, panel) {
  const labels = panel?.labels || [];
  const series = panel?.series || [];
  const additive = main.agg === 'count' || main.agg === 'sum';
  // si algún lado agrupa en «Otros» o recorta filas, lo que falta no se puede dar por cero
  const exact = additive && !main.hidden_x && !panel?.hidden_x && ![...main.series, ...series].some((s) => s.name === 'Otros');
  const rowAt = Object.fromEntries(labels.map((l, i) => [l, i]));
  const bySeries = Object.fromEntries(series.map((s) => [s.name, s]));
  return {
    ...main,
    total: panel?.total ?? 0,
    series: main.series.map((s) => {
      const own = bySeries[s.name];
      const values = [];
      const flags = [];
      main.labels.forEach((l) => {
        const i = rowAt[l];
        if (own && i !== undefined) {
          values.push(own.values[i]);
          flags.push(own.flags?.[i] || '');
        } else {
          values.push(exact ? 0 : null);
          flags.push(exact ? '' : 'nd');
        }
      });
      return { name: s.name, values, flags };
    }),
  };
}

/** Campos por los que se puede repetir el gráfico: categorías con dos grupos o más que no estén ya en uso. */
export function comparable({ columns, config }) {
  return columns.filter((c) => c.inferred_type === 'categorical' && (c.values || []).length >= 2
    && c.name !== config.x && (config.chart === 'donut' || c.name !== config.series));
}
