import { describe, expect, it } from 'vitest';
import {
  STORAGE_KEY, bindSources, comparisonColumns, pendingPlan, protectedBySource, recognizedAnalyses, readSavedComparison, recordToSave, removeSource, sanitizeComparison,
  unavailableSources, usesProtectedColumn, writeSavedComparison,
} from './savedComparison';
import { eligibleAnalyses, sheetKey } from './comparison';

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

const enero = sheetKey('a1', 'Enero');
const total = sheetKey('a1', 'Total');
const datos = sheetKey('a2', 'Datos');

// Una comparación armada: dos fuentes, una hoja de resumen desmarcada, variable y medida
const armada = {
  sources: ['a1', 'a2'],
  files: { a1: 'norte.xlsx', a2: 'sur.xlsx' },
  sheets: { [total]: false, [datos]: true },
  x: { name: 'Sexo', overrides: { [datos]: 'SEXO' } },
  y: { name: '', overrides: { [enero]: 'Edad', [datos]: 'Edad (años)' } },
  accepted: [{ name: 'Edad', columns: { [enero]: 'Edad', [datos]: 'Edad (años)' } }],
  measure: 'mean',
  chart: 'line',
};

describe('qué se guarda de la comparación', () => {
  it('solo cómo está armada: los campos desconocidos (resultados, filas, nombres de archivo) se descartan', () => {
    const limpia = sanitizeComparison({
      ...armada,
      result: { labels: ['Femenino'], series: [{ values: [12] }] },
      rows: [{ Sexo: 'Femenino', Edad: 33 }],
      fileName: 'pacientes.xlsx',
      x: { ...armada.x, values: ['Femenino', 'Masculino'] },
      accepted: [{ ...armada.accepted[0], kind: 'num', muestras: [33, 41] }],
    });
    expect(limpia).toEqual(armada);
    expect(Object.keys(limpia).sort()).toEqual(['accepted', 'chart', 'files', 'measure', 'sheets', 'sources', 'x', 'y']);
    const texto = JSON.stringify(limpia);
    ['Femenino', 'pacientes.xlsx', 'result', 'rows', 'muestras'].forEach((palabra) => expect(texto).not.toContain(palabra));
  });

  it('descarta fuentes y hojas que no son de un análisis, y valores que no son texto', () => {
    const limpia = sanitizeComparison({
      sources: ['a1', 'a1', 'x9', 7, null, 'a2'],
      sheets: { [enero]: 1, 'sin separador': true, [sheetKey('zz', 'Hoja')]: true, [sheetKey('a1', '')]: true },
      x: { name: 5, overrides: { [enero]: '', [datos]: { hack: 1 }, otra: 'Sexo' } },
      y: 'no es un objeto',
      accepted: [{ name: '', columns: { [enero]: 'Edad' } }, { name: 'Peso', columns: { [enero]: '' } }, null],
      measure: 'inventada',
      chart: 'pastel',
    });
    expect(limpia.sources).toEqual(['a1', 'a2']);
    expect(limpia.sheets).toEqual({ [enero]: true });
    // '' es una decisión del usuario («no incluir esta hoja») y sí se conserva
    expect(limpia.x).toEqual({ name: '5', overrides: { [enero]: '' } });
    expect(limpia.y).toEqual({ name: '', overrides: {} });
    expect(limpia.accepted).toEqual([]);
    expect(limpia.measure).toBe('count');
    expect(limpia.chart).toBe('bar');
  });

  it('pone límites a cada texto y a cada lista', () => {
    const muchas = Object.fromEntries(Array.from({ length: 900 }, (_, i) => [sheetKey('a1', `Hoja ${i}`), true]));
    const limpia = sanitizeComparison({
      sources: Array.from({ length: 40 }, (_, i) => `a${i + 1}`),
      sheets: { ...muchas, [sheetKey('a1', 'h'.repeat(5000))]: true },
      x: { name: 'n'.repeat(5000), overrides: { [enero]: 'c'.repeat(5000) } },
      y: { name: '', overrides: muchas },
      accepted: Array.from({ length: 900 }, (_, i) => ({ name: `Variable ${i}`, columns: { [enero]: 'Edad' } })),
    });
    expect(limpia.sources).toHaveLength(6);
    expect(Object.keys(limpia.sheets)).toHaveLength(400);
    expect(Object.keys(limpia.sheets).every((k) => k.length <= 300)).toBe(true);
    expect(limpia.x.name).toHaveLength(200);
    expect(limpia.x.overrides[enero]).toHaveLength(200);
    expect(Object.keys(limpia.y.overrides)).toHaveLength(0); // true no es un nombre de columna
    expect(limpia.accepted).toHaveLength(200);
  });

  it('lo que no es una configuración no se guarda', () => {
    [null, undefined, 'texto', 7, [], {}, { sources: 'a1' }].forEach((raro) => expect(sanitizeComparison(raro)).toBeNull());
  });
});

