/**
 * v6 · Columnas ocultas por defecto que el usuario puede habilitar.
 * Funciones puras sobre el estado que devuelve el servidor
 * ([{ sheet_name, columns: [{ id, name, reason, can_enable, enabled, columns }] }]).
 */

export function countHidden(sheets = []) {
  return sheets.reduce((n, s) => n + s.columns.length, 0);
}

export function countEnabled(sheets = []) {
  return sheets.reduce((n, s) => n + s.columns.filter((c) => c.enabled).length, 0);
}

/** Estado del interruptor de una columna oculta. */
export function switchState(col, busyId = null) {
  return {
    available: !!col.can_enable,
    checked: !!col.enabled,
    busy: busyId === col.id,
    // Encender pide confirmación; apagar es inmediato.
    needsConfirm: !!col.can_enable && !col.enabled,
  };
}

/** Columnas habilitadas, listas para la lista del Paso 2 (con su marca). */
export function enabledColumns(sheets = []) {
  return sheets.flatMap((s) =>
    s.columns
      .filter((c) => c.enabled)
      .flatMap((c) => c.columns.map((meta) => ({ ...meta, checked: false, hiddenId: c.id, enabledByUser: true })))
  );
}

/**
 * Ajusta las listas del Paso 2 al estado del servidor: agrega a «disponibles»
 * las columnas recién habilitadas y quita de ambas listas las que se volvieron
 * a ocultar. Devuelve también los nombres que salieron de la selección.
 */
export function reconcileColumns(available, selected, sheets = []) {
  const enabled = enabledColumns(sheets);
  const enabledIds = new Set(enabled.map((c) => c.hiddenId));
  const keep = (c) => !c.hiddenId || enabledIds.has(c.hiddenId);
  const nextSelected = selected.filter(keep);
  const nextAvailable = available.filter(keep);
  const present = new Set([...nextAvailable, ...nextSelected].map((c) => c.id));
  return {
    available: [...nextAvailable, ...enabled.filter((c) => !present.has(c.id))],
    selected: nextSelected,
    removedFromSelection: selected.filter((c) => !keep(c)).map((c) => c.name),
  };
}

/** Columnas que usa un gráfico y que ya no están entre las elegidas. */
export function missingColumns(config, columnNames = []) {
  if (!config) return [];
  const known = new Set(columnNames);
  const used = [config.x, config.series, config.y === 'count' ? '' : config.y, ...(config.filters || []).map((f) => f.col)];
  return [...new Set(used.filter((name) => name && !known.has(name)))];
}

export function removedNotice(names) {
  if (!names.length) return '';
  const list = names.map((n) => `«${n}»`).join(', ');
  return names.length === 1
    ? `${list} se quitó de tu selección porque la volviste a ocultar.`
    : `${list} se quitaron de tu selección porque las volviste a ocultar.`;
}
