// v3: colores bien distintos entre sí (orden fijo) para que cada grupo se diferencie.
export const CHART_COLORS = [
  '#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17',
  '#6a4ce2', '#ec4647', '#0f9fb5', '#a0522d', '#7c8b00', '#c2185b',
];
export const OTHER_COLOR = '#9fb3be';
export const SINGLE_COLOR = '#1d5b90';
export const HEAT_RAMP = [
  '#f2f7fc', '#dce9f5', '#c4daee', '#a9c8e4', '#8bb4d9', '#6c9ecb',
  '#4f87ba', '#3a72a6', '#2a5f92', '#1d4d7c', '#123b61',
];

export const colorFor = (idx, name) =>
  name === 'Otros' ? OTHER_COLOR : CHART_COLORS[idx % CHART_COLORS.length];

export const fmtNum = (v, dec = 0) =>
  v === null || v === undefined || Number.isNaN(Number(v))
    ? '—'
    : Number(v).toLocaleString('es-EC', { maximumFractionDigits: dec });

// Color estable por grupo: el mismo valor (ej. "Femenino") conserva su color aunque cambie su posición
export const stableColor = (name, idx, order) => {
  const k = order && order.length ? order.indexOf(name) : -1;
  return colorFor(k >= 0 ? k : idx, name);
};
