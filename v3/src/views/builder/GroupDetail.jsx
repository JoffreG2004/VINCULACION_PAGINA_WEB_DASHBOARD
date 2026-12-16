import { useMemo } from 'react';
import { Filter, X } from 'lucide-react';
import { DistBars } from './HealthSummary';
import { fmtNum } from './palette';
import { toPayload } from '../../controllers/useChartBuilder';
import { useQueries } from '../../controllers/useQueries';
import { SHEET_FIELD } from '../../controllers/columnMatching';
import { MAX_FILTERS } from '../../controllers/filters';
import { columnOfRole, healthColumns } from '../../controllers/columnMapping';

/** v7 · Quiénes son los del grupo elegido (barra, punto, parte del pastel o celda), con opción de ver solo ese grupo. */
const CARD = 'bg-white rounded-2xl border border-[#c9dceb] shadow-sm min-w-0';

export function GroupDetail({ fileId, builder, mapping, indicators, cell, filters, onClose }) {
  const { config, columns, result: r } = builder;
  const fields = useMemo(() => {
    const role = (k) => columnOfRole(k, config.sheet_name, mapping, columns);
    const names = [...healthColumns(columns).map((g) => g.name), SHEET_FIELD, role('sexo'), role('lugar'), role('edad')];
    return [...new Set(names)].filter((n) => n && n !== r.x_label && n !== r.series_label && columns.some((c) => c.name === n)).slice(0, 4);
  }, [columns, r.x_label, r.series_label, config.sheet_name, mapping]);
  const all = [...config.filters, ...filters];
  const tooMany = all.length > MAX_FILTERS;
  const { results, loading } = useQueries(tooMany ? [] : fields.map((name) => toPayload(fileId, {
    ...config, indicators, chart: 'bar', x: name, y: 'count', series: '', top: 0, order: '', pct: false, share: '', filters: all,
  })));
  const n = r.series[cell.j].values[cell.i];
  return (
    <section aria-labelledby="detalle-grupo" className={`${CARD} mt-5 p-5 border-l-4 border-l-[#f47230]`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="detalle-grupo" className="text-[15px] font-bold text-[#10263c] break-words">
            {r.x_label}: {r.labels[cell.i]}{r.series_label ? ` · ${r.series_label}: ${r.series[cell.j].name}` : ''}
          </h2>
          <p className="text-xs text-[#56748d] mt-0.5">
            {r.pct ? `${fmtNum(n, 1)} % del total` : r.agg === 'count' ? `${fmtNum(n)} registros en este grupo` : `${r.y_label}: ${fmtNum(n, 1)}`}. Así se reparten:
          </p>
        </div>
        <div className="flex gap-2 shrink-0">
          {!tooMany && (
            <button type="button" onClick={() => { builder.addFilters(filters); onClose(); }}
              className="h-8 px-3 rounded-lg border border-[#c9dceb] text-[13px] font-medium text-[#1d5b90] hover:bg-[#f4f8fc] inline-flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5" aria-hidden="true" /> Ver solo este grupo
            </button>
          )}
          <button type="button" onClick={onClose} aria-label="Cerrar el detalle" className="w-8 h-8 shrink-0 rounded-lg border border-[#c9dceb] text-[#1d5b90] hover:bg-[#f4f8fc] flex items-center justify-center">
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
      {tooMany ? (
        <p role="status" className="mt-3 text-sm text-[#7a4300]">Hay demasiados filtros para ver el detalle: quita alguno.</p>
      ) : fields.length === 0 ? (
        <p className="mt-3 text-sm text-[#56748d]">No hay otros campos para mostrar. Agrega columnas o mapéalas para ver más.</p>
      ) : (
        <div aria-busy={loading} className="mt-4 grid gap-x-6 gap-y-4 md:grid-cols-2">
          {fields.map((name, k) => <DistBars key={name} title={name} result={results[k]?.data} error={results[k]?.error} />)}
        </div>
      )}
    </section>
  );
}
