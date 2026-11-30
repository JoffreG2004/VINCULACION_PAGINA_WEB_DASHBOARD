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
