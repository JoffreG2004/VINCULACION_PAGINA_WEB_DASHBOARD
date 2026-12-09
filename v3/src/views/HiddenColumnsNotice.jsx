import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, Loader2, Lock, ShieldCheck } from 'lucide-react';
import { countEnabled, switchState } from '../controllers/hiddenColumns';

/**
 * Paso 2 · Aviso de columnas ocultas por datos personales.
 * Muestra cuántas se ocultaron y, al desplegarlo, el título de cada una por hoja
 * con el motivo en lenguaje simple. Nunca muestra valores de las celdas.
 * v6: las que no identifican a una persona tienen un interruptor para mostrarlas.
 */

function ConfirmShowDialog({ column, sheetName, onCancel, onConfirm }) {
  const titleId = useId();
  const textId = useId();
  const cancelRef = useRef(null);
  const confirmRef = useRef(null);

  useEffect(() => {
    const previous = document.activeElement;
    cancelRef.current?.focus();
    return () => previous?.focus?.();
  }, []);

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onCancel();
    } else if (e.key === 'Tab') {
      // El foco se queda dentro de la ventana mientras está abierta
      const [first, last] = [cancelRef.current, confirmRef.current];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#10263c]/45 flex items-center justify-center p-4" onMouseDown={onCancel}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={textId}
        onKeyDown={onKeyDown}
        onMouseDown={(e) => e.stopPropagation()}
        className="bg-white rounded-2xl shadow-xl border border-[#c9dceb] max-w-md w-full p-6"
      >
        <h2 id={titleId} className="text-base font-bold text-[#10263c] break-words">
          ¿Mostrar la columna «{column.name}»?
        </h2>
        <div id={textId} className="mt-3 space-y-2 text-sm text-[#23415e]">
          <p>
            El sistema la ocultó porque <b>puede contener datos personales</b>.
          </p>
          <p>
            Si la muestras, aparecerá en la <b>vista previa</b> y en los <b>gráficos</b> de la hoja «{sheetName}».
            Puedes volver a ocultarla cuando quieras.
          </p>
        </div>
        <div className="mt-6 flex flex-wrap justify-end gap-2.5">
          <button ref={cancelRef} type="button" onClick={onCancel}
            className="bg-white border border-[#c9dceb] text-[#1d5b90] hover:bg-[#f4f8fc] px-4 py-2.5 rounded-lg font-medium text-sm transition-colors">
            Cancelar
          </button>
          <button ref={confirmRef} type="button" onClick={onConfirm}
            className="bg-[#1d5b90] hover:bg-[#123b61] text-white px-4 py-2.5 rounded-lg font-medium text-sm transition-colors">
            Sí, mostrarla
          </button>
        </div>
      </div>
    </div>
  );
}

function ShowColumnSwitch({ column, sheetName, busyId, onAsk, onHide }) {
  const st = switchState(column, busyId);
  if (!st.available) {
    return (
      <span className="shrink-0 inline-flex items-center gap-1 text-[11px] text-[#56748d] whitespace-nowrap"
        title="Identifica o permite contactar a una persona: no se puede mostrar">
        <Lock className="w-3 h-3" aria-hidden="true" /> Siempre oculta
      </span>
    );
  }
  return (
    <button
      type="button"
      role="switch"
      aria-checked={st.checked}
      aria-label={`Mostrar esta columna: ${column.name}, hoja ${sheetName}`}
      aria-disabled={busyId !== null}
      onClick={() => {
        if (busyId !== null) return; // se conserva el foco mientras el servidor responde
        if (st.needsConfirm) onAsk();
        else onHide();
      }}
      className={`shrink-0 inline-flex items-center gap-2 rounded-full pl-1 pr-2 py-1 text-[11px] font-semibold text-[#23415e] hover:bg-[#eef5fb] ${busyId !== null ? 'opacity-60 cursor-wait' : ''}`}
    >
      <span aria-hidden="true"
        className={`relative w-8 h-[18px] rounded-full transition-colors ${st.checked ? 'bg-[#1d5b90]' : 'bg-[#aec3d3]'}`}>
        <span className={`absolute top-[2px] left-[2px] w-[14px] h-[14px] rounded-full bg-white shadow transition-transform ${st.checked ? 'translate-x-[14px]' : ''}`} />
      </span>
      <span className="whitespace-nowrap">Mostrar esta columna</span>
      {st.busy && <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />}
    </button>
  );
}

