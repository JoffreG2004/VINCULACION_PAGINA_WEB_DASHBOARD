import { describe, expect, it } from 'vitest';
import {
  aggsFor, canSum, chartInSheet, chartWell, convertChart, isOrdered, limitsFor, placeInChart, readingText, settle, sharedResult,
  sharedScale, sharesFor, slices, swapAdvice, tautology, unitOf, yScale,
} from './chartRules';
import { UNION_SHEET } from './columnMatching';
import { cellFilters, fieldKind } from './matrix';

const num = (name) => ({ name, inferred_type: 'numeric', min: 1, max: 100 });
const cat = (name, values = ['a', 'b']) => ({ name, inferred_type: 'categorical', values });
const EDAD = num('EDAD');
const PAD = num('TA diastólica');
const DOSIS = num('Dosis entregadas');
const CIUDAD = cat('Ciudad');
const SEXO = cat('Sexo', ['F', 'M']);
const NIVEL = { ...cat('Nivel de presión', ['Óptima', 'Normal', 'Normal alta']), indicator: true };
const FECHA = { name: 'Fecha', inferred_type: 'date' };
const COLS = [EDAD, PAD, DOSIS, CIUDAD, SEXO, NIVEL];
const mapping = { H1: { edad: 'EDAD', diastolica: 'TA diastólica' }, H2: { edad: 'Años', diastolica: 'PAD' } };
const ctx = { sheet: 'H1', mapping, columns: COLS };
const base = { sheet_name: 'H1', chart: 'bar', x: 'Ciudad', y: 'count', agg: 'mean', series: '', top: 0, order: '', pct: false };

describe('qué se puede medir', () => {
  it('las mediciones de una persona no se suman; un conteo de cosas sí', () => {
    expect(canSum(PAD, 'H1', mapping)).toBe(false);
    expect(canSum(EDAD, 'H1', mapping)).toBe(false);
    expect(canSum(num('Frecuencia cardíaca'), 'H1', mapping)).toBe(false);
    expect(canSum(DOSIS, 'H1', mapping)).toBe(true);
    expect(aggsFor('bar', PAD, 'H1', mapping)).toEqual(['mean', 'median', 'min', 'max']);
    expect(aggsFor('donut', PAD, 'H1', mapping)).toEqual([]);
    expect(aggsFor('donut', DOSIS, 'H1', mapping)).toEqual(['sum']);
  });

  it('un promedio no entra en un pastel y se ofrece verlo en barras', () => {
    const r = placeInChart({ ...base, chart: 'donut' }, 'donut', 'y', PAD, ctx);
    expect(r.patch).toBeNull();
    expect(r.go).toEqual({ chart: 'bar', patch: { y: 'TA diastólica', agg: 'mean' } });
  });

  it('un texto no se puede medir y se dice dónde va', () => {
    expect(placeInChart(base, 'bar', 'y', SEXO, ctx)).toMatchObject({ patch: null, fix: 'x' });
    expect(placeInChart({ ...base, chart: 'line', x: 'EDAD' }, 'line', 'y', SEXO, ctx)).toMatchObject({ patch: null, fix: 'series' });
  });

  it('no mide un campo contra sí mismo', () => {
    expect(placeInChart({ ...base, x: 'EDAD' }, 'bar', 'y', EDAD, ctx).patch).toBeNull();
    const { patch, notes } = settle({ ...base, x: 'EDAD', y: 'EDAD' }, 'bar', COLS, ctx);
    expect(patch.y).toBe('count');
    expect(notes).toHaveLength(1);
  });
});

describe('líneas', () => {
  it('solo acepta un eje con orden', () => {
    expect([EDAD, FECHA, NIVEL].every(isOrdered)).toBe(true);
    expect([CIUDAD, SEXO, undefined].some(isOrdered)).toBe(false);
    const r = placeInChart({ ...base, chart: 'line', x: 'EDAD' }, 'line', 'x', CIUDAD, ctx);
    expect(r).toMatchObject({ patch: null, fix: 'series', go: { chart: 'bar' } });
  });

  it('al pasar a líneas busca fecha, o edad, y lo explica', () => {
    const { patch, notes } = settle(base, 'line', COLS, ctx);
    expect(patch).toMatchObject({ chart: 'line', x: 'EDAD', series: 'Ciudad' });
    expect(notes[0]).toContain('«Ciudad» no lo tiene');
    expect(settle(base, 'line', [...COLS, FECHA], ctx).patch.x).toBe('Fecha');
  });

  it('quita el Top y el orden por tamaño, que romperían la secuencia', () => {
    expect(settle({ ...base, x: 'EDAD', top: 5, order: 'desc' }, 'bar', COLS, ctx).patch).toEqual({ top: 0, order: '' });
    expect(settle({ ...base, top: 5, order: 'desc' }, 'bar', COLS, ctx).patch).toEqual({});
  });
});

