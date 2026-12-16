import { useRef, useState } from 'react';
import { Download, Info, Loader2, Plus, Wand2 } from 'lucide-react';
import { ActiveFilters } from './ActiveFilters';
import { MatrixTable } from './MatrixTable';
import { HealthSummary } from './HealthSummary';
import { GroupDetail } from './GroupDetail';
import { ComparePanels, ComparePicker } from './ComparePanels';
import { exportChartPng } from './exportPng';
import { fmtNum } from './palette';
import { impossibleNote, nonNumericNote, suppressedNote } from './text';
import { toPayload } from '../../controllers/useChartBuilder';
import { tautology } from '../../controllers/chartRules';
import { SHARES, cellFilters, comparable, matrixReading } from '../../controllers/matrix';

/**
 * v7 · Matriz X / Y interactiva: se toca una celda y abajo aparece quiénes son
 * (nivel de presión, indicio de diabetes, hoja, sexo…); «Comparar por» repite la
 * misma matriz para cada grupo, con la misma escala de color.
 */
const CARD = 'bg-white rounded-2xl border border-[#c9dceb] shadow-sm min-w-0';
const GHOST = 'bg-white border border-[#c9dceb] text-[#1d5b90] hover:bg-[#f4f8fc] px-3.5 py-2.5 rounded-lg text-sm font-medium inline-flex items-center gap-2';

