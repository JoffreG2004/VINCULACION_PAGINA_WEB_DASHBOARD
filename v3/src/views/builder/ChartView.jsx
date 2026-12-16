import { useId, useRef, useState } from 'react';
import { Download, Plus, Loader2, Info, Table2, BarChart3 } from 'lucide-react';
import { BuilderChart, SeriesLegend } from './BuilderChart';
import { ActiveFilters } from './ActiveFilters';
import { exportChartPng } from './exportPng';
import { fmtNum } from './palette';
import { impossibleNote, nonNumericNote, suppressedNote } from './text';
import { GroupDetail } from './GroupDetail';
import { ComparePanels, ComparePicker } from './ComparePanels';
import { toPayload } from '../../controllers/useChartBuilder';
import { cellFilters, comparable } from '../../controllers/matrix';
import { MAX_SLICES, tautology } from '../../controllers/chartRules';
import { ruleText } from '../../controllers/indicators';
import { missingColumns } from '../../controllers/hiddenColumns';

/**
 * v3 · Área principal de Gráfica Pastel / Barras / Tendencia:
 * el gráfico ocupa todo el ancho; la configuración está en la barra lateral.
 */

// En pantallas angostas el texto largo baja de línea; desde 1280 de ancho se ve como siempre.
function Kpi({ label, value, foot }) {
  return (
    <div className="bg-white rounded-2xl border border-[#c9dceb] p-5 shadow-sm min-w-0">
      <p className="text-xs font-medium text-[#56748d] break-words">{label}</p>
      <p className="text-xl leading-tight xl:text-2xl xl:leading-8 font-bold text-[#10263c] mt-2 break-words xl:truncate" title={String(value)}>{value}</p>
      <p className="text-xs text-[#56748d] mt-1.5 break-words xl:truncate" title={foot}>{foot}</p>
    </div>
  );
}

// Alto que ocupa cada gráfico: los mensajes usan el mismo para que la página no salte
const CHART_HEIGHT = { donut: 380, line: 440 };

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