describe('cambiar de gráfico', () => {
  it('la matriz edad × presión pasa a barras como el promedio por edad, y vuelve', () => {
    const matrix = { ...base, chart: 'heatmap', x: 'EDAD', series: 'TA diastólica' };
    const bar = { ...matrix, ...convertChart(matrix, 'bar', COLS, ctx).patch };
    expect(bar).toMatchObject({ chart: 'bar', x: 'EDAD', y: 'TA diastólica', agg: 'mean', series: '' });
    expect({ ...bar, ...convertChart(bar, 'heatmap', COLS, ctx).patch }).toMatchObject({ x: 'EDAD', series: 'TA diastólica', y: 'count' });
  });

  it('a pastel con un promedio: muestra la cantidad y dice por qué', () => {
    const { patch, notes } = convertChart({ ...base, y: 'TA diastólica', series: 'Sexo' }, 'donut', COLS, ctx);
    expect(patch).toMatchObject({ chart: 'donut', y: 'count', series: '' });
    expect(notes[0]).toContain('no se puede repartir');
  });

  it('una suma sin sentido vuelve a promedio', () => {
    expect(settle({ ...base, y: 'TA diastólica', agg: 'sum', pct: true }, 'bar', COLS, ctx).patch).toEqual({ agg: 'mean', pct: false });
  });

  it('en otra hoja busca los mismos campos aunque tengan otro título', () => {
    const other = [num('Años'), num('PAD'), CIUDAD];
    expect(chartInSheet({ ...base, x: 'EDAD', y: 'TA diastólica' }, other, 'H2', mapping)).toMatchObject({ x: 'Años', y: 'PAD' });
  });
});

describe('avisos', () => {
  it('campos al revés', () => {
    const c = { ...base, x: 'TA diastólica', y: 'EDAD' };
    const kind = (x) => fieldKind(x, 'H1', mapping);
    expect(swapAdvice(c, 'bar', kind(PAD), kind(EDAD))).toContain('Están al revés');
    expect(swapAdvice({ ...c, x: 'EDAD', y: 'TA diastólica' }, 'bar', kind(EDAD), kind(PAD))).toBe('');
  });

  it('dos campos que salen del mismo dato', () => {
    const defs = [{ name: 'Nivel', type: 'threshold', source: 'TA diastólica', cuts: [80], labels: ['a', 'b'] }];
    expect(tautology({ ...base, x: 'Nivel', y: 'TA diastólica' }, defs)).toContain('mismo dato');
    expect(tautology({ ...base, x: 'Nivel', y: 'EDAD' }, defs)).toBe('');
  });

  it('cada campo va solo a su lugar al pulsarlo', () => {
    expect(chartWell('bar', base, PAD, 'measure')).toBe('y');
    expect(chartWell('line', base, CIUDAD, 'describe')).toBe('series');
    expect(chartWell('donut', base, PAD, 'measure')).toBe('x');
  });
});

