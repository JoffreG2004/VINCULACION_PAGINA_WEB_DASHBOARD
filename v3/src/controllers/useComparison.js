import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchCompare, fetchCompareSources, reportSessionExpired } from '../services/excelApi';
import { matchColumns } from './columnMatching';
import {
  activeRepeated, compareRequest, configProblem, defaultSources, dropMissingSources, excludeSheet,
  friendlyText, matchingSheets, needsMeasuredColumn, resolveColumns, sheetRows, sourceProblems, sourcesRequest,
} from './comparison';
import {
  bindSources, comparisonColumns, pendingPlan, protectedBySource, recognizedAnalyses, removeSource, unavailableSources,
  usesProtectedColumn,
} from './savedComparison';

/**
 * v6 · Estado de la pestaña «Comparación»: fuentes, hojas, qué columna de cada
 * hoja se compara y con qué medida. Los valores los calcula el servidor; aquí
 * solo se arma el pedido (con espera corta y cancelación del anterior).
 *
 * analyses: análisis que pueden ser fuente (ver eligibleAnalyses).
 * tabs / selections: pestañas abiertas y lo que informa cada análisis; con ellos
 *   se explica por qué una fuente guardada hoy no se puede usar.
 * saved: cómo estaba armada la comparación (lo guardado en el navegador), o null.
 * onChange(config, usesProtected): avisa cómo queda armada, para guardarla
 *   (config es null mientras el usuario no haya armado nada). Solo configuración:
 *   nunca filas ni resultados.
 */

const NO_CHOICE = { name: '', overrides: {} };
const WAIT_MS = 220;

