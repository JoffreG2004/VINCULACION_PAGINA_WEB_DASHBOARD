import { useId } from 'react';
import { Layers, Plus, Ruler } from 'lucide-react';
import { AGG_LABELS } from '../../controllers/useChartBuilder';
import { FilterRow, TYPE_HINT, smallCls } from './fields';
import { UNION_LABEL, UNION_SHEET, isUnion } from '../../controllers/columnMatching';
import { FILTER_LIMIT_TEXT, MAX_FILTERS, canAddFilter } from '../../controllers/filters';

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

/** Rótulo de un control. Con `htmlFor` queda unido al control; con `id` nombra a un grupo. */
function SideLabel({ children, hint, htmlFor, id }) {
  const Tag = htmlFor ? 'label' : 'span';
  return (
    <div className="flex items-baseline justify-between gap-2 mb-1">
      <Tag id={id} htmlFor={htmlFor} className="text-[12px] font-semibold text-[#10263c]">{children}</Tag>
      {hint && <span className="text-[10.5px] text-[#56748d]">{hint}</span>}
    </div>
  );
}

export function SidebarChartConfig({ builder, chart, union = null, onOpenUnion, indicatorCount = 0, onOpenIndicators }) {
  const { groups, columns, colsByName, config, update, setSheet, addFilter, updateFilter, removeFilter, title } = builder;
  const uid = useId(); // une cada rótulo visible con su control
  if (!config) return null;
  const id = (name) => `${uid}-${name}`;
  const atLimit = !canAddFilter(config.filters);
  const nums = columns.filter((c) => c.inferred_type === 'numeric');
  const pctOk = config.y === 'count' || config.agg === 'sum';
  const [xLabel, xHint] = X_LABEL[chart] || X_LABEL.bar;

  return (
    <div className="mt-1.5 bg-white border border-[#c9dceb] rounded-xl p-3 space-y-3">
      {groups.length > 1 && (
        <div>
          <SideLabel htmlFor={id('hoja')}>Hoja</SideLabel>
          <select id={id('hoja')} className={smallCls} value={config.sheet_name} onChange={(e) => setSheet(e.target.value)}>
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
      {onOpenIndicators && (
        <button type="button" onClick={onOpenIndicators}
          title="Crea grupos a partir de un número (por ejemplo, 140 o más) o una razón entre dos columnas"
          className="w-full inline-flex items-center justify-center gap-1.5 text-[12.5px] font-medium px-3 py-2 rounded-lg border border-[#c9dceb] bg-white text-[#1d5b90] hover:bg-[#f4f8fc] hover:border-[#1d5b90] transition-colors">
          <Ruler className="w-3.5 h-3.5" aria-hidden="true" /> Indicadores{indicatorCount > 0 ? ` (${indicatorCount})` : ''}
        </button>
      )}

      <div>
        <SideLabel hint={xHint} htmlFor={id('x')}>{xLabel}</SideLabel>
        <select id={id('x')} className={smallCls} value={config.x} onChange={(e) => update({ x: e.target.value })}>
          {columns.map((c) => <option key={c.name} value={c.name}>{c.name}{TYPE_HINT[c.inferred_type]}</option>)}
        </select>
      </div>

      <div>
        <SideLabel hint="¿Qué medir?" htmlFor={id('y')}>Valor Y</SideLabel>
        <select id={id('y')} className={smallCls} value={config.y} onChange={(e) => update({ y: e.target.value })}>
          <option value="count">Cantidad de registros</option>
          {nums.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
        </select>
        {config.y !== 'count' && (
          <select aria-label="Operación sobre el valor Y" className={`${smallCls} mt-1.5`} value={config.agg} onChange={(e) => update({ agg: e.target.value })}>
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
          <SideLabel hint="Leyenda · colores" htmlFor={id('serie')}>Dividir por</SideLabel>
          <select id={id('serie')} className={smallCls} value={config.series} onChange={(e) => update({ series: e.target.value })}>
            <option value="">(Ninguno)</option>
            {columns.filter((c) => c.name !== config.x).map((c) => <option key={c.name} value={c.name}>{c.name}{TYPE_HINT[c.inferred_type]}</option>)}
          </select>
        </div>
      )}

      <div role="group" aria-labelledby={id('filtros')}>
        <SideLabel id={id('filtros')} hint={config.filters.length ? `${config.filters.length} de ${MAX_FILTERS}` : 'Opcional'}>Filtros</SideLabel>
        <div className="space-y-2">
          {config.filters.map((f, i) => (
            <FilterRow key={f.id} f={f} index={i} columns={columns} colsByName={colsByName} stacked
              onChange={(patch) => updateFilter(f.id, patch)} onRemove={() => removeFilter(f.id)} />
          ))}
        </div>
        {/* Al llegar al máximo el botón sigue a la vista y con foco, pero no agrega: se explica por qué */}
        <button type="button" onClick={atLimit ? undefined : addFilter}
          aria-disabled={atLimit} aria-describedby={atLimit ? id('limite') : undefined}
          className={`mt-1.5 text-[13px] font-semibold inline-flex items-center gap-1 ${atLimit ? 'text-[#56748d] cursor-not-allowed' : 'text-[#1d5b90] hover:underline'}`}>
          <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Agregar filtro
        </button>
        {atLimit && (
          <p id={id('limite')} role="status" className="mt-1 text-[11.5px] text-[#7a4300] break-words">{FILTER_LIMIT_TEXT}</p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <SideLabel htmlFor={id('top')}>Mostrar</SideLabel>
          <select id={id('top')} className={smallCls} value={config.top} onChange={(e) => update({ top: Number(e.target.value) })}>
            <option value={0}>Todos</option>
            {[5, 8, 10, 15, 20].map((n) => <option key={n} value={n}>Top {n}</option>)}
          </select>
        </div>
        <div>
          <SideLabel htmlFor={id('orden')}>Orden</SideLabel>
          <select id={id('orden')} className={smallCls} value={config.order} onChange={(e) => update({ order: e.target.value })}>
            <option value="">Automático</option>
            <option value="desc">Mayor a menor</option>
            <option value="asc">Menor a mayor</option>
            <option value="natural">Natural</option>
          </select>
        </div>
      </div>

      <div>
        <SideLabel hint="Se genera solo" htmlFor={id('titulo')}>Título</SideLabel>
        <input id={id('titulo')} type="text" maxLength={90} className={smallCls} value={title}
          onChange={(e) => update({ title: e.target.value, titleEdited: !!e.target.value.trim(), ideaTitle: false })} />
      </div>
    </div>
  );
}
