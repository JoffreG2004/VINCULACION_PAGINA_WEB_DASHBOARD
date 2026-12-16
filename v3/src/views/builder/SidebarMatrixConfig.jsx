import { useId, useState } from 'react';
import { ArrowLeftRight, Layers, Ruler, Wand2 } from 'lucide-react';
import { AGG_LABELS } from '../../controllers/useChartBuilder';
import { UNION_LABEL, UNION_SHEET } from '../../controllers/columnMatching';
import { aggsFor } from '../../controllers/chartRules';
import { WELL_LABEL, fieldKind, matrixInSheet, naturalWell, orientationAdvice, placeField } from '../../controllers/matrix';
import { smallCls } from './fields';
import { FieldList, FilterList, GHOST, MAIN, Said, Well } from './FieldPanel';

/**
 * v7 · Panel de la matriz al estilo Power BI: una lista de campos que se
 * arrastran (o se pulsan) hacia Filas, Columnas y Valores.
 *
 * Cada lugar es también una lista desplegable, así se puede usar con teclado y
 * en el celular. Si un campo no puede ir ahí, no se pone y se dice dónde va.
 */

const GROUPS = [
  ['describe', 'Datos de la persona', 'van en Filas'],
  ['measure', 'Mediciones', 'van en Columnas'],
  ['level', 'Rangos e indicadores', 'en cualquiera'],
];
export function SidebarMatrixConfig({ builder, mapping, union, onOpenMapping, onOpenUnion, onOpenIndicators, mappedRoles = 0 }) {
  const { groups, columns, colsByName, config, update, setSheet } = builder;
  const uid = useId();
  const [said, setSaid] = useState(null); // { text, fix: 'x' | 'series', field, bad }
  if (!config) return null;
  const kindOf = (c) => fieldKind(c, config.sheet_name, mapping);
  const advice = orientationAdvice(config, kindOf(colsByName[config.x]), kindOf(colsByName[config.series]));
  const nums = columns.filter((c) => c.inferred_type === 'numeric');

  const place = (well, name) => {
    const column = colsByName[name];
    if (!column) return;
    const r = placeField(config, well, column, kindOf(column));
    if (r.patch) update(r.patch);
    setSaid({ text: r.message, fix: r.fix, field: name, bad: !r.patch });
  };
  const changeSheet = (sheet) => {
    const next = matrixInSheet(config, groups.find((g) => g.sheet === sheet).columns, sheet, mapping);
    setSheet(sheet);
    update(next);
    setSaid(null);
  };
  const where = (name) => ['x', 'series'].filter((w) => config[w] === name).concat(config.y === name ? ['y'] : []);

  return (
    <div className="mt-1.5 bg-white border border-[#c9dceb] rounded-xl p-3 space-y-3">
      <button type="button" onClick={onOpenMapping}
        className={mappedRoles ? GHOST : MAIN}>
        <Wand2 className="w-3.5 h-3.5" aria-hidden="true" /> {mappedRoles ? `Columnas mapeadas (${mappedRoles})` : 'Mapear columnas'}
      </button>
      {groups.length > 1 && (
        <div>
          <label htmlFor={`${uid}-hoja`} className="block mb-1 text-[12px] font-semibold text-[#10263c]">Hoja</label>
          <select id={`${uid}-hoja`} className={smallCls} value={config.sheet_name} onChange={(e) => changeSheet(e.target.value)}>
            {groups.map((g) => <option key={g.sheet} value={g.sheet}>{g.sheet === UNION_SHEET ? UNION_LABEL : g.sheet}</option>)}
          </select>
        </div>
      )}

      <div className="space-y-2">
        <Well label="Filas" hint="¿Quiénes? edad, sexo, lugar" value={config.x} options={columns}
          onPick={(v) => place('x', v)} onDropField={(v) => place('x', v)} />
        <div className="flex justify-center">
          <button type="button" disabled={!config.series} onClick={() => { update({ x: config.series, series: config.x }); setSaid({ text: 'Se intercambiaron Filas y Columnas.' }); }}
            className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#1d5b90] hover:underline disabled:text-[#56748d] disabled:no-underline">
            <ArrowLeftRight className="w-3.5 h-3.5" aria-hidden="true" /> Intercambiar
          </button>
        </div>
        <Well label="Columnas" hint="¿Qué medición?" value={config.series} options={columns} empty="(Arrastra o elige un campo)"
          onPick={(v) => (v ? place('series', v) : update({ series: '' }))} onDropField={(v) => place('series', v)} onClear={() => update({ series: '' })} />
        <Well label="Valores" hint="¿Qué número mostrar?" value={config.y === 'count' ? '' : config.y} options={nums} empty="Cantidad de registros"
          onPick={(v) => (v ? place('y', v) : update({ y: 'count' }))} onDropField={(v) => place('y', v)} onClear={() => update({ y: 'count' })}>
          {config.y !== 'count' && (
            <select aria-label="Operación sobre Valores" className={`${smallCls} mt-1.5`} value={config.agg} onChange={(e) => update({ agg: e.target.value })}>
              {aggsFor('heatmap', colsByName[config.y], config.sheet_name, mapping).map((v) => <option key={v} value={v}>{AGG_LABELS[v]}</option>)}
            </select>
          )}
        </Well>
      </div>

      <div aria-live="polite">
        {advice ? (
          <Said bad text={advice} actions={[{ label: 'Ponerlos bien', run: () => { update({ x: config.series, series: config.x }); setSaid({ text: 'Listo: cada campo quedó en su lugar.' }); } }]} />
        ) : said && (
          <Said text={said.text} bad={said.bad} actions={said.fix ? [{ label: `Ponerlo en ${WELL_LABEL[said.fix]}`, run: () => place(said.fix, said.field) }] : []} />
        )}
      </div>

      <FieldList columns={columns} kindOf={kindOf} groups={GROUPS} usedIn={(name) => where(name).map((w) => WELL_LABEL[w])}
        onPick={(c, kind) => place(naturalWell(config, kind), c.name)} />
      <FilterList builder={builder} />

      <div className="grid grid-cols-1 gap-2">
        {union?.available && <button type="button" onClick={onOpenUnion} className={GHOST}><Layers className="w-3.5 h-3.5" aria-hidden="true" /> Unir varias hojas</button>}
        <button type="button" onClick={onOpenIndicators} className={GHOST}><Ruler className="w-3.5 h-3.5" aria-hidden="true" /> Indicadores</button>
      </div>
    </div>
  );
}
