import { HeartPulse } from 'lucide-react';
import { GLUCOSE, HEALTH_GROUPS, PRESSURE } from '../../config/healthRanges';
import { toPayload } from '../../controllers/useChartBuilder';
import { useQueries } from '../../controllers/useQueries';
import { healthColumns } from '../../controllers/columnMapping';
import { ruleText } from '../../controllers/indicators';
import { fmtNum } from './palette';

/**
 * v7 · Cuántas personas caen en cada rango de presión, glicemia e IMC.
 * Tocar una barra filtra la matriz (y los demás gráficos) por ese rango.
 */
const TONE = { ok: '#2f9e75', watch: '#f2a600', high: '#d1495b', none: '#9fb3be' };

/** Barras simples de un conteo: nombre, barra, cantidad y porcentaje. */
export function DistBars({ title, result, error = '', onPick = null, active = [] }) {
  const group = HEALTH_GROUPS.find((g) => g.name === title);
  if (error) return <div><h3 className="text-[13px] font-semibold text-[#10263c]">{title}</h3><p className="mt-1 text-xs text-[#7a4300]">{error}</p></div>;
  const values = result?.series?.[0]?.values || [];
  const rows = (result?.labels || []).map((label, i) => ({ label, value: values[i] }));
  const known = rows.filter((r) => r.label !== group?.missing);
  const missing = rows.find((r) => r.label === group?.missing);
  const total = (result?.total || 0) - (missing?.value || 0);
  const max = Math.max(1, ...known.map((r) => r.value || 0));
  return (
    <div className="min-w-0">
      <h3 className="text-[13px] font-semibold text-[#10263c]">{title}</h3>
      {!result ? <p role="status" className="mt-1 text-xs text-[#56748d]">Calculando…</p>
        : known.length === 0 ? <p className="mt-1 text-xs text-[#56748d]">{result.message || 'Sin datos para mostrar.'}</p> : (
          <ul className="mt-1.5 space-y-1">
            {known.map((r) => {
              const tone = group ? TONE[group.tones[group.labels.indexOf(r.label)]] || TONE.none : '#1d5b90';
              const hidden = r.value === null || r.value === undefined;
              const on = active.includes(r.label);
              const text = hidden ? 'menos de 3' : `${fmtNum(r.value)} · ${fmtNum(total ? (r.value / total) * 100 : 0, 1)} %`;
              const body = (
                <>
                  <span className="flex items-baseline justify-between gap-2 text-[12.5px]">
                    <span className={`min-w-0 break-words ${on ? 'font-bold text-[#10263c]' : 'text-[#23415e]'}`}>{r.label}</span>
                    <span className="shrink-0 font-semibold text-[#10263c]">{text}</span>
                  </span>
                  <span aria-hidden="true" className="mt-0.5 block h-2 rounded-full bg-[#edf3f8] overflow-hidden">
                    <span className="block h-full rounded-full" style={{ width: `${((r.value || 0) / max) * 100}%`, backgroundColor: tone }} />
                  </span>
                </>
              );
              return (
                <li key={r.label}>
                  {onPick && !hidden ? (
                    <button type="button" aria-pressed={on} onClick={() => onPick(r.label)} title={on ? 'Quitar este filtro' : 'Ver solo este grupo en la matriz'}
                      className={`w-full text-left rounded-lg px-2 py-1 -mx-2 hover:bg-[#f4f8fc] ${on ? 'bg-[#e6f0fa] ring-1 ring-[#1d5b90]' : ''}`}>{body}</button>
                  ) : <div className="py-1">{body}</div>}
                </li>
              );
            })}
          </ul>
        )}
      {missing && (missing.value === null || missing.value > 0) && (
        <p className="mt-1 text-[11.5px] text-[#56748d]">{missing.value === null ? 'Menos de 3' : fmtNum(missing.value)} sin dato (no entran en el porcentaje).</p>
      )}
    </div>
  );
}

export function HealthSummary({ fileId, builder, indicators }) {
  const { config, columns } = builder;
  const groups = healthColumns(columns);
  const { results, loading } = useQueries(groups.map((g) => toPayload(fileId, {
    ...config, indicators, chart: 'bar', x: g.name, y: 'count', series: '', top: 0, order: '', pct: false,
    filters: config.filters.filter((f) => f.col !== g.name), // su propio filtro no la afecta: así se puede cambiar de grupo
  })));
  if (groups.length === 0) return null;
  const has = (g) => groups.includes(g);
  const crossing = config.x === PRESSURE.name && config.series === GLUCOSE.name;

  return (
    <section aria-labelledby="rangos-salud" aria-busy={loading} className="mt-5 bg-white rounded-2xl border border-[#c9dceb] shadow-sm p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="rangos-salud" className="text-[15px] font-bold text-[#10263c] flex items-center gap-2">
            <HeartPulse className="w-4 h-4 text-[#1d5b90]" aria-hidden="true" /> Rangos de salud
          </h2>
          <p className="text-xs text-[#56748d] mt-0.5">Son indicios según rangos oficiales, no diagnósticos. Toca un grupo para ver solo esas personas en la matriz.</p>
        </div>
        {has(PRESSURE) && has(GLUCOSE) && !crossing && (
          <button type="button" onClick={() => builder.update({ x: PRESSURE.name, series: GLUCOSE.name, y: 'count' })}
            className="text-[13px] font-medium px-3.5 py-2 rounded-lg border border-[#c9dceb] bg-white text-[#1d5b90] hover:bg-[#f4f8fc]">
            Cruzar presión con diabetes
          </button>
        )}
      </div>
      <div className={`mt-4 grid gap-x-8 gap-y-5 md:grid-cols-2 ${groups.length > 2 ? 'xl:grid-cols-3' : ''}`}>
        {groups.map((g, k) => {
          const rule = indicators.find((d) => d.name === g.name);
          const own = config.filters.find((f) => f.col === g.name && f.op === 'in');
          return (
            <div key={g.name} className="min-w-0">
              <DistBars title={g.name} result={results[k]?.data} error={results[k]?.error} active={own?.values || []}
                onPick={(label) => builder.toggleValue(g.name, label)} />
              <p className="mt-2 text-[11.5px] text-[#56748d] break-words">{g.note}</p>
              <details className="mt-1 text-[11.5px] text-[#56748d]">
                <summary className="cursor-pointer font-medium text-[#1d5b90]">Ver los rangos usados</summary>
                <p className="mt-1 break-words">{ruleText(rule)}</p>
                <p className="mt-1">Fuente: {g.source}.</p>
              </details>
            </div>
          );
        })}
      </div>
    </section>
  );
}
