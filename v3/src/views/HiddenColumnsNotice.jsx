import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, Eye, EyeOff, Loader2, ShieldCheck } from 'lucide-react';
import {
  countEnabled, hasRepeatedColumns, idsOfAll, idsOfSameColumn, idsOfSheet, planChange, switchState,
} from '../controllers/hiddenColumns';

/**
 * Paso 2 · Aviso de columnas ocultas por datos personales.
 * Muestra cuántas se ocultaron y, al desplegarlo, el título de cada una por hoja
 * con el motivo en lenguaje simple. Nunca muestra valores de las celdas.
 * v6: cada columna tiene un interruptor para mostrarla, y hay controles para
 * mostrar u ocultar en bloque. Las que identifican a personas piden una
 * confirmación reforzada.
 */

/** Marca de una columna que el usuario habilitó (distinta si identifica a personas). */
export function EnabledBadge({ personalData = false, className = '' }) {
  if (personalData) {
    return (
      <span title="Esta columna identifica a personas y tú decidiste mostrarla"
        className={`inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-[#c62f45] text-white whitespace-nowrap ${className}`}>
        <Eye className="w-3 h-3" aria-hidden="true" /> Dato personal visible
      </span>
    );
  }
  return (
    <span title="El sistema la ocultó por defecto y tú decidiste mostrarla"
      className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-[#fff2e2] border border-[#f3d3a6] text-[#7a4300] whitespace-nowrap ${className}`}>
      Habilitada por ti
    </span>
  );
}

const plural = (n, one, many) => (n === 1 ? one : many);

/** Textos de la confirmación según lo que se va a mostrar. */
function confirmTexts(plan, scope) {
  const single = plan.total === 1;
  const title = single
    ? `¿Mostrar la columna «${plan.names[0]}»?`
    : `¿Mostrar ${plan.total} columnas ocultas?`;
  const shows = plural(plan.total, 'la muestras, aparecerá', 'las muestras, aparecerán');
  const hideAgain = plural(plan.total, 'volver a ocultarla', 'volver a ocultarlas');
  const accept = plural(plan.total, 'Sí, mostrarla', 'Sí, mostrarlas');
  if (plan.confirm === 'identity') {
    const what = single
      ? 'Esta columna identifica a personas'
      : plan.identity === plan.total
        ? `Las ${plan.total} columnas identifican a personas`
        : `${plan.identity} de las ${plan.total} ${plural(plan.identity, 'identifica', 'identifican')} a personas`;
    return {
      title,
      strong: true,
      lines: [
        `${what} (nombres, cédulas, teléfonos, correos o direcciones).`,
        `Si ${shows} en la vista previa y en los gráficos${scope}. Cualquiera que vea tu pantalla o lo que exportes podrá ver esos datos.`,
        `Puedes ${hideAgain} cuando quieras.`,
      ],
      accept,
    };
  }
  return {
    title,
    strong: false,
    lines: [
      `El sistema ${plural(plan.total, 'la ocultó porque puede', 'las ocultó porque pueden')} contener datos personales.`,
      `Si ${shows} en la vista previa y en los gráficos${scope}. Puedes ${hideAgain} cuando quieras.`,
    ],
    accept,
  };
}

function ConfirmShowDialog({ plan, scope, onCancel, onConfirm }) {
  const titleId = useId();
  const textId = useId();
  const boxRef = useRef(null);
  const cancelRef = useRef(null);
  const [understood, setUnderstood] = useState(false);
  const t = confirmTexts(plan, scope);
  const ready = !t.strong || understood;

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
      const items = [...boxRef.current.querySelectorAll('button, input')];
      const [first, last] = [items[0], items[items.length - 1]];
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
        ref={boxRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={textId}
        onKeyDown={onKeyDown}
        onMouseDown={(e) => e.stopPropagation()}
        className={`bg-white rounded-2xl shadow-xl border max-w-md w-full p-6 ${t.strong ? 'border-[#c62f45]' : 'border-[#c9dceb]'}`}
      >
        {t.strong && (
          <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-[#c62f45] mb-2">
            <Eye className="w-3.5 h-3.5" aria-hidden="true" /> Datos que identifican a personas
          </p>
        )}
        <h2 id={titleId} className="text-base font-bold text-[#10263c] break-words">{t.title}</h2>
        <div id={textId} className="mt-3 space-y-2 text-sm text-[#23415e]">
          {t.lines.map((line, i) => (
            <p key={line} className={i === 0 ? 'font-semibold text-[#10263c]' : ''}>{line}</p>
          ))}
        </div>
        {t.strong && (
          <label className="mt-4 flex items-start gap-2.5 text-sm text-[#10263c] bg-[#f5f9fd] border border-[#dbe7f1] rounded-xl px-3 py-2.5 cursor-pointer">
            <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-[#1d5b90] shrink-0" />
            <span>Entiendo que se mostrarán datos que identifican a personas.</span>
          </label>
        )}
        <div className="mt-6 flex flex-wrap justify-end gap-2.5">
          <button ref={cancelRef} type="button" onClick={onCancel}
            className="bg-white border border-[#c9dceb] text-[#1d5b90] hover:bg-[#f4f8fc] px-4 py-2.5 rounded-lg font-medium text-sm transition-colors">
            Cancelar
          </button>
          <button type="button" aria-disabled={!ready} onClick={() => ready && onConfirm(t.strong)}
            title={ready ? undefined : 'Marca la casilla para continuar'}
            className={`px-4 py-2.5 rounded-lg font-medium text-sm transition-colors ${
              ready ? 'bg-[#1d5b90] hover:bg-[#123b61] text-white' : 'bg-[#d8e7f3] text-[#56748d] cursor-not-allowed'}`}>
            {t.accept}
          </button>
        </div>
      </div>
    </div>
  );
}

function ShowColumnSwitch({ column, sheetName, busy, onToggle }) {
  const st = switchState(column, busy);
  return (
    <button
      type="button"
      role="switch"
      aria-checked={st.checked}
      aria-label={`Mostrar esta columna: ${column.name}, hoja ${sheetName}`}
      aria-disabled={st.busy}
      onClick={() => {
        if (!st.busy) onToggle(); // se conserva el foco mientras el servidor responde
      }}
      className={`shrink-0 inline-flex items-center gap-2 rounded-full pl-1 pr-2 py-1 text-[11px] font-semibold text-[#23415e] hover:bg-[#eef5fb] ${st.busy ? 'opacity-60 cursor-wait' : ''}`}
    >
      <span aria-hidden="true"
        className={`relative w-8 h-[18px] rounded-full transition-colors ${
          st.checked ? (st.identity ? 'bg-[#c62f45]' : 'bg-[#1d5b90]') : 'bg-[#aec3d3]'}`}>
        <span className={`absolute top-[2px] left-[2px] w-[14px] h-[14px] rounded-full bg-white shadow transition-transform ${st.checked ? 'translate-x-[14px]' : ''}`} />
      </span>
      <span className="whitespace-nowrap">Mostrar esta columna</span>
    </button>
  );
}

/** Par de botones «mostrar todas / ocultar todas» de un bloque (una hoja o todo el archivo). */
function BlockButtons({ showLabel, hideLabel, showTitle, hideTitle, canShow, canHide, busy, onShow, onHide, compact = false }) {
  const base = compact
    ? 'inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-1 rounded-lg border transition-colors'
    : 'inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl border transition-colors';
  const cls = (enabled) =>
    `${base} ${enabled ? 'bg-white border-[#c9dceb] text-[#1d5b90] hover:bg-[#f4f8fc] hover:border-[#1d5b90]' : 'bg-white border-[#e3edf6] text-[#aec3d3] cursor-not-allowed'}`;
  const icon = compact ? 'w-3 h-3' : 'w-3.5 h-3.5';
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <button type="button" aria-disabled={!canShow || busy} title={showTitle} onClick={() => canShow && !busy && onShow()} className={cls(canShow)}>
        <Eye className={icon} aria-hidden="true" /> {showLabel}
      </button>
      <button type="button" aria-disabled={!canHide || busy} title={hideTitle} onClick={() => canHide && !busy && onHide()} className={cls(canHide)}>
        <EyeOff className={icon} aria-hidden="true" /> {hideLabel}
      </button>
    </span>
  );
}

export function HiddenColumnsNotice({ count, detail = [], state = null }) {
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState(null); // { plan, scope }
  const [everySheet, setEverySheet] = useState(false);
  const panelId = useId();
  if (!count) return null;

  // Con el estado del servidor hay interruptores; sin él, la lista simple de la carga
  const sheets = state?.sheets || detail;
  const interactive = !!state?.sheets;
  const enabled = interactive ? countEnabled(sheets) : 0;
  const total = interactive ? idsOfAll(sheets).length : 0;
  const repeated = interactive && hasRepeatedColumns(sheets);
  const busy = !!state?.busy;

  // Pide lo necesario al servidor; mostrar pasa antes por la confirmación que corresponda
  const request = (ids, visible, scope) => {
    const plan = planChange(sheets, ids, visible);
    if (plan.total === 0) return;
    if (plan.confirm === 'none') state.applyChanges(plan.changes);
    else setAsking({ plan, scope });
  };
  const toggleColumn = (col, sheetName) => {
    const ids = everySheet && repeated ? idsOfSameColumn(sheets, col.id) : [col.id];
    request(ids, !col.enabled, ids.length > 1 ? ' de todas las hojas donde aparece' : ` de la hoja «${sheetName}»`);
  };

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
        title="Nombres, cédulas, teléfonos y similares quedan ocultos al cargar el archivo"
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
            {interactive && <> Tú decides cuáles mostrar; las que identifican a personas te pedirán una confirmación adicional.</>}
          </p>

          {interactive && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 bg-[#f5f9fd] border border-[#dbe7f1] rounded-xl px-3 py-2.5">
              <BlockButtons
                showLabel="Mostrar todas las columnas ocultas" hideLabel="Ocultar todas"
                showTitle="Muestra todas las columnas ocultas del archivo" hideTitle="Vuelve a ocultar todas las columnas que habilitaste"
                canShow={enabled < total} canHide={enabled > 0} busy={busy}
                onShow={() => request(idsOfAll(sheets), true, ' de todo el archivo')}
                onHide={() => request(idsOfAll(sheets), false)}
              />
              <span className="inline-flex items-center gap-3">
                {busy && (
                  <span role="status" className="inline-flex items-center gap-1.5 text-[11px] text-[#56748d]">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> Aplicando…
                  </span>
                )}
                {repeated && (
                  <label className="inline-flex items-center gap-2 text-xs text-[#23415e] cursor-pointer"
                    title="Al cambiar el interruptor de una columna, se cambia también en las demás hojas que la tienen">
                    <input type="checkbox" checked={everySheet} onChange={(e) => setEverySheet(e.target.checked)}
                      className="w-4 h-4 accent-[#1d5b90]" />
                    Aplicar cada cambio a la misma columna en todas las hojas
                  </label>
                )}
              </span>
            </div>
          )}

          <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3 max-h-80 overflow-y-auto pr-1 custom-scrollbar">
            {sheets.map((sheet) => {
              const sheetEnabled = interactive ? sheet.columns.filter((c) => c.enabled).length : 0;
              return (
                <section key={sheet.sheet_name} className="rounded-xl border border-[#dbe7f1] bg-[#fbfdff] px-3 py-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
                    <h3 className="text-[13px] font-bold text-[#10263c] flex items-center gap-2 min-w-0">
                      <span className="truncate" title={sheet.sheet_name}>{sheet.sheet_name}</span>
                      <span className="text-[11px] font-semibold text-[#56748d] bg-white border border-[#dbe7f1] rounded-full px-2 py-0.5 shrink-0">
                        {sheet.columns.length}
                      </span>
                    </h3>
                    {interactive && (
                      <BlockButtons compact
                        showLabel="Mostrar todas las de esta hoja" hideLabel="Ocultar"
                        showTitle={`Muestra todas las columnas ocultas de ${sheet.sheet_name}`}
                        hideTitle={`Vuelve a ocultar las columnas que habilitaste en ${sheet.sheet_name}`}
                        canShow={sheetEnabled < sheet.columns.length} canHide={sheetEnabled > 0} busy={busy}
                        onShow={() => request(idsOfSheet(sheets, sheet.sheet_name), true, ` de la hoja «${sheet.sheet_name}»`)}
                        onHide={() => request(idsOfSheet(sheets, sheet.sheet_name), false)}
                      />
                    )}
                  </div>
                  <ul className="mt-2 space-y-1.5">
                    {sheet.columns.map((col, idx) => (
                      <li key={col.id || `${col.name}-${idx}`} className="text-xs leading-snug flex items-center justify-between gap-2">
                        <span className="min-w-0">
                          <span className="font-semibold text-[#23415e] break-words">{col.name}</span>
                          {col.enabled && <EnabledBadge personalData={col.level === 'identity'} className="ml-1.5" />}
                          <span className="block text-[#56748d] truncate" title={col.reason}>{col.reason}</span>
                        </span>
                        {interactive && (
                          <ShowColumnSwitch column={col} sheetName={sheet.sheet_name} busy={busy}
                            onToggle={() => toggleColumn(col, sheet.sheet_name)} />
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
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
          plan={asking.plan}
          scope={asking.scope}
          onCancel={() => setAsking(null)}
          onConfirm={(confirmIdentity) => {
            const { changes } = asking.plan;
            setAsking(null);
            state.applyChanges(changes, confirmIdentity);
          }}
        />
      )}
    </>
  );
}
