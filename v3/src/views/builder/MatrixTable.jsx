import { HEAT_RAMP, fmtNum } from './palette';
import { colorRange, matrixView } from '../../controllers/matrix';

/**
 * v7 · La matriz X / Y: filas × columnas, color según el valor y totales.
 *
 * range: [mín, máx] para compartir la escala de color entre varias matrices.
 * onCell(i, j): si viene, las celdas con dato se pueden elegir (clic o Enter).
 * canPick(i, j): qué celdas se pueden elegir · selected: { i, j }.
 */
const FLAG_TEXT = { s: ['<3', 'oculto: menos de 3 registros'], nd: ['–', 'sin dato'] };

export function MatrixTable({ result, share = '', range = null, onCell = null, canPick = null, selected = null, small = false }) {
  const view = matrixView(result, share);
  const [lo, hi] = range || colorRange([view]);
  const dec = view.share || result.agg !== 'count' ? 1 : 0;
  const unit = view.share || result.pct ? ' %' : '';
  const show = (v) => `${fmtNum(v, dec)}${unit}`;
  const tone = (v) => Math.max(0, Math.min(HEAT_RAMP.length - 1, Math.round(((v - lo) / (hi - lo || 1)) * (HEAT_RAMP.length - 1))));
  const totals = view.additive && !result.pct;
  const total = (t) => `${t.partial && !t.value ? '–' : fmtNum(t.value, result.agg === 'count' ? 0 : 1)}${t.partial ? '*' : ''}`;
  const headCls = `font-semibold text-[#10263c] px-1.5 py-1 ${small ? 'text-[10.5px]' : 'text-xs'}`;
  const cellCls = small ? 'h-7 text-[11px] min-w-[34px]' : 'h-10 text-[13px] min-w-[52px]';

  return (
    <div data-export-expand className="overflow-x-auto custom-scrollbar">
      <table className="w-full border-separate border-spacing-1">
        <caption className="sr-only">{result.y_label}: {result.x_label} en las filas y {result.series_label} en las columnas</caption>
        <thead>
          <tr>
            <td />
            <th scope="colgroup" colSpan={result.series.length} className={`${headCls} text-center text-[#1d5b90]`}>{result.series_label}</th>
            {totals && <td />}
          </tr>
          <tr>
            <th scope="col" className={`${headCls} text-left text-[#1d5b90]`}>{result.x_label}</th>
            {result.series.map((s) => <th key={s.name} scope="col" className={`${headCls} align-bottom`}>{s.name}</th>)}
            {totals && <th scope="col" className={`${headCls} text-[#56748d]`}>Total</th>}
          </tr>
        </thead>
        <tbody>
          {result.labels.map((label, i) => (
            <tr key={label}>
              <th scope="row" className={`${headCls} text-left align-middle whitespace-nowrap max-w-[220px] truncate`} title={label}>{label}</th>
              {result.series.map((s, j) => {
                const c = view.cells[j][i];
                const on = selected?.i === i && selected?.j === j;
                const k = c.value === null ? -1 : tone(c.value);
                const style = c.value === null
                  ? { backgroundColor: '#eef1f4', color: '#56748d' }
                  : { backgroundColor: HEAT_RAMP[k], color: k >= 6 ? '#fff' : '#10263c' };
                const text = c.value === null ? FLAG_TEXT[c.flag || 'nd'][0] : show(c.value);
                const said = c.value === null ? FLAG_TEXT[c.flag || 'nd'][1] : `${show(c.value)}${view.share ? ` (${fmtNum(c.raw)})` : ''}`;
                const title = `${result.x_label} ${label} · ${result.series_label} ${s.name}: ${said}`;
                const pick = onCell && c.raw !== null && c.raw !== 0 && (!canPick || canPick(i, j));
                return (
                  <td key={s.name} className={`p-0 text-center rounded-md font-semibold ${cellCls}`} style={style} title={title}>
                    {pick ? (
                      <button type="button" aria-pressed={on} aria-label={`${title}. Ver detalle`} onClick={() => onCell(i, j)}
                        className={`w-full h-full rounded-md ${cellCls} hover:outline hover:outline-2 hover:outline-[#f47230] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#f47230] ${on ? 'outline outline-[3px] outline-[#f47230]' : ''}`}>
                        {text}
                      </button>
                    ) : text}
                  </td>
                );
              })}
              {totals && <td className={`text-center font-semibold text-[#23415e] bg-[#f5f9fd] rounded-md ${cellCls}`}>{total(view.rowTotals[i])}</td>}
            </tr>
          ))}
          {totals && (
            <tr>
              <th scope="row" className={`${headCls} text-left align-middle text-[#56748d]`}>Total</th>
              {view.colTotals.map((t, j) => <td key={result.series[j].name} className={`text-center font-semibold text-[#23415e] bg-[#f5f9fd] rounded-md ${cellCls}`}>{total(t)}</td>)}
              <td className={`text-center font-bold text-[#10263c] bg-[#e6f0fa] rounded-md ${cellCls}`}>{total(view.total)}</td>
            </tr>
          )}
        </tbody>
      </table>
      {!small && (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#56748d]">
          <span className="inline-flex items-center gap-1.5">
            {show(lo)}
            <span aria-hidden="true" className="inline-block w-28 h-2.5 rounded-full" style={{ background: `linear-gradient(90deg, ${HEAT_RAMP[0]}, ${HEAT_RAMP[5]}, ${HEAT_RAMP[10]})` }} />
            {show(hi)}
          </span>
          <span>Más oscuro = valor más alto.</span>
          {view.total.partial && totals && <span>* Suma solo lo que está a la vista: hay celdas con menos de 3 registros ocultas{view.share ? ', y los porcentajes no las cuentan' : ''}.</span>}
        </div>
      )}
    </div>
  );
}
