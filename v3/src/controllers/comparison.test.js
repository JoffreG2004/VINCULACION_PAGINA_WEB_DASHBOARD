import { describe, expect, it } from 'vitest';
import {
  activeRepeated, compareRequest, configProblem, defaultSources, dropMissingSources, eligibleAnalyses, excludeSheet,
  formatCell, friendlyText, isSheetIncluded, matchingSheets, needsMeasuredColumn, resolveColumns, resultNotes, resultTitle,
  sheetKey, sheetRows, sourceProblems, sourcesRequest, splitSheetKey, summaryTable,
} from './comparison';
import { matchColumns } from './columnMatching';

// Dos análisis abiertos y lo que cada uno eligió en su Paso 2
const pestanas = [
  { id: 'a1', name: 'Análisis 1', renamed: false, fileId: 'f1', fileName: 'norte.xlsx', expired: false },
  { id: 'a2', name: 'Centro sur', renamed: true, fileId: 'f2', fileName: 'sur.xlsx', expired: false },
  { id: 'a3', name: 'Análisis 3', renamed: false, fileId: null, fileName: '', expired: false },
];
const grupo = (sheet, ...names) => ({ sheet, columns: names.map((name) => ({ name })) });
const elegidas = {
  a1: { fileId: 'f1', fileName: 'norte.xlsx', groups: [grupo('Enero', 'Sexo', 'Edad'), grupo('Total', 'Sexo', 'Edad')] },
  a2: { fileId: 'f2', fileName: 'sur.xlsx', groups: [grupo('Datos', 'SEXO', 'Edad (años)', 'Peso')] },
  a3: { fileId: null, fileName: '', groups: [] },
};
const analisis = eligibleAnalyses(pestanas, elegidas);
const col = (name, kind, norm, unit = '') => ({ name, kind, norm, unit });
// Lo que responde el servidor al describir las fuentes
const descritas = {
  sources: [
    {
      id: 'a1', active: true, sheets: [
        { sheet_name: 'Enero', rows: 40, is_possible_summary_sheet: false, columns: [col('Sexo', 'cat', 'sexo'), col('Edad', 'num', 'edad')] },
        { sheet_name: 'Total', rows: 80, is_possible_summary_sheet: true, columns: [col('Sexo', 'cat', 'sexo'), col('Edad', 'num', 'edad')] },
      ],
    },
    {
      id: 'a2', active: true, sheets: [
        { sheet_name: 'Datos', rows: 55, is_possible_summary_sheet: false,
          columns: [col('SEXO', 'cat', 'sexo'), col('Edad (años)', 'num', 'edad', 'años'), col('Peso', 'num', 'peso')] },
      ],
    },
  ],
  repeated: [],
};
const ids = ['a1', 'a2'];
const filas = sheetRows(analisis, ids, descritas, {});
const k = sheetKey;