describe('leer y escribir en el navegador', () => {
  it('escribir y volver a leer devuelve la misma configuración, con su clave y su versión', () => {
    const almacen = memoria();
    expect(writeSavedComparison(almacen, { open: true, config: armada })).toBe(true);
    expect(Object.keys(almacen.datos)).toEqual([STORAGE_KEY]);
    expect(STORAGE_KEY).toBe('dashboard-medico.comparacion.v1');
    expect(JSON.parse(almacen.datos[STORAGE_KEY]).version).toBe(1);
    expect(readSavedComparison(almacen)).toEqual({ open: true, config: armada });
  });

  it('recuerda si la pestaña estaba cerrada', () => {
    const almacen = memoria();
    writeSavedComparison(almacen, { open: false, config: armada });
    expect(readSavedComparison(almacen).open).toBe(false);
  });

  it('con un JSON dañado o un contenido inesperado no falla: no hay nada guardado', () => {
    ['{esto no es json', '"texto"', '[]', '{"version":1}', '{"version":1,"config":{"sources":"a1"}}', ''].forEach((contenido) => {
      expect(readSavedComparison(memoria({ [STORAGE_KEY]: contenido }))).toBeNull();
    });
    expect(readSavedComparison(memoria())).toBeNull();
  });

  it('una versión distinta se ignora', () => {
    const otra = JSON.stringify({ version: 2, open: true, config: armada });
    expect(readSavedComparison(memoria({ [STORAGE_KEY]: otra }))).toBeNull();
  });

  it('sin almacenamiento disponible no falla: solo no recuerda', () => {
    const roto = { getItem: () => { throw new Error('bloqueado'); }, setItem: () => { throw new Error('lleno'); }, removeItem: () => { throw new Error('bloqueado'); } };
    expect(readSavedComparison(null)).toBeNull();
    expect(readSavedComparison(roto)).toBeNull();
    expect(writeSavedComparison(null, { open: true, config: armada })).toBe(false);
    expect(writeSavedComparison(roto, { open: true, config: armada })).toBe(false);
    expect(writeSavedComparison(roto, null)).toBe(false);
  });

  it('escribir sin configuración borra lo guardado', () => {
    const almacen = memoria();
    writeSavedComparison(almacen, { open: true, config: armada });
    writeSavedComparison(almacen, null);
    expect(almacen.datos).toEqual({});
  });
});

