import { AGE_GROUPS, BMI_NAME, FASTED, FASTING_COLUMN, GLUCOSE, HIGH_PRESSURE, NUTRITION, PRESSURE, ROLES } from '../config/healthRanges';
import { SHEET_FIELD, UNION_SHEET } from './columnMatching';
import { aliasesOf, columnOfRole } from './columnMapping';
import { limitsFor } from './chartRules';

/**
 * v7 · ¿Qué grupos (edad, ubicación, sexo, presión) tienen más indicio de
 * diabetes? Reglas puras, sin pantalla. Los cortes están en healthRanges.js.
 *
 * El porcentaje es: personas del grupo con el indicio ÷ personas del grupo con
 * el dato. Los grupos con menos de 3 casos llegan ocultos del servidor.
 */

/** Con menos personas que estas, un porcentaje cambia demasiado por un solo caso. */
export const MIN_SOLID = 10;

/** Qué se puede mirar. of/values: grupo de un rango de salud · mean: promedio de una medición. */
export const MEASURES = [
  { key: 'diabetes', label: 'Posible diabetes', of: GLUCOSE.name, values: [GLUCOSE.labels[3]], missing: GLUCOSE.missing, axis: '% de personas con posible diabetes', color: '#d1495b' },
  { key: 'ambas', label: 'Diabetes o prediabetes', of: GLUCOSE.name, values: [GLUCOSE.labels[2], GLUCOSE.labels[3]], missing: GLUCOSE.missing, axis: '% de personas con posible diabetes o prediabetes', color: '#e07b39' },
  { key: 'glicemia', label: 'Glicemia promedio', mean: 'glicemia', of: GLUCOSE.name, missing: GLUCOSE.missing, axis: 'Promedio de glicemia (mg/dL)', color: '#1d5b90' },
  { key: 'presion', label: 'Presión alta', of: PRESSURE.name, values: PRESSURE.labels.slice(3), missing: PRESSURE.missing, axis: '% de personas con presión de 140/90 o más', color: '#7a4ea3' },
];

/** ¿Alguna hoja tiene la glicemia mapeada? */
export const hasGlucose = (mapping = {}) => Object.values(mapping).some((row) => row?.glicemia);

/** Hojas (y la unión) donde ya se puede calcular el indicio de diabetes. */
export const riskGroups = (groups = []) => groups.filter((g) => g.columns.some((c) => c.name === GLUCOSE.name));

/** Hoja con que se abre: las hojas unidas si hay; si no, la que se estaba viendo. */
export function defaultRiskSheet(groups, current = '') {
  const ready = riskGroups(groups);
  return (ready.find((g) => g.sheet === UNION_SHEET) || ready.find((g) => g.sheet === current) || ready[0])?.sheet || '';
}

/** Los indicadores del análisis más los dos grupos propios de esta vista (edad y 140/90). */
export function riskIndicators(indicators = [], mapping = {}) {
  const aliases = aliasesOf(mapping);
  const name = (key) => ROLES.find((r) => r.key === key).name;
  const only = (...keys) => Object.fromEntries(keys.map(name).filter((n) => aliases[n]).map((n) => [n, aliases[n]]));
  const range = (key) => ROLES.find((r) => r.key === key).range;
  const part = (key, cut) => ({ source: name(key), cuts: [cut], min: range(key)[0], max: range(key)[1] });
  const own = [];
  if (aliases[name('edad')]) {
    own.push({ id: 'riesgo-edad', name: AGE_GROUPS.name, type: 'threshold', source: name('edad'), cuts: AGE_GROUPS.cuts, labels: AGE_GROUPS.labels, missing_label: '', aliases: only('edad') });
  }
  if (aliases[name('sistolica')] && aliases[name('diastolica')]) {
    own.push({
      id: 'riesgo-presion', name: HIGH_PRESSURE.name, type: 'grade', labels: HIGH_PRESSURE.labels, missing_label: '',
      parts: [part('sistolica', HIGH_PRESSURE.systolic), part('diastolica', HIGH_PRESSURE.diastolic)], aliases: only('sistolica', 'diastolica'),
    });
  }
  const names = new Set(own.map((d) => d.name));
  return [...indicators.filter((d) => d.health && !names.has(d.name)), ...own];
}

/**
 * Grupos que se comparan en esta hoja. x: campo que se consulta · chartX: el
 * campo equivalente para abrirlo en Gráfica de Barras · ordered: tiene orden propio.
 */
