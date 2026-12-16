/**
 * v6 · Columnas ocultas por defecto que el usuario puede habilitar.
 * Funciones puras sobre el estado que devuelve el servidor
 * ([{ sheet_name, columns: [{ id, name, reason, level, group, enabled, columns }] }]).
 *
 * level 'normal'   -> se habilita con una confirmación simple.
 * level 'identity' -> identifica o permite contactar a una persona: pide una
 *                     confirmación reforzada.
 */

export const LEVEL_IDENTITY = 'identity';

const flat = (sheets = []) => sheets.flatMap((s) => s.columns);

export function countHidden(sheets = []) {
  return flat(sheets).length;
}

export function countEnabled(sheets = []) {
  return flat(sheets).filter((c) => c.enabled).length;
}

/** Columnas de identidad o contacto que están visibles ahora. */
export function countIdentityEnabled(sheets = []) {
  return flat(sheets).filter((c) => c.enabled && c.level === LEVEL_IDENTITY).length;
}

/** Estado del interruptor de una columna oculta. */
export function switchState(col, busy = false) {
  return { checked: !!col.enabled, busy: !!busy, identity: col.level === LEVEL_IDENTITY };
}

// --- Bloques: a qué columnas alcanza un cambio ---
export function idsOfSheet(sheets = [], sheetName) {
  return sheets.filter((s) => s.sheet_name === sheetName).flatMap((s) => s.columns.map((c) => c.id));
}

export function idsOfAll(sheets = []) {
  return flat(sheets).map((c) => c.id);
}

/** La misma columna en todas las hojas donde aparece (incluida la indicada). */
export function idsOfSameColumn(sheets = [], columnId) {
  const target = flat(sheets).find((c) => c.id === columnId);
  if (!target) return [];
  if (!target.group) return [columnId];
  return flat(sheets).filter((c) => c.group === target.group).map((c) => c.id);
}

/** ¿Hay alguna columna oculta que se repita en más de una hoja? */
export function hasRepeatedColumns(sheets = []) {
  const seen = new Set();
  return flat(sheets).some((c) => {
    if (!c.group) return false;
    if (seen.has(c.group)) return true;
    seen.add(c.group);
    return false;
  });
}

/**
 * Qué hay que pedirle al servidor para dejar esas columnas visibles u ocultas,
 * y qué confirmación necesita:
 *   'none'     -> ocultar, o nada que cambiar.
 *   'normal'   -> mostrar columnas de nivel normal.
 *   'identity' -> entre las que se van a mostrar hay columnas de identidad.
 */
export function planChange(sheets = [], ids = [], visible) {
  const wanted = new Set(ids);
  const targets = flat(sheets).filter((c) => wanted.has(c.id) && !!c.enabled !== !!visible);
  const identity = visible ? targets.filter((c) => c.level === LEVEL_IDENTITY).length : 0;
  return {
    visible: !!visible,
    changes: targets.map((c) => ({ column_id: c.id, visible: !!visible })),
    total: targets.length,
    identity,
    names: targets.map((c) => c.name),
    confirm: !visible || targets.length === 0 ? 'none' : identity > 0 ? 'identity' : 'normal',
  };
}

/** Columnas habilitadas, listas para la lista del Paso 2 (con su marca). */
export function enabledColumns(sheets = []) {
  return sheets.flatMap((s) =>
    s.columns
      .filter((c) => c.enabled)
      .flatMap((c) =>
        c.columns.map((meta) => ({
          ...meta,
          checked: false,
          hiddenId: c.id,
          enabledByUser: true,
          personalData: c.level === LEVEL_IDENTITY,
        }))
      )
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
  const unique = [...new Set(names)];
  const list = unique.map((n) => `«${n}»`).join(', ');
  return names.length === 1
    ? `${list} se quitó de tu selección porque la volviste a ocultar.`
    : `${list} se quitaron de tu selección porque las volviste a ocultar.`;
}
