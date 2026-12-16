import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchUnion } from '../services/excelApi';
import { UNION_SHEET, defaultUnionSheets, matchColumns, toUnionVariables } from './columnMatching';

const NO_SHEETS = [];

/**
 * v6 · Unir hojas de un mismo Excel para graficarlas juntas.
 *
 * Pide al servidor las hojas con sus columnas elegidas, decide con reglas
 * visibles qué columnas son la misma (ver columnMatching) y pide las columnas
 * unidas ya validadas. El resultado se ofrece al constructor de gráficos como
 * una hoja más («Varias hojas»), con el campo extra «Hoja».
 *
 * Nada se guarda: vive mientras dure el análisis.
 */
export function useSheetUnion({ fileId, groupedSelected, mapped = NO_SHEETS }) {
  // Hojas con columnas elegidas: lo que se le pide al servidor
  const selection = useMemo(
    () => (groupedSelected || []).map((g) => ({ sheet_name: g.sheet, columns: g.columns.map((c) => c.name) })),
    [groupedSelected]
  );
  const selectionKey = JSON.stringify(selection);

  const [info, setInfo] = useState({ key: '', sheets: NO_SHEETS });
  const [chosenByUser, setChosenByUser] = useState(null); // null: las hojas por defecto
  const [ownManual, setManual] = useState([]);
  // v7 · las columnas mapeadas van primero, con su nombre común; lo hecho a mano no puede repetirlas
  const manual = useMemo(() => {
    if (mapped.length === 0) return ownManual;
    const names = new Set(mapped.map((m) => m.name));
    const used = new Set(mapped.flatMap((m) => Object.entries(m.columns).map((e) => JSON.stringify(e))));
    return [...mapped, ...ownManual.filter((m) => !names.has(m.name)
      && !Object.entries(m.columns).some((e) => used.has(JSON.stringify(e))))];
  }, [mapped, ownManual]);
  const [union, setUnion] = useState({ key: '', columns: [], problems: [], rows: 0, definition: null });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!fileId || selection.length < 2) return undefined;
    const ctrl = new AbortController();
    fetchUnion(fileId, selection, [], ctrl.signal)
      .then((r) => setInfo({ key: selectionKey, sheets: r.sheets }))
      .catch(() => { if (!ctrl.signal.aborted) setInfo((prev) => ({ ...prev, key: selectionKey })); });
    return () => ctrl.abort();
  }, [fileId, selectionKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Mientras se vuelve a consultar (cambiaron las columnas elegidas) se conservan las
  // hojas anteriores: así el gráfico de hojas unidas en curso no se pierde.
  const sheets = selection.length < 2 ? NO_SHEETS : info.sheets;
  const chosen = useMemo(() => {
    const names = new Set(sheets.map((s) => s.sheet_name));
    return chosenByUser ? chosenByUser.filter((n) => names.has(n)) : defaultUnionSheets(sheets);
  }, [sheets, chosenByUser]);
  const match = useMemo(
    () => matchColumns(sheets.filter((s) => chosen.includes(s.sheet_name)), manual),
    [sheets, chosen, manual]
  );
  const definition = useMemo(
    () => ({ sheets: chosen, variables: toUnionVariables(match.variables) }),
    [chosen, match]
  );
  const definitionKey = JSON.stringify(definition);

  useEffect(() => {
    if (!fileId || chosen.length < 2) return undefined;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const wanted = selection.filter((s) => chosen.includes(s.sheet_name));
        const r = await fetchUnion(fileId, wanted, definition.variables, ctrl.signal);
        setUnion({ key: definitionKey, columns: r.columns, problems: r.problems, rows: r.rows, definition });
        setError('');
      } catch (e) {
        if (e.name !== 'AbortError') setError(e.message || 'No se pudieron unir las hojas.');
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [fileId, definitionKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // La «hoja» unida que ve el constructor. Mientras se recalcula se conserva la anterior.
  const group = useMemo(
    () => (chosen.length >= 2 && union.columns.length > 0 ? { sheet: UNION_SHEET, columns: union.columns } : null),
    [chosen.length, union.columns]
  );

  const toggleSheet = useCallback(
    (name) => setChosenByUser((prev) => {
      const base = prev || chosen;
      return base.includes(name) ? base.filter((n) => n !== name) : [...base, name];
    }),
    [chosen]
  );
  const acceptSuggestion = useCallback(
    (suggestion) => setManual((prev) => [...prev, { name: suggestion.name, columns: suggestion.columns, suggested: true }]),
    []
  );
  const addManual = useCallback((variable) => setManual((prev) => [...prev, variable]), []);
  const removeManual = useCallback((name) => setManual((prev) => prev.filter((m) => m.name !== name)), []);
  /** Vuelve a una unión ya usada (por ejemplo, al editar un gráfico guardado). */
  const applyDefinition = useCallback((def) => {
    setChosenByUser(def.sheets || []);
    setManual((def.variables || []).map((v) => ({ name: v.name, columns: v.columns })));
  }, []);

  return {
    available: sheets.length >= 2,
    // v7 · ¿ya se conocen las hojas con las columnas elegidas ahora?
    upToDate: selection.length < 2 || info.key === selectionKey,
    sheets,
    chosen,
    match,
    manual,
    definition,
    applied: union.definition, // la unión ya validada por el servidor (la que usan los gráficos)
    ready: union.key === definitionKey,
    group,
    rows: union.rows,
    problems: union.problems,
    error,
    loading,
    toggleSheet,
    acceptSuggestion,
    addManual,
    removeManual,
    applyDefinition,
  };
}
