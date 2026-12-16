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
  Text,
} from 'recharts';
import { MatrixTable } from './MatrixTable';
import { isSlicedInOrder, readingText, sharedResult, slices, withUnit, yScale } from '../../controllers/chartRules';
import { CHART_COLORS, SINGLE_COLOR, fmtNum, stableColor } from './palette';

/**
 * v3 · Dibuja el resultado del constructor (barras, apiladas, horizontales, líneas,
 * circular, mapa de calor y tabla). Cada grupo usa un color distinto.
 * Los valores ocultos por privacidad (grupos de menos de 3 personas) llegan como null.
 */

const AXIS = { fill: '#56748d', fontSize: 12 };
const AXIS_X = { fill: '#10263c', fontSize: 12.5, fontWeight: 600 };
const AXIS_LINE = { stroke: '#8fb0cb' };
const truncate = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function makeFormat(result) {
  const dec = result.agg === 'count' && !result.pct ? 0 : 1;
  return (v) => (v === null || v === undefined ? '<3' : `${fmtNum(v, dec)}${result.pct ? ' %' : ''}`);
}

/** Por qué no hay número: oculto por ser muy pocos, o sin dato. */
const NO_VALUE = { nd: 'Sin dato', few: 'Sin porcentaje: casi todo el grupo está oculto' };
const noValue = (flag) => NO_VALUE[flag] || 'Oculto (menos de 3 personas)';

/** Rótulo de un eje: cuál es y qué muestra. */
function AxisTitle({ tag, children, className = '' }) {
  return (
    <p className={`flex items-center gap-2 text-[13px] font-semibold text-[#10263c] ${className}`}>
      <span className="shrink-0 rounded-md bg-[#e6f0fa] text-[#1d5b90] text-[11px] font-bold px-2 py-0.5">{tag}</span>
      <span className="min-w-0 break-words">{children}</span>
    </p>
  );
}

/** Nombre completo de cada grupo, en varias líneas si hace falta. */
function GroupTick({ x, y, payload, width, visibleTicksCount }) {
  return (
    <Text x={x} y={y} width={Math.max(40, width / (visibleTicksCount || 1) - 6)} textAnchor="middle" verticalAnchor="start" maxLines={3} {...AXIS_X}>
      {String(payload.value)}
    </Text>
  );
}

function TipBox({ active, payload, label, fv, multi, hint }) {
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
            {p.value === null || p.value === undefined ? noValue(p.payload?.[`f${String(p.dataKey).slice(1)}`]) : fv(p.value)}
          </span>
        </p>
      ))}
      {hint && <p className="mt-1 text-[#56748d]">Toca para ver quiénes son</p>}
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

/**
 * v7 · share: 'row' | 'col' (porcentaje dentro de cada grupo) · units: { x, y } de las columnas mapeadas
 * domain: escala común cuando se comparan varios gráficos · onPick(i, j): tocar un grupo · picked: { i, j }
 */
