import { useEffect, useRef, useState } from 'react';
import {
  CircleHelp,
  Plus,
  X,
  Download,
  Loader2,
  Wand2,
  ChevronDown,
} from 'lucide-react';
import { AGG_LABELS, OPS_BY_TYPE } from '../../controllers/useChartBuilder';
import { BuilderChart, SeriesLegend } from './BuilderChart';
import { exportChartPng } from './exportPng';
import { CHART_TYPES } from './chartTypes';

/** v3 · Constructor de gráficos tipo Power BI (sobre el dashboard de Enrique). */



const TYPE_HINT = { numeric: ' · rangos', date: ' · por mes', categorical: '' };
const fieldCls =
  'w-full h-10 px-3 rounded-lg border border-[#c9dceb] bg-white text-sm text-[#10263c] focus:outline-none focus:border-[#1d5b90] focus:ring-2 focus:ring-[#1d5b90]/15';
const smallCls =
  'w-full h-9 px-2.5 rounded-lg border border-[#c9dceb] bg-white text-[13px] text-[#10263c] focus:outline-none focus:border-[#1d5b90]';

function Label({ children, hint }) {
  return (
    <div className="flex items-baseline justify-between gap-2 mb-1.5">
      <span className="text-[13px] font-semibold text-[#10263c]">{children}</span>
      {hint && <span className="text-[11px] text-[#56748d]">{hint}</span>}
    </div>
  );
}

function MultiSelect({ options, selected, onChange }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef(null);
  useEffect(() => {
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  const shown = options.filter((o) => o.toLowerCase().includes(q.toLowerCase()));
  const label = !selected.length ? 'Elegir valores…' : selected.length <= 3 ? selected.join(', ') : `${selected.length} seleccionados`;
  const toggle = (v) => onChange(selected.includes(v) ? selected.filter((x) => x !== v) : options.filter((o) => o === v || selected.includes(o)));
  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen((o) => !o)}
        className={`${smallCls} flex items-center justify-between gap-2 text-left`}>
        <span className="truncate">{label}</span>
        <ChevronDown className="w-3.5 h-3.5 text-[#1d5b90] shrink-0" />
      </button>
      {open && (
        <div className="absolute z-30 left-0 right-0 mt-1 bg-white border border-[#c9dceb] rounded-xl shadow-card p-2">
          <input type="search" value={q} onChange={(e) => setQ(e.target.value.slice(0, 40))} placeholder="Buscar…" autoFocus
            className="w-full h-8 px-2.5 mb-1.5 rounded-md border border-[#c9dceb] text-[13px] focus:outline-none focus:border-[#1d5b90]" />
          <div className="flex justify-between px-1 pb-1">
            <button type="button" className="text-xs font-semibold text-[#1d5b90]" onClick={() => onChange(options.filter((o) => shown.includes(o) || selected.includes(o)))}>Seleccionar todo</button>
            <button type="button" className="text-xs font-semibold text-[#1d5b90]" onClick={() => onChange([])}>Limpiar</button>
          </div>
          <div className="max-h-52 overflow-y-auto custom-scrollbar">
            {shown.map((o) => (
              <label key={o} className="flex items-center gap-2 px-1.5 py-1.5 rounded-md text-[13px] text-[#23415e] hover:bg-[#f4f8fc] cursor-pointer">
                <input type="checkbox" className="accent-[#1d5b90]" checked={selected.includes(o)} onChange={() => toggle(o)} />
                <span className="truncate">{o}</span>
              </label>
            ))}
            {!shown.length && <p className="text-xs text-[#56748d] px-1.5 py-2">Sin resultados</p>}
          </div>
        </div>
      )}
    </div>
  );
}

