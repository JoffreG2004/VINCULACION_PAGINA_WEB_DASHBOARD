import { BuilderChart, SeriesLegend } from './BuilderChart';
import { MatrixTable } from './MatrixTable';
import { fmtNum } from './palette';
import { toPayload } from '../../controllers/useChartBuilder';
import { useQueries } from '../../controllers/useQueries';
import { MAX_FILTERS } from '../../controllers/filters';
import { sharedResult, sharedScale } from '../../controllers/chartRules';
import { alignTo, colorRange, comparable, matrixView } from '../../controllers/matrix';

/** v7 · El mismo gráfico repetido para cada grupo, siempre con la misma escala. */
const MAX_PANELS = 8;
const CARD = 'bg-white rounded-2xl border border-[#c9dceb] shadow-sm min-w-0';

export function ComparePanels({ fileId, builder, by, share, indicators }) {
  const { config, colsByName, result: main } = builder;
  const values = (colsByName[by]?.values || []).slice(0, MAX_PANELS);
  const extra = (colsByName[by]?.values || []).length - values.length;
  const room = config.filters.length < MAX_FILTERS;
  const { results, loading } = useQueries(room ? values.map((v) => toPayload(fileId, {
    ...config, indicators, filters: [...config.filters, { col: by, op: 'in', values: [v], value: '', value2: '' }],
  })) : []);
  const panels = values.map((name, k) => ({ name, error: results[k]?.error, data: results[k]?.data ? alignTo(main, results[k].data) : null }));
  const matrix = config.chart === 'heatmap';
  const donut = config.chart === 'donut';
  const ready = panels.filter((p) => p.data);
  const range = matrix ? colorRange(ready.map((p) => matrixView(p.data, share))) : null;
  const scale = matrix || donut ? null : sharedScale(config.chart, ready.map((p) => sharedResult(p.data, share)));
  const unequal = !share && !main.pct && main.agg === 'count' && !donut;
  if (!room) return <p role="status" className="mt-4 text-sm text-[#7a4300]">Hay demasiados filtros para comparar: quita alguno.</p>;
  return (
    <section aria-label={`Comparación por ${by}`} aria-busy={loading} className="mt-5">
      <h2 className="text-[15px] font-bold text-[#10263c]">Comparación por {by}</h2>
      <p className="text-xs text-[#56748d] mt-0.5">
        {matrix ? 'Todas usan las mismas filas, columnas y escala de color, así se comparan directo.'
          : donut ? 'Cada pastel reparte el 100 % de su propio grupo: compara los porcentajes, no los tamaños.'
            : 'Todos usan los mismos grupos y la misma escala, así se comparan directo.'}
        {unequal && ` Si los grupos tienen tamaños distintos, usa ${matrix ? '«% de la fila»' : '«Ver como» en porcentaje'}.`}
        {extra > 0 && ` Se muestran ${values.length} grupos; ${extra} más quedan fuera.`}
      </p>
      <div className="mt-3 grid gap-4 xl:grid-cols-2">
        {panels.map((p) => (
          <article key={p.name} className={`${CARD} p-4`}>
            <h3 className="text-[13px] font-bold text-[#10263c] break-words">
              {p.name} {p.data && <span className="font-normal text-[#56748d]">· {fmtNum(p.data.total)} registros</span>}
            </h3>
            <div className="mt-2">
              {p.error ? <p className="text-sm text-[#7a4300]">{p.error}</p>
                : p.data && !matrix ? (
                  <>
                    <SeriesLegend result={p.data} chart={config.chart} seriesOrder={builder.seriesOrder} />
                    <BuilderChart result={p.data} chart={config.chart} share={share} units={config.units} domain={scale?.domain}
                      height={donut ? 200 : 300} animate={false} seriesOrder={builder.seriesOrder} labelOrder={builder.labelOrder} />
                  </>
                ) : p.data ? <MatrixTable result={p.data} share={share} range={range} small />
                  : <p role="status" className="text-sm text-[#56748d] py-6 text-center">Calculando…</p>}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

/** Lista «Comparar por»: solo categorías que no están ya en el gráfico. */
export function ComparePicker({ builder, value, onChange }) {
  return (
    <label className="text-[13px] font-semibold text-[#10263c] inline-flex items-center gap-2">
      Comparar por
      <select value={value} onChange={(e) => onChange(e.target.value)}
        className="h-9 px-2.5 rounded-lg border border-[#c9dceb] bg-white text-[13px] font-normal text-[#10263c] focus:outline-none focus:border-[#1d5b90] max-w-[240px]">
        <option value="">(Sin comparar)</option>
        {comparable(builder).map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
      </select>
    </label>
  );
}
