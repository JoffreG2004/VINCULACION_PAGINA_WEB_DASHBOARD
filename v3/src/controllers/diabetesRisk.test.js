import { describe, expect, it } from 'vitest';
import { GLUCOSE, HIGH_PRESSURE, PRESSURE } from '../config/healthRanges';
import { SHEET_FIELD, UNION_SHEET } from './columnMatching';
import { healthIndicators, suggestMapping } from './columnMapping';
import {
  MEASURES, asBarChart, axisTicks, countOf, defaultRiskSheet, fastingNote, hasGlucose, isScarce, margin, measuresFor,
  riskBase, riskFields, riskIndicators, riskQueries, riskRows, riskVerdict, twoColumns,
} from './diabetesRisk';

const num = (name) => ({ name, inferred_type: 'numeric' });
const cat = (name) => ({ name, inferred_type: 'categorical', values: ['a', 'b'] });
const [DIABETES, , MEAN, HIGH] = MEASURES;
const mapping = { A: { edad: 'EDAD', sistolica: 'TAS', diastolica: 'TAD', glicemia: 'GLI', lugar: 'UBICACIÓN' } };
const columns = [num('EDAD'), num('TAS'), num('TAD'), num('GLI'), cat('UBICACIÓN'), cat(GLUCOSE.name), cat(PRESSURE.name)];
const res = (pairs, extra = {}) => ({ labels: pairs.map((p) => p[0]), series: [{ values: pairs.map((p) => p[1]) }], total: pairs.reduce((a, p) => a + (p[1] || 0), 0), ...extra });
const PLACE = { key: 'lugar', ordered: false };
const AGE = { key: 'edad', ordered: true };

describe('qué se puede comparar', () => {
  it('«UBICACIÓN» se sugiere como lugar', () => {
    expect(suggestMapping([{ sheet: 'A', columns }]).mapping.A.lugar).toBe('UBICACIÓN');
  });

  it('en una hoja usa el lugar mapeado; en las hojas unidas, la hoja si no todas lo tienen', () => {
    expect(riskFields(columns, 'A', mapping).map((f) => [f.key, f.chartX])).toEqual([['edad', 'EDAD'], ['lugar', 'UBICACIÓN'], ['presion', PRESSURE.name]]);
    const joined = [num('Edad'), num('Presión sistólica'), num('Presión diastólica'), num('Glicemia'), cat('Lugar'), cat(SHEET_FIELD), cat(GLUCOSE.name)];
    const two = { ...mapping, B: { edad: 'Años', glicemia: 'G' } };
    expect(riskFields(joined, UNION_SHEET, two).find((f) => f.key === 'lugar').x).toBe(SHEET_FIELD);
    expect(riskFields(joined, UNION_SHEET, mapping).find((f) => f.key === 'lugar').x).toBe('Lugar');
  });

  it('abre las hojas unidas si ya tienen la glicemia, y no ofrece presión si no está', () => {
    const groups = [{ sheet: 'A', columns }, { sheet: 'B', columns: [num('x')] }, { sheet: UNION_SHEET, columns }];
    expect(defaultRiskSheet(groups, 'A')).toBe(UNION_SHEET);
    expect(defaultRiskSheet(groups.slice(0, 2), 'B')).toBe('A');
    expect(defaultRiskSheet([], 'A')).toBe('');
    expect(measuresFor([cat(GLUCOSE.name)]).map((m) => m.key)).toEqual(['diabetes', 'ambas', 'glicemia']);
    expect([hasGlucose(mapping), hasGlucose({ A: { edad: 'EDAD' } }), hasGlucose()]).toEqual([true, false, false]);
  });

  it('los grupos propios usan los cortes de las guías y las columnas mapeadas', () => {
    const list = riskIndicators([...healthIndicators(mapping, [{ sheet: 'A', columns }]), { id: 'u', name: 'Mío', type: 'threshold' }], mapping);
    const pressure = list.find((d) => d.name === HIGH_PRESSURE.name);
    expect(pressure.parts.map((p) => p.cuts)).toEqual([[140], [90]]);
    expect(pressure.aliases).toEqual({ 'Presión sistólica': { A: 'TAS' }, 'Presión diastólica': { A: 'TAD' } });
    expect(list.some((d) => d.name === 'Mío')).toBe(false);
    expect(list.find((d) => d.id === 'riesgo-edad')).toMatchObject({ source: 'Edad', cuts: [45, 65, 75], aliases: { Edad: { A: 'EDAD' } } });
  });

  it('el porcentaje es sobre quienes tienen el dato', () => {
    const base = riskBase({ sheet: 'A', columns, mapping, indicators: [], union: null });
    const [all, part] = riskQueries(base, { x: 'UBICACIÓN' }, DIABETES);
    expect(all.filters).toMatchObject([{ col: GLUCOSE.name, op: 'not_in', values: [GLUCOSE.missing] }]);
    expect(part.filters).toMatchObject([{ col: GLUCOSE.name, op: 'in', values: ['Posible indicio de diabetes'] }]);
    expect(riskQueries(base, { x: 'UBICACIÓN' }, MEAN, 'GLI')[1]).toMatchObject({ y: 'GLI', agg: 'mean' });
    expect(HIGH.values).toEqual(['Hipertensión grado 1', 'Hipertensión grado 2', 'Hipertensión grado 3']);
    expect(base.limits.GLI).toEqual([20, 1000]);
    expect(asBarChart(base, { chartX: 'EDAD' }, DIABETES)).toMatchObject({ chart: 'bar', x: 'EDAD', series: GLUCOSE.name, share: 'row' });
  });
});