describe('columnas ocultas por defecto que el usuario habilitó', () => {
  const protegidas = protectedBySource({
    a1: { fileId: 'f1', groups: [], protectedIds: ['Enero::Cédula'] },
    a2: { fileId: 'f2', groups: [] },
  });

  it('reúne las columnas que entran y las asociadas a mano, con su análisis y su hoja', () => {
    const columnas = comparisonColumns(armada, { [enero]: 'Sexo', [datos]: 'SEXO' }, { [enero]: 'Edad' });
    expect(columnas).toContainEqual({ sourceId: 'a1', sheet: 'Enero', column: 'Sexo' });
    expect(columnas).toContainEqual({ sourceId: 'a2', sheet: 'Datos', column: 'Edad (años)' });
    expect(columnas.every((c) => c.column)).toBe(true);
  });

  it('una comparación que usa una columna protegida no se guarda, y se borra lo guardado antes', () => {
    const almacen = memoria();
    writeSavedComparison(almacen, recordToSave({ config: armada, usesProtected: false, open: true }));
    expect(readSavedComparison(almacen)).not.toBeNull();

    const usadas = comparisonColumns(armada, { [enero]: 'Cédula', [datos]: 'SEXO' }, {});
    const protegida = usesProtectedColumn(usadas, protegidas);
    expect(protegida).toBe(true);
    expect(recordToSave({ config: armada, usesProtected: protegida, open: true })).toBeNull();
    writeSavedComparison(almacen, recordToSave({ config: armada, usesProtected: protegida, open: true }));
    expect(almacen.datos).toEqual({});
  });

  it('también cuenta la columna protegida asociada a mano o en una sugerencia aceptada', () => {
    const aMano = { ...armada, x: { name: '', overrides: { [enero]: 'Cédula' } } };
    expect(usesProtectedColumn(comparisonColumns(aMano), protegidas)).toBe(true);
    const aceptada = { ...armada, accepted: [{ name: 'Documento', columns: { [enero]: 'Cédula', [datos]: 'Doc' } }] };
    expect(usesProtectedColumn(comparisonColumns(aceptada), protegidas)).toBe(true);
  });

  it('la misma columna en otra hoja u otro análisis no es la protegida', () => {
    expect(usesProtectedColumn(comparisonColumns(armada, { [enero]: 'Sexo', [datos]: 'Cédula', [total]: 'Cédula' }), protegidas)).toBe(false);
    expect(usesProtectedColumn(comparisonColumns(armada, { [enero]: 'Sexo' }, { [enero]: 'Edad' }), protegidas)).toBe(false);
  });

  it('sin nada armado no se escribe nada', () => {
    expect(recordToSave({ config: null, usesProtected: false, open: true })).toBeNull();
    expect(recordToSave({ config: armada, usesProtected: false, open: true })).toEqual({ open: true, config: armada });
  });
});

describe('fuentes guardadas que hoy no pueden entrar', () => {
  const pestana = (id, extra = {}) => ({ id, name: `Análisis ${id.slice(1)}`, renamed: false, fileId: null, fileName: '', expired: false, ...extra });
  const grupo = (sheet, ...names) => ({ sheet, columns: names.map((name) => ({ name })) });
  const pestanas = [
    pestana('a1', { fileId: 'f1', fileName: 'norte.xlsx' }),
    pestana('a2', { name: 'Centro sur', renamed: true }),                 // tras recargar: su sesión expiró
    pestana('a3', { fileId: 'f3', fileName: 'este.xlsx' }),                // con archivo, sin columnas elegidas
    pestana('a4'),                                                         // todavía no informó nada
    pestana('a5', { fileName: 'oeste.xlsx' }),                             // se está recuperando
  ];
  const elegidas = {
    a1: { fileId: 'f1', fileName: 'norte.xlsx', groups: [grupo('Enero', 'Sexo')], resuming: false },
    a2: { fileId: null, fileName: '', groups: [], resuming: false },
    a3: { fileId: 'f3', fileName: 'este.xlsx', groups: [], resuming: false },
    a5: { fileId: null, fileName: '', groups: [], resuming: true },
  };
  const analisis = eligibleAnalyses(pestanas, elegidas);
  const motivos = unavailableSources(['a1', 'a2', 'a3', 'a4', 'a5', 'a9'], analisis, pestanas, elegidas);
  const de = (id) => motivos.find((m) => m.id === id);

  it('una fuente que sí puede entrar no aparece', () => {
    expect(analisis.map((a) => a.id)).toEqual(['a1']);
    expect(de('a1')).toBeUndefined();
    expect(motivos.map((m) => m.id)).toEqual(['a2', 'a3', 'a4', 'a5', 'a9']);
  });

  it('si el análisis ya no existe, lo dice', () => {
    expect(de('a9').kind).toBe('missing');
    expect(de('a9').label).toBe('Análisis 9');
    expect(de('a9').reason).toContain('ya no está abierto');
  });

  it('si su sesión expiró, pide volver a cargar su archivo', () => {
    expect(de('a2').kind).toBe('expired');
    expect(de('a2').reason).toContain('«Centro sur»');
    expect(de('a2').reason).toContain('sesión expiró');
    expect(de('a2').reason).toContain('Vuelve a cargar su archivo');
  });

  it('si todavía no tiene columnas elegidas, manda a su Paso 2', () => {
    expect(de('a3').kind).toBe('no-columns');
    expect(de('a3').reason).toContain('«este.xlsx» todavía no tiene columnas elegidas');
    expect(de('a3').reason).toContain('Paso 2');
  });

  it('mientras un análisis se recupera al abrir la app no se da por perdido', () => {
    expect(de('a4').kind).toBe('loading');
    expect(de('a5').kind).toBe('loading');
  });

  it('todos los motivos (menos la espera) ofrecen quitar la fuente', () => {
    motivos.filter((m) => m.kind !== 'loading').forEach((m) => expect(m.reason.toLowerCase()).toContain('quítalo de la comparación'));
  });
});

