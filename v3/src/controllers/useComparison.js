import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchCompare, fetchCompareSources } from '../services/excelApi';
import { matchColumns } from './columnMatching';
import {
  activeRepeated, compareRequest, configProblem, defaultSources, dropMissingSources, excludeSheet,
  friendlyText, matchingSheets, needsMeasuredColumn, resolveColumns, sheetRows, sourceProblems, sourcesRequest,
} from './comparison';

/**
 * v6 · Estado de la pestaña «Comparación»: fuentes, hojas, qué columna de cada
 * hoja se compara y con qué medida. Vive solo en memoria: no se guarda nada en
 * el navegador. Los valores los calcula el servidor; aquí solo se arma el
 * pedido (con espera corta y cancelación del anterior).
 *
 * analyses: análisis que pueden ser fuente (ver eligibleAnalyses).
 */

const NO_CHOICE = { name: '', overrides: {} };
const WAIT_MS = 220;

export function useComparison(analyses) {
  const [sourceIds, setSourceIds] = useState(() => defaultSources(analyses));
  const [sheetChoice, setSheetChoice] = useState({});
  const [accepted, setAccepted] = useState([]);     // asociaciones que el usuario aceptó
  const [x, setX] = useState(NO_CHOICE);            // variable a comparar
  const [y, setY] = useState(NO_CHOICE);            // columna numérica a medir
  const [measure, setMeasure] = useState('count');
  const [chart, setChart] = useState('bar');
  const [lost, setLost] = useState([]);             // nombres de fuentes que dejaron de existir
  const [expiredFiles, setExpiredFiles] = useState({});
  const [described, setDescribed] = useState({ key: '', data: null, error: '' });
  const [compared, setCompared] = useState({ key: '', data: null, error: '' });
  const [attempt, setAttempt] = useState(0);

  // Si se cierra un análisis que era fuente, sale de la comparación y se avisa;
  // las demás fuentes siguen. Se ajusta al cambiar la lista, durante el render.
  const [seen, setSeen] = useState(analyses);
  if (analyses !== seen) {
    setSeen(analyses);
    const { kept, removed } = dropMissingSources(sourceIds, analyses);
    if (removed.length > 0) {
      setSourceIds(kept);
      setLost((prev) => [...prev, ...removed.map((id) => seen.find((a) => a.id === id)?.label || 'Un análisis')]);
    }
  }

  // --- 1 · Hojas y columnas de las fuentes elegidas ---
  const describeKey = useMemo(() => {
    const body = sourcesRequest(analyses, sourceIds);
    return body.length > 0 ? JSON.stringify(body) : '';
  }, [analyses, sourceIds]);

  useEffect(() => {
    if (!describeKey) return undefined;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const data = await fetchCompareSources(JSON.parse(describeKey), ctrl.signal);
        setDescribed({ key: describeKey, data, error: '' });
      } catch (e) {
        if (e.name === 'AbortError') return;
        setDescribed({ key: describeKey, data: null, error: e.message || 'No se pudieron leer las hojas de los análisis.' });
      }
    }, WAIT_MS);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [describeKey, attempt]);

  const sourcesReady = !!describeKey && described.key === describeKey && !described.error;
  const sourcesLoading = !!describeKey && described.key !== describeKey;
  const sourcesError = described.key === describeKey ? described.error : '';

  const problems = useMemo(
    () => sourceProblems(analyses, sourceIds, described.data, expiredFiles),
    [analyses, sourceIds, described.data, expiredFiles]
  );
  const rows = useMemo(
    () => sheetRows(analyses, sourceIds, described.data, sheetChoice),
    [analyses, sourceIds, described.data, sheetChoice]
  );
  const includedRows = useMemo(() => rows.filter((r) => r.included), [rows]);
  const repeated = useMemo(() => activeRepeated(described.data?.repeated, rows), [described.data, rows]);

  // --- 2 y 3 · Qué columna de cada hoja entra (nunca se empareja en silencio) ---
  const matching = useMemo(() => {
    const m = matchColumns(matchingSheets(rows), accepted);
    return { ...m, conflicts: m.conflicts.map((c) => ({ ...c, detail: friendlyText(c.detail, rows) })) };
  }, [rows, accepted]);
  const xColumns = useMemo(() => resolveColumns(x, matching.variables, rows), [x, matching.variables, rows]);
  const withY = needsMeasuredColumn(measure);
  const yColumns = useMemo(
    () => (withY ? resolveColumns(y, matching.variables, rows, { onlyNumeric: true }) : {}),
    [withY, y, matching.variables, rows]
  );

  const problem = configProblem({ analyses, sourceIds, problems, rows, xColumns, yColumns, measure });

  // --- Resultado ---
  const compareKey = useMemo(() => {
    if (!sourcesReady || problem) return '';
    return JSON.stringify(compareRequest({ analyses, sourceIds, rows, xColumns, yColumns, measure, xName: x.name, yName: y.name }));
  }, [sourcesReady, problem, analyses, sourceIds, rows, xColumns, yColumns, measure, x.name, y.name]);

  useEffect(() => {
    if (!compareKey) return undefined;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const body = JSON.parse(compareKey);
        const data = await fetchCompare(body, ctrl.signal);
        if (data?.expired) {
          const fileId = body.sources.find((s) => s.id === data.expired)?.file_id;
          setExpiredFiles((prev) => ({ ...prev, [data.expired]: fileId }));
        }
        setCompared({ key: compareKey, data, error: '' });
      } catch (e) {
        if (e.name === 'AbortError') return;
        setCompared({ key: compareKey, data: null, error: e.message || 'No se pudo calcular la comparación.' });
      }
    }, WAIT_MS);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [compareKey, attempt]);

  const current = !!compareKey && compared.key === compareKey;
  // Mientras llega el cálculo nuevo se sigue viendo el anterior (la página no salta)
  const result = compareKey ? compared.data : null;
  const resultError = current ? compared.error : '';
  const resultLoading = !!compareKey && !current;
  // Las líneas solo tienen sentido cuando el eje está ordenado
  const chartShown = result?.trend && chart === 'line' ? 'line' : 'bar';

  // --- Acciones ---
  const toggleSource = useCallback((id) => {
    setLost([]);
    setSourceIds((prev) => (prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id]));
  }, []);
  const toggleSheet = useCallback((key, included) => setSheetChoice((prev) => ({ ...prev, [key]: included })), []);
  const excludeRepeated = useCallback(
    (sourceId, sheet) => setSheetChoice((prev) => excludeSheet(prev, sourceId, sheet)),
    []
  );
  const dismissLost = useCallback(() => setLost([]), []);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  // Elegir una variable deja a la vista, hoja por hoja, la columna que entra
  const pickX = useCallback((name) => setX({ name, overrides: {} }), []);
  const pickY = useCallback((name) => setY({ name, overrides: {} }), []);
  const setXColumn = useCallback((key, column) => setX((prev) => ({ ...prev, overrides: { ...prev.overrides, [key]: column } })), []);
  const setYColumn = useCallback((key, column) => setY((prev) => ({ ...prev, overrides: { ...prev.overrides, [key]: column } })), []);

  // Aceptar una sugerencia: esas columnas pasan a ser la misma variable
  const acceptSuggestion = useCallback((suggestion) => {
    setAccepted((prev) => [...prev.filter((a) => a.name !== suggestion.name), { name: suggestion.name, columns: suggestion.columns }]);
    // Si aún no hay variable elegida, queda elegida esta (se ve en la tabla de la sección 2)
    setX((prev) => (prev.name || Object.keys(prev.overrides).length > 0 ? prev : { name: suggestion.name, overrides: {} }));
  }, []);
  const undoAccepted = useCallback((name) => {
    setAccepted((prev) => prev.filter((a) => a.name !== name));
    setX((prev) => (prev.name === name ? NO_CHOICE : prev));
    setY((prev) => (prev.name === name ? NO_CHOICE : prev));
  }, []);

  return {
    analyses, sourceIds, problems, rows, includedRows, repeated, lost,
    sourcesLoading, sourcesError,
    variables: matching.variables, suggestions: matching.suggestions, conflicts: matching.conflicts, accepted,
    x, y, xColumns, yColumns, measure, withY, problem,
    result, resultError, resultLoading, chart: chartShown,
    toggleSource, toggleSheet, excludeRepeated, dismissLost, retry,
    pickX, pickY, setXColumn, setYColumn, acceptSuggestion, undoAccepted, setMeasure, setChart,
  };
}