describe('escalas', () => {
  const result = (values, extra = {}) => ({ agg: 'mean', labels: values.map(String), series: [{ name: 's', values }], ...extra });

  it('las barras y los conteos siempre parten de cero', () => {
    expect(yScale('bar', result([118, 131])).domain[0]).toBe(0);
    expect(yScale('line', result([40, 60], { agg: 'count' })).domain[0]).toBe(0);
  });

  it('una línea de promedios se acerca, lo avisa y no exagera un cambio mínimo', () => {
    const { domain, note } = yScale('line', result([120, 121, 122]));
    expect(domain[0]).toBeGreaterThan(0);
    expect(domain[1] - domain[0]).toBeGreaterThanOrEqual(24);
    expect(domain[0]).toBeLessThanOrEqual(120);
    expect(domain[1]).toBeGreaterThanOrEqual(122);
    expect(note).toContain('no en cero');
  });

  it('los gráficos comparados comparten el máximo', () => {
    const { domain } = sharedScale('bar', [result([3, 8], { agg: 'count' }), result([41, 12], { agg: 'count' })]);
    expect(domain).toEqual([0, 50]);
  });

  it('el porcentaje dentro de cada grupo suma 100', () => {
    const r = { agg: 'count', labels: ['x', 'y'], x_label: 'Edad', series_label: 'Sexo', series: [{ name: 'F', values: [30, 5] }, { name: 'M', values: [10, 15] }] };
    const row = sharedResult(r, 'row');
    expect(row.series.map((s) => s.values)).toEqual([[75, 25], [25, 75]]);
    expect(row.y_label).toBe('% dentro de cada Edad');
    expect(yScale('bar', row).domain).toEqual([0, 100]);
    expect(sharedResult(r, '')).toBe(r);
    expect(sharesFor({ ...base, series: 'Sexo' }).map(([v]) => v)).toEqual(['', 'all', 'row', 'col']);
  });

  it('no inventa un 100 % cuando casi todo el grupo está oculto', () => {
    const r = { agg: 'count', labels: ['18–29', '45–64'], x_label: 'Edad', series_label: 'Nivel', series: [
      { name: 'Normal', values: [3, 30], flags: ['', ''] }, { name: 'Alta', values: [null, 10], flags: ['s', ''] }] };
    const row = sharedResult(r, 'row');
    expect(row.series.map((s) => s.values)).toEqual([[null, 75], [null, 25]]);
    expect(row.series[0].flags).toEqual(['few', '']);
    expect(row.partial).toBe(true);
  });

  it('un pastel con muchas partes junta las pequeñas, salvo si son rangos', () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({ name: `c${i}`, value: i + 1 }));
    const out = slices(rows, false);
    expect(out).toHaveLength(8);
    expect(out.at(-1)).toMatchObject({ name: 'Otros (5 grupos)', value: 15 });
    expect(slices(rows, true)).toBe(rows);
  });
});

describe('cómo se lee el gráfico', () => {
  const r = { agg: 'mean', labels: ['18–29', '45–64'], x_label: 'Edad', y_label: 'Promedio de Presión diastólica', series_label: null, series: [{ name: 'p', values: [72.7, 76.5] }] };

  it('dice qué es cada eje, con la unidad y un ejemplo', () => {
    const { how, example } = readingText('bar', r, { x: 'años', y: 'mmHg' });
    expect(how).toBe('Abajo (eje X) están los grupos de «Edad». La altura de cada barra (eje Y) es el promedio de Presión diastólica (mmHg).');
    expect(example).toBe('Por ejemplo, en «45–64» el promedio de Presión diastólica es 76.5 mmHg.');
  });

  it('nombra los colores y cambia en líneas y pastel', () => {
    const two = { ...r, series_label: 'Sexo', series: [{ name: 'F', values: [70, null] }, { name: 'M', values: [71, 74] }] };
    expect(readingText('line', two).how).toContain('Cada color es un grupo de «Sexo»');
    expect(readingText('line', two).example).toContain('«45–64» y «M»');
    const count = { ...r, agg: 'count', y_label: 'Cantidad de registros', series: [{ name: 'c', values: [4, 9] }] };
    expect(readingText('donut', count).how).toContain('más registros tiene');
    expect(readingText('donut', count).example).toBe('Por ejemplo, en «45–64» hay 9 registros.');
  });

  it('sin nada a la vista no inventa un ejemplo', () => {
    expect(readingText('bar', { ...r, series: [{ name: 'p', values: [null, null] }] }).example).toBe('');
    expect(readingText('bar', null).how).toBe('');
  });
});

describe('unidades y valores posibles', () => {
  it('solo con lo que el usuario mapeó', () => {
    expect(limitsFor('H1', mapping, COLS)).toEqual({ EDAD: [0, 120], 'TA diastólica': [20, 200] });
    expect(limitsFor('H1', {}, COLS)).toEqual({});
    expect(limitsFor('Otra', mapping, [num('Edad')])).toEqual({});
    expect(limitsFor(UNION_SHEET, mapping, [num('Edad')])).toEqual({ Edad: [0, 120] });
    expect(unitOf('TA diastólica', 'H1', mapping)).toBe('mmHg');
    expect(unitOf('TA diastólica', 'H1', {})).toBe('');
  });
});

it('tocar una barra sin división filtra solo por el eje X', () => {
  const r = { x_label: 'Ciudad', labels: ['a'], series_label: null, series: [{ name: 'Cantidad', values: [4] }] };
  expect(cellFilters(r, 0, 0, { Ciudad: CIUDAD })).toEqual([{ col: 'Ciudad', op: 'in', values: ['a'], value: '', value2: '' }]);
});
