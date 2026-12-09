import { describe, expect, it } from 'vitest';
import {
  STORAGE_KEY, chartRecord, columnsToSelect, countUnavailable, readSaved, restoreProblem, sanitizeConfig, usedColumnIds,
  usesProtectedColumn, writeSaved,
} from './savedBoards';
import { initialTabs, needsCloseConfirmation } from './analysisTabs';

// Almacenamiento de prueba (el del navegador, en memoria)
function memoria(inicial = {}) {
  const datos = { ...inicial };
  return {
    datos,
    getItem: (k) => (k in datos ? datos[k] : null),
    setItem: (k, v) => { datos[k] = String(v); },
    removeItem: (k) => { delete datos[k]; },
  };
}

const config = {
  sheet_name: 'Sede Norte', chart: 'bar', x: 'Estado', y: 'Edad', agg: 'mean', series: 'Turno',
  top: 5, order: 'desc', pct: false, title: 'Mi título', titleEdited: true, ideaTitle: false,
  filters: [{ id: 7, col: 'Ciudad', op: 'in', values: ['Quito'], value: '', value2: '' }],
};
// Un gráfico del tablero tal como vive en la app: con su resultado calculado
const item = {
  id: 101, title: 'Promedio de edad por estado', subtitle: 'Filtros: Ciudad es Quito', config,
  result: { total: 40, labels: ['Activo'], rows: [{ label: 'Activo', value: 33 }], suppressed: 2 },
  seriesOrder: ['Mañana', 'Tarde'], labelOrder: ['Activo', 'Inactivo'],
};
const grupos = [{ sheet: 'Sede Norte', columns: ['Estado', 'Edad', 'Turno', 'Ciudad'].map((name) => ({ name })) }];

describe('qué se guarda de un gráfico', () => {
  it('solo su configuración: nunca el resultado, las filas ni los valores de las columnas', () => {
    const registro = chartRecord(item);
    expect(Object.keys(registro).sort()).toEqual(['config', 'id', 'title']);
    expect(Object.keys(registro.config).sort()).toEqual(
      ['agg', 'chart', 'filters', 'order', 'pct', 'series', 'sheet_name', 'top', 'x', 'y']
    );
    const texto = JSON.stringify(registro);
    ['result', 'rows', 'labels', 'seriesOrder', 'labelOrder', 'Mañana', 'Inactivo', 'suppressed'].forEach((palabra) => {
      expect(texto).not.toContain(palabra);
    });
  });

  it('descarta cualquier campo que no sea de configuración', () => {
    const limpio = sanitizeConfig({ ...config, result: { rows: [1] }, filas: ['x'], filters: [{ col: 'Ciudad', op: 'in', values: ['Quito'], rows: [1] }] });
    expect(limpio).not.toHaveProperty('result');
    expect(limpio).not.toHaveProperty('filas');
    expect(Object.keys(limpio.filters[0]).sort()).toEqual(['col', 'op', 'value', 'value2', 'values']);
  });

  it('un gráfico que usa una columna oculta por defecto no se guarda', () => {
    expect(usedColumnIds(config).sort()).toEqual(
      ['Sede Norte::Ciudad', 'Sede Norte::Edad', 'Sede Norte::Estado', 'Sede Norte::Turno']
    );
    expect(usesProtectedColumn(config, new Set(['Sede Norte::Ciudad']))).toBe(true);
    expect(usesProtectedColumn(config, new Set(['Sede Sur::Ciudad', 'Sede Norte::Nombres']))).toBe(false);
    expect(usesProtectedColumn({ ...config, y: 'count' }, new Set(['Sede Norte::Edad']))).toBe(false);
  });
});

