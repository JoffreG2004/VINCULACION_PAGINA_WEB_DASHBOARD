/**
 * v6 · Qué columnas de varias hojas son «la misma». Reglas puras, compartidas
 * por la unión de hojas y por la comparación entre análisis.
 *
 * Entrada: hojas tal como las describe el servidor:
 *   [{ sheet_name, columns: [{ name, kind, norm, unit }] }]
 *   kind: 'num' | 'cat' | 'date' · norm: título sin mayúsculas, tildes,
 *   puntuación ni unidades entre paréntesis (lo calcula el servidor).
 *
 * Nunca se empareja en silencio:
 *   - mismo título y mismo tipo            -> se unen solas (es la misma columna);
 *   - título distinto, mismo título normalizado y mismo tipo -> SUGERENCIA que
 *     el usuario acepta o no;
 *   - cualquier otro caso                  -> el usuario las asocia a mano;
 *   - mismo título (o normalizado) con tipos distintos -> no se unen: se explica.
 */

export const KIND_LABEL = { num: 'número', cat: 'texto o categoría', date: 'fecha' };

const byKind = (members) => {
  const kinds = {};
  members.forEach((m) => { (kinds[m.kind] = kinds[m.kind] || []).push(m); });
  return kinds;
};

/** Explica qué hoja difiere cuando una misma columna cambia de tipo entre hojas. */
export function kindConflictDetail(members) {
  const kinds = byKind(members);
  const main = Object.keys(kinds).sort((a, b) => kinds[b].length - kinds[a].length)[0];
  const odd = Object.entries(kinds)
    .filter(([k]) => k !== main)
    .flatMap(([k, list]) => list.map((m) => `en la hoja «${m.sheet}» la columna «${m.column}» es ${KIND_LABEL[k]}`));
  return `En la mayoría de las hojas es ${KIND_LABEL[main]}, pero ${odd.join('; ')}. No se unen: revisa esa hoja o asócialas a mano si corresponde.`;
}

/**
 * manual: columnas unidas que el usuario ya decidió (sugerencias aceptadas o
 * asociaciones a mano): [{ name, columns: { hoja: columna } }].
 *
 * Devuelve:
 *   variables:   [{ name, kind, columns, origin: 'same' | 'manual' }]
 *   suggestions: [{ key, name, kind, columns, titles: [títulos distintos] }]
 *   conflicts:   [{ name, detail, members: [{ sheet, column, kind }] }]
 */
export function matchColumns(sheets = [], manual = []) {
  const kindOf = {};
  sheets = sheets.map((s) => ({ ...s, columns: s.columns || [] }));
  sheets.forEach((s) => s.columns.forEach((c) => { kindOf[`${s.sheet_name}\u001f${c.name}`] = c; }));
  const has = (sheet, column) => !!kindOf[`${sheet}\u001f${column}`];

  // 1) Lo que el usuario ya decidió (solo con columnas que siguen existiendo)
  const used = new Set();
  const variables = [];
  manual.forEach((m) => {
    const columns = Object.fromEntries(Object.entries(m.columns || {}).filter(([sheet, column]) => has(sheet, column)));
    const entries = Object.entries(columns);
    if (!m.name || entries.length === 0) return;
    entries.forEach(([sheet, column]) => used.add(`${sheet}\u001f${column}`));
    variables.push({ name: m.name, kind: kindOf[`${entries[0][0]}\u001f${entries[0][1]}`].kind, columns, origin: 'manual' });
  });
  const takenNames = new Set(variables.map((v) => v.name));

  // 2) Mismo título: es la misma columna (si el tipo coincide)
  const byTitle = new Map();
  sheets.forEach((s) => s.columns.forEach((c) => {
    if (used.has(`${s.sheet_name}\u001f${c.name}`)) return;
    if (!byTitle.has(c.name)) byTitle.set(c.name, []);
    byTitle.get(c.name).push({ sheet: s.sheet_name, column: c.name, kind: c.kind, norm: c.norm });
  }));
  const conflicts = [];
  const same = [];
  byTitle.forEach((members, title) => {
    if (Object.keys(byKind(members)).length > 1) {
      conflicts.push({ name: title, detail: kindConflictDetail(members), members });
      return;
    }
    // si el nombre ya lo usa una asociación del usuario, la columna sigue a la vista con otro nombre;
    // y una columna del archivo titulada igual que el campo de la unión («Hoja») no puede llamarse así
    const name = title === SHEET_FIELD ? FILE_SHEET_COLUMN : takenNames.has(title) ? `${title} (otras hojas)` : title;
    same.push({
      name, kind: members[0].kind, norm: members[0].norm, origin: 'same',
      columns: Object.fromEntries(members.map((m) => [m.sheet, m.column])),
    });
  });

  // 3) Título distinto pero mismo título normalizado: sugerencia (o conflicto si cambia el tipo)
  const byNorm = new Map();
  same.forEach((v) => {
    if (!v.norm) return;
    if (!byNorm.has(v.norm)) byNorm.set(v.norm, []);
    byNorm.get(v.norm).push(v);
  });
  const suggestions = [];
  byNorm.forEach((group, norm) => {
    if (group.length < 2) return;
    const members = group.flatMap((v) => Object.entries(v.columns).map(([sheet, column]) => ({ sheet, column, kind: v.kind })));
    if (new Set(group.map((v) => v.kind)).size > 1) {
      conflicts.push({ name: group.map((v) => `«${v.name}»`).join(' / '), detail: kindConflictDetail(members), members });
      return;
    }
    const sheetsSeen = new Set();
    const overlap = members.some((m) => (sheetsSeen.has(m.sheet) ? true : (sheetsSeen.add(m.sheet), false)));
    if (overlap) return; // dos de esas columnas están en la misma hoja: no pueden ser la misma
    suggestions.push({
      key: `${norm}\u001f${group[0].kind}`,
      name: group[0].name,
      kind: group[0].kind,
      titles: group.map((v) => v.name),
      columns: Object.assign({}, ...group.map((v) => v.columns)),
    });
  });

  return {
    variables: [...variables, ...same.map((v) => ({ name: v.name, kind: v.kind, columns: v.columns, origin: v.origin }))],
    suggestions,
    conflicts,
  };
}

