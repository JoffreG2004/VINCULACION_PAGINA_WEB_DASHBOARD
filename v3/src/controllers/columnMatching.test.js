import { describe, expect, it } from 'vitest';
import {
  SHEET_FIELD, UNION_SHEET, chartSubtitle, defaultUnionSheets, isUnion, kindConflictDetail, manualProblem, matchColumns,
  toUnionVariables, unionSourceColumns, unionSummary,
} from './columnMatching';

// Hojas inventadas, tal como las describe el servidor
const col = (name, kind, norm) => ({ name, kind, norm, unit: '' });
const hoja = (sheet_name, columns, extra = {}) => ({ sheet_name, columns, ...extra });

const estado = col('Estado', 'cat', 'estado');
const pesoKg = col('Peso (kg)', 'num', 'peso');
const peso = col('Peso', 'num', 'peso');
const nombres = (lista) => lista.map((v) => v.name);

describe('columnas con el mismo título', () => {
  it('mismo título y mismo tipo: se unen solas en una variable con todas las hojas', () => {
    const r = matchColumns([hoja('Sede Norte', [estado]), hoja('Sede Sur', [estado]), hoja('Sede Centro', [estado])]);
    expect(r.variables).toEqual([
      { name: 'Estado', kind: 'cat', origin: 'same', columns: { 'Sede Norte': 'Estado', 'Sede Sur': 'Estado', 'Sede Centro': 'Estado' } },
    ]);
    expect(r.suggestions).toEqual([]);
    expect(r.conflicts).toEqual([]);
  });

  it('mismo título con tipos distintos: es un conflicto que nombra la hoja que difiere y no queda como variable', () => {
    const r = matchColumns([
      hoja('Sede Norte', [col('Edad', 'num', 'edad')]),
      hoja('Sede Sur', [col('Edad', 'cat', 'edad')]),
      hoja('Sede Centro', [col('Edad', 'num', 'edad')]),
    ]);
    expect(r.variables).toEqual([]);
    expect(r.suggestions).toEqual([]);
    expect(r.conflicts).toHaveLength(1);
    expect(r.conflicts[0].name).toBe('Edad');
    expect(r.conflicts[0].detail).toContain('en la hoja «Sede Sur» la columna «Edad» es texto o categoría');
    expect(r.conflicts[0].detail).not.toContain('«Sede Norte»');
    expect(r.conflicts[0].members).toEqual([
      { sheet: 'Sede Norte', column: 'Edad', kind: 'num', norm: 'edad' },
      { sheet: 'Sede Sur', column: 'Edad', kind: 'cat', norm: 'edad' },
      { sheet: 'Sede Centro', column: 'Edad', kind: 'num', norm: 'edad' },
    ]);
  });
});

