import { useRef, useState } from 'react';
import {
  FileSpreadsheet,
  Search,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  ChevronsRight,
  ChevronsLeft,
  Check,
  Minus,
  AlertCircle,
  Loader2,
  GripVertical,
  Layers,
  ListPlus,
  PackagePlus,
  Inbox,
  Hand,
  X,
  CheckCircle2,
} from 'lucide-react';
import { HiddenColumnsNotice } from './HiddenColumnsNotice';

/**
 * Paso 2 · Selección de columnas (v3: diseño renovado + arrastrar y soltar).
 * - Arrastra una columna, varias marcadas o una hoja completa de un panel al otro.
 * - «Precargar todo» / «Precargar hoja» pasan columnas con un clic.
 * - Doble clic sobre una columna también la cambia de panel.
 */

const TYPE_BADGE_MAP = {
  numeric: { label: 'Num', className: 'bg-[#e6f0fa] text-[#1d5b90]' },
  categorical: { label: 'Cat', className: 'bg-[#e4f5ef] text-[#0b7a5a]' },
  date: { label: 'Fecha', className: 'bg-[#efeafc] text-[#5b3fc4]' },
  compound_ratio: { label: 'Ratio', className: 'bg-[#fff2e2] text-[#a35400]' },
  text_id: { label: 'Texto', className: 'bg-[#f1f4f7] text-[#56748d]' },
};

function TriStateCheckbox({ checked, indeterminate = false }) {
  return (
    <span
      aria-hidden="true"
      className={`w-4 h-4 rounded-[5px] flex items-center justify-center border transition-colors shrink-0 ${
        checked || indeterminate ? 'bg-[#1d5b90] border-[#1d5b90] text-white' : 'bg-white border-[#aec3d3]'
      }`}
    >
      {checked && <Check className="w-3 h-3" strokeWidth={3} />}
      {!checked && indeterminate && <Minus className="w-3 h-3" strokeWidth={3} />}
    </span>
  );
}

