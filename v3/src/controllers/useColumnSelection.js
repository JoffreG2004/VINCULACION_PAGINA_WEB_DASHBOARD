import { useState, useMemo, useCallback } from 'react';
import { reconcileColumns } from './hiddenColumns';

function groupColumnsByOrderedSheets(columns, sheetOrder) {
  const orderIndex = new Map(sheetOrder.map((name, idx) => [name, idx]));
  const groupedMap = new Map();

  for (const col of columns) {
    if (!groupedMap.has(col.sheet)) {
      groupedMap.set(col.sheet, []);
    }
    groupedMap.get(col.sheet).push(col);
  }

  return Array.from(groupedMap.entries())
    .sort((a, b) => {
      const idxA = orderIndex.has(a[0]) ? orderIndex.get(a[0]) : 9999;
      const idxB = orderIndex.has(b[0]) ? orderIndex.get(b[0]) : 9999;
      return idxA - idxB;
    })
    .map(([sheet, cols]) => ({ sheet, columns: cols }));
}

/**
 * Controlador interactivo para explorar hojas reales, buscar, marcar por hoja/columna
 * y transferir columnas entre paneles.
 */
export function useColumnSelection() {
  const [sheetOrder, setSheetOrder] = useState([]);
  const [sheetMetaByName, setSheetMetaByName] = useState({});
  const [availableColumns, setAvailableColumns] = useState([]);
  const [selectedColumns, setSelectedColumns] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [openAvailableSheets, setOpenAvailableSheets] = useState({});
  const [openSelectedSheets, setOpenSelectedSheets] = useState({});

  const initFromUpload = useCallback((sheets) => {
    const order = sheets.map((s) => s.sheet_name);
    const metaMap = {};
    const allCols = [];
    const initialOpen = {};

    sheets.forEach((sheet, idx) => {
      metaMap[sheet.sheet_name] = {
        header_row: sheet.header_row,
        total_rows: sheet.total_rows,
        is_possible_summary_sheet: sheet.is_possible_summary_sheet,
        warnings: sheet.warnings || [],
      };
      // Expand first 3 sheets by default so large workbooks stay scannable
      initialOpen[sheet.sheet_name] = idx < 3;

      for (const col of sheet.columns) {
        allCols.push({
          ...col,
          checked: false,
        });
      }
    });

    setSheetOrder(order);
    setSheetMetaByName(metaMap);
    setAvailableColumns(allCols);
    setSelectedColumns([]);
    setSearchQuery('');
    setOpenAvailableSheets(initialOpen);
    setOpenSelectedSheets({});
  }, []);

  const toggleAvailableColumn = useCallback((columnId) => {
    setAvailableColumns((prev) =>
      prev.map((col) =>
        col.id === columnId ? { ...col, checked: !col.checked } : col
      )
    );
  }, []);

  const toggleSelectedColumn = useCallback((columnId) => {
    setSelectedColumns((prev) =>
      prev.map((col) =>
        col.id === columnId ? { ...col, checked: !col.checked } : col
      )
    );
  }, []);

  const toggleAvailableSheetCheckAll = useCallback(
    (sheetName) => {
      setAvailableColumns((prev) => {
        const normalized = searchQuery.trim().toLowerCase();
        const matchingInSheet = prev.filter(
          (col) =>
            col.sheet === sheetName &&
            (!normalized ||
              col.name.toLowerCase().includes(normalized) ||
              col.sheet.toLowerCase().includes(normalized))
        );
        if (matchingInSheet.length === 0) return prev;

        const allChecked = matchingInSheet.every((col) => col.checked);
        const targetIds = new Set(matchingInSheet.map((col) => col.id));

        return prev.map((col) =>
          targetIds.has(col.id) ? { ...col, checked: !allChecked } : col
        );
      });
    },
    [searchQuery]
  );

  const toggleSelectedSheetCheckAll = useCallback((sheetName) => {
    setSelectedColumns((prev) => {
      const inSheet = prev.filter((col) => col.sheet === sheetName);
      if (inSheet.length === 0) return prev;
      const allChecked = inSheet.every((col) => col.checked);
      return prev.map((col) =>
        col.sheet === sheetName ? { ...col, checked: !allChecked } : col
      );
    });
  }, []);

  const toggleAvailableSheet = useCallback((sheetName) => {
    setOpenAvailableSheets((prev) => ({
      ...prev,
      [sheetName]: !prev[sheetName],
    }));
  }, []);

  const toggleSelectedSheet = useCallback((sheetName) => {
    setOpenSelectedSheets((prev) => ({
      ...prev,
      [sheetName]: !(prev[sheetName] ?? true),
    }));
  }, []);

  const moveCheckedToSelected = useCallback(() => {
    const toMove = availableColumns
      .filter((col) => col.checked)
      .map((col) => ({ ...col, checked: false }));

    if (toMove.length === 0) return;

    setAvailableColumns((prev) => prev.filter((col) => !col.checked));
    setSelectedColumns((prev) => [...prev, ...toMove]);
    setOpenSelectedSheets((prev) => {
      const next = { ...prev };
      toMove.forEach((c) => {
        if (!(c.sheet in next)) next[c.sheet] = true;
      });
      return next;
    });
  }, [availableColumns]);

  const moveAllToSelected = useCallback(() => {
    if (availableColumns.length === 0) return;
    const toMove = availableColumns.map((col) => ({ ...col, checked: false }));
    setAvailableColumns([]);
    setSelectedColumns((prev) => [...prev, ...toMove]);
  }, [availableColumns]);

  const moveCheckedToAvailable = useCallback(() => {
    const toMove = selectedColumns
      .filter((col) => col.checked)
      .map((col) => ({ ...col, checked: false }));

    if (toMove.length === 0) return;

    setSelectedColumns((prev) => prev.filter((col) => !col.checked));
    setAvailableColumns((prev) => [...prev, ...toMove]);
  }, [selectedColumns]);

  const moveAllToAvailable = useCallback(() => {
    if (selectedColumns.length === 0) return;
    const toMove = selectedColumns.map((col) => ({ ...col, checked: false }));
    setSelectedColumns([]);
    setAvailableColumns((prev) => [...prev, ...toMove]);
  }, [selectedColumns]);

  // v3 · arrastrar y soltar: mover columnas concretas (por id) entre paneles
  const moveIdsToSelected = useCallback(
    (ids) => {
      const idSet = new Set(ids);
      const toMove = availableColumns.filter((c) => idSet.has(c.id)).map((c) => ({ ...c, checked: false }));
      if (toMove.length === 0) return;
      setAvailableColumns((prev) => prev.filter((c) => !idSet.has(c.id)));
      setSelectedColumns((prev) => [...prev, ...toMove]);
      setOpenSelectedSheets((prev) => {
        const next = { ...prev };
        toMove.forEach((c) => {
          if (!(c.sheet in next)) next[c.sheet] = true;
        });
        return next;
      });
    },
    [availableColumns]
  );

  // v7 · lo que pide un mapeo: elegir las columnas mapeadas y poner al día las que
  // calculó el servidor (`derivedName`; las que ya no correspondan se quitan)
  const syncMapped = useCallback((ids, derived = [], derivedName = '') => {
    const wanted = new Set(ids);
    const old = (c) => c.name === derivedName;
    setAvailableColumns((prev) => prev.filter((c) => !wanted.has(c.id) && !old(c)));
    setSelectedColumns((prev) => [
      ...prev.filter((c) => !old(c)),
      ...availableColumns.filter((c) => wanted.has(c.id) && !old(c)).map((c) => ({ ...c, checked: false })),
      ...derived.map((c) => ({ ...c, checked: false })),
    ]);
  }, [availableColumns]);

  const moveIdsToAvailable = useCallback(
    (ids) => {
      const idSet = new Set(ids);
      const toMove = selectedColumns.filter((c) => idSet.has(c.id)).map((c) => ({ ...c, checked: false }));
      if (toMove.length === 0) return;
      setSelectedColumns((prev) => prev.filter((c) => !idSet.has(c.id)));
      setAvailableColumns((prev) => [...prev, ...toMove]);
    },
    [selectedColumns]
  );

  // v6 · una hoja que tenía todas sus columnas ocultas aparece al habilitar una
  const revealSheets = useCallback((added, hiddenSheets) => {
    const bySheet = Object.fromEntries(hiddenSheets.map((s) => [s.sheet_name, s]));
    const names = [...new Set(added.map((c) => c.sheet))];
    setSheetOrder((prev) => [...prev, ...names.filter((n) => !prev.includes(n))]);
    setSheetMetaByName((prev) => {
      const meta = { ...prev };
      names.forEach((n) => {
        if (!meta[n] && bySheet[n]) {
          meta[n] = {
            header_row: bySheet[n].header_row,
            total_rows: bySheet[n].total_rows,
            is_possible_summary_sheet: bySheet[n].is_possible_summary_sheet,
            warnings: bySheet[n].warnings || [],
          };
        }
      });
      return meta;
    });
    setOpenAvailableSheets((prev) => ({ ...prev, ...Object.fromEntries(names.map((n) => [n, true])) }));
  }, []);

  // v6 · columnas ocultas que el usuario habilita o vuelve a ocultar.
  // Devuelve los nombres que salieron de la selección.
  const applyHiddenColumns = useCallback(
    (hiddenSheets) => {
      const next = reconcileColumns(availableColumns, selectedColumns, hiddenSheets);
      const added = next.available.filter((c) => c.enabledByUser && !availableColumns.some((a) => a.id === c.id));
      setAvailableColumns(next.available);
      setSelectedColumns(next.selected);
      if (added.length > 0) revealSheets(added, hiddenSheets);
      return next.removedFromSelection;
    },
    [availableColumns, selectedColumns, revealSheets]
  );

  // v6 · arrancar con columnas ya elegidas: al retomar un análisis o al volver a
  // cargar el archivo de un tablero guardado. Las que no existan se ignoran.
  const restoreSelection = useCallback(
    (sheets, hiddenSheets, selectedIds) => {
      initFromUpload(sheets);
      const all = sheets.flatMap((s) => s.columns.map((c) => ({ ...c, checked: false })));
      const merged = reconcileColumns(all, [], hiddenSheets || []).available;
      const wanted = new Set(selectedIds);
      const selected = merged.filter((c) => wanted.has(c.id));
      setAvailableColumns(merged.filter((c) => !wanted.has(c.id)));
      setSelectedColumns(selected);
      setOpenSelectedSheets(Object.fromEntries(selected.map((c) => [c.sheet, true])));
      const added = merged.filter((c) => c.enabledByUser);
      if (added.length > 0) revealSheets(added, hiddenSheets);
    },
    [initFromUpload, revealSheets]
  );

  const filteredAvailableColumns = useMemo(() => {
    const normalized = searchQuery.trim().toLowerCase();
    if (!normalized) return availableColumns;

    return availableColumns.filter(
      (col) =>
        col.name.toLowerCase().includes(normalized) ||
        col.sheet.toLowerCase().includes(normalized)
    );
  }, [availableColumns, searchQuery]);

  const groupedAvailable = useMemo(
    () => groupColumnsByOrderedSheets(filteredAvailableColumns, sheetOrder),
    [filteredAvailableColumns, sheetOrder]
  );

  const groupedSelected = useMemo(
    () => groupColumnsByOrderedSheets(selectedColumns, sheetOrder),
    [selectedColumns, sheetOrder]
  );

  const checkedAvailableCount = useMemo(
    () => availableColumns.filter((col) => col.checked).length,
    [availableColumns]
  );

  const checkedSelectedCount = useMemo(
    () => selectedColumns.filter((col) => col.checked).length,
    [selectedColumns]
  );

  const selectedSheetsCount = useMemo(
    () => new Set(selectedColumns.map((col) => col.sheet)).size,
    [selectedColumns]
  );

  const buildPreviewSelections = useCallback(
    () =>
      groupedSelected.map(({ sheet, columns }) => ({
        sheet_name: sheet,
        columns: columns.map((c) => c.name),
      })),
    [groupedSelected]
  );

  return {
    sheetOrder,
    sheetMetaByName,
    availableColumns,
    selectedColumns,
    groupedAvailable,
    groupedSelected,
    searchQuery,
    setSearchQuery,
    openAvailableSheets,
    openSelectedSheets,
    initFromUpload,
    toggleAvailableSheet,
    toggleSelectedSheet,
    toggleAvailableSheetCheckAll,
    toggleSelectedSheetCheckAll,
    toggleAvailableColumn,
    toggleSelectedColumn,
    moveCheckedToSelected,
    moveAllToSelected,
    moveCheckedToAvailable,
    moveAllToAvailable,
    moveIdsToSelected,
    moveIdsToAvailable,
    syncMapped,
    applyHiddenColumns,
    restoreSelection,
    checkedAvailableCount,
    checkedSelectedCount,
    selectedSheetsCount,
    buildPreviewSelections,
  };
}
