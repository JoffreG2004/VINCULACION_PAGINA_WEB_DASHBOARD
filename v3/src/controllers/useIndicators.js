import { useEffect, useMemo, useState } from 'react';
import { fetchIndicators } from '../services/excelApi';
import { UNION_SHEET } from './columnMatching';

const EMPTY = { key: '', sheets: {}, union: [], status: {} };

/**
 * v6 · Pregunta al servidor en qué hojas (y en la unión de hojas) se puede usar
 * cada indicador y cómo queda como columna para el constructor de gráficos.
 *
 * indicators: definiciones del análisis (ver controllers/indicators.js).
 * union: la unión ya validada ({ sheets, variables }) o null.
 * Devuelve columns: { [hoja | UNION_SHEET]: [columnas] } y status por indicador.
 */
export function useIndicators({ fileId, groupedSelected, union, indicators }) {
  const body = useMemo(() => ({
    indicators,
    sheets: (groupedSelected || []).map((g) => ({ sheet_name: g.sheet, columns: g.columns.map((c) => c.name) })),
    union_sheets: union?.sheets || [],
    variables: union?.variables || [],
  }), [groupedSelected, union, indicators]);
  const key = indicators.length > 0 && fileId ? JSON.stringify([fileId, body]) : '';
  const [state, setState] = useState(EMPTY);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!key) return undefined;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const r = await fetchIndicators(fileId, body, ctrl.signal);
        setState({ key, sheets: r.sheets || {}, union: r.union || [], status: r.status || {} });
        setError('');
      } catch (e) {
        if (e.name !== 'AbortError') setError(e.message || 'No se pudieron calcular los indicadores.');
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Mientras se recalcula se conservan las columnas anteriores; sin indicadores no hay ninguna
  const current = key ? state : EMPTY;
  const columns = useMemo(
    () => ({ ...current.sheets, [UNION_SHEET]: current.union }),
    [current.sheets, current.union]
  );
  return { columns, status: current.status, ready: state.key === key, error: key ? error : '' };
}
