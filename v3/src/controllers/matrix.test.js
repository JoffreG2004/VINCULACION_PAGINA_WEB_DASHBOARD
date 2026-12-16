import { describe, expect, it } from 'vitest';
import { alignTo, cellFilters, colorRange, defaultMatrix, fieldKind, matrixInSheet, matrixView, naturalWell, orientationAdvice, placeField, matrixReading } from './matrix';

const age = { name: 'Edad', inferred_type: 'numeric' };
const dia = { name: 'Presión diastólica', inferred_type: 'numeric' };
const sex = { name: 'Sexo', inferred_type: 'categorical', values: ['F', 'M'] };
const level = { name: 'Nivel de presión', inferred_type: 'categorical', values: ['Óptima'], indicator: true };
const kind = (c) => fieldKind(c, 'S', {});

describe('dónde va cada campo', () => {
  it('distingue lo que describe a la persona de lo que se mide', () => {
    expect([age, dia, sex, level].map(kind)).toEqual(['describe', 'measure', 'describe', 'level']);
    // un título raro vale si el usuario lo mapeó
    expect(fieldKind({ name: 'X1', inferred_type: 'numeric' }, 'S', { S: { edad: 'X1' } })).toBe('describe');
  });

  it('un texto no entra en Valores y se dice dónde va', () => {
    const r = placeField({ x: 'Edad', series: '', y: 'count' }, 'y', sex, 'describe');
    expect(r.patch).toBe(null);
    expect(r.fix).toBe('x');
    expect(r.message).toContain('Va en Filas');
    expect(placeField({ x: 'Edad', series: '', y: 'count' }, 'y', dia, 'measure').patch).toEqual({ y: dia.name, agg: 'mean' });
  });

  it('el mismo campo no puede ir en Filas y Columnas: se intercambian', () => {
    const config = { x: 'Edad', series: dia.name, y: 'count' };
    expect(placeField(config, 'series', age, 'describe').patch).toEqual({ x: dia.name, series: 'Edad' });
    expect(placeField({ ...config, series: '' }, 'series', age, 'describe').patch).toBe(null);
  });

  it('avisa cuando edad y presión están al revés, y solo entonces', () => {
    const wrong = { x: dia.name, series: 'Edad' };
    expect(orientationAdvice(wrong, 'measure', 'describe')).toContain('«Edad» describe a la persona y va en Filas');
    expect(orientationAdvice({ x: 'Edad', series: dia.name }, 'describe', 'measure')).toBe('');
    expect(orientationAdvice({ x: 'Edad', series: 'Sexo' }, 'describe', 'describe')).toBe('');
  });

  it('al pulsar un campo va a su lugar, y la matriz abre con edad y diastólica', () => {
    expect(naturalWell({}, 'describe')).toBe('x');
    expect(naturalWell({}, 'measure')).toBe('series');
    expect(defaultMatrix([sex, dia, age], 'S', {})).toEqual({ x: 'Edad', series: dia.name, y: 'count' });
    expect(defaultMatrix([sex], 'S', {})).toEqual({ x: 'Sexo', series: '', y: 'count' });
  });
});

describe('cambiar de hoja', () => {
  const mapping = { A: { edad: 'EDAD', glicemia: 'GLI' }, B: { edad: 'Años', glicemia: 'Azúcar' } };
  const n = (name) => ({ name, inferred_type: 'numeric' });
  it('conserva el cruce aunque los títulos cambien', () => {
    const config = { sheet_name: 'A', x: 'EDAD', series: 'GLI', y: 'count' };
    expect(matrixInSheet(config, [n('Azúcar'), n('Años')], 'B', mapping)).toEqual({ x: 'Años', series: 'Azúcar', y: 'count' });
    expect(matrixInSheet(config, [n('Edad'), n('Glicemia')], 'unión', mapping)).toEqual({ x: 'Edad', series: 'Glicemia', y: 'count' });
  });
  it('si un campo no está en la otra hoja, propone otro cruce', () => {
    expect(matrixInSheet({ sheet_name: 'A', x: 'EDAD', series: 'GLI', y: 'count' }, [n('Años'), n('Peso')], 'B', mapping))
      .toEqual({ x: 'Años', series: 'Peso', y: 'count' });
  });
});

