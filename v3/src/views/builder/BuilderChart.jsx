import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Cell,
  LabelList,
  LineChart,
  Line,
  PieChart,
  Pie,
} from 'recharts';
import { CHART_COLORS, HEAT_RAMP, SINGLE_COLOR, fmtNum, stableColor } from './palette';

/**
 * v3 · Dibuja el resultado del constructor (barras, apiladas, horizontales, líneas,
 * circular, mapa de calor y tabla). Cada grupo usa un color distinto.
 * Los valores ocultos por privacidad (grupos de menos de 3 personas) llegan como null.
 */

const AXIS = { fill: '#56748d', fontSize: 12 };
const truncate = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function makeFormat(result) {
  const dec = result.agg === 'count' && !result.pct ? 0 : 1;
  return (v) => (v === null || v === undefined ? '<3' : `${fmtNum(v, dec)}${result.pct ? ' %' : ''}`);
}

function TipBox({ active, payload, label, fv, multi }) {
  if (!active || !payload || payload.length === 0) return null;
  const title = label ?? payload[0]?.payload?.name;
  return (
    <div className="bg-white border border-[#c9dceb] rounded-lg px-3 py-2 shadow-sm text-xs max-w-[260px]">
      <p className="font-semibold text-[#10263c] mb-1">{title}</p>
      {payload.map((p) => (
        <p key={p.dataKey} className="text-[#23415e] flex items-center gap-1.5">
          {multi && <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: p.color || p.fill }} />}
          {multi ? `${p.name}: ` : ''}
          <span className="font-semibold text-[#10263c]">
            {p.value === null || p.value === undefined ? 'Oculto (menos de 3 personas)' : fv(p.value)}
          </span>
        </p>
      ))}
    </div>
  );
}

export function SeriesLegend({ result, chart, seriesOrder }) {
  if (!result || result.empty || result.all_suppressed || result.series.length < 2 || chart === 'heatmap' || chart === 'table') return null;
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 mb-2">
      {result.series.map((s, i) => (
        <li key={s.name} className="flex items-center gap-1.5 text-xs text-[#23415e]">
          <span className="w-3 h-3 rounded-sm" style={{ backgroundColor: stableColor(s.name, i, seriesOrder) }} />
          {s.name}
        </li>
      ))}
    </ul>
  );
}