describe('columnas con título distinto pero parecido', () => {
  const hojas = [hoja('Sede Norte', [pesoKg, estado]), hoja('Sede Sur', [peso, estado])];

  it('mismo título normalizado y mismo tipo: se sugiere, pero no se une hasta que el usuario acepta', () => {
    const r = matchColumns(hojas);
    expect(r.suggestions).toEqual([
      {
        key: 'peso\u001fnum', name: 'Peso (kg)', kind: 'num', titles: ['Peso (kg)', 'Peso'],
        columns: { 'Sede Norte': 'Peso (kg)', 'Sede Sur': 'Peso' },
      },
    ]);
    // siguen siendo dos variables separadas, cada una con su sola hoja
    expect(r.variables).toContainEqual({ name: 'Peso (kg)', kind: 'num', origin: 'same', columns: { 'Sede Norte': 'Peso (kg)' } });
    expect(r.variables).toContainEqual({ name: 'Peso', kind: 'num', origin: 'same', columns: { 'Sede Sur': 'Peso' } });
    expect(nombres(r.variables).sort()).toEqual(['Estado', 'Peso', 'Peso (kg)']);
    expect(r.conflicts).toEqual([]);
  });

  it('al aceptar la sugerencia queda unida como decisión del usuario y la sugerencia desaparece', () => {
    const [sugerencia] = matchColumns(hojas).suggestions;
    const r = matchColumns(hojas, [{ name: sugerencia.name, columns: sugerencia.columns }]);
    expect(r.suggestions).toEqual([]);
    expect(r.variables).toEqual([
      { name: 'Peso (kg)', kind: 'num', origin: 'manual', columns: { 'Sede Norte': 'Peso (kg)', 'Sede Sur': 'Peso' } },
      { name: 'Estado', kind: 'cat', origin: 'same', columns: { 'Sede Norte': 'Estado', 'Sede Sur': 'Estado' } },
    ]);
  });

  it('mismo título normalizado con tipos distintos: es conflicto, no sugerencia', () => {
    const r = matchColumns([hoja('Sede Norte', [pesoKg]), hoja('Sede Sur', [col('Peso', 'cat', 'peso')])]);
    expect(r.suggestions).toEqual([]);
    expect(r.conflicts).toHaveLength(1);
    expect(r.conflicts[0].name).toBe('«Peso (kg)» / «Peso»');
    expect(r.conflicts[0].detail).toContain('en la hoja «Sede Sur» la columna «Peso» es texto o categoría');
    expect(r.conflicts[0].members).toEqual([
      { sheet: 'Sede Norte', column: 'Peso (kg)', kind: 'num' },
      { sheet: 'Sede Sur', column: 'Peso', kind: 'cat' },
    ]);
    // no se unen: cada una sigue en su hoja
    expect(r.variables.every((v) => Object.keys(v.columns).length === 1)).toBe(true);
  });

  it('dos columnas parecidas en la MISMA hoja no se sugieren: no pueden ser la misma', () => {
    const r = matchColumns([hoja('Sede Norte', [pesoKg, peso]), hoja('Sede Sur', [peso])]);
    expect(r.suggestions).toEqual([]);
    expect(r.conflicts).toEqual([]);
    expect(r.variables).toEqual([
      { name: 'Peso (kg)', kind: 'num', origin: 'same', columns: { 'Sede Norte': 'Peso (kg)' } },
      { name: 'Peso', kind: 'num', origin: 'same', columns: { 'Sede Norte': 'Peso', 'Sede Sur': 'Peso' } },
    ]);
  });

  it('títulos sin relación: ni se sugieren ni se unen', () => {
    const r = matchColumns([hoja('Sede Norte', [col('Talla (cm)', 'num', 'talla')]), hoja('Sede Sur', [peso])]);
    expect(r.suggestions).toEqual([]);
    expect(r.conflicts).toEqual([]);
    expect(r.variables).toEqual([
      { name: 'Talla (cm)', kind: 'num', origin: 'same', columns: { 'Sede Norte': 'Talla (cm)' } },
      { name: 'Peso', kind: 'num', origin: 'same', columns: { 'Sede Sur': 'Peso' } },
    ]);
  });

  it('sin título normalizado no hay sugerencia aunque el tipo coincida', () => {
    const r = matchColumns([hoja('Sede Norte', [col('Peso (kg)', 'num', '')]), hoja('Sede Sur', [col('Peso', 'num', '')])]);
    expect(r.suggestions).toEqual([]);
    expect(r.variables).toHaveLength(2);
  });
});

