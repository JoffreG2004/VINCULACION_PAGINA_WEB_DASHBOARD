"""
Columnas ocultas por defecto que el usuario puede habilitar.

El filtro de datos personales decide qué se oculta al cargar el archivo. Aquí
se guarda esa decisión como estado de la sesión en memoria: habilitar una
columna la pasa a las estructuras que leen la vista previa y los gráficos;
volver a ocultarla la saca. Nada se escribe en disco y todo se pierde cuando
la sesión expira.

Las columnas de identidad o contacto (nombres, cédula, teléfono, correo,
dirección...) no se pueden habilitar: de ellas no se guarda ningún valor.
"""
from __future__ import annotations

import uuid
from typing import Any, Callable

from app.services.privacy import finish_visible_column
from app.services.session_store import (
    HiddenColumnData,
    ParsedSheetData,
    ParsedWorkbookSession,
)


class HiddenColumnError(LookupError):
    """La columna pedida no existe en este archivo."""


class HiddenColumnLocked(PermissionError):
    """La columna identifica o permite contactar a una persona: no se habilita."""


def build_hidden_columns(
    details: list[dict],
    cols_meta: dict[str, dict[str, Any]],
    cleaned_cols: dict[str, list[Any]],
    rows: list[dict[str, Any]],
    serialize: Callable[[Any], Any],
) -> dict[str, HiddenColumnData]:
    """Guarda cada columna oculta. Las habilitables, con sus valores ya limpios y
    tipados (los mismos que produce el perfilado para cualquier otra columna);
    las de identidad o contacto, sin ningún valor."""
    out: dict[str, HiddenColumnData] = {}
    for item in details:
        can_enable = bool(item.get("can_enable"))
        names = [item["column"], *item.get("derived", [])] if can_enable else []
        row_values: dict[str, list[Any]] = {}
        for col in names:
            # Igual que en la carga: el valor original salvo en categorías y derivadas
            if col in cols_meta and cols_meta[col].get("inferred_type") != "categorical" and not cols_meta[col].get("is_derived"):
                row_values[col] = [serialize(r.get(col)) for r in rows]
        column_id = uuid.uuid4().hex
        out[column_id] = HiddenColumnData(
            column_id=column_id,
            name=item["name"],
            reason=item["reason"],
            columns=names,
            meta={c: cols_meta[c] for c in names},
            cleaned={c: cleaned_cols[c] for c in names},
            row_values=row_values,
            can_enable=can_enable,
        )
    return out


def _all_sheets(session: ParsedWorkbookSession) -> list[ParsedSheetData]:
    by_name = {**session.pending_sheets, **session.sheets}
    order = session.all_sheet_order or list(by_name)
    return [by_name[name] for name in order if name in by_name]


def _find(session: ParsedWorkbookSession, column_id: str) -> tuple[ParsedSheetData, HiddenColumnData]:
    for sheet in _all_sheets(session):
        column = sheet.hidden.get(column_id)
        if column is not None:
            return sheet, column
    raise HiddenColumnError(column_id)


def _refresh(session: ParsedWorkbookSession, sheet: ParsedSheetData) -> None:
    """Reordena las columnas de la hoja y la activa o desactiva según tenga columnas."""
    sheet.columns_order = [c for c in sheet.full_order if c in sheet.columns_meta]
    try:
        object.__setattr__(sheet, "_query_cache", None)   # el constructor de gráficos recalcula
    except Exception:
        pass
    name = sheet.sheet_name
    if sheet.columns_order:
        session.pending_sheets.pop(name, None)
        session.sheets[name] = sheet
    elif name in session.sheets:
        del session.sheets[name]
        session.pending_sheets[name] = sheet
    session.sheet_order = [n for n in session.all_sheet_order if n in session.sheets]


def _show(sheet: ParsedSheetData, column: HiddenColumnData, serialize: Callable[[Any], Any]) -> None:
    for col in column.columns:
        meta, values = finish_visible_column(column.meta[col], column.cleaned[col])
        sheet.columns_meta[col] = meta
        sheet.cleaned_columns[col] = values
        shown = column.row_values.get(col)
        for idx, row in enumerate(sheet.raw_rows):
            row[col] = shown[idx] if shown is not None else serialize(values[idx])
    column.enabled = True


def _hide(sheet: ParsedSheetData, column: HiddenColumnData) -> None:
    for col in column.columns:
        sheet.columns_meta.pop(col, None)
        sheet.cleaned_columns.pop(col, None)
        for row in sheet.raw_rows:
            row.pop(col, None)
    column.enabled = False


def apply_changes(
    session: ParsedWorkbookSession,
    changes: list[tuple[str, bool]],
    serialize: Callable[[Any], Any],
) -> None:
    """Habilita u oculta columnas. Si algún identificador no existe o alguna
    columna no es habilitable, no se cambia nada."""
    targets = [(*_find(session, column_id), visible) for column_id, visible in changes]
    if any(visible and not column.can_enable for _, column, visible in targets):
        raise HiddenColumnLocked()
    for sheet, column, visible in targets:
        if visible == column.enabled:
            continue
        if visible:
            _show(sheet, column, serialize)
        else:
            _hide(sheet, column)
        _refresh(session, sheet)


def describe(session: ParsedWorkbookSession) -> list[dict[str, Any]]:
    """Estado de las columnas ocultas por hoja. Sin valores de celdas; las columnas
    habilitadas incluyen su descripción para poder elegirlas en el Paso 2."""
    out = []
    for sheet in _all_sheets(session):
        if not sheet.hidden:
            continue
        out.append({
            "sheet_name": sheet.sheet_name,
            "header_row": sheet.header_row,
            "total_rows": len(sheet.raw_rows),
            "is_possible_summary_sheet": sheet.is_possible_summary_sheet,
            "warnings": list(sheet.warnings),
            "columns": [
                {
                    "id": column.column_id,
                    "name": column.name,
                    "reason": column.reason,
                    "can_enable": column.can_enable,
                    "enabled": column.enabled,
                    "columns": [sheet.columns_meta[c] for c in column.columns] if column.enabled else [],
                }
                for column in sheet.hidden.values()
            ],
        })
    return out
