import { useRef, useState } from 'react';
import { AlertCircle, BarChart3, Eye, Pencil, Plus, X } from 'lucide-react';
import {
  COMPARE_ID, COMPARE_LABEL, MAX_ANALYSES, NEW_ANALYSIS_ID, canClose, panelDomId, tabDomId, tabLabel,
} from '../../controllers/analysisTabs';

/**
 * v6 · Barra de pestañas de los análisis abiertos. Cada pestaña es un análisis
 * independiente (su archivo, sus columnas, sus gráficos y su «Mi tablero»).
 *
 * Teclado: flechas izquierda/derecha, Inicio y Fin cambian de pestaña; F2 cambia
 * el nombre; Supr cierra la pestaña.
 *
 * compare (opcional): { available, open, onOpen, onClose }. Con dos o más
 * análisis con datos aparece el botón «Comparar datos», que abre la pestaña
 * «Comparación» (una sola; no cuenta como análisis ni se puede renombrar).
 */

const LIMIT_REASON = `Ya tienes ${MAX_ANALYSES} análisis abiertos, que es el máximo. Cierra uno para abrir otro.`;
const LIMIT_REASON_ID = `${NEW_ANALYSIS_ID}-motivo`;

/** Botón «+ Nuevo análisis». Al llegar al máximo queda inactivo y explica por qué. */
function NewAnalysisButton({ count, onAdd }) {
  const full = count >= MAX_ANALYSES;
  return (
    <button
      id={NEW_ANALYSIS_ID}
      type="button"
      aria-disabled={full}
      aria-describedby={full ? LIMIT_REASON_ID : undefined}
      title={full ? LIMIT_REASON : 'Abre otro Excel en una pestaña aparte, sin cerrar este'}
      onClick={() => !full && onAdd()}
      className={`shrink-0 inline-flex items-center gap-1.5 text-sm font-medium px-3 py-1.5 rounded-lg border whitespace-nowrap transition-colors ${
        full
          ? 'bg-white border-[#e3edf6] text-[#aec3d3] cursor-not-allowed'
          : 'bg-white border-[#c9dceb] text-[#1d5b90] hover:bg-[#f4f8fc] hover:border-[#1d5b90]'}`}
    >
      <Plus className="w-4 h-4" aria-hidden="true" /> Nuevo análisis
    </button>
  );
}

/** Botón «Comparar datos»: abre la pestaña «Comparación» o vuelve a ella si ya está abierta. */
function CompareButton({ onOpen }) {
  return (
    <button
      type="button"
      title="Pon lado a lado una misma variable de dos o más análisis"
      onClick={onOpen}
      className="shrink-0 inline-flex items-center gap-1.5 text-sm font-medium px-3 py-1.5 rounded-lg border whitespace-nowrap transition-colors bg-white border-[#c9dceb] text-[#1d5b90] hover:bg-[#f4f8fc] hover:border-[#1d5b90]"
    >
      <BarChart3 className="w-4 h-4" aria-hidden="true" /> Comparar datos
    </button>
  );
}

