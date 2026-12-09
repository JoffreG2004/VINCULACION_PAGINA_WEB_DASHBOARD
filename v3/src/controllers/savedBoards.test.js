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
