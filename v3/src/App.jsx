import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import {
  activeTab, initialTabs, needsCloseConfirmation, panelClassName, panelDomId, tabDomId, tabLabel, tabsReducer,
} from './controllers/analysisTabs';
import { browserStorage, readSaved, writeSaved } from './controllers/savedBoards';
import { closeSession, onSessionExpired } from './services/excelApi';
import { MainLayout } from './views/layout/MainLayout';
import { AnalysisTabs } from './views/layout/AnalysisTabs';
import { ConfirmDialog } from './views/layout/ConfirmDialog';
import { AnalysisWorkspace } from './views/AnalysisWorkspace';

/**
 * v6 · La app trabaja con varios análisis a la vez, cada uno en su pestaña.
 * Todos siguen montados (solo se ve el activo), así cambiar de pestaña no
 * pierde el trabajo de las demás. La barra de pestañas se muestra siempre.
 */
export function App() {
  // Tableros guardados en el navegador al abrir la app: vuelve una pestaña por cada uno
  const [savedAtStart] = useState(() => readSaved(browserStorage()));
  const [state, dispatch] = useReducer(tabsReducer, savedAtStart, initialTabs);
  const [closing, setClosing] = useState(null); // pestaña que espera confirmación para cerrarse
  const scrollByTab = useRef({});
  const active = activeTab(state);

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
    setTimeout(() => document.getElementById(tabDomId(next.activeId))?.focus(), 0);
  };
  const add = () => applyAndFocus({ type: 'add' });
  const close = (tab) => {
    closeSession(tab.fileId); // libera su sesión en el servidor
    writeSaved(browserStorage(), tab.id, null); // y su tablero guardado en el navegador
    delete scrollByTab.current[tab.id];
    setClosing(null);
    applyAndFocus({ type: 'close', id: tab.id });
  };
  // Con un análisis cargado o gráficos guardados se pide confirmación; una pestaña vacía se cierra sin preguntar
  const requestClose = (tab) => (needsCloseConfirmation(tab) ? setClosing(tab) : close(tab));

  return (
    <MainLayout
      currentStep={active.step}
      personalDataVisible={active.identityVisible > 0}
      tabsBar={(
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
          role="tabpanel"
          aria-labelledby={tabDomId(tab.id)}
          inert={tab.id !== state.activeId}
          className={panelClassName(tab.id === state.activeId)}
        >
          <AnalysisWorkspace
            id={tab.id}
            expired={tab.expired}
            customName={tab.renamed ? tab.name : ''}
            initialSaved={savedAtStart[tab.id]}
            onStatus={reportStatus}
          />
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
          {closing.savedCharts > 0 && (
            <p>
              También se {closing.savedCharts === 1 ? 'borrará el gráfico guardado' : `borrarán los ${closing.savedCharts} gráficos guardados`} de
              este análisis en este navegador.
            </p>
          )}
          <p>Los demás análisis abiertos no cambian. Tu archivo de Excel no se modifica: puedes volver a cargarlo cuando quieras.</p>
        </ConfirmDialog>
      )}
    </MainLayout>
  );
}

export default App;