/** Pestaña «Comparación»: sin nombre editable; se cierra con su X o con Supr, sin confirmación. */
function CompareTabItem({ active, onActivate, onMove, onClose }) {
  return (
    <div
      role="presentation"
      className={`min-w-[104px] flex-1 max-w-[240px] flex items-center gap-0.5 pl-1.5 pr-1 rounded-t-xl border border-b-0 text-sm transition-colors ${
        active
          ? 'bg-white border-[#c9dceb] text-[#10263c] font-bold shadow-[0_-2px_8px_rgba(18,59,97,0.05)]'
          : 'bg-[#e3edf6]/70 border-transparent text-[#56748d] font-medium hover:bg-[#dbe7f1] hover:text-[#23415e]'}`}
    >
      <button
        id={tabDomId(COMPARE_ID)}
        type="button"
        role="tab"
        aria-selected={active}
        aria-controls={panelDomId(COMPARE_ID)}
        tabIndex={active ? 0 : -1}
        title={`${COMPARE_LABEL} entre análisis · Supr para cerrarla`}
        onClick={() => onActivate(COMPARE_ID)}
        onKeyDown={(e) => {
          if (['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) {
            e.preventDefault();
            onMove(COMPARE_ID, e.key);
          } else if (e.key === 'Delete') {
            e.preventDefault();
            onClose();
          }
        }}
        className="min-w-0 flex-1 flex items-center gap-2 px-1.5 py-1.5 my-1 rounded-md text-left"
      >
        <BarChart3 className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[#1d5b90]' : 'text-[#aec3d3]'}`} aria-hidden="true" />
        <span className="truncate">{COMPARE_LABEL}</span>
      </button>
      <button type="button" aria-label={`Cerrar ${COMPARE_LABEL}`} title="Cerrar la comparación (los análisis no se cierran)"
        tabIndex={active ? 0 : -1} onClick={onClose}
        className="shrink-0 p-1 rounded-md text-[#56748d] hover:bg-[#eef5fb] hover:text-[#c62f45]">
        <X className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}

function TabItem({ tab, active, closable, onActivate, onMove, onRename, onRequestClose }) {
  const [editing, setEditing] = useState(false);
  const cancelled = useRef(false);
  const label = tabLabel(tab);
  const focusTab = () => setTimeout(() => document.getElementById(tabDomId(tab.id))?.focus(), 0);

  const finish = (value) => {
    if (!cancelled.current) onRename(tab.id, value);
    cancelled.current = false;
    setEditing(false);
    focusTab();
  };

  const onTabKey = (e) => {
    if (['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) {
      e.preventDefault();
      onMove(tab.id, e.key);
    } else if (e.key === 'F2') {
      e.preventDefault();
      setEditing(true);
    } else if (e.key === 'Delete' && closable) {
      e.preventDefault();
      onRequestClose(tab);
    }
  };

  return (
    <div
      role="presentation"
      className={`min-w-[104px] flex-1 max-w-[240px] flex items-center gap-0.5 pl-1.5 pr-1 rounded-t-xl border border-b-0 text-sm transition-colors ${
        active
          ? 'bg-white border-[#c9dceb] text-[#10263c] font-bold shadow-[0_-2px_8px_rgba(18,59,97,0.05)]'
          : 'bg-[#e3edf6]/70 border-transparent text-[#56748d] font-medium hover:bg-[#dbe7f1] hover:text-[#23415e]'}`}
    >
      {editing ? (
        <input
          autoFocus
          defaultValue={label}
          maxLength={40}
          aria-label={`Nombre del análisis ${label}`}
          onFocus={(e) => e.target.select()}
          onBlur={(e) => finish(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.target.blur();
            else if (e.key === 'Escape') {
              cancelled.current = true;
              e.target.blur();
            }
          }}
          className="min-w-0 flex-1 my-1 px-2 py-1 text-sm font-medium text-[#10263c] bg-white border border-[#1d5b90] rounded-md outline-none"
        />
      ) : (
        <button
          id={tabDomId(tab.id)}
          type="button"
          role="tab"
          aria-selected={active}
          aria-controls={panelDomId(tab.id)}
          tabIndex={active ? 0 : -1}
          title={`${label} · doble clic o F2 para cambiar el nombre`}
          onClick={() => onActivate(tab.id)}
          onDoubleClick={() => setEditing(true)}
          onKeyDown={onTabKey}
          className="min-w-0 flex-1 flex items-center gap-2 px-1.5 py-1.5 my-1 rounded-md text-left"
        >
          <span aria-hidden="true" className={`w-2 h-2 rounded-full shrink-0 ${active ? 'bg-[#1d5b90]' : 'bg-[#aec3d3]'}`} />
          <span className="truncate">{label}</span>
          {tab.identityVisible > 0 && (
            <span className="shrink-0 text-[#c62f45]" title="Este análisis tiene datos personales visibles">
              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="sr-only">, con datos personales visibles</span>
            </span>
          )}
          {tab.expired && (
            <span className="shrink-0 text-[#7a4300]" title="La sesión de este análisis expiró: vuelve a cargar su archivo">
              <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="sr-only">, sesión expirada</span>
            </span>
          )}
        </button>
      )}
      {active && !editing && (
        <button type="button" aria-label={`Cambiar el nombre de ${label}`} title="Cambiar el nombre" onClick={() => setEditing(true)}
          className="shrink-0 p-1 rounded-md text-[#56748d] hover:bg-[#eef5fb] hover:text-[#1d5b90]">
          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      )}
      {!editing && closable && (
        <button type="button" aria-label={`Cerrar ${label}`} title="Cerrar este análisis" tabIndex={active ? 0 : -1}
          onClick={() => onRequestClose(tab)}
          className="shrink-0 p-1 rounded-md text-[#56748d] hover:bg-[#eef5fb] hover:text-[#c62f45]">
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export function AnalysisTabs({ tabs, activeId, onActivate, onAdd, onRename, onRequestClose, compare = null }) {
  const compareOpen = !!compare?.open;
  // Orden de las pestañas en la barra: los análisis y, al final, la Comparación si está abierta
  const order = [...tabs.map((t) => t.id), ...(compareOpen ? [COMPARE_ID] : [])];
  // Flechas, Inicio y Fin: la pestaña elegida queda activa y con el foco
  const move = (fromId, key) => {
    const index = order.indexOf(fromId);
    const target = {
      ArrowRight: (index + 1) % order.length,
      ArrowLeft: (index - 1 + order.length) % order.length,
      Home: 0,
      End: order.length - 1,
    }[key];
    const nextId = order[target];
    onActivate(nextId);
    setTimeout(() => document.getElementById(tabDomId(nextId))?.focus(), 0);
  };

  const full = tabs.length >= MAX_ANALYSES;

  return (
    <div className="bg-[#f5f9fd] border-b border-[#cfe0ed] px-6 sticky top-16 z-20">
      <div className="max-w-[1440px] mx-auto flex items-end gap-x-3 pt-2">
        <div role="tablist" aria-label="Análisis abiertos" className="flex items-end gap-1 min-w-0 flex-1 overflow-x-auto custom-scrollbar">
          {tabs.map((tab) => (
            <TabItem key={tab.id} tab={tab} active={tab.id === activeId} closable={canClose(tabs, tab)}
              onActivate={onActivate} onMove={move} onRename={onRename} onRequestClose={onRequestClose} />
          ))}
          {compareOpen && (
            <CompareTabItem active={activeId === COMPARE_ID} onActivate={onActivate} onMove={move} onClose={compare.onClose} />
          )}
        </div>
        <div className="pb-1.5 shrink-0 flex items-center gap-2.5">
          {compare?.available && <CompareButton onOpen={compare.onOpen} />}
          <NewAnalysisButton count={tabs.length} onAdd={onAdd} />
          <span className="text-xs text-[#56748d] whitespace-nowrap">{tabs.length} de {MAX_ANALYSES}</span>
        </div>
      </div>
      {full && (
        <p id={LIMIT_REASON_ID} role="status" className="max-w-[1440px] mx-auto text-xs text-[#7a4300] text-right pb-1.5">
          {LIMIT_REASON}
        </p>
      )}
    </div>
  );
}
