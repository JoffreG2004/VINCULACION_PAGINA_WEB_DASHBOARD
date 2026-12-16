import { useEffect, useId, useRef, useState } from 'react';
import { X, ChevronDown } from 'lucide-react';
import { OPS_BY_TYPE } from '../../controllers/useChartBuilder';
import {
  numberTextProblem, parseNumberText, rangeHint, rangeWarning, searchOptions, showNumber,
} from '../../controllers/filters';

/** v3 · Controles compartidos del constructor (constructor completo y barra lateral). */

export const TYPE_HINT = { numeric: ' · rangos', date: ' · por mes', categorical: '' };
export const fieldCls =
  'w-full h-10 px-3 rounded-lg border border-[#c9dceb] bg-white text-sm text-[#10263c] focus:outline-none focus:border-[#1d5b90] focus:ring-2 focus:ring-[#1d5b90]/15';
export const smallCls =
  'w-full h-9 px-2.5 rounded-lg border border-[#c9dceb] bg-white text-[13px] text-[#10263c] focus:outline-none focus:border-[#1d5b90]';

export function Label({ children, hint }) {
  return (
    <div className="flex items-baseline justify-between gap-2 mb-1.5">
      <span className="text-[13px] font-semibold text-[#10263c]">{children}</span>
      {hint && <span className="text-[11px] text-[#56748d]">{hint}</span>}
    </div>
  );
}

/**
 * Lista desplegable para marcar varios valores, con buscador.
 * `label` (opcional) es el nombre que anuncian los lectores de pantalla.
 * Teclado: Tab recorre, Espacio o Enter marcan, Esc cierra y vuelve al botón.
 */