describe('asociaciones que el usuario ya decidió', () => {
  const hojas = [hoja('Sede Norte', [pesoKg, estado]), hoja('Sede Sur', [peso, estado])];

  it('una asociación a mano une columnas de títulos sin relación', () => {
    const r = matchColumns(
      [hoja('Sede Norte', [col('Situación', 'cat', 'situacion')]), hoja('Sede Sur', [estado])],
      [{ name: 'Estado del paciente', columns: { 'Sede Norte': 'Situación', 'Sede Sur': 'Estado' } }]
    );
    expect(r.variables).toEqual([
      { name: 'Estado del paciente', kind: 'cat', origin: 'manual', columns: { 'Sede Norte': 'Situación', 'Sede Sur': 'Estado' } },
    ]);
  });

  it('las columnas que ya no existen se quitan de la asociación', () => {
    const r = matchColumns(hojas, [
      { name: 'Peso', columns: { 'Sede Norte': 'Peso (kg)', 'Sede Sur': 'Peso', 'Sede Vieja': 'Peso', 'Sede Norte ': 'Masa' } },
    ]);
    expect(r.variables[0]).toEqual({
      name: 'Peso', kind: 'num', origin: 'manual', columns: { 'Sede Norte': 'Peso (kg)', 'Sede Sur': 'Peso' },
    });
  });

  it('una asociación sin ninguna columna vigente (o sin nombre) se descarta', () => {
    const r = matchColumns(hojas, [
      { name: 'Masa', columns: { 'Sede Vieja': 'Masa', 'Sede Norte': 'Masa corporal' } },
      { name: '', columns: { 'Sede Norte': 'Peso (kg)', 'Sede Sur': 'Peso' } },
      { name: 'Sin columnas' },
    ]);
    expect(r.variables.filter((v) => v.origin === 'manual')).toEqual([]);
    expect(nombres(r.variables).sort()).toEqual(['Estado', 'Peso', 'Peso (kg)']);
    expect(r.suggestions).toHaveLength(1); // la sugerencia vuelve a estar pendiente
  });

  it('una columna usada en una asociación no aparece además como variable suelta', () => {
    const r = matchColumns(hojas, [{ name: 'Peso corporal', columns: { 'Sede Norte': 'Peso (kg)', 'Sede Sur': 'Peso' } }]);
    expect(nombres(r.variables)).toEqual(['Peso corporal', 'Estado']);
    const usos = r.variables.flatMap((v) => Object.entries(v.columns).map(([h, c]) => `${h}::${c}`));
    expect(usos.filter((u) => u === 'Sede Norte::Peso (kg)')).toHaveLength(1);
    expect(usos.filter((u) => u === 'Sede Sur::Peso')).toHaveLength(1);
  });
});

describe('hojas vacías', () => {
  it('sin hojas o con hojas sin columnas no falla y no devuelve nada', () => {
    const vacio = { variables: [], suggestions: [], conflicts: [] };
    expect(matchColumns()).toEqual(vacio);
    expect(matchColumns([])).toEqual(vacio);
    expect(matchColumns([hoja('Sede Norte', []), hoja('Sede Sur', [])])).toEqual(vacio);
    expect(matchColumns([hoja('Sede Norte', [])], [{ name: 'Peso', columns: { 'Sede Norte': 'Peso' } }])).toEqual(vacio);
  });

  it('una hoja sin columnas no impide unir las demás', () => {
    const r = matchColumns([hoja('Sede Norte', [estado]), hoja('Sede Vacía', []), hoja('Sede Sur', [estado])]);
    expect(r.variables).toEqual([
      { name: 'Estado', kind: 'cat', origin: 'same', columns: { 'Sede Norte': 'Estado', 'Sede Sur': 'Estado' } },
    ]);
  });
});

describe('explicación de un cambio de tipo', () => {
  it('dice el tipo de la mayoría y nombra cada hoja que difiere', () => {
    const detalle = kindConflictDetail([
      { sheet: 'Sede Norte', column: 'Edad', kind: 'num' },
      { sheet: 'Sede Sur', column: 'Edad', kind: 'cat' },
      { sheet: 'Sede Centro', column: 'Edad', kind: 'num' },
    ]);
    expect(detalle).toBe(
      'En la mayoría de las hojas es número, pero en la hoja «Sede Sur» la columna «Edad» es texto o categoría. '
      + 'No se unen: revisa esa hoja o asócialas a mano si corresponde.'
    );
  });

  it('con varias hojas distintas las nombra todas', () => {
    const detalle = kindConflictDetail([
      { sheet: 'Sede Norte', column: 'Ingreso', kind: 'date' },
      { sheet: 'Sede Sur', column: 'Ingreso', kind: 'date' },
      { sheet: 'Sede Centro', column: 'Ingreso', kind: 'date' },
      { sheet: 'Sede Este', column: 'Ingreso', kind: 'cat' },
      { sheet: 'Sede Oeste', column: 'Fecha ingreso', kind: 'num' },
    ]);
    expect(detalle).toContain('En la mayoría de las hojas es fecha');
    expect(detalle).toContain('en la hoja «Sede Este» la columna «Ingreso» es texto o categoría');
    expect(detalle).toContain('en la hoja «Sede Oeste» la columna «Fecha ingreso» es número');
  });
});