export function BuilderChart({
  result: raw, chart, compact = false, multicolor = true, animate = true, tall = false, seriesOrder, labelOrder, share = '',
  units = null, domain = null, onPick = null, picked = null, height = 0,
}) {
  const result = (chart || raw?.chart) === 'heatmap' ? raw : sharedResult(raw, share);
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
    S.forEach((s, j) => { r[`s${j}`] = s.values[i]; r[`f${j}`] = s.flags?.[i]; });
    return r;
  });
  const single = S.length === 1;
  const paintByCategory = single && multicolor && rows.length <= CHART_COLORS.length;
  const seriesColor = (j) => (single ? SINGLE_COLOR : stableColor(S[j].name, j, seriesOrder));
  const labelColor = (name, i) => stableColor(name, i, labelOrder);
  // con varios colores la barra es angosta: el «%» va en el rótulo del eje, no en cada número
  const labelFmt = (v) => (v === null || v === undefined ? '' : multi && result.pct ? fmtNum(v, rows.length * S.length > 12 ? 0 : 1) : fv(v));
  const tooltip = <Tooltip cursor={{ fill: '#f4f8fc' }} content={<TipBox fv={fv} multi={multi} hint={!!onPick} />} />;
  const pick = (i, j) => { if (onPick && (rows[i]?.[`s${j}`] ?? null) !== null) onPick(i, j); };
  const hand = onPick ? { cursor: 'pointer' } : undefined;
  const dim = (i, j) => (picked && (picked.i !== i || picked.j !== j) ? 0.4 : 1);
  const sliceColor = (v) => (v.grouped ? '#9fb3be' : labelColor(v.name, v.i));

  const reading = compact || height ? null : readingText(type, result, units, fv);
  const help = reading?.how && (
    <p className="mb-4 rounded-lg bg-[#f4f9fe] border border-[#dbe8f3] px-3 py-2 text-[12.5px] text-[#23415e] break-words">
      <b className="text-[#10263c]">Cómo leerlo:</b> {reading.how} {reading.example}
    </p>
  );

  if (type === 'table') return <DataTable result={result} fv={fv} />;
  if (type === 'heatmap') return <MatrixTable result={result} share={share} small={compact} />;

  if (type === 'donut') {
    const vals = slices(rows.map((r, i) => ({ name: r.name, value: r.s0 || 0, i })).filter((r) => r.value > 0), isSlicedInOrder(result));
    const total = vals.reduce((a, b) => a + b.value, 0) || 1;
    const h = height || (compact ? 120 : tall ? 380 : 300);
    const small = height > 0;
    const drawing = (
      <div className={compact ? '' : `flex flex-col items-center gap-6 ${small ? '' : 'lg:flex-row'}`}>
        <div className={`relative w-full ${compact || small ? '' : 'lg:w-1/2'}`} style={{ height: h }}>
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={vals} dataKey="value" nameKey="name" innerRadius={compact ? 30 : small ? 52 : tall ? 100 : 75} outerRadius={compact ? 55 : small ? 88 : tall ? 158 : 118}
                paddingAngle={1.5} startAngle={90} endAngle={-270} stroke="#fff" strokeWidth={2} isAnimationActive={animate && !compact}
                style={hand} onClick={(v) => { if (v?.payload && !v.payload.grouped) pick(v.payload.i, 0); }}>
                {vals.map((v) => <Cell key={v.name} fill={sliceColor(v)} fillOpacity={v.grouped ? 1 : dim(v.i, 0)} />)}
              </Pie>
              {!compact && tooltip}
            </PieChart>
          </ResponsiveContainer>
          {!compact && (
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span className={`${small ? 'text-xl' : 'text-3xl'} font-bold text-[#10263c] leading-none`}>{fmtNum(result.pct ? result.total : total)}</span>
              <span className="text-xs text-[#56748d] mt-1 max-w-[130px] text-center break-words">{result.agg === 'count' ? 'registros' : result.y_label}</span>
            </div>
          )}
        </div>
        {!compact && (
          <div className={`w-full grid grid-cols-1 sm:grid-cols-2 gap-2.5 ${small ? '' : 'lg:w-1/2'}`}>
            {vals.map((v) => (
              <div key={v.name} className="flex items-start gap-2.5 p-2.5 rounded-xl bg-[#f5f9fd] border border-[#cfe0ed]">
                <span className="w-3 h-3 rounded-full shrink-0 mt-1" style={{ backgroundColor: sliceColor(v) }} />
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
    if (compact) return drawing;
    return (
      <div>
        {help}
        <div className="mb-3 flex flex-wrap gap-x-6 gap-y-1.5">
          <AxisTitle tag="Cada parte">{withUnit(result.x_label, units?.x)}</AxisTitle>
          <AxisTitle tag="Tamaño">{result.y_label}</AxisTitle>
        </div>
        {drawing}
      </div>
    );
  }

  // Los ejes siempre dicen qué miden y en qué unidad; si no parten de cero, se avisa
  const own = yScale(type, result);
  const axis = domain || own.domain;
  const cut = domain ? domain[0] > 0 : own.note;
  const valueName = result.pct ? result.y_label : withUnit(result.y_label, units?.y);
  const groupName = withUnit(result.x_label, units?.x);
  const tickY = (v) => `${fmtNum(v, Number.isInteger(v) ? 0 : 1)}${result.pct ? ' %' : ''}`;
  const frame = (drawing) => (compact ? drawing : (
    <div>
      {help}
      <AxisTitle tag={type === 'barh' ? 'Eje Y' : 'Eje Y ↑'} className="mb-1">{type === 'barh' ? groupName : valueName}</AxisTitle>
      {drawing}
      <AxisTitle tag="Eje X →" className="mt-1 justify-center">{type === 'barh' ? valueName : groupName}</AxisTitle>
      {result.partial && <p className="text-xs text-[#56748d] mt-1">Los porcentajes no cuentan los grupos ocultos (menos de 3 registros).</p>}
      {cut && <p className="text-xs text-[#56748d] mt-1">{domain ? `El eje empieza en ${fmtNum(domain[0], 1)}, no en cero, para que se vea el cambio.` : own.note}</p>}
    </div>
  ));

  if (type === 'line') {
    return frame(
      <ResponsiveContainer width="100%" height={height || (compact ? 120 : tall ? 440 : 340)}>
        <LineChart data={rows} margin={compact ? { top: 6, right: 6, left: 6, bottom: 6 } : { top: 20, right: 20, left: 0, bottom: 10 }}>
          {!compact && <CartesianGrid vertical={false} stroke="#cfe0ed" />}
          <XAxis dataKey="name" hide={compact} axisLine={AXIS_LINE} tickLine={false} tick={AXIS_X} tickMargin={8}
            padding={compact ? undefined : { left: 36, right: 36 }} />
          <YAxis hide={compact} domain={axis} axisLine={AXIS_LINE} tickLine={false} tick={AXIS} tickFormatter={tickY} />
          {!compact && tooltip}
          {S.map((s, j) => (
            <Line key={`s${j}`} type="linear" dataKey={`s${j}`} name={s.name} stroke={seriesColor(j)} strokeWidth={2.5}
              dot={compact ? false : (p) => (p.cy === null || p.cy === undefined ? <g key={p.index} /> : (
                <circle key={p.index} cx={p.cx} cy={p.cy} r={picked?.i === p.index && picked?.j === j ? 7 : 4} fill={seriesColor(j)}
                  stroke="#fff" strokeWidth={1.5} style={hand} onClick={() => pick(p.index, j)} />
              ))}
              activeDot={compact ? false : { r: 6, style: hand, onClick: (_, p) => pick(p?.index, j) }} isAnimationActive={animate && !compact} connectNulls={false} />
          ))}
        </LineChart>
      </ResponsiveContainer>
    );
  }

  if (type === 'barh') {
    const maxChars = Math.min(26, Math.max(...rows.map((r) => r.name.length)));
    const ownHeight = compact ? 120 : Math.max(300, rows.length * (14 + 18 * S.length) + 40);
    return frame(
      <ResponsiveContainer width="100%" height={height || ownHeight}>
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
  // Los nombres van completos y derechos; solo se inclinan si de verdad no caben
  const longest = Math.max(...rows.flatMap((r) => String(r.name).split(/\s+/)).map((w) => w.length));
  const room = height ? 420 : typeof window !== 'undefined' && window.innerWidth < 768 ? 250 : 800;
  const rotate = rows.length * Math.max(longest * 7.2 + 6, 34) > room;
  const wrapped = rows.some((r) => String(r.name).length > 10);
  const showLabels = !compact && !stacked && rows.length * S.length <= (height ? 12 : 30);
  return frame(
    <ResponsiveContainer width="100%" height={height || (compact ? 120 : tall ? 460 : 360)}>
      <BarChart data={rows} margin={compact ? { top: 4, right: 4, left: 4, bottom: 4 } : { top: 24, right: 16, left: 0, bottom: 8 }}>
        {!compact && <CartesianGrid vertical={false} stroke="#cfe0ed" />}
        <XAxis dataKey="name" hide={compact} interval={0} height={rotate ? 104 : wrapped ? 62 : 32} angle={rotate ? -35 : 0}
          textAnchor={rotate ? 'end' : 'middle'} axisLine={AXIS_LINE} tickLine={false} tick={rotate ? AXIS_X : <GroupTick />} tickMargin={8}
          tickFormatter={rotate ? (v) => truncate(String(v), 22) : undefined} />
        <YAxis hide={compact} domain={axis} axisLine={AXIS_LINE} tickLine={false} tick={AXIS} tickFormatter={tickY} />
        {!compact && tooltip}
        {S.map((s, j) => (
          <Bar key={`s${j}`} dataKey={`s${j}`} name={s.name} stackId={stacked ? 'a' : undefined} fill={seriesColor(j)}
            radius={stacked ? 0 : [5, 5, 0, 0]} maxBarSize={56} stroke={stacked ? '#fff' : undefined} strokeWidth={stacked ? 1 : 0}
            isAnimationActive={animate && !compact} style={hand} onClick={(_, i) => pick(i, j)}>
            {(paintByCategory || picked) && rows.map((r, i) => (
              <Cell key={r.name} fill={paintByCategory ? labelColor(r.name, i) : seriesColor(j)} fillOpacity={dim(i, j)} />
            ))}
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
                  {s.values[i] === null ? ({ nd: 'sin dato', few: 'sin porcentaje' }[s.flags?.[i]] || '<3 (oculto)') : fv(s.values[i])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
