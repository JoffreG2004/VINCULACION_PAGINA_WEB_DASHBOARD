/**
 * v6 · Indicadores que define el usuario, sin fórmulas. Reglas puras.
 *
 * Un indicador vale para todo el análisis: se puede usar en cada hoja (y en la
 * unión de hojas) que tenga las columnas que necesita. El cálculo lo hace el
 * servidor; aquí solo se arma, valida, describe y guarda la definición.
 *
 *   threshold: { name, type, source, cuts: [n], labels: [n+1], missing_label, by?: { column, cases: [{ values, cuts }] } }
 *   combine:   { name, type, conditions: [{ source, op, value }], mode: 'any' | 'all', labels: [sí, no], missing_label }
 *   ratio:     { name, type, a, b, power: 1 | 2, b_scale }
 *   grade:     (v7) { name, type, parts: [{ source, cuts, min, max }], labels, missing_label, by? }
 *              varias columnas con los mismos grupos: vale el grupo más alto.
 *
 * `aliases` (v7): { nombre común: { hoja: título real } }, lo que el usuario mapeó.
 * `health` (v7): lo creó el mapeo; al volver a mapear se reemplaza.
 *
 * Un valor exactamente igual a un corte pertenece al grupo de arriba («o más»).
 */

export const MAX_INDICATORS = 30;
export const MAX_CUTS = 8;
export const TYPE_LABEL = { threshold: 'Por umbral', combine: 'Combina columnas', ratio: 'Razón entre columnas', grade: 'Rangos de salud' };
export const OP_LABEL = { '>=': 'es igual o mayor que', '>': 'es mayor que', '<=': 'es igual o menor que', '<': 'es menor que' };
const OP_SHORT = { '>=': '≥', '>': '>', '<=': '≤', '<': '<' };

const text = (v, max = 120) => (v === undefined || v === null ? '' : String(v).trim().slice(0, max));

/** Número escrito por el usuario (acepta coma decimal). null si no es un número. */
export function parseNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const clean = String(value ?? '').trim().replace(/\s/g, '').replace(',', '.');
  if (clean === '' || !/^-?\d*\.?\d+$/.test(clean)) return null;
  const n = Number(clean);
  return Number.isFinite(n) ? n : null;
}

export const fmt = (n) => Number(n).toLocaleString('es-EC', { maximumFractionDigits: 4 });

let seq = 0;
export const newIndicatorId = () => `i${Date.now().toString(36)}${(seq++).toString(36)}`;

function sanitizeAliases(raw) {
  if (!raw || typeof raw !== 'object') return {};
  return Object.fromEntries(Object.entries(raw).slice(0, 12).map(([name, bySheet]) => [
    text(name), Object.fromEntries(Object.entries(bySheet && typeof bySheet === 'object' ? bySheet : {}).slice(0, 60)
      .map(([sheet, title]) => [String(sheet).slice(0, 200), String(title).slice(0, 200)])),
  ]));
}