describe('unión de hojas: qué se envía y qué hojas entran', () => {
  it('al servidor solo van el nombre y las columnas de cada variable', () => {
    const { variables } = matchColumns([hoja('Sede Norte', [estado]), hoja('Sede Sur', [estado])]);
    expect(toUnionVariables(variables)).toEqual([{ name: 'Estado', columns: { 'Sede Norte': 'Estado', 'Sede Sur': 'Estado' } }]);
    expect(toUnionVariables()).toEqual([]);
  });

  it('por defecto entran todas las hojas menos las que parecen consolidado o resumen', () => {
    const hojas = [
      hoja('Sede Norte', [estado]),
      hoja('Consolidado', [estado], { is_possible_summary_sheet: true }),
      hoja('Sede Sur', [estado], { is_possible_summary_sheet: false }),
    ];
    expect(defaultUnionSheets(hojas)).toEqual(['Sede Norte', 'Sede Sur']);
    expect(defaultUnionSheets()).toEqual([]);
  });

  it('un gráfico es de hojas unidas solo si su hoja es el valor interno de la unión', () => {
    expect(isUnion({ sheet_name: UNION_SHEET })).toBe(true);
    expect(isUnion({ sheet_name: 'Sede Norte', union: { sheets: ['Sede Norte', 'Sede Sur'] } })).toBe(false);
    expect(isUnion({})).toBe(false);
    expect(isUnion(null)).toBe(false);
    expect(isUnion(undefined)).toBe(false);
  });
});

describe('subtítulo de un gráfico', () => {
  const union = (sheets) => ({ sheet_name: UNION_SHEET, union: { sheets, variables: [] } });

  it('el resumen muestra hasta 3 hojas y cuenta las demás', () => {
    expect(unionSummary({ sheets: ['Sede Norte', 'Sede Sur'] })).toBe('Hojas unidas: Sede Norte, Sede Sur');
    expect(unionSummary({ sheets: ['Sede Norte', 'Sede Sur', 'Sede Centro'] })).toBe('Hojas unidas: Sede Norte, Sede Sur, Sede Centro');
    expect(unionSummary({ sheets: ['Sede Norte', 'Sede Sur', 'Sede Centro', 'Sede Este'] }))
      .toBe('Hojas unidas: Sede Norte, Sede Sur, Sede Centro y 1 más');
    expect(unionSummary({ sheets: ['Sede Norte', 'Sede Sur', 'Sede Centro', 'Sede Este', 'Sede Oeste'] }))
      .toBe('Hojas unidas: Sede Norte, Sede Sur, Sede Centro y 2 más');
  });

  it('sin hojas el resumen queda vacío', () => {
    expect(unionSummary({ sheets: [] })).toBe('');
    expect(unionSummary({})).toBe('');
    expect(unionSummary(undefined)).toBe('');
  });

  it('una sola hoja: solo los filtros, o el aviso de que no hay', () => {
    expect(chartSubtitle({ sheet_name: 'Sede Norte' })).toBe('Sin filtros · todos los registros');
    expect(chartSubtitle({ sheet_name: 'Sede Norte' }, ['Estado es Activo', 'Peso (kg) mayor que 50']))
      .toBe('Filtros: Estado es Activo · Peso (kg) mayor que 50');
  });

  it('varias hojas unidas: primero las hojas y luego los filtros', () => {
    expect(chartSubtitle(union(['Sede Norte', 'Sede Sur']))).toBe('Hojas unidas: Sede Norte, Sede Sur · Sin filtros · todos los registros');
    expect(chartSubtitle(union(['Sede Norte', 'Sede Sur', 'Sede Centro', 'Sede Este']), ['Estado es Activo']))
      .toBe('Hojas unidas: Sede Norte, Sede Sur, Sede Centro y 1 más · Filtros: Estado es Activo');
  });

  it('una unión sin hojas no deja un separador suelto', () => {
    expect(chartSubtitle(union([]), ['Estado es Activo'])).toBe('Filtros: Estado es Activo');
    expect(chartSubtitle({ sheet_name: UNION_SHEET })).toBe('Sin filtros · todos los registros');
  });
});

