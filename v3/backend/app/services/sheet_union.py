"""
v6 · Unir hojas de un mismo Excel para graficarlas juntas.

Una «variable» de la unión es un título y, por cada hoja, la columna que la
representa. El navegador propone qué columnas se unen (mismo título, o mismo
título normalizado y mismo tipo si el usuario lo acepta) y el usuario puede
asociar otras a mano; aquí nada se empareja en silencio: solo se valida lo
pedido y se calcula. Si una variable mezcla tipos distintos entre hojas no se
une y se explica cuál hoja difiere.

Todo ocurre en memoria y solo se devuelven agregados (mismo motor de consultas
y misma supresión de grupos pequeños que con una sola hoja).
"""
from __future__ import annotations

import re
import unicodedata
from typing import Any

import pandas as pd

from app.services.query_engine import QueryError, column_store, ord_label

SHEET_FIELD = "Hoja"          # campo nuevo que aparece al unir hojas
MAX_SHEETS = 60
MAX_VARIABLES = 400
KIND_LABEL = {"num": "número", "cat": "texto o categoría", "date": "fecha"}
TYPE_BY_KIND = {"num": "numeric", "cat": "categorical", "date": "date"}

_RE_PAREN = re.compile(r"\([^)]*\)|\[[^\]]*\]")
_RE_UNIT = re.compile(r"[(\[]\s*([^)\]]{1,12})\s*[)\]]\s*$")
_RE_NOT_WORD = re.compile(r"[^a-z0-9]+")


def normalize_name(name: str) -> str:
    """Título sin mayúsculas, tildes, puntuación ni unidades entre paréntesis."""
    text = unicodedata.normalize("NFKD", str(name or ""))
    text = "".join(ch for ch in text if not unicodedata.combining(ch)).lower()
    text = _RE_PAREN.sub(" ", text)
    return _RE_NOT_WORD.sub(" ", text).strip()


def unit_of(name: str) -> str:
    """Unidad escrita entre paréntesis al final del título («Peso (kg)» -> «kg»), si la hay."""
    match = _RE_UNIT.search(str(name or ""))
    return match.group(1).strip().lower() if match else ""


def sheet_columns(sheet, wanted=None, indicators=None) -> dict[str, dict]:
    """Columnas graficables de una hoja (solo las elegidas, si se indican) más los
    indicadores del usuario que se pueden calcular con ellas."""
    store = column_store(sheet)
    cols = {c: store[c] for c in sheet.columns_order if c in store and (wanted is None or c in wanted)}
    if indicators:
        from app.services.indicators import build_indicators

        non_numeric = {
            c: int((sheet.columns_meta.get(c) or {}).get("excluded_non_numeric_count", 0) or 0) for c in cols
        }
        extra, _ = build_indicators(cols, indicators, non_numeric, sheet.sheet_name)
        cols = {**cols, **extra}
    return cols


def describe_sheets(session, selection: list[dict[str, Any]], indicators=None) -> list[dict[str, Any]]:
    """Hojas pedidas y sus columnas graficables elegidas: título, tipo, título
    normalizado y unidad. Sin valores de celdas. Con `indicators`, se suman los
    indicadores del usuario que cada hoja puede calcular (marcados con su regla)."""
    out = []
    for item in selection[:MAX_SHEETS]:
        sheet = session.sheets.get(str(item.get("sheet_name", "")))
        if sheet is None:
            continue
        wanted = item.get("columns")
        store = sheet_columns(sheet, wanted, indicators)
        names = list(store)
        out.append({
            "sheet_name": sheet.sheet_name,
            "rows": len(sheet.raw_rows),
            "is_possible_summary_sheet": bool(sheet.is_possible_summary_sheet),
            "columns": [
                {
                    "name": c,
                    "kind": store[c]["kind"],
                    "norm": normalize_name(c),
                    "unit": unit_of(c),
                    "non_numeric": int(store[c]["non_numeric"]) if "indicator" in store[c]
                    else int((sheet.columns_meta.get(c) or {}).get("excluded_non_numeric_count", 0) or 0),
                    **({"indicator": store[c]["indicator"]} if "indicator" in store[c] else {}),
                }
                for c in names
            ],
        })
    return out


def _check_variable(session, sheets: list[str], variable: dict[str, Any]) -> tuple[str, dict[str, dict], str]:
    """Valida una variable pedida. Devuelve (tipo, {hoja: columna tipada}, problema)."""
    name = str(variable.get("name", "")).strip()[:200]
    columns = variable.get("columns") or {}
    if not name or not isinstance(columns, dict):
        raise QueryError("La unión de hojas no es válida.")
    if name == SHEET_FIELD:
        raise QueryError(f"«{SHEET_FIELD}» es el nombre del campo que identifica cada hoja: elige otro nombre.")
    found: dict[str, dict] = {}
    for sheet_name in sheets:
        col_name = columns.get(sheet_name)
        if not col_name:
            continue
        col = column_store(session.sheets[sheet_name]).get(str(col_name))
        if col is None:
            raise QueryError(f"La columna «{col_name}» no existe en la hoja «{sheet_name}» o no se puede graficar.")
        found[sheet_name] = col
    if not found:
        return "", {}, "No tiene columnas en las hojas elegidas."
    kinds: dict[str, list[str]] = {}
    for sheet_name, col in found.items():
        kinds.setdefault(col["kind"], []).append(sheet_name)
    if len(kinds) > 1:
        # el tipo de la mayoría es la referencia; se nombra la hoja que difiere
        main = max(kinds, key=lambda k: len(kinds[k]))
        odd = [
            f"en la hoja «{s}» la columna «{found[s]['name']}» es {KIND_LABEL[k]}"
            for k, names in kinds.items() if k != main for s in names
        ]
        return "", {}, (
            f"No se puede unir: en la mayoría de las hojas es {KIND_LABEL[main]}, pero "
            + "; ".join(odd) + ". Revisa esa hoja o deja esa columna fuera de la unión."
        )
    return next(iter(kinds)), found, ""


