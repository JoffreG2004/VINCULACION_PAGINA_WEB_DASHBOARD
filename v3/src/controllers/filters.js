/**
 * v6 · Reglas de los filtros del gráfico (sin pantalla ni servidor):
 * cuándo un filtro está activo, cómo se lee en su etiqueta, qué avisar si el
 * rango está al revés o fuera de lo que hay en la columna, el máximo de
 * filtros y la búsqueda dentro de una lista de valores.
 * Sirve con cualquier Excel: solo mira el tipo de cada columna.
 */

/** Máximo de filtros que acepta un gráfico. */
export const MAX_FILTERS = 10;
/** Cuántos valores se nombran en una etiqueta antes de resumir con «y N más». */
export const MAX_LABEL_VALUES = 3;

const NUMBER_OPS = { gte: 'desde', gt: 'mayor que', lte: 'hasta', lt: 'menor que', eq: 'igual a' };
const DATE_OPS = { gte: 'desde', lte: 'hasta' };
const ISO_DATE = /^\d{4}-\d{2}-\d{2}/;
const PLAIN_NUMBER = /^[-+]?(\d+[.,]?\d*|[.,]\d+)$/;
const HALF_WRITTEN = /^[-+]?[.,]?$/;

function kindOf(col) {
  const t = col?.inferred_type;
  return t === 'numeric' || t === 'date' ? t : 'categorical';
}

const isBlank = (v) => v === '' || v === null || v === undefined;

/* ---------- Búsqueda en listas de valores ---------- */

