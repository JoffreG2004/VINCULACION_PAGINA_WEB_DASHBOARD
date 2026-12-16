import { useId, useState } from 'react';
import { Layers, Ruler, Wand2 } from 'lucide-react';
import { AGG_LABELS } from '../../controllers/useChartBuilder';
import { UNION_LABEL, UNION_SHEET, isUnion } from '../../controllers/columnMatching';
import { fieldKind } from '../../controllers/matrix';
import {
  CHART_NAME, CHART_WELLS, aggsFor, chartInSheet, chartWell, isOrdered, placeInChart, settle, sharesFor, swapAdvice,
} from '../../controllers/chartRules';
import { smallCls } from './fields';
import { FieldList, FilterList, GHOST, MAIN, Said, Well } from './FieldPanel';

/**
 * v7 · Panel de Gráfica Pastel / Barras / Líneas al estilo Power BI, igual que el de la matriz:
 * los campos se arrastran (o se pulsan) a su lugar. Solo se ofrece lo que tiene sentido;
 * si un campo no puede ir ahí se dice por qué y dónde va (reglas en controllers/chartRules.js).
 */

const HINTS = {
  donut: { x: '¿Qué partes ver?', y: '¿Qué repartir?' },
  bar: { x: '¿Qué grupos comparar?', y: '¿Qué medir?', series: 'Opcional · colores' },
  line: { x: 'Fecha, edad o rangos', y: '¿Qué medir?', series: 'Opcional · colores' },
};
const GROUPS = {
  donut: [['describe', 'Datos de la persona', 'van en Partes'], ['level', 'Rangos e indicadores', 'van en Partes'], ['measure', 'Mediciones', 'se parten en rangos']],
  bar: [['describe', 'Datos de la persona', 'van en Eje X'], ['measure', 'Mediciones', 'van en Valor Y'], ['level', 'Rangos e indicadores', 'van en Dividir por']],
  line: [['describe', 'Datos de la persona', 'en Eje X si tienen orden'], ['measure', 'Mediciones', 'van en Valor Y'], ['level', 'Rangos e indicadores', 'en Eje X']],
};