def build_union(session, sheets: list[str], variables: list[dict[str, Any]]) -> dict[str, Any]:
    """Arma en memoria las hojas unidas: {rows, cols, problems, meta}.
    cols tiene el mismo formato que usa el motor de consultas."""
    if not isinstance(sheets, list) or not isinstance(variables, list):
        raise QueryError("La unión de hojas no es válida.")
    names = [str(s) for s in dict.fromkeys(sheets)][:MAX_SHEETS]
    missing = [s for s in names if s not in session.sheets]
    if missing:
        raise QueryError(f"La hoja «{missing[0]}» no está en el archivo cargado.")
    if len(names) < 2:
        raise QueryError("Para unir hojas elige al menos dos.")
    if len(variables) > MAX_VARIABLES:
        raise QueryError("La unión tiene demasiadas columnas.")

    sizes = {s: len(session.sheets[s].raw_rows) for s in names}
    total = sum(sizes.values())
    sheet_values = pd.Series([s for s in names for _ in range(sizes[s])], dtype=object)
    cols: dict[str, dict[str, Any]] = {
        SHEET_FIELD: {"name": SHEET_FIELD, "kind": "cat", "data": sheet_values, "values": set(names)}
    }
    meta: list[dict[str, Any]] = [{
        "name": SHEET_FIELD, "kind": "cat", "values": list(names), "sheets": list(names), "non_numeric": 0, "unit": "",
    }]
    problems: list[dict[str, str]] = []
    seen: set[str] = {SHEET_FIELD}

    for variable in variables:
        name = str(variable.get("name", "")).strip()[:200]
        if name == SHEET_FIELD:
            raise QueryError(f"«{SHEET_FIELD}» es el nombre del campo que identifica cada hoja: elige otro nombre.")
        if name in seen:
            raise QueryError(f"Hay dos columnas unidas con el mismo nombre «{name}».")
        kind, found, problem = _check_variable(session, names, variable)
        if problem:
            problems.append({"name": name, "detail": problem})
            continue
        seen.add(name)
        parts = []
        for sheet_name in names:
            col = found.get(sheet_name)
            if col is None:
                empty = pd.Series([None] * sizes[sheet_name], dtype=object)
                parts.append(empty.astype(float) if kind == "num" else pd.to_datetime(empty) if kind == "date" else empty)
            else:
                parts.append(col["data"])
        data = pd.concat(parts, ignore_index=True)
        if kind == "cat":
            data = data.astype(object).where(lambda s: s.notna(), None)
        values: set[str] = set()
        for col in found.values():
            values |= set(col["values"])
        cols[name] = {"name": name, "kind": kind, "data": data, "values": values}
        non_numeric = sum(
            int((session.sheets[s].columns_meta.get(c["name"]) or {}).get("excluded_non_numeric_count", 0) or 0)
            for s, c in found.items()
        )
        units = {unit_of(c["name"]) for c in found.values()} - {""}
        info: dict[str, Any] = {
            "name": name, "kind": kind, "sheets": list(found), "non_numeric": non_numeric,
            "unit": next(iter(units)) if len(units) == 1 else "",
            "values": sorted(values, key=str.casefold) if kind == "cat" else None,
        }
        present = data.dropna()
        if kind == "num" and not present.empty:
            info["min"], info["max"] = float(present.min()), float(present.max())
        elif kind == "date" and not present.empty:
            info["min"], info["max"] = present.min().date().isoformat(), present.max().date().isoformat()
        meta.append(info)

    return {"rows": total, "cols": cols, "problems": problems, "meta": meta, "sheets": names}


def union_columns_meta(union: dict[str, Any]) -> list[dict[str, Any]]:
    """Descripción de las columnas unidas en el formato que usa el constructor de gráficos."""
    total = union["rows"] or 1
    out = []
    for info in union["meta"]:
        data = union["cols"][info["name"]]["data"]
        non_null = int(data.notna().sum())
        out.append({
            "id": f"{SHEET_FIELD}::union::{info['name']}",
            "name": info["name"],
            "sheet": "",
            "inferred_type": TYPE_BY_KIND[info["kind"]],
            "non_null_count": non_null,
            "null_count": int(total - non_null),
            "excluded_non_numeric_count": info["non_numeric"],
            "fill_rate": round(non_null / total, 4),
            "unique_count": int(data.nunique()),
            "chartable": True,
            "values": info.get("values"),
            "min": info.get("min"),
            "max": info.get("max"),
            "note": None,
            "sheets": info["sheets"],
            "unit": info["unit"],
        })
    return out


def label_series(col: dict[str, Any]) -> pd.Series:
    """Valores de una columna como texto (para comparar o agrupar sin tipos)."""
    data = col["data"]
    if col["kind"] == "num":
        return data.map(lambda v: None if pd.isna(v) else ord_label(v))
    if col["kind"] == "date":
        return data.map(lambda v: None if pd.isna(v) else v.date().isoformat())
    return data