describe('guardar y leer en el navegador', () => {
  const registro = { name: '', fileId: 'f1', fileName: 'datos.xlsx', selected: ['Sede Norte::Estado'], charts: [chartRecord(item)] };

  it('guarda por análisis y lo lee igual', () => {
    const s = memoria();
    expect(writeSaved(s, 'a1', registro)).toBe(true);
    writeSaved(s, 'a3', { ...registro, name: 'Diabetes', fileId: 'f3' });
    const leido = readSaved(s);
    expect(Object.keys(leido)).toEqual(['a1', 'a3']);
    expect(leido.a1).toEqual(registro);
    expect(leido.a3.name).toBe('Diabetes');
    expect(s.datos[STORAGE_KEY]).not.toContain('rows');
  });

  it('lo que llega con resultados se limpia antes de escribir', () => {
    const s = memoria();
    writeSaved(s, 'a1', { ...registro, charts: [item] });
    expect(s.datos[STORAGE_KEY]).not.toContain('result');
    expect(s.datos[STORAGE_KEY]).not.toContain('Mañana');
  });

  it('sin gráficos se borra el análisis, y sin análisis no queda nada guardado', () => {
    const s = memoria();
    writeSaved(s, 'a1', registro);
    writeSaved(s, 'a2', registro);
    writeSaved(s, 'a1', { ...registro, charts: [] });
    expect(Object.keys(readSaved(s))).toEqual(['a2']);
    writeSaved(s, 'a2', null);
    expect(STORAGE_KEY in s.datos).toBe(false);
  });

  it('datos dañados o de otra versión se ignoran sin fallar', () => {
    expect(readSaved(memoria({ [STORAGE_KEY]: '{no es json' }))).toEqual({});
    expect(readSaved(memoria({ [STORAGE_KEY]: JSON.stringify({ version: 9, analyses: { a1: registro } }) }))).toEqual({});
    expect(readSaved(memoria({ [STORAGE_KEY]: JSON.stringify({ version: 1, analyses: { otro: registro, a2: { charts: 'x' } } }) }))).toEqual({});
    expect(readSaved(memoria())).toEqual({});
  });

  it('sin almacenamiento disponible no falla', () => {
    expect(readSaved(null)).toEqual({});
    expect(writeSaved(null, 'a1', registro)).toBe(false);
    const lleno = { getItem: () => null, setItem: () => { throw new Error('lleno'); }, removeItem: () => {} };
    expect(writeSaved(lleno, 'a1', registro)).toBe(false);
  });
});

describe('recuperar un gráfico guardado', () => {
  const guardado = chartRecord(item).config;

  it('se recupera si la hoja y sus columnas están entre las elegidas', () => {
    expect(restoreProblem(guardado, grupos)).toBe('');
  });

  it('si falta la hoja o una columna, dice cuál', () => {
    expect(restoreProblem(guardado, [{ sheet: 'Otra', columns: [] }])).toContain('«Sede Norte»');
    const sinCiudad = [{ sheet: 'Sede Norte', columns: [{ name: 'Estado' }, { name: 'Edad' }, { name: 'Turno' }] }];
    expect(restoreProblem(guardado, sinCiudad)).toMatch(/^Falta la columna «Ciudad»/);
    const soloEstado = [{ sheet: 'Sede Norte', columns: [{ name: 'Estado' }] }];
    expect(restoreProblem(guardado, soloEstado)).toMatch(/^Faltan las columnas «Turno», «Edad», «Ciudad»/);
  });

  it('al volver a cargar el archivo se eligen las columnas de antes y las que usan los gráficos', () => {
    const ids = columnsToSelect({ selected: ['Sede Norte::Estado', 'Sede Sur::Peso'], charts: [chartRecord(item)] });
    expect(ids).toEqual(['Sede Norte::Estado', 'Sede Sur::Peso', 'Sede Norte::Turno', 'Sede Norte::Edad', 'Sede Norte::Ciudad']);
    expect(columnsToSelect(null)).toEqual([]);
  });

  it('cuenta los gráficos que el archivo cargado no puede recuperar', () => {
    const graficos = [chartRecord(item), chartRecord({ ...item, id: 102, config: { ...config, y: 'count', series: '', filters: [] } })];
    const todas = new Set(['Estado', 'Edad', 'Turno', 'Ciudad'].map((n) => `Sede Norte::${n}`));
    expect(countUnavailable(graficos, todas)).toBe(0);
    expect(countUnavailable(graficos, new Set(['Sede Norte::Estado']))).toBe(1);
    expect(countUnavailable(graficos, new Set(['Bodega::Estado']))).toBe(2);
  });
});

describe('pestañas al abrir la app', () => {
  it('sin nada guardado hay un solo análisis vacío, como siempre', () => {
    expect(initialTabs()).toEqual(initialTabs({}));
    expect(initialTabs().tabs.map((t) => t.id)).toEqual(['a1']);
    expect(initialTabs().tabs[0].savedCharts).toBe(0);
  });

  it('vuelve una pestaña por cada tablero guardado, con su identificador y su nombre', () => {
    const estado = initialTabs({
      a4: { name: 'Diabetes', charts: [1, 2] },
      a2: { name: '', charts: [1] },
    });
    expect(estado.tabs.map((t) => [t.id, t.name, t.renamed, t.savedCharts])).toEqual([
      ['a2', 'Análisis 2', false, 1],
      ['a4', 'Diabetes', true, 2],
    ]);
    expect(estado.activeId).toBe('a2');
    expect(estado.nextNumber).toBe(5); // los análisis nuevos no reutilizan identificadores
  });

  it('cerrar un análisis con gráficos guardados pide confirmación aunque no tenga archivo', () => {
    const [vacio] = initialTabs().tabs;
    expect(needsCloseConfirmation(vacio)).toBe(false);
    expect(needsCloseConfirmation({ ...vacio, savedCharts: 2 })).toBe(true);
    expect(needsCloseConfirmation({ ...vacio, fileId: 'f1' })).toBe(true);
  });
});

