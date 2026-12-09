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
  };
}

// Identificadores en la página: únicos por análisis
export const NEW_ANALYSIS_ID = 'nuevo-analisis';
export const tabDomId = (id) => `analisis-pestana-${id}`;
export const panelDomId = (id) => `analisis-panel-${id}`;

export function initialTabs() {
  return { tabs: [newTab(1)], activeId: 'a1', nextNumber: 2 };
}

/** Nombre que se muestra: el del usuario, o el del archivo cargado, o «Análisis N». */
export function tabLabel(tab) {
  return tab.renamed ? tab.name : tab.fileName || tab.name;
}

export function canAdd(state) {
  return state.tabs.length < MAX_ANALYSES;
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
      return { tabs: [...state.tabs, tab], activeId: tab.id, nextNumber: state.nextNumber + 1 };
    }
    case 'activate':
      return state.tabs.some((t) => t.id === action.id) && state.activeId !== action.id
        ? { ...state, activeId: action.id }
        : state;
    case 'close': {
      const index = state.tabs.findIndex((t) => t.id === action.id);
      if (index === -1) return state;
      if (state.tabs.length === 1) {
        // Siempre queda un análisis abierto: el último se reemplaza por uno vacío
        const tab = newTab(state.nextNumber);
        return { tabs: [tab], activeId: tab.id, nextNumber: state.nextNumber + 1 };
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
    default:
      return state;
  }
}
