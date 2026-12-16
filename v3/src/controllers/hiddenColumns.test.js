import { describe, expect, it } from 'vitest';
import {
  countEnabled, countHidden, countIdentityEnabled, enabledColumns, hasRepeatedColumns, idsOfAll, idsOfSameColumn,
  idsOfSheet, missingColumns, planChange, reconcileColumns, removedNotice, switchState,
} from './hiddenColumns';

const meta = (id, name, sheet) => ({ id, name, sheet, inferred_type: 'categorical' });
const col = (id, name, level, group, sheet, enabled) => ({
  id, name, reason: 'r', level, group, enabled, columns: enabled ? [meta(`m-${id}`, name, sheet)] : [],
});
// Dos hojas con las mismas columnas ocultas: una de nivel normal y otra de identidad
const estado = (enabledIds = []) => [
  { sheet_name: 'Sede Norte', columns: [
    col('a1', 'Observaciones', 'normal', 'g-obs', 'Sede Norte', enabledIds.includes('a1')),
    col('b1', 'CÉDULA', 'identity', 'g-ced', 'Sede Norte', enabledIds.includes('b1')),
  ] },
  { sheet_name: 'Sede Sur', columns: [
    col('a2', 'Observaciones', 'normal', 'g-obs', 'Sede Sur', enabledIds.includes('a2')),
    col('b2', 'CÉDULA', 'identity', 'g-ced', 'Sede Sur', enabledIds.includes('b2')),
  ] },
];
const visibles = [{ ...meta('n-est', 'Estado', 'Sede Norte'), checked: false }];

describe('estado del interruptor de una columna oculta', () => {
  it('apagado por defecto, en los dos niveles', () => {
    const [obs, cedula] = estado()[0].columns;
    expect(switchState(obs)).toEqual({ checked: false, busy: false, identity: false });
    expect(switchState(cedula)).toEqual({ checked: false, busy: false, identity: true });
  });

  it('encendido cuando el servidor la da por habilitada', () => {
    expect(switchState(estado(['b1'])[0].columns[1])).toMatchObject({ checked: true, identity: true });
  });

  it('ocupado mientras el servidor responde', () => {
    expect(switchState(estado()[0].columns[0], true).busy).toBe(true);
  });

  it('cuenta ocultas, habilitadas y de identidad visibles', () => {
    expect([countHidden(estado()), countEnabled(estado()), countIdentityEnabled(estado())]).toEqual([4, 0, 0]);
    expect([countEnabled(estado(['a1', 'b2'])), countIdentityEnabled(estado(['a1', 'b2']))]).toEqual([2, 1]);
    expect(countIdentityEnabled(estado(['a1', 'a2']))).toBe(0);
    expect([countHidden(), countEnabled(), countIdentityEnabled()]).toEqual([0, 0, 0]);
  });
});

describe('qué confirmación pide cada cambio', () => {
  it('mostrar una columna de nivel normal: confirmación simple', () => {
    expect(planChange(estado(), ['a1'], true)).toMatchObject({
      confirm: 'normal', total: 1, identity: 0, changes: [{ column_id: 'a1', visible: true }],
    });
  });

  it('mostrar una columna de identidad: confirmación reforzada', () => {
    expect(planChange(estado(), ['b1'], true)).toMatchObject({ confirm: 'identity', total: 1, identity: 1 });
  });

  it('un bloque con identidad pide la reforzada una sola vez y dice cuántas son', () => {
    const plan = planChange(estado(), idsOfAll(estado()), true);
    expect(plan).toMatchObject({ confirm: 'identity', total: 4, identity: 2 });
    expect(plan.changes).toHaveLength(4);
  });

  it('un bloque no vuelve a pedir lo que ya está visible', () => {
    const plan = planChange(estado(['b1', 'b2']), idsOfAll(estado()), true);
    expect(plan).toMatchObject({ confirm: 'normal', total: 2, identity: 0 });
    expect(plan.changes.map((c) => c.column_id)).toEqual(['a1', 'a2']);
  });

  it('ocultar nunca pide confirmación, tampoco en bloque', () => {
    const plan = planChange(estado(['a1', 'b1', 'b2']), idsOfAll(estado()), false);
    expect(plan).toMatchObject({ confirm: 'none', total: 3, identity: 0 });
    expect(plan.changes.every((c) => c.visible === false)).toBe(true);
  });

  it('si no hay nada que cambiar no pide nada', () => {
    expect(planChange(estado(), idsOfAll(estado()), false)).toMatchObject({ confirm: 'none', total: 0, changes: [] });
  });
});