export function MultiSelect({ options, selected, onChange, label = 'Valores' }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef(null);
  const buttonRef = useRef(null);
  const panelId = useId();
  useEffect(() => {
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  const shown = searchOptions(options, q);
  const text = !selected.length ? 'Elegir valores…' : selected.length <= 3 ? selected.join(', ') : `${selected.length} seleccionados`;
  const toggle = (v) => onChange(selected.includes(v) ? selected.filter((x) => x !== v) : options.filter((o) => o === v || selected.includes(o)));
  const onKeyDown = (e) => {
    if (e.key !== 'Escape' || !open) return;
    e.preventDefault();
    e.stopPropagation();
    setOpen(false);
    buttonRef.current?.focus();
  };
  // Al salir con Tab hacia otro control, la lista se cierra sola
  const onBlur = (e) => {
    if (e.relatedTarget && ref.current && !ref.current.contains(e.relatedTarget)) setOpen(false);
  };
  const linkCls = 'text-xs font-semibold text-[#1d5b90] hover:underline';
  return (
    <div className="relative" ref={ref} onKeyDown={onKeyDown} onBlur={onBlur}>
      <button type="button" ref={buttonRef} onClick={() => setOpen((o) => !o)}
        aria-expanded={open} aria-controls={open ? panelId : undefined} aria-label={`${label}: ${text}`}
        className={`${smallCls} flex items-center justify-between gap-2 text-left`}>
        <span className="truncate">{text}</span>
        <ChevronDown className="w-3.5 h-3.5 text-[#1d5b90] shrink-0" aria-hidden="true" />
      </button>
      {open && (
        <div id={panelId} role="group" aria-label={label}
          className="absolute z-30 left-0 right-0 mt-1 bg-white border border-[#c9dceb] rounded-xl shadow-card p-2">
          <input type="search" value={q} onChange={(e) => setQ(e.target.value.slice(0, 40))} placeholder="Buscar…" autoFocus
            aria-label={`Buscar en ${label}`}
            className="w-full h-8 px-2.5 mb-1.5 rounded-md border border-[#c9dceb] text-[13px] focus:outline-none focus:border-[#1d5b90]" />
          <p role="status" className="px-1 pb-1 text-[11px] text-[#56748d]">
            {selected.length} de {options.length} seleccionados
            {q.trim() && shown.length > 0 ? ` · ${shown.length} a la vista` : ''}
          </p>
          <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 px-1 pb-1">
            <button type="button" className={linkCls}
              onClick={() => onChange(options.filter((o) => shown.includes(o) || selected.includes(o)))}>Marcar los que se ven</button>
            <button type="button" className={linkCls} onClick={() => onChange([])}>Quitar selección</button>
          </div>
          <div className="max-h-52 overflow-y-auto custom-scrollbar">
            {shown.map((o) => (
              <label key={o} className="flex items-center gap-2 px-1.5 py-1.5 rounded-md text-[13px] text-[#23415e] hover:bg-[#f4f8fc] cursor-pointer">
                <input type="checkbox" className="accent-[#1d5b90] shrink-0" checked={selected.includes(o)} onChange={() => toggle(o)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); toggle(o); } }} />
                <span className="truncate" title={o}>{o}</span>
              </label>
            ))}
            {!shown.length && (
              <p role="status" className="text-xs text-[#56748d] px-1.5 py-2">
                {options.length ? 'Sin coincidencias' : 'Esta columna no tiene valores para elegir.'}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Campo para escribir un número con coma o punto; entrega el número ya listo para enviar. */
function NumberInput({ value, onChange, label, placeholder, describedBy }) {
  const [text, setText] = useState(() => showNumber(value));
  // Si el valor cambia desde fuera (otro gráfico cargado), se muestra ese valor
  const shown = parseNumberText(text) === String(value ?? '') ? text : showNumber(value);
  const problem = numberTextProblem(shown);
  return (
    <div className="min-w-0">
      <input type="text" inputMode="decimal" autoComplete="off" maxLength={30} className={smallCls} value={shown}
        aria-label={label} aria-describedby={describedBy} aria-invalid={problem ? true : undefined} placeholder={placeholder}
        onChange={(e) => { setText(e.target.value); onChange(parseNumberText(e.target.value)); }} />
      {problem && <p role="status" className="mt-1 text-[11px] text-[#7a4300] break-words">{problem}</p>}
    </div>
  );
}

/**
 * Una fila de filtro: columna, condición y valores.
 * `index` (opcional) es su posición, para nombrarla: «Filtro 2».
 */
export function FilterRow({ f, columns, colsByName, onChange, onRemove, stacked = false, index = 0 }) {
  const hintId = useId();
  const c = colsByName[f.col];
  if (!c) return null;
  const ops = OPS_BY_TYPE[c.inferred_type] || OPS_BY_TYPE.categorical;
  const isDate = c.inferred_type === 'date';
  const between = f.op === 'between';
  const hint = rangeHint(c); // mínimo y máximo de la columna, si se conocen
  const warning = rangeWarning(f, c); // rango al revés o fuera de lo que hay: avisa, no bloquea
  const described = hint ? hintId : undefined;
  const firstLabel = `${between ? 'Desde' : 'Valor'} · ${c.name}`;
  const secondLabel = `Hasta · ${c.name}`;
  return (
    <div role="group" aria-label={`Filtro ${index + 1}: ${c.name}`}
      className="relative grid gap-1.5 p-2.5 pr-8 rounded-xl bg-[#f5f9fd] border border-[#cfe0ed]">
      <div className={`grid gap-1.5 ${stacked ? 'grid-cols-1' : 'grid-cols-2'}`}>
        <select aria-label={`Columna del filtro ${index + 1}`} className={smallCls} value={f.col} onChange={(e) => onChange({ col: e.target.value })}>
          {columns.map((col) => <option key={col.name} value={col.name}>{col.name}</option>)}
        </select>
        <select aria-label={`Condición para ${c.name}`} className={smallCls} value={f.op} onChange={(e) => onChange({ op: e.target.value })}>
          {ops.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </select>
      </div>
      {c.inferred_type === 'categorical' ? (
        <MultiSelect label={`Valores de ${c.name}`} options={c.values || []} selected={f.values || []} onChange={(values) => onChange({ values })} />
      ) : (
        <>
          <div className={between ? 'grid grid-cols-2 gap-1.5 items-start' : ''}>
            {isDate ? (
              <input type="date" className={smallCls} value={f.value} min={c.min ?? undefined} max={c.max ?? undefined}
                aria-label={firstLabel} aria-describedby={described}
                onChange={(e) => onChange({ value: e.target.value })} />
            ) : (
              <NumberInput key={`${f.col}·1`} value={f.value} label={firstLabel} describedBy={described}
                placeholder={between ? 'desde' : 'número'} onChange={(value) => onChange({ value })} />
            )}
            {between && (isDate ? (
              <input type="date" className={smallCls} value={f.value2} min={c.min ?? undefined} max={c.max ?? undefined}
                aria-label={secondLabel} aria-describedby={described}
                onChange={(e) => onChange({ value2: e.target.value })} />
            ) : (
              <NumberInput key={`${f.col}·2`} value={f.value2} label={secondLabel} describedBy={described}
                placeholder="hasta" onChange={(value2) => onChange({ value2 })} />
            ))}
          </div>
          {hint && <p id={hintId} className="text-[11px] text-[#56748d] break-words">{hint}</p>}
          {warning && <p role="status" className="text-[11px] text-[#7a4300] break-words">{warning}</p>}
        </>
      )}
      <button type="button" onClick={onRemove} aria-label={`Quitar el filtro de ${c.name}`} title="Quitar filtro"
        className="absolute right-1.5 top-2 w-6 h-6 rounded-md text-[#56748d] hover:text-[#c62f45] hover:bg-white flex items-center justify-center">
        <X className="w-4 h-4" aria-hidden="true" />
      </button>
    </div>
  );
}