describe('columnas reales detrás de un gráfico de hojas unidas', () => {
  const definicion = {
    sheets: ['Sede Norte', 'Sede Sur'],
    variables: [
      { name: 'Peso', columns: { 'Sede Norte': 'Peso (kg)', 'Sede Sur': 'Peso', 'Sede Centro': 'Peso en kg' } },
      { name: 'Estado', columns: { 'Sede Norte': 'Estado', 'Sede Sur': 'Estado' } },
      { name: 'Talla', columns: { 'Sede Norte': 'Talla (cm)', 'Sede Sur': 'Talla' } },
    ],
  };

  it('solo las variables pedidas y solo en las hojas de la unión', () => {
    expect(unionSourceColumns(definicion, ['Peso'])).toEqual([
      { sheet: 'Sede Norte', column: 'Peso (kg)' },
      { sheet: 'Sede Sur', column: 'Peso' },
    ]);
    expect(unionSourceColumns(definicion, ['Estado', 'Peso'])).toEqual([
      { sheet: 'Sede Norte', column: 'Peso (kg)' },
      { sheet: 'Sede Sur', column: 'Peso' },
      { sheet: 'Sede Norte', column: 'Estado' },
      { sheet: 'Sede Sur', column: 'Estado' },
    ]);
  });

  it('el campo «Hoja» y los nombres desconocidos no aportan columnas', () => {
    expect(unionSourceColumns(definicion, [SHEET_FIELD, 'No existe'])).toEqual([]);
    expect(unionSourceColumns(definicion)).toEqual([]);
    expect(unionSourceColumns(undefined, ['Peso'])).toEqual([]);
    expect(unionSourceColumns({ variables: definicion.variables }, ['Peso'])).toEqual([]);
  });
});