/** Solo los campos de la definición, con límites. null si no tiene forma de indicador. */
export function sanitizeIndicator(raw) {
  if (!raw || typeof raw !== 'object' || !TYPE_LABEL[raw.type]) return null;
  const numbers = (list, max) => (Array.isArray(list) ? list : []).slice(0, max).map(parseNumber).filter((n) => n !== null);
  const aliases = sanitizeAliases(raw.aliases);
  const base = {
    id: text(raw.id, 40) || newIndicatorId(), name: text(raw.name), type: raw.type,
    ...(Object.keys(aliases).length ? { aliases } : {}), ...(raw.health ? { health: true } : {}),
  };
  if (!base.name) return null;
  if (raw.type === 'ratio') {
    const scale = parseNumber(raw.b_scale);
    return { ...base, a: text(raw.a, 200), b: text(raw.b, 200), power: Number(raw.power) === 2 ? 2 : 1, b_scale: scale && scale > 0 ? scale : 1 };
  }
  const labels = (Array.isArray(raw.labels) ? raw.labels : []).slice(0, MAX_CUTS + 1).map((l) => text(l, 60));
  const missing = text(raw.missing_label, 60);
  if (raw.type === 'combine') {
    return {
      ...base,
      mode: raw.mode === 'all' ? 'all' : 'any',
      conditions: (Array.isArray(raw.conditions) ? raw.conditions : []).slice(0, 3).map((c) => ({
        source: text(c?.source, 200), op: OP_LABEL[c?.op] ? c.op : '>=', value: parseNumber(c?.value) ?? 0,
      })),
      labels: labels.slice(0, 2),
      missing_label: missing,
    };
  }
  const by = raw.by && typeof raw.by === 'object' && text(raw.by.column, 200)
    ? {
      column: text(raw.by.column, 200),
      cases: (Array.isArray(raw.by.cases) ? raw.by.cases : []).slice(0, 10).map((c) => ({
        values: (Array.isArray(c?.values) ? c.values : []).slice(0, 50).map((v) => text(v, 200)),
        cuts: numbers(c?.cuts, MAX_CUTS),
      })),
    }
    : null;
  if (raw.type === 'grade') {
    const parts = (Array.isArray(raw.parts) ? raw.parts : []).slice(0, 3).map((p) => ({
      source: text(p?.source, 200), cuts: numbers(p?.cuts, MAX_CUTS), min: parseNumber(p?.min), max: parseNumber(p?.max),
    })).filter((p) => p.source);
    return parts.length ? { ...base, parts, labels, missing_label: missing, ...(by ? { by } : {}) } : null;
  }
  return { ...base, source: text(raw.source, 200), cuts: numbers(raw.cuts, MAX_CUTS), labels, missing_label: missing, ...(by ? { by } : {}) };
}

export function sanitizeIndicators(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : []).slice(0, MAX_INDICATORS).map(sanitizeIndicator).filter((d) => {
    if (!d || seen.has(d.name)) return false;
    seen.add(d.name);
    return true;
  });
}

/** Columnas (o indicadores) en que se apoya directamente una definición. */
export function sourcesOf(def) {
  if (!def) return [];
  if (def.type === 'ratio') return [def.a, def.b].filter(Boolean);
  if (def.type === 'combine') return (def.conditions || []).map((c) => c.source).filter(Boolean);
  // la columna de `by` es opcional en los rangos: sin ella se usan los cortes generales
  if (def.type === 'grade') return (def.parts || []).map((p) => p.source).filter(Boolean);
  return [def.source, def.by?.column].filter(Boolean);
}

/**
 * Columnas del archivo que hay detrás de un indicador (también a través de otro indicador).
 * sheet (v7): en esa hoja se devuelven los títulos reales que mapeó el usuario.
 */
export function rootSources(def, all = [], sheet = null) {
  const byName = Object.fromEntries(all.map((d) => [d.name, d]));
  const out = new Set();
  const visit = (d, depth) => sourcesOf(d).forEach((name) => {
    if (byName[name] && byName[name] !== d && depth < 5) visit(byName[name], depth + 1);
    else out.add((sheet !== null && d.aliases?.[name]?.[sheet]) || name);
  });
  visit(def, 0);
  return [...out];
}

/** De todos los indicadores, los que hacen falta para calcular los nombres usados (en orden). */
export function neededIndicators(all = [], usedNames = []) {
  const byName = Object.fromEntries(all.map((d) => [d.name, d]));
  const keep = new Set();
  const visit = (name, depth) => {
    const d = byName[name];
    if (!d || keep.has(name) || depth > 5) return;
    keep.add(name);
    sourcesOf(d).forEach((s) => visit(s, depth + 1));
  };
  usedNames.forEach((n) => visit(n, 0));
  return all.filter((d) => keep.has(d.name));
}

/** Indicadores que dejarían de funcionar si se quita o renombra este. */
export function dependentsOf(all = [], name) {
  return all.filter((d) => d.name !== name && sourcesOf(d).includes(name)).map((d) => d.name);
}

/** ¿Usa alguna columna oculta por defecto que el usuario habilitó? (no se guarda en el navegador) */
export function usesProtectedName(def, all, protectedNames) {
  const titles = [def, ...neededIndicators(all, sourcesOf(def))]
    .flatMap((d) => Object.values(d.aliases || {}).flatMap((bySheet) => Object.values(bySheet)));
  return [...rootSources(def, all), ...titles].some((name) => protectedNames.has(name));
}