describe('quitar una fuente', () => {
  it('se va con lo que era solo suyo y el resto de la configuración se conserva', () => {
    const sin = removeSource(armada, 'a2');
    expect(sin.sources).toEqual(['a1']);
    expect(sin.sheets).toEqual({ [total]: false });
    expect(sin.x).toEqual({ name: 'Sexo', overrides: {} });
    expect(sin.y).toEqual({ name: '', overrides: { [enero]: 'Edad' } });
    expect(sin.accepted).toEqual([{ name: 'Edad', columns: { [enero]: 'Edad' } }]);
    expect(sin.measure).toBe('mean');
    expect(sin.chart).toBe('line');
  });

  it('no cambia la configuración original ni toca a las demás fuentes', () => {
    const copia = JSON.parse(JSON.stringify(armada));
    removeSource(armada, 'a2');
    expect(armada).toEqual(copia);
    expect(removeSource(armada, 'a7')).toEqual(armada);
    // «a1» no se confunde con «a10»
    const conDiez = { ...armada, sources: ['a1', 'a10'], sheets: { [enero]: true, [sheetKey('a10', 'Enero')]: false } };
    expect(removeSource(conDiez, 'a1').sheets).toEqual({ [sheetKey('a10', 'Enero')]: false });
  });

  it('una sugerencia aceptada que se queda sin columnas desaparece', () => {
    const soloSuya = { ...armada, accepted: [{ name: 'Peso', columns: { [datos]: 'Peso' } }] };
    expect(removeSource(soloSuya, 'a2').accepted).toEqual([]);
  });
});

