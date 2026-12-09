"""
v6 · Comparación entre análisis (cada análisis es un Excel cargado, con su
propia sesión en memoria).

Cada fuente aporta una o varias hojas y, por hoja, la columna que representa la
variable a comparar (y la columna numérica a medir, si la medida la necesita).
El usuario decide esas asociaciones en el navegador: aquí solo se valida que
sean comparables y se calcula. Si no lo son, no se grafica: se explica el
motivo y qué cambiar. Solo salen agregados, con la misma supresión de grupos
pequeños del resto de la app.

«n/d» es dato no disponible (no es cero) y «<3» es un grupo oculto por privacidad.
"""
from __future__ import annotations

import hashlib
from typing import Any

import pandas as pd

from app.services.privacy import clean_text
from app.services.query_engine import AGGS, MIN_GROUP, QueryError, column_store, run_query
from app.services.sheet_union import KIND_LABEL, normalize_name, sheet_columns, unit_of

MEASURES = {
    "count": "Cantidad de registros",
    "pct": "Porcentaje de registros",
    "mean": "Promedio",
    "median": "Mediana",
    "sum": "Suma",
}
SOURCE_FIELD = "Análisis"
DUPLICATE_OVERLAP = 0.8   # proporción de filas iguales para avisar de una hoja repetida
EXPIRED = "La sesión de «{label}» expiró. Vuelve a cargar su archivo o elige otra fuente."


class _NoData(Exception):
    """Una columna pedida existe pero no tiene datos: no es un error, es «no comparable»."""


def _not_comparable(reason: str, fix: str = "") -> dict[str, Any]:
    return {"comparable": False, "reason": reason, "fix": fix}


def _unique_labels(labels: list[str]) -> list[str]:
    seen: dict[str, int] = {}
    out = []
    for raw in labels:
        base = clean_text(raw, 36) if str(raw or "").strip() else "Análisis"
        seen[base] = seen.get(base, 0) + 1
        out.append(base if seen[base] == 1 else f"{base} ({seen[base]})")
    return out


def _columns_of(source: dict[str, Any], mapping: dict[str, str], what: str) -> list[tuple[str, dict]]:
    """[(hoja, columna tipada)] de una fuente para una asociación {hoja: columna}."""
    session = source["session"]
    out = []
    for sheet_name in source["sheets"]:
        col_name = mapping.get(sheet_name)
        if not col_name:
            continue
        sheet = session.sheets.get(sheet_name)
        if sheet is None:
            raise QueryError(f"La hoja «{sheet_name}» no está en «{source['label']}».")
        col = sheet_columns(sheet, None, source.get("indicators")).get(str(col_name))
        if col is None and str(col_name) in sheet.columns_order:
            # la columna existe pero no tiene datos que se puedan graficar (por ejemplo, está vacía)
            raise _NoData(
                f"La columna «{col_name}» de la hoja «{sheet_name}» de «{source['label']}» no tiene datos para comparar."
            )
        if col is None:
            raise QueryError(
                f"La columna «{col_name}» ({what}) no existe en la hoja «{sheet_name}» de «{source['label']}» o no se puede graficar."
            )
        out.append((sheet_name, col))
    return out


def compare_sources(sources: list[dict[str, Any]], measure: str, x_name: str = "", y_name: str = "") -> dict[str, Any]:
    """sources: [{id, label, session|None, sheets: [nombres], x: {hoja: columna}, y: {hoja: columna}}]."""
    try:
        return _compare(sources, measure, x_name, y_name)
    except _NoData as exc:
        return _not_comparable(str(exc), "Elige otra columna para esa hoja o déjala fuera de la comparación.")


