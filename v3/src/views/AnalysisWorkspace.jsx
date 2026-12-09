import { useEffect, useRef } from 'react';
import { AlertCircle } from 'lucide-react';
import { useWizardController } from '../controllers/useWizardController';
import { useColumnSelection } from '../controllers/useColumnSelection';
import { useHiddenColumns } from '../controllers/useHiddenColumns';
import { closeSession } from '../services/excelApi';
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
 */
export function AnalysisWorkspace({ id, expired = false, onStatus }) {
  const wizard = useWizardController();
  const columnSelection = useColumnSelection();
  const hiddenColumns = useHiddenColumns({
    fileId: wizard.fileId,
    onChange: columnSelection.applyHiddenColumns,
  });

  const fileName = wizard.fileInfo?.name || '';
  useEffect(() => {
    onStatus?.(id, {
      fileId: wizard.fileId,
      fileName,
      step: wizard.currentStep,
      identityVisible: hiddenColumns.identityVisible,
    });
  }, [id, onStatus, wizard.fileId, fileName, wizard.currentStep, hiddenColumns.identityVisible]);

  // Al dejar un archivo (cargar otro) su sesión anterior se libera en el servidor
  const previousFileId = useRef(null);
  useEffect(() => {
    if (previousFileId.current && previousFileId.current !== wizard.fileId) closeSession(previousFileId.current);
    previousFileId.current = wizard.fileId;
  }, [wizard.fileId]);

  const onFileUpload = (file) => {
    wizard.handleFileUpload(file, columnSelection.initFromUpload);
  };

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

      {wizard.currentStep === 1 && (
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
          onGenerateDashboard={wizard.generateDashboard}
        />
      )}

      {wizard.currentStep === 4 && wizard.fileInfo && (
        <DashboardView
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
        />
      )}
    </>
  );
}