export function SidebarChartConfig({
  builder, chart, mapping, union = null, mappedRoles = 0, firstNote = '', onOpenMapping, onOpenUnion, indicatorCount = 0, onOpenIndicators, onGo,
}) {
  const { groups, columns, colsByName, config, update, setSheet, title } = builder;
  const uid = useId(); // une cada rótulo visible con su control
  const [said, setSaid] = useState(firstNote ? { text: firstNote } : null); // { text, bad, fix, go, field }
  if (!config) return null;
  const id = (name) => `${uid}-${name}`;
  const sheet = config.sheet_name;
  const ctx = { sheet, mapping, columns };
  const wells = CHART_WELLS[chart];
  const kindOf = (c) => fieldKind(c, sheet, mapping);
  const measured = colsByName[config.y];
  const measurable = columns.filter((c) => c.inferred_type === 'numeric' && aggsFor(chart, c, sheet, mapping).length > 0);
  const advice = swapAdvice(config, chart, kindOf(colsByName[config.x]), kindOf(measured));
  const additive = config.y === 'count' || config.agg === 'sum';
  const shares = additive ? sharesFor({ ...config, chart }) : [];
  // «Top» y el orden solo aplican a grupos sin orden propio (ciudades, centros…), nunca a edades o rangos
  const sortable = chart === 'bar' && !isOrdered(colsByName[config.x]);

  const place = (well, name) => {
    const r = placeInChart(config, chart, well, colsByName[name], ctx);
    if (r.patch) update(r.patch);
    setSaid({ text: r.message, bad: !r.patch, fix: r.fix, go: r.go, field: name });
  };
  const change = (patch) => {
    const { notes } = settle({ ...config, ...patch }, chart, columns, ctx);
    update(patch);
    setSaid(notes.length ? { text: notes.join(' ') } : null);
  };
  const changeSheet = (next) => {
    const patch = chartInSheet(config, groups.find((g) => g.sheet === next).columns, next, mapping);
    setSheet(next);
    update(patch);
    setSaid(null);
  };
  const usedIn = (name) => Object.keys(wells).filter((w) => config[w] === name).map((w) => wells[w]);
  const actions = !said ? [] : [
    ...(said.fix ? [{ label: `Ponerlo en ${wells[said.fix]}`, run: () => place(said.fix, said.field) }] : []),
    ...(said.go ? [{ label: `Verlo en ${CHART_NAME[said.go.chart]}`, run: () => onGo(said.go.chart, said.go.patch) }] : []),
  ];

  return (
    <div className="mt-1.5 bg-white border border-[#c9dceb] rounded-xl p-3 space-y-3">
      <button type="button" onClick={onOpenMapping} className={mappedRoles ? GHOST : MAIN}>
        <Wand2 className="w-3.5 h-3.5" aria-hidden="true" /> {mappedRoles ? `Columnas mapeadas (${mappedRoles})` : 'Mapear columnas'}
      </button>
      {groups.length > 1 && (
        <div>
          <label htmlFor={id('hoja')} className="block mb-1 text-[12px] font-semibold text-[#10263c]">Hoja</label>
          <select id={id('hoja')} className={smallCls} value={sheet} onChange={(e) => changeSheet(e.target.value)}>
            {groups.map((g) => <option key={g.sheet} value={g.sheet}>{g.sheet === UNION_SHEET ? UNION_LABEL : g.sheet}</option>)}
          </select>
          {isUnion(config) && union && (
            <p className="mt-1.5 text-[11.5px] text-[#56748d]">
              {union.chosen.length} hojas · {union.rows.toLocaleString('es-EC')} registros. El campo «Hoja» dice de cuál viene cada registro.
            </p>
          )}
        </div>
      )}

      <div className="space-y-2">
        <Well label={wells.x} hint={HINTS[chart].x} value={config.x} options={chart === 'line' ? columns.filter((c) => isOrdered(c) || c.name === config.x) : columns}
          onPick={(v) => place('x', v)} onDropField={(v) => place('x', v)} />
        <Well label={wells.y} hint={HINTS[chart].y} value={config.y === 'count' ? '' : config.y} options={measurable} empty="Cantidad de registros"
          onPick={(v) => (v ? place('y', v) : change({ y: 'count' }))} onDropField={(v) => place('y', v)} onClear={() => change({ y: 'count' })}>
          {config.y !== 'count' && (
            <select aria-label={`Operación sobre ${wells.y}`} className={`${smallCls} mt-1.5`} value={config.agg} onChange={(e) => change({ agg: e.target.value })}>
              {aggsFor(chart, measured, sheet, mapping).map((v) => <option key={v} value={v}>{AGG_LABELS[v]}</option>)}
            </select>
          )}
        </Well>
        {wells.series && (
          <Well label={wells.series} hint={HINTS[chart].series} value={config.series} options={columns.filter((c) => c.name !== config.x)} empty="(Ninguno)"
            onPick={(v) => (v ? place('series', v) : change({ series: '' }))} onDropField={(v) => place('series', v)} onClear={() => change({ series: '' })} />
        )}
      </div>

      <div aria-live="polite">
        {advice ? (
          <Said bad text={advice} actions={[{
            label: 'Ponerlos bien',
            run: () => { update({ x: config.y, y: config.x, agg: 'mean' }); setSaid({ text: 'Listo: cada campo quedó en su lugar.' }); },
          }]} />
        ) : said && <Said text={said.text} bad={said.bad} actions={actions} />}
      </div>

      {shares.length > 0 && (
        <div>
          <label htmlFor={id('ver')} className="block mb-1 text-[12px] font-semibold text-[#10263c]">Ver como</label>
          <select id={id('ver')} className={smallCls} value={config.pct ? 'all' : config.share || ''}
            onChange={(e) => change({ pct: e.target.value === 'all', share: e.target.value === 'all' ? '' : e.target.value })}>
            {shares.map(([v, t]) => <option key={v} value={v}>{v === '' && config.agg === 'sum' && config.y !== 'count' ? 'Suma' : t}</option>)}
          </select>
        </div>
      )}

      <FieldList columns={columns} kindOf={kindOf} groups={GROUPS[chart]} usedIn={usedIn}
        onPick={(c, kind) => place(chartWell(chart, config, c, kind), c.name)} />
      <FilterList builder={builder} />

      {sortable && (
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor={id('top')} className="block mb-1 text-[12px] font-semibold text-[#10263c]">Mostrar</label>
            <select id={id('top')} className={smallCls} value={config.top} onChange={(e) => update({ top: Number(e.target.value) })}>
              <option value={0}>Todos</option>
              {[5, 8, 10, 15, 20].map((n) => <option key={n} value={n}>Top {n}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={id('orden')} className="block mb-1 text-[12px] font-semibold text-[#10263c]">Orden</label>
            <select id={id('orden')} className={smallCls} value={config.order} onChange={(e) => update({ order: e.target.value })}>
              <option value="">Automático</option>
              <option value="desc">Mayor a menor</option>
              <option value="asc">Menor a mayor</option>
              <option value="natural">Por nombre</option>
            </select>
          </div>
        </div>
      )}

      <div>
        <div className="flex items-baseline justify-between gap-2 mb-1">
          <label htmlFor={id('titulo')} className="text-[12px] font-semibold text-[#10263c]">Título</label>
          <span className="text-[10.5px] text-[#56748d]">Se genera solo</span>
        </div>
        <input id={id('titulo')} type="text" maxLength={90} className={smallCls} value={title}
          onChange={(e) => update({ title: e.target.value, titleEdited: !!e.target.value.trim(), ideaTitle: false })} />
      </div>

      <div className="grid grid-cols-1 gap-2">
        {union?.available && <button type="button" onClick={onOpenUnion} className={GHOST}><Layers className="w-3.5 h-3.5" aria-hidden="true" /> Unir varias hojas</button>}
        <button type="button" onClick={onOpenIndicators} className={GHOST}
          title="Crea grupos a partir de un número (por ejemplo, 140 o más) o una razón entre dos columnas">
          <Ruler className="w-3.5 h-3.5" aria-hidden="true" /> Indicadores{indicatorCount > 0 ? ` (${indicatorCount})` : ''}
        </button>
      </div>
    </div>
  );
}
