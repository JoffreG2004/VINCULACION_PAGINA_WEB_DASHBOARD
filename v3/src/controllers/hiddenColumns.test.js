import { describe, expect, it } from 'vitest';
import {
  countEnabled, countHidden, enabledColumns, missingColumns, reconcileColumns, removedNotice, switchState,
} from './hiddenColumns';

const meta = (id, name, sheet) => ({ id, name, sheet, inferred_type: 'categorical' });
const estado = (enabled) => [
  {
    sheet_name: 'Sede Norte',
    columns: [
      { id: 'a1', name: 'Observaciones', reason: 'r', can_enable: true, enabled, columns: enabled ? [meta('n-obs', 'Observaciones', 'Sede Norte')] : [] },
      { id: 'b2', name: 'CÉDULA', reason: 'r', can_enable: false, enabled: false, columns: [] },
    ],
  },
];
const visibles = [{ ...meta('n-est', 'Estado', 'Sede Norte'), checked: false }];

describe('estado del interruptor de una columna oculta', () => {
  it('apagado y disponible: encender pide confirmación', () => {
    expect(switchState(estado(false)[0].columns[0])).toEqual({ available: true, checked: false, busy: false, needsConfirm: true });
  });

  it('encendido: apagar no pide confirmación', () => {
    expect(switchState(estado(true)[0].columns[0])).toMatchObject({ checked: true, needsConfirm: false });
  });

  it('una columna de identidad o contacto no tiene interruptor', () => {
    expect(switchState(estado(false)[0].columns[1])).toMatchObject({ available: false, checked: false, needsConfirm: false });
  });

  it('marca como ocupada solo la columna que se está cambiando', () => {
    const [obs, cedula] = estado(false)[0].columns;
    expect(switchState(obs, 'a1').busy).toBe(true);
    expect(switchState(cedula, 'a1').busy).toBe(false);
  });

  it('cuenta ocultas y habilitadas', () => {
    expect([countHidden(estado(false)), countEnabled(estado(false)), countEnabled(estado(true))]).toEqual([2, 0, 1]);
    expect([countHidden(), countEnabled()]).toEqual([0, 0]);
  });
});

describe('listas del Paso 2 al habilitar y al volver a ocultar', () => {
  it('por defecto no cambia nada', () => {
    const r = reconcileColumns(visibles, [], estado(false));
    expect(r).toEqual({ available: visibles, selected: [], removedFromSelection: [] });
  });

  it('una columna habilitada entra a «disponibles» con su marca', () => {
    const r = reconcileColumns(visibles, [], estado(true));
    expect(r.available.map((c) => c.name)).toEqual(['Estado', 'Observaciones']);
    expect(r.available[1]).toMatchObject({ enabledByUser: true, hiddenId: 'a1', checked: false });
    expect(enabledColumns(estado(true))).toHaveLength(1);
  });

  it('no la duplica si ya estaba en alguna de las dos listas', () => {
    const una = reconcileColumns(visibles, [], estado(true));
    expect(reconcileColumns(una.available, [], estado(true)).available).toHaveLength(2);
    expect(reconcileColumns(visibles, [una.available[1]], estado(true))).toMatchObject({ available: visibles });
  });

  it('al ocultarla se quita de «disponibles»', () => {
    const una = reconcileColumns(visibles, [], estado(true));
    expect(reconcileColumns(una.available, [], estado(false))).toEqual({ available: visibles, selected: [], removedFromSelection: [] });
  });

  it('al ocultarla estando seleccionada se quita de la selección y se avisa', () => {
    const habilitada = reconcileColumns(visibles, [], estado(true)).available[1];
    const r = reconcileColumns([], [visibles[0], habilitada], estado(false));
    expect(r.selected).toEqual([visibles[0]]);
    expect(r.removedFromSelection).toEqual(['Observaciones']);
    expect(removedNotice(r.removedFromSelection)).toBe('«Observaciones» se quitó de tu selección porque la volviste a ocultar.');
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