describe('qué análisis pueden ser fuente', () => {
  it('solo los que tienen archivo y columnas elegidas, con su nombre de pestaña', () => {
    expect(analisis.map((a) => [a.id, a.label, a.fileId])).toEqual([['a1', 'norte.xlsx', 'f1'], ['a2', 'Centro sur', 'f2']]);
    expect(eligibleAnalyses(pestanas, { ...elegidas, a2: { fileId: 'f2', groups: [grupo('Datos')] } }).map((a) => a.id)).toEqual(['a1']);
    expect(eligibleAnalyses(pestanas, {})).toEqual([]);
  });

  it('al servidor solo viajan las columnas que cada análisis eligió', () => {
    expect(sourcesRequest(analisis, ['a2'])).toEqual([
      { id: 'a2', file_id: 'f2', sheets: [{ sheet_name: 'Datos', columns: ['SEXO', 'Edad (años)', 'Peso'] }] },
    ]);
  });

  it('al abrir quedan marcados los análisis con sesión viva', () => {
    expect(defaultSources(analisis)).toEqual(['a1', 'a2']);
    expect(defaultSources([{ ...analisis[0], expired: true }, analisis[1]])).toEqual(['a2']);
  });

  it('si se cierra un análisis que era fuente, sale él y las demás fuentes siguen', () => {
    expect(dropMissingSources(['a1', 'a2'], [analisis[1]])).toEqual({ kept: ['a2'], removed: ['a1'] });
    expect(dropMissingSources(['a1', 'a2'], analisis)).toEqual({ kept: ['a1', 'a2'], removed: [] });
  });

  it('una fuente guardada que todavía no volvió (tras recargar) no sale: solo salen las que estaban y dejaron de estar', () => {
    // al recargar aún no hay ningún análisis listo: las fuentes guardadas se conservan
    expect(dropMissingSources(['a1', 'a2'], [], [])).toEqual({ kept: ['a1', 'a2'], removed: [] });
    // vuelve a1; a2 sigue pendiente y no sale
    expect(dropMissingSources(['a1', 'a2'], [analisis[0]], [])).toEqual({ kept: ['a1', 'a2'], removed: [] });
    // a1 estaba y se cerró: sale solo él
    expect(dropMissingSources(['a1', 'a2'], [], [analisis[0]])).toEqual({ kept: ['a2'], removed: ['a1'] });
  });

  it('la clave de una hoja se puede volver a separar en análisis y hoja', () => {
    expect(splitSheetKey(sheetKey('a12', 'Hoja 1'))).toEqual({ sourceId: 'a12', sheet: 'Hoja 1' });
    expect(splitSheetKey('sin separador')).toEqual({ sourceId: '', sheet: '' });
  });

  it('una sesión expirada se indica en esa fuente y pide elegir otra', () => {
    const expirada = { ...descritas, sources: [descritas.sources[0], { id: 'a2', active: false, sheets: [] }] };
    const problemas = sourceProblems(analisis, ids, expirada);
    expect(Object.keys(problemas)).toEqual(['a2']);
    expect(problemas.a2).toMatch(/expiró/);
    expect(sourceProblems(analisis, ids, descritas)).toEqual({});
    expect(Object.keys(sourceProblems(analisis, ids, descritas, { a1: 'f1' }))).toEqual(['a1']);
    expect(sourceProblems(analisis, ids, descritas, { a1: 'archivo-anterior' })).toEqual({}); // ya cargó otro archivo
    expect(sheetRows(analisis, ids, expirada, {}).every((r) => r.sourceId === 'a1')).toBe(true);
    expect(configProblem({ analyses: analisis, sourceIds: ids, problems: problemas, rows: filas })).toBe(problemas.a2);
  });
});

describe('hojas que entran', () => {
  it('las hojas que parecen consolidado o resumen quedan fuera por defecto', () => {
    expect(filas.map((r) => [r.sourceId, r.sheet, r.included, r.summary])).toEqual([
      ['a1', 'Enero', true, false], ['a1', 'Total', false, true], ['a2', 'Datos', true, false],
    ]);
    expect(matchingSheets(filas).map((s) => s.sheet_name)).toEqual([k('a1', 'Enero'), k('a2', 'Datos')]);
  });

  it('el usuario puede incluir un resumen o quitar una hoja', () => {
    expect(isSheetIncluded({ [k('a1', 'Total')]: true }, k('a1', 'Total'), { is_possible_summary_sheet: true })).toBe(true);
    const sin = sheetRows(analisis, ids, descritas, excludeSheet({}, 'a2', 'Datos'));
    expect(sin.find((r) => r.sourceId === 'a2').included).toBe(false);
  });

  it('el aviso de hoja repetida vale mientras entren las dos; excluir una lo resuelve', () => {
    const repetidas = [{ a: { source: 'a1', sheet: 'Enero' }, b: { source: 'a2', sheet: 'Datos' }, overlap_pct: 96 }];
    const avisos = activeRepeated(repetidas, filas);
    expect(avisos).toHaveLength(1);
    expect([avisos[0].a.sourceLabel, avisos[0].a.sheet, avisos[0].b.sourceLabel, avisos[0].b.sheet, avisos[0].overlap])
      .toEqual(['norte.xlsx', 'Enero', 'Centro sur', 'Datos', 96]);
    const sinUna = sheetRows(analisis, ids, descritas, excludeSheet({}, 'a2', 'Datos'));
    expect(activeRepeated(repetidas, sinUna)).toEqual([]);
    // la otra fuente no se toca
    expect(sinUna.find((r) => r.sheet === 'Enero').included).toBe(true);
  });
});

