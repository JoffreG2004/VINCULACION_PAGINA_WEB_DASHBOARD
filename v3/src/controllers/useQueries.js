import { useEffect, useState } from 'react';
import { fetchQuery } from '../services/excelApi';

const NONE = [];

/**
 * v7 · Varias consultas a la vez (detalle de una celda, matrices comparadas,
 * rangos de salud). Se repiten solas cuando cambia algo y cancelan las anteriores.
 * Devuelve { results: [{ data } | { error } | undefined], loading }.
 */
export function useQueries(payloads) {
  const key = payloads.length ? JSON.stringify(payloads) : '';
  const [state, setState] = useState({ key: '', results: NONE });

  useEffect(() => {
    if (!key) return undefined;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      const results = await Promise.all(JSON.parse(key).map((p) => fetchQuery(p, ctrl.signal)
        .then((data) => ({ data }))
        .catch((e) => ({ error: e?.message || 'No se pudo calcular.' }))));
      if (!ctrl.signal.aborted) setState({ key, results });
    }, 220);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [key]);

  // solo se entrega lo que corresponde a lo pedido ahora: nunca números de la consulta anterior
  const current = key !== '' && state.key === key;
  return { results: current ? state.results : NONE, loading: key !== '' && !current };
}
