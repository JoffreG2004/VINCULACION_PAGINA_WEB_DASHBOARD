import { describe, expect, it } from 'vitest';
import {
  COMPARE_ID, MAX_ANALYSES, activeTab, canAdd, canClose, canCompare, initialTabs, isCompareActive, panelClassName, tabLabel,
  tabsReducer,
} from './analysisTabs';

const run = (actions, state = initialTabs()) => actions.reduce(tabsReducer, state);
const add = { type: 'add' };
const names = (s) => s.tabs.map(tabLabel);

describe('lista de análisis', () => {
  it('empieza con un solo análisis activo', () => {
    const s = initialTabs();
    expect(names(s)).toEqual(['Análisis 1']);
    expect(activeTab(s)).toMatchObject({ id: 'a1', step: 1, fileId: null, expired: false });
  });

  it('un análisis nuevo queda activo y numerado', () => {
    const s = run([add, add]);
    expect(names(s)).toEqual(['Análisis 1', 'Análisis 2', 'Análisis 3']);
    expect(s.activeId).toBe('a3');
  });

  it(`no pasa de ${MAX_ANALYSES} análisis`, () => {
    const lleno = run(Array(MAX_ANALYSES - 1).fill(add));
    expect(lleno.tabs).toHaveLength(MAX_ANALYSES);
    expect(canAdd(lleno)).toBe(false);
    expect(tabsReducer(lleno, add)).toBe(lleno);
    expect(canAdd(run([{ type: 'close', id: 'a2' }], lleno))).toBe(true);
  });

  it('los identificadores no se repiten aunque se cierren y abran análisis', () => {
    const s = run([add, add, { type: 'close', id: 'a2' }, add, { type: 'close', id: 'a1' }, add]);
    const ids = s.tabs.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(['a3', 'a4', 'a5']);
  });

  it('cambiar de pestaña no toca el estado de las demás', () => {
    const s = run([add, { type: 'status', id: 'a1', patch: { fileId: 'f1', fileName: 'uno.xlsx', step: 4 } }]);
    const otra = tabsReducer(s, { type: 'activate', id: 'a1' });
    expect(otra.activeId).toBe('a1');
    expect(otra.tabs).toBe(s.tabs);
    expect(tabsReducer(otra, { type: 'activate', id: 'a1' })).toBe(otra);
    expect(tabsReducer(otra, { type: 'activate', id: 'no-existe' })).toBe(otra);
  });
});

describe('cerrar un análisis', () => {
  it('al cerrar el activo queda activo el de su derecha, o el último', () => {
    const tres = run([add, add, { type: 'activate', id: 'a2' }]);
    expect(run([{ type: 'close', id: 'a2' }], tres)).toMatchObject({ activeId: 'a3' });
    expect(run([{ type: 'activate', id: 'a3' }, { type: 'close', id: 'a3' }], tres)).toMatchObject({ activeId: 'a2' });
  });

  it('cerrar otro no cambia el activo', () => {
    const s = run([add, add, { type: 'activate', id: 'a1' }, { type: 'close', id: 'a3' }]);
    expect(s.activeId).toBe('a1');
    expect(names(s)).toEqual(['Análisis 1', 'Análisis 2']);
  });

  it('cerrar el único deja un análisis vacío nuevo', () => {
    const s = run([{ type: 'status', id: 'a1', patch: { fileId: 'f1', fileName: 'uno.xlsx', step: 3 } }, { type: 'close', id: 'a1' }]);
    expect(s.tabs).toHaveLength(1);
    expect(activeTab(s)).toMatchObject({ id: 'a2', fileId: null, fileName: '', step: 1 });
  });
});

describe('barra con un solo análisis', () => {
  it('el único análisis vacío no se puede cerrar; con archivo o con más pestañas, sí', () => {
    const uno = initialTabs();
    expect(canClose(uno.tabs, uno.tabs[0])).toBe(false);
    const conArchivo = run([{ type: 'status', id: 'a1', patch: { fileId: 'f1' } }]);
    expect(canClose(conArchivo.tabs, conArchivo.tabs[0])).toBe(true);
    const dos = run([add]);
    expect(dos.tabs.every((t) => canClose(dos.tabs, t))).toBe(true);
  });

  it('el panel oculto sigue montado con su ancho: no usa display none', () => {
    expect(panelClassName(true)).toBe('flex-1 flex flex-col');
    const oculto = panelClassName(false).split(' ');
    expect(oculto).toEqual(expect.arrayContaining(['absolute', 'inset-x-0', 'h-0', 'overflow-hidden', 'invisible']));
    expect(oculto).not.toContain('hidden');
  });
});

