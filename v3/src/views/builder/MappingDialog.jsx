import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AlertCircle, Check, CheckCircle2, Loader2, X } from 'lucide-react';
import { ROLES } from '../../config/healthRanges';
import { columnWarning, fitsRole, normTitle, sheetProblems, suggestMapping } from '../../controllers/columnMapping';
import { smallCls } from './fields';

/**
 * v7 · Mapear columnas: en cada hoja, qué columna es la edad, la presión, la
 * glicemia… Sirve para cualquier Excel: la app sugiere por el título y por lo
 * confirmado en archivos anteriores, y nada se usa hasta que el usuario confirma.
 *
 * groups: [{ sheet, summary, columns }] (todas las columnas visibles de las hojas en uso).
 * mapping: lo ya confirmado · onApply(mapping) puede ser asíncrono; si falla, lanza el motivo.
 */

const FROM_TEXT = { known: 'Reconocida de otro Excel', title: 'Sugerida por el título', user: 'Elegida por ti' };

export function MappingDialog({ groups, mapping = {}, learned = {}, onApply, onClose }) {
  const uid = useId();
  const boxRef = useRef(null);
  const closeRef = useRef(null);
  const [initial] = useState(() => {
    const suggested = suggestMapping(groups, learned);
    const rows = {};
    const from = {};
    groups.forEach(({ sheet }) => {
      // una hoja ya confirmada se respeta tal cual; las nuevas llegan con su sugerencia
      const done = mapping[sheet];
      rows[sheet] = { ...(done || suggested.mapping[sheet] || {}) };
      from[sheet] = done ? Object.fromEntries(Object.keys(done).map((k) => [k, 'user'])) : suggested.from[sheet] || {};
    });
    return { rows, from };
  });
  const [rows, setRows] = useState(initial.rows);
  const [from, setFrom] = useState(initial.from);
  const [active, setActive] = useState(groups[0]?.sheet || '');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const previous = document.activeElement;
    closeRef.current?.focus();
    return () => previous?.focus?.();
  }, []);

  const problems = useMemo(
    () => Object.fromEntries(groups.map((g) => [g.sheet, sheetProblems(rows[g.sheet], g.columns)])),
    [groups, rows]
  );
  const blocked = groups.find((g) => problems[g.sheet].some((p) => p.block));
  const filled = (sheet) => Object.values(rows[sheet] || {}).filter(Boolean).length;
  const total = groups.reduce((a, g) => a + filled(g.sheet), 0);
  const group = groups.find((g) => g.sheet === active) || groups[0];
  const byName = Object.fromEntries((group?.columns || []).map((c) => [c.name, c]));

  const choose = (role, title) => {
    const others = [];
    const nextRows = { ...rows, [active]: { ...rows[active], [role.key]: title } };
    const nextFrom = { ...from, [active]: { ...from[active], [role.key]: 'user' } };
    if (title) {
      // el mismo título en otra hoja sin asignar es la misma columna: se completa y se avisa
      groups.forEach((g) => {
        if (g.sheet === active || rows[g.sheet]?.[role.key]) return;
        const same = g.columns.find((c) => normTitle(c.name) === normTitle(title) && fitsRole(c, role));
        if (!same || Object.values(rows[g.sheet] || {}).includes(same.name)) return;
        nextRows[g.sheet] = { ...rows[g.sheet], [role.key]: same.name };
        nextFrom[g.sheet] = { ...from[g.sheet], [role.key]: 'user' };
        others.push(g.sheet);
      });
    }
    setRows(nextRows);
    setFrom(nextFrom);
    setNotice(others.length ? `También se puso como ${role.name} en: ${others.join(', ')} (tienen el mismo título).` : '');
  };

  const confirm = async () => {
    if (blocked || saving) return;
    setSaving(true);
    setError('');
    try {
      await onApply(Object.fromEntries(Object.entries(rows).map(([sheet, row]) => [
        sheet, Object.fromEntries(Object.entries(row).filter(([, title]) => title)),
      ])));
    } catch (e) {
      setError(e?.message || 'No se pudo guardar el mapeo.');
      setSaving(false);
    }
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onClose();
    } else if (e.key === 'Tab') {
      const items = [...boxRef.current.querySelectorAll('button, select')].filter((el) => !el.disabled);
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

  return (
    <div className="fixed inset-0 z-50 bg-[#10263c]/45 flex items-center justify-center p-4" onMouseDown={onClose}>
      <div ref={boxRef} role="dialog" aria-modal="true" aria-labelledby={`${uid}-t`} onKeyDown={onKeyDown}
        onMouseDown={(e) => e.stopPropagation()}
        className="bg-white rounded-2xl shadow-xl border border-[#c9dceb] max-w-4xl w-full max-h-[92vh] flex flex-col">
        <header className="flex items-start justify-between gap-3 px-6 pt-5 pb-3 border-b border-[#e3edf6]">
          <div className="min-w-0">
            <h2 id={`${uid}-t`} className="text-base font-bold text-[#10263c]">Mapear columnas</h2>
            <p className="mt-1 text-sm text-[#23415e]">
              Cada Excel pone títulos distintos. Revisa qué columna es cada dato; lo que no tengas déjalo en «No está».
            </p>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Cerrar"
            className="w-8 h-8 shrink-0 rounded-lg border border-[#c9dceb] text-[#1d5b90] hover:bg-[#f4f8fc] flex items-center justify-center">
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </header>

        <div className="flex-1 min-h-0 flex flex-col sm:flex-row overflow-hidden">
          <nav aria-label="Hojas del archivo" className="sm:w-60 shrink-0 max-h-36 sm:max-h-none overflow-y-auto custom-scrollbar border-b sm:border-b-0 sm:border-r border-[#e3edf6] p-3 space-y-1">
            {groups.map((g) => {
              const on = g.sheet === group?.sheet;
              const bad = problems[g.sheet].some((p) => p.block);
              return (
                <button key={g.sheet} type="button" aria-current={on ? 'true' : undefined} onClick={() => { setActive(g.sheet); setNotice(''); }}
                  className={`w-full text-left rounded-lg px-3 py-2 text-[13px] border-l-4 ${on ? 'bg-[#e6f0fa] border-[#1d5b90] text-[#1d5b90]' : 'border-transparent text-[#23415e] hover:bg-[#f4f8fc]'}`}>
                  <span className="block font-medium break-words">{g.sheet}</span>
                  <span className={`flex items-center gap-1 text-[11.5px] ${bad ? 'text-[#c62f45]' : 'text-[#56748d]'}`}>
                    {bad ? <AlertCircle className="w-3 h-3" aria-hidden="true" /> : filled(g.sheet) > 0 && <CheckCircle2 className="w-3 h-3" aria-hidden="true" />}
                    {bad ? 'Hay algo por corregir' : `${filled(g.sheet)} ${filled(g.sheet) === 1 ? 'dato' : 'datos'}`}{g.summary ? ' · resumen' : ''}
                  </span>
                </button>
              );
            })}
          </nav>

          <div className="flex-1 min-w-0 overflow-y-auto custom-scrollbar px-5 py-4">
            <h3 className="text-sm font-bold text-[#10263c] break-words">Hoja «{group?.sheet}»</h3>
            {group?.summary && (
              <p className="mt-0.5 text-xs text-[#7a4300]">Parece un resumen de las otras hojas: no se junta con ellas para no contar dos veces.</p>
            )}
            <div className="mt-3 grid gap-x-4 gap-y-3 sm:grid-cols-2">
              {ROLES.map((role) => {
                const value = rows[active]?.[role.key] || '';
                const options = (group?.columns || []).filter((c) => fitsRole(c, role));
                const warning = value ? columnWarning(byName[value], role.key) : '';
                const id = `${uid}-${role.key}`;
                return (
                  <div key={role.key} className="min-w-0">
                    <label htmlFor={id} className="flex items-baseline justify-between gap-2 text-[12.5px] font-semibold text-[#10263c]">
                      {role.name} <span className="text-[11px] font-normal text-[#56748d]">{role.hint}</span>
                    </label>
                    <select id={id} className={`${smallCls} mt-1 ${value ? 'border-[#1d5b90] bg-[#f4f9fe]' : ''}`} value={value}
                      aria-describedby={`${id}-d`} onChange={(e) => choose(role, e.target.value)}>
                      <option value="">No está</option>
                      {options.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
                    </select>
                    <p id={`${id}-d`} className={`mt-0.5 text-[11px] break-words ${warning ? 'text-[#7a4300]' : 'text-[#56748d]'}`}>
                      {warning || (value ? FROM_TEXT[from[active]?.[role.key]] || '' : options.length ? '' : `Esta hoja no tiene columnas de ${role.kind === 'numeric' ? 'números' : 'texto'} para elegir.`)}
                    </p>
                  </div>
                );
              })}
            </div>
            {(problems[active] || []).map((p) => (
              <p key={p.text} role={p.block ? 'alert' : 'status'} className={`mt-3 flex items-start gap-2 text-[12.5px] break-words ${p.block ? 'text-[#c62f45]' : 'text-[#7a4300]'}`}>
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" /> {p.text}
              </p>
            ))}
            {notice && <p role="status" className="mt-3 text-[12.5px] text-[#1d5b90] break-words">{notice}</p>}
            <p className="mt-3 text-[11.5px] text-[#56748d]">
              ¿Falta una columna? Puede estar oculta por tener datos personales: habilítala en «Cambiar columnas».
              En este navegador solo se recuerdan los títulos que confirmes, para reconocerlos en el próximo Excel.
            </p>
          </div>
        </div>

        <footer className="px-6 py-4 border-t border-[#e3edf6] flex flex-wrap items-center justify-between gap-2.5">
          <p role="status" className="text-xs text-[#56748d] min-w-0 break-words">
            {error ? <span role="alert" className="text-[#c62f45]">{error}</span>
              : blocked ? `Corrige la hoja «${blocked.sheet}» para continuar.`
                : total === 0 ? 'No se reconoció ninguna columna: elígelas tú.' : `${total} columnas en ${groups.length} ${groups.length === 1 ? 'hoja' : 'hojas'}`}
          </p>
          <div className="flex flex-wrap gap-2.5">
            <button type="button" onClick={onClose}
              className="bg-white border border-[#c9dceb] text-[#1d5b90] hover:bg-[#f4f8fc] px-4 py-2.5 rounded-lg font-medium text-sm transition-colors">Cancelar</button>
            <button type="button" aria-disabled={!!blocked || saving} onClick={confirm}
              className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg font-medium text-sm transition-colors ${
                blocked || saving ? 'bg-[#d8e7f3] text-[#56748d] cursor-not-allowed' : 'bg-[#1d5b90] hover:bg-[#123b61] text-white'}`}>
              {saving ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Check className="w-4 h-4" aria-hidden="true" />}
              Confirmar columnas
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
