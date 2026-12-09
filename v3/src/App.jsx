import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import {
  NEW_ANALYSIS_ID, activeTab, initialTabs, panelDomId, tabDomId, tabLabel, tabsReducer,
} from './controllers/analysisTabs';
import { closeSession, onSessionExpired } from './services/excelApi';
import { MainLayout } from './views/layout/MainLayout';
import { AnalysisTabs, NewAnalysisButton } from './views/layout/AnalysisTabs';
import { ConfirmDialog } from './views/layout/ConfirmDialog';
import { AnalysisWorkspace } from './views/AnalysisWorkspace';

/**
 * v6 · La app trabaja con varios análisis a la vez, cada uno en su pestaña.
 * Todos siguen montados (solo se ve el activo), así cambiar de pestaña no
 * pierde el trabajo de las demás. Con un solo análisis no hay barra de pestañas.
 */
export function App() {
  const [state, dispatch] = useReducer(tabsReducer, undefined, initialTabs);
  const [closing, setClosing] = useState(null); // pestaña que espera confirmación para cerrarse
  const scrollByTab = useRef({});
  const active = activeTab(state);
  const many = state.tabs.length > 1;

  // Si la sesión de un archivo expira, solo su análisis pide volver a cargarlo
  useEffect(() => onSessionExpired((fileId) => dispatch({ type: 'expired', fileId })), []);

  const reportStatus = useCallback((id, patch) => dispatch({ type: 'status', id, patch }), []);

  // Cada pestaña recuerda en qué parte de la página estaba
  const activate = (id) => {
    scrollByTab.current[state.activeId] = window.scrollY;
    dispatch({ type: 'activate', id });
  };
  useEffect(() => {
    window.scrollTo(0, scrollByTab.current[state.activeId] || 0);
  }, [state.activeId]);

  // Agregar o cerrar: el foco pasa a la pestaña que queda activa
  const applyAndFocus = (action) => {
    const next = tabsReducer(state, action);
    scrollByTab.current[state.activeId] = window.scrollY;
    dispatch(action);
    setTimeout(() => {
      document.getElementById(next.tabs.length > 1 ? tabDomId(next.activeId) : NEW_ANALYSIS_ID)?.focus();
    }, 0);
  };
  const add = () => applyAndFocus({ type: 'add' });
  const close = (tab) => {
    closeSession(tab.fileId); // libera su sesión en el servidor
    delete scrollByTab.current[tab.id];
    setClosing(null);
    applyAndFocus({ type: 'close', id: tab.id });
  };
  // Con un análisis cargado se pide confirmación; una pestaña vacía se cierra sin preguntar
  const requestClose = (tab) => (tab.fileId ? setClosing(tab) : close(tab));

  return (
    <MainLayout
      currentStep={active.step}
      personalDataVisible={active.identityVisible > 0}
      headerAction={!many && <NewAnalysisButton count={state.tabs.length} onAdd={add} />}
      tabsBar={many && (
        <AnalysisTabs
          tabs={state.tabs}
          activeId={state.activeId}
          onActivate={activate}
          onAdd={add}
          onRename={(id, name) => dispatch({ type: 'rename', id, name })}
          onRequestClose={requestClose}
        />
      )}
    >
      {state.tabs.map((tab) => (
        <div
          key={tab.id}
          id={panelDomId(tab.id)}
          role={many ? 'tabpanel' : undefined}
          aria-labelledby={many ? tabDomId(tab.id) : undefined}
          className={tab.id === state.activeId ? 'flex-1 flex flex-col' : 'hidden'}
        >
          <AnalysisWorkspace id={tab.id} expired={tab.expired} onStatus={reportStatus} />
        </div>
      ))}

      {closing && (
        <ConfirmDialog
          title={`¿Cerrar «${tabLabel(closing)}»?`}
          acceptLabel="Sí, cerrar"
          onCancel={() => setClosing(null)}
          onConfirm={() => close(closing)}
        >
          <p className="font-semibold text-[#10263c]">
            Se cerrará este análisis con sus columnas elegidas, sus gráficos y su «Mi tablero».
          </p>
          <p>Los demás análisis abiertos no cambian. Tu archivo de Excel no se modifica: puedes volver a cargarlo cuando quieras.</p>
        </ConfirmDialog>
      )}
    </MainLayout>
  );
}

export default App;