describe('cada fuente se reconoce por su archivo, no por su posición', () => {
  const a = (id, fileName) => ({ id, label: fileName, fileId: `f-${id}`, fileName, expired: false, sheets: [] });

  it('se guarda el nombre del archivo de cada fuente, y solo de las fuentes', () => {
    const limpia = sanitizeComparison({ ...armada, files: { a1: 'norte.xlsx', a2: 7, a9: 'ajeno.xlsx', zz: 'x.xlsx' } });
    expect(limpia.files).toEqual({ a1: 'norte.xlsx' });
  });

  it('lo guardado antes de este cambio (sin archivos) se sigue abriendo igual', () => {
    const almacen = memoria();
    const { files: _sinArchivos, ...anterior } = armada;
    almacen.setItem(STORAGE_KEY, JSON.stringify({ version: 1, open: true, config: anterior }));
    const leida = readSavedComparison(almacen);
    expect(leida.config).toEqual({ ...anterior, files: {} });
    // sin archivo anotado, el análisis con ese identificador entra como siempre
    const estado = bindSources({ files: leida.config.files, bound: [] }, ['a1', 'a2'], [a('a1', 'norte.xlsx'), a('a2', 'sur.xlsx')]);
    expect(estado.bound).toEqual(['a1', 'a2']);
    expect(estado.files).toEqual({ a1: 'norte.xlsx', a2: 'sur.xlsx' });
  });

  it('un análisis con otro archivo no ocupa el lugar de la fuente guardada que no volvió', () => {
    const guardado = { files: { a1: 'norte.xlsx', a2: 'sur.xlsx' }, bound: [] };
    const abiertos = [a('a1', 'norte.xlsx'), a('a2', 'otro-distinto.xlsx')];
    const estado = bindSources(guardado, ['a1', 'a2'], abiertos);
    expect(estado.bound).toEqual(['a1']);
    expect(estado.files.a2).toBe('sur.xlsx'); // la fuente sigue siendo «sur.xlsx»
    expect(recognizedAnalyses(abiertos, ['a1', 'a2'], estado).map((x) => x.id)).toEqual(['a1']);
  });

  it('cuando vuelve su archivo, la fuente queda reconocida', () => {
    const guardado = { files: { a2: 'sur.xlsx' }, bound: [] };
    expect(bindSources(guardado, ['a2'], []).bound).toEqual([]);
    const estado = bindSources(guardado, ['a2'], [a('a2', 'sur.xlsx')]);
    expect(estado.bound).toEqual(['a2']);
    expect(recognizedAnalyses([a('a2', 'sur.xlsx')], ['a2'], estado)).toHaveLength(1);
  });

  it('una fuente ya reconocida sigue siéndolo si en su pestaña se carga otro archivo', () => {
    const estado = bindSources({ files: { a1: 'norte.xlsx' }, bound: ['a1'] }, ['a1'], [a('a1', 'norte-corregido.xlsx')]);
    expect(estado).toEqual({ files: { a1: 'norte-corregido.xlsx' }, bound: ['a1'] });
  });

  it('lo que deja de ser fuente se olvida, y sin cambios devuelve el mismo objeto', () => {
    const estado = { files: { a1: 'norte.xlsx' }, bound: ['a1'] };
    expect(bindSources(estado, ['a1'], [a('a1', 'norte.xlsx')])).toBe(estado);
    expect(bindSources(estado, [], [a('a1', 'norte.xlsx')])).toEqual({ files: {}, bound: [] });
  });

  it('un análisis que no es fuente siempre se puede elegir', () => {
    const estado = { files: { a2: 'sur.xlsx' }, bound: [] };
    expect(recognizedAnalyses([a('a3', 'nuevo.xlsx')], ['a2'], estado).map((x) => x.id)).toEqual(['a3']);
  });

  it('la fuente que falta se nombra por su archivo; si la pestaña tiene otro archivo, lo explica', () => {
    const pestanas = [{ id: 'a2', name: 'Análisis 2', renamed: false, fileId: 'f9', fileName: 'otro-distinto.xlsx', expired: false }];
    const elegidas = { a2: { fileId: 'f9', fileName: 'otro-distinto.xlsx', groups: [{ sheet: 'Datos', columns: [{ name: 'Sexo' }] }], resuming: false } };
    const motivos = unavailableSources(['a2', 'a7'], [], pestanas, elegidas, { a2: 'sur.xlsx', a7: 'oeste.xlsx' });
    expect(motivos[0]).toMatchObject({ id: 'a2', kind: 'other-file', label: 'sur.xlsx' });
    expect(motivos[0].reason).toContain('«sur.xlsx»');
    expect(motivos[0].reason).toContain('otro archivo');
    expect(motivos[1]).toMatchObject({ id: 'a7', kind: 'missing', label: 'oeste.xlsx' });
  });
});

