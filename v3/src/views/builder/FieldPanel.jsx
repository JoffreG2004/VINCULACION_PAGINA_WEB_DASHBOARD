import { useId, useState } from 'react';
import { GripVertical, Plus, X } from 'lucide-react';
import { FILTER_LIMIT_TEXT, canAddFilter } from '../../controllers/filters';
import { FilterRow, smallCls } from './fields';

/**
 * v7 · Piezas de la barra lateral al estilo Power BI, iguales en los cuatro gráficos:
 * lugares (pozos) donde se suelta un campo, la lista de campos, el aviso y los filtros.
 * Cada lugar es también una lista desplegable: así funciona con teclado y en el celular.
 */
export const BTN = 'w-full inline-flex items-center justify-center gap-1.5 text-[12.5px] font-medium px-3 py-2 rounded-lg border transition-colors';
export const GHOST = `${BTN} border-[#c9dceb] bg-white text-[#1d5b90] hover:bg-[#f4f8fc] hover:border-[#1d5b90]`;
export const MAIN = `${BTN} border-[#1d5b90] bg-[#1d5b90] text-white hover:bg-[#123b61]`;

export function Well({ label, hint, value, options, empty, onPick, onDropField, onClear, children }) {
  const id = useId();
  const [over, setOver] = useState(false);
  return (
    <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); onDropField(e.dataTransfer.getData('text/plain')); }}
      className={`rounded-xl border-2 border-dashed p-2 ${over ? 'border-[#1d5b90] bg-[#e6f0fa]' : 'border-[#c9dceb] bg-[#f8fbfe]'}`}>
      <div className="flex items-baseline justify-between gap-2 mb-1">
        <label htmlFor={id} className="text-[12px] font-semibold text-[#10263c]">{label}</label>
        <span className="text-[10.5px] text-[#56748d]">{hint}</span>
      </div>
      <div className="flex gap-1">
        <select id={id} className={smallCls} value={value} onChange={(e) => onPick(e.target.value)}>
          {empty && <option value="">{empty}</option>}
          {options.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
        </select>
        {onClear && value && (
          <button type="button" onClick={onClear} aria-label={`Quitar el campo de ${label}`} title="Quitar"
            className="w-9 h-9 shrink-0 rounded-lg border border-[#c9dceb] bg-white text-[#56748d] hover:text-[#c62f45] flex items-center justify-center">
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>
      {children}
    </div>
  );
}

/** Aviso corto con uno o dos botones que lo arreglan. actions: [{ label, run }] */
export function Said({ text, bad = false, actions = [] }) {
  if (!text) return null;
  return (
    <div className={`rounded-lg border px-3 py-2 text-[12px] ${bad ? 'border-[#f3d3a6] bg-[#fff2e2] text-[#7a4300]' : 'border-[#c9dceb] bg-[#f4f9fe] text-[#1d5b90]'}`}>
      <p className="break-words">{text}</p>
      {actions.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
          {actions.map((a) => <button key={a.label} type="button" className="font-semibold underline underline-offset-2" onClick={a.run}>{a.label}</button>)}
        </div>
      )}
    </div>
  );
}

/** Campos para arrastrar o pulsar. groups: [[tipo, rótulo, a dónde van]] · usedIn(nombre): rótulos de los lugares que ocupa. */
export function FieldList({ columns, kindOf, groups, usedIn, onPick }) {
  return (
    <div>
      <p className="text-[12px] font-semibold text-[#10263c]">Campos</p>
      <p className="text-[11px] text-[#56748d]">Arrástralos arriba, o púlsalos y van solos a su lugar.</p>
      <div className="mt-1.5 max-h-72 overflow-y-auto custom-scrollbar pr-1 space-y-2">
        {groups.map(([kind, label, hint]) => {
          const list = columns.filter((c) => kindOf(c) === kind);
          if (!list.length) return null;
          return (
            <div key={kind}>
              <p className="text-[10.5px] font-semibold uppercase tracking-wide text-[#56748d]">{label} <span className="normal-case tracking-normal font-normal">· {hint}</span></p>
              <ul className="mt-1 flex flex-wrap gap-1">
                {list.map((c) => {
                  const used = usedIn(c.name);
                  return (
                    <li key={c.name} className="max-w-full">
                      <button type="button" draggable onDragStart={(e) => { e.dataTransfer.setData('text/plain', c.name); e.dataTransfer.effectAllowed = 'move'; }}
                        onClick={() => onPick(c, kind)} title={c.name}
                        className={`max-w-full inline-flex items-center gap-1 pl-1 pr-2 py-1 rounded-md border text-[12px] cursor-grab active:cursor-grabbing ${used.length
                          ? 'bg-[#1d5b90] border-[#1d5b90] text-white' : 'bg-white border-[#c9dceb] text-[#23415e] hover:border-[#1d5b90]'}`}>
                        <GripVertical className="w-3 h-3 shrink-0 opacity-60" aria-hidden="true" />
                        <span className="truncate">{c.name}</span>
                        {used.length > 0 && <span className="sr-only"> (en {used.join(' y ')})</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function FilterList({ builder }) {
  const { columns, colsByName, config, addFilter, updateFilter, removeFilter } = builder;
  const limitId = useId();
  const atLimit = !canAddFilter(config.filters);
  return (
    <div role="group" aria-label="Filtros">
      <p className="text-[12px] font-semibold text-[#10263c] mb-1">Filtros</p>
      <div className="space-y-2">
        {config.filters.map((f, i) => (
          <FilterRow key={f.id} f={f} index={i} columns={columns} colsByName={colsByName} stacked
            onChange={(patch) => updateFilter(f.id, patch)} onRemove={() => removeFilter(f.id)} />
        ))}
      </div>
      {/* Al llegar al máximo el botón sigue a la vista y con foco, pero no agrega: se explica por qué */}
      <button type="button" onClick={atLimit ? undefined : addFilter} aria-disabled={atLimit} aria-describedby={atLimit ? limitId : undefined}
        className={`mt-1.5 text-[13px] font-semibold inline-flex items-center gap-1 ${atLimit ? 'text-[#56748d] cursor-not-allowed' : 'text-[#1d5b90] hover:underline'}`}>
        <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Agregar filtro
      </button>
      {atLimit && <p id={limitId} role="status" className="mt-1 text-[11.5px] text-[#7a4300] break-words">{FILTER_LIMIT_TEXT}</p>}
    </div>
  );
}