export function riskFields(columns = [], sheet = '', mapping = {}) {
  const has = (n) => !!n && columns.some((c) => c.name === n);
  const role = (key) => columnOfRole(key, sheet, mapping, columns);
  const union = sheet === UNION_SHEET;
  // en las hojas unidas el lugar mapeado solo sirve si lo tienen todas; si no, el lugar es la hoja
  const rows = Object.values(mapping);
  const everywhere = !union || (rows.length > 0 && rows.every((r) => r.lugar));
  const place = (everywhere && role('lugar')) || (union && has(SHEET_FIELD) ? SHEET_FIELD : '');
  const pressure = role('sistolica') && role('diastolica');
  return [
    role('edad') && { key: 'edad', x: AGE_GROUPS.name, chartX: role('edad'), title: 'por edad', axis: 'Edad (años)', ordered: true },
    place && { key: 'lugar', x: place, chartX: place, title: 'por ubicación', axis: place === SHEET_FIELD ? 'Ubicación (hoja del Excel)' : 'Ubicación', ordered: false },
    pressure && { key: 'presion', x: HIGH_PRESSURE.name, chartX: has(PRESSURE.name) ? PRESSURE.name : '', title: 'por presión', axis: 'Presión (mmHg)', ordered: true },
    role('sexo') && { key: 'sexo', x: role('sexo'), chartX: role('sexo'), title: 'por sexo', axis: 'Sexo', ordered: false },
    has(NUTRITION.name) && { key: 'imc', x: NUTRITION.name, chartX: NUTRITION.name, title: 'por peso (IMC)', axis: 'Estado nutricional', ordered: true, skip: NUTRITION.missing },
  ].filter(Boolean);
}

/** Qué medidas se ofrecen en esta hoja. */
export const measuresFor = (columns = []) => MEASURES.filter((m) => columns.some((c) => c.name === m.of));

/** Lo común de todas las consultas de la vista. */
export function riskBase({ sheet, columns, mapping, indicators, union }) {
  const limits = limitsFor(sheet, mapping, columns);
  delete limits[BMI_NAME];
  return {
    sheet_name: sheet, ...(sheet === UNION_SHEET ? { union } : {}), limits, indicators: riskIndicators(indicators, mapping),
    chart: 'bar', y: 'count', agg: 'mean', series: '', top: 0, order: '', pct: false, filters: [],
  };
}

const isIn = (col, values) => ({ col, op: 'in', values, value: '', value2: '' });
const known = (m) => ({ col: m.of, op: 'not_in', values: [m.missing], value: '', value2: '' });

/** Dos consultas por grupo: cuántas personas tienen el dato y cuántas el indicio (o el promedio). */
export function riskQueries(base, field, measure, meanColumn = '') {
  const all = { ...base, x: field.x, filters: [known(measure)] };
  return [all, measure.mean
    ? { ...all, y: meanColumn, agg: 'mean' }
    : { ...all, filters: [isIn(measure.of, measure.values)] }];
}

/** Las cuentas generales de arriba. */
export function overviewQueries(base, columns = []) {
  const has = (n) => columns.some((c) => c.name === n);
  const glucose = MEASURES[0];
  return {
    glucose: { ...base, x: GLUCOSE.name, filters: [known(glucose)] },
    ...(has(FASTING_COLUMN) ? { fasting: { ...base, x: FASTING_COLUMN, filters: [known(glucose)] } } : {}),
    ...(has(PRESSURE.name) ? { pressure: { ...base, x: HIGH_PRESSURE.name } } : {}),
  };
}

/** Valor de un grupo: { n, hidden }. Un grupo que no viene es cero, salvo que se haya recortado la lista. */
export function countOf(result, label) {
  const i = (result?.labels || []).indexOf(label);
  if (i < 0) return { n: result?.hidden_x ? null : 0, hidden: !!result?.hidden_x };
  const n = result.series[0].values[i];
  return { n: n ?? null, hidden: n === null || n === undefined };
}

/**
 * Filas del gráfico: { label, people, cases, value, flag }.
 *   flag: '' · 'few' (menos de 3 casos, oculto) · 'small' (menos de MIN_SOLID personas: porcentaje poco fiable)
 * Los grupos con menos de 3 personas no salen.
 */