const cutRanges = (cuts, labels) => labels.map((label, i) => {
  if (cuts.length === 0) return `«${label}»`;
  if (i === 0) return `menor de ${fmt(cuts[0])}: «${label}»`;
  if (i === cuts.length) return `${fmt(cuts[i - 1])} o más: «${label}»`;
  return `de ${fmt(cuts[i - 1])} a menos de ${fmt(cuts[i])}: «${label}»`;
});

/** Como cutRanges, pero dos cortes iguales dejan vacío el grupo de en medio y no se nombra. */
function gradeRanges(cuts = [], labels = []) {
  return labels.map((label, i) => {
    if (i > 0 && i < cuts.length && cuts[i] === cuts[i - 1]) return '';
    if (i === 0) return `menos de ${fmt(cuts[0])} «${label}»`;
    if (i === cuts.length) return `${fmt(cuts[i - 1])} o más «${label}»`;
    return `de ${fmt(cuts[i - 1])} a menos de ${fmt(cuts[i])} «${label}»`;
  }).filter(Boolean).join(' · ');
}

/** El corte que usa el indicador, en palabras. Siempre se muestra junto al indicador. */
export function ruleText(def) {
  if (!def) return '';
  if (def.type === 'ratio') {
    const divisor = def.b_scale && def.b_scale !== 1 ? `(«${def.b}» ÷ ${fmt(def.b_scale)})` : `«${def.b}»`;
    return `«${def.a}» ÷ ${divisor}${def.power === 2 ? '²' : ''}. Si el divisor es cero o falta un dato, queda sin dato.`;
  }
  const missing = def.missing_label ? ` Sin dato numérico: «${def.missing_label}».` : ' Los registros sin dato numérico quedan fuera.';
  if (def.type === 'combine') {
    const conds = (def.conditions || []).map((c) => `«${c.source}» ${OP_SHORT[c.op] || c.op} ${fmt(c.value)}`);
    const joiner = def.mode === 'all' ? ' y ' : ' o ';
    return `Si ${conds.join(joiner)}: «${def.labels?.[0] || ''}»; si no: «${def.labels?.[1] || ''}».${missing}`;
  }
  if (def.type === 'grade') {
    const own = (def.parts || []).map((p) => `«${p.source}»: ${gradeRanges(p.cuts, def.labels || [])}.`);
    const cases = (def.by?.cases || []).map((c) => `Si «${def.by.column}» es ${c.values.map((v) => `«${v}»`).join(' o ')}: ${gradeRanges(c.cuts, def.labels || [])}.`);
    const general = cases.length ? [...cases, `En los demás casos, ${own[0]}`] : own;
    return `${general.join(' ')}${(def.parts || []).length > 1 ? ' Vale el grupo más alto.' : ''}${missing}`;
  }
  const parts = [];
  if ((def.cuts || []).length) parts.push(`«${def.source}»: ${cutRanges(def.cuts, def.labels || []).join(' · ')}.`);
  (def.by?.cases || []).forEach((c) => {
    parts.push(`Cuando «${def.by.column}» es ${c.values.map((v) => `«${v}»`).join(' o ')}, «${def.source}»: ${cutRanges(c.cuts, def.labels || []).join(' · ')}.`);
  });
  return `${parts.join(' ')}${missing}`;
}

/**
 * ¿Está completa la definición? Devuelve '' o el motivo en palabras simples.
 * takenNames: nombres que no puede usar (columnas del archivo y otros indicadores).
 */