/** Lo que se envía al servidor: [{ name, columns }]. */
export function toUnionVariables(variables = []) {
  return variables.map((v) => ({ name: v.name, columns: v.columns }));
}

/** Hojas que entran por defecto en una unión: todas menos las que parecen consolidado o resumen. */
export function defaultUnionSheets(sheets = []) {
  return sheets.filter((s) => !s.is_possible_summary_sheet).map((s) => s.sheet_name);
}

// Unión de hojas dentro del constructor de gráficos
export const UNION_SHEET = '\u0000hojas-unidas'; // valor interno de «Hoja» cuando se grafican varias juntas
export const UNION_LABEL = 'Varias hojas (unidas)';
/** Nombre que toma, dentro de la unión, una columna del archivo que se titula igual que ese campo. */
export const FILE_SHEET_COLUMN = 'Hoja (columna del archivo)';
export const SHEET_FIELD = 'Hoja';               // campo nuevo que aparece al unir hojas

export const isUnion = (config) => !!config && config.sheet_name === UNION_SHEET;

/** «Hojas unidas: A, B y 3 más» para el subtítulo de un gráfico de varias hojas. */
export function unionSummary(definition) {
  const names = definition?.sheets || [];
  if (names.length === 0) return '';
  const shown = names.slice(0, 3).join(', ');
  return `Hojas unidas: ${shown}${names.length > 3 ? ` y ${names.length - 3} más` : ''}`;
}

/** Subtítulo de un gráfico: hojas unidas (si aplica) y filtros. */
export function chartSubtitle(config, filterTexts = []) {
  const filters = filterTexts.length ? `Filtros: ${filterTexts.join(' · ')}` : 'Sin filtros · todos los registros';
  const sheets = isUnion(config) ? unionSummary(config.union) : '';
  return sheets ? `${sheets} · ${filters}` : filters;
}

/**
 * Columnas reales (hoja, columna) que usa un gráfico de hojas unidas.
 * names: títulos de las columnas unidas que usa el gráfico.
 */
export function unionSourceColumns(definition, names = []) {
  const wanted = new Set(names);
  const sheets = new Set(definition?.sheets || []);
  return (definition?.variables || [])
    .filter((v) => wanted.has(v.name))
    .flatMap((v) => Object.entries(v.columns || {}).filter(([sheet]) => sheets.has(sheet)).map(([sheet, column]) => ({ sheet, column })));
}

/**
 * ¿Se puede armar una asociación hecha a mano? Devuelve '' o el motivo.
 * mapping: { hoja: columna } · sheets: hojas elegidas · variables: las ya unidas.
 */
export function manualProblem(name, mapping, sheets = [], variables = []) {
  const title = String(name || '').trim();
  const entries = Object.entries(mapping || {}).filter(([, column]) => column);
  if (entries.length < 2) return 'Elige la columna en al menos dos hojas.';
  if (!title) return 'Escribe el nombre que tendrá la columna unida.';
  if (title === SHEET_FIELD) return `«${SHEET_FIELD}» ya es el nombre del campo que identifica cada hoja: usa otro nombre.`;
  const members = entries.map(([sheet, column]) => {
    const found = sheets.find((s) => s.sheet_name === sheet)?.columns.find((c) => c.name === column);
    return { sheet, column, kind: found?.kind };
  });
  if (members.some((m) => !m.kind)) return 'Alguna de las columnas elegidas ya no está disponible.';
  if (new Set(members.map((m) => m.kind)).size > 1) return kindConflictDetail(members);
  const clash = variables.find(
    (v) => v.name === title && Object.entries(v.columns).some(([sheet, column]) => (mapping[sheet] || '') !== column)
  );
  if (clash) return `Ya hay una columna unida llamada «${title}»: usa otro nombre.`;
  return '';
}
