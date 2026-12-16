import { useRef } from 'react';
import { Filter, X } from 'lucide-react';
import { activeFilters } from '../../controllers/filters';

/**
 * v6 · Filtros activos del gráfico como etiquetas: una por filtro, con su botón
 * para quitarla, y «Quitar todos» cuando hay dos o más.
 * Un filtro a medio llenar todavía no filtra nada y no aparece aquí.
 */
export function ActiveFilters({ filters, colsByName, onRemove, onClear }) {
  const boxRef = useRef(null);
  const active = activeFilters(filters, colsByName);
  const count = active.length;
  // Al quitar una etiqueta su botón desaparece: el foco pasa al grupo para no perderse
  const act = (fn) => { boxRef.current?.focus(); fn(); };

  return (
    <div ref={boxRef} tabIndex={-1} role="group" aria-label="Filtros activos" className="focus:outline-none">
      <p role="status" className="sr-only">
        {count === 0 ? 'Sin filtros activos.' : count === 1 ? '1 filtro activo.' : `${count} filtros activos.`}
      </p>
      {count > 0 && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#56748d]">
            <Filter className="w-3.5 h-3.5 text-[#1d5b90]" aria-hidden="true" /> Filtros
          </span>
          <ul role="list" className="contents">
            {active.map((a) => (
              <li key={a.id} className="min-w-0 max-w-full inline-flex items-center gap-1 pl-3 pr-1 py-1 rounded-full bg-white border border-[#c9dceb] text-xs text-[#23415e]">
                <span className="min-w-0 break-words">{a.text}</span>
                <button type="button" onClick={() => act(() => onRemove(a.id))}
                  aria-label={`Quitar el filtro ${a.text}`} title="Quitar este filtro"
                  className="shrink-0 w-5 h-5 rounded-full text-[#56748d] hover:text-[#c62f45] hover:bg-[#f4f8fc] flex items-center justify-center">
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          {count >= 2 && (
            <button type="button" onClick={() => act(onClear)}
              className="text-xs font-semibold text-[#1d5b90] hover:underline px-1">
              Quitar todos
            </button>
          )}
        </div>
      )}
    </div>
  );
}
