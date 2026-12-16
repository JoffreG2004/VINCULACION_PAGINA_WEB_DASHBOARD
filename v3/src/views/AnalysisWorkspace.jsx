import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';
import { useWizardController } from '../controllers/useWizardController';
import { useColumnSelection } from '../controllers/useColumnSelection';
import { useHiddenColumns } from '../controllers/useHiddenColumns';
import { closeSession, fetchDerived, fetchHiddenColumns, fetchSessionSummary } from '../services/excelApi';
import { enabledColumns } from '../controllers/hiddenColumns';
import { usesProtectedName } from '../controllers/indicators';
import {
  activeMapping, mergeHealthIndicators, readLearned, rememberTitles, savableMapping, sanitizeMapping,
} from '../controllers/columnMapping';
import { FASTING_COLUMN } from '../config/healthRanges';
import { browserStorage, columnsToSelect, countUnavailable, writeSaved } from '../controllers/savedBoards';
import { SavedBoardNotice } from './SavedBoardNotice';
import { UploadView } from './UploadView';
import { SelectColumnsView } from './SelectColumnsView';
import { PreviewDataView } from './PreviewDataView';
import { DashboardView } from './DashboardView';

/**
 * v6 · Un análisis completo (los 4 pasos) con su propio estado: archivo, sesión
 * en el servidor, columnas elegidas, constructor de gráficos, filtros y «Mi
 * tablero». Hay uno por pestaña y no comparten nada entre sí.
 *
 * onStatus(id, {...}) informa a la barra de pestañas lo que necesita mostrar.
 * expired: la sesión de este análisis ya no existe en el servidor.
 * initialSaved: su «Mi tablero» guardado en el navegador al abrir la app
 *   (solo configuración de gráficos). customName: nombre que le puso el usuario.
 * onSelection(id, { fileId, fileName, groups, protectedIds, resuming }) informa las
 *   columnas elegidas de este análisis (por hoja), para poder compararlo con otros;
 *   protectedIds: sus columnas ocultas por defecto que están habilitadas («hoja::columna»);
 *   resuming: todavía se está recuperando al abrir la app.
 */
