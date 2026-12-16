// v3 · Nombres legibles en títulos: "GLUCOSA (MG/DL)" -> "glucosa (mg/dl)"; siglas cortas (IMC) se respetan.
const SHORT_ACRONYM = /^[A-ZÁÉÍÓÚÑ]{2,3}$/;

export function lowerName(s = '') {
  const letters = s.replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ]/g, '');
  if (SHORT_ACRONYM.test(s.trim())) return s.trim();
  if (letters && letters === letters.toUpperCase()) return s.toLowerCase();
  return s.charAt(0).toLowerCase() + s.slice(1);
}

export function niceName(s = '') {
  const l = lowerName(s);
  return SHORT_ACRONYM.test(l) ? l : l.charAt(0).toUpperCase() + l.slice(1);
}

// v6 · Notas al pie de un gráfico
/** Por qué faltan grupos: los que tienen menos de 3 registros se ocultan. */
export function suppressedNote(count) {
  return count === 1
    ? '1 grupo tiene menos de 3 registros y se ocultó por privacidad («<3»). Pasa más con hojas pequeñas: prueba a unir hojas o agrupar por otra columna.'
    : `${count} grupos tienen menos de 3 registros y se ocultaron por privacidad («<3»). Pasa más con hojas pequeñas: prueba a unir hojas o agrupar por otra columna.`;
}

/** Valores que no son números dentro de la columna medida. */
export function nonNumericNote(count, measure = '') {
  const where = measure ? ` (${measure})` : '';
  return count === 1
    ? `1 valor de la columna medida${where} no es un número: se cuenta como «sin dato numérico» y no entra en promedios ni rangos.`
    : `${count} valores de la columna medida${where} no son números: se cuentan como «sin dato numérico» y no entran en promedios ni rangos.`;
}