def _compare(sources: list[dict[str, Any]], measure: str, x_name: str, y_name: str) -> dict[str, Any]:
    if measure not in MEASURES:
        raise QueryError("Medida no válida.")
    if len(sources) < 2:
        return _not_comparable("Para comparar se necesitan al menos dos análisis.", "Elige otro análisis como fuente.")
    labels = _unique_labels([s.get("label", "") for s in sources])
    for source, label in zip(sources, labels):
        source["label"] = label
        if source.get("session") is None:
            return {**_not_comparable(EXPIRED.format(label=label), "Vuelve a cargar su archivo o quítalo de la comparación."),
                    "expired": source.get("id")}

    needs_y = measure in ("mean", "median", "sum")
    x_parts, y_parts, src_parts = [], [], []
    x_kinds: dict[str, list[str]] = {}
    x_rules: dict[str, list[str]] = {}   # regla del indicador ('' = columna del archivo) -> dónde se usa
    y_rules: dict[str, list[str]] = {}
    x_units: dict[str, str] = {}
    y_units: dict[str, str] = {}
    totals: dict[str, int] = {}
    sheet_rows: dict[str, int] = {}      # registros de las hojas de cada fuente, tengan o no dato en la variable
    non_numeric = 0
    x_first = y_first = ""
    x_order: list[str] | None = None     # orden de los grupos cuando se compara un indicador

    for source in sources:
        label = source["label"]
        xs = _columns_of(source, source.get("x") or {}, "variable a comparar")
        if not xs:
            return _not_comparable(
                f"«{label}» no tiene ninguna hoja con la variable a comparar.",
                "Asocia una columna en al menos una de sus hojas o quita esa fuente.",
            )
        ys = dict(_columns_of(source, source.get("y") or {}, "columna a medir")) if needs_y else {}
        rows = 0
        for sheet_name, col in xs:
            where = f"«{col['name']}» (hoja «{sheet_name}» de «{label}»)"
            x_kinds.setdefault(col["kind"], []).append(where)
            x_rules.setdefault(col.get("indicator", ""), []).append(where)
            x_first = x_first or col["name"]
            x_order = x_order or col.get("order")
            if unit_of(col["name"]):
                x_units.setdefault(unit_of(col["name"]), where)
            if needs_y:
                ycol = ys.get(sheet_name)
                if ycol is None:
                    return _not_comparable(
                        f"Falta la columna a medir en la hoja «{sheet_name}» de «{label}».",
                        "Asóciale una columna numérica o deja esa hoja fuera.",
                    )
                if ycol["kind"] != "num":
                    return _not_comparable(
                        f"«{ycol['name']}» (hoja «{sheet_name}» de «{label}») es {KIND_LABEL[ycol['kind']]}, no un número: "
                        f"no se puede calcular {MEASURES[measure].lower()}.",
                        "Elige una columna numérica para medir o cambia la medida a cantidad o porcentaje.",
                    )
                y_first = y_first or ycol["name"]
                y_rules.setdefault(ycol.get("indicator", ""), []).append(
                    f"«{ycol['name']}» (hoja «{sheet_name}» de «{label}»)")
                if unit_of(ycol["name"]):
                    y_units.setdefault(unit_of(ycol["name"]), f"«{ycol['name']}» (hoja «{sheet_name}» de «{label}»)")
                meta = source["session"].sheets[sheet_name].columns_meta.get(ycol["name"]) or {}
                non_numeric += int(ycol["non_numeric"]) if "indicator" in ycol else int(meta.get("excluded_non_numeric_count", 0) or 0)
                y_parts.append(ycol["data"])
            x_parts.append((col["kind"], col["data"]))
            src_parts.append(pd.Series([label] * len(col["data"]), dtype=object))
            rows += int(col["data"].notna().sum())
            sheet_rows[label] = sheet_rows.get(label, 0) + len(col["data"])
        totals[label] = rows
        if rows == 0:
            return _not_comparable(
                f"«{label}» no tiene datos en la variable elegida.",
                "Elige otra columna para esa fuente o quítala de la comparación.",
            )

    for rules, what in ((x_rules, "a comparar"), (y_rules, "a medir")):
        if len(rules) > 1:
            if "" in rules:
                detail = f"{rules[''][0]} es una columna del archivo y {next(v for k, v in rules.items() if k)[0]} es un indicador"
            else:
                first, second = list(rules.values())[:2]
                detail = f"{first[0]} y {second[0]} usan cortes, grupos o fórmulas distintos"
            return _not_comparable(
                f"El indicador {what} no está definido igual en todas las fuentes: {detail}.",
                "Define el indicador con la misma regla en cada análisis (mismos cortes y mismos nombres de grupos) o elige otra variable.",
            )
    if len(x_kinds) > 1:
        main = max(x_kinds, key=lambda k: len(x_kinds[k]))
        odd = [f"{where} es {KIND_LABEL[k]}" for k, places in x_kinds.items() if k != main for where in places]
        return _not_comparable(
            f"Las columnas elegidas no son del mismo tipo: la mayoría es {KIND_LABEL[main]}, pero " + "; ".join(odd) + ".",
            "Cambia la columna asociada en esa hoja o déjala fuera de la comparación.",
        )
    for units, what in ((x_units, "a comparar"), (y_units, "a medir")):
        if len(units) > 1:
            detail = " y ".join(f"{where} usa «{unit}»" for unit, where in units.items())
            return _not_comparable(
                f"Las columnas {what} usan unidades distintas: {detail}.",
                "Elige columnas con la misma unidad.",
            )

    kind = next(iter(x_kinds))
    x_data = pd.concat([data for _, data in x_parts], ignore_index=True)
    if kind == "cat":
        x_data = x_data.astype(object).where(lambda s: s.notna(), None)
    src_data = pd.concat(src_parts, ignore_index=True)
    if kind == "cat":
        per_source = pd.DataFrame({"x": x_data, "s": src_data}).dropna().groupby("x")["s"].nunique()
        if int((per_source >= 2).sum()) == 0:
            return _not_comparable(
                "Los análisis no comparten ninguna categoría en la variable elegida, así que no hay nada que poner lado a lado.",
                "Revisa que las columnas asociadas midan lo mismo o elige otra variable.",
            )

    x_title = (x_name or x_first).strip()[:200] or "Variable"
    y_title = (y_name or y_first).strip()[:200]
    cols: dict[str, dict[str, Any]] = {
        # un indicador conserva el orden de sus grupos (la regla ya se comprobó igual en todas las fuentes)
        "x": {"name": x_title, "kind": kind, "data": x_data, "values": set(), **({"order": x_order} if x_order else {})},
        "s": {"name": SOURCE_FIELD, "kind": "cat", "data": src_data, "values": set(labels)},
    }
    query: dict[str, Any] = {"x": "x", "series": "s", "chart": "bar", "_flags": True}
    if needs_y:
        cols["y"] = {"name": y_title, "kind": "num", "data": pd.concat(y_parts, ignore_index=True), "values": set()}
        query.update(y="y", agg=measure)
    result = run_query([{"name": "Comparación", "rows": len(x_data), "cols": cols}], {**query, "sheet": 0})
    if result.get("empty"):
        return _not_comparable("No hay registros con la variable elegida.", "Elige otra variable.")

    by_name = {s["name"]: s for s in result["series"]}
    series = []
    for source, label in zip(sources, labels):
        found = by_name.get(label) or {"values": [None] * len(result["labels"]), "flags": ["nd"] * len(result["labels"])}
        values, flags = list(found["values"]), list(found["flags"])
        if measure == "pct":
            total = totals[label] or 1
            values = [None if v is None else round(v / total * 100, 1) for v in values]
        series.append({
            "id": source.get("id"), "name": label, "values": values, "flags": flags, "total": totals[label],
            # registros de sus hojas y cuántos no entran por no tener dato en la variable comparada
            "rows": sheet_rows[label], "no_value": sheet_rows[label] - totals[label],
        })

    unit = "%" if measure == "pct" else (next(iter(y_units)) if needs_y and y_units else "")
    y_label = MEASURES[measure] if not needs_y else f"{AGGS[measure]} de {y_title}"
    visible = sum(1 for s in series for v, f in zip(s["values"], s["flags"]) if f == "" and v is not None)
    out: dict[str, Any] = {
        "comparable": True,
        "labels": result["labels"],
        "series": series,
        "measure": measure,
        "x_label": x_title,
        "y_label": y_label,
        "unit": unit,
        "x_unit": next(iter(x_units)) if x_units else "",
        "trend": kind in ("num", "date"),   # eje ordenado: se puede ver como líneas
        "pct": measure == "pct",
        "agg": "count" if measure in ("count", "pct") else measure,
        "total": sum(totals.values()),
        "suppressed": result["suppressed"],
        "hidden_x": result.get("hidden_x", 0),
        "y_non_numeric": non_numeric,
        "min_group": MIN_GROUP,
        "explanation": (
            f"Se compara {y_label.lower()} según «{x_title}» entre "
            + ", ".join(f"«{label}»" for label in labels[:-1]) + f" y «{labels[-1]}»."
            + (" El porcentaje se calcula dentro de cada análisis." if measure == "pct" else "")
        ),
    }
    if visible == 0 and result["suppressed"] > 0:
        out.update(_not_comparable(
            f"Todos los grupos tienen menos de {MIN_GROUP} registros en cada análisis y se ocultan por privacidad.",
            "Elige una variable con menos categorías o incluye más hojas.",
        ))
    return out