export function AnalysisWorkspace({ id, expired = false, customName = '', initialSaved = null, onStatus, onSelection }) {
  const wizard = useWizardController();
  const columnSelection = useColumnSelection();
  const hiddenColumns = useHiddenColumns({
    fileId: wizard.fileId,
    onChange: columnSelection.applyHiddenColumns,
  });

  const fileName = wizard.fileInfo?.name || '';

  // --- «Mi tablero» guardado en el navegador (solo configuración) ---
  const [savedCharts, setSavedCharts] = useState(() => initialSaved?.charts || []);
  // v6 · indicadores definidos por el usuario en este análisis (solo su regla)
  const [indicators, setIndicators] = useState(() => initialSaved?.indicators || []);
  // v7 · qué columna es la edad, la presión, la glicemia… en cada hoja (solo títulos)
  const [mapping, setMapping] = useState(() => initialSaved?.mapping || {});
  const [learned, setLearned] = useState(() => readLearned(browserStorage()));
  // Archivo y columnas del tablero: los del último Dashboard de este análisis
  const [savedFile, setSavedFile] = useState(() => ({
    fileId: initialSaved?.fileId || '',
    fileName: initialSaved?.fileName || '',
    selected: initialSaved?.selected || [],
  }));
  const selectedIds = useMemo(
    () => columnSelection.selectedColumns.map((c) => c.id),
    [columnSelection.selectedColumns]
  );
  // Gráficos guardados que el archivo cargado no puede recuperar (le faltan columnas)
  const unavailable = useMemo(() => {
    if (!wizard.fileId || savedCharts.length === 0) return 0;
    const inFile = new Set([...columnSelection.availableColumns, ...columnSelection.selectedColumns].map((c) => c.id));
    return countUnavailable(savedCharts, inFile);
  }, [wizard.fileId, savedCharts, columnSelection.availableColumns, columnSelection.selectedColumns]);

  // El tablero sigue al archivo en uso, salvo que ninguno de sus gráficos sea de él
  const foreignBoard = savedCharts.length > 0 && unavailable === savedCharts.length;
  if (
    wizard.currentStep === 4 && wizard.fileId && !foreignBoard
    && (savedFile.fileId !== wizard.fileId || savedFile.selected !== selectedIds)
  ) {
    setSavedFile({ fileId: wizard.fileId, fileName, selected: selectedIds });
  }
  // Columnas ocultas por defecto que están habilitadas: sus gráficos no se guardan
  const protectedIds = useMemo(
    () => new Set(enabledColumns(hiddenColumns.sheets || []).map((c) => c.id)),
    [hiddenColumns.sheets]
  );
  // ...ni los indicadores que se apoyan en ellas
  const savableIndicators = useMemo(() => {
    const names = new Set([...protectedIds].map((cid) => cid.slice(cid.indexOf('::') + 2)));
    return indicators.filter((d) => !usesProtectedName(d, indicators, names));
  }, [indicators, protectedIds]);
  // Hojas en uso con todas sus columnas visibles (elegidas o no): de ahí se elige al mapear
  const { selectedColumns, availableColumns, sheetOrder, sheetMetaByName, syncMapped } = columnSelection;
  const mappingGroups = useMemo(() => {
    const used = new Set(selectedColumns.map((c) => c.sheet));
    return sheetOrder.filter((s) => used.has(s)).map((sheet) => ({
      sheet,
      summary: !!sheetMetaByName[sheet]?.is_possible_summary_sheet,
      columns: [...selectedColumns, ...availableColumns].filter((c) => c.sheet === sheet),
    }));
  }, [selectedColumns, availableColumns, sheetOrder, sheetMetaByName]);
  // solo vale lo que existe en el archivo cargado (los Excel pueden variar)
  const currentMapping = useMemo(() => activeMapping(mapping, mappingGroups), [mapping, mappingGroups]);

  // Calcula «Estado de ayuno» en las hojas con la última comida mapeada y deja elegidas las columnas
  const syncDerived = async (next, ids) => {
    const items = Object.entries(next).filter(([, row]) => row.comida)
      .map(([sheet, row]) => ({ sheet_name: sheet, column: row.comida, kind: 'fasting' }));
    const had = [...selectedColumns, ...availableColumns].some((c) => c.name === FASTING_COLUMN);
    const derived = items.length > 0 || had ? (await fetchDerived(wizard.fileId, items)).sheets : [];
    syncMapped(ids, derived.flatMap((s) => s.columns), FASTING_COLUMN);
  };
  const applyMapping = async (wanted) => {
    const next = sanitizeMapping(wanted);
    await syncDerived(next, Object.entries(next).flatMap(([sheet, row]) => Object.entries(row)
      .filter(([role]) => role !== 'comida').map(([, title]) => `${sheet}::${title}`)));
    setMapping(next);
    setIndicators((prev) => mergeHealthIndicators(prev, next, mappingGroups));
    setLearned(rememberTitles(browserStorage(), savableMapping(next, protectedIds)));
  };

  // Al volver a subir un archivo ya mapeado, el servidor todavía no tiene «Estado de ayuno»
  const derivedFor = useRef(null);
  useEffect(() => {
    if (wizard.currentStep !== 4 || !wizard.fileId || derivedFor.current === wizard.fileId) return;
    derivedFor.current = wizard.fileId;
    const pending = Object.entries(currentMapping).some(([sheet, row]) => row.comida
      && !mappingGroups.find((g) => g.sheet === sheet).columns.some((c) => c.name === FASTING_COLUMN));
    if (pending) syncDerived(currentMapping, []).catch(() => undefined);
  }, [wizard.currentStep, wizard.fileId]); // eslint-disable-line react-hooks/exhaustive-deps

  const savedMapping = useMemo(() => savableMapping(mapping, protectedIds), [mapping, protectedIds]);
  useEffect(() => {
    writeSaved(
      browserStorage(),
      id,
      savedCharts.length > 0 || savableIndicators.length > 0 || Object.keys(savedMapping).length > 0
        ? { name: customName, ...savedFile, charts: savedCharts, indicators: savableIndicators, mapping: savedMapping }
        : null
    );
  }, [id, customName, savedCharts, savedFile, savableIndicators, savedMapping]);

  // Al abrir la app: si la sesión del archivo sigue viva, el análisis se retoma
  // en el Dashboard sin volver a subir nada. Si expiró, se queda en el Paso 1.
  const [resuming, setResuming] = useState(() => !!initialSaved?.fileId);
  useEffect(() => {
    if (!initialSaved?.fileId) return undefined;
    let alive = true;
    (async () => {
      try {
        const summary = await fetchSessionSummary(initialSaved.fileId);
        if (!alive || !summary) return;
        const hidden = await fetchHiddenColumns(initialSaved.fileId).catch(() => null);
        if (!alive) return;
        wizard.restoreSession(summary);
        columnSelection.restoreSelection(summary.sheets, hidden?.sheets || [], columnsToSelect(initialSaved));
        wizard.goToStep(4);
      } catch {
        // Sin conexión con el servidor el análisis empieza en el Paso 1
      } finally {
        if (alive) setResuming(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    onStatus?.(id, {
      fileId: wizard.fileId,
      fileName,
      step: wizard.currentStep,
      identityVisible: hiddenColumns.identityVisible,
      savedCharts: savedCharts.length,
    });
  }, [id, onStatus, wizard.fileId, fileName, wizard.currentStep, hiddenColumns.identityVisible, savedCharts.length]);

  // Columnas elegidas en el Paso 2: son las únicas que este análisis ofrece a la Comparación
  // (y, para que la Comparación sepa qué puede guardar, sus columnas ocultas habilitadas
  // y si este análisis todavía se está recuperando)
  useEffect(() => {
    onSelection?.(id, {
      fileId: wizard.fileId,
      fileName,
      groups: columnSelection.groupedSelected,
      indicators,
      protectedIds: [...protectedIds],
      resuming,
    });
  }, [id, onSelection, wizard.fileId, fileName, columnSelection.groupedSelected, protectedIds, resuming, indicators]);

  // Al dejar un archivo (cargar otro) su sesión anterior se libera en el servidor
  const previousFileId = useRef(null);
  useEffect(() => {
    if (previousFileId.current && previousFileId.current !== wizard.fileId) closeSession(previousFileId.current);
    previousFileId.current = wizard.fileId;
  }, [wizard.fileId]);

  // Con un tablero guardado, al cargar el archivo quedan elegidas las columnas que usa
  const onFileUpload = (file) => {
    wizard.handleFileUpload(file, (sheets) => {
      if (savedCharts.length === 0) columnSelection.initFromUpload(sheets);
      else columnSelection.restoreSelection(sheets, [], columnsToSelect({ ...savedFile, charts: savedCharts }));
    });
  };

  // v6 · una vez abierto, el Dashboard se conserva (oculto) mientras se vuelve a
  // elegir columnas: así no se pierden el gráfico en curso ni «Mi tablero».
  const [dashboardFile, setDashboardFile] = useState(null);
  if (wizard.currentStep === 4 && wizard.fileId && dashboardFile !== wizard.fileId) setDashboardFile(wizard.fileId);
  if (!wizard.fileId && dashboardFile) setDashboardFile(null);
  const dashboardKept = !!wizard.fileId && dashboardFile === wizard.fileId;

  const onNextFromColumns = () => {
    const selections = columnSelection.buildPreviewSelections();
    wizard.loadPreviewAndAdvance(selections);
  };

  return (
    <>
      {expired && wizard.fileId && (
        <div role="alert" className="bg-[#fff2e2] border-b border-[#f3d3a6] px-6 py-3">
          <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3 text-sm text-[#7a4300]">
            <p className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              <span>
                <b>La sesión de este análisis expiró.</b> Vuelve a cargar su archivo para seguir trabajando.
                Los demás análisis abiertos no se ven afectados.
              </span>
            </p>
            <button type="button" onClick={wizard.resetToUpload}
              className="bg-white border border-[#f3d3a6] text-[#7a4300] hover:bg-[#fff8ee] px-4 py-2 rounded-lg font-medium text-sm transition-colors">
              Volver a cargar el archivo
            </button>
          </div>
        </div>
      )}

      {!resuming && savedCharts.length > 0 && wizard.currentStep < 4 && (
        <SavedBoardNotice
          charts={savedCharts}
          fileName={savedFile.fileName}
          hasFile={!!wizard.fileId}
          unavailable={unavailable}
          onClear={() => setSavedCharts([])}
        />
      )}

      {resuming && (
        <div role="status" className="flex-1 flex items-center justify-center gap-2 py-24 text-sm text-[#56748d]">
          <Loader2 className="w-4 h-4 animate-spin text-[#1d5b90]" aria-hidden="true" />
          Recuperando tu análisis…
        </div>
      )}

      {!resuming && wizard.currentStep === 1 && (
        <UploadView
          onFileUpload={onFileUpload}
          isUploading={wizard.isUploading}
          uploadError={wizard.uploadError}
        />
      )}

      {wizard.currentStep === 2 && wizard.fileInfo && (
        <SelectColumnsView
          fileInfo={wizard.fileInfo}
          columnState={columnSelection}
          hiddenColumns={hiddenColumns}
          isLoadingPreview={wizard.isLoadingPreview}
          previewError={wizard.previewError}
          onBack={wizard.prevStep}
          onNext={onNextFromColumns}
        />
      )}

      {wizard.currentStep === 3 && wizard.fileInfo && (
        <PreviewDataView
          fileInfo={wizard.fileInfo}
          previewData={wizard.previewData}
          loadingMoreSheet={wizard.loadingMoreSheet}
          onLoadMore={wizard.loadMorePreviewRows}
          onBack={wizard.prevStep}
          onGenerateDashboard={dashboardKept ? () => wizard.goToStep(4) : wizard.generateDashboard}
          returning={dashboardKept}
        />
      )}

      {(wizard.currentStep === 4 || dashboardKept) && wizard.fileInfo && (
        <div className={wizard.currentStep === 4 ? 'contents' : 'hidden'}>
        <DashboardView
          key={wizard.fileId}
          onChangeColumns={() => wizard.goToStep(2)}
          fileId={wizard.fileId}
          fileInfo={wizard.fileInfo}
          groupedSelected={columnSelection.groupedSelected}
          selectedColumnsCount={columnSelection.selectedColumns.length}
          activeChartMenu={wizard.activeChartMenu}
          onToggleChartMenu={wizard.setActiveChartMenu}
          selectedChartTarget={wizard.selectedChartTarget}
          chartData={wizard.chartData}
          isLoadingChart={wizard.isLoadingChart}
          chartError={wizard.chartError}
          onSelectChartColumn={wizard.selectChartColumn}
          onResetToUpload={wizard.resetToUpload}
          savedCharts={savedCharts}
          onSavedChartsChange={setSavedCharts}
          protectedIds={protectedIds}
          mapping={currentMapping}
          mappingGroups={mappingGroups}
          learnedTitles={learned}
          onApplyMapping={applyMapping}
          indicators={indicators}
          onIndicatorsChange={setIndicators}
          unsavedIndicators={indicators.length - savableIndicators.length}
        />
        </div>
      )}
    </>
  );
}
