import { useId, useRef, useState } from 'react';
import { AlertCircle, BarChart2, Download, HeartPulse, Info, Loader2, Wand2 } from 'lucide-react';
import { DIABETES_FACTS, DIABETES_SOURCES, GLUCOSE, HIGH_PRESSURE } from '../../config/healthRanges';
import { toPayload } from '../../controllers/useChartBuilder';
import { useQueries } from '../../controllers/useQueries';
import { UNION_LABEL, UNION_SHEET } from '../../controllers/columnMatching';
import { columnOfRole } from '../../controllers/columnMapping';
import {
  MIN_SOLID, asBarChart, axisTicks, countOf, defaultRiskSheet, fastingNote, isScarce, measuresFor, overviewQueries,
  riskBase, riskFields, riskGroups, riskQueries, riskRows, riskVerdict, twoColumns,
} from '../../controllers/diabetesRisk';
import { exportChartPng } from './exportPng';
import { smallCls } from './fields';
import { fmtNum } from './palette';

/**
 * v7 · Indicio de diabetes: qué edades, ubicaciones y niveles de presión tienen
 * más casos, en barras con la misma escala. Agrupa datos; no diagnostica.
 */
const CARD = 'bg-white rounded-2xl border border-[#c9dceb] shadow-sm min-w-0';
const MAIN = 'bg-[#1d5b90] hover:bg-[#123b61] text-white px-4 py-2.5 rounded-lg text-sm font-medium inline-flex items-center gap-2';
const CHIP = 'shrink-0 rounded-md bg-[#e6f0fa] text-[#1d5b90] text-[11px] font-bold px-2 py-0.5';
const people = (n) => `${fmtNum(n)} ${n === 1 ? 'persona' : 'personas'}`;

/** Una frase con lo que dice el gráfico, sin exagerar cuando hay pocos casos. */
function verdictText(v, measure) {
  if (v.kind === 'none') return 'No hay casos suficientes a la vista para comparar estos grupos.';
  if (v.kind === 'zero') return 'Ningún grupo tiene casos.';
  if (v.kind === 'tie') return `${v.tops.map((r) => `«${r.label}»`).join(' y ')} están iguales.`;
  if (measure.mean) return `«${v.top.label}» tiene el promedio más alto: ${fmtNum(v.top.value, 1)} mg/dL. La glicemia sube después de comer, así que también depende de cuántos habían comido.`;
  const base = `«${v.top.label}» tiene el porcentaje más alto${v.hidden ? ' de los que se pueden mostrar' : ''}: ${fmtNum(v.top.value, 1)} % (${fmtNum(v.top.cases)} de ${fmtNum(v.top.people)}).`;
  return `${base} ${v.solid ? 'La diferencia con los demás es clara.' : 'Son pocos casos o la diferencia es pequeña: puede ser casualidad.'}`;
}

function Bars({ field, measure, rows, ticks, top }) {
  const unit = measure.mean ? '' : ' %';
  const end = ticks[ticks.length - 1];
  return (
    <div className="grow flex flex-col">
      <p className="flex items-center gap-2 text-[12.5px] font-semibold text-[#10263c]"><span className={CHIP}>Eje Y ↓</span>{field.axis}</p>
      <ul className="mt-2 grow flex flex-col justify-around border-l border-[#8fb0cb]">
        {rows.map((r) => {
          const said = r.flag === 'few' ? `menos de 3 casos, de ${people(r.people)}`
            : measure.mean ? `${fmtNum(r.value, 1)} mg/dL, ${people(r.people)}`
              : `${fmtNum(r.value, 1)} %, ${fmtNum(r.cases)} de ${people(r.people)}`;
          return (
            <li key={r.label} className="py-1.5 pl-2">
              <span className="sr-only">{r.label}: {said}</span>
              <span aria-hidden="true" className="flex flex-wrap items-baseline justify-between gap-x-3 text-[12.5px]">
                <span className={`min-w-0 break-words text-[#10263c] ${r === top ? 'font-bold' : 'font-medium'}`}>{r.label}</span>
                <span className="text-[#56748d]">
                  {r.flag === 'few' ? <>menos de 3 casos <span>de {fmtNum(r.people)}</span></> : (
                    <><b className="text-[#10263c]">{fmtNum(r.value, 1)}{unit}</b> · {measure.mean ? people(r.people) : `${fmtNum(r.cases)} de ${fmtNum(r.people)}`}</>
                  )}
                </span>
              </span>
              <span aria-hidden="true" className="relative mt-1 -ml-2 block h-4 bg-[#f1f6fb]">
                <span className="block h-full rounded-r" style={{ width: `${((r.value || 0) / end) * 100}%`, backgroundColor: measure.color, opacity: r.flag === 'small' ? 0.4 : !top || r === top ? 1 : 0.6 }} />
              </span>
            </li>
          );
        })}
      </ul>
      <div aria-hidden="true" className="relative h-5 border-t border-[#8fb0cb] text-[11.5px] text-[#56748d]">
        {ticks.map((t, i) => (
          <span key={t} className="absolute top-1 whitespace-nowrap" style={{ left: `${(t / end) * 100}%`, transform: `translateX(${i === 0 ? 0 : t === end ? -100 : -50}%)` }}>{fmtNum(t, 1)}{unit}</span>
        ))}
      </div>
      <p className="mt-1.5 flex items-center justify-center gap-2 text-[12.5px] font-semibold text-[#10263c]"><span className={CHIP}>Eje X →</span>{measure.axis}</p>
    </div>
  );
}

