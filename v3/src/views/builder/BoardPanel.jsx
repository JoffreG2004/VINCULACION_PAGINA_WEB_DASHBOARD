import { useRef, useState } from 'react';
import { Pencil, Download, Trash2, LayoutGrid, ArrowLeft, AlertCircle, Loader2 } from 'lucide-react';
import { ClearBoardDialog } from '../SavedBoardNotice';
import { BuilderChart, SeriesLegend } from './BuilderChart';
import { exportChartPng } from './exportPng';

function BoardCard({ item, unsaved, onEdit, onRemove, onToast }) {
  const ref = useRef(null);
  const r = item.result;
  const notes = [`${r.total.toLocaleString('es-EC')} registros`];
  if (r.suppressed) notes.push(`${r.suppressed} ${r.suppressed === 1 ? 'grupo oculto' : 'grupos ocultos'} por tener menos de 3 registros`);
  if (r.y_non_numeric) notes.push(`${r.y_non_numeric} sin dato numérico`);
  return (
    <article ref={ref} className="bg-white rounded-2xl border border-[#c9dceb] p-5 shadow-sm min-w-0">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[15px] font-bold text-[#10263c]">{item.title}</h3>
          <p className="text-xs text-[#56748d] mt-1">{item.subtitle}</p>
        </div>
        <div data-no-export className="flex gap-1 shrink-0">
          <button type="button" onClick={onEdit} title="Editar" className="w-8 h-8 rounded-lg border border-[#c9dceb] text-[#1d5b90] hover:bg-[#f4f8fc] flex items-center justify-center"><Pencil className="w-3.5 h-3.5" /></button>
          <button type="button" title="Exportar PNG" onClick={() => exportChartPng(ref.current, item.title, '', { header: false }).then((ok) => { if (!ok) onToast('No se pudo exportar el gráfico.'); })}
            className="w-8 h-8 rounded-lg border border-[#c9dceb] text-[#1d5b90] hover:bg-[#f4f8fc] flex items-center justify-center"><Download className="w-3.5 h-3.5" /></button>
          <button type="button" onClick={onRemove} title="Quitar" className="w-8 h-8 rounded-lg border border-[#c9dceb] text-[#56748d] hover:text-[#c62f45] hover:border-[#c62f45] flex items-center justify-center"><Trash2 className="w-3.5 h-3.5" /></button>
        </div>
      </header>
      <div className="mt-3">
        <SeriesLegend result={r} chart={item.config.chart} seriesOrder={item.seriesOrder} />
        <BuilderChart result={r} chart={item.config.chart} share={item.config.share} units={item.config.units} animate={false} seriesOrder={item.seriesOrder} labelOrder={item.labelOrder} />
      </div>
      <p className="text-xs text-[#56748d] mt-2">{notes.join(' · ')}</p>
      {unsaved && (
        <p data-no-export className="text-xs text-[#7a4300] mt-1">
          No se guarda en este navegador porque usa una columna con datos personales.
        </p>
      )}
    </article>
  );
}

/** v3 · Mi tablero: gráficos guardados desde Gráfica Pastel / Barras / Tendencia. */
export function BoardPanel({ board, onEdit, onRemove, onToast, saved = null }) {
  const [asking, setAsking] = useState(false);
  const problems = saved?.problems || [];
  const total = board.length + problems.length;
  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#1d5b90]">Mi tablero</p>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#10263c] mt-1">Gráficos guardados</h1>
        </div>
        {saved && total > 0 && (
          <button type="button" onClick={() => setAsking(true)}
            className="bg-white border border-[#c9dceb] text-[#56748d] hover:text-[#c62f45] hover:border-[#c62f45] px-4 py-2 rounded-lg font-medium text-sm inline-flex items-center gap-1.5 transition-colors">
            <Trash2 className="w-4 h-4" aria-hidden="true" /> Vaciar tablero
          </button>
        )}
      </div>
      <p className="text-sm text-[#56748d] mt-1">Arma aquí la propuesta para el doctor. Puedes editar, exportar o quitar cada gráfico.</p>
      {saved && (
        <p className="text-xs text-[#56748d] mt-1">
          Tu tablero queda guardado en este navegador: solo cómo está armado cada gráfico, nunca los datos del archivo.
        </p>
      )}
      {saved?.restoring && (
        <p role="status" className="mt-4 inline-flex items-center gap-2 text-sm text-[#56748d]">
          <Loader2 className="w-4 h-4 animate-spin text-[#1d5b90]" aria-hidden="true" /> Recuperando tus gráficos guardados…
        </p>
      )}
      {problems.length > 0 && (
        <section aria-label="Gráficos que no se pudieron recuperar" className="mt-4 bg-[#fff2e2] border border-[#f3d3a6] rounded-2xl p-4">
          <p className="flex items-start gap-2 text-sm font-semibold text-[#7a4300]">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
            {problems.length === 1 ? 'No se pudo recuperar 1 gráfico guardado' : `No se pudieron recuperar ${problems.length} gráficos guardados`}
          </p>
          <ul className="mt-2 space-y-2">
            {problems.map((p) => (
              <li key={p.id} className="flex items-start justify-between gap-3 bg-white border border-[#f3d3a6] rounded-xl px-3 py-2">
                <div className="min-w-0 text-sm">
                  <p className="font-semibold text-[#10263c]">{p.title}</p>
                  <p className="text-[#7a4300] mt-0.5">{p.reason}</p>
                </div>
                <button type="button" onClick={() => saved.removeProblem(p.id)} aria-label={`Quitar ${p.title}`}
                  className="shrink-0 text-xs font-medium text-[#1d5b90] border border-[#c9dceb] hover:bg-[#f4f8fc] rounded-lg px-3 py-1.5">
                  Quitar
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {asking && (
        <ClearBoardDialog count={total} onCancel={() => setAsking(false)}
          onConfirm={() => { setAsking(false); saved.clearAll(); }} />
      )}
      {board.length === 0 && (problems.length > 0 || saved?.restoring) ? null : board.length === 0 ? (
        <div className="mt-6 bg-white rounded-2xl border border-[#c9dceb] p-10 shadow-sm flex flex-col items-center text-center">
          <span className="w-14 h-14 rounded-2xl bg-[#e6f0fa] text-[#1d5b90] flex items-center justify-center">
            <LayoutGrid className="w-7 h-7" strokeWidth={1.7} />
          </span>
          <p className="mt-4 text-lg font-bold text-[#10263c]">Tu tablero está vacío</p>
          <p className="mt-2 text-sm text-[#23415e] max-w-xl leading-relaxed">
            Usa las opciones del <b>menú lateral</b> (<b>Gráfica Pastel</b>, <b>Gráfica de Barras</b> o
            <b> Tendencia / Líneas</b>) para crear un gráfico. Configúralo y pulsa <b>«Agregar a Mi tablero»</b> para guardarlo aquí.
          </p>
          <p className="mt-4 inline-flex items-center gap-2 text-xs font-medium text-[#56748d]">
            <ArrowLeft className="w-4 h-4 text-[#1d5b90]" /> Empieza eligiendo una opción en el panel de la izquierda
          </p>
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-1 2xl:grid-cols-2 gap-4">
          {board.map((item) => (
            <BoardCard key={item.id} item={item} unsaved={!!saved?.isUnsaved(item)}
              onEdit={() => onEdit(item)} onRemove={() => onRemove(item.id)} onToast={onToast} />
          ))}
        </div>
      )}
    </div>
  );
}