describe('qué columna de cada hoja se compara', () => {
  const incluidas = matchingSheets(filas);

  it('nombres distintos nunca se unen solos: quedan como sugerencia hasta aceptarla', () => {
    const { variables, suggestions } = matchColumns(incluidas, []);
    expect(variables.every((v) => Object.keys(v.columns).length === 1)).toBe(true);
    expect(suggestions.map((s) => s.titles)).toEqual([['Sexo', 'SEXO'], ['Edad', 'Edad (años)']]);
    // sin aceptar, elegir «Sexo» solo trae la hoja que la llama así
    expect(resolveColumns({ name: 'Sexo', overrides: {} }, variables, filas)).toEqual({ [k('a1', 'Enero')]: 'Sexo' });
    const aceptada = matchColumns(incluidas, [{ name: suggestions[0].name, columns: suggestions[0].columns }]);
    expect(resolveColumns({ name: 'Sexo', overrides: {} }, aceptada.variables, filas))
      .toEqual({ [k('a1', 'Enero')]: 'Sexo', [k('a2', 'Datos')]: 'SEXO' });
  });

  it('la asociación a mano manda, «no incluir esta hoja» la saca y una columna inexistente no entra', () => {
    const { variables } = matchColumns(incluidas, []);
    const aMano = { name: 'Sexo', overrides: { [k('a2', 'Datos')]: 'SEXO' } };
    expect(resolveColumns(aMano, variables, filas)).toEqual({ [k('a1', 'Enero')]: 'Sexo', [k('a2', 'Datos')]: 'SEXO' });
    expect(resolveColumns({ name: 'Sexo', overrides: { [k('a1', 'Enero')]: '' } }, variables, filas)).toEqual({});
    expect(resolveColumns({ name: '', overrides: { [k('a2', 'Datos')]: 'Ya no existe' } }, variables, filas)).toEqual({});
    // una hoja que no entra nunca aporta columna
    expect(resolveColumns({ name: '', overrides: { [k('a1', 'Total')]: 'Sexo' } }, variables, filas)).toEqual({});
  });

  it('la columna a medir solo puede ser numérica', () => {
    const { variables } = matchColumns(incluidas, []);
    const elegir = { name: '', overrides: { [k('a1', 'Enero')]: 'Sexo', [k('a2', 'Datos')]: 'Peso' } };
    expect(resolveColumns(elegir, variables, filas, { onlyNumeric: true })).toEqual({ [k('a2', 'Datos')]: 'Peso' });
  });

  it('los textos nombran la hoja y el análisis, no la clave interna', () => {
    expect(friendlyText(`en la hoja «${k('a2', 'Datos')}» la columna «Edad» es texto`, filas))
      .toBe('en la hoja «Datos» de «Centro sur» la columna «Edad» es texto');
  });
});