// --- Gráficos de varias hojas unidas ---------------------------------------- //
import { UNION_SHEET } from './columnMatching';

describe('gráficos de varias hojas unidas', () => {
  const union = {
    sheets: ['Sede Norte', 'Sede Sur'],
    variables: [
      { name: 'Peso', columns: { 'Sede Norte': 'Peso (kg)', 'Sede Sur': 'Peso', 'Sede Centro': 'Peso en kg' } },
      { name: 'Estado', columns: { 'Sede Norte': 'Estado', 'Sede Sur': 'Estado' } },
      { name: 'Turno', columns: { 'Sede Norte': 'Turno', 'Sede Sur': 'Jornada' } },
      { name: 'Talla', columns: { 'Sede Norte': 'Talla (cm)', 'Sede Sur': 'Talla' } }, // unida, pero el gráfico no la usa
    ],
  };
  const configUnida = {
    sheet_name: UNION_SHEET, chart: 'bar', x: 'Hoja', y: 'Peso', agg: 'mean', series: 'Estado',
    top: 0, order: 'desc', pct: false,
    filters: [{ col: 'Turno', op: 'in', values: ['Mañana'], value: '', value2: '' }],
    union,
  };
  const itemUnido = { id: 201, title: 'Peso promedio por hoja', config: configUnida, result: { rows: [{ label: 'Sede Norte', value: 70 }] } };
  const gruposUnion = [
    { sheet: 'Sede Norte', columns: ['Peso (kg)', 'Estado', 'Turno'].map((name) => ({ name })) },
    { sheet: 'Sede Sur', columns: ['Peso', 'Estado', 'Jornada'].map((name) => ({ name })) },
  ];

  it('de la unión solo se guardan los nombres de hojas y de columnas', () => {
    const sucia = {
      ...configUnida,
      union: {
        sheets: union.sheets,
        variables: union.variables.map((v) => ({ ...v, kind: 'num', origin: 'manual', valores: ['72', '80'] })),
        rows: [{ Hoja: 'Sede Norte', Peso: 72 }],
        result: { total: 40 },
        preview: ['Paciente inventado'],
      },
    };
    const limpio = sanitizeConfig(sucia);
    expect(limpio.sheet_name).toBe(UNION_SHEET);
    expect(limpio.union).toEqual(union);
    expect(Object.keys(limpio.union).sort()).toEqual(['sheets', 'variables']);
    limpio.union.variables.forEach((v) => expect(Object.keys(v).sort()).toEqual(['columns', 'name']));
    const texto = JSON.stringify(limpio);
    ['rows', 'result', 'preview', 'valores', 'origin', 'kind', 'Paciente inventado', '72'].forEach((palabra) => {
      expect(texto).not.toContain(palabra);
    });
  });

  it('una unión mal formada se guarda vacía, sin fallar', () => {
    const limpio = sanitizeConfig({ ...configUnida, union: { sheets: 'Sede Norte', variables: [null, { name: 'Peso', columns: 'x' }] } });
    expect(limpio.union).toEqual({ sheets: [], variables: [{ name: '', columns: {} }, { name: 'Peso', columns: {} }] });
  });

  it('un gráfico de una sola hoja no lleva unión, aunque llegue una', () => {
    expect(sanitizeConfig(config)).not.toHaveProperty('union');
    expect(sanitizeConfig({ ...config, union })).not.toHaveProperty('union');
    expect(sanitizeConfig({ ...configUnida, union: undefined })).not.toHaveProperty('union');
  });

  it('usa las columnas reales de cada hoja que hay detrás de las columnas unidas, y nada por el campo «Hoja»', () => {
    expect(usedColumnIds(configUnida).sort()).toEqual([
      'Sede Norte::Estado', 'Sede Norte::Peso (kg)', 'Sede Norte::Turno',
      'Sede Sur::Estado', 'Sede Sur::Jornada', 'Sede Sur::Peso',
    ]);
    // solo «Hoja» y el recuento: no hay ninguna columna real detrás
    expect(usedColumnIds({ ...configUnida, y: 'count', series: '', filters: [] })).toEqual([]);
  });

  it('las hojas fuera de la unión y las columnas unidas que el gráfico no usa no cuentan', () => {
    const ids = usedColumnIds(configUnida);
    expect(ids).not.toContain('Sede Centro::Peso en kg');
    expect(ids).not.toContain('Sede Norte::Talla (cm)');
    expect(ids.some((id) => id.includes('Hoja') || id.includes(UNION_SHEET))).toBe(false);
  });

  it('detecta una columna oculta por defecto detrás de una columna unida', () => {
    expect(usesProtectedColumn(configUnida, new Set(['Sede Sur::Jornada']))).toBe(true);
    expect(usesProtectedColumn(configUnida, new Set(['Sede Norte::Peso (kg)']))).toBe(true);
    // en la Sede Norte la columna unida «Peso» se llama «Peso (kg)»
    expect(usesProtectedColumn(configUnida, new Set(['Sede Norte::Peso']))).toBe(false);
    expect(usesProtectedColumn(configUnida, new Set(['Sede Sur::Talla', 'Sede Centro::Peso en kg']))).toBe(false);
    expect(usesProtectedColumn({ ...configUnida, y: 'count' }, new Set(['Sede Sur::Peso']))).toBe(false);
  });

  it('se recupera si están todas las hojas y las columnas que hay detrás', () => {
    expect(restoreProblem(sanitizeConfig(configUnida), gruposUnion)).toBe('');
  });

  it('si falta una hoja de la unión, dice cuál', () => {
    expect(restoreProblem(configUnida, [gruposUnion[0]]))
      .toBe('La hoja «Sede Sur» no está en el archivo cargado o no tiene columnas elegidas.');
    expect(restoreProblem(configUnida, [])).toContain('«Sede Norte»');
  });

  it('si falta una columna de una hoja, dice la columna y la hoja', () => {
    const sinJornada = [gruposUnion[0], { sheet: 'Sede Sur', columns: [{ name: 'Peso' }, { name: 'Estado' }] }];
    expect(restoreProblem(configUnida, sinJornada))
      .toBe('Falta la columna «Jornada» de la hoja «Sede Sur»: no está en el archivo cargado o no la elegiste en el Paso 2.');
    const sinPesoNorte = [{ sheet: 'Sede Norte', columns: [{ name: 'Estado' }, { name: 'Turno' }] }, gruposUnion[1]];
    expect(restoreProblem(configUnida, sinPesoNorte)).toMatch(/^Falta la columna «Peso \(kg\)» de la hoja «Sede Norte»/);
  });

  it('una unión con menos de dos hojas ya no se puede recuperar', () => {
    const motivo = 'Este gráfico unía varias hojas y esa unión ya no está disponible.';
    expect(restoreProblem({ ...configUnida, union: { ...union, sheets: ['Sede Norte'] } }, gruposUnion)).toBe(motivo);
    expect(restoreProblem({ ...configUnida, union: { ...union, sheets: [] } }, gruposUnion)).toBe(motivo);
    expect(restoreProblem({ ...configUnida, union: undefined }, gruposUnion)).toBe(motivo);
  });

  it('si el gráfico usa una columna unida que no está definida, dice cuál', () => {
    expect(restoreProblem({ ...configUnida, y: 'Presión' }, gruposUnion)).toBe('Falta la columna unida «Presión».');
    const sinTurno = { ...configUnida, union: { ...union, variables: union.variables.filter((v) => v.name !== 'Turno') } };
    expect(restoreProblem(sinTurno, gruposUnion)).toBe('Falta la columna unida «Turno».');
    expect(restoreProblem({ ...configUnida, union: { sheets: union.sheets } }, gruposUnion)).toMatch(/^Falta la columna unida «/);
  });

  it('al guardar y volver a leer se conserva la unión, sin resultados', () => {
    const s = memoria();
    const registro = { name: 'Sedes', fileId: 'f1', fileName: 'datos.xlsx', selected: ['Sede Norte::Estado'], charts: [itemUnido] };
    expect(writeSaved(s, 'a1', registro)).toBe(true);
    const guardado = readSaved(s).a1.charts[0];
    expect(guardado.id).toBe(201);
    expect(guardado.config.sheet_name).toBe(UNION_SHEET);
    expect(guardado.config.union).toEqual(union);
    expect(guardado.config).toEqual(sanitizeConfig(configUnida));
    expect(guardado).not.toHaveProperty('result');
    expect(restoreProblem(guardado.config, gruposUnion)).toBe('');
    expect(columnsToSelect(readSaved(s).a1)).toContain('Sede Sur::Jornada');
  });
});