/** Texto en minúsculas y sin tildes, para comparar sin fijarse en cómo se escribió. */
export function plainText(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/** Opciones que contienen lo buscado, sin distinguir mayúsculas ni tildes. */
export function searchOptions(options = [], query = '') {
  const q = plainText(query);
  if (!q) return options;
  return options.filter((o) => plainText(o).includes(q));
}

/* ---------- Números escritos a mano ---------- */

/**
 * Convierte lo escrito («12,5», «12.5», « 40 ») al número que se envía («12.5», «40»).
 * Devuelve '' si no es un número simple.
 */
export function parseNumberText(text) {
  const t = String(text ?? '').trim();
  if (!PLAIN_NUMBER.test(t)) return '';
  return t.replace(',', '.').replace(/^\+/, '').replace(/\.$/, '');
}

/** Aviso cuando lo escrito no es un número (no avisa mientras apenas se empieza a escribir). */
export function numberTextProblem(text) {
  const t = String(text ?? '').trim();
  if (HALF_WRITTEN.test(t) || parseNumberText(t) !== '') return '';
  return 'Eso no es un número. Escribe solo cifras, con coma o punto para los decimales (por ejemplo 12,5). Mientras tanto, este filtro no se aplica.';
}

function toNumber(v) {
  if (isBlank(v)) return null;
  const n = Number(String(v).trim().replace(',', '.'));
  return Number.isFinite(n) && String(v).trim() !== '' ? n : null;
}

/** Número para mostrar: con coma decimal y sin separador de miles. */
export function showNumber(v) {
  const n = toNumber(v);
  if (n === null) return isBlank(v) ? '' : String(v);
  return String(Math.round(n * 1e4) / 1e4).replace('.', ',');
}

const toDate = (v) => (ISO_DATE.test(String(v ?? '')) ? String(v).slice(0, 10) : null);

/** Valor del filtro listo para comparar (número o fecha AAAA-MM-DD), o null si falta. */
function readValue(kind, v) {
  return kind === 'date' ? toDate(v) : toNumber(v);
}

const show = (kind, v) => (kind === 'date' ? v : showNumber(v));

/**
 * Rango «entre» ya ordenado y listo para mostrar: [menor, mayor]. Es el mismo
 * orden que usa el servidor al filtrar, así la etiqueta y el subtítulo del
 * gráfico dicen lo mismo aunque se haya escrito al revés. null si falta un valor.
 */
export function orderedRange(f, col) {
  const kind = kindOf(col);
  if (!f || kind === 'categorical') return null;
  const a = readValue(kind, f.value);
  const b = readValue(kind, f.value2);
  if (a === null || b === null) return null;
  const [low, high] = a <= b ? [a, b] : [b, a];
  return [show(kind, low), show(kind, high)];
}

/* ---------- Filtro activo y su etiqueta ---------- */

/**
 * Un filtro está activo cuando ya cambia el resultado: tiene columna y sus
 * valores completos. Uno a medio llenar no filtra nada.
 */
export function isFilterActive(f, col) {
  if (!f || !col) return false;
  const kind = kindOf(col);
  if (kind === 'categorical') {
    return (f.op === 'in' || f.op === 'not_in') && Array.isArray(f.values) && f.values.length > 0;
  }
  const ops = kind === 'date' ? DATE_OPS : NUMBER_OPS;
  if (f.op !== 'between' && !ops[f.op]) return false;
  if (readValue(kind, f.value) === null) return false;
  return f.op !== 'between' || readValue(kind, f.value2) !== null;
}

/** Texto de la etiqueta de un filtro activo («Estado es Activo, Inactivo»); '' si no está activo. */
export function filterLabel(f, col) {
  if (!isFilterActive(f, col)) return '';
  const kind = kindOf(col);
  if (kind === 'categorical') {
    const named = f.values.slice(0, MAX_LABEL_VALUES).join(', ');
    const rest = f.values.length - MAX_LABEL_VALUES;
    const more = rest > 0 ? ` y ${rest} más` : '';
    return `${col.name} ${f.op === 'not_in' ? 'no es' : 'es'} ${named}${more}`;
  }
  const a = readValue(kind, f.value);
  if (f.op === 'between') {
    const [low, high] = orderedRange(f, col); // el servidor ordena el rango igual
    return `${col.name} entre ${low} y ${high}`;
  }
  const word = (kind === 'date' ? DATE_OPS : NUMBER_OPS)[f.op];
  return `${col.name} ${word} ${show(kind, a)}`;
}

/** Filtros activos de un gráfico, en orden, con el texto de su etiqueta. */
export function activeFilters(filters = [], colsByName = {}) {
  return (filters || [])
    .map((f) => ({ id: f.id, col: f.col, text: filterLabel(f, colsByName[f.col]) }))
    .filter((x) => x.text);
}

/* ---------- Mínimo y máximo de la columna ---------- */

function bounds(col) {
  const kind = kindOf(col);
  if (kind === 'categorical') return null;
  const min = readValue(kind, col.min);
  const max = readValue(kind, col.max);
  return min === null || max === null ? null : { kind, min, max };
}

/** «Valores entre 12 y 98» o «Fechas entre 2024-01-03 y 2024-08-20»; '' si no se conocen. */
export function rangeHint(col) {
  const b = bounds(col);
  if (!b) return '';
  return `${b.kind === 'date' ? 'Fechas' : 'Valores'} entre ${show(b.kind, b.min)} y ${show(b.kind, b.max)}`;
}

/**
 * Aviso (no bloquea) cuando el rango está al revés o algún valor queda fuera
 * de lo que hay en la columna. '' si todo está bien o aún no hay nada escrito.
 */
export function rangeWarning(f, col) {
  if (!f || !col) return '';
  const kind = kindOf(col);
  if (kind === 'categorical') return '';
  const a = readValue(kind, f.value);
  const b = f.op === 'between' ? readValue(kind, f.value2) : null;
  if (a !== null && b !== null && a > b) {
    return `El primer valor es mayor que el segundo: se usará el rango entre ${show(kind, b)} y ${show(kind, a)}.`;
  }
  const lim = bounds(col);
  if (!lim) return '';
  const out = [a, b].filter((v) => v !== null && (v < lim.min || v > lim.max));
  if (!out.length) return '';
  const what = kind === 'date' ? 'las fechas' : 'los valores';
  return `${out.map((v) => show(kind, v)).join(' y ')} ${out.length === 1 ? 'queda' : 'quedan'} fuera de ${what} de esta columna (entre ${show(kind, lim.min)} y ${show(kind, lim.max)}).`;
}

/* ---------- Máximo de filtros ---------- */

/** ¿Se puede agregar otro filtro? */
export function canAddFilter(filters = []) {
  return (filters || []).length < MAX_FILTERS;
}

/** Explicación visible cuando ya no se pueden agregar más filtros. */
export const FILTER_LIMIT_TEXT = `Llegaste al máximo de ${MAX_FILTERS} filtros. Quita uno para agregar otro.`;