function Fact({ title, value, of = null, text, color }) {
  const { n, hidden } = value;
  return (
    <div className={`${CARD} p-4 border-t-4`} style={{ borderTopColor: color }}>
      <h2 className="text-[13px] font-semibold text-[#23415e]">{title}</h2>
      <p className="mt-1 text-2xl font-bold text-[#10263c]">
        {hidden ? 'Menos de 3' : fmtNum(n)}
        {!hidden && of > 0 && <span className="ml-1.5 text-sm font-medium text-[#56748d]">de {fmtNum(of)} · {fmtNum((n / of) * 100, 1)} %</span>}
      </p>
      <p className="mt-1 text-xs text-[#56748d]">{text}</p>
    </div>
  );
}

export function DiabetesView({ fileId, fileName, groups, mapping, mapped, indicators, union, loadingText = '', problem = '', currentSheet, onOpenMapping, onOpenChart, onToast }) {
  const uid = useId();
  const ref = useRef(null);
  const [sheetPick, setSheet] = useState('');
  const [measureKey, setMeasure] = useState('diabetes');
  const ready = riskGroups(groups);
  const sheet = ready.some((g) => g.sheet === sheetPick) ? sheetPick : defaultRiskSheet(groups, currentSheet);
  const columns = ready.find((g) => g.sheet === sheet)?.columns || [];
  const show = !!sheet && !loadingText;
  const base = show ? riskBase({ sheet, columns, mapping, indicators, union }) : null;
  const measures = measuresFor(columns);
  const measure = measures.find((m) => m.key === measureKey) || measures[0];
  const meanColumn = columnOfRole('glicemia', sheet, mapping, columns);
  // la presión no se compara contra sí misma
  const fields = show ? riskFields(columns, sheet, mapping).filter((f) => !(measure.key === 'presion' && f.key === 'presion')) : [];
  const overview = show ? overviewQueries(base, columns) : {};
  const top = useQueries(Object.values(overview).map((c) => toPayload(fileId, c)));
  const facts = Object.fromEntries(Object.keys(overview).map((k, i) => [k, top.results[i]?.data]));
  const { results, loading } = useQueries(fields.flatMap((f) => riskQueries(base, f, measure, meanColumn)).map((c) => toPayload(fileId, c)));
  const all = fields.map((field, i) => {
    const [a, b] = [results[i * 2], results[i * 2 + 1]];
    return { field, error: a?.error || b?.error || '', rows: a?.data && b?.data ? riskRows(a.data, b.data, measure, field) : null };
  });
  const scarce = all.filter((p) => p.rows && isScarce(p.rows, p.field));
  const panels = all.filter((p) => !scarce.includes(p));
  const ticks = measure ? axisTicks(panels.map((p) => p.rows || []), measure) : [0, 1];
  const small = panels.some((p) => p.rows?.some((r) => r.flag === 'small'));
  const fasting = fastingNote(facts.fasting);
  const title = 'Indicio de diabetes por grupos';
  const from = sheet === UNION_SHEET ? `Hojas unidas: ${(union?.sheets || []).join(', ')}` : `Hoja: ${sheet}`;
  const n = facts.glucose?.total;

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#1d5b90]">Dashboard · Salud</p>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#10263c] mt-1 break-words">{title}</h1>
          <p className="text-sm text-[#56748d] mt-1 break-words">
            {show ? `${fileName} · ${from}` : 'Qué edades, ubicaciones y niveles de presión tienen más casos.'}
          </p>
        </div>
        {show && (
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={onOpenMapping} className="bg-white border border-[#c9dceb] text-[#1d5b90] hover:bg-[#f4f8fc] px-3.5 py-2.5 rounded-lg text-sm font-medium inline-flex items-center gap-2">
              <Wand2 className="w-4 h-4" aria-hidden="true" /> Columnas mapeadas
            </button>
            <button type="button" className={MAIN} onClick={() => exportChartPng(ref.current, title, `${from} · ${measure.axis}`).then((ok) => { if (!ok) onToast('No se pudo exportar.'); })}>
              <Download className="w-4 h-4" aria-hidden="true" /> Exportar
            </button>
          </div>
        )}
      </div>

      {!show && (
        <div role="status" className={`${CARD} mt-6 p-8 text-center`}>
          {mapped && !problem ? (
            <p className="text-sm text-[#23415e] inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin text-[#1d5b90]" aria-hidden="true" /> {loadingText || 'Calculando los rangos…'}</p>
          ) : mapped ? (
            <p className="text-sm text-[#c62f45]">{problem}</p>
          ) : (
            <>
              <HeartPulse className="w-8 h-8 mx-auto text-[#1d5b90]" aria-hidden="true" />
              <p className="mt-3 text-base font-semibold text-[#10263c]">Primero confirma qué columna es la glicemia</p>
              <p className="mt-1 text-sm text-[#56748d] max-w-lg mx-auto">Cada Excel usa otros títulos. La app te sugiere las columnas de glicemia, presión, edad y ubicación; tú solo revisas y confirmas.</p>
              <button type="button" onClick={onOpenMapping} className={`${MAIN} mt-4`}><Wand2 className="w-4 h-4" aria-hidden="true" /> Mapear columnas</button>
            </>
          )}
        </div>
      )}

      {show && (
        <>
          <div aria-busy={top.loading} className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {facts.glucose && (
              <>
                <Fact title="Posible diabetes" color="#d1495b" value={countOf(facts.glucose, GLUCOSE.labels[3])} of={n} text="126 o más en ayunas, o 200 o más si comió. Lo confirma un médico." />
                <Fact title="Posible prediabetes" color="#e07b39" value={countOf(facts.glucose, GLUCOSE.labels[2])} of={n} text="De 100 a 125 en ayunas." />
                <Fact title="Repetir en ayunas" color="#f2a600" value={countOf(facts.glucose, GLUCOSE.labels[1])} of={n} text="Glicemia algo alta, pero comió o no se sabe si ayunó: así no se puede decir." />
              </>
            )}
            {facts.pressure && (
              <Fact title="Presión de 140/90 o más" color="#7a4ea3" value={countOf(facts.pressure, HIGH_PRESSURE.labels[1])} of={facts.pressure.total} text="Es un factor de riesgo de diabetes: conviene medirles la glicemia en ayunas." />
            )}
          </div>
          {fasting && (
            <p className="mt-4 flex items-start gap-2 rounded-xl border border-[#f3d3a6] bg-[#fff2e2] px-3.5 py-2.5 text-[13px] text-[#7a4300]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span><b>{fasting.fasted === null ? 'Menos de 3' : `Solo ${fmtNum(fasting.fasted)}`} de {people(fasting.people)} con glicemia estaban en ayunas.</b> En las demás el indicio solo aparece desde 200 mg/dL, así que puede haber más casos de los que se ven.{measure.key === 'ambas' && ' La prediabetes solo se ve en ayunas: sale más en los grupos donde más gente ayunó.'}</span>
            </p>
          )}

          <div className="mt-5 flex flex-wrap items-end gap-x-6 gap-y-3">
            <div>
              <p id={`${uid}-m`} className="mb-1 text-[12.5px] font-semibold text-[#10263c]">¿Qué quieres comparar?</p>
              <div role="group" aria-labelledby={`${uid}-m`} className="inline-flex flex-wrap rounded-lg border border-[#c9dceb] bg-white p-0.5">
                {measures.map((m) => (
                  <button key={m.key} type="button" aria-pressed={m === measure} onClick={() => setMeasure(m.key)}
                    className={`px-3 py-1.5 rounded-md text-[13px] font-medium ${m === measure ? 'bg-[#1d5b90] text-white' : 'text-[#23415e] hover:bg-[#f4f8fc]'}`}>{m.label}</button>
                ))}
              </div>
            </div>
            {ready.length > 1 && (
              <div className="min-w-[180px] max-w-[280px]">
                <label htmlFor={`${uid}-h`} className="block mb-1 text-[12.5px] font-semibold text-[#10263c]">Hoja</label>
                <select id={`${uid}-h`} className={smallCls} value={sheet} onChange={(e) => setSheet(e.target.value)}>
                  {ready.map((g) => <option key={g.sheet} value={g.sheet}>{g.sheet === UNION_SHEET ? UNION_LABEL : g.sheet}</option>)}
                </select>
              </div>
            )}
          </div>

          <div ref={ref} aria-busy={loading} className="mt-3 flex flex-col gap-5 lg:grid lg:grid-cols-2">
            {twoColumns(panels).map((column, k) => (
            <div key={k} className="contents lg:flex lg:flex-col lg:gap-5 lg:min-w-0">
            {column.map(({ field, rows, error, order }) => {
              const verdict = rows && riskVerdict(rows, measure);
              return (
                <section key={field.key} aria-labelledby={`${uid}-${field.key}`} style={{ order }} className={`${CARD} p-5 flex flex-col lg:last:grow`}>
                  <div className="flex items-start justify-between gap-3">
                    <h2 id={`${uid}-${field.key}`} className="text-[15px] font-bold text-[#10263c]">{measure.label} · {field.title}</h2>
                    {field.chartX && (
                      <button data-no-export type="button" onClick={() => onOpenChart(asBarChart(base, field, measure, meanColumn))}
                        className="shrink-0 text-[12.5px] font-medium text-[#1d5b90] hover:underline inline-flex items-center gap-1.5">
                        <BarChart2 className="w-3.5 h-3.5" aria-hidden="true" /> Abrir en Barras
                      </button>
                    )}
                  </div>
                  {error ? <p role="alert" className="mt-3 text-sm text-[#c62f45] break-words">{error}</p>
                    : !rows ? <p role="status" className="mt-3 text-sm text-[#56748d]">Calculando…</p>
                      : rows.length === 0 ? <p className="mt-3 text-sm text-[#56748d]">No hay grupos con 3 personas o más para mostrar.</p> : (
                        <>
                          <p role="status" className="mt-1 mb-3 text-[13px] text-[#23415e] break-words">{verdictText(verdict, measure)}</p>
                          <Bars field={field} measure={measure} rows={rows} ticks={ticks} top={verdict.kind === 'top' ? verdict.top : null} />
                        </>
                      )}
                </section>
              );
            })}
            </div>
            ))}
          </div>

          {scarce.length > 0 && (
            <p className="mt-3 text-[12.5px] text-[#56748d]">
              No se muestra {scarce.map((p) => p.field.title).join(' ni ')}: casi ninguna persona tiene ese dato en esta selección.
            </p>
          )}

          <section aria-labelledby={`${uid}-g`} className="mt-5 bg-[#e6f0fa] border border-[#c9dceb] rounded-2xl p-5 text-[13px] text-[#23415e]">
            <h2 id={`${uid}-g`} className="flex items-center gap-2 text-sm font-bold text-[#10263c]"><Info className="w-4 h-4 text-[#1d5b90]" aria-hidden="true" /> Qué dicen las guías médicas</h2>
            <ul className="mt-2 space-y-1.5 list-disc pl-5">
              {DIABETES_FACTS.map((t) => <li key={t}>{t}</li>)}
            </ul>
            <p className="mt-2 text-xs text-[#56748d]">
              Fuentes: {DIABETES_SOURCES.map(([name, url], i) => (
                <span key={url}>{i > 0 && ' · '}<a href={url} target="_blank" rel="noreferrer" className="font-medium text-[#1d5b90] underline">{name}</a></span>
              ))}.
            </p>
            <p className="mt-2 text-xs text-[#56748d]">
              Son indicios para ordenar los datos, no diagnósticos. El porcentaje es sobre las personas de cada grupo que tienen el dato.
              Los grupos con menos de 3 casos no muestran su número por privacidad{small ? `, y las barras claras tienen menos de ${MIN_SOLID} personas: tómalas con cuidado` : ''}.
            </p>
          </section>
        </>
      )}
    </div>
  );
}
