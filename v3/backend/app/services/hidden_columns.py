"""
Columnas ocultas por defecto que el usuario puede habilitar.

El filtro de datos personales decide qué se oculta al cargar el archivo. Aquí
se guarda esa decisión como estado de la sesión en memoria: habilitar una
columna la pasa a las estructuras que leen la vista previa y los gráficos;
volver a ocultarla la saca. Nada se escribe en disco y todo se pierde cuando
la sesión expira.

Las columnas de identidad o contacto (nombres, cédula, teléfono, correo,
dirección...) también se pueden habilitar, pero solo si el pedido trae la
confirmación reforzada del usuario.
"""
from __future__ import annotations

import hashlib
import uuid
from typing import Any, Callable

from app.services.privacy import LEVEL_IDENTITY, finish_visible_column, norm
from app.services.session_store import (
    HiddenColumnData,
    ParsedSheetData,
    ParsedWorkbookSession,
)


class HiddenColumnError(LookupError):
    """La columna pedida no existe en este archivo."""


class HiddenColumnNeedsConfirmation(PermissionError):
    """La columna identifica o permite contactar a una persona y el pedido no
    trae la confirmación reforzada."""


def build_hidden_columns(
    details: list[dict],
    cols_meta: dict[str, dict[str, Any]],
    cleaned_cols: dict[str, list[Any]],
    rows: list[dict[str, Any]],
    serialize: Callable[[Any], Any],
    group_salt: str = "",
) -> dict[str, HiddenColumnData]:
    """Guarda cada columna oculta con sus valores ya limpios y tipados (los mismos
    que produce el perfilado para cualquier otra columna).

    `group` permite reconocer la misma columna en otras hojas del archivo sin
    revelar su título: es una huella del título con una sal propia del archivo."""
    out: dict[str, HiddenColumnData] = {}
    for item in details:
        names = [item["column"], *item.get("derived", [])]
        group = hashlib.sha256(f"{group_salt}|{norm(item['column'])}".encode()).hexdigest()[:16]
        row_values: dict[str, list[Any]] = {}
        for col in names:
            # Vista previa: el valor original de la celda (las columnas calculadas
            # no tienen celda propia y muestran su valor calculado)
            if col in cols_meta and not cols_meta[col].get("is_derived"):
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
            level=item.get("level", LEVEL_IDENTITY),
            group=group,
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
        # Vista previa: la columna que el usuario decidió mostrar se ve tal cual,
        # sin agrupar en "Otros". Los gráficos y filtros usan `values` (agrupado).
        shown = column.row_values.get(col)
        plain = column.cleaned[col]
        for idx, row in enumerate(sheet.raw_rows):
            row[col] = shown[idx] if shown is not None else serialize(plain[idx])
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
    identity_confirmed: bool = False,
) -> None:
    """Habilita u oculta columnas (una o muchas). Si algún identificador no existe,
    o se pide mostrar una columna de identidad sin la confirmación reforzada,
    no se cambia nada."""
    targets = [(*_find(session, column_id), visible) for column_id, visible in changes]
    if not identity_confirmed and any(
        visible and not column.enabled and column.level == LEVEL_IDENTITY for _, column, visible in targets
    ):
        raise HiddenColumnNeedsConfirmation()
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
                    "level": column.level,
                    "group": column.group,
                    "enabled": column.enabled,
                    "columns": [sheet.columns_meta[c] for c in column.columns] if column.enabled else [],
                }
                for column in sheet.hidden.values()
            ],
        })
    return out