function ColumnRow({ col, side, onToggle, onDragStart, onDragEnd, onMoveOne }) {
  const typeBadge = TYPE_BADGE_MAP[col.inferred_type] || TYPE_BADGE_MAP.text_id;
  const lowFill = col.fill_rate < 60;
  return (
    <li
      draggable
      onDragStart={(e) => onDragStart(e, col)}
      onDragEnd={onDragEnd}
      onDoubleClick={() => onMoveOne(col.id)}
      title={col.note || `${col.name} · ${col.fill_rate}% con datos · arrastra o haz doble clic para moverla`}
      className={`group flex items-center gap-2 pl-1.5 pr-2 py-1.5 rounded-xl border text-sm transition-all cursor-grab active:cursor-grabbing ${
        col.checked
          ? 'bg-[#e6f0fa] border-[#b7d0e8] text-[#10263c] shadow-sm'
          : 'bg-white border-transparent text-[#23415e] hover:border-[#cfe0ed] hover:bg-[#f7fafd]'
      }`}
    >
      <GripVertical className="w-4 h-4 text-[#aec3d3] group-hover:text-[#56748d] shrink-0" />
      <button type="button" onClick={() => onToggle(col.id)} className="flex items-center gap-2.5 min-w-0 flex-1 text-left py-0.5"
        aria-label={`${col.checked ? 'Desmarcar' : 'Marcar'} ${col.name}`}>
        <TriStateCheckbox checked={col.checked} />
        <span className={`truncate ${col.checked ? 'font-medium' : ''}`}>{col.name}</span>
      </button>
      <span className="flex items-center gap-1.5 shrink-0">
        {col.enabledByUser && (
          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-[#fff2e2] border border-[#f3d3a6] text-[#7a4300] whitespace-nowrap"
            title="El sistema la ocultó por defecto y tú decidiste mostrarla">
            Habilitada por ti
          </span>
        )}
        {col.is_derived && (
          <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-[#f5f9fd] border border-[#c9dceb] text-[#56748d]">Derivada</span>
        )}
        {lowFill && <span className="text-[10px] text-[#56748d]" title="Porcentaje de celdas con datos">{col.fill_rate}%</span>}
        <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${typeBadge.className}`}>{typeBadge.label}</span>
        {side === 'selected' && (
          <button type="button" onClick={() => onMoveOne(col.id)} title="Quitar de la selección" aria-label={`Quitar ${col.name}`}
            className="w-6 h-6 rounded-md flex items-center justify-center text-[#8aa3b8] hover:text-[#c62f45] hover:bg-white">
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </span>
    </li>
  );
}

function SheetGroups({
  side, groupedSheets, sheetMetaByName, openSheets, onToggleSheet, onToggleSheetCheckAll, onToggleColumn,
  onDragStartCols, onDragEnd, onMoveIds, emptyState,
}) {
  if (groupedSheets.length === 0) return emptyState;
  return (
    <div className="flex-1 overflow-y-auto space-y-3 pr-1 custom-scrollbar">
      {groupedSheets.map(({ sheet, columns }) => {
        const isOpen = openSheets[sheet] ?? true;
        const checkedCount = columns.filter((c) => c.checked).length;
        const allChecked = columns.length > 0 && checkedCount === columns.length;
        const someChecked = checkedCount > 0 && checkedCount < columns.length;
        const meta = sheetMetaByName[sheet];
        const ids = columns.map((c) => c.id);
        return (
          <div key={sheet} className="rounded-2xl border border-[#dbe7f1] bg-[#fbfdff] overflow-hidden">
            <div
              draggable
              onDragStart={(e) => onDragStartCols(e, ids, sheet)}
              onDragEnd={onDragEnd}
              title="Arrastra para mover la hoja completa"
              className="flex items-center justify-between gap-2 px-3 py-2.5 bg-gradient-to-r from-[#eef5fb] to-[#f7fafd] border-b border-[#e3edf6] cursor-grab active:cursor-grabbing"
            >
              <div className="flex items-center gap-2 min-w-0">
                <button type="button" onClick={() => onToggleSheetCheckAll(sheet)} className="p-0.5 rounded"
                  title={`Marcar todas las columnas de ${sheet}`} aria-label={`Seleccionar todas las columnas de ${sheet}`}>
                  <TriStateCheckbox checked={allChecked} indeterminate={someChecked} />
                </button>
                <button type="button" onClick={() => onToggleSheet(sheet)} className="flex items-center gap-1.5 min-w-0 text-left">
                  <ChevronDown className={`w-4 h-4 text-[#56748d] shrink-0 transition-transform ${isOpen ? '' : '-rotate-90'}`} />
                  <span className="text-[13px] font-bold text-[#10263c] truncate">{sheet}</span>
                </button>
                <span className="text-[11px] font-semibold text-[#56748d] bg-white border border-[#dbe7f1] rounded-full px-2 py-0.5 shrink-0">
                  {columns.length}
                </span>
                {meta?.is_possible_summary_sheet && (
                  <span title="Esta hoja podría ser un consolidado o resumen"
                    className="hidden sm:inline-flex px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#fff2e2] text-[#a35400] shrink-0">
                    Consolidado
                  </span>
                )}
              </div>
              {side === 'available' ? (
                <button type="button" onClick={() => onMoveIds(ids)} title={`Pasar todas las columnas de ${sheet} a tu selección`}
                  className="shrink-0 inline-flex items-center gap-1 text-[11px] font-semibold text-white bg-[#1d5b90] hover:bg-[#123b61] px-2.5 py-1 rounded-lg shadow-sm transition-colors">
                  <PackagePlus className="w-3.5 h-3.5" /> Precargar hoja
                </button>
              ) : (
                <button type="button" onClick={() => onMoveIds(ids)} title={`Quitar todas las columnas de ${sheet}`}
                  className="shrink-0 inline-flex items-center gap-1 text-[11px] font-semibold text-[#56748d] hover:text-[#c62f45] bg-white border border-[#dbe7f1] px-2.5 py-1 rounded-lg transition-colors">
                  <X className="w-3.5 h-3.5" /> Quitar hoja
                </button>
              )}
            </div>
            {isOpen && (
              <ul className="p-1.5 space-y-1">
                {columns.map((col) => (
                  <ColumnRow key={col.id} col={col} side={side} onToggle={onToggleColumn}
                    onDragStart={(e, c) => {
                      const sel = c.checked ? columns.filter((x) => x.checked).map((x) => x.id) : [c.id];
                      onDragStartCols(e, sel, c.name);
                    }}
                    onDragEnd={onDragEnd} onMoveOne={(id) => onMoveIds([id])} />
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
}

function DropOverlay({ show, text }) {
  if (!show) return null;
  return (
    <div className="absolute inset-2 z-20 rounded-2xl border-2 border-dashed border-[#1d5b90] bg-[#e6f0fa]/85 backdrop-blur-[1px] flex flex-col items-center justify-center gap-2 pointer-events-none">
      <Inbox className="w-8 h-8 text-[#1d5b90]" strokeWidth={1.6} />
      <p className="text-sm font-semibold text-[#1d5b90]">{text}</p>
    </div>
  );
}

export function SelectColumnsView({ fileInfo, columnState, hiddenColumns, isLoadingPreview, previewError, onBack, onNext }) {
  const {
    sheetMetaByName, availableColumns, selectedColumns, groupedAvailable, groupedSelected, searchQuery, setSearchQuery,
    openAvailableSheets, openSelectedSheets, toggleAvailableSheet, toggleSelectedSheet, toggleAvailableSheetCheckAll,
    toggleSelectedSheetCheckAll, toggleAvailableColumn, toggleSelectedColumn, moveCheckedToSelected, moveAllToSelected,
    moveCheckedToAvailable, moveAllToAvailable, moveIdsToSelected, moveIdsToAvailable, checkedAvailableCount,
    checkedSelectedCount,
  } = columnState;

  // --- Arrastrar y soltar ---
  const dragRef = useRef(null); // { from: 'available' | 'selected', ids: [] }
  const [dragFrom, setDragFrom] = useState(null);
  const [overPanel, setOverPanel] = useState(null);

  const startDrag = (from) => (e, ids, label) => {
    dragRef.current = { from, ids };
    setDragFrom(from);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(label || 'columnas'));
  };
  const endDrag = () => {
    dragRef.current = null;
    setDragFrom(null);
    setOverPanel(null);
  };
  const dropProps = (panel) => ({
    onDragOver: (e) => {
      if (dragRef.current && dragRef.current.from !== panel) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        if (overPanel !== panel) setOverPanel(panel);
      }
    },
    onDragLeave: (e) => {
      if (!e.currentTarget.contains(e.relatedTarget)) setOverPanel(null);
    },
    onDrop: (e) => {
      e.preventDefault();
      const d = dragRef.current;
      if (d && d.from !== panel) {
        if (panel === 'selected') moveIdsToSelected(d.ids);
        else moveIdsToAvailable(d.ids);
      }
      endDrag();
    },
  });

  const markedText = checkedAvailableCount === 1 ? '1 columna marcada' : `${checkedAvailableCount} columnas marcadas`;
  const panelCls = (panel) =>
    `relative bg-white rounded-3xl border p-5 flex flex-col h-[540px] shadow-card transition-all ${
      overPanel === panel ? 'border-[#1d5b90] ring-4 ring-[#1d5b90]/10' : dragFrom && dragFrom !== panel ? 'border-[#72a4cf]' : 'border-[#c9dceb]'
    }`;
  const arrowBtn = (active) =>
    `w-11 h-11 rounded-xl flex items-center justify-center transition-all disabled:opacity-40 disabled:cursor-not-allowed ${
      active ? 'bg-[#1d5b90] hover:bg-[#123b61] text-white shadow-md' : 'bg-white border border-[#c9dceb] text-[#23415e] hover:bg-[#f4f8fc] hover:border-[#1d5b90]'
    }`;

  return (
    <section className="max-w-6xl w-full mx-auto px-6 pb-12">
      {/* Encabezado */}
      <div>
        <h1 className="text-2xl font-bold text-[#10263c]">Selecciona los datos que quieres analizar</h1>
        <p className="text-sm text-[#56748d] mt-1">
          Elige las columnas de cada hoja que entrarán al análisis. Puedes combinar columnas de distintas hojas.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="bg-[#e6f0fa] text-[#1d5b90] px-3.5 py-1.5 rounded-full text-sm font-medium inline-flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4" /> {fileInfo.name}
          </span>
          <span className="bg-white border border-[#cfe0ed] text-[#23415e] px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-[#1d5b90]" />
            {fileInfo.totalSheets} {fileInfo.totalSheets === 1 ? 'hoja' : 'hojas'} · {fileInfo.totalColumns} columnas
          </span>
          <HiddenColumnsNotice count={fileInfo.hiddenColumns} detail={fileInfo.hiddenColumnsDetail} state={hiddenColumns} />
        </div>
        <div className="mt-4 flex items-center gap-2.5 text-xs text-[#23415e] bg-[#f5f9fd] border border-[#dbe7f1] rounded-xl px-3.5 py-2.5">
          <Hand className="w-4 h-4 text-[#1d5b90] shrink-0" />
          <span>
            <b>Arrastra</b> una columna, varias marcadas o una hoja completa de un panel al otro. También puedes hacer
            <b> doble clic</b>, usar las flechas o <b>«Precargar»</b>.
          </span>
        </div>
      </div>

      <div className="mt-5 grid grid-cols-1 lg:grid-cols-[1fr_auto_1fr] gap-5 items-center">
        {/* Panel izquierdo */}
        <div className={panelCls('available')} {...dropProps('available')}>
          <DropOverlay show={overPanel === 'available'} text="Suelta aquí para devolver" />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-[#e6f0fa] text-[#1d5b90] flex items-center justify-center shrink-0"><Layers className="w-[18px] h-[18px]" /></span>
              <div className="min-w-0">
                <h2 className="text-[#10263c] font-bold text-[15px] leading-tight">Columnas disponibles</h2>
                <p className="text-xs text-[#56748d]">{availableColumns.length} por elegir</p>
              </div>
            </div>
            <button type="button" onClick={moveAllToSelected} disabled={availableColumns.length === 0}
              className="shrink-0 inline-flex items-center gap-1.5 bg-[#1d5b90] hover:bg-[#123b61] disabled:bg-[#d8e7f3] disabled:text-[#56748d] text-white text-xs font-semibold px-3 py-2 rounded-xl shadow-sm transition-colors">
              <ListPlus className="w-4 h-4" /> Precargar todo
            </button>
          </div>

          <div className="mt-3 relative">
            <Search className="w-4 h-4 text-[#56748d] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Buscar columna u hoja"
              aria-label="Buscar columna u hoja"
              className="w-full pl-9 pr-3 py-2.5 text-sm text-[#10263c] placeholder:text-[#56748d] bg-[#f7fafd] border border-[#dbe7f1] rounded-xl focus:outline-none focus:bg-white focus:border-[#1d5b90] focus:ring-2 focus:ring-[#e6f0fa]" />
          </div>

          <div className="mt-3 flex-1 min-h-0 flex flex-col">
            <SheetGroups side="available" groupedSheets={groupedAvailable} sheetMetaByName={sheetMetaByName}
              openSheets={openAvailableSheets} onToggleSheet={toggleAvailableSheet} onToggleSheetCheckAll={toggleAvailableSheetCheckAll}
              onToggleColumn={toggleAvailableColumn} onDragStartCols={startDrag('available')} onDragEnd={endDrag}
              onMoveIds={moveIdsToSelected}
              emptyState={
                <div className="flex-1 flex flex-col items-center justify-center text-center gap-2 px-4">
                  <CheckCircle2 className="w-9 h-9 text-[#72a4cf]" strokeWidth={1.6} />
                  <p className="text-sm text-[#56748d]">
                    {availableColumns.length === 0 ? 'Todas las columnas están en tu selección.' : 'No hay columnas que coincidan con tu búsqueda.'}
                  </p>
                </div>
              } />
          </div>
          <div className="pt-3 mt-2 border-t border-[#e3edf6] text-xs text-[#56748d]">
            {checkedAvailableCount > 0 ? `${markedText} · arrástralas o pulsa ›` : 'Marca columnas o arrástralas a la derecha'}
          </div>
        </div>

        {/* Controles centrales */}
        <div className="flex lg:flex-col items-center justify-center gap-2.5 bg-white/70 border border-[#dbe7f1] rounded-2xl p-2 shadow-sm">
          <button type="button" onClick={moveAllToSelected} disabled={availableColumns.length === 0} className={arrowBtn(false)}
            title="Mover todas las columnas a seleccionadas" aria-label="Mover todas las columnas a seleccionadas">
            <ChevronsRight className="w-4 h-4" />
          </button>
          <button type="button" onClick={moveCheckedToSelected} disabled={checkedAvailableCount === 0} className={arrowBtn(checkedAvailableCount > 0)}
            title="Mover columnas marcadas a seleccionadas" aria-label="Mover columnas marcadas a seleccionadas">
            <ChevronRight className="w-4 h-4" />
          </button>
          <span className="hidden lg:block w-6 h-px bg-[#dbe7f1] my-0.5" />
          <button type="button" onClick={moveCheckedToAvailable} disabled={checkedSelectedCount === 0} className={arrowBtn(checkedSelectedCount > 0)}
            title="Devolver columnas marcadas a disponibles" aria-label="Devolver columnas marcadas a disponibles">
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button type="button" onClick={moveAllToAvailable} disabled={selectedColumns.length === 0} className={arrowBtn(false)}
            title="Devolver todas las columnas a disponibles" aria-label="Devolver todas las columnas a disponibles">
            <ChevronsLeft className="w-4 h-4" />
          </button>
        </div>

        {/* Panel derecho */}
        <div className={panelCls('selected')} {...dropProps('selected')}>
          <DropOverlay show={overPanel === 'selected'} text="Suelta aquí para añadir a tu selección" />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-[#1d5b90] text-white flex items-center justify-center shrink-0"><CheckCircle2 className="w-[18px] h-[18px]" /></span>
              <div className="min-w-0">
                <h2 className="text-[#10263c] font-bold text-[15px] leading-tight">Tu selección</h2>
                <p className="text-xs text-[#56748d]">Entrarán al análisis</p>
              </div>
            </div>
            <span className="bg-[#e6f0fa] text-[#1d5b90] text-xs font-bold px-3 py-1.5 rounded-full shrink-0">
              {selectedColumns.length} {selectedColumns.length === 1 ? 'columna' : 'columnas'}
            </span>
          </div>

          <div className="mt-3 flex-1 min-h-0 flex flex-col">
            <SheetGroups side="selected" groupedSheets={groupedSelected} sheetMetaByName={sheetMetaByName}
              openSheets={openSelectedSheets} onToggleSheet={toggleSelectedSheet} onToggleSheetCheckAll={toggleSelectedSheetCheckAll}
              onToggleColumn={toggleSelectedColumn} onDragStartCols={startDrag('selected')} onDragEnd={endDrag}
              onMoveIds={moveIdsToAvailable}
              emptyState={
                <div className={`flex-1 rounded-2xl border-2 border-dashed flex flex-col items-center justify-center text-center gap-3 px-6 transition-colors ${
                  dragFrom === 'available' ? 'border-[#1d5b90] bg-[#f4f8fc]' : 'border-[#cfe0ed] bg-[#fbfdff]'}`}>
                  <span className="w-14 h-14 rounded-2xl bg-[#e6f0fa] text-[#1d5b90] flex items-center justify-center">
                    <Inbox className="w-7 h-7" strokeWidth={1.6} />
                  </span>
                  <div>
                    <p className="text-sm font-bold text-[#10263c]">Arrastra columnas aquí</p>
                    <p className="text-xs text-[#56748d] mt-1">o pulsa «Precargar todo» / «Precargar hoja» en el panel izquierdo.</p>
                  </div>
                </div>
              } />
          </div>
          <div className="pt-3 mt-2 border-t border-[#e3edf6] text-xs text-[#56748d]">
            {checkedSelectedCount > 0 ? `${checkedSelectedCount} marcadas para quitar · pulsa ‹` : 'Se conservará el orden de las columnas por hoja.'}
          </div>
        </div>
      </div>

      {previewError && (
        <div className="mt-5 bg-[#f5f9fd] border border-[#1d5b90] rounded-xl p-4 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 text-[#1d5b90] shrink-0 mt-0.5" />
          <p className="text-xs text-[#10263c]">{previewError}</p>
        </div>
      )}

      {/* Barra inferior */}
      <div className="mt-8 pt-6 border-t border-[#cfe0ed] flex items-center justify-between gap-4">
        <button type="button" onClick={onBack}
          className="bg-white border border-[#c9dceb] text-[#1d5b90] hover:bg-[#f4f8fc] px-5 py-2.5 rounded-lg font-medium text-sm transition-colors">
          Retroceder
        </button>
        <p className="text-sm text-[#56748d] hidden sm:block">
          {selectedColumns.length > 0
            ? `${selectedColumns.length} ${selectedColumns.length === 1 ? 'columna lista' : 'columnas listas'} para previsualizar.`
            : 'Elige al menos una columna para continuar.'}
        </p>
        <button type="button" onClick={onNext} disabled={selectedColumns.length === 0 || isLoadingPreview}
          className="bg-[#1d5b90] hover:bg-[#123b61] disabled:bg-[#d8e7f3] disabled:text-[#56748d] disabled:cursor-not-allowed text-white px-6 py-2.5 rounded-lg font-medium text-sm inline-flex items-center gap-2 transition-colors">
          {isLoadingPreview && <Loader2 className="w-4 h-4 animate-spin" />}
          <span>{isLoadingPreview ? 'Cargando vista...' : 'Siguiente'}</span>
        </button>
      </div>
    </section>
  );
}
