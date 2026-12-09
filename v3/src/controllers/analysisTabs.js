/**
 * v6 · Varios análisis en pestañas. Reglas puras sobre la lista de análisis
 * abiertos: cada uno tiene su archivo, su sesión en el servidor y su estado.
 * Aquí solo vive lo que la barra de pestañas necesita saber de cada uno.
 */

export const MAX_ANALYSES = 6;
const MAX_NAME_LENGTH = 40;

function newTab(number) {
  return {
    id: `a${number}`,
    name: `Análisis ${number}`,
    renamed: false,       // el usuario le puso nombre: ya no cambia solo
    fileId: null,
    fileName: '',
    step: 1,
    identityVisible: 0,   // columnas que identifican a personas visibles ahora
    expired: false,       // su sesión en el servidor ya no existe
    savedCharts: 0,       // gráficos de su «Mi tablero» guardados en el navegador
  };
}

// Identificadores en la página: únicos por análisis
export const NEW_ANALYSIS_ID = 'nuevo-analisis';
export const tabDomId = (id) => `analisis-pestana-${id}`;
export const panelDomId = (id) => `analisis-panel-${id}`;

// Pestaña «Comparación»: es una sola, no cuenta como análisis y no se renombra
export const COMPARE_ID = 'comparacion';
export const COMPARE_LABEL = 'Comparación';

/**
 * Pestañas al abrir la app. Sin nada guardado hay un análisis vacío. Si hay
 * tableros guardados en el navegador ({ [id]: { name, charts } }), vuelve una
 * pestaña por cada uno, con su mismo identificador y su nombre.
 *
 * reserved: identificadores que ya tienen dueño aunque su pestaña no vuelva (las
 * fuentes de la Comparación guardada). Un análisis nuevo nunca recibe uno de
 * ellos: así no ocupa el lugar de una fuente que todavía no regresó.
 */
export function initialTabs(saved = {}, reserved = []) {
  const numberOf = (id) => Number(String(id).slice(1));
  const isNumber = (n) => Number.isInteger(n) && n > 0;
  const taken = (reserved || []).filter((id) => /^a\d+$/.test(String(id))).map(numberOf).filter(isNumber);
  const after = (n) => Math.max(n, ...taken) + 1;
  const numbers = Object.keys(saved || {})
    .map(numberOf)
    .filter(isNumber)
    .sort((a, b) => a - b)
    .slice(0, MAX_ANALYSES);
  if (numbers.length === 0) {
    // sin tableros guardados se empieza con un análisis vacío, en un número que nadie tenga
    const first = taken.length ? after(0) : 1;
    return { tabs: [newTab(first)], activeId: `a${first}`, nextNumber: first + 1, compareOpen: false };
  }
  const tabs = numbers.map((n) => {
    const record = saved[`a${n}`];
    const name = String(record.name || '').trim().slice(0, MAX_NAME_LENGTH);
    return { ...newTab(n), ...(name ? { name, renamed: true } : {}), savedCharts: (record.charts || []).length };
  });
  return { tabs, activeId: tabs[0].id, nextNumber: after(numbers[numbers.length - 1]), compareOpen: false };
}

/** Cerrar pide confirmación si hay algo que perder: un archivo cargado o gráficos guardados. */
export function needsCloseConfirmation(tab) {
  return !!tab.fileId || tab.savedCharts > 0;
}

/** Nombre que se muestra: el del usuario, o el del archivo cargado, o «Análisis N». */
export function tabLabel(tab) {
  return tab.renamed ? tab.name : tab.fileName || tab.name;
}

/** El único análisis, si está vacío, no se puede cerrar: no habría nada que cerrar. */
export function canClose(tabs, tab) {
  return tabs.length > 1 || !!tab.fileId || tab.savedCharts > 0;
}

/**
 * Clases del panel de un análisis. El que no se ve sigue montado y conserva su
 * ancho (fuera del flujo y sin altura), para que sus gráficos no se queden sin
 * tamaño mientras está oculto.
 */
