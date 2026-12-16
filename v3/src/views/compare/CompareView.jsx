import { useId, useRef, useState } from 'react';
import { AlertCircle, BarChart3, Download, Info, LineChart as LineIcon, Loader2 } from 'lucide-react';
import { KIND_LABEL } from '../../controllers/columnMatching';
import { MEASURES, resultNotes, resultTitle, seriesColor, summaryTable } from '../../controllers/comparison';
import { useComparison } from '../../controllers/useComparison';
import { exportChartPng } from '../builder/exportPng';
import { fmtNum } from '../builder/palette';
import { ConfirmDialog } from '../layout/ConfirmDialog';
import { CompareChart } from './CompareChart';

/**
 * v6 · Pestaña «Comparación»: pone lado a lado una misma variable de dos o más
 * análisis. Secciones: 1 Fuentes y hojas · 2 Qué comparar · 3 Medida · Resultado.
 * No modifica los análisis: solo lee lo que cada uno eligió. En el navegador se
 * guarda únicamente cómo está armada la comparación (nunca los datos).
 */

const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1d5b90]';
const CARD = 'bg-white rounded-2xl border border-[#c9dceb] p-5 shadow-sm min-w-0';
const SELECT = `w-full h-10 px-3 rounded-lg border border-[#c9dceb] bg-white text-sm text-[#10263c] focus:outline-none focus:border-[#1d5b90] focus:ring-2 focus:ring-[#1d5b90]/15`;
const BTN = `bg-white border border-[#c9dceb] text-[#1d5b90] hover:bg-[#f4f8fc] px-3.5 py-2 rounded-lg text-sm font-medium inline-flex items-center gap-2 transition-colors ${FOCUS}`;
const BTN_WARN = `bg-white border border-[#f3d3a6] text-[#7a4300] hover:bg-[#fff8ee] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${FOCUS}`;
const WARN = 'text-sm text-[#7a4300] bg-[#fff2e2] border border-[#f3d3a6] rounded-xl px-3.5 py-2.5';
const TH = 'text-left px-3 py-2 text-xs font-semibold uppercase tracking-wide text-[#56748d] border-b border-[#cfe0ed]';
const MANUAL = '\u001fmanual';