describe('comparar con una fuente pendiente', () => {
  const falta = { id: 'a2', label: 'sur.xlsx', kind: 'missing', reason: '«sur.xlsx» ya no está abierto. Quítalo de la comparación.' };

  it('sin fuentes pendientes no dice nada', () => {
    expect(pendingPlan([], 2)).toEqual({ problem: '', notice: '' });
  });

  it('con dos o más fuentes disponibles se calcula y se avisa cuál falta, por su nombre', () => {
    const plan = pendingPlan([falta], 2);
    expect(plan.problem).toBe('');
    expect(plan.notice).toContain('«sur.xlsx»');
    expect(plan.notice).toContain('2 fuentes disponibles');
  });

  it('el aviso con dos fuentes válidas y una pendiente dice exactamente qué falta y con cuántas se calculó', () => {
    expect(pendingPlan([falta], 2)).toEqual({
      problem: '',
      notice: 'Esta comparación se calculó sin «sur.xlsx», que estaba entre las fuentes y ahora no se puede usar. '
        + 'Los valores corresponden solo a las 2 fuentes disponibles. '
        + 'En «1 · Fuentes y hojas» está el motivo y cómo resolverlo.',
    });
  });

  it('el límite es dos: con dos se avisa y se calcula, con una se detiene; nunca las dos cosas a la vez', () => {
    [2, 3, 5].forEach((n) => {
      const plan = pendingPlan([falta], n);
      expect(plan.problem).toBe('');
      expect(plan.notice).toContain(`solo a las ${n} fuentes disponibles`);
      expect(plan.notice).not.toContain('al menos dos fuentes');
    });
    const corto = pendingPlan([falta], 1);
    expect(corto.notice).toBe('');
    expect(corto.problem).not.toBe('');
  });

  it('de lo guardado al aviso: tres fuentes guardadas, vuelven dos y la que falta se nombra por su archivo', () => {
    const a = (id, fileName) => ({ id, label: fileName, fileId: `f-${id}`, fileName, expired: false, sheets: [] });
    const fuentes = ['a1', 'a2', 'a3'];
    const guardado = { files: { a1: 'norte.xlsx', a2: 'sur.xlsx', a3: 'este.xlsx' }, bound: [] };
    const abiertos = [a('a1', 'norte.xlsx'), a('a3', 'este.xlsx'), a('a4', 'nuevo.xlsx')];
    const pestanas = abiertos.map((x) => ({ id: x.id, name: x.fileName, renamed: false, fileId: x.fileId, fileName: x.fileName, expired: false }));

    const estado = bindSources(guardado, fuentes, abiertos);
    const reconocidos = recognizedAnalyses(abiertos, fuentes, estado);
    const pendientes = unavailableSources(fuentes, reconocidos, pestanas, {}, estado.files);
    const listas = reconocidos.filter((x) => fuentes.includes(x.id)).length;
    const plan = pendingPlan(pendientes, listas);

    expect(pendientes.map((p) => p.id)).toEqual(['a2']);
    expect(listas).toBe(2); // el análisis nuevo (a4) no cuenta: no es fuente
    expect(plan.problem).toBe('');
    expect(plan.notice).toContain('se calculó sin «sur.xlsx»');
    expect(plan.notice).toContain('solo a las 2 fuentes disponibles');
    expect(plan.notice).not.toContain('norte.xlsx');
    expect(plan.notice).not.toContain('este.xlsx');
    expect(plan.notice).not.toContain('nuevo.xlsx');
  });

  it('con menos de dos no se calcula y se explica qué hacer', () => {
    [0, 1].forEach((n) => {
      const plan = pendingPlan([falta], n);
      expect(plan.notice).toBe('');
      expect(plan.problem).toContain('al menos dos fuentes');
      expect(plan.problem).toContain('«sur.xlsx»');
      expect(plan.problem).toContain('Quítalo de la comparación');
    });
  });

  it('mientras una fuente se está recuperando se espera, aunque haya otras dos', () => {
    const plan = pendingPlan([falta, { id: 'a3', label: 'este.xlsx', kind: 'loading', reason: 'Recuperando…' }], 2);
    expect(plan.problem).toContain('espera');
    expect(plan.notice).toBe('');
  });

  it('varias pendientes se nombran todas', () => {
    const plan = pendingPlan([falta, { ...falta, id: 'a4', label: 'oeste.xlsx' }], 3);
    expect(plan.notice).toContain('«sur.xlsx», «oeste.xlsx»');
  });
});
