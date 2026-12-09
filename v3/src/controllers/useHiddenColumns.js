import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchHiddenColumns } from '../services/excelApi';
import { removedNotice } from './hiddenColumns';

/**
 * v6 · Columnas ocultas por defecto del archivo cargado y su interruptor.
 * El estado vive en el servidor (sesión en memoria del archivo); aquí solo se
 * refleja. No se guarda nada en el navegador.
 *
 * onChange(sheets) ajusta las listas del Paso 2 y devuelve los nombres de las
 * columnas que salieron de la selección.
 */
export function useHiddenColumns({ fileId, onChange }) {
  const [sheets, setSheets] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const fileRef = useRef(fileId);

  useEffect(() => {
    fileRef.current = fileId;
    setSheets(null);
    setBusyId(null);
    setError('');
    setNotice('');
    if (!fileId) return;
    fetchHiddenColumns(fileId)
      .then((r) => {
        if (fileRef.current === fileId) setSheets(r.sheets);
      })
      .catch(() => {
        // Sin este detalle el aviso muestra la lista simple de la carga
      });
  }, [fileId]);

  const setVisible = useCallback(
    async (columnId, visible) => {
      if (!fileId) return;
      setBusyId(columnId);
      setError('');
      setNotice('');
      try {
        const r = await fetchHiddenColumns(fileId, [{ column_id: columnId, visible }]);
        if (fileRef.current !== fileId) return;
        setSheets(r.sheets);
        setNotice(removedNotice(onChange?.(r.sheets) || []));
      } catch (e) {
        if (fileRef.current === fileId) setError(e?.message || 'No se pudo cambiar la columna. Inténtalo de nuevo.');
      } finally {
        if (fileRef.current === fileId) setBusyId(null);
      }
    },
    [fileId, onChange]
  );

  return { sheets, busyId, error, notice, setVisible };
}