export function HiddenColumnsNotice({ count, detail = [], state = null }) {
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState(null); // { column, sheetName }
  const panelId = useId();
  if (!count) return null;

  // Con el estado del servidor hay interruptores; sin él, la lista simple de la carga
  const sheets = state?.sheets || detail;
  const interactive = !!state?.sheets;
  const enabled = interactive ? countEnabled(sheets) : 0;

  const label = `${count} ${count === 1 ? 'columna con datos personales oculta' : 'columnas con datos personales ocultas'}`;
  const chipCls =
    'bg-[#e4f5ef] text-[#0b7a5a] px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5';

  if (sheets.length === 0) {
    return (
      <span title="Nombres, cédulas, teléfonos y similares no se cargan" className={chipCls}>
        <ShieldCheck className="w-3.5 h-3.5" />
        {label}
      </span>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={panelId}
        title="Nombres, cédulas, teléfonos y similares no se cargan"
        className={`${chipCls} hover:bg-[#d5efe5] transition-colors`}
      >
        <ShieldCheck className="w-3.5 h-3.5" />
        {label}
        {enabled > 0 && <span className="text-[#7a4300]">· {enabled} {enabled === 1 ? 'habilitada' : 'habilitadas'} por ti</span>}
        <span className="font-medium underline underline-offset-2">{open ? 'Ocultar lista' : 'Ver cuáles'}</span>
        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          id={panelId}
          role="region"
          aria-label="Columnas ocultas por datos personales"
          className="basis-full mt-1 bg-white border border-[#cfe9df] rounded-2xl p-4 shadow-card"
        >
          <p className="text-xs text-[#23415e]">
            El sistema <b>ocultó estas columnas</b> porque su título o su contenido corresponden a datos personales.
            Aquí solo se muestra el título de cada columna, nunca sus datos.
            {interactive && (
              <> Algunas puedes mostrarlas si las necesitas; las que identifican a una persona (nombres, cédula,
                teléfono, correo, dirección) quedan siempre ocultas.</>
            )}
          </p>
          <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3 max-h-72 overflow-y-auto pr-1 custom-scrollbar">
            {sheets.map((sheet) => (
              <section key={sheet.sheet_name} className="rounded-xl border border-[#dbe7f1] bg-[#fbfdff] px-3 py-2.5">
                <h3 className="text-[13px] font-bold text-[#10263c] flex items-center justify-between gap-2">
                  <span className="truncate" title={sheet.sheet_name}>{sheet.sheet_name}</span>
                  <span className="text-[11px] font-semibold text-[#56748d] bg-white border border-[#dbe7f1] rounded-full px-2 py-0.5 shrink-0">
                    {sheet.columns.length}
                  </span>
                </h3>
                <ul className="mt-1.5 space-y-1.5">
                  {sheet.columns.map((col, idx) => (
                    <li key={col.id || `${col.name}-${idx}`} className="text-xs leading-snug flex items-center justify-between gap-2">
                      <span className="min-w-0">
                        <span className="font-semibold text-[#23415e] break-words">{col.name}</span>
                        {col.enabled && (
                          <span className="ml-1.5 text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-[#fff2e2] border border-[#f3d3a6] text-[#7a4300] whitespace-nowrap">
                            Habilitada por ti
                          </span>
                        )}
                        <span className="block text-[#56748d] truncate" title={col.reason}>{col.reason}</span>
                      </span>
                      {interactive && (
                        <ShowColumnSwitch column={col} sheetName={sheet.sheet_name} busyId={state.busyId}
                          onAsk={() => setAsking({ column: col, sheetName: sheet.sheet_name })}
                          onHide={() => state.setVisible(col.id, false)} />
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
          {state?.error && (
            <p role="alert" className="mt-3 text-xs text-[#10263c] bg-[#f5f9fd] border border-[#1d5b90] rounded-xl px-3 py-2">{state.error}</p>
          )}
          {state?.notice && (
            <p role="status" className="mt-3 text-xs text-[#7a4300] bg-[#fff2e2] border border-[#f3d3a6] rounded-xl px-3 py-2">{state.notice}</p>
          )}
        </div>
      )}

      {asking && (
        <ConfirmShowDialog
          column={asking.column}
          sheetName={asking.sheetName}
          onCancel={() => setAsking(null)}
          onConfirm={() => {
            const id = asking.column.id;
            setAsking(null);
            state.setVisible(id, true);
          }}
        />
      )}
    </>
  );
}
