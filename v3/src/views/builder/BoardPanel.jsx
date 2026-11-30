import { useRef } from 'react';
import { Pencil, Download, Trash2, LayoutGrid, ArrowLeft } from 'lucide-react';
import { BuilderChart, SeriesLegend } from './BuilderChart';
import { exportChartPng } from './exportPng';

function BoardCard({ item, onEdit, onRemove, onToast }) {
  const ref = useRef(null);
  const r = item.result;
  const notes = [`${r.total.toLocaleString('es-EC')} registros`];
  if (r.suppressed) notes.push(`${r.suppressed} celdas <3 ocultas por privacidad`);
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
        <BuilderChart result={r} chart={item.config.chart} animate={false} seriesOrder={item.seriesOrder} labelOrder={item.labelOrder} />
      </div>
      <p className="text-xs text-[#56748d] mt-2">{notes.join(' · ')}</p>
    </article>
  );
}

/** v3 · Mi tablero: gráficos guardados desde Gráfica Pastel / Barras / Tendencia. */
export function BoardPanel({ board, onEdit, onRemove, onToast }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wider text-[#1d5b90]">Mi tablero</p>
      <h1 className="text-2xl sm:text-3xl font-bold text-[#10263c] mt-1">Gráficos guardados</h1>
      <p className="text-sm text-[#56748d] mt-1">Arma aquí la propuesta para el doctor. Puedes editar, exportar o quitar cada gráfico.</p>
      {board.length === 0 ? (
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
            <BoardCard key={item.id} item={item} onEdit={() => onEdit(item)} onRemove={() => onRemove(item.id)} onToast={onToast} />
          ))}
        </div>
      )}
    </div>
  );
}