export function ChartView({ builder, menuLabel, onToast, fileId, mapping, indicators }) {
  const { result: r, loading, error, title, subtitle, pin, config, seriesOrder, labelOrder } = builder;
  const [asTable, setAsTable] = useState(false);
  const ref = useRef(null);
  const pickId = useId();
  const k = summarize(r);
  const [picked, setPicked] = useState(null); // { key, i, j } del grupo elegido
  const [compareBy, setCompareBy] = useState('');
  const key = config ? JSON.stringify(toPayload(fileId, config)) : '';
  const by = config && comparable(builder).some((c) => c.name === compareBy) ? compareBy : '';
  const wanted = config?.chart === 'donut' ? '' : config?.series || '';
  // el resultado corresponde a lo pedido ahora, no al gráfico anterior
  const fresh = !error && !loading && !!r?.labels?.length && !r.all_suppressed && r.chart === config?.chart
    && r.x_label === config.x && (r.series_label || '') === wanted;
  const cell = fresh && picked?.key === key ? picked : null;
  const share = config?.share || '';
  const filtersOf = (i, j) => cellFilters(r, i, j, builder.colsByName);
  const choose = (i, j) => {
    if (!fresh) return;
    if (!filtersOf(i, j)) {
      onToast('«Otros» junta varios grupos: elige uno solo para ver quiénes son.');
      return;
    }
    setPicked(cell && cell.i === i && cell.j === j ? null : { key, i, j });
  };
  // la misma elección en una lista, para quien usa teclado o un celular
  const choices = fresh ? r.labels.flatMap((l, i) => r.series.map((s, j) => ({ i, j, v: s.values[i], text: r.series_label ? `${l} · ${s.name}` : l })))
    .filter((c) => c.v !== null && c.v !== 0 && filtersOf(c.i, c.j)) : [];
  const warning = config ? tautology(config, indicators) : '';
  // v6 · indicadores que usa este gráfico: siempre se muestra el corte que aplican
  const usedNames = new Set(missingColumns(config, []));
  const usedIndicators = (config?.indicators || []).filter((d) => usedNames.has(d.name));
  const chart = asTable ? 'table' : config?.chart;
  const firstLoad = loading && !r && !error; // aún no hay nada que mostrar
  const noChart = !r || r.empty || r.all_suppressed || !r.labels?.length;
  const boxHeight = CHART_HEIGHT[config?.chart] || 460;

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#1d5b90]">Dashboard · {menuLabel}</p>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#10263c] mt-1">{title}</h1>
          <p className="text-sm text-[#56748d] mt-1 break-words">{subtitle}</p>
          <ActiveFilters filters={config?.filters} colsByName={builder.colsByName}
            onRemove={builder.removeFilter} onClear={builder.clearFilters} />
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
        <div className="mt-6 grid grid-cols-2 xl:grid-cols-4 gap-4">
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

      <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-3">
        {choices.length > 0 && (
          <label htmlFor={pickId} className="text-[13px] font-semibold text-[#10263c] inline-flex items-center gap-2">
            Ver quiénes son
            <select id={pickId} value={cell ? `${cell.i}-${cell.j}` : ''}
              onChange={(e) => { const [i, j] = e.target.value.split('-').map(Number); setPicked(e.target.value ? { key, i, j } : null); }}
              className="h-9 px-2.5 rounded-lg border border-[#c9dceb] bg-white text-[13px] font-normal text-[#10263c] focus:outline-none focus:border-[#1d5b90] max-w-[240px]">
              <option value="">(Toca el gráfico o elige)</option>
              {choices.map((c) => <option key={`${c.i}-${c.j}`} value={`${c.i}-${c.j}`}>{c.text}</option>)}
            </select>
          </label>
        )}
        {config && <ComparePicker builder={builder} value={by} onChange={setCompareBy} />}
      </div>

      <div ref={ref} aria-busy={loading} className="mt-3 bg-white rounded-2xl border border-[#c9dceb] p-6 shadow-sm relative min-w-0">
        {loading && <Loader2 data-no-export aria-hidden="true" className="absolute right-5 top-5 w-4 h-4 text-[#1d5b90] animate-spin" />}
        <p data-no-export role="status" className="sr-only">{loading && !firstLoad ? 'Actualizando el gráfico…' : ''}</p>
        <div>
          {error ? (
            <div role="alert" style={{ minHeight: boxHeight }} className="flex items-center justify-center text-center text-sm text-[#56748d] px-6 break-words">{error}</div>
          ) : firstLoad ? (
            <div role="status" style={{ minHeight: boxHeight }} className="flex items-center justify-center text-center text-sm text-[#56748d] px-6">Preparando el gráfico…</div>
          ) : noChart ? (
            <div style={{ minHeight: boxHeight }} className="flex flex-col justify-center">
              <BuilderChart result={r} chart={chart} tall seriesOrder={seriesOrder} labelOrder={labelOrder} />
            </div>
          ) : (
            <>
              <SeriesLegend result={r} chart={chart} seriesOrder={seriesOrder} />
              <BuilderChart result={r} chart={chart} tall share={share} units={config.units} seriesOrder={seriesOrder} labelOrder={labelOrder}
                onPick={choose} picked={cell} />
              {config.chart === 'donut' && !asTable && r.x_bounds && r.labels.length > MAX_SLICES && (
                <p className="mt-3 text-xs text-[#56748d]">Son muchos rangos para un pastel: en la Gráfica de Barras se comparan mejor.</p>
              )}
              {config.chart === 'donut' && !asTable && !r.x_bounds && r.labels.length > MAX_SLICES && (
                <p className="mt-3 text-xs text-[#56748d]">Las partes más pequeñas están juntas en «Otros» para que se entienda. En barras o en la tabla se ven todas.</p>
              )}
            </>
          )}
        </div>
      </div>

      {cell && (
        <GroupDetail fileId={fileId} builder={builder} mapping={mapping} indicators={indicators} cell={cell}
          filters={filtersOf(cell.i, cell.j)} onClose={() => setPicked(null)} />
      )}
      {fresh && by && <ComparePanels fileId={fileId} builder={builder} by={by} share={share} indicators={indicators} />}

      {k && !error && (
        <div className="mt-5 bg-[#e6f0fa] border border-[#c9dceb] rounded-2xl p-5 flex items-start gap-3">
          <Info className="w-5 h-5 text-[#1d5b90] shrink-0 mt-0.5" />
          <div className="text-sm text-[#23415e]">
            <p className="font-semibold text-[#10263c]">
              {k.additive
                ? `«${r.labels[k.maxI]}» ${r.agg === 'sum' ? 'tiene la suma más alta' : 'concentra la mayor proporción de registros'}.`
                : `«${r.labels[k.maxI]}» tiene el valor más alto (${r.y_label}: ${k.fv(k.maxV)}).`}
            </p>
            <p className="mt-1">
              {k.additive && `Representa el ${k.share(k.maxV)} del total mostrado (${k.fv(k.maxV)} de ${k.fv(k.sum)}). `}
              Los gráficos describen los datos cargados; no constituyen una recomendación clínica.
            </p>
            {usedIndicators.map((d) => (
              <p key={d.name} className="mt-1 text-xs text-[#56748d] break-words">
                • Indicador «{d.name}»: {ruleText(d)} Es una agrupación de los datos, no un diagnóstico.
              </p>
            ))}
            {r.suppressed > 0 && <p className="mt-1 text-xs text-[#56748d]">• {suppressedNote(r.suppressed)}</p>}
            {r.y_non_numeric > 0 && <p className="mt-1 text-xs text-[#56748d]">• {nonNumericNote(r.y_non_numeric, r.y_label)}</p>}
            {r.impossible > 0 && <p className="mt-1 text-xs text-[#56748d]">• {impossibleNote(r.impossible)}</p>}
            {warning && <p className="mt-1 text-xs text-[#7a4300]">• {warning}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