describe('asociar columnas a mano', () => {
  const hojas = [
    hoja('Sede Norte', [pesoKg, estado, col('Talla (cm)', 'num', 'talla')]),
    hoja('Sede Sur', [peso, col('Situación', 'cat', 'situacion'), col('Talla', 'num', 'talla')]),
    hoja('Sede Centro', [col('Peso', 'cat', 'peso')]),
  ];
  const mapa = { 'Sede Norte': 'Peso (kg)', 'Sede Sur': 'Peso' };

  it('una asociación correcta no tiene problema', () => {
    expect(manualProblem('Peso', mapa, hojas, [])).toBe('');
    expect(manualProblem('  Estado del paciente  ', { 'Sede Norte': 'Estado', 'Sede Sur': 'Situación' }, hojas)).toBe('');
  });

  it('hace falta elegir la columna en al menos dos hojas', () => {
    const motivo = 'Elige la columna en al menos dos hojas.';
    expect(manualProblem('Peso', { 'Sede Norte': 'Peso (kg)' }, hojas)).toBe(motivo);
    expect(manualProblem('Peso', { 'Sede Norte': 'Peso (kg)', 'Sede Sur': '' }, hojas)).toBe(motivo);
    expect(manualProblem('Peso', {}, hojas)).toBe(motivo);
    expect(manualProblem('Peso', null, hojas)).toBe(motivo);
  });

  it('hace falta un nombre', () => {
    const motivo = 'Escribe el nombre que tendrá la columna unida.';
    expect(manualProblem('', mapa, hojas)).toBe(motivo);
    expect(manualProblem('   ', mapa, hojas)).toBe(motivo);
    expect(manualProblem(undefined, mapa, hojas)).toBe(motivo);
  });

  it('no se puede llamar «Hoja»: ese nombre identifica cada hoja', () => {
    expect(manualProblem('Hoja', mapa, hojas)).toBe('«Hoja» ya es el nombre del campo que identifica cada hoja: usa otro nombre.');
    expect(manualProblem(' Hoja ', mapa, hojas)).toContain('«Hoja»');
  });

  it('no se asocian columnas de tipos distintos, y se dice cuál difiere', () => {
    const motivo = manualProblem('Peso', { ...mapa, 'Sede Centro': 'Peso' }, hojas);
    expect(motivo).toContain('En la mayoría de las hojas es número');
    expect(motivo).toContain('en la hoja «Sede Centro» la columna «Peso» es texto o categoría');
  });

  it('si una columna elegida ya no existe, lo avisa', () => {
    const motivo = 'Alguna de las columnas elegidas ya no está disponible.';
    expect(manualProblem('Peso', { 'Sede Norte': 'Peso (kg)', 'Sede Sur': 'Masa' }, hojas)).toBe(motivo);
    expect(manualProblem('Peso', { 'Sede Norte': 'Peso (kg)', 'Sede Vieja': 'Peso' }, hojas)).toBe(motivo);
    expect(manualProblem('Peso', mapa)).toBe(motivo);
  });

  it('el nombre no puede repetir el de otra columna unida distinta', () => {
    const otras = [{ name: 'Peso', columns: { 'Sede Norte': 'Peso (kg)', 'Sede Sur': 'Peso' } }];
    expect(manualProblem('Peso', { 'Sede Norte': 'Talla (cm)', 'Sede Sur': 'Talla' }, hojas, otras))
      .toBe('Ya hay una columna unida llamada «Peso»: usa otro nombre.');
    // con otro nombre sí se puede
    expect(manualProblem('Talla', { 'Sede Norte': 'Talla (cm)', 'Sede Sur': 'Talla' }, hojas, otras)).toBe('');
    // y repetir exactamente la misma asociación no es un choque
    expect(manualProblem('Peso', mapa, hojas, otras)).toBe('');
  });
});

describe('una columna del archivo titulada «Hoja»', () => {
  const hojas = [
    { sheet_name: 'Norte', columns: [{ name: 'Hoja', kind: 'cat', norm: 'hoja' }, { name: 'Estado', kind: 'cat', norm: 'estado' }] },
    { sheet_name: 'Sur', columns: [{ name: 'Hoja', kind: 'cat', norm: 'hoja' }, { name: 'Estado', kind: 'cat', norm: 'estado' }] },
  ];

  it('entra en la unión con otro nombre, porque «Hoja» es el campo que identifica cada hoja', () => {
    const { variables } = matchColumns(hojas);
    expect(variables.map((v) => v.name)).toEqual(['Hoja (columna del archivo)', 'Estado']);
    expect(variables[0].columns).toEqual({ Norte: 'Hoja', Sur: 'Hoja' });
    // ninguna variable que se envía al servidor se llama como el campo reservado
    expect(toUnionVariables(variables).some((v) => v.name === SHEET_FIELD)).toBe(false);
  });

  it('también cuando solo una hoja la tiene', () => {
    const { variables } = matchColumns([hojas[0], { sheet_name: 'Sur', columns: [{ name: 'Estado', kind: 'cat', norm: 'estado' }] }]);
    expect(variables.find((v) => v.columns.Norte === 'Hoja').name).toBe('Hoja (columna del archivo)');
  });
});