# --------------------------------------------------------------------------- #
# Hojas repetidas entre archivos (riesgo de contar dos veces)
# --------------------------------------------------------------------------- #
def _cell(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, float):
        if value != value:   # NaN
            return ""
        if value.is_integer():
            return str(int(value))
    return str(value).strip().casefold()


def _sheet_rows(sheet) -> dict[str, list[Any]]:
    """Todas las columnas de la hoja (también las ocultas por defecto) por título normalizado."""
    columns: dict[str, list[Any]] = {}
    for name, values in sheet.cleaned_columns.items():
        columns.setdefault(normalize_name(name), values)
    for hidden in sheet.hidden.values():
        for name, values in hidden.cleaned.items():
            columns.setdefault(normalize_name(name), values)
    return {k: v for k, v in columns.items() if k}


def _row_prints(columns: dict[str, list[Any]], keys: list[str]) -> set[str]:
    """Huellas de fila. Se usan solo aquí para comparar: nunca salen del servidor."""
    size = min((len(columns[k]) for k in keys), default=0)
    prints = set()
    for i in range(size):
        text = "\x1f".join(_cell(columns[k][i]) for k in keys)
        if text.replace("\x1f", ""):
            prints.add(hashlib.sha256(text.encode("utf-8")).hexdigest())
    return prints