export function MatrixView({ fileId, builder, mapping, indicators, mappedRoles, onOpenMapping, onToast }) {
  const { result: r, loading, error, title, subtitle, config, colsByName, pin } = builder;
  const ref = useRef(null);
  const warning = tautology(config, indicators);
  const [picked, setPicked] = useState(null); // { key, i, j }
  const [compareBy, setCompareBy] = useState('');
  const key = JSON.stringify(toPayload(fileId, config));
  const ready = !error && r && r.chart === 'heatmap' && !r.empty && !r.all_suppressed && r.labels?.length > 0
    && r.x_label === config.x && r.series_label === config.series;
  const share = config.share || '';
  const additive = config.y === 'count' || config.agg === 'sum';
  const cell = ready && picked?.key === key ? picked : null;
  const filters = cell ? cellFilters(r, cell.i, cell.j, colsByName) : null;
  const reading = ready ? matrixReading(r, share, (v, view) => `${fmtNum(v, view.share || r.agg !== 'count' ? 1 : 0)}${view.share ? ' %' : ''}`) : null;
  const by = comparable(builder).some((c) => c.name === compareBy) ? compareBy : '';

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#1d5b90]">Dashboard · Matriz X / Y</p>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#10263c] mt-1 break-words">{title}</h1>
          <p className="text-sm text-[#56748d] mt-1 break-words">{subtitle}</p>
          <ActiveFilters filters={config.filters} colsByName={colsByName} onRemove={builder.removeFilter} onClear={builder.clearFilters} />
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={GHOST} onClick={() => onToast(ready && pin() ? 'Matriz agregada a Mi tablero.' : 'No hay matriz para guardar.')}>
            <Plus className="w-4 h-4" aria-hidden="true" /> Agregar a Mi tablero
          </button>
          <button type="button" onClick={() => exportChartPng(ref.current, title, subtitle).then((ok) => { if (!ok) onToast('No se pudo exportar la matriz.'); })}
            className="bg-[#1d5b90] hover:bg-[#123b61] text-white px-4 py-2.5 rounded-lg text-sm font-medium inline-flex items-center gap-2">
            <Download className="w-4 h-4" aria-hidden="true" /> Exportar
          </button>
        </div>
      </div>

      {mappedRoles === 0 && (
        <div className="mt-5 rounded-2xl border border-[#c9dceb] bg-[#e6f0fa] p-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-[#23415e] min-w-0">
            <b className="text-[#10263c]">Dinos qué columna es cada dato.</b> Así la app junta las hojas y te muestra los rangos de presión y glicemia.
          </p>
          <button type="button" onClick={onOpenMapping} className="bg-[#1d5b90] hover:bg-[#123b61] text-white px-4 py-2.5 rounded-lg text-sm font-medium inline-flex items-center gap-2">
            <Wand2 className="w-4 h-4" aria-hidden="true" /> Mapear columnas
          </button>
        </div>
      )}
      {builder.notice && <p role="status" className="mt-5 text-xs text-[#7a4300] bg-[#fff2e2] border border-[#f3d3a6] rounded-xl px-3.5 py-2.5">{builder.notice}</p>}

      <div className="mt-5 flex flex-wrap items-end gap-x-6 gap-y-3">
        <div role="group" aria-label="Cómo ver los números" className={`inline-flex flex-wrap rounded-lg border border-[#c9dceb] bg-white p-0.5 ${additive ? '' : 'opacity-50'}`}>
          {SHARES.map(([v, t]) => (
            <button key={v} type="button" disabled={!additive} aria-pressed={additive && share === v} onClick={() => builder.update({ share: v })}
              className={`px-3 py-1.5 rounded-md text-[13px] font-medium ${additive && share === v ? 'bg-[#1d5b90] text-white' : 'text-[#23415e] hover:bg-[#f4f8fc]'}`}>{t}</button>
          ))}
        </div>
        <ComparePicker builder={builder} value={by} onChange={setCompareBy} />
      </div>

      <div ref={ref} aria-busy={loading} className={`${CARD} mt-3 p-5 relative`}>
        {loading && <Loader2 data-no-export aria-hidden="true" className="absolute right-4 top-4 w-4 h-4 text-[#1d5b90] animate-spin" />}
        {ready ? (
          <>
            <p className="mb-3 rounded-lg bg-[#f4f9fe] border border-[#dbe8f3] px-3 py-2 text-[12.5px] text-[#23415e] break-words">
              <b className="text-[#10263c]">Cómo leerlo:</b> {reading.how} {reading.example} {reading.marks}
            </p>
            <p data-no-export className="mb-2 text-xs text-[#56748d]">
              {fmtNum(r.total)} registros{r.filtered_out ? ` (${fmtNum(r.filtered_out)} fuera por los filtros)` : ''}. Toca una celda para ver quiénes son.
            </p>
            <MatrixTable result={r} share={share} selected={cell}
              canPick={(i, j) => !!cellFilters(r, i, j, colsByName)}
              onCell={(i, j) => setPicked(cell && cell.i === i && cell.j === j ? null : { key, i, j })} />
          </>
        ) : (
          <div role={error ? 'alert' : 'status'} className="min-h-[280px] flex items-center justify-center text-center text-sm text-[#56748d] px-6 break-words">
            {error || (!loading && r?.message) || 'Preparando la matriz…'}
          </div>
        )}
      </div>

      {cell && filters && (
        <GroupDetail fileId={fileId} builder={builder} mapping={mapping} indicators={indicators} cell={cell} filters={filters} onClose={() => setPicked(null)} />
      )}
      {ready && by && <ComparePanels fileId={fileId} builder={builder} by={by} share={additive ? share : ''} indicators={indicators} />}

      <HealthSummary fileId={fileId} builder={builder} indicators={indicators} />

      {ready && (
        <div className="mt-5 bg-[#e6f0fa] border border-[#c9dceb] rounded-2xl p-4 flex items-start gap-3 text-xs text-[#56748d]">
          <Info className="w-4 h-4 text-[#1d5b90] shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1 break-words">
            <p>La matriz describe los datos cargados; no es una recomendación clínica.</p>
            {r.suppressed > 0 && <p>{suppressedNote(r.suppressed)}</p>}
            {r.y_non_numeric > 0 && <p>{nonNumericNote(r.y_non_numeric, r.y_label)}</p>}
            {r.impossible > 0 && <p>{impossibleNote(r.impossible)}</p>}
            {warning && <p className="text-[#7a4300]">{warning}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