export function BuilderChart({ result, chart, compact = false, multicolor = true, animate = true, tall = false, seriesOrder, labelOrder }) {
  // Sin registros, o todos los grupos ocultos por ser muy pequeños: se explica en vez de dibujar un gráfico vacío
  if (!result || result.empty || result.all_suppressed || !result.labels?.length) {
    return (
      <div role="status" className={`flex items-center justify-center text-center text-sm text-[#56748d] px-6 ${compact ? 'h-[120px]' : 'min-h-[320px]'}`}>
        {result?.message || 'No hay datos para mostrar con esta configuración.'}
      </div>
    );
  }
  const type = chart || result.chart;
  const fv = makeFormat(result);
  const S = result.series;
  const multi = S.length > 1;
  const rows = result.labels.map((name, i) => {
    const r = { name };
    S.forEach((s, j) => { r[`s${j}`] = s.values[i]; });
    return r;
  });
  const single = S.length === 1;
  const paintByCategory = single && multicolor && rows.length <= CHART_COLORS.length;
  const seriesColor = (j) => (single ? SINGLE_COLOR : stableColor(S[j].name, j, seriesOrder));
  const labelColor = (name, i) => stableColor(name, i, labelOrder);
  const labelFmt = (v) => (v === null || v === undefined ? '' : fv(v));
  const tooltip = <Tooltip cursor={{ fill: '#f4f8fc' }} content={<TipBox fv={fv} multi={multi} />} />;

  if (type === 'table') return <DataTable result={result} fv={fv} />;
  if (type === 'heatmap') return <Heatmap result={result} fv={fv} compact={compact} />;

  if (type === 'donut') {
    const vals = rows.map((r) => ({ name: r.name, value: r.s0 || 0 })).filter((r) => r.value > 0);
    const total = vals.reduce((a, b) => a + b.value, 0) || 1;
    const h = compact ? 120 : tall ? 380 : 300;
    return (
      <div className={compact ? '' : 'flex flex-col lg:flex-row items-center gap-6'}>
        <div className={`relative ${compact ? 'w-full' : 'w-full lg:w-1/2'}`} style={{ height: h }}>
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={vals} dataKey="value" nameKey="name" innerRadius={compact ? 30 : tall ? 100 : 75} outerRadius={compact ? 55 : tall ? 158 : 118}
                paddingAngle={1.5} startAngle={90} endAngle={-270} stroke="#fff" strokeWidth={2} isAnimationActive={animate && !compact}>
                {vals.map((v) => <Cell key={v.name} fill={labelColor(v.name, result.labels.indexOf(v.name))} />)}
              </Pie>
              {!compact && tooltip}
            </PieChart>
          </ResponsiveContainer>
          {!compact && (
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span className="text-3xl font-bold text-[#10263c] leading-none">{fmtNum(result.pct ? result.total : total)}</span>
              <span className="text-xs text-[#56748d] mt-1">registros</span>
            </div>
          )}
        </div>
        {!compact && (
          <div className="w-full lg:w-1/2 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {vals.map((v) => (
              <div key={v.name} className="flex items-start gap-2.5 p-2.5 rounded-xl bg-[#f5f9fd] border border-[#cfe0ed]">
                <span className="w-3 h-3 rounded-full shrink-0 mt-1" style={{ backgroundColor: labelColor(v.name, result.labels.indexOf(v.name)) }} />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#10263c] truncate">{v.name}</p>
                  <p className="text-xs text-[#56748d] mt-0.5">{fv(v.value)} · {fmtNum((v.value / total) * 100, 1)} %</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (type === 'line') {
    return (
      <ResponsiveContainer width="100%" height={compact ? 120 : tall ? 440 : 340}>
        <LineChart data={rows} margin={compact ? { top: 6, right: 6, left: 6, bottom: 6 } : { top: 20, right: 20, left: 0, bottom: 10 }}>
          {!compact && <CartesianGrid vertical={false} stroke="#cfe0ed" />}
          <XAxis dataKey="name" hide={compact} axisLine={{ stroke: '#cfe0ed' }} tickLine={false} tick={AXIS} />
          <YAxis hide={compact} axisLine={false} tickLine={false} tick={AXIS} />
          {!compact && tooltip}
          {S.map((s, j) => (
            <Line key={`s${j}`} type="monotone" dataKey={`s${j}`} name={s.name} stroke={seriesColor(j)} strokeWidth={2.5}
              dot={compact ? false : { r: 3.5, fill: seriesColor(j) }} isAnimationActive={animate && !compact} connectNulls={false} />
          ))}
        </LineChart>
      </ResponsiveContainer>
    );
  }

  if (type === 'barh') {
    const maxChars = Math.min(26, Math.max(...rows.map((r) => r.name.length)));
    const height = compact ? 120 : Math.max(300, rows.length * (14 + 18 * S.length) + 40);
    return (
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={rows} layout="vertical" margin={compact ? { top: 4, right: 4, left: 4, bottom: 4 } : { top: 6, right: 48, left: 8, bottom: 6 }}>
          {!compact && <CartesianGrid horizontal={false} stroke="#cfe0ed" />}
          <XAxis type="number" hide={compact} axisLine={false} tickLine={false} tick={AXIS} />
          <YAxis type="category" dataKey="name" hide={compact} width={Math.min(190, 14 + maxChars * 7)} interval={0}
            axisLine={false} tickLine={false} tick={{ ...AXIS, fill: '#10263c' }} tickFormatter={(v) => truncate(String(v), 26)} />
          {!compact && tooltip}
          {S.map((s, j) => (
            <Bar key={`s${j}`} dataKey={`s${j}`} name={s.name} fill={seriesColor(j)} radius={[0, 5, 5, 0]} maxBarSize={30} isAnimationActive={animate && !compact}>
              {paintByCategory && rows.map((r, i) => <Cell key={r.name} fill={labelColor(r.name, i)} />)}
              {!compact && <LabelList dataKey={`s${j}`} position="right" formatter={labelFmt} fill="#10263c" fontSize={12} fontWeight={600} />}
            </Bar>
          ))}
        </BarChart>
      </ResponsiveContainer>
    );
  }

  // Barras verticales (agrupadas o apiladas)
  const stacked = type === 'stacked';
  const rotate = rows.length > 8 || rows.some((r) => r.name.length > 10);
  const showLabels = !compact && !stacked && rows.length * S.length <= 30;
  return (
    <ResponsiveContainer width="100%" height={compact ? 120 : tall ? 460 : 360}>
      <BarChart data={rows} margin={compact ? { top: 4, right: 4, left: 4, bottom: 4 } : { top: 24, right: 16, left: 0, bottom: 8 }}>
        {!compact && <CartesianGrid vertical={false} stroke="#cfe0ed" />}
        <XAxis dataKey="name" hide={compact} interval={0} height={rotate ? 80 : 36} angle={rotate ? -35 : 0}
          textAnchor={rotate ? 'end' : 'middle'} axisLine={{ stroke: '#cfe0ed' }} tickLine={false} tick={AXIS}
          tickFormatter={(v) => truncate(String(v), 18)} />
        <YAxis hide={compact} axisLine={false} tickLine={false} tick={AXIS} />
        {!compact && tooltip}
        {S.map((s, j) => (
          <Bar key={`s${j}`} dataKey={`s${j}`} name={s.name} stackId={stacked ? 'a' : undefined} fill={seriesColor(j)}
            radius={stacked ? 0 : [5, 5, 0, 0]} maxBarSize={56} stroke={stacked ? '#fff' : undefined} strokeWidth={stacked ? 1 : 0}
            isAnimationActive={animate && !compact}>
            {paintByCategory && rows.map((r, i) => <Cell key={r.name} fill={labelColor(r.name, i)} />)}
            {showLabels && <LabelList dataKey={`s${j}`} position="top" formatter={labelFmt} fill="#10263c" fontSize={S.length > 2 ? 10 : 12} fontWeight={600} />}
          </Bar>
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

function DataTable({ result, fv }) {
  return (
    <div data-export-expand tabIndex={0} role="region" aria-label="Tabla de datos del gráfico"
      className="overflow-auto max-h-[420px] border border-[#cfe0ed] rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1d5b90]">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-[#f5f9fd]">
          <tr>
            <th className="text-left px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-[#56748d] border-b border-[#cfe0ed]">{result.x_label}</th>
            {result.series.map((s) => (
              <th key={s.name} className="text-right px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-[#56748d] border-b border-[#cfe0ed]">{s.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {result.labels.map((lab, i) => (
            <tr key={lab} className="border-b border-[#e3edf6] last:border-0">
              <td className="px-4 py-2 text-[#10263c]">{lab}</td>
              {result.series.map((s) => (
                <td key={s.name} className={`px-4 py-2 text-right tabular-nums ${s.values[i] === null ? 'text-[#56748d] italic' : 'text-[#23415e]'}`}>
                  {s.values[i] === null ? '<3 (oculto)' : fv(s.values[i])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Heatmap({ result, fv, compact }) {
  const max = Math.max(1e-9, ...result.series.flatMap((s) => s.values).filter((v) => v !== null));
  const cols = result.series;
  return (
    <div className="overflow-x-auto">
      <table className={`w-full border-separate ${compact ? 'border-spacing-[2px]' : 'border-spacing-1'}`}>
        {!compact && (
          <thead>
            <tr>
              <th />
              {cols.map((c) => (
                <th key={c.name} className="text-xs font-semibold text-[#10263c] px-1 pb-1 align-bottom">{c.name}</th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {result.labels.map((lab, i) => (
            <tr key={lab}>
              {!compact && <td className="text-xs text-[#10263c] pr-2 text-right whitespace-nowrap">{truncate(lab, 24)}</td>}
              {cols.map((c) => {
                const v = c.values[i];
                const k = v === null ? -1 : Math.round((v / max) * (HEAT_RAMP.length - 1));
                return (
                  <td key={c.name} title={`${lab} · ${c.name}: ${v === null ? 'oculto (menos de 3 personas)' : fv(v)}`}
                    className={`text-center rounded-md ${compact ? 'h-3' : 'h-9 text-xs font-semibold min-w-[44px]'}`}
                    style={{ backgroundColor: v === null ? '#eef1f4' : HEAT_RAMP[Math.max(0, k)], color: v === null ? '#56748d' : k >= 6 ? '#fff' : '#10263c' }}>
                    {compact ? '' : v === null ? '<3' : fv(v)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {!compact && (
        <p className="text-xs text-[#56748d] mt-2">Filas: {result.x_label} · Columnas: {result.series_label}. Más oscuro = más registros.</p>
      )}
    </div>
  );
}