describe('alcance de los bloques', () => {
  it('por hoja, general y la misma columna en todas las hojas', () => {
    expect(idsOfSheet(estado(), 'Sede Sur')).toEqual(['a2', 'b2']);
    expect(idsOfAll(estado())).toEqual(['a1', 'b1', 'a2', 'b2']);
    expect(idsOfSameColumn(estado(), 'b1')).toEqual(['b1', 'b2']);
    expect(idsOfSameColumn(estado(), 'no-existe')).toEqual([]);
  });

  it('sabe si alguna columna oculta se repite en varias hojas', () => {
    expect(hasRepeatedColumns(estado())).toBe(true);
    expect(hasRepeatedColumns([estado()[0]])).toBe(false);
  });
});

describe('listas del Paso 2 al habilitar y al volver a ocultar', () => {
  it('por defecto no cambia nada', () => {
    expect(reconcileColumns(visibles, [], estado())).toEqual({ available: visibles, selected: [], removedFromSelection: [] });
  });

  it('una columna habilitada entra a «disponibles» con su marca', () => {
    const r = reconcileColumns(visibles, [], estado(['a1']));
    expect(r.available.map((c) => c.name)).toEqual(['Estado', 'Observaciones']);
    expect(r.available[1]).toMatchObject({ enabledByUser: true, personalData: false, hiddenId: 'a1', checked: false });
  });

  it('una de identidad lleva una marca distinta', () => {
    expect(enabledColumns(estado(['b1']))[0]).toMatchObject({ name: 'CÉDULA', enabledByUser: true, personalData: true });
  });

  it('no la duplica si ya estaba en alguna de las dos listas', () => {
    const una = reconcileColumns(visibles, [], estado(['a1']));
    expect(reconcileColumns(una.available, [], estado(['a1'])).available).toHaveLength(2);
    expect(reconcileColumns(visibles, [una.available[1]], estado(['a1']))).toMatchObject({ available: visibles });
  });

  it('al ocultarla estando seleccionada se quita de la selección y se avisa', () => {
    const habilitada = reconcileColumns(visibles, [], estado(['a1'])).available[1];
    const r = reconcileColumns([], [visibles[0], habilitada], estado());
    expect(r.selected).toEqual([visibles[0]]);
    expect(r.removedFromSelection).toEqual(['Observaciones']);
    expect(removedNotice(r.removedFromSelection)).toBe('«Observaciones» se quitó de tu selección porque la volviste a ocultar.');
    expect(removedNotice(['CÉDULA', 'CÉDULA'])).toBe('«CÉDULA» se quitaron de tu selección porque las volviste a ocultar.');
    expect(removedNotice([])).toBe('');
  });
});

describe('gráfico que usa una columna que ya no está', () => {
  const config = { x: 'Observaciones', series: 'Estado', y: 'count', filters: [{ col: 'Cantidad' }, { col: 'Observaciones' }] };

  it('no falta nada si todas siguen elegidas', () => {
    expect(missingColumns(config, ['Observaciones', 'Estado', 'Cantidad'])).toEqual([]);
  });

  it('detecta la columna oculta en ejes y filtros, sin repetirla', () => {
    expect(missingColumns(config, ['Estado', 'Cantidad'])).toEqual(['Observaciones']);
    expect(missingColumns({ ...config, x: 'Estado', series: '', y: 'Observaciones', filters: [] }, ['Estado'])).toEqual(['Observaciones']);
  });

  it('«Cantidad de registros» no es una columna', () => {
    expect(missingColumns({ x: 'Estado', y: 'count' }, ['Estado'])).toEqual([]);
    expect(missingColumns(null, [])).toEqual([]);
  });
});