def find_repeated_sheets(sources: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Hojas con el mismo nombre normalizado y contenido coincidente en fuentes distintas.
    sources: [{id, session, sheets: [nombres]}]."""
    items = []
    for source in sources:
        session = source.get("session")
        if session is None:
            continue
        for sheet_name in source.get("sheets") or []:
            sheet = session.sheets.get(sheet_name)
            if sheet is not None:
                items.append((source.get("id"), sheet_name, normalize_name(sheet_name), _sheet_rows(sheet)))
    out = []
    for i, (src_a, name_a, norm_a, cols_a) in enumerate(items):
        for src_b, name_b, norm_b, cols_b in items[i + 1:]:
            if src_a == src_b or norm_a != norm_b or not norm_a:
                continue
            common = sorted(set(cols_a) & set(cols_b))
            if not common:
                continue
            prints_a, prints_b = _row_prints(cols_a, common), _row_prints(cols_b, common)
            smaller = min(len(prints_a), len(prints_b))
            if smaller == 0:
                continue
            overlap = len(prints_a & prints_b) / smaller
            if overlap >= DUPLICATE_OVERLAP:
                out.append({
                    "a": {"source": src_a, "sheet": name_a},
                    "b": {"source": src_b, "sheet": name_b},
                    "overlap_pct": int(round(overlap * 100)),
                })
    return out
