import { useCallback, useEffect, useState } from 'react';
import { fetchHiddenColumns } from '../services/excelApi';
import { countIdentityEnabled, removedNotice } from './hiddenColumns';

const EMPTY = { fileId: null, sheets: null, error: '', notice: '' };

/**
 * v6 · Columnas ocultas por defecto del archivo cargado y sus interruptores.
 * El estado vive en el servidor (sesión en memoria del archivo); aquí solo se
 * refleja. No se guarda nada en el navegador.
 *
 * onChange(sheets) ajusta las listas del Paso 2 y devuelve los nombres de las
 * columnas que salieron de la selección.
 */
export function useHiddenColumns({ fileId, onChange }) {
  const [state, setState] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  // Lo guardado solo vale para el archivo actual
  const current = state.fileId === fileId ? state : EMPTY;

  useEffect(() => {
    if (!fileId) return undefined;
    let alive = true;
    fetchHiddenColumns(fileId)
      .then((r) => {
        if (alive) setState({ fileId, sheets: r.sheets, error: '', notice: '' });
      })
      .catch(() => {
        // Sin este detalle el aviso muestra la lista simple de la carga
      });
    return () => {
      alive = false;
    };
  }, [fileId]);

  /** changes: [{ column_id, visible }] · confirmIdentity: el usuario aceptó la confirmación reforzada */
  const applyChanges = useCallback(
    async (changes, confirmIdentity = false) => {
      if (!fileId || !changes.length) return;
      setBusy(true);
      try {
        const r = await fetchHiddenColumns(fileId, changes, confirmIdentity);
        const notice = removedNotice(onChange?.(r.sheets) || []);
        setState({ fileId, sheets: r.sheets, error: '', notice });
      } catch (e) {
        setState((prev) =>
          prev.fileId === fileId
            ? { ...prev, notice: '', error: e?.message || 'No se pudo aplicar el cambio. Inténtalo de nuevo.' }
            : prev
        );
      } finally {
        setBusy(false);
      }
    },
    [fileId, onChange]
  );

  return {
    sheets: current.sheets,
    error: current.error,
    notice: current.notice,
    busy,
    identityVisible: countIdentityEnabled(current.sheets || []),
    applyChanges,
  };
}