export function useComparison(allAnalyses, { tabs = [], selections = {}, saved = null, onChange } = {}) {
  const [sourceIds, setSourceIds] = useState(() => saved?.sources || defaultSources(allAnalyses));
  // Cada fuente se reconoce por su archivo: un análisis con otro archivo no ocupa
  // el lugar de una fuente guardada que todavía no volvió. Se ajusta durante el render.
  const [binding, setBinding] = useState(() => ({ files: saved?.files || {}, bound: [] }));
  const nextBinding = bindSources(binding, sourceIds, allAnalyses);
  if (nextBinding !== binding) setBinding(nextBinding);
  const analyses = useMemo(
    () => recognizedAnalyses(allAnalyses, sourceIds, nextBinding),
    [allAnalyses, sourceIds, nextBinding]
  );
  const files = nextBinding.files;
  const [sheetChoice, setSheetChoice] = useState(() => saved?.sheets || {});
  const [accepted, setAccepted] = useState(() => saved?.accepted || []); // asociaciones que el usuario aceptó
  const [x, setX] = useState(() => saved?.x || NO_CHOICE);               // variable a comparar
  const [y, setY] = useState(() => saved?.y || NO_CHOICE);               // columna numérica a medir
  const [measure, setMeasure] = useState(() => saved?.measure || 'count');
  const [chart, setChart] = useState(() => saved?.chart || 'bar');
  const [pristine, setPristine] = useState(!saved);  // el usuario todavía no armó nada
  const [lost, setLost] = useState([]);             // nombres de fuentes que dejaron de existir
  const [expiredFiles, setExpiredFiles] = useState({});
  const [described, setDescribed] = useState({ key: '', data: null, error: '' });
  const [compared, setCompared] = useState({ key: '', data: null, error: '' });
  const [attempt, setAttempt] = useState(0);

  // Cómo está armada la comparación: es lo único que se guarda en el navegador
  const config = useMemo(
    () => ({ sources: sourceIds, files, sheets: sheetChoice, x, y, accepted, measure, chart }),
    [sourceIds, files, sheetChoice, x, y, accepted, measure, chart]
  );
  const load = (next) => {
    setSourceIds(next.sources);
    setSheetChoice(next.sheets);
    setAccepted(next.accepted);
    setX(next.x);
    setY(next.y);
  };

  // Si se cierra un análisis que era fuente, sale de la comparación y se avisa;
  // las demás fuentes siguen. Se ajusta al cambiar la lista, durante el render.
  // Una fuente guardada que todavía no volvió (tras recargar) no sale: se muestra con su motivo.
  const [seen, setSeen] = useState(analyses);
  if (analyses !== seen) {
    setSeen(analyses);
    const { kept, removed } = dropMissingSources(sourceIds, analyses, seen);
    if (removed.length > 0) {
      // De un análisis que se cerró no queda nada suyo; de uno que sigue abierto se conservan sus hojas
      const closed = removed.filter((id) => !tabs.some((t) => t.id === id));
      load({ ...closed.reduce((cfg, id) => removeSource(cfg, id), config), sources: kept });
      setLost((prev) => [...prev, ...removed.map((id) => seen.find((a) => a.id === id)?.label || 'Un análisis')]);
    }
  }

  // Fuentes guardadas que hoy no pueden entrar (ya no están abiertas, sin archivo o sin columnas)
  const unavailable = useMemo(
    () => unavailableSources(sourceIds, analyses, tabs, selections, files),
    [sourceIds, analyses, tabs, selections, files]
  );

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
        const body = JSON.parse(describeKey);
        const data = await fetchCompareSources(body, ctrl.signal);
        // Si la sesión de una fuente ya no existe, su pestaña enciende su aviso
        (data?.sources || []).filter((s) => s.active === false)
          .forEach((s) => reportSessionExpired(body.find((b) => b.id === s.id)?.file_id));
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

  // Si una fuente guardada no puede entrar: con dos o más disponibles se calcula
  // con ellas y se avisa cuál falta; con menos se explica qué hacer. Mientras una
  // se está recuperando se espera, para no mostrar un resultado a medias.
  const ready = analyses.filter((a) => sourceIds.includes(a.id)).length;
  const pending = pendingPlan(unavailable, ready);
  const problem = pending.problem || configProblem({ analyses, sourceIds, problems, rows, xColumns, yColumns, measure });
  const partialNotice = problem ? '' : pending.notice;

  // Una comparación que usa columnas ocultas por defecto (habilitadas) no se guarda
  const usesProtected = useMemo(
    () => usesProtectedColumn(comparisonColumns(config, xColumns, yColumns), protectedBySource(selections)),
    [config, xColumns, yColumns, selections]
  );
  useEffect(() => {
    onChange?.(pristine ? null : config, usesProtected);
  }, [onChange, pristine, config, usesProtected]);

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
          reportSessionExpired(fileId); // su pestaña enciende su aviso de sesión expirada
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
    setPristine(false);
    setLost([]);
    setSourceIds((prev) => (prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id]));
  }, []);
  const toggleSheet = useCallback((key, included) => {
    setPristine(false);
    setSheetChoice((prev) => ({ ...prev, [key]: included }));
  }, []);
  const excludeRepeated = useCallback((sourceId, sheet) => {
    setPristine(false);
    setSheetChoice((prev) => excludeSheet(prev, sourceId, sheet));
  }, []);
  const dismissLost = useCallback(() => setLost([]), []);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  // Elegir una variable deja a la vista, hoja por hoja, la columna que entra
  const pickX = useCallback((name) => {
    setPristine(false);
    setX({ name, overrides: {} });
  }, []);
  const pickY = useCallback((name) => {
    setPristine(false);
    setY({ name, overrides: {} });
  }, []);
  const setXColumn = useCallback((key, column) => {
    setPristine(false);
    setX((prev) => ({ ...prev, overrides: { ...prev.overrides, [key]: column } }));
  }, []);
  const setYColumn = useCallback((key, column) => {
    setPristine(false);
    setY((prev) => ({ ...prev, overrides: { ...prev.overrides, [key]: column } }));
  }, []);

  // Aceptar una sugerencia: esas columnas pasan a ser la misma variable
  const acceptSuggestion = useCallback((suggestion) => {
    setPristine(false);
    setAccepted((prev) => [...prev.filter((a) => a.name !== suggestion.name), { name: suggestion.name, columns: suggestion.columns }]);
    // Si aún no hay variable elegida, queda elegida esta (se ve en la tabla de la sección 2)
    setX((prev) => (prev.name || Object.keys(prev.overrides).length > 0 ? prev : { name: suggestion.name, overrides: {} }));
  }, []);
  const undoAccepted = useCallback((name) => {
    setPristine(false);
    setAccepted((prev) => prev.filter((a) => a.name !== name));
    setX((prev) => (prev.name === name ? NO_CHOICE : prev));
    setY((prev) => (prev.name === name ? NO_CHOICE : prev));
  }, []);
  const pickMeasure = useCallback((value) => {
    setPristine(false);
    setMeasure(value);
  }, []);
  const pickChart = useCallback((value) => {
    setPristine(false);
    setChart(value);
  }, []);

  // «Quitar de la comparación» en una fuente que hoy no puede entrar. Si su análisis
  // ya no está abierto se va también lo que era solo suyo; el resto se conserva.
  const removeUnavailable = (id) => {
    setPristine(false);
    const keepsItsSheets = tabs.some((t) => t.id === id) && unavailable.find((u) => u.id === id)?.kind !== 'other-file';
    load(keepsItsSheets ? { ...config, sources: sourceIds.filter((s) => s !== id) } : removeSource(config, id));
  };

  // «Borrar comparación guardada»: todo vuelve a como se abre por primera vez
  // (y, al no quedar nada armado, se borra lo guardado en el navegador).
  const reset = () => {
    load({ sources: defaultSources(analyses), sheets: {}, accepted: [], x: NO_CHOICE, y: NO_CHOICE });
    setMeasure('count');
    setChart('bar');
    setLost([]);
    setPristine(true);
  };

  return {
    analyses, sourceIds, problems, rows, includedRows, repeated, lost, unavailable,
    armed: !pristine, usesProtected, removeUnavailable, reset,
    sourcesLoading, sourcesError,
    variables: matching.variables, suggestions: matching.suggestions, conflicts: matching.conflicts, accepted,
    x, y, xColumns, yColumns, measure, withY, problem, partialNotice,
    result, resultError, resultLoading, chart: chartShown,
    toggleSource, toggleSheet, excludeRepeated, dismissLost, retry,
    pickX, pickY, setXColumn, setYColumn, acceptSuggestion, undoAccepted, setMeasure: pickMeasure, setChart: pickChart,
  };
}
