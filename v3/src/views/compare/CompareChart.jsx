import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, LabelList, LineChart, Line,
} from 'recharts';
import { fmtNum } from '../builder/palette';
import { formatCell, seriesColor } from '../../controllers/comparison';

/**
 * v6 · Gráfico de la comparación: un color por análisis, barras agrupadas o
 * líneas. Los valores «n/d» (dato no disponible) y «<3» (grupo oculto) llegan
 * sin número y no se dibujan: nunca aparecen como una barra en cero. Al pasar
 * el cursor se lee qué es cada uno.
 */

const AXIS = { fill: '#56748d', fontSize: 12 };
const truncate = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

const MEANING = { s: ' (oculto por privacidad)', nd: ' (dato no disponible)' };

function TipBox({ active, label, result }) {
  const index = result.labels.indexOf(label);
  if (!active || index === -1) return null;
  return (
    <div className="bg-white border border-[#c9dceb] rounded-lg px-3 py-2 shadow-sm text-xs max-w-[280px]">
      <p className="font-semibold text-[#10263c] mb-1">{label}</p>
      {result.series.map((s, j) => {
        const flag = s.flags?.[index] || (s.values[index] === null ? 'nd' : '');
        return (
          <p key={s.id ?? s.name} className="text-[#23415e] flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: seriesColor(j) }} />
            {s.name}:{' '}
            <span className="font-semibold text-[#10263c]">{formatCell(s.values[index], flag, result)}</span>
            {MEANING[flag] || ''}
          </p>
        );
      })}
    </div>
  );
}

export function CompareChart({ result, chart }) {
  const S = result.series;
  const rows = result.labels.map((name, i) => {
    const row = { name };
    // Solo se dibujan los valores normales: «n/d» y «<3» quedan sin barra ni punto
    S.forEach((s, j) => { row[`s${j}`] = (s.flags?.[i] || '') === '' ? s.values[i] : null; });
    return row;
  });
  const decimals = result.agg === 'count' && !result.pct ? 0 : 1;
  const labelFmt = (v) => (v === null || v === undefined ? '' : `${fmtNum(v, decimals)}${result.pct ? ' %' : ''}`);
  const tooltip = <Tooltip cursor={{ fill: '#f4f8fc' }} content={<TipBox result={result} />} />;
  const rotate = rows.length > 8 || rows.some((r) => String(r.name).length > 10);
  const xAxis = (
    <XAxis dataKey="name" interval={0} height={rotate ? 80 : 36} angle={rotate ? -35 : 0}
      textAnchor={rotate ? 'end' : 'middle'} axisLine={{ stroke: '#cfe0ed' }} tickLine={false} tick={AXIS}
      tickFormatter={(v) => truncate(String(v), 18)} />
  );
  const yAxis = <YAxis axisLine={false} tickLine={false} tick={AXIS} tickFormatter={(v) => fmtNum(v, 1)} />;

  if (chart === 'line') {
    return (
      <ResponsiveContainer width="100%" height={400}>
        <LineChart data={rows} margin={{ top: 20, right: 20, left: 0, bottom: 10 }}>
          <CartesianGrid vertical={false} stroke="#cfe0ed" />
          {xAxis}
          {yAxis}
          {tooltip}
          {S.map((s, j) => (
            <Line key={`s${j}`} type="monotone" dataKey={`s${j}`} name={s.name} stroke={seriesColor(j)} strokeWidth={2.5}
              dot={{ r: 3.5, fill: seriesColor(j) }} connectNulls={false} />
          ))}
        </LineChart>
      </ResponsiveContainer>
    );
  }

  const showLabels = rows.length * S.length <= 30;
  return (
    <ResponsiveContainer width="100%" height={400}>
      <BarChart data={rows} margin={{ top: 24, right: 16, left: 0, bottom: 8 }}>
        <CartesianGrid vertical={false} stroke="#cfe0ed" />
        {xAxis}
        {yAxis}
        {tooltip}
        {S.map((s, j) => (
          <Bar key={`s${j}`} dataKey={`s${j}`} name={s.name} fill={seriesColor(j)} radius={[5, 5, 0, 0]} maxBarSize={56}>
            {showLabels && (
              <LabelList dataKey={`s${j}`} position="top" formatter={labelFmt} fill="#10263c" fontSize={S.length > 2 ? 10 : 12} fontWeight={600} />
            )}
          </Bar>
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}