function Section({ number, title, hint, children }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={CARD}>
      <h2 id={id} className="text-[15px] font-bold text-[#10263c] flex items-center gap-2.5">
        {number && (
          <span aria-hidden="true" className="w-6 h-6 rounded-full bg-[#1d5b90] text-white text-xs font-bold flex items-center justify-center shrink-0">
            {number}
          </span>
        )}
        {title}
      </h2>
      {hint && <p className="text-sm text-[#56748d] mt-1">{hint}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** 1 · Un análisis como fuente, con sus hojas. */
function SourceCard({ analysis, checked, problem, rows, loading, onToggle, onToggleSheet }) {
  const id = useId();
  return (
    <li className={`rounded-xl border p-3.5 min-w-0 ${checked ? 'border-[#1d5b90] bg-[#f5f9fd]' : 'border-[#cfe0ed] bg-white'}`}>
      <div className="flex items-start gap-2.5">
        <input id={id} type="checkbox" className="accent-[#1d5b90] w-4 h-4 mt-0.5 shrink-0" checked={checked} onChange={onToggle} />
        <label htmlFor={id} className="min-w-0 cursor-pointer">
          <span className="block text-sm font-semibold text-[#10263c] break-words">{analysis.label}</span>
          {analysis.fileName && analysis.fileName !== analysis.label && (
            <span className="block text-xs text-[#56748d] break-words">{analysis.fileName}</span>
          )}
        </label>
      </div>

      {problem && (
        <div role="alert" className={`${WARN} mt-3 flex flex-wrap items-center justify-between gap-2`}>
          <p className="flex items-start gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
            <span>{problem}</span>
          </p>
          <button type="button" onClick={onToggle} className={BTN_WARN}>Quitar de la comparación</button>
        </div>
      )}
      {!checked && analysis.expired && (
        <p className="text-xs text-[#7a4300] mt-2">Su sesión expiró: vuelve a cargar su archivo para poder compararlo.</p>
      )}

      {checked && !problem && (
        <fieldset className="mt-3 pl-6">
          <legend className="text-xs font-semibold text-[#56748d]">Hojas que entran</legend>
          {rows.length === 0 && loading && <p className="text-xs text-[#56748d] mt-1.5">Leyendo sus hojas…</p>}
          <ul className="mt-1.5 space-y-1.5">
            {rows.map((r) => <SheetCheck key={r.key} row={r} onToggle={onToggleSheet} />)}
          </ul>
        </fieldset>
      )}
    </li>
  );
}

function SheetCheck({ row, onToggle }) {
  const id = useId();
  return (
    <li>
      <div className="flex items-start gap-2">
        <input id={id} type="checkbox" className="accent-[#1d5b90] w-4 h-4 mt-0.5 shrink-0" checked={row.included}
          onChange={(e) => onToggle(row.key, e.target.checked)} />
        <label htmlFor={id} className="text-sm text-[#23415e] cursor-pointer min-w-0 break-words">
          {row.sheet} <span className="text-xs text-[#56748d]">· {fmtNum(row.rows)} filas</span>
        </label>
      </div>
      {row.summary && (
        <p className="text-xs text-[#7a4300] pl-6 mt-0.5">
          Parece un consolidado o resumen de otras hojas. {row.included ? 'Al incluirla, los mismos registros pueden contarse dos veces.' : 'Por eso no entra, salvo que la marques: incluirla puede contar dos veces.'}
        </p>
      )}
    </li>
  );
}

/** 1 · Una fuente guardada que hoy no puede entrar: se dice por qué y se ofrece quitarla. */
function UnavailableSource({ source, onRemove }) {
  if (source.kind === 'loading') {
    return (
      <li role="status" className="rounded-xl border border-[#cfe0ed] bg-white p-3.5 min-w-0 text-sm text-[#56748d] flex items-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin text-[#1d5b90] shrink-0" aria-hidden="true" />
        <span className="break-words min-w-0">{source.reason}</span>
      </li>
    );
  }
  return (
    <li className="rounded-xl border border-[#f3d3a6] bg-white p-3.5 min-w-0">
      <p className="text-sm font-semibold text-[#10263c] break-words">{source.label}</p>
      <div role="alert" className={`${WARN} mt-3 flex flex-wrap items-center justify-between gap-2`}>
        <p className="flex items-start gap-2 min-w-0">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
          <span>{source.reason}</span>
        </p>
        <button type="button" onClick={onRemove} className={BTN_WARN}>Quitar de la comparación</button>
      </div>
    </li>
  );
}

/** Línea discreta: qué queda guardado en este navegador, y cómo borrarlo. */
function SavedLine({ armed, usesProtected, canRemember, onReset }) {
  const [asking, setAsking] = useState(false);
  const saved = armed && !usesProtected && canRemember;
  let message = 'La comparación que armes aquí quedará guardada en este navegador: solo cómo está armada, nunca los datos.';
  if (!canRemember) message = 'Este navegador no permite guardar: la comparación se perderá al recargar la página.';
  else if (usesProtected) message = 'Esta comparación no se guarda en este navegador porque usa columnas con datos personales.';
  else if (armed) message = 'Esta comparación queda guardada en este navegador: solo cómo está armada (fuentes, hojas, columnas y medida), nunca los datos.';
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#56748d]">
      <p role="status" className="flex items-start gap-1.5 min-w-0">
        <Info className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#1d5b90]" aria-hidden="true" />
        <span>{message}</span>
      </p>
      {armed && (
        <button type="button" onClick={() => setAsking(true)} className={`text-[#1d5b90] font-semibold underline rounded ${FOCUS}`}>
          {saved ? 'Borrar comparación guardada' : 'Restablecer comparación'}
        </button>
      )}
      {asking && (
        <ConfirmDialog
          title={saved ? '¿Borrar la comparación guardada?' : '¿Restablecer la comparación?'}
          acceptLabel={saved ? 'Sí, borrar' : 'Sí, restablecer'}
          onCancel={() => setAsking(false)}
          onConfirm={() => { setAsking(false); onReset(); }}
        >
          <p className="font-semibold text-[#10263c]">
            La comparación vuelve a como se abre por primera vez{saved ? ' y se borra lo guardado en este navegador' : ''}.
          </p>
          <p>Tus análisis, sus columnas elegidas y sus gráficos no cambian.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}

/** Tabla de asociación: una fila por análisis y hoja, con la columna de esa hoja que entra. */
function ColumnTable({ caption, rows, columns, onlyNumeric = false, emptyLabel, onChange }) {
  return (
    <div className="overflow-x-auto border border-[#cfe0ed] rounded-xl">
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-[#f5f9fd]">
          <tr>
            <th scope="col" className={TH}>Análisis</th>
            <th scope="col" className={TH}>Hoja</th>
            <th scope="col" className={`${TH} min-w-[220px]`}>Columna que entra</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const options = r.columns.filter((c) => !onlyNumeric || c.kind === 'num');
            const value = columns[r.key] || '';
            return (
              <tr key={r.key} className="border-b border-[#e3edf6] last:border-0">
                <td className="px-3 py-2 text-[#10263c] break-words">{r.sourceLabel}</td>
                <td className="px-3 py-2 text-[#23415e] break-words">{r.sheet}</td>
                <td className="px-3 py-2">
                  <select className={`${SELECT} ${value ? '' : 'text-[#7a4300] border-[#f3d3a6]'}`} value={value}
                    aria-label={`Columna de la hoja ${r.sheet} de ${r.sourceLabel}`}
                    onChange={(e) => onChange(r.key, e.target.value)}>
                    <option value="">{options.length === 0 && onlyNumeric ? 'Esta hoja no tiene columnas numéricas' : emptyLabel}</option>
                    {options.map((c) => (
                      <option key={c.name} value={c.name}>{c.name} · {KIND_LABEL[c.kind]}</option>
                    ))}
                  </select>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Lista de variables (columnas con el mismo título y tipo, o asociaciones aceptadas). */
function VariableSelect({ label, selection, variables, total, onPick }) {
  const id = useId();
  const manual = !selection.name && Object.keys(selection.overrides).length > 0;
  const known = variables.some((v) => v.name === selection.name);
  return (
    <div className="max-w-xl">
      <label htmlFor={id} className="block text-[13px] font-semibold text-[#10263c] mb-1.5">{label}</label>
      <select id={id} className={SELECT} value={manual ? MANUAL : known ? selection.name : ''}
        onChange={(e) => onPick(e.target.value === MANUAL ? '' : e.target.value)}>
        <option value="">Elige una variable…</option>
        {manual && <option value={MANUAL}>Asociación hecha a mano en la tabla</option>}
        {variables.map((v) => {
          const count = Object.keys(v.columns).length;
          return (
            <option key={v.name} value={v.name}>
              {v.name} · {KIND_LABEL[v.kind]} · {count === total ? 'en todas las hojas' : `en ${count} de ${total} hojas`}
            </option>
          );
        })}
      </select>
    </div>
  );
}

function Result({ c }) {
  const cardRef = useRef(null);
  const [exportFailed, setExportFailed] = useState(false);
  const r = c.result;

  if (c.problem || c.sourcesError) {
    return (
      <p role="status" className="text-sm text-[#56748d] flex items-start gap-2">
        <Info className="w-4 h-4 mt-0.5 shrink-0 text-[#1d5b90]" aria-hidden="true" />
        <span>{c.sourcesError ? 'Aún no se pueden leer las hojas de los análisis (revisa el aviso de la sección 1).' : `Para ver el resultado: ${c.problem}`}</span>
      </p>
    );
  }
  if (c.resultError) {
    return (
      <div role="alert" className={`${WARN} flex flex-wrap items-center justify-between gap-2`}>
        <p className="flex items-start gap-2"><AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" /><span>{c.resultError}</span></p>
        <button type="button" onClick={c.retry} className={BTN_WARN}>Reintentar</button>
      </div>
    );
  }
  if (!r) {
    return (
      <p role="status" className="text-sm text-[#56748d] flex items-center gap-2 py-10 justify-center">
        <Loader2 className="w-4 h-4 animate-spin text-[#1d5b90]" aria-hidden="true" />
        {c.sourcesLoading ? 'Leyendo las hojas de los análisis…' : 'Calculando la comparación…'}
      </p>
    );
  }
  // No comparable: no se dibuja nada; se explica el motivo y qué cambiar
  if (!r.comparable) {
    return (
      <div role="alert" className={WARN}>
        <p className="font-semibold flex items-start gap-2">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
          <span>Estos datos no se pueden comparar así, por eso no se dibuja el gráfico.</span>
        </p>
        <p className="mt-1.5 pl-6">{r.reason}</p>
        {r.fix && <p className="mt-1 pl-6"><b>Qué cambiar:</b> {r.fix}</p>}
      </div>
    );
  }

  const title = resultTitle(r);
  const table = summaryTable(r);
  const notes = resultNotes(r);
  const measureText = `Medida: ${r.y_label}${r.unit ? ` · Unidad: ${r.unit}` : ''}`;
  const subtitle = `Comparación entre ${r.series.map((s) => s.name).join(', ')} · ${measureText}`;
  const flagClass = (flag) => (flag ? 'text-[#56748d] italic' : 'text-[#23415e]');

  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-xl font-bold text-[#10263c] break-words">{title}</h3>
          <p className="text-sm text-[#56748d] mt-1">{measureText}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {r.trend && (
            <div role="group" aria-label="Tipo de gráfico" className="inline-flex rounded-lg border border-[#c9dceb] overflow-hidden">
              {[['bar', 'Barras', BarChart3], ['line', 'Líneas', LineIcon]].map(([value, text, Icon]) => (
                <button key={value} type="button" aria-pressed={c.chart === value} onClick={() => c.setChart(value)}
                  className={`px-3 py-2 text-sm font-medium inline-flex items-center gap-1.5 ${FOCUS} ${
                    c.chart === value ? 'bg-[#1d5b90] text-white' : 'bg-white text-[#1d5b90] hover:bg-[#f4f8fc]'}`}>
                  <Icon className="w-4 h-4" aria-hidden="true" /> {text}
                </button>
              ))}
            </div>
          )}
          <button type="button"
            onClick={() => exportChartPng(cardRef.current, title, subtitle).then((ok) => setExportFailed(!ok))}
            className={`bg-[#1d5b90] hover:bg-[#123b61] text-white px-4 py-2 rounded-lg text-sm font-medium inline-flex items-center gap-2 ${FOCUS}`}>
            <Download className="w-4 h-4" aria-hidden="true" /> Exportar gráfico
          </button>
        </div>
      </div>
      {exportFailed && <p role="alert" className="text-xs text-[#7a4300] mt-2">No se pudo exportar el gráfico.</p>}

      <div ref={cardRef} className="mt-4 bg-white rounded-2xl border border-[#c9dceb] p-5 relative min-w-0">
        {c.resultLoading && <Loader2 data-no-export className="absolute right-5 top-5 w-4 h-4 text-[#1d5b90] animate-spin" aria-hidden="true" />}
        <ul aria-label="Análisis comparados" className="flex flex-wrap gap-x-5 gap-y-1.5 mb-2">
          {r.series.map((s, j) => (
            <li key={s.id ?? s.name} className="flex items-center gap-1.5 text-xs text-[#23415e]">
              <span aria-hidden="true" className="w-3 h-3 rounded-sm shrink-0" style={{ backgroundColor: seriesColor(j) }} />
              <span className="font-semibold text-[#10263c]">{s.name}</span> · {fmtNum(s.total)} registros
            </li>
          ))}
        </ul>
        <p className="text-xs font-semibold text-[#56748d]">{r.y_label}{r.unit ? ` (${r.unit})` : ''}</p>
        <div role="img" aria-label={`${title}. Los valores están en la tabla resumen.`}>
          <CompareChart result={r} chart={c.chart} />
        </div>
        <p className="text-xs font-semibold text-[#56748d] text-center">{r.x_label}{r.x_unit ? ` (${r.x_unit})` : ''}</p>
        {notes.length > 0 && (
          <ul className="mt-3 text-xs text-[#56748d] space-y-0.5">
            {notes.map((n) => <li key={n}>• {n}</li>)}
          </ul>
        )}
      </div>

      <h3 className="text-[15px] font-bold text-[#10263c] mt-6">Tabla resumen</h3>
      <p className="text-sm text-[#56748d] mt-1">{measureText}</p>
      <div tabIndex={0} role="region" aria-label="Tabla resumen de la comparación"
        className="mt-3 overflow-auto max-h-[460px] border border-[#cfe0ed] rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1d5b90]">
        <table className="w-full text-sm">
          <caption className="sr-only">{title}. {measureText}</caption>
          <thead className="sticky top-0 bg-[#f5f9fd]">
            <tr>
              <th scope="col" className={TH}>{r.x_label}{r.x_unit ? ` (${r.x_unit})` : ''}</th>
              {table.columns.map((name, j) => (
                <th key={r.series[j].id ?? name} scope="col" className={`${TH} text-right`}>
                  <span aria-hidden="true" className="inline-block w-2.5 h-2.5 rounded-sm mr-1.5" style={{ backgroundColor: seriesColor(j) }} />
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row) => (
              <tr key={row.label} className="border-b border-[#e3edf6]">
                <th scope="row" className="text-left font-normal px-3 py-2 text-[#10263c]">{row.label}</th>
                {row.cells.map((cell, j) => (
                  <td key={r.series[j].id ?? j} className={`px-3 py-2 text-right tabular-nums ${flagClass(cell.flag)}`}>{cell.text}</td>
                ))}
              </tr>
            ))}
          </tbody>
          <tfoot className="bg-[#f5f9fd]">
            <tr>
              <th scope="row" className="text-left px-3 py-2 text-xs font-semibold text-[#56748d]">Registros analizados</th>
              {table.totals.map((total, j) => (
                <td key={r.series[j].id ?? j} className="px-3 py-2 text-right tabular-nums text-xs font-semibold text-[#56748d]">{total}</td>
              ))}
            </tr>
            {table.noValue && (
              <tr>
                <th scope="row" className="text-left px-3 py-2 text-xs font-semibold text-[#56748d]">Sin dato en esta variable (no entran)</th>
                {table.noValue.map((count, j) => (
                  <td key={r.series[j].id ?? j} className="px-3 py-2 text-right tabular-nums text-xs font-semibold text-[#56748d]">{count}</td>
                ))}
              </tr>
            )}
          </tfoot>
        </table>
      </div>
      {notes.length > 0 && (
        <ul className="mt-2 text-xs text-[#56748d] space-y-0.5">
          {notes.map((n) => <li key={n}>• {n}</li>)}
        </ul>
      )}

      <div className="mt-5 bg-[#e6f0fa] border border-[#c9dceb] rounded-2xl p-4 flex items-start gap-3">
        <Info className="w-5 h-5 text-[#1d5b90] shrink-0 mt-0.5" aria-hidden="true" />
        <p className="text-sm text-[#23415e]">{r.explanation}</p>
      </div>
    </div>
  );
}

export function CompareView({ analyses: openAnalyses, tabs = [], selections = {}, saved = null, canRemember = true, onChange }) {
  const c = useComparison(openAnalyses, { tabs, selections, saved, onChange });
  // los que pueden ser fuente: un análisis no ocupa el lugar de una fuente guardada que tenía otro archivo
  const analyses = c.analyses;
  const measureId = useId();
  const measureHintId = useId();
  const included = c.includedRows;
  const measuredRows = included.filter((r) => c.xColumns[r.key]);
  const numericVariables = c.variables.filter((v) => v.kind === 'num');
  const measureInfo = MEASURES.find((m) => m.id === c.measure);

  return (
    <div className="w-full max-w-[1440px] mx-auto px-6 py-6 space-y-5 min-w-0">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-[#1d5b90]">Comparación entre análisis</p>
        <h1 className="text-2xl sm:text-3xl font-bold text-[#10263c] mt-1">Comparar datos</h1>
        <p className="text-sm text-[#56748d] mt-1">
          Pon lado a lado una misma variable de dos o más análisis. Los análisis originales no cambian.
        </p>
        <div className="mt-2">
          <SavedLine armed={c.armed} usesProtected={c.usesProtected} canRemember={canRemember} onReset={c.reset} />
        </div>
      </div>

      {c.lost.length > 0 && (
        <div role="alert" className={`${WARN} flex flex-wrap items-center justify-between gap-2`}>
          <p className="flex items-start gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
            <span>
              {c.lost.map((name) => `«${name}»`).join(', ')} {c.lost.length === 1 ? 'se cerró o ya no tiene datos y salió' : 'se cerraron o ya no tienen datos y salieron'} de
              la comparación. Elige otra fuente; las demás siguen como estaban.
            </span>
          </p>
          <button type="button" onClick={c.dismissLost} className={BTN_WARN}>Entendido</button>
        </div>
      )}

      <Section number="1" title="Fuentes y hojas" hint="Marca dos o más análisis y, en cada uno, las hojas que entran.">
        {analyses.length === 0 && c.unavailable.length === 0 && (
          <p className="text-sm text-[#56748d]">
            No hay análisis con datos. Carga un archivo y elige columnas en al menos dos análisis para compararlos.
          </p>
        )}
        <ul className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {analyses.map((a) => (
            <SourceCard key={a.id} analysis={a} checked={c.sourceIds.includes(a.id)} problem={c.problems[a.id]}
              rows={c.rows.filter((r) => r.sourceId === a.id)} loading={c.sourcesLoading}
              onToggle={() => c.toggleSource(a.id)} onToggleSheet={c.toggleSheet} />
          ))}
          {c.unavailable.map((u) => (
            <UnavailableSource key={u.id} source={u} onRemove={() => c.removeUnavailable(u.id)} />
          ))}
        </ul>
        {analyses.length === 1 && (
          <p className="text-sm text-[#7a4300] mt-3">Solo hay un análisis con datos: hace falta otro para comparar.</p>
        )}
        {c.sourcesError && (
          <div role="alert" className={`${WARN} mt-3 flex flex-wrap items-center justify-between gap-2`}>
            <p>{c.sourcesError}</p>
            <button type="button" onClick={c.retry} className={BTN_WARN}>Reintentar</button>
          </div>
        )}
        {c.repeated.map((rep) => (
          <div key={`${rep.a.key}|${rep.b.key}`} role="alert" className={`${WARN} mt-3`}>
            <p className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              <span>
                <b>Posible hoja repetida.</b> La hoja «{rep.a.sheet}» de «{rep.a.sourceLabel}» y la hoja «{rep.b.sheet}» de «{rep.b.sourceLabel}»
                {' '}tienen casi los mismos registros{rep.overlap ? ` (coinciden en ${fmtNum(rep.overlap, 0)} %)` : ''}. Si entran las dos, esos
                registros pueden contarse dos veces.
              </span>
            </p>
            <div className="flex flex-wrap gap-2 mt-2 pl-6">
              {[rep.a, rep.b].map((side) => (
                <button key={side.key} type="button" onClick={() => c.excludeRepeated(side.sourceId, side.sheet)} className={BTN_WARN}>
                  Excluir «{side.sheet}» de «{side.sourceLabel}»
                </button>
              ))}
            </div>
          </div>
        ))}
      </Section>

      <Section number="2" title="Qué comparar"
        hint="Elige la variable. Solo aparecen las columnas que cada análisis tiene entre sus columnas elegidas.">
        {included.length === 0 ? (
          <p className="text-sm text-[#56748d]">Primero marca las fuentes y sus hojas en la sección 1.</p>
        ) : (
          <div className="space-y-4">
            <VariableSelect label="Variable a comparar" selection={c.x} variables={c.variables} total={included.length} onPick={c.pickX} />

            {c.suggestions.map((s) => (
              <div key={s.key} className="text-sm text-[#23415e] bg-[#e6f0fa] border border-[#c9dceb] rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <p className="min-w-0">
                  <b>Sugerencia:</b> {s.titles.map((t) => `«${t}»`).join(' y ')} tienen nombres parecidos y son del mismo tipo
                  ({KIND_LABEL[s.kind]}). ¿Son la misma columna?
                </p>
                <button type="button" onClick={() => c.acceptSuggestion(s)} className={BTN}>Sí, tratarlas como la misma</button>
              </div>
            ))}
            {c.accepted.length > 0 && (
              <ul className="text-xs text-[#56748d] space-y-1">
                {c.accepted.map((a) => (
                  <li key={a.name} className="flex flex-wrap items-center gap-2">
                    <span>Aceptaste tratar como la misma columna: {[...new Set(Object.values(a.columns))].map((t) => `«${t}»`).join(' y ')}.</span>
                    <button type="button" onClick={() => c.undoAccepted(a.name)} className={`text-[#1d5b90] font-semibold underline rounded ${FOCUS}`}>Deshacer</button>
                  </li>
                ))}
              </ul>
            )}
            {c.conflicts.map((k) => (
              <p key={k.name} className="text-xs text-[#7a4300]"><b>{k.name}:</b> {k.detail}</p>
            ))}

            <div>
              <p className="text-[13px] font-semibold text-[#10263c] mb-1.5">Columna que entra de cada hoja</p>
              <p className="text-xs text-[#56748d] mb-2">
                Si una hoja llama distinto a la variable, elige aquí su columna. Nada se asocia sin que lo veas en esta tabla.
              </p>
              <ColumnTable caption="Columna de cada hoja que contiene la variable a comparar" rows={included}
                columns={c.xColumns} emptyLabel="No incluir esta hoja" onChange={c.setXColumn} />
            </div>
          </div>
        )}
      </Section>

      <Section number="3" title="Medida" hint="La misma medida se aplica a todos los análisis.">
        <div className="max-w-xl">
          <label htmlFor={measureId} className="block text-[13px] font-semibold text-[#10263c] mb-1.5">Medida común</label>
          <select id={measureId} className={SELECT} value={c.measure} aria-describedby={measureHintId}
            onChange={(e) => c.setMeasure(e.target.value)}>
            {MEASURES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
          <p id={measureHintId} className="text-xs text-[#56748d] mt-1.5">{measureInfo?.hint}</p>
        </div>
        {c.withY && (
          <div className="space-y-4 mt-4">
            {measuredRows.length === 0 ? (
              <p className="text-sm text-[#56748d]">Elige antes la variable a comparar en la sección 2.</p>
            ) : (
              <>
                <VariableSelect label={`Columna numérica para calcular ${measureInfo.label.toLowerCase()}`} selection={c.y}
                  variables={numericVariables} total={included.length} onPick={c.pickY} />
                <ColumnTable caption="Columna numérica de cada hoja que se mide" rows={measuredRows} columns={c.yColumns}
                  onlyNumeric emptyLabel="Falta elegir la columna" onChange={c.setYColumn} />
              </>
            )}
          </div>
        )}
      </Section>

      <Section title="Resultado">
        {c.partialNotice && (
          <div role="alert" className={`${WARN} mb-3`}>
            <p className="flex items-start gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              <span className="break-words min-w-0">{c.partialNotice}</span>
            </p>
          </div>
        )}
        <Result c={c} />
      </Section>
    </div>
  );
}
