import { useEffect, useRef, useState } from 'react';
import { X, ChevronDown } from 'lucide-react';
import { OPS_BY_TYPE } from '../../controllers/useChartBuilder';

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

export function MultiSelect({ options, selected, onChange }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef(null);
  useEffect(() => {
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  const shown = options.filter((o) => o.toLowerCase().includes(q.toLowerCase()));
  const label = !selected.length ? 'Elegir valores…' : selected.length <= 3 ? selected.join(', ') : `${selected.length} seleccionados`;
  const toggle = (v) => onChange(selected.includes(v) ? selected.filter((x) => x !== v) : options.filter((o) => o === v || selected.includes(o)));
  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen((o) => !o)}
        className={`${smallCls} flex items-center justify-between gap-2 text-left`}>
        <span className="truncate">{label}</span>
        <ChevronDown className="w-3.5 h-3.5 text-[#1d5b90] shrink-0" />
      </button>
      {open && (
        <div className="absolute z-30 left-0 right-0 mt-1 bg-white border border-[#c9dceb] rounded-xl shadow-card p-2">
          <input type="search" value={q} onChange={(e) => setQ(e.target.value.slice(0, 40))} placeholder="Buscar…" autoFocus
            className="w-full h-8 px-2.5 mb-1.5 rounded-md border border-[#c9dceb] text-[13px] focus:outline-none focus:border-[#1d5b90]" />
          <div className="flex justify-between px-1 pb-1">
            <button type="button" className="text-xs font-semibold text-[#1d5b90]" onClick={() => onChange(options.filter((o) => shown.includes(o) || selected.includes(o)))}>Seleccionar todo</button>
            <button type="button" className="text-xs font-semibold text-[#1d5b90]" onClick={() => onChange([])}>Limpiar</button>
          </div>
          <div className="max-h-52 overflow-y-auto custom-scrollbar">
            {shown.map((o) => (
              <label key={o} className="flex items-center gap-2 px-1.5 py-1.5 rounded-md text-[13px] text-[#23415e] hover:bg-[#f4f8fc] cursor-pointer">
                <input type="checkbox" className="accent-[#1d5b90]" checked={selected.includes(o)} onChange={() => toggle(o)} />
                <span className="truncate">{o}</span>
              </label>
            ))}
            {!shown.length && <p className="text-xs text-[#56748d] px-1.5 py-2">Sin resultados</p>}
          </div>
        </div>
      )}
    </div>
  );
}

export function FilterRow({ f, columns, colsByName, onChange, onRemove, stacked = false }) {
  const c = colsByName[f.col];
  if (!c) return null;
  const ops = OPS_BY_TYPE[c.inferred_type] || OPS_BY_TYPE.categorical;
  const inputType = c.inferred_type === 'date' ? 'date' : 'number';
  return (
    <div className="relative grid gap-1.5 p-2.5 pr-8 rounded-xl bg-[#f5f9fd] border border-[#cfe0ed]">
      <div className={`grid gap-1.5 ${stacked ? 'grid-cols-1' : 'grid-cols-2'}`}>
        <select aria-label="Columna del filtro" className={smallCls} value={f.col} onChange={(e) => onChange({ col: e.target.value })}>
          {columns.map((col) => <option key={col.name} value={col.name}>{col.name}</option>)}
        </select>
        <select aria-label="Condición" className={smallCls} value={f.op} onChange={(e) => onChange({ op: e.target.value })}>
          {ops.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </select>
      </div>
      {c.inferred_type === 'categorical' ? (
        <MultiSelect options={c.values || []} selected={f.values || []} onChange={(values) => onChange({ values })} />
      ) : (
        <div className={f.op === 'between' ? 'grid grid-cols-2 gap-1.5' : ''}>
          <input type={inputType} className={smallCls} value={f.value} step="any" min={c.min ?? undefined} max={c.max ?? undefined}
            placeholder={c.inferred_type === 'numeric' ? `ej. ${c.min ?? ''}–${c.max ?? ''}` : ''}
            onChange={(e) => onChange({ value: e.target.value })} />
          {f.op === 'between' && (
            <input type={inputType} className={smallCls} value={f.value2} step="any" placeholder="hasta"
              onChange={(e) => onChange({ value2: e.target.value })} />
          )}
        </div>
      )}
      <button type="button" onClick={onRemove} aria-label="Quitar filtro" title="Quitar filtro"
        className="absolute right-1.5 top-2 w-6 h-6 rounded-md text-[#56748d] hover:text-[#c62f45] hover:bg-white flex items-center justify-center">
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

