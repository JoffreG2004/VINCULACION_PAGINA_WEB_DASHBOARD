import { useId, useState } from 'react';
import { FileSpreadsheet, Loader2, Table2, Rows3, Columns3 } from 'lucide-react';

/**
 * Paso 3 · Previsualización (v3: una pestaña por hoja).
 */

function renderCellValue(val) {
  if (val === null || val === undefined || val === '') {
    return <span className="text-[#aec3d3]">—</span>;
  }
  return String(val);
}

function SheetTable({ sheet, loadingMoreSheet, onLoadMore }) {
  const isLoadingThis = loadingMoreSheet === sheet.sheet_name;
  return (
    <div className="bg-white rounded-b-2xl rounded-tr-2xl border border-[#c9dceb] overflow-hidden shadow-card">
      <div className="px-6 py-3.5 bg-[#f7fafd] border-b border-[#e3edf6] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-lg bg-[#e6f0fa] text-[#1d5b90] flex items-center justify-center shrink-0">
            <Table2 className="w-4 h-4" />
          </span>
          <span className="text-base font-bold text-[#10263c] truncate">{sheet.sheet_name}</span>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 bg-white border border-[#dbe7f1] text-[#23415e] px-2.5 py-1 rounded-full font-semibold">
            <Columns3 className="w-3.5 h-3.5 text-[#1d5b90]" />
            {sheet.columns.length} {sheet.columns.length === 1 ? 'columna' : 'columnas'}
          </span>
          <span className="inline-flex items-center gap-1.5 bg-white border border-[#dbe7f1] text-[#23415e] px-2.5 py-1 rounded-full font-semibold">
            <Rows3 className="w-3.5 h-3.5 text-[#1d5b90]" />
            {sheet.rows.length} de {sheet.total_rows} registros
          </span>
        </div>
      </div>

      <div className="max-h-[460px] overflow-auto custom-scrollbar">
        <table className="w-full border-collapse text-left">
          <thead className="sticky top-0 z-10 bg-[#e6f0fa]">
            <tr className="border-b border-[#cfe0ed]">
              <th scope="col" className="px-4 py-3 text-[11px] font-semibold text-[#56748d] w-12">#</th>
              {sheet.columns.map((colName) => (
                <th key={colName} scope="col" className="px-5 py-3 text-xs font-semibold text-[#10263c] whitespace-nowrap">
                  {colName}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sheet.rows.map((row, rowIdx) => (
              <tr key={`${sheet.sheet_name}-${rowIdx}`}
                className="border-b border-[#eef3f8] last:border-b-0 text-sm text-[#23415e] odd:bg-white even:bg-[#fbfdff] hover:bg-[#f0f6fc] transition-colors">
                <td className="px-4 py-3 text-xs text-[#8aa3b8] tabular-nums">{rowIdx + 1}</td>
                {sheet.columns.map((colName, colIdx) => (
                  <td key={`${rowIdx}-${colName}`}
                    className={`px-5 py-3 whitespace-nowrap ${colIdx === 0 ? 'font-medium text-[#10263c]' : ''}`}>
                    {renderCellValue(row[colName])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="px-6 py-3.5 bg-white border-t border-[#e3edf6] flex flex-wrap items-center justify-between gap-3 text-xs text-[#56748d]">
        <span>Mostrando {sheet.rows.length} de {sheet.total_rows} registros de esta hoja</span>
        {sheet.has_more ? (
          <button type="button" onClick={() => onLoadMore(sheet.sheet_name, sheet.columns)} disabled={isLoadingThis}
            className="bg-[#e6f0fa] hover:bg-[#d8e7f3] text-[#1d5b90] font-semibold px-3.5 py-1.5 rounded-lg inline-flex items-center gap-1.5 transition-colors disabled:opacity-60">
            {isLoadingThis && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>Cargar más registros</span>
          </button>
        ) : (
          <span className="font-medium">Todos los registros visibles</span>
        )}
      </div>
    </div>
  );
}

export function PreviewDataView({ fileInfo, previewData, loadingMoreSheet, onLoadMore, onBack, onGenerateDashboard, returning = false }) {
  const sheets = previewData?.sheets_preview || [];
  const [activeName, setActiveName] = useState(sheets[0]?.sheet_name);
  const uid = useId(); // con varios análisis abiertos hay una vista previa por cada uno
  if (!previewData) return null;
  const active = sheets.find((s) => s.sheet_name === activeName) || sheets[0];

  const onTabKey = (e, idx) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const next = (idx + (e.key === 'ArrowRight' ? 1 : -1) + sheets.length) % sheets.length;
    setActiveName(sheets[next].sheet_name);
    document.getElementById(`${uid}tab-${next}`)?.focus();
  };

  return (
    <section className="max-w-6xl w-full mx-auto px-6 pb-12">
      <div>
        <h1 className="text-2xl font-bold text-[#10263c]">Previsualización de filas y columnas</h1>
        <p className="text-sm text-[#56748d] mt-1">
          {sheets.length > 1
            ? 'Cada hoja está en su propia pestaña. Revisa los datos limpios antes de generar tu dashboard.'
            : 'Comprueba la selección antes de generar tu dashboard.'}
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
          <div className="bg-[#e6f0fa] text-[#1d5b90] px-4 py-2 rounded-full text-sm font-medium inline-flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4" strokeWidth={2} />
            <span>Archivo seleccionado: {previewData.file_name}</span>
          </div>
          <p className="text-sm text-[#56748d]">
            {sheets.length} {sheets.length === 1 ? 'hoja seleccionada' : 'hojas seleccionadas'} · {previewData.total_selected_columns} columnas
          </p>
        </div>
      </div>

      {active && (
        <div className="mt-6">
          {/* Pestañas por hoja */}
          <div role="tablist" aria-label="Hojas del archivo" className="flex gap-1 overflow-x-auto custom-scrollbar -mb-px relative z-10">
            {sheets.map((sheet, idx) => {
              const on = sheet.sheet_name === active.sheet_name;
              return (
                <button key={sheet.sheet_name} id={`${uid}tab-${idx}`} type="button" role="tab" aria-selected={on}
                  aria-controls={`${uid}sheet-panel`} tabIndex={on ? 0 : -1}
                  onClick={() => setActiveName(sheet.sheet_name)} onKeyDown={(e) => onTabKey(e, idx)}
                  className={`shrink-0 flex items-center gap-2.5 px-4 py-2.5 rounded-t-xl border text-sm transition-colors ${
                    on
                      ? 'bg-white border-[#c9dceb] border-b-white text-[#10263c] font-bold shadow-[0_-2px_8px_rgba(18,59,97,0.05)]'
                      : 'bg-[#e3edf6]/70 border-transparent text-[#56748d] font-medium hover:bg-[#dbe7f1] hover:text-[#23415e]'
                  }`}>
                  <span className={`w-2 h-2 rounded-full ${on ? 'bg-[#1d5b90]' : 'bg-[#aec3d3]'}`} />
                  <span className="max-w-[220px] truncate">{sheet.sheet_name}</span>
                  <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${on ? 'bg-[#e6f0fa] text-[#1d5b90]' : 'bg-white/70 text-[#56748d]'}`}>
                    {sheet.total_rows}
                  </span>
                </button>
              );
            })}
          </div>
          <div id={`${uid}sheet-panel`} role="tabpanel" aria-labelledby={`${uid}tab-${sheets.indexOf(active)}`}>
            <SheetTable sheet={active} loadingMoreSheet={loadingMoreSheet} onLoadMore={onLoadMore} />
          </div>
        </div>
      )}

      <div className="mt-8 pt-6 border-t border-[#cfe0ed] flex items-center justify-between gap-4">
        <button type="button" onClick={onBack}
          className="bg-white border border-[#c9dceb] text-[#1d5b90] hover:bg-[#f4f8fc] px-5 py-2.5 rounded-lg font-medium text-sm transition-colors">
          Retroceder
        </button>
        <p className="text-sm text-[#56748d] hidden sm:block">El análisis incluirá todos los registros válidos de {fileInfo.name}.</p>
        <button type="button" onClick={onGenerateDashboard}
          className="bg-[#1d5b90] hover:bg-[#123b61] text-white px-6 py-2.5 rounded-lg font-medium text-sm transition-colors">
          {returning ? 'Volver al Dashboard' : 'Generar Dashboard'}
        </button>
      </div>
    </section>
  );
}
