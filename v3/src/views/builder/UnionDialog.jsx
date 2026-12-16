import { useEffect, useId, useRef, useState } from 'react';
import { AlertCircle, Check, Link2, Loader2, X } from 'lucide-react';
import { KIND_LABEL, manualProblem } from '../../controllers/columnMatching';
import { smallCls } from './fields';

/**
 * v6 · Unir hojas: qué hojas entran y qué columnas se consideran la misma.
 *
 * Nada se une en silencio: las columnas con el mismo título y tipo aparecen
 * listadas; las que solo se parecen (mismo título sin mayúsculas, tildes ni
 * unidades, y mismo tipo) se proponen y el usuario decide; las demás se
 * asocian a mano. Si una columna cambia de tipo entre hojas no se une y se
 * explica cuál hoja difiere.
 */

const SECTION = 'rounded-xl border border-[#dbe7f1] bg-[#fbfdff] px-4 py-3';
const H3 = 'text-sm font-bold text-[#10263c]';
const GHOST = 'inline-flex items-center gap-1.5 text-[12.5px] font-medium px-3 py-1.5 rounded-lg border border-[#c9dceb] bg-white text-[#1d5b90] hover:bg-[#f4f8fc] hover:border-[#1d5b90] transition-colors';

function SheetsSection({ union }) {
  return (
    <section className={SECTION} aria-labelledby="union-hojas">
      <h3 id="union-hojas" className={H3}>1. Hojas que se unen</h3>
      <p className="mt-0.5 text-xs text-[#56748d]">Marca dos o más. Cada registro conserva de qué hoja viene en el campo «Hoja».</p>
      <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
        {union.sheets.map((sheet) => {
          const on = union.chosen.includes(sheet.sheet_name);
          return (
            <li key={sheet.sheet_name}>
              <label className="flex items-start gap-2 text-[13px] text-[#10263c] cursor-pointer rounded-lg px-2 py-1.5 hover:bg-[#f4f8fc]">
                <input type="checkbox" className="accent-[#1d5b90] w-4 h-4 mt-0.5 shrink-0" checked={on}
                  onChange={() => union.toggleSheet(sheet.sheet_name)} />
                <span className="min-w-0">
                  <span className="block break-words font-medium">{sheet.sheet_name}</span>
                  <span className="block text-[11.5px] text-[#56748d]">{sheet.rows.toLocaleString('es-EC')} registros</span>
                  {sheet.is_possible_summary_sheet && (
                    <span className="block text-[11.5px] text-[#7a4300]">
                      Parece un consolidado o resumen. {on ? 'Al incluirla puedes contar dos veces los mismos registros.' : 'No se incluye para no contar dos veces.'}
                    </span>
                  )}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      {union.chosen.length < 2 && (
        <p role="status" className="mt-2 text-xs text-[#7a4300]">Elige al menos dos hojas para unirlas.</p>
      )}
    </section>
  );
}

function VariablesSection({ union }) {
  const { variables } = union.match;
  const total = union.chosen.length;
  const bad = new Set(union.problems.map((p) => p.name));
  const mapped = new Set(union.manual.filter((m) => m.mapped).map((m) => m.name));
  return (
    <section className={SECTION} aria-labelledby="union-columnas">
      <h3 id="union-columnas" className={H3}>2. Columnas que se unen ({variables.filter((v) => !bad.has(v.name)).length})</h3>
      <p className="mt-0.5 text-xs text-[#56748d]">Se unen solas únicamente las que tienen el mismo título y el mismo tipo en las hojas elegidas.</p>
      {variables.length === 0 ? (
        <p className="mt-2 text-[13px] text-[#23415e]">Las hojas elegidas no comparten ninguna columna con el mismo título. Puedes asociarlas a mano más abajo.</p>
      ) : (
        <ul className="mt-2 divide-y divide-[#e3edf6] max-h-56 overflow-y-auto custom-scrollbar pr-1">
          {variables.map((v) => {
            const sheets = Object.keys(v.columns);
            const titles = [...new Set(Object.values(v.columns))];
            const missing = union.chosen.filter((s) => !sheets.includes(s));
            return (
              <li key={v.name} className="py-1.5 flex items-start justify-between gap-3 text-[13px]">
                <span className="min-w-0">
                  <span className="font-medium text-[#10263c] break-words">{v.name}</span>
                  <span className="text-[#56748d]"> · {KIND_LABEL[v.kind]} · en {sheets.length} de {total} hojas</span>
                  {v.origin === 'manual' && titles.some((t) => t !== v.name) && (
                    <span className="block text-[11.5px] text-[#56748d] break-words">Une: {Object.entries(v.columns).map(([s, c]) => `«${c}» (${s})`).join(' + ')}</span>
                  )}
                  {missing.length > 0 && (
                    <span className="block text-[11.5px] text-[#56748d] break-words">Sin dato en: {missing.join(', ')}</span>
                  )}
                </span>
                {mapped.has(v.name) && <span className="shrink-0 text-[11.5px] text-[#56748d]">Mapeada</span>}
                {v.origin === 'manual' && !mapped.has(v.name) && (
                  <button type="button" className={`${GHOST} shrink-0`} onClick={() => union.removeManual(v.name)}>Separar</button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function SuggestionsSection({ union }) {
  const { suggestions, conflicts } = union.match;
  if (suggestions.length === 0 && conflicts.length === 0 && union.problems.length === 0) return null;
  return (
    <section className={SECTION} aria-labelledby="union-revisar">
      <h3 id="union-revisar" className={H3}>3. Para revisar</h3>
      {suggestions.length > 0 && (
        <ul className="mt-2 space-y-2">
          {suggestions.map((s) => (
            <li key={s.key} className="flex items-start justify-between gap-3 text-[13px] text-[#23415e]">
              <span className="min-w-0 break-words">
                {s.titles.map((t) => `«${t}»`).join(' y ')} parecen la misma columna: el título coincide sin contar mayúsculas, tildes, puntuación ni unidades, y las dos son {KIND_LABEL[s.kind]}.
              </span>
              <button type="button" className={`${GHOST} shrink-0`} onClick={() => union.acceptSuggestion(s)}>
                <Link2 className="w-3.5 h-3.5" aria-hidden="true" /> Unirlas
              </button>
            </li>
          ))}
        </ul>
      )}
      {[...conflicts.map((c) => ({ name: c.name, detail: c.detail })), ...union.problems].map((c) => (
        <p key={`${c.name}-${c.detail}`} className="mt-2 flex items-start gap-2 text-[13px] text-[#7a4300] break-words">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span><strong>{c.name}:</strong> {c.detail}</span>
        </p>
      ))}
    </section>
  );
}

function ManualSection({ union }) {
  const [name, setName] = useState('');
  const [mapping, setMapping] = useState({});
  const [problem, setProblem] = useState('');
  const nameId = useId();
  const sheets = union.sheets.filter((s) => union.chosen.includes(s.sheet_name));

  const add = () => {
    const clean = Object.fromEntries(Object.entries(mapping).filter(([sheet, col]) => col && union.chosen.includes(sheet)));
    const title = name.trim() || Object.values(clean)[0] || '';
    const reason = manualProblem(title, clean, sheets, union.match.variables);
    setProblem(reason);
    if (reason) return;
    union.addManual({ name: title, columns: clean });
    setName('');
    setMapping({});
  };

  return (
    <section className={SECTION} aria-labelledby="union-manual">
      <h3 id="union-manual" className={H3}>4. Asociar columnas a mano (opcional)</h3>
      <p className="mt-0.5 text-xs text-[#56748d]">Si una misma medida tiene títulos distintos en cada hoja, indica cuál es en cada una.</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {sheets.map((sheet) => (
          <label key={sheet.sheet_name} className="block text-[12px] font-semibold text-[#10263c] min-w-0">
            <span className="block truncate" title={sheet.sheet_name}>{sheet.sheet_name}</span>
            <select className={`${smallCls} mt-1 font-normal`} value={mapping[sheet.sheet_name] || ''}
              onChange={(e) => setMapping((prev) => ({ ...prev, [sheet.sheet_name]: e.target.value }))}>
              <option value="">(No incluir esta hoja)</option>
              {sheet.columns.map((c) => <option key={c.name} value={c.name}>{c.name} · {KIND_LABEL[c.kind]}</option>)}
            </select>
          </label>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap items-end gap-2">
        <label htmlFor={nameId} className="block text-[12px] font-semibold text-[#10263c] flex-1 min-w-[180px]">
          Nombre de la columna unida
          <input id={nameId} type="text" maxLength={120} className={`${smallCls} mt-1 font-normal`} value={name}
            placeholder="Si lo dejas vacío se usa el primer título" onChange={(e) => setName(e.target.value)} />
        </label>
        <button type="button" className={GHOST} onClick={add}><Link2 className="w-3.5 h-3.5" aria-hidden="true" /> Unir estas columnas</button>
      </div>
      {problem && <p role="alert" className="mt-2 text-xs text-[#c62f45] break-words">{problem}</p>}
    </section>
  );
}

export function UnionDialog({ union, onClose, onUse }) {
  const titleId = useId();
  const boxRef = useRef(null);
  const closeRef = useRef(null);

  useEffect(() => {
    const previous = document.activeElement;
    closeRef.current?.focus();
    return () => previous?.focus?.();
  }, []);

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onClose();
    } else if (e.key === 'Tab') {
      // El foco se queda dentro de la ventana mientras está abierta
      const items = [...boxRef.current.querySelectorAll('button, input, select')];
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

  const enough = union.chosen.length >= 2;
  const usable = enough && union.ready && !!union.group && !union.error;

  return (
    <div className="fixed inset-0 z-50 bg-[#10263c]/45 flex items-center justify-center p-4" onMouseDown={onClose}>
      <div ref={boxRef} role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onKeyDown}
        onMouseDown={(e) => e.stopPropagation()}
        className="bg-white rounded-2xl shadow-xl border border-[#c9dceb] max-w-3xl w-full max-h-[92vh] flex flex-col">
        <header className="flex items-start justify-between gap-3 px-6 pt-5 pb-3 border-b border-[#e3edf6]">
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-bold text-[#10263c]">Unir varias hojas</h2>
            <p className="mt-1 text-sm text-[#23415e]">Junta las hojas de este Excel para ver el total o comparar una hoja con otra en el mismo gráfico.</p>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Cerrar"
            className="w-8 h-8 shrink-0 rounded-lg border border-[#c9dceb] text-[#1d5b90] hover:bg-[#f4f8fc] flex items-center justify-center">
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </header>

        <div className="px-6 py-4 space-y-3 overflow-y-auto custom-scrollbar">
          <SheetsSection union={union} />
          {enough && <VariablesSection union={union} />}
          {enough && <SuggestionsSection union={union} />}
          {enough && <ManualSection union={union} />}
          {union.error && <p role="alert" className="text-sm text-[#c62f45] break-words">{union.error}</p>}
        </div>

        <footer className="px-6 py-4 border-t border-[#e3edf6] flex flex-wrap items-center justify-between gap-2.5">
          <p role="status" className="text-xs text-[#56748d] inline-flex items-center gap-1.5">
            {union.error ? '' : union.loading || (enough && !union.ready)
              ? <><Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> Uniendo hojas…</>
              : usable ? `${union.chosen.length} hojas · ${union.rows.toLocaleString('es-EC')} registros en total` : ''}
          </p>
          <div className="flex flex-wrap gap-2.5">
            <button type="button" onClick={onClose}
              className="bg-white border border-[#c9dceb] text-[#1d5b90] hover:bg-[#f4f8fc] px-4 py-2.5 rounded-lg font-medium text-sm transition-colors">
              Cerrar
            </button>
            <button type="button" aria-disabled={!usable} onClick={() => usable && onUse()}
              title={usable ? undefined : 'Elige al menos dos hojas'}
              className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg font-medium text-sm transition-colors ${
                usable ? 'bg-[#1d5b90] hover:bg-[#123b61] text-white' : 'bg-[#d8e7f3] text-[#56748d] cursor-not-allowed'}`}>
              <Check className="w-4 h-4" aria-hidden="true" /> Graficar las hojas unidas
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
