import { useRef, useState } from 'react';
import { Download, Plus, Loader2, Info, Table2, BarChart3 } from 'lucide-react';
import { BuilderChart, SeriesLegend } from './BuilderChart';
import { exportChartPng } from './exportPng';
import { fmtNum } from './palette';
import { nonNumericNote, suppressedNote } from './text';

/**
 * v3 · Área principal de Gráfica Pastel / Barras / Tendencia:
 * el gráfico ocupa todo el ancho; la configuración está en la barra lateral.
 */

function Kpi({ label, value, foot }) {
  return (
    <div className="bg-white rounded-2xl border border-[#c9dceb] p-5 shadow-sm min-w-0">
      <p className="text-xs font-medium text-[#56748d]">{label}</p>
      <p className="text-2xl font-bold text-[#10263c] mt-2 truncate" title={String(value)}>{value}</p>
      <p className="text-xs text-[#56748d] mt-1.5 truncate" title={foot}>{foot}</p>
    </div>
  );
}

function summarize(r) {
  if (!r || r.empty || !r.labels?.length) return null;
  const dec = r.agg === 'count' && !r.pct ? 0 : 1;
  const fv = (v) => `${fmtNum(v, dec)}${r.pct ? ' %' : ''}`;
  const additive = r.agg === 'count' || r.agg === 'sum';
  const metric = r.labels.map((_, i) => {
    const vals = r.series.map((s) => s.values[i]).filter((v) => v !== null && v !== undefined);
    if (!vals.length) return null;
    return additive ? vals.reduce((a, b) => a + b, 0) : Math.max(...vals);
  });
  const idx = metric.map((v, i) => [v, i]).filter(([v]) => v !== null);
  if (!idx.length) return null;
  const [maxV, maxI] = idx.reduce((a, b) => (b[0] > a[0] ? b : a));
  const [minV, minI] = idx.reduce((a, b) => (b[0] < a[0] ? b : a));
  const sum = idx.reduce((a, [v]) => a + v, 0) || 1;
  const share = (v) => `${fmtNum((v / sum) * 100, 1)} %`;
  return { fv, additive, maxV, maxI, minV, minI, sum, share };
}

export function ChartView({ builder, menuLabel, onToast }) {
  const { result: r, loading, error, title, subtitle, pin, config, seriesOrder, labelOrder } = builder;
  const [asTable, setAsTable] = useState(false);
  const ref = useRef(null);
  const k = summarize(r);
  const chart = asTable ? 'table' : config?.chart;

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#1d5b90]">Dashboard · {menuLabel}</p>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#10263c] mt-1">{title}</h1>
          <p className="text-sm text-[#56748d] mt-1">{subtitle}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setAsTable((t) => !t)}
            className="bg-white border border-[#c9dceb] text-[#1d5b90] hover:bg-[#f4f8fc] px-3.5 py-2.5 rounded-lg text-sm font-medium inline-flex items-center gap-2">
            {asTable ? <BarChart3 className="w-4 h-4" /> : <Table2 className="w-4 h-4" />} {asTable ? 'Ver gráfico' : 'Ver tabla'}
          </button>
          <button type="button" onClick={() => onToast(pin() ? 'Gráfico agregado a Mi tablero.' : 'No hay gráfico para guardar.')}
            className="bg-white border border-[#c9dceb] text-[#1d5b90] hover:bg-[#f4f8fc] px-3.5 py-2.5 rounded-lg text-sm font-medium inline-flex items-center gap-2">
            <Plus className="w-4 h-4" /> Agregar a Mi tablero
          </button>
          <button type="button"
            onClick={() => exportChartPng(ref.current, title, subtitle).then((ok) => { if (!ok) onToast('No se pudo exportar el gráfico.'); })}
            className="bg-[#1d5b90] hover:bg-[#123b61] text-white px-4 py-2.5 rounded-lg text-sm font-medium inline-flex items-center gap-2">
            <Download className="w-4 h-4" /> Exportar gráfico
          </button>
        </div>
      </div>

      {k && !error && (
        <div className="mt-6 grid grid-cols-2 lg:grid-cols-4 gap-4">
          <Kpi label="Registros analizados" value={fmtNum(r.total)}
            foot={r.filtered_out ? `${fmtNum(r.filtered_out)} excluidos por los filtros` : (r.sheets ? `Todos los registros de las ${r.sheets.length} hojas unidas` : 'Todos los registros de la hoja')} />
          <Kpi label="Grupos" value={fmtNum(r.labels.length)}
            foot={r.hidden_x ? `${r.hidden_x} más fuera del Top` : `Según ${r.x_label}`} />
          <Kpi label={k.additive ? 'Grupo predominante' : 'Valor más alto'} value={r.labels[k.maxI]}
            foot={k.additive ? `${k.fv(k.maxV)} · ${k.share(k.maxV)}` : `${r.y_label}: ${k.fv(k.maxV)}`} />
          <Kpi label={k.additive ? 'Grupo menor' : 'Valor más bajo'} value={r.labels[k.minI]}
            foot={k.additive ? `${k.fv(k.minV)} · ${k.share(k.minV)}` : `${r.y_label}: ${k.fv(k.minV)}`} />
        </div>
      )}

      {builder.notice && (
        <p role="status" className="mt-5 text-xs text-[#7a4300] bg-[#fff2e2] border border-[#f3d3a6] rounded-xl px-3.5 py-2.5">
          {builder.notice}
        </p>
      )}

      <div ref={ref} className="mt-5 bg-white rounded-2xl border border-[#c9dceb] p-6 shadow-sm relative min-w-0">
        {loading && <Loader2 data-no-export className="absolute right-5 top-5 w-4 h-4 text-[#1d5b90] animate-spin" />}
        <div>
          {error ? (
            <div className="min-h-[380px] flex items-center justify-center text-center text-sm text-[#56748d] px-6">{error}</div>
          ) : (
            <>
              <SeriesLegend result={r} chart={chart} seriesOrder={seriesOrder} />
              <BuilderChart result={r} chart={chart} tall seriesOrder={seriesOrder} labelOrder={labelOrder} />
            </>
          )}
        </div>
      </div>

      {k && !error && (
        <div className="mt-5 bg-[#e6f0fa] border border-[#c9dceb] rounded-2xl p-5 flex items-start gap-3">
          <Info className="w-5 h-5 text-[#1d5b90] shrink-0 mt-0.5" />
          <div className="text-sm text-[#23415e]">
            <p className="font-semibold text-[#10263c]">
              {k.additive
                ? `«${r.labels[k.maxI]}» concentra la mayor proporción de registros.`
                : `«${r.labels[k.maxI]}» tiene el valor más alto (${r.y_label}: ${k.fv(k.maxV)}).`}
            </p>
            <p className="mt-1">
              {k.additive && `Representa el ${k.share(k.maxV)} del total mostrado (${k.fv(k.maxV)} de ${k.fv(k.sum)}). `}
              Los gráficos describen los datos cargados; no constituyen una recomendación clínica.
            </p>
            {r.suppressed > 0 && <p className="mt-1 text-xs text-[#56748d]">• {suppressedNote(r.suppressed)}</p>}
            {r.y_non_numeric > 0 && <p className="mt-1 text-xs text-[#56748d]">• {nonNumericNote(r.y_non_numeric, r.y_label)}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
