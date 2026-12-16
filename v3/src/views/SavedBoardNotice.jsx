import { useState } from 'react';
import { LayoutGrid } from 'lucide-react';
import { ConfirmDialog } from './layout/ConfirmDialog';

const plural = (n) => (n === 1 ? '1 gráfico guardado' : `${n} gráficos guardados`);

/** Confirmación para vaciar «Mi tablero» (también lo guardado en el navegador). */
export function ClearBoardDialog({ count, onCancel, onConfirm }) {
  return (
    <ConfirmDialog title="¿Vaciar «Mi tablero»?" acceptLabel="Sí, vaciar" onCancel={onCancel} onConfirm={onConfirm}>
      <p className="font-semibold text-[#10263c]">
        Se {count === 1 ? 'quitará el gráfico guardado' : `quitarán los ${count} gráficos guardados`} de este análisis,
        también de este navegador.
      </p>
      <p>Tu archivo de Excel y tus columnas elegidas no cambian.</p>
    </ConfirmDialog>
  );
}

/**
 * v6 · Aviso de los gráficos de «Mi tablero» guardados en el navegador, antes
 * de llegar al Dashboard. Sin archivo cargado pide volver a cargar el mismo;
 * con archivo, avisa que se recuperarán al generar el Dashboard.
 */
export function SavedBoardNotice({ charts, fileName, hasFile, unavailable = 0, onClear }) {
  const [asking, setAsking] = useState(false);
  const count = charts.length;
  return (
    <div role="status" className="bg-[#e6f0fa] border-y border-[#c9dceb] px-6 py-3 mb-6">
      <div className="max-w-6xl mx-auto flex items-start justify-between gap-4 text-sm text-[#23415e]">
        <div className="flex items-start gap-2 min-w-0">
          <LayoutGrid className="w-4 h-4 mt-0.5 shrink-0 text-[#1d5b90]" aria-hidden="true" />
          <div className="min-w-0">
            {hasFile && unavailable > 0 ? (
              <p>
                <b>Este análisis tiene {plural(count)} en «Mi tablero».</b>{' '}
                {unavailable === count
                  ? 'Este archivo no tiene las hojas o columnas que usan, así que no se podrán recuperar.'
                  : `${unavailable} de ellos no se podrán recuperar: este archivo no tiene las hojas o columnas que usan.`}{' '}
                Si no es el mismo archivo{fileName ? <> (<span className="font-medium">{fileName}</span>)</> : null},
                puedes volver al Paso 1 y cargarlo.
              </p>
            ) : hasFile ? (
              <p>
                <b>Este análisis tiene {plural(count)} en «Mi tablero».</b> Ya están elegidas las columnas que usan;
                se recuperarán al generar el Dashboard.
              </p>
            ) : (
              <p>
                <b>Este análisis tiene {plural(count)} en «Mi tablero».</b> Para verlos de nuevo, vuelve a cargar el
                mismo archivo{fileName ? <> (<span className="font-medium">{fileName}</span>)</> : null}.
              </p>
            )}
            <ul className="mt-1.5 list-disc pl-5 text-xs text-[#56748d] space-y-0.5">
              {charts.slice(0, 6).map((c) => (
                <li key={c.id} className="truncate">{c.title}</li>
              ))}
              {count > 6 && <li>y {count - 6} más</li>}
            </ul>
          </div>
        </div>
        <button type="button" onClick={() => setAsking(true)}
          className="shrink-0 bg-white border border-[#c9dceb] text-[#1d5b90] hover:bg-[#f4f8fc] px-4 py-2 rounded-lg font-medium text-sm transition-colors">
          Vaciar tablero guardado
        </button>
      </div>
      {asking && (
        <ClearBoardDialog count={count} onCancel={() => setAsking(false)}
          onConfirm={() => { setAsking(false); onClear(); }} />
      )}
    </div>
  );
}