export function panelClassName(isActive) {
  return isActive
    ? 'flex-1 flex flex-col'
    : 'absolute inset-x-0 top-0 h-0 overflow-hidden invisible flex flex-col';
}

export function canAdd(state) {
  return state.tabs.length < MAX_ANALYSES;
}

/**
 * Se puede comparar cuando hay al menos dos análisis con datos: archivo cargado
 * y al menos una columna elegida. sources: { [id del análisis]: { groups: [{ sheet, columns }] } }.
 */
export function canCompare(tabs, sources = {}) {
  const withData = (tabs || []).filter(
    (t) => !!t.fileId && ((sources || {})[t.id]?.groups || []).some((g) => (g.columns || []).length > 0)
  );
  return withData.length >= 2;
}

/** ¿Está a la vista la pestaña «Comparación»? */
export function isCompareActive(state) {
  return !!state.compareOpen && state.activeId === COMPARE_ID;
}

export function activeTab(state) {
  return state.tabs.find((t) => t.id === state.activeId) || state.tabs[0];
}

const update = (state, id, change) => {
  let changed = false;
  const tabs = state.tabs.map((t) => {
    if (t.id !== id) return t;
    const next = change(t);
    if (next !== t) changed = true;
    return next;
  });
  return changed ? { ...state, tabs } : state;
};

export function tabsReducer(state, action) {
  switch (action.type) {
    case 'add': {
      if (!canAdd(state)) return state;
      const tab = newTab(state.nextNumber);
      return { ...state, tabs: [...state.tabs, tab], activeId: tab.id, nextNumber: state.nextNumber + 1 };
    }
    case 'activate':
      return (state.tabs.some((t) => t.id === action.id) || (action.id === COMPARE_ID && !!state.compareOpen))
        && state.activeId !== action.id
        ? { ...state, activeId: action.id }
        : state;
    case 'close': {
      const index = state.tabs.findIndex((t) => t.id === action.id);
      if (index === -1) return state;
      if (state.tabs.length === 1) {
        // Siempre queda un análisis abierto: el último se reemplaza por uno vacío
        const tab = newTab(state.nextNumber);
        // Si se estaba viendo la Comparación, se sigue viendo
        return { ...state, tabs: [tab], activeId: isCompareActive(state) ? COMPARE_ID : tab.id, nextNumber: state.nextNumber + 1 };
      }
      const tabs = state.tabs.filter((t) => t.id !== action.id);
      const activeId = state.activeId === action.id ? tabs[Math.min(index, tabs.length - 1)].id : state.activeId;
      return { ...state, tabs, activeId };
    }
    case 'rename': {
      const name = String(action.name || '').trim().slice(0, MAX_NAME_LENGTH);
      return update(state, action.id, (t) => {
        // Sin texto vuelve al nombre automático
        if (!name) return t.renamed ? { ...t, renamed: false, name: `Análisis ${t.id.slice(1)}` } : t;
        return name === tabLabel(t) ? t : { ...t, name, renamed: true };
      });
    }
    case 'status':
      // Lo que cada análisis informa de sí mismo (archivo, paso, datos personales visibles)
      return update(state, action.id, (t) => {
        const patch = action.patch || {};
        const next = { ...t, ...patch };
        if (next.fileId !== t.fileId) next.expired = false;
        return Object.keys(next).every((k) => next[k] === t[k]) ? t : next;
      });
    case 'expired': {
      const tab = state.tabs.find((t) => t.fileId && t.fileId === action.fileId);
      return tab ? update(state, tab.id, (t) => (t.expired ? t : { ...t, expired: true })) : state;
    }
    case 'open-compare':
      // Una sola pestaña de Comparación: si ya existe, solo se activa
      return isCompareActive(state) ? state : { ...state, compareOpen: true, activeId: COMPARE_ID };
    case 'close-compare': {
      // Cerrar la Comparación no toca los análisis: se vuelve al último de la barra
      if (!state.compareOpen) return state;
      const activeId = state.activeId === COMPARE_ID ? state.tabs[state.tabs.length - 1].id : state.activeId;
      return { ...state, compareOpen: false, activeId };
    }
    default:
      return state;
  }
}