describe('configuración completa y pedido al servidor', () => {
  const x = { [k('a1', 'Enero')]: 'Sexo', [k('a2', 'Datos')]: 'SEXO' };
  const y = { [k('a1', 'Enero')]: 'Edad', [k('a2', 'Datos')]: 'Edad (años)' };
  const base = { analyses: analisis, sourceIds: ids, problems: {}, rows: filas, xColumns: x, yColumns: {}, measure: 'count' };

  it('dice qué falta, en orden, hasta que se puede comparar', () => {
    expect(configProblem({ ...base, sourceIds: ['a1'] })).toMatch(/al menos dos análisis/);
    const sinHojas = sheetRows(analisis, ids, descritas, excludeSheet({}, 'a2', 'Datos'));
    expect(configProblem({ ...base, rows: sinHojas })).toMatch(/Marca al menos una hoja de «Centro sur»/);
    expect(configProblem({ ...base, xColumns: {} })).toMatch(/qué variable comparar/);
    expect(configProblem({ ...base, xColumns: { [k('a1', 'Enero')]: 'Sexo' } })).toMatch(/columna de «Centro sur»/);
    expect(configProblem(base)).toBe('');
  });

  it('promedio, mediana y suma piden la columna numérica en cada hoja que entra', () => {
    expect(['count', 'pct', 'mean', 'median', 'sum'].filter(needsMeasuredColumn)).toEqual(['mean', 'median', 'sum']);
    expect(configProblem({ ...base, measure: 'mean' })).toMatch(/columna numérica a medir en la hoja «Enero» de «norte.xlsx»/);
    expect(configProblem({ ...base, measure: 'mean', yColumns: { [k('a1', 'Enero')]: 'Edad' } })).toMatch(/hoja «Datos» de «Centro sur»/);
    expect(configProblem({ ...base, measure: 'median', yColumns: y })).toBe('');
    expect(configProblem({ ...base, measure: 'pct' })).toBe('');
  });

  it('el pedido usa nombres de hoja reales y solo las hojas con columna asociada', () => {
    expect(compareRequest({ ...base, measure: 'mean', yColumns: y, xName: 'Sexo', yName: 'Edad' })).toEqual({
      measure: 'mean', x_name: 'Sexo', y_name: 'Edad',
      sources: [
        { id: 'a1', file_id: 'f1', label: 'norte.xlsx', sheets: ['Enero'], x: { Enero: 'Sexo' }, y: { Enero: 'Edad' } },
        { id: 'a2', file_id: 'f2', label: 'Centro sur', sheets: ['Datos'], x: { Datos: 'SEXO' }, y: { Datos: 'Edad (años)' } },
      ],
    });
  });

  it('con cantidad o porcentaje no viaja ninguna columna a medir, y los nombres largos se recortan', () => {
    const largo = [{ ...analisis[0], label: 'n'.repeat(120) }, analisis[1]];
    const pedido = compareRequest({ ...base, analyses: largo, yColumns: y, yName: 'Edad', xName: 'x'.repeat(300) });
    expect(pedido.y_name).toBe('');
    expect(pedido.sources.map((s) => s.y)).toEqual([{}, {}]);
    expect(pedido.sources[0].label).toHaveLength(80);
    expect(pedido.x_name).toHaveLength(200);
  });
});

