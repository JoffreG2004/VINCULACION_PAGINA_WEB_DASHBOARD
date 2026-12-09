import { useId, useState } from 'react';
import { ChevronDown, ShieldCheck } from 'lucide-react';

/**
 * Paso 2 · Aviso de columnas ocultas por datos personales.
 * Muestra cuántas se ocultaron y, al desplegarlo, el título de cada una por hoja
 * con el motivo en lenguaje simple. Nunca muestra valores de las celdas.
 */
export function HiddenColumnsNotice({ count, detail = [] }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  if (!count) return null;

  const label = `${count} ${count === 1 ? 'columna con datos personales oculta' : 'columnas con datos personales ocultas'}`;
  const chipCls =
    'bg-[#e4f5ef] text-[#0b7a5a] px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5';

  if (detail.length === 0) {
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
            Estas columnas <b>no se cargaron</b> porque su título o su contenido corresponden a datos personales.
            Aquí solo se muestra el título de cada columna, nunca sus datos.
          </p>
          <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3 max-h-72 overflow-y-auto pr-1 custom-scrollbar">
            {detail.map((sheet) => (
              <section key={sheet.sheet_name} className="rounded-xl border border-[#dbe7f1] bg-[#fbfdff] px-3 py-2.5">
                <h3 className="text-[13px] font-bold text-[#10263c] flex items-center justify-between gap-2">
                  <span className="truncate" title={sheet.sheet_name}>{sheet.sheet_name}</span>
                  <span className="text-[11px] font-semibold text-[#56748d] bg-white border border-[#dbe7f1] rounded-full px-2 py-0.5 shrink-0">
                    {sheet.columns.length}
                  </span>
                </h3>
                <ul className="mt-1.5 space-y-1.5">
                  {sheet.columns.map((col, idx) => (
                    <li key={`${col.name}-${idx}`} className="text-xs leading-snug">
                      <span className="font-semibold text-[#23415e] break-words">{col.name}</span>
                      <span className="block text-[#56748d]">{col.reason}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
