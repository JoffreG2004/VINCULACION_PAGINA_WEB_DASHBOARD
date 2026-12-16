import { useEffect, useId, useRef, useState } from 'react';
import { AlertCircle, Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { INDICATOR_TEMPLATES } from '../../config/indicatorTemplates';
import {
  MAX_CUTS, MAX_INDICATORS, OP_LABEL, TYPE_LABEL, dependentsOf, fmt, indicatorProblem, instantiateTemplate,
  newIndicatorId, parseNumber, ruleText, sanitizeIndicator, templateProblem,
} from '../../controllers/indicators';
import { smallCls } from './fields';

/**
 * v6 · Indicadores que define el usuario, sin fórmulas: grupos por umbral,
 * combinación de dos columnas y razón entre dos columnas. Cada indicador
 * muestra siempre el corte que usa. Las plantillas sugeridas vienen de un
 * archivo de configuración y solo se aplican si el usuario las elige y asocia
 * a mano sus columnas.
 */

const SECTION = 'rounded-xl border border-[#dbe7f1] bg-[#fbfdff] px-4 py-3';
const H3 = 'text-sm font-bold text-[#10263c]';
const LABEL = 'block text-[12px] font-semibold text-[#10263c] min-w-0';
const GHOST = 'inline-flex items-center gap-1.5 text-[12.5px] font-medium px-3 py-1.5 rounded-lg border border-[#c9dceb] bg-white text-[#1d5b90] hover:bg-[#f4f8fc] hover:border-[#1d5b90] transition-colors';
const PRIMARY = 'inline-flex items-center gap-1.5 px-4 py-2 rounded-lg font-medium text-sm bg-[#1d5b90] hover:bg-[#123b61] text-white transition-colors';
const ICON_BTN = 'w-8 h-8 shrink-0 rounded-lg border border-[#c9dceb] text-[#1d5b90] hover:bg-[#f4f8fc] flex items-center justify-center';
const inputCls = `${smallCls} mt-1 font-normal`;

const resize = (list, size, fill = '') => Array.from({ length: size }, (_, i) => (list[i] !== undefined ? list[i] : fill));
const numText = (n) => (n === undefined || n === null ? '' : String(n).replace('.', ','));

/** Borrador editable (textos) a partir de una definición, o uno vacío del tipo pedido. */
function toDraft(def, type) {
  if (!def) {
    if (type === 'ratio') return { type, name: '', a: '', b: '', power: 1, b_scale: '1' };
    if (type === 'combine') {
      return { type, name: '', mode: 'any', conditions: [{ source: '', op: '>=', value: '' }, { source: '', op: '>=', value: '' }],
        labels: ['', ''], useMissing: false, missing_label: 'Sin dato' };
    }
    return { type: 'threshold', name: '', source: '', cuts: [''], labels: ['', ''], useMissing: false, missing_label: 'Sin dato',
      useBy: false, byColumn: '', cases: [] };
  }
  if (def.type === 'ratio') return { ...def, b_scale: numText(def.b_scale) };
  const missing = { useMissing: !!def.missing_label, missing_label: def.missing_label || 'Sin dato' };
  if (def.type === 'combine') {
    return { ...def, ...missing, conditions: def.conditions.map((c) => ({ ...c, value: numText(c.value) })) };
  }
  return {
    ...def, ...missing, cuts: def.cuts.map(numText),
    useBy: !!def.by, byColumn: def.by?.column || '',
    cases: (def.by?.cases || []).map((c) => ({ values: [...c.values], cuts: c.cuts.map(numText) })),
  };
}

/** Definición lista para guardar a partir del borrador. */
function toDefinition(draft, id) {
  const base = { id, name: draft.name.trim(), type: draft.type };
  if (draft.type === 'ratio') return { ...base, a: draft.a, b: draft.b, power: draft.power, b_scale: draft.b_scale };
  const missing_label = draft.useMissing ? draft.missing_label.trim() : '';
  if (draft.type === 'combine') return { ...base, mode: draft.mode, conditions: draft.conditions, labels: draft.labels, missing_label };
  return {
    ...base, source: draft.source, cuts: draft.cuts, labels: draft.labels, missing_label,
    ...(draft.useBy ? { by: { column: draft.byColumn, cases: draft.cases } } : {}),
  };
}

function ColumnSelect({ label, value, onChange, options, placeholder = 'Elige una columna…' }) {
  return (
    <label className={LABEL}>
      {label}
      <select className={inputCls} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{placeholder}</option>
        {options.map((c) => <option key={c.name} value={c.name}>{c.name}{c.indicator ? ' · indicador' : ''}</option>)}
      </select>
    </label>
  );
}

function CutInputs({ cuts, onChange, legend }) {
  return (
    <fieldset className="min-w-0">
      <legend className="text-[12px] font-semibold text-[#10263c]">{legend}</legend>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        {cuts.map((cut, i) => (
          <span key={i} className="inline-flex items-center gap-1">
            <input type="text" inputMode="decimal" aria-label={`Corte ${i + 1}`} placeholder="Ej.: 140"
              className={`${smallCls} w-24`} value={cut}
              onChange={(e) => onChange(cuts.map((c, j) => (j === i ? e.target.value : c)))} />
            {cuts.length > 1 && (
              <button type="button" aria-label={`Quitar el corte ${i + 1}`} className={ICON_BTN}
                onClick={() => onChange(cuts.filter((_, j) => j !== i))}><X className="w-3.5 h-3.5" aria-hidden="true" /></button>
            )}
          </span>
        ))}
        {cuts.length < MAX_CUTS && (
          <button type="button" className={GHOST} onClick={() => onChange([...cuts, ''])}>
            <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Otro corte
          </button>
        )}
      </div>
    </fieldset>
  );
}

function groupHint(cuts, i) {
  const n = cuts.map(parseNumber);
  if (n.some((v) => v === null)) return `Grupo ${i + 1}`;
  if (i === 0) return `Menor de ${fmt(n[0])}`;
  if (i === n.length) return `${fmt(n[i - 1])} o más`;
  return `De ${fmt(n[i - 1])} a menos de ${fmt(n[i])}`;
}

function MissingGroup({ draft, set }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-[#23415e]">
      <label className="inline-flex items-center gap-2 cursor-pointer">
        <input type="checkbox" className="accent-[#1d5b90] w-4 h-4" checked={draft.useMissing}
          onChange={(e) => set({ useMissing: e.target.checked })} />
        Poner los registros sin dato numérico en un grupo aparte llamado
      </label>
      <input type="text" aria-label="Nombre del grupo sin dato" maxLength={60} disabled={!draft.useMissing}
        className={`${smallCls} w-40 disabled:opacity-50`} value={draft.missing_label}
        onChange={(e) => set({ missing_label: e.target.value })} />
    </div>
  );
}

function ThresholdFields({ draft, set, numeric, categorical }) {
  const count = draft.cuts.length;
  const setCuts = (cuts) => set({
    cuts, labels: resize(draft.labels, cuts.length + 1),
    cases: draft.cases.map((c) => ({ ...c, cuts: resize(c.cuts, cuts.length) })),
  });
  const byValues = categorical.find((c) => c.name === draft.byColumn)?.values || [];
  const setCase = (i, patch) => set({ cases: draft.cases.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  return (
    <>
      <ColumnSelect label="Columna numérica" value={draft.source} options={numeric} onChange={(source) => set({ source })} />
      <CutInputs cuts={draft.cuts} onChange={setCuts} legend="Cortes (el valor igual al corte entra en el grupo de arriba)" />
      <fieldset className="min-w-0">
        <legend className="text-[12px] font-semibold text-[#10263c]">Nombre de cada grupo</legend>
        <div className="mt-1 grid gap-2 sm:grid-cols-2">
          {resize(draft.labels, count + 1).map((label, i) => (
            <label key={i} className="block text-[11.5px] text-[#56748d] min-w-0">
              {groupHint(draft.cuts, i)}
              <input type="text" maxLength={60} className={`${smallCls} mt-0.5`} value={label}
                onChange={(e) => set({ labels: resize(draft.labels, count + 1).map((l, j) => (j === i ? e.target.value : l)) })} />
            </label>
          ))}
        </div>
      </fieldset>
      <MissingGroup draft={draft} set={set} />
      <label className="inline-flex items-center gap-2 text-[12.5px] text-[#23415e] cursor-pointer">
        <input type="checkbox" className="accent-[#1d5b90] w-4 h-4" checked={draft.useBy}
          onChange={(e) => set({ useBy: e.target.checked, cases: e.target.checked && draft.cases.length === 0 ? [{ values: [], cuts: resize([], count) }] : draft.cases })} />
        Usar cortes distintos según el valor de otra columna
      </label>
      {draft.useBy && (
        <div className="rounded-lg border border-[#dbe7f1] bg-white p-3 space-y-3">
          <ColumnSelect label="Columna que cambia el corte" value={draft.byColumn} options={categorical}
            onChange={(byColumn) => set({ byColumn, cases: draft.cases.map((c) => ({ ...c, values: [] })) })} />
          {draft.byColumn && draft.cases.map((item, i) => (
            <div key={i} className="border-t border-[#e3edf6] pt-2 space-y-2">
              <fieldset>
                <legend className="text-[12px] font-semibold text-[#10263c]">Caso {i + 1}: cuando «{draft.byColumn}» es</legend>
                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 max-h-24 overflow-y-auto custom-scrollbar">
                  {byValues.map((v) => (
                    <label key={v} className="inline-flex items-center gap-1.5 text-[12.5px] text-[#23415e] cursor-pointer">
                      <input type="checkbox" className="accent-[#1d5b90] w-3.5 h-3.5" checked={item.values.includes(v)}
                        onChange={(e) => setCase(i, { values: e.target.checked ? [...item.values, v] : item.values.filter((x) => x !== v) })} />
                      {v}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="flex flex-wrap items-end justify-between gap-2">
                <CutInputs cuts={resize(item.cuts, count)} legend="usa estos cortes" onChange={(cuts) => setCase(i, { cuts: resize(cuts, count) })} />
                <button type="button" className={GHOST} onClick={() => set({ cases: draft.cases.filter((_, j) => j !== i) })}>Quitar caso</button>
              </div>
            </div>
          ))}
          {draft.byColumn && draft.cases.length < 10 && (
            <button type="button" className={GHOST} onClick={() => set({ cases: [...draft.cases, { values: [], cuts: resize([], count) }] })}>
              <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Otro caso
            </button>
          )}
          <p className="text-[11.5px] text-[#56748d]">
            Los demás valores usan los cortes de arriba. Si los dejas vacíos, esos registros quedan sin grupo.
          </p>
        </div>
      )}
    </>
  );
}

function CombineFields({ draft, set, numeric }) {
  const setCond = (i, patch) => set({ conditions: draft.conditions.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  return (
    <>
      {draft.conditions.map((cond, i) => (
        <div key={i} className="grid gap-2 sm:grid-cols-[1fr_auto_auto] items-end">
          <ColumnSelect label={`Condición ${i + 1}: columna numérica`} value={cond.source} options={numeric} onChange={(source) => setCond(i, { source })} />
          <select aria-label={`Comparación de la condición ${i + 1}`} className={`${smallCls} sm:w-48`} value={cond.op}
            onChange={(e) => setCond(i, { op: e.target.value })}>
            {Object.entries(OP_LABEL).map(([op, label]) => <option key={op} value={op}>{label}</option>)}
          </select>
          <input type="text" inputMode="decimal" aria-label={`Valor de la condición ${i + 1}`} placeholder="Ej.: 130"
            className={`${smallCls} sm:w-24`} value={cond.value} onChange={(e) => setCond(i, { value: e.target.value })} />
        </div>
      ))}
      <fieldset>
        <legend className="text-[12px] font-semibold text-[#10263c]">El primer grupo incluye los registros que cumplen</legend>
        <div className="mt-1 flex flex-wrap gap-4 text-[12.5px] text-[#23415e]">
          {[['any', 'cualquiera de las condiciones'], ['all', 'todas las condiciones']].map(([mode, label]) => (
            <label key={mode} className="inline-flex items-center gap-1.5 cursor-pointer">
              <input type="radio" className="accent-[#1d5b90]" checked={draft.mode === mode} onChange={() => set({ mode })} /> {label}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-2 sm:grid-cols-2">
        {['Nombre del grupo que cumple', 'Nombre del grupo que no cumple'].map((label, i) => (
          <label key={label} className={LABEL}>
            {label}
            <input type="text" maxLength={60} className={inputCls} value={draft.labels[i] || ''}
              onChange={(e) => set({ labels: resize(draft.labels, 2).map((l, j) => (j === i ? e.target.value : l)) })} />
          </label>
        ))}
      </div>
      <MissingGroup draft={draft} set={set} />
    </>
  );
}

function RatioFields({ draft, set, numeric }) {
  return (
    <>
      <div className="grid gap-2 sm:grid-cols-2">
        <ColumnSelect label="A (lo que se divide)" value={draft.a} options={numeric} onChange={(a) => set({ a })} />
        <ColumnSelect label="B (entre qué se divide)" value={draft.b} options={numeric} onChange={(b) => set({ b })} />
      </div>
      <fieldset>
        <legend className="text-[12px] font-semibold text-[#10263c]">Cálculo</legend>
        <div className="mt-1 flex flex-wrap gap-4 text-[12.5px] text-[#23415e]">
          {[[1, 'A ÷ B'], [2, 'A ÷ B² (B al cuadrado)']].map(([power, label]) => (
            <label key={power} className="inline-flex items-center gap-1.5 cursor-pointer">
              <input type="radio" className="accent-[#1d5b90]" checked={draft.power === power} onChange={() => set({ power })} /> {label}
            </label>
          ))}
        </div>
      </fieldset>
      <label className={LABEL}>
        Antes de calcular, dividir B entre
        <input type="text" inputMode="decimal" className={`${inputCls} sm:w-32`} value={draft.b_scale}
          onChange={(e) => set({ b_scale: e.target.value })} />
        <span className="block mt-1 text-[11.5px] font-normal text-[#56748d]">Déjalo en 1 si no hace falta. Usa 100 si B está en centímetros y lo necesitas en metros.</span>
      </label>
    </>
  );
}

function Editor({ initial, type, columns, takenNames, onSave, onCancel }) {
  const [draft, setDraft] = useState(() => toDraft(initial, type));
  const [problem, setProblem] = useState('');
  const nameId = useId();
  const set = (patch) => setDraft((prev) => ({ ...prev, ...patch }));
  const own = initial?.name;
  const numeric = columns.filter((c) => c.inferred_type === 'numeric' && c.name !== own);
  const categorical = columns.filter((c) => c.inferred_type === 'categorical' && !c.indicator);

  const save = () => {
    const definition = toDefinition(draft, initial?.id || newIndicatorId());
    const reason = indicatorProblem(definition, takenNames);
    setProblem(reason);
    if (!reason) onSave(sanitizeIndicator(definition));
  };

  return (
    <section className={`${SECTION} space-y-3`} aria-label={initial ? `Editar ${initial.name}` : 'Nuevo indicador'}>
      <h3 className={H3}>{initial ? 'Editar indicador' : 'Nuevo indicador'} · {TYPE_LABEL[draft.type]}</h3>
      <label htmlFor={nameId} className={LABEL}>
        Nombre del indicador
        <input id={nameId} type="text" maxLength={120} className={inputCls} value={draft.name}
          placeholder="Así aparecerá en Eje X, Dividir por y filtros" onChange={(e) => set({ name: e.target.value })} />
      </label>
      {draft.type === 'threshold' && <ThresholdFields draft={draft} set={set} numeric={numeric} categorical={categorical} />}
      {draft.type === 'combine' && <CombineFields draft={draft} set={set} numeric={numeric} />}
      {draft.type === 'ratio' && <RatioFields draft={draft} set={set} numeric={numeric} />}
      {problem && <p role="alert" className="text-xs text-[#c62f45] break-words">{problem}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={GHOST} onClick={onCancel}>Cancelar</button>
        <button type="button" className={PRIMARY} onClick={save}><Check className="w-4 h-4" aria-hidden="true" /> Guardar indicador</button>
      </div>
    </section>
  );
}

function TemplateForm({ template, columns, takenNames, onCreate, onCancel }) {
  const [roles, setRoles] = useState({});
  const [groups, setGroups] = useState({});
  const [options, setOptions] = useState({});
  const [problem, setProblem] = useState('');
  const numeric = columns.filter((c) => c.inferred_type === 'numeric');
  const categorical = columns.filter((c) => c.inferred_type === 'categorical' && !c.indicator);

  const create = () => {
    const reason = templateProblem(template, roles, groups, options);
    setProblem(reason);
    if (!reason) onCreate(instantiateTemplate(template, roles, groups, options, takenNames));
  };

  return (
    <section className={`${SECTION} space-y-3`} aria-label={`Plantilla ${template.title}`}>
      <h3 className={H3}>Plantilla: {template.title}</h3>
      <p className="text-xs text-[#56748d]">{template.summary} Indica qué columna de tu Excel corresponde a cada dato; nada se elige solo. Después podrás editar los cortes.</p>
      {template.roles.map((role) => {
        const values = role.kind === 'cat' ? (categorical.find((c) => c.name === roles[role.key])?.values || []) : [];
        return (
          <div key={role.key} className="space-y-2">
            <ColumnSelect label={role.label} value={roles[role.key] || ''} options={role.kind === 'cat' ? categorical : numeric}
              onChange={(v) => setRoles((prev) => ({ ...prev, [role.key]: v }))} />
            {roles[role.key] && (role.groups || []).map((group) => (
              <fieldset key={group.key}>
                <legend className="text-[12px] font-semibold text-[#10263c]">{group.label}</legend>
                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 max-h-24 overflow-y-auto custom-scrollbar">
                  {values.map((v) => (
                    <label key={v} className="inline-flex items-center gap-1.5 text-[12.5px] text-[#23415e] cursor-pointer">
                      <input type="checkbox" className="accent-[#1d5b90] w-3.5 h-3.5" checked={(groups[group.key] || []).includes(v)}
                        onChange={(e) => setGroups((prev) => {
                          const current = prev[group.key] || [];
                          return { ...prev, [group.key]: e.target.checked ? [...current, v] : current.filter((x) => x !== v) };
                        })} />
                      {v}
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
          </div>
        );
      })}
      {(template.options || []).map((option) => (
        <label key={option.key} className={LABEL}>
          {option.label}
          <select className={inputCls} value={options[option.key] ?? ''} onChange={(e) => setOptions((prev) => ({ ...prev, [option.key]: e.target.value }))}>
            <option value="">Elige una opción…</option>
            {option.choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </label>
      ))}
      {problem && <p role="alert" className="text-xs text-[#c62f45] break-words">{problem}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={GHOST} onClick={onCancel}>Cancelar</button>
        <button type="button" className={PRIMARY} onClick={create}><Check className="w-4 h-4" aria-hidden="true" /> Crear indicador</button>
      </div>
    </section>
  );
}

function IndicatorList({ indicators, status, sheetKey, sheetLabel, onEdit, onRemove }) {
  if (indicators.length === 0) {
    return <p className="text-[13px] text-[#23415e]">Todavía no hay indicadores. Crea uno abajo o parte de una plantilla sugerida.</p>;
  }
  return (
    <ul className="divide-y divide-[#e3edf6]">
      {indicators.map((d) => {
        const info = status[d.id] || status[d.name];
        const here = info ? info.available.includes(sheetKey) : null;
        const reason = info?.problems.find((p) => p.where === sheetKey)?.detail;
        const zero = info?.zero_division_by_place?.[sheetKey] || 0;
        return (
          <li key={d.id} className="py-2 flex items-start justify-between gap-3">
            <div className="min-w-0 text-[13px]">
              <p className="font-semibold text-[#10263c] break-words">{d.name} <span className="font-normal text-[#56748d]">· {TYPE_LABEL[d.type]}</span></p>
              <p className="mt-0.5 text-[12px] text-[#23415e] break-words">{ruleText(d)}</p>
              {here === false && (
                <p className="mt-0.5 flex items-start gap-1.5 text-[12px] text-[#7a4300] break-words">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                  No se puede usar en {sheetLabel}: {reason || 'faltan sus columnas.'}
                </p>
              )}
              {here && zero > 0 && (
                <p className="mt-0.5 text-[12px] text-[#56748d]">{zero} {zero === 1 ? 'registro tiene' : 'registros tienen'} cero en el divisor y {zero === 1 ? 'queda' : 'quedan'} sin dato.</p>
              )}
            </div>
            <div className="flex gap-1 shrink-0">
              {/* los rangos de salud salen del mapeo: se cambian ahí o en config/healthRanges.js */}
              {d.type !== 'grade' && <button type="button" aria-label={`Editar ${d.name}`} title="Editar" className={ICON_BTN} onClick={() => onEdit(d)}><Pencil className="w-3.5 h-3.5" aria-hidden="true" /></button>}
              <button type="button" aria-label={`Quitar ${d.name}`} title="Quitar" className={ICON_BTN} onClick={() => onRemove(d)}><Trash2 className="w-3.5 h-3.5" aria-hidden="true" /></button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function IndicatorsDialog({ indicators, onChange, status = {}, error = '', columns, sheetLabel, sheetKey, unsaved = 0, onClose }) {
  const titleId = useId();
  const boxRef = useRef(null);
  const closeRef = useRef(null);
  // null | { kind: 'edit', initial, type } | { kind: 'template', template }
  const [form, setForm] = useState(null);
  const [notice, setNotice] = useState('');
  const [showTemplates, setShowTemplates] = useState(false);

  useEffect(() => {
    const previous = document.activeElement;
    closeRef.current?.focus();
    return () => previous?.focus?.();
  }, []);

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onClose();
    } else if (e.key === 'Tab') {
      const items = [...boxRef.current.querySelectorAll('button, input, select')].filter((el) => !el.disabled);
      const [first, last] = [items[0], items[items.length - 1]];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  const fileColumns = columns.filter((c) => !c.indicator).map((c) => c.name);
  const takenFor = (current) => [...fileColumns, ...indicators.filter((d) => d.id !== current?.id).map((d) => d.name)];
  const full = indicators.length >= MAX_INDICATORS;

  const save = (definition) => {
    const previous = indicators.find((d) => d.id === definition.id);
    let next = previous
      ? indicators.map((d) => (d.id === definition.id ? definition : d))
      : [...indicators, definition];
    if (previous && previous.name !== definition.name) {
      // los indicadores que se apoyaban en este siguen apuntando a él con su nombre nuevo
      const rename = (v) => (v === previous.name ? definition.name : v);
      next = next.map((d) => (d.id === definition.id ? d : sanitizeIndicator({
        ...d, source: rename(d.source), a: rename(d.a), b: rename(d.b),
        conditions: (d.conditions || []).map((c) => ({ ...c, source: rename(c.source) })),
      })));
    }
    onChange(next);
    setForm(null);
    setNotice(`«${definition.name}» quedó listo: búscalo en Eje X, Dividir por y filtros.`);
  };

  const remove = (d) => {
    const used = dependentsOf(indicators, d.name);
    if (used.length > 0) {
      setNotice(`No se puede quitar «${d.name}» porque lo usa ${used.map((n) => `«${n}»`).join(', ')}. Quita primero ese indicador.`);
      return;
    }
    onChange(indicators.filter((x) => x.id !== d.id));
    setNotice(`Se quitó «${d.name}».`);
  };

  const createFromTemplate = (created) => {
    onChange([...indicators, ...created].slice(0, MAX_INDICATORS));
    setForm(null);
    setNotice(`Se ${created.length === 1 ? 'creó' : 'crearon'} ${created.map((d) => `«${d.name}»`).join(' y ')}. Puedes editar sus cortes.`);
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#10263c]/45 flex items-center justify-center p-4" onMouseDown={onClose}>
      <div ref={boxRef} role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onKeyDown}
        onMouseDown={(e) => e.stopPropagation()}
        className="bg-white rounded-2xl shadow-xl border border-[#c9dceb] max-w-3xl w-full max-h-[92vh] flex flex-col">
        <header className="flex items-start justify-between gap-3 px-6 pt-5 pb-3 border-b border-[#e3edf6]">
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-bold text-[#10263c]">Indicadores</h2>
            <p className="mt-1 text-sm text-[#23415e]">
              Agrupa un número por cortes, combina dos columnas o calcula una razón, sin fórmulas. Son agrupaciones de tus datos, no diagnósticos.
            </p>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Cerrar" className={ICON_BTN}>
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </header>

        <div className="px-6 py-4 space-y-3 overflow-y-auto custom-scrollbar">
          {notice && <p role="status" className="text-[13px] text-[#1d5b90] break-words">{notice}</p>}
          {error && <p role="alert" className="text-[13px] text-[#c62f45] break-words">{error}</p>}
          <section className={SECTION} aria-labelledby={`${titleId}-lista`}>
            <h3 id={`${titleId}-lista`} className={H3}>Tus indicadores ({indicators.length})</h3>
            <div className="mt-1">
              <IndicatorList indicators={indicators} status={status} sheetKey={sheetKey} sheetLabel={sheetLabel}
                onEdit={(d) => { setNotice(''); setForm({ kind: 'edit', initial: d, type: d.type }); }} onRemove={remove} />
            </div>
            {unsaved > 0 && (
              <p className="mt-2 text-[12px] text-[#7a4300]">
                {unsaved === 1 ? '1 indicador usa' : `${unsaved} indicadores usan`} una columna con datos personales que habilitaste: no se guarda en este navegador.
              </p>
            )}
          </section>

          {form?.kind === 'edit' && (
            <Editor key={form.initial?.id || form.type} initial={form.initial} type={form.type} columns={columns}
              takenNames={takenFor(form.initial)} onSave={save} onCancel={() => setForm(null)} />
          )}
          {form?.kind === 'template' && (
            <TemplateForm key={form.template.id} template={form.template} columns={columns} takenNames={takenFor(null)}
              onCreate={createFromTemplate} onCancel={() => setForm(null)} />
          )}

          {!form && (
            <section className={SECTION} aria-labelledby={`${titleId}-crear`}>
              <h3 id={`${titleId}-crear`} className={H3}>Crear un indicador</h3>
              <p className="mt-0.5 text-xs text-[#56748d]">Usa las columnas de {sheetLabel}. Servirá también en las demás hojas que tengan esas mismas columnas.</p>
              {full ? (
                <p role="status" className="mt-2 text-xs text-[#7a4300]">Llegaste al máximo de {MAX_INDICATORS} indicadores. Quita uno para crear otro.</p>
              ) : (
                <>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button type="button" className={GHOST} onClick={() => { setNotice(''); setForm({ kind: 'edit', initial: null, type: 'threshold' }); }}>
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Grupos por umbral
                    </button>
                    <button type="button" className={GHOST} onClick={() => { setNotice(''); setForm({ kind: 'edit', initial: null, type: 'combine' }); }}>
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Combinar dos columnas
                    </button>
                    <button type="button" className={GHOST} onClick={() => { setNotice(''); setForm({ kind: 'edit', initial: null, type: 'ratio' }); }}>
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Razón entre dos columnas
                    </button>
                  </div>
                  <button type="button" aria-expanded={showTemplates} className="mt-3 text-[12.5px] font-medium text-[#1d5b90] underline underline-offset-2"
                    onClick={() => setShowTemplates((v) => !v)}>
                    {showTemplates ? 'Ocultar plantillas sugeridas' : 'Ver plantillas sugeridas'}
                  </button>
                  {showTemplates && (
                    <ul className="mt-2 space-y-2">
                      {INDICATOR_TEMPLATES.map((t) => (
                        <li key={t.id} className="flex items-start justify-between gap-3 text-[13px]">
                          <span className="min-w-0 break-words"><strong className="text-[#10263c]">{t.title}.</strong> <span className="text-[#23415e]">{t.summary}</span></span>
                          <button type="button" className={`${GHOST} shrink-0`} onClick={() => { setNotice(''); setForm({ kind: 'template', template: t }); }}>Usar plantilla</button>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </section>
          )}
        </div>

        <footer className="px-6 py-4 border-t border-[#e3edf6] flex justify-end">
          <button type="button" onClick={onClose} className={PRIMARY}>Listo</button>
        </footer>
      </div>
    </div>
  );
}