describe('filas y conclusión', () => {
  const total = res([['Sur', 40], ['Norte', 20], ['Este', 30], ['Chico', 5], ['Nadie', null]]);

  it('distingue cero, oculto y poca gente; ordena del más alto al más bajo', () => {
    const rows = riskRows(total, res([['Norte', 4], ['Este', null], ['Chico', 3]]), DIABETES, PLACE);
    expect(rows.map((r) => [r.label, r.value, r.flag])).toEqual([['Chico', 60, 'small'], ['Norte', 20, ''], ['Sur', 0, ''], ['Este', null, 'few']]);
    // el grupo de 5 personas no puede ser «el más alto»
    expect(riskVerdict(rows, DIABETES)).toMatchObject({ kind: 'top', top: { label: 'Norte' }, hidden: true, solid: false });
  });

  it('la edad conserva su orden', () => {
    expect(riskRows(total, res([['Este', 9]]), DIABETES, AGE).map((r) => r.label)).toEqual(['Sur', 'Norte', 'Este', 'Chico']);
  });

  it('sexo o IMC sin grupos no se dibujan; con pocas personas sí', () => {
    expect(isScarce([{ people: 4 }, { people: 6 }], { key: 'imc' })).toBe(false);
    expect(isScarce([], { key: 'sexo' })).toBe(true);
    expect(isScarce([{ people: 4 }, { people: 60 }], { key: 'sexo' })).toBe(false);
    expect(isScarce([], { key: 'edad' })).toBe(false);
  });

  it('las tarjetas llenan el hueco que deja una larga, sin perder ninguna', () => {
    const card = (id, n) => ({ id, rows: Array(n).fill({}) });
    const ids = (list) => twoColumns(list).map((c) => c.map((p) => p.id));
    expect(ids([card('edad', 3), card('lugar', 9), card('presion', 2), card('imc', 2)])).toEqual([['edad', 'presion', 'imc'], ['lugar']]);
    expect(ids([card('edad', 4), card('lugar', 3), card('presion', 2), card('sexo', 2)])).toEqual([['edad', 'sexo'], ['lugar', 'presion']]);
  });

  it('si la lista venía recortada, lo que falta no se da por cero', () => {
    expect(countOf(res([['a', 5]], { hidden_x: 2 }), 'b')).toEqual({ n: null, hidden: true });
    expect(countOf(res([['a', 5]]), 'b')).toEqual({ n: 0, hidden: false });
  });

  it('solo dice que la diferencia es clara cuando los márgenes no se cruzan', () => {
    const verdict = (a, b) => riskVerdict(riskRows(res([['A', 100], ['B', 100]]), res([['A', a], ['B', b]]), DIABETES, PLACE), DIABETES);
    expect(verdict(40, 5).solid).toBe(true);
    expect(verdict(9, 5).solid).toBe(false);
    expect(verdict(5, 5).kind).toBe('tie');
    expect(verdict(0, 0).kind).toBe('zero');
    expect(verdict(null, null).kind).toBe('none');
    expect(margin(0, 50)[0]).toBe(0);
    expect(margin(4, 31).map((v) => Math.round(v * 10) / 10)).toEqual([5.1, 28.9]);
  });

  it('promedios: el valor llega tal cual y no se habla de casos', () => {
    const rows = riskRows(total, res([['Sur', 120.5], ['Norte', 131], ['Este', null], ['Chico', 200]]), MEAN, PLACE);
    expect(rows.find((r) => r.label === 'Norte')).toMatchObject({ value: 131, cases: null });
    expect(riskVerdict(rows, MEAN)).toMatchObject({ kind: 'top', top: { label: 'Norte' }, solid: null });
  });

  it('eje redondo y compartido; aviso cuando casi nadie estaba en ayunas', () => {
    expect(axisTicks([[{ value: 12.9 }], [{ value: 6 }]], DIABETES)).toEqual([0, 5, 10, 15]);
    expect(axisTicks([[{ value: 100 }]], DIABETES).at(-1)).toBe(100);
    expect(axisTicks([[]], DIABETES).at(-1)).toBe(10);
    expect(axisTicks([[{ value: 131 }]], MEAN).at(-1)).toBe(150);
    expect(fastingNote(res([['En ayunas (8 h o más)', 29], ['Comió hace menos de 8 h', 182]]))).toEqual({ people: 211, fasted: 29 });
    expect(fastingNote(res([['En ayunas (8 h o más)', 90], ['Comió hace menos de 8 h', 5]]))).toBe(null);
    expect(fastingNote(undefined)).toBe(null);
  });
});