const result = {
  agg: 'count', x_label: 'Edad', series_label: 'Sexo', labels: ['0–11', '12–17'],
  x_bounds: [{ from: 0, to: 12 }, { from: 12, to: null }],
  series: [{ name: 'F', values: [6, null], flags: ['', 's'] }, { name: 'M', values: [2 + 4, 4], flags: ['', ''] }],
};

describe('totales, porcentajes y celdas', () => {
  it('suma solo lo visible y lo marca', () => {
    const v = matrixView(result);
    expect(v.rowTotals).toEqual([{ value: 12, partial: false }, { value: 4, partial: true }]);
    expect(v.colTotals.map((t) => t.value)).toEqual([6, 10]);
    expect(v.total).toEqual({ value: 16, partial: true });
  });

  it('calcula porcentajes por fila y columna', () => {
    expect(matrixView(result, 'row').cells[0][0].value).toBe(50);
    expect(matrixView(result, 'col').cells[1][1].value).toBe(40);
    expect(matrixView(result, 'col').cells[0][1].value).toBe(null);
    // un promedio no se puede pasar a porcentaje
    expect(matrixView({ ...result, agg: 'mean' }, 'row').cells[0][0].value).toBe(6);
  });

  it('la escala de un promedio empieza en su mínimo', () => {
    expect(colorRange([matrixView(result)])).toEqual([0, 6]);
    expect(colorRange([matrixView({ ...result, agg: 'mean' })])).toEqual([4, 6]);
  });

  it('una celda se traduce en filtros; «Otros» no', () => {
    const cols = { Edad: age, Sexo: sex };
    expect(cellFilters(result, 0, 0, cols).map((f) => [f.col, f.op, f.value || f.values])).toEqual([
      ['Edad', 'gte', '0'], ['Edad', 'lt', '12'], ['Sexo', 'in', ['F']]]);
    expect(cellFilters(result, 1, 1, cols)).toHaveLength(2);
    const others = { ...result, series: [{ ...result.series[0], name: 'Otros' }] };
    expect(cellFilters(others, 0, 0, cols)).toBe(null);
  });

  it('al comparar, lo que falta es cero solo si es seguro', () => {
    const panel = { total: 4, labels: ['12–17'], series: [{ name: 'M', values: [4], flags: [''] }] };
    const a = alignTo(result, panel);
    expect(a.series.map((s) => s.values)).toEqual([[0, 0], [0, 4]]);
    const b = alignTo(result, { ...panel, hidden_x: 2 });
    expect(b.series[0].values).toEqual([null, null]);
    expect(b.series[0].flags).toEqual(['nd', 'nd']);
    expect(alignTo(result, { total: 0 }).series[0].values).toEqual([0, 0]);
  });
});

describe('matrixReading', () => {
  const result = {
    labels: ['45–64', '65+'], x_label: 'EDAD', series_label: 'T.A DIASTOLICA', agg: 'mean', y_label: 'Promedio de T.A SISTOLICA',
    series: [{ name: '60–79', values: [117.5, null], flags: ['', 's'] }, { name: '100–111', values: [null, 183.3], flags: ['nd', ''] }],
  };

  it('dice qué es el número de la celda y da un ejemplo real', () => {
    const r = matrixReading(result, '', (v) => String(v));
    expect(r.how).toContain('El número de la celda es el promedio de «T.A SISTOLICA».');
    expect(r.example).toContain('«65+» y «100–111» sale 183.3');
    expect(r.marks).toBe('«<3»: hay menos de 3 personas y se oculta por privacidad. «–»: no hay datos.');
  });

  it('en conteos y porcentajes lo explica distinto', () => {
    const count = { ...result, agg: 'count', y_label: 'Cantidad de registros', series: [{ name: 'a', values: [5, 10], flags: ['', ''] }] };
    expect(matrixReading(count, '', String)).toMatchObject({ how: expect.stringContaining('cuántos registros hay'), marks: '' });
    expect(matrixReading(count, 'row', String).how).toContain('el porcentaje dentro de su fila');
  });
});
