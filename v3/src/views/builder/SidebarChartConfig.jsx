import { Layers, Plus } from 'lucide-react';
import { AGG_LABELS } from '../../controllers/useChartBuilder';
import { FilterRow, TYPE_HINT, smallCls } from './fields';
import { UNION_LABEL, UNION_SHEET, isUnion } from '../../controllers/columnMatching';

/**
 * v3 · Menú lateral para armar el gráfico de Gráfica Pastel / Barras / Tendencia:
 * hoja, eje X, valor Y, dividir por, filtros, Top/orden y título.
 * El tipo de gráfico lo define la opción elegida, por eso no se muestra aquí.
 */

const X_LABEL = {
  donut: ['Categorías', '¿Qué partes ver?'],
  bar: ['Eje X', '¿Qué comparar?'],
  line: ['Eje X', 'Tiempo o rangos'],
};

function SideLabel({ children, hint }) {
  return (
    <div className="flex items-baseline justify-between gap-2 mb-1">
      <span className="text-[12px] font-semibold text-[#10263c]">{children}</span>
      {hint && <span className="text-[10.5px] text-[#56748d]">{hint}</span>}
    </div>
  );
}

export function SidebarChartConfig({ builder, chart, union = null, onOpenUnion }) {
  const { groups, columns, colsByName, config, update, setSheet, addFilter, updateFilter, removeFilter, title } = builder;
  if (!config) return null;
  const nums = columns.filter((c) => c.inferred_type === 'numeric');
  const pctOk = config.y === 'count' || config.agg === 'sum';
  const [xLabel, xHint] = X_LABEL[chart] || X_LABEL.bar;

  return (
    <div className="mt-1.5 bg-white border border-[#c9dceb] rounded-xl p-3 space-y-3">
      {groups.length > 1 && (
        <div>
          <SideLabel>Hoja</SideLabel>
          <select className={smallCls} value={config.sheet_name} onChange={(e) => setSheet(e.target.value)}>
            {groups.map((g) => <option key={g.sheet} value={g.sheet}>{g.sheet === UNION_SHEET ? UNION_LABEL : g.sheet}</option>)}
          </select>
          {isUnion(config) && union && (
            <p className="mt-1.5 text-[11.5px] text-[#56748d]">
              {union.chosen.length} hojas · {union.rows.toLocaleString('es-EC')} registros. El campo «Hoja» dice de cuál viene cada registro.
            </p>
          )}
        </div>
      )}
      {union?.available && (
        <button type="button" onClick={onOpenUnion}
          className="w-full inline-flex items-center justify-center gap-1.5 text-[12.5px] font-medium px-3 py-2 rounded-lg border border-[#c9dceb] bg-white text-[#1d5b90] hover:bg-[#f4f8fc] hover:border-[#1d5b90] transition-colors">
          <Layers className="w-3.5 h-3.5" aria-hidden="true" /> Unir varias hojas
        </button>
      )}

      <div>
        <SideLabel hint={xHint}>{xLabel}</SideLabel>
        <select className={smallCls} value={config.x} onChange={(e) => update({ x: e.target.value })}>
          {columns.map((c) => <option key={c.name} value={c.name}>{c.name}{TYPE_HINT[c.inferred_type]}</option>)}
        </select>
      </div>

      <div>
        <SideLabel hint="¿Qué medir?">Valor Y</SideLabel>
        <select className={smallCls} value={config.y} onChange={(e) => update({ y: e.target.value })}>
          <option value="count">Cantidad de registros</option>
          {nums.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
        </select>
        {config.y !== 'count' && (
          <select aria-label="Operación" className={`${smallCls} mt-1.5`} value={config.agg} onChange={(e) => update({ agg: e.target.value })}>
            {Object.entries(AGG_LABELS).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
          </select>
        )}
        <label className={`mt-1.5 flex items-center gap-2 text-[12px] text-[#23415e] ${pctOk ? 'cursor-pointer' : 'opacity-40 pointer-events-none'}`}>
          <input type="checkbox" className="accent-[#1d5b90] w-3.5 h-3.5" checked={config.pct} onChange={(e) => update({ pct: e.target.checked })} />
          Mostrar en porcentaje
        </label>
      </div>

      {chart !== 'donut' && (
        <div>
          <SideLabel hint="Leyenda · colores">Dividir por</SideLabel>
          <select className={smallCls} value={config.series} onChange={(e) => update({ series: e.target.value })}>
            <option value="">(Ninguno)</option>
            {columns.filter((c) => c.name !== config.x).map((c) => <option key={c.name} value={c.name}>{c.name}{TYPE_HINT[c.inferred_type]}</option>)}
          </select>
        </div>
      )}

      <div>
        <SideLabel hint="Opcional">Filtros</SideLabel>
        <div className="space-y-2">
          {config.filters.map((f) => (
            <FilterRow key={f.id} f={f} columns={columns} colsByName={colsByName} stacked
              onChange={(patch) => updateFilter(f.id, patch)} onRemove={() => removeFilter(f.id)} />
          ))}
        </div>
        <button type="button" onClick={addFilter} className="mt-1.5 text-[13px] font-semibold text-[#1d5b90] hover:underline inline-flex items-center gap-1">
          <Plus className="w-3.5 h-3.5" /> Agregar filtro
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <SideLabel>Mostrar</SideLabel>
          <select className={smallCls} value={config.top} onChange={(e) => update({ top: Number(e.target.value) })}>
            <option value={0}>Todos</option>
            {[5, 8, 10, 15, 20].map((n) => <option key={n} value={n}>Top {n}</option>)}
          </select>
        </div>
        <div>
          <SideLabel>Orden</SideLabel>
          <select className={smallCls} value={config.order} onChange={(e) => update({ order: e.target.value })}>
            <option value="">Automático</option>
            <option value="desc">Mayor a menor</option>
            <option value="asc">Menor a mayor</option>
            <option value="natural">Natural</option>
          </select>
        </div>
      </div>

      <div>
        <SideLabel hint="Se genera solo">Título</SideLabel>
        <input type="text" maxLength={90} className={smallCls} value={title}
          onChange={(e) => update({ title: e.target.value, titleEdited: !!e.target.value.trim(), ideaTitle: false })} />
      </div>
    </div>
  );
}