export function indicatorProblem(def, takenNames = []) {
  if (!def) return 'Indicador no válido.';
  const name = text(def.name);
  if (!name) return 'Escribe un nombre para el indicador.';
  if (name === 'Hoja' || takenNames.includes(name)) return `Ya existe una columna llamada «${name}»: usa otro nombre.`;
  if (def.type === 'ratio') {
    if (!def.a || !def.b) return 'Elige las dos columnas numéricas.';
    if (!(parseNumber(def.b_scale) > 0)) return 'El ajuste del divisor debe ser un número mayor que cero.';
    return '';
  }
  const labels = (def.labels || []).map((l) => text(l, 60));
  if (def.type === 'combine') {
    const conds = def.conditions || [];
    if (conds.length < 2 || conds.some((c) => !c.source)) return 'Elige la columna de cada condición.';
    if (conds.some((c) => parseNumber(c.value) === null)) return 'Escribe el número de cada condición.';
    if (labels.length !== 2 || labels.some((l) => !l)) return 'Escribe el nombre de los dos grupos.';
    if (labels[0] === labels[1]) return 'Los dos grupos no pueden llamarse igual.';
    if (def.missing_label && labels.includes(text(def.missing_label, 60))) return 'El grupo «sin dato» no puede llamarse igual que otro grupo.';
    return '';
  }
  if (!def.source) return 'Elige la columna numérica.';
  const cuts = def.cuts || [];
  const cases = def.by?.cases || [];
  if (def.by && !def.by.column) return 'Elige la columna que cambia el corte.';
  if (cuts.length === 0 && cases.length === 0) return 'Define al menos un corte.';
  const ordered = (list) => list.every((c, i) => parseNumber(c) !== null && (i === 0 || parseNumber(c) > parseNumber(list[i - 1])));
  if (!ordered(cuts)) return 'Los cortes deben ser números, de menor a mayor y sin repetir.';
  const count = cuts.length || cases[0]?.cuts.length || 0;
  for (const c of cases) {
    if (!c.values?.length) return 'Marca al menos un valor en cada caso.';
    if (c.cuts.length !== count || !ordered(c.cuts)) return 'Cada caso necesita sus cortes: números, de menor a mayor, la misma cantidad en todos.';
  }
  if (labels.length !== count + 1 || labels.some((l) => !l)) return `Escribe el nombre de cada uno de los ${count + 1} grupos.`;
  if (new Set(labels).size !== labels.length) return 'Dos grupos no pueden llamarse igual.';
  if (def.missing_label && labels.includes(text(def.missing_label, 60))) return 'El grupo «sin dato» no puede llamarse igual que otro grupo.';
  return '';
}

// --- Plantillas (configuración en src/config/indicatorTemplates.js) --------- //

/** ¿Está completo lo que el usuario debe asociar para usar la plantilla? '' o el motivo. */
export function templateProblem(template, roles = {}, groups = {}, options = {}) {
  for (const role of template.roles || []) {
    if (!roles[role.key]) return `Elige: ${role.label.toLowerCase()}.`;
    for (const group of role.groups || []) {
      if (!(groups[group.key] || []).length) return `Marca los ${group.label.toLowerCase()}.`;
    }
  }
  const chosen = (template.roles || []).map((r) => roles[r.key]);
  if (new Set(chosen).size !== chosen.length) return 'Cada papel necesita una columna distinta.';
  const groupKeys = (template.roles || []).flatMap((r) => (r.groups || []).map((g) => g.key));
  const all = groupKeys.flatMap((k) => groups[k] || []);
  if (new Set(all).size !== all.length) return 'Un mismo valor no puede estar en dos grupos.';
  for (const option of template.options || []) {
    if (options[option.key] === undefined || options[option.key] === '') return `Indica: ${option.label.toLowerCase()}.`;
  }
  return '';
}

/**
 * Crea los indicadores de una plantilla con las columnas que asoció el usuario.
 * Si un nombre ya está en uso se le agrega un número. Los indicadores creados
 * son normales: se pueden editar o quitar.
 */
export function instantiateTemplate(template, roles = {}, groups = {}, options = {}, takenNames = []) {
  const taken = new Set(takenNames);
  const renamed = {};
  const resolve = (value) => {
    if (Array.isArray(value)) return value.map(resolve);
    if (value && typeof value === 'object') {
      if ('role' in value) return roles[value.role] || '';
      if ('group' in value) return [...(groups[value.group] || [])];
      if ('option' in value) return Number(options[value.option]);
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolve(v)]));
    }
    return typeof value === 'string' && renamed[value] ? renamed[value] : value;
  };
  return (template.indicators || []).map((raw) => {
    let name = raw.name;
    for (let n = 2; taken.has(name); n += 1) name = `${raw.name} (${n})`;
    taken.add(name);
    if (name !== raw.name) renamed[raw.name] = name;
    return sanitizeIndicator({ ...resolve(raw), name, id: newIndicatorId() });
  });
}