function FilterRow({ f, columns, colsByName, onChange, onRemove }) {
  const c = colsByName[f.col];
  if (!c) return null;
  const ops = OPS_BY_TYPE[c.inferred_type] || OPS_BY_TYPE.categorical;
  const inputType = c.inferred_type === 'date' ? 'date' : 'number';
  return (
    <div className="relative grid gap-1.5 p-2.5 pr-8 rounded-xl bg-[#f5f9fd] border border-[#cfe0ed]">
      <div className="grid grid-cols-2 gap-1.5">
        <select aria-label="Columna del filtro" className={smallCls} value={f.col} onChange={(e) => onChange({ col: e.target.value })}>
          {columns.map((col) => <option key={col.name} value={col.name}>{col.name}</option>)}
        </select>
        <select aria-label="Condición" className={smallCls} value={f.op} onChange={(e) => onChange({ op: e.target.value })}>
          {ops.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </select>
      </div>
      {c.inferred_type === 'categorical' ? (
        <MultiSelect options={c.values || []} selected={f.values || []} onChange={(values) => onChange({ values })} />
      ) : (
        <div className={f.op === 'between' ? 'grid grid-cols-2 gap-1.5' : ''}>
          <input type={inputType} className={smallCls} value={f.value} step="any" min={c.min ?? undefined} max={c.max ?? undefined}
            placeholder={c.inferred_type === 'numeric' ? `ej. ${c.min ?? ''}–${c.max ?? ''}` : ''}
            onChange={(e) => onChange({ value: e.target.value })} />
          {f.op === 'between' && (
            <input type={inputType} className={smallCls} value={f.value2} step="any" placeholder="hasta"
              onChange={(e) => onChange({ value2: e.target.value })} />
          )}
        </div>
      )}
      <button type="button" onClick={onRemove} aria-label="Quitar filtro" title="Quitar filtro"
        className="absolute right-1.5 top-2 w-6 h-6 rounded-md text-[#56748d] hover:text-[#c62f45] hover:bg-white flex items-center justify-center">
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

export function HelpCard({ onClose, onExample }) {
  return (
    <section className="mt-5 bg-white rounded-2xl border border-[#c9dceb] border-l-4 border-l-[#1d5b90] p-5 shadow-sm">
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-base font-bold text-[#10263c]">¿Cómo crear un gráfico?</h3>
        <button type="button" onClick={onClose} aria-label="Cerrar ayuda" className="w-8 h-8 rounded-lg border border-[#c9dceb] text-[#23415e] hover:bg-[#f4f8fc] flex items-center justify-center">
          <X className="w-4 h-4" />
        </button>
      </div>
      <ol className="list-decimal pl-5 space-y-1.5 text-sm text-[#23415e] leading-relaxed">
        <li><b className="text-[#10263c]">Tipo de gráfico.</b> Barras para comparar, líneas para ver cambios en el tiempo, circular para ver partes de un total y mapa de calor para cruzar dos columnas.</li>
        <li><b className="text-[#10263c]">Eje X · ¿Qué quieres comparar?</b> La columna que forma los grupos. Ej.: <i>Ciudad</i>. Si eliges una columna numérica (como <i>Edad</i>) se agrupa en rangos automáticamente.</li>
        <li><b className="text-[#10263c]">Valor Y · ¿Qué quieres medir?</b> «Cantidad de registros» cuenta personas. También puedes elegir una columna numérica y una operación, ej.: <i>Promedio de Glucosa</i>.</li>
        <li><b className="text-[#10263c]">Dividir por (leyenda).</b> Parte cada barra con otra columna, ej.: <i>Sexo</i> o <i>Diagnóstico</i>. Cada grupo sale con un color distinto.</li>
        <li><b className="text-[#10263c]">Filtros.</b> Limita los datos antes de graficar. Ej.: <i>Edad ≥ 60</i> y <i>Ciudad es Loja, Quito o Cuenca</i>.</li>
        <li><b className="text-[#10263c]">Top N y orden.</b> Muestra solo los primeros (ej.: Top 10) de mayor a menor.</li>
      </ol>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-[#e6f0fa] border border-[#cfe0ed] text-sm text-[#23415e]">
        <p className="flex-1 min-w-[240px]">
          <b className="text-[#10263c]">Ejemplo:</b> «Top 10 de ciudades con hombres de 60 años o más» → X = <i>Ciudad</i>, Y = <i>Cantidad de registros</i>,
          filtros <i>Edad ≥ 60</i> y <i>Sexo = Masculino</i>, Top 10.
        </p>
        <button type="button" onClick={onExample} className="bg-[#1d5b90] hover:bg-[#123b61] text-white px-4 py-2 rounded-lg text-sm font-medium">
          Cargar este ejemplo
        </button>
      </div>
      <p className="text-xs text-[#56748d] mt-3">Privacidad: los grupos con menos de 3 personas se ocultan (aparecen como «&lt;3»).</p>
    </section>
  );
}

export function BuilderPanel({ builder, showHelp, setShowHelp, onExample, onToast }) {
  const { groups, columns, colsByName, config, update, setSheet, addFilter, updateFilter, removeFilter, result, loading, error, title, subtitle, pin } = builder;
  const [asTable, setAsTable] = useState(false);
  const chartRef = useRef(null);
  if (!config) return null;
  const nums = columns.filter((c) => c.inferred_type === 'numeric');
  const pctOk = config.y === 'count' || config.agg === 'sum';
  const chartForView = asTable ? 'table' : config.chart;

  const notes = [];
  if (result && !result.empty) {
    notes.push(`${result.total.toLocaleString('es-EC')} registros analizados`);
    if (result.filtered_out) notes.push(`${result.filtered_out.toLocaleString('es-EC')} excluidos por los filtros`);
    if (result.hidden_x) notes.push(`${result.hidden_x} grupos fuera del Top`);
    if (result.suppressed) notes.push(`${result.suppressed} celdas con menos de 3 personas ocultas por privacidad`);
  }

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#1d5b90]">Constructor de gráficos</p>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#10263c] mt-1">Crear gráfico</h1>
          <p className="text-sm text-[#56748d] mt-1">Elige qué quieres comparar y qué quieres medir: el gráfico se genera al instante.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setShowHelp(true)} className="bg-white border border-[#c9dceb] text-[#1d5b90] hover:bg-[#f4f8fc] px-4 py-2.5 rounded-lg text-sm font-medium inline-flex items-center gap-2">
            <CircleHelp className="w-4 h-4" /> ¿Cómo funciona?
          </button>
          <button type="button" onClick={onExample} className="bg-white border border-[#c9dceb] text-[#1d5b90] hover:bg-[#f4f8fc] px-4 py-2.5 rounded-lg text-sm font-medium inline-flex items-center gap-2">
            <Wand2 className="w-4 h-4" /> Probar ejemplo
          </button>
        </div>
      </div>

      {showHelp && <HelpCard onClose={() => setShowHelp(false)} onExample={() => { setShowHelp(false); onExample(); }} />}

      <div className="mt-6 grid grid-cols-1 xl:grid-cols-[330px_minmax(0,1fr)] gap-5 items-start">
        {/* Configuración */}
        <section className="bg-white rounded-2xl border border-[#c9dceb] p-5 shadow-sm space-y-4 xl:sticky xl:top-20">
          {groups.length > 1 && (
            <div>
              <Label>Hoja</Label>
              <select className={fieldCls} value={config.sheet_name} onChange={(e) => setSheet(e.target.value)}>
                {groups.map((g) => <option key={g.sheet} value={g.sheet}>{g.sheet}</option>)}
              </select>
            </div>
          )}

          <div>
            <Label>Tipo de gráfico</Label>
            <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Tipo de gráfico">
              {CHART_TYPES.map(({ id, label, icon: Icon }) => {
                const on = config.chart === id;
                return (
                  <button key={id} type="button" role="radio" aria-checked={on} onClick={() => { setAsTable(false); update({ chart: id }); }}
                    className={`flex flex-col items-center gap-1 px-1 py-2 rounded-lg border text-[10.5px] font-semibold leading-tight text-center transition-colors ${
                      on ? 'bg-[#1d5b90] border-[#1d5b90] text-white' : 'bg-white border-[#c9dceb] text-[#23415e] hover:bg-[#f4f8fc] hover:border-[#1d5b90]'}`}>
                    <Icon className="w-5 h-5" strokeWidth={1.8} />
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <Label hint="¿Qué quieres comparar?">Eje X</Label>
            <select className={fieldCls} value={config.x} onChange={(e) => update({ x: e.target.value })}>
              {columns.map((c) => <option key={c.name} value={c.name}>{c.name}{TYPE_HINT[c.inferred_type]}</option>)}
            </select>
          </div>

          <div>
            <Label hint="¿Qué quieres medir?">Valor Y</Label>
            <select className={fieldCls} value={config.y} onChange={(e) => update({ y: e.target.value })}>
              <option value="count">Cantidad de registros</option>
              {nums.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
            </select>
            {config.y !== 'count' && (
              <select aria-label="Operación" className={`${fieldCls} mt-2`} value={config.agg} onChange={(e) => update({ agg: e.target.value })}>
                {Object.entries(AGG_LABELS).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
              </select>
            )}
            <label className={`mt-2 flex items-center gap-2 text-[13px] text-[#23415e] ${pctOk ? 'cursor-pointer' : 'opacity-40 pointer-events-none'}`}>
              <input type="checkbox" className="accent-[#1d5b90] w-4 h-4" checked={config.pct} onChange={(e) => update({ pct: e.target.checked })} />
              Mostrar en porcentaje
            </label>
          </div>

          {config.chart !== 'donut' && (
            <div>
              <Label hint="Leyenda · colores">Dividir por</Label>
              <select className={fieldCls} value={config.series} onChange={(e) => update({ series: e.target.value })}>
                <option value="">(Ninguno)</option>
                {columns.filter((c) => c.name !== config.x).map((c) => <option key={c.name} value={c.name}>{c.name}{TYPE_HINT[c.inferred_type]}</option>)}
              </select>
            </div>
          )}

          <div>
            <Label hint="Opcional">Filtros</Label>
            <div className="space-y-2">
              {config.filters.map((f) => (
                <FilterRow key={f.id} f={f} columns={columns} colsByName={colsByName}
                  onChange={(patch) => updateFilter(f.id, patch)} onRemove={() => removeFilter(f.id)} />
              ))}
            </div>
            <button type="button" onClick={addFilter} className="mt-2 text-sm font-semibold text-[#1d5b90] hover:underline inline-flex items-center gap-1">
              <Plus className="w-4 h-4" /> Agregar filtro
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <Label>Mostrar</Label>
              <select className={fieldCls} value={config.top} onChange={(e) => update({ top: Number(e.target.value) })}>
                <option value={0}>Todos</option>
                {[5, 10, 15, 20].map((n) => <option key={n} value={n}>Top {n}</option>)}
              </select>
            </div>
            <div>
              <Label>Orden</Label>
              <select className={fieldCls} value={config.order} onChange={(e) => update({ order: e.target.value })}>
                <option value="">Automático</option>
                <option value="desc">Mayor a menor</option>
                <option value="asc">Menor a mayor</option>
                <option value="natural">Natural (A–Z / rangos)</option>
              </select>
            </div>
          </div>

          <div>
            <Label hint="Se genera solo">Título</Label>
            <input type="text" maxLength={90} className={fieldCls} value={title}
              onChange={(e) => update({ title: e.target.value, titleEdited: !!e.target.value.trim(), ideaTitle: false })} />
          </div>
        </section>

        {/* Vista previa */}
        <section className="bg-white rounded-2xl border border-[#c9dceb] p-5 shadow-sm min-w-0 relative">
          {loading && <Loader2 className="absolute right-4 top-4 w-4 h-4 text-[#1d5b90] animate-spin" />}
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-bold text-[#10263c]">{title}</h2>
              <p className="text-xs text-[#56748d] mt-1">{subtitle}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setAsTable((t) => !t)} disabled={config.chart === 'table'}
                className="bg-white border border-[#c9dceb] text-[#1d5b90] hover:bg-[#f4f8fc] px-3 py-2 rounded-lg text-xs font-semibold disabled:opacity-40">
                {asTable ? 'Ver gráfico' : 'Ver tabla'}
              </button>
              <button type="button"
                onClick={() => { if (!exportChartPng(chartRef.current, title, subtitle)) onToast('Este tipo de vista no se exporta como imagen.'); }}
                className="bg-white border border-[#c9dceb] text-[#1d5b90] hover:bg-[#f4f8fc] px-3 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5">
                <Download className="w-3.5 h-3.5" /> Exportar PNG
              </button>
              <button type="button" onClick={() => onToast(pin() ? 'Gráfico agregado a tu tablero.' : 'No hay gráfico para guardar.')}
                className="bg-[#1d5b90] hover:bg-[#123b61] text-white px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5" /> Agregar a mi tablero
              </button>
            </div>
          </div>
          <div className="mt-4" ref={chartRef}>
            {error ? (
              <div className="min-h-[320px] flex items-center justify-center text-center text-sm text-[#56748d] px-6">{error}</div>
            ) : (
              <>
                <SeriesLegend result={result} chart={chartForView} />
                <BuilderChart result={result} chart={chartForView} />
              </>
            )}
          </div>
          {notes.length > 0 && <p className="text-xs text-[#56748d] mt-3">{notes.join(' · ')}</p>}
        </section>
      </div>
    </div>
  );
}
