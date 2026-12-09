import { useCallback, useEffect, useState } from 'react';
import { fetchQuery, fetchUnion } from '../services/excelApi';
import { chartSubtitle, isUnion } from './columnMatching';
import { describeFilters, toPayload } from './useChartBuilder';
import { chartRecord, restoreProblem, usesProtectedColumn } from './savedBoards';

/** Arma un gráfico del tablero a partir de su configuración guardada y su resultado recalculado. */
function boardItem(record, groups, result, unionColumns = null) {
  const cfg = record.config;
  const columns = unionColumns || (groups.find((g) => g.sheet === cfg.sheet_name) || { columns: [] }).columns;
  const byName = Object.fromEntries(columns.map((c) => [c.name, c]));
  // los indicadores que usa el gráfico también cuentan como columnas (para describir sus filtros y su orden)
  (cfg.indicators || []).forEach((d) => {
    if (!byName[d.name]) {
      byName[d.name] = d.type === 'ratio'
        ? { name: d.name, inferred_type: 'numeric' }
        : { name: d.name, inferred_type: 'categorical', values: [...(d.labels || []), ...(d.missing_label ? [d.missing_label] : [])] };
    }
  });
  const filters = describeFilters(cfg.filters, byName);
  return {
    id: record.id,
    config: { ...cfg, title: record.title, titleEdited: true, ideaTitle: false },
    result,
    title: record.title,
    subtitle: chartSubtitle(cfg, filters),
    seriesOrder: byName[cfg.series]?.values,
    labelOrder: byName[cfg.x]?.values,
  };
}

/** Columnas unidas de un gráfico de varias hojas (para sus filtros y colores); null si no aplica. */
async function unionColumnsOf(fileId, cfg, groups) {
  if (!isUnion(cfg)) return null;
  const sheets = cfg.union.sheets.map((name) => ({
    sheet_name: name,
    columns: (groups.find((g) => g.sheet === name) || { columns: [] }).columns.map((c) => c.name),
  }));
  return (await fetchUnion(fileId, sheets, cfg.union.variables)).columns;
}

/**
 * v6 · Conecta «Mi tablero» con lo guardado en el navegador.
 *
 * Al entrar al Dashboard recalcula los gráficos guardados con el archivo
 * cargado; los que no se pueden recuperar quedan en `problems` con su motivo.
 * Después avisa con onChange(registros) cada vez que el tablero cambia.
 *
 * protectedIds: columnas (hoja::columna) ocultas por defecto que están
 * habilitadas; los gráficos que las usan no se guardan.
 */
export function useSavedBoard({ fileId, builder, saved, protectedIds, onChange }) {
  // Lo guardado al entrar al Dashboard; después manda el tablero
  const [initial] = useState(() => saved || []);
  const [restoring, setRestoring] = useState(initial.length > 0);
  const [problems, setProblems] = useState([]);
  const { groups, board, restoreBoard, clearBoard } = builder;

  useEffect(() => {
    const records = initial;
    if (records.length === 0 || !fileId) return undefined;
    let alive = true;
    (async () => {
      const items = [];
      const failed = [];
      for (const record of records) {
        let reason = restoreProblem(record.config, groups);
        if (!reason) {
          try {
            const result = await fetchQuery(toPayload(fileId, record.config));
            if (result.empty || result.all_suppressed) reason = result.message || 'Con los datos de este archivo no hay registros para este gráfico.';
            else items.push(boardItem(record, groups, result, await unionColumnsOf(fileId, record.config, groups)));
          } catch (e) {
            reason = e?.message || 'No se pudo volver a calcular.';
          }
        }
        if (reason) failed.push({ id: record.id, title: record.title, reason, record });
        if (!alive) return;
      }
      restoreBoard(items);
      setProblems(failed);
      setRestoring(false);
    })();
    return () => {
      alive = false;
    };
  }, [fileId]); // eslint-disable-line react-hooks/exhaustive-deps

  const isUnsaved = useCallback(
    (item) => usesProtectedColumn(item.config, protectedIds),
    [protectedIds]
  );

  useEffect(() => {
    if (restoring) return;
    onChange?.([
      ...board.filter((item) => !isUnsaved(item)).map(chartRecord),
      ...problems.map((p) => p.record),
    ]);
  }, [board, problems, restoring, isUnsaved]); // eslint-disable-line react-hooks/exhaustive-deps

  const removeProblem = useCallback((id) => setProblems((prev) => prev.filter((p) => p.id !== id)), []);
  const clearAll = useCallback(() => {
    clearBoard();
    setProblems([]);
  }, [clearBoard]);

  return { restoring, problems, removeProblem, clearAll, isUnsaved };
}