describe('nombre de la pestaña', () => {
  const conArchivo = { type: 'status', id: 'a1', patch: { fileId: 'f1', fileName: 'centros.xlsx' } };

  it('toma el nombre del archivo al cargarlo y vuelve a «Análisis N» sin archivo', () => {
    const s = run([conArchivo]);
    expect(names(s)).toEqual(['centros.xlsx']);
    expect(names(run([{ type: 'status', id: 'a1', patch: { fileId: null, fileName: '' } }], s))).toEqual(['Análisis 1']);
  });

  it('el nombre que pone el usuario se conserva al cargar un archivo', () => {
    const s = run([{ type: 'rename', id: 'a1', name: '  Centro norte  ' }, conArchivo]);
    expect(names(s)).toEqual(['Centro norte']);
  });

  it('un nombre vacío vuelve al automático y uno largo se recorta', () => {
    const s = run([conArchivo, { type: 'rename', id: 'a1', name: 'Mío' }, { type: 'rename', id: 'a1', name: '   ' }]);
    expect(names(s)).toEqual(['centros.xlsx']);
    expect(tabLabel(run([{ type: 'rename', id: 'a1', name: 'x'.repeat(80) }]).tabs[0])).toHaveLength(40);
  });

  it('confirmar el mismo nombre no lo marca como cambiado', () => {
    const s = run([conArchivo]);
    expect(tabsReducer(s, { type: 'rename', id: 'a1', name: 'centros.xlsx' })).toBe(s);
  });
});

describe('estado que informa cada análisis', () => {
  it('no cambia nada si llega lo mismo', () => {
    const s = run([{ type: 'status', id: 'a1', patch: { step: 2, identityVisible: 1 } }]);
    expect(tabsReducer(s, { type: 'status', id: 'a1', patch: { step: 2, identityVisible: 1 } })).toBe(s);
  });

  it('la sesión expirada marca solo al análisis de ese archivo', () => {
    const s = run([add, { type: 'status', id: 'a1', patch: { fileId: 'f1' } }, { type: 'status', id: 'a2', patch: { fileId: 'f2' } },
      { type: 'expired', fileId: 'f2' }]);
    expect(s.tabs.map((t) => t.expired)).toEqual([false, true]);
    expect(tabsReducer(s, { type: 'expired', fileId: 'otro' })).toBe(s);
    expect(tabsReducer(s, { type: 'expired', fileId: null })).toBe(s);
  });

  it('al cargar otro archivo deja de estar expirado', () => {
    const s = run([{ type: 'status', id: 'a1', patch: { fileId: 'f1' } }, { type: 'expired', fileId: 'f1' },
      { type: 'status', id: 'a1', patch: { fileId: null } }]);
    expect(s.tabs[0].expired).toBe(false);
  });
});