describe('cómo se escribe el resultado', () => {
  const resultado = {
    comparable: true, labels: ['Femenino', 'Masculino', 'Otro'], measure: 'mean', agg: 'mean', pct: false,
    x_label: 'Sexo', y_label: 'Promedio de Edad', unit: 'años', x_unit: '', suppressed: 1, hidden_x: 0, y_non_numeric: 4, min_group: 3,
    series: [
      { id: 'a1', name: 'norte.xlsx', values: [34.25, 41, null], flags: ['', '', 's'], total: 40 },
      { id: 'a2', name: 'Centro sur', values: [0, 38.5, null], flags: ['', '', 'nd'], total: 1055 },
    ],
  };

  it('«n/d» y «<3» nunca se escriben como cero, y un cero real sí es cero', () => {
    expect(formatCell(null, 'nd', resultado)).toBe('n/d');
    expect(formatCell(0, 'nd', resultado)).toBe('n/d');
    expect(formatCell(null, 's', resultado)).toBe('<3');
    expect(formatCell(null, '', resultado)).toBe('n/d');
    expect(formatCell(0, '', resultado)).toBe('0 años');
  });

  it('el número lleva su unidad: porcentaje, unidad de la columna o nada', () => {
    expect(formatCell(34.25, '', resultado)).toMatch(/^34,[23] años$/);
    expect(formatCell(12.5, '', { agg: 'count', pct: true, unit: '%' })).toBe('12,5 %');
    expect(formatCell(7, '', { agg: 'count', pct: false, unit: '' })).toBe('7');
  });

  it('la tabla resumen tiene una columna por análisis y sus registros', () => {
    const tabla = summaryTable(resultado);
    expect(tabla.columns).toEqual(['norte.xlsx', 'Centro sur']);
    expect(tabla.rows[2]).toEqual({ label: 'Otro', cells: [{ flag: 's', text: '<3' }, { flag: 'nd', text: 'n/d' }] });
    expect(tabla.rows[0].cells[1]).toEqual({ flag: '', text: '0 años' });
    expect(tabla.totals).toHaveLength(2);
    expect(tabla.totals[0]).toBe('40');
  });

  it('el título dice la medida, la variable y las unidades conocidas', () => {
    expect(resultTitle(resultado)).toBe('Promedio de Edad (años) según Sexo');
    expect(resultTitle({ y_label: 'Porcentaje', x_label: 'Edad', unit: '%', pct: true, x_unit: 'años' })).toBe('Porcentaje según Edad (años)');
  });

  it('las notas al pie explican «n/d», «<3» y los valores no numéricos, solo cuando aplican', () => {
    const notas = resultNotes(resultado);
    expect(notas).toHaveLength(3);
    expect(notas[0]).toMatch(/«n\/d».*No es un cero/);
    expect(notas[1]).toMatch(/«<3».*menos de 3 registros.*privacidad/);
    expect(notas[2]).toMatch(/^4 valores no numéricos/);
    const limpio = { ...resultado, suppressed: 0, y_non_numeric: 0, series: [{ values: [1], flags: [''], total: 1 }] };
    expect(resultNotes(limpio)).toEqual([]);
  });
});

describe('registros sin dato en la variable comparada', () => {
  const base = { x_label: 'Sexo', labels: ['F', 'M'], suppressed: 0, y_non_numeric: 0 };
  const conVacios = {
    ...base,
    series: [
      { name: 'Norte', values: [130, 132], flags: ['', ''], total: 262, rows: 264, no_value: 2 },
      { name: 'Sur', values: [150, 144], flags: ['', ''], total: 294, rows: 294, no_value: 0 },
      { name: 'Este', values: [10, 9], flags: ['', ''], total: 19, rows: 20, no_value: 1 },
    ],
  };

  it('la tabla dice cuántos registros de cada fuente no entran', () => {
    expect(summaryTable(conVacios).noValue).toEqual(['2', '0', '1']);
    expect(summaryTable(conVacios).totals).toEqual(['262', '294', '19']);
  });

  it('una nota explica por qué los registros analizados son menos que los de las hojas', () => {
    const notas = resultNotes(conVacios);
    expect(notas).toHaveLength(2);
    expect(notas[0]).toBe('«Norte»: 2 registros no tienen dato en «Sexo» y no entran en la comparación. Por eso se analizan 262 de los 264 registros de sus hojas.');
    expect(notas[1]).toMatch(/^«Este»: 1 registro no tiene dato en «Sexo» y no entra /);
  });

  it('si a ninguna fuente le falta dato no se agrega nada', () => {
    const completo = { ...base, series: conVacios.series.map((s) => ({ ...s, total: s.rows, no_value: 0 })) };
    expect(summaryTable(completo).noValue).toBeNull();
    expect(resultNotes(completo)).toEqual([]);
    // respuestas sin estos campos (anteriores) tampoco rompen
    expect(summaryTable({ ...base, series: [{ name: 'A', values: [1, 2], flags: ['', ''], total: 3 }] }).noValue).toBeNull();
  });
});