export function riskRows(total, part, measure, field) {
  const rows = (total?.labels || []).filter((l) => l !== field.skip && l !== 'Otros').map((label) => {
    const people = countOf(total, label).n;
    const own = countOf(part, label);
    if (people === null) return null;
    const value = own.hidden ? null : measure.mean ? own.n : (own.n / people) * 100;
    return { label, people, cases: measure.mean ? null : own.n, value, flag: own.hidden ? 'few' : people < MIN_SOLID ? 'small' : '' };
  }).filter(Boolean);
  if (field.ordered) return rows;
  // sin orden propio: del más alto al más bajo, y al final los que no se pueden mostrar
  return [...rows].sort((a, b) => (b.value ?? -1) - (a.value ?? -1) || b.people - a.people);
}

/** ¿No queda ningún grupo que mostrar? (sexo e IMC faltan en muchas hojas): se dice aparte. Con pocas personas sí se muestra, en barra clara. */
export const isScarce = (rows, field) => (field.key === 'sexo' || field.key === 'imc') && rows.length === 0;

/** Margen de un porcentaje (intervalo de Wilson al 95 %). */
export function margin(cases, people) {
  if (!people) return [0, 100];
  const z = 1.96;
  const p = cases / people;
  const d = 1 + (z * z) / people;
  const mid = (p + (z * z) / (2 * people)) / d;
  const half = (z * Math.sqrt((p * (1 - p)) / people + (z * z) / (4 * people * people))) / d;
  return [Math.max(0, (mid - half) * 100), Math.min(100, (mid + half) * 100)];
}

/**
 * Lo que dice el gráfico: { kind, top, solid, hidden }.
 *   kind: 'none' (nada que comparar) · 'zero' (ningún caso) · 'tie' · 'top'
 *   solid: el margen del grupo más alto no se cruza con el del resto: no parece casualidad
 */
export function riskVerdict(rows, measure) {
  const hidden = rows.some((r) => r.flag === 'few');
  const sure = rows.filter((r) => r.flag === '');
  if (sure.length === 0 || rows.length < 2) return { kind: 'none', hidden };
  const best = Math.max(...sure.map((r) => r.value));
  if (!measure.mean && best === 0) return { kind: hidden ? 'none' : 'zero', hidden };
  if (sure.length < 2 && !hidden) return { kind: 'none', hidden };
  const tops = sure.filter((r) => Math.abs(r.value - best) < 0.05);
  if (tops.length > 1) return { kind: 'tie', hidden, tops };
  const top = tops[0];
  if (measure.mean) return { kind: 'top', top, hidden, solid: null };
  const rest = sure.filter((r) => r !== top);
  const solid = !hidden && rest.length > 0
    && margin(top.cases, top.people)[0] > margin(rest.reduce((a, r) => a + r.cases, 0), rest.reduce((a, r) => a + r.people, 0))[1];
  return { kind: 'top', top, hidden, solid };
}

/** Reparte las tarjetas en dos columnas: cada una va a la más corta, para que no queden huecos. */
export function twoColumns(panels) {
  const cols = [[], []];
  const height = [0, 0];
  panels.forEach((panel, order) => {
    const k = height[1] < height[0] ? 1 : 0;
    cols[k].push({ ...panel, order });
    height[k] += 4 + (panel.rows?.length || 1);
  });
  return cols;
}

/** Marcas del eje, en números redondos; las mismas para todos los gráficos de la vista. La última es el fin del eje. */
export function axisTicks(lists, measure) {
  const max = Math.max(0, ...lists.flat().map((r) => r.value ?? 0));
  if (!max) return measure.mean ? [0, 50, 100] : [0, 5, 10];
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200].find((s) => max / s <= 5) || 500;
  const end = Math.ceil(max / step) * step;
  return Array.from({ length: Math.round(end / step) + 1 }, (_, i) => i * step);
}

/** Cuántas personas con glicemia estaban en ayunas: { fasted, people, text } o null si no se sabe. */
export function fastingNote(result) {
  if (!result?.labels?.length) return null;
  const people = result.total;
  const { n, hidden } = countOf(result, FASTED);
  if (!people || (!hidden && n / people >= 0.8)) return null;
  return { people, fasted: hidden ? null : n };
}

/** Configuración para abrir lo mismo en Gráfica de Barras. */
export function asBarChart(base, field, measure, meanColumn = '') {
  const { union, sheet_name } = base;
  return {
    sheet_name, ...(union ? { union } : {}), chart: 'bar', x: field.chartX, filters: [], top: 0, order: '', pct: false,
    ...(measure.mean ? { y: meanColumn, agg: 'mean', series: '', share: '' } : { y: 'count', agg: 'mean', series: measure.of, share: 'row' }),
  };
}