describe('pestaña «Comparación»', () => {
  const abrir = { type: 'open-compare' };
  const cerrar = { type: 'close-compare' };
  const columnas = (n) => ({ groups: [{ sheet: 'Hoja 1', columns: Array(n).fill({ name: 'Edad' }) }] });

  it('al abrir la app no hay comparación', () => {
    expect(initialTabs().compareOpen).toBe(false);
    expect(initialTabs({ a2: { name: 'Sur', charts: [] } }).compareOpen).toBe(false);
  });

  it('el botón aparece con dos análisis con archivo y columnas elegidas, no antes', () => {
    const dos = run([add, { type: 'status', id: 'a1', patch: { fileId: 'f1' } }, { type: 'status', id: 'a2', patch: { fileId: 'f2' } }]);
    expect(canCompare(dos.tabs, { a1: columnas(2), a2: columnas(1) })).toBe(true);
    expect(canCompare(dos.tabs, { a1: columnas(2), a2: columnas(0) })).toBe(false); // sin columnas elegidas
    expect(canCompare(dos.tabs, { a1: columnas(2) })).toBe(false);
    const unoSinArchivo = run([add, { type: 'status', id: 'a1', patch: { fileId: 'f1' } }]);
    expect(canCompare(unoSinArchivo.tabs, { a1: columnas(2), a2: columnas(2) })).toBe(false); // sin archivo cargado
    expect(canCompare(initialTabs().tabs, {})).toBe(false);
  });

  it('es una sola: abrirla otra vez solo la activa', () => {
    const s = run([add, abrir]);
    expect(s.compareOpen).toBe(true);
    expect(isCompareActive(s)).toBe(true);
    expect(tabsReducer(s, abrir)).toBe(s);
    const enOtra = run([{ type: 'activate', id: 'a1' }], s);
    expect(isCompareActive(enOtra)).toBe(false);
    expect(isCompareActive(run([abrir], enOtra))).toBe(true);
    expect(isCompareActive(run([{ type: 'activate', id: COMPARE_ID }], enOtra))).toBe(true);
  });

  it('no se puede activar si no está abierta', () => {
    const s = initialTabs();
    expect(tabsReducer(s, { type: 'activate', id: COMPARE_ID })).toBe(s);
  });

  it(`no cuenta para el máximo de ${MAX_ANALYSES} análisis`, () => {
    const s = run([...Array(MAX_ANALYSES - 2).fill(add), abrir]);
    expect(s.tabs).toHaveLength(MAX_ANALYSES - 1);
    expect(canAdd(s)).toBe(true);
    const lleno = run([add], s);
    expect(lleno.tabs).toHaveLength(MAX_ANALYSES);
    expect(lleno.compareOpen).toBe(true);
  });

  it('cerrarla no borra ningún análisis y vuelve al último', () => {
    const antes = run([add, { type: 'status', id: 'a1', patch: { fileId: 'f1', fileName: 'uno.xlsx' } }]);
    const s = run([abrir, cerrar], antes);
    expect(s.tabs).toEqual(antes.tabs);
    expect(s.compareOpen).toBe(false);
    expect(s.activeId).toBe('a2');
    expect(tabsReducer(s, cerrar)).toBe(s);
  });

  it('cerrar un análisis mientras se ve la comparación la deja abierta y a la vista', () => {
    const s = run([add, abrir, { type: 'close', id: 'a1' }]);
    expect(names(s)).toEqual(['Análisis 2']);
    expect(isCompareActive(s)).toBe(true);
    const sinAnalisis = run([{ type: 'close', id: 'a2' }], s);
    expect(names(sinAnalisis)).toEqual(['Análisis 3']);
    expect(isCompareActive(sinAnalisis)).toBe(true);
  });

  it('con un solo análisis y sin comparación todo sigue igual que antes', () => {
    const s = run([{ type: 'status', id: 'a1', patch: { fileId: 'f1' } }, { type: 'close', id: 'a1' }]);
    expect(s).toEqual({ ...initialTabs(), tabs: s.tabs, activeId: 'a2', nextNumber: 3 });
    expect(activeTab(s).id).toBe('a2');
  });
});

describe('un análisis nuevo no toma el identificador de una fuente guardada', () => {
  it('sin nada reservado todo sigue igual', () => {
    expect(initialTabs({}, [])).toEqual(initialTabs());
    expect(initialTabs({ a2: { name: 'Sur', charts: [] } }, undefined).nextNumber).toBe(3);
  });

  it('con tableros guardados, el siguiente número salta las fuentes de la Comparación que no volvieron', () => {
    const s = initialTabs({ a1: { name: '', charts: [] } }, ['a1', 'a2', 'a4']);
    expect(s.tabs.map((t) => t.id)).toEqual(['a1']);
    expect(s.nextNumber).toBe(5);
    expect(tabsReducer(s, { type: 'add' }).tabs.map((t) => t.id)).toEqual(['a1', 'a5']);
  });

  it('sin tableros guardados, el análisis vacío inicial tampoco toma un identificador reservado', () => {
    const s = initialTabs({}, ['a1', 'a2']);
    expect(s.tabs.map((t) => t.id)).toEqual(['a3']);
    expect(s.activeId).toBe('a3');
    expect(s.nextNumber).toBe(4);
  });

  it('ignora lo que no es un identificador de análisis', () => {
    expect(initialTabs({}, ['comparacion', 'x9', null, 7, 'a0']).tabs.map((t) => t.id)).toEqual(['a1']);
  });
});
