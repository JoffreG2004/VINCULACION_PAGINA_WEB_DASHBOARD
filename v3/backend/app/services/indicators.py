"""
v6 · Indicadores opcionales que define el usuario, sin fórmulas.

Tres tipos, todos genéricos (sirven con cualquier Excel):
  - threshold: una columna numérica partida por uno o más cortes; cada tramo
    lleva el nombre que el usuario le dio. Puede usar cortes distintos según el
    valor de otra columna de categorías.
  - combine:   dos (o hasta tres) condiciones sobre columnas numéricas; dice si
    se cumple alguna o todas.
  - ratio:     razón entre dos columnas numéricas (A / B o A / B²).

El motor no conoce ninguna medida en particular: los cortes, nombres y columnas
vienen siempre en la definición que envía el navegador. Aquí no hay plantillas
ni se adivina nada por el título de una columna.

Regla de borde: un valor exactamente igual a un corte pertenece al tramo de
arriba («≥ corte»). Un valor que no es número se trata como «sin dato numérico»:
no entra en ningún tramo. Dividir entre cero también deja «sin dato».
"""
from __future__ import annotations

import json
from typing import Any

import numpy as np
import pandas as pd

MAX_INDICATORS = 30
MAX_CUTS = 8
RESERVED = {"Hoja"}
OPS = {
    ">=": lambda s, v: s >= v,
    ">": lambda s, v: s > v,
    "<=": lambda s, v: s <= v,
    "<": lambda s, v: s < v,
}


class IndicatorProblem(ValueError):
    """El indicador no se puede calcular aquí; el mensaje es apto para el usuario."""


def _text(value: Any, limit: int = 120) -> str:
    return str(value or "").strip()[:limit]


def _numeric(cols: dict[str, dict], name: str, what: str) -> dict:
    col = cols.get(_text(name, 200))
    if col is None:
        raise IndicatorProblem(f"Falta la columna «{_text(name, 200)}» ({what}).")
    if col["kind"] != "num":
        raise IndicatorProblem(f"La columna «{col['name']}» ({what}) no es numérica.")
    return col


def _cuts(raw: Any) -> list[float]:
    try:
        cuts = [float(v) for v in (raw or [])]
    except (TypeError, ValueError):
        raise IndicatorProblem("Los cortes deben ser números.")
    if len(cuts) > MAX_CUTS:
        raise IndicatorProblem(f"Un indicador admite hasta {MAX_CUTS} cortes.")
    if any(not np.isfinite(c) for c in cuts):
        raise IndicatorProblem("Los cortes deben ser números.")
    if any(b <= a for a, b in zip(cuts, cuts[1:])):
        raise IndicatorProblem("Los cortes deben ir de menor a mayor y no repetirse.")
    return cuts


def _labels(raw: Any, expected: int) -> list[str]:
    labels = [_text(v, 60) for v in (raw or [])]
    if len(labels) != expected or any(not v for v in labels):
        raise IndicatorProblem(f"Hace falta un nombre para cada uno de los {expected} grupos.")
    if len(set(labels)) != len(labels):
        raise IndicatorProblem("Dos grupos no pueden llamarse igual.")
    return labels


def _with_missing(result: pd.Series, has_value: pd.Series, missing_label: str) -> pd.Series:
    """Las filas sin dato numérico quedan vacías o, si el usuario lo pidió, en su propio grupo."""
    if missing_label:
        result = result.where(has_value, missing_label)
    return result.astype(object).where(lambda s: s.notna(), None)


def _assign(values: pd.Series, cuts: list[float], labels: list[str]) -> pd.Series:
    """Tramo de cada valor. Un valor igual al corte va al tramo de arriba."""
    positions = np.searchsorted(np.asarray(cuts, dtype=float), values.to_numpy(dtype=float), side="right")
    out = pd.Series(np.asarray(labels, dtype=object)[positions], index=values.index, dtype=object)
    return out.where(values.notna(), None)


def _threshold(cols: dict[str, dict], d: dict) -> dict:
    source = _numeric(cols, d.get("source"), "columna a partir en grupos")
    data = source["data"]
    by = d.get("by") or None
    base_cuts = _cuts(d.get("cuts"))
    if not base_cuts and not by:
        raise IndicatorProblem("Define al menos un corte.")
    n_cuts = len(base_cuts)
    cases = []
    if by:
        by_col = cols.get(_text(by.get("column"), 200))
        if by_col is None:
            raise IndicatorProblem(f"Falta la columna «{_text(by.get('column'), 200)}» (la que cambia el corte).")
        if by_col["kind"] != "cat":
            raise IndicatorProblem(f"La columna «{by_col['name']}» (la que cambia el corte) debe ser de categorías.")
        for case in by.get("cases") or []:
            case_cuts = _cuts(case.get("cuts"))
            values = [str(v) for v in (case.get("values") or [])][:50]
            if not values or not case_cuts:
                raise IndicatorProblem("Cada caso necesita al menos una categoría y sus cortes.")
            n_cuts = n_cuts or len(case_cuts)
            if len(case_cuts) != n_cuts:
                raise IndicatorProblem("Todos los casos deben tener la misma cantidad de cortes.")
            cases.append((values, case_cuts))
        if not cases:
            raise IndicatorProblem("Define al menos un caso para la columna que cambia el corte.")
    labels = _labels(d.get("labels"), n_cuts + 1)
    missing_label = _text(d.get("missing_label"), 60)
    if missing_label in labels:
        raise IndicatorProblem("El grupo «sin dato» no puede llamarse igual que otro grupo.")

    if base_cuts:
        result = _assign(data, base_cuts, labels)
    else:
        result = pd.Series([None] * len(data), index=data.index, dtype=object)
    if cases:
        by_data = by_col["data"]
        for values, case_cuts in cases:
            mask = by_data.isin(values)
            result = result.where(~mask, _assign(data, case_cuts, labels))
    result = _with_missing(result, data.notna(), missing_label)
    order = labels + ([missing_label] if missing_label else [])
    sources = [source["name"]] + ([by_col["name"]] if by else [])
    return {"kind": "cat", "data": result, "values": set(order), "order": order, "sources": sources}


def _combine(cols: dict[str, dict], d: dict) -> dict:
    conditions = d.get("conditions") or []
    if not 1 < len(conditions) <= 3:
        raise IndicatorProblem("Combinar columnas necesita dos o tres condiciones.")
    labels = _labels(d.get("labels"), 2)
    missing_label = _text(d.get("missing_label"), 60)
    if missing_label in labels:
        raise IndicatorProblem("El grupo «sin dato» no puede llamarse igual que otro grupo.")
    met, complete, sources = [], None, []
    for cond in conditions:
        col = _numeric(cols, cond.get("source"), "columna de una condición")
        op = OPS.get(cond.get("op"))
        try:
            value = float(cond.get("value"))
        except (TypeError, ValueError):
            raise IndicatorProblem("El valor de cada condición debe ser un número.")
        if op is None or not np.isfinite(value):
            raise IndicatorProblem("Condición no válida.")
        met.append(op(col["data"], value).fillna(False))
        has = col["data"].notna()
        complete = has if complete is None else (complete & has)
        sources.append(col["name"])
    frame = pd.concat(met, axis=1)
    ok = frame.all(axis=1) if d.get("mode") == "all" else frame.any(axis=1)
    result = pd.Series(np.where(ok, labels[0], labels[1]), index=ok.index, dtype=object).where(complete, None)
    result = _with_missing(result, complete, missing_label)
    order = labels + ([missing_label] if missing_label else [])
    return {"kind": "cat", "data": result, "values": set(order), "order": order, "sources": sources}


def _ratio(cols: dict[str, dict], d: dict) -> dict:
    a = _numeric(cols, d.get("a"), "numerador")
    b = _numeric(cols, d.get("b"), "divisor")
    power = 2 if d.get("power") == 2 else 1
    try:
        scale = float(d.get("b_scale") or 1)
    except (TypeError, ValueError):
        scale = 1.0
    if not np.isfinite(scale) or scale <= 0:
        raise IndicatorProblem("El ajuste del divisor debe ser un número mayor que cero.")
    divisor = (b["data"] / scale) ** power
    divisor = divisor.where(divisor != 0)          # dividir entre cero deja «sin dato»
    data = (a["data"] / divisor).astype(float)
    data = data.where(np.isfinite(data))
    zero = int(((b["data"] == 0) & a["data"].notna()).sum())
    return {"kind": "num", "data": data, "values": set(), "sources": [a["name"], b["name"]], "zero_division": zero}


BUILDERS = {"threshold": _threshold, "combine": _combine, "ratio": _ratio}


def signature(d: dict) -> str:
    """Huella de la REGLA (cortes, nombres de grupos, operación), sin nombres de columnas.
    Dos indicadores con la misma huella están definidos igual."""
    kind = d.get("type")
    if kind == "ratio":
        rule: dict[str, Any] = {"t": "ratio", "p": 2 if d.get("power") == 2 else 1, "s": float(d.get("b_scale") or 1)}
    elif kind == "combine":
        rule = {"t": "combine", "m": "all" if d.get("mode") == "all" else "any",
                "c": [[c.get("op"), float(c.get("value") or 0)] for c in d.get("conditions") or []],
                "l": [_text(v, 60) for v in d.get("labels") or []], "x": _text(d.get("missing_label"), 60)}
    else:
        by = d.get("by") or {}
        rule = {"t": "threshold", "c": [float(v) for v in d.get("cuts") or []],
                "l": [_text(v, 60) for v in d.get("labels") or []], "x": _text(d.get("missing_label"), 60),
                "b": sorted([sorted(str(v) for v in c.get("values") or []), [float(v) for v in c.get("cuts") or []]]
                            for c in by.get("cases") or [])}
    return json.dumps(rule, ensure_ascii=False, sort_keys=True)


def build_indicators(cols: dict[str, dict], definitions: list[dict] | None,
                     non_numeric: dict[str, int] | None = None) -> tuple[dict[str, dict], list[dict]]:
    """Calcula los indicadores que se pueden armar con estas columnas.

    Devuelve (columnas nuevas, estado de cada indicador). Un indicador al que le
    falta una columna aquí no rompe nada: queda fuera y se informa el motivo.
    Un indicador puede apoyarse en otro definido antes (por ejemplo, un umbral
    sobre una razón)."""
    non_numeric = non_numeric or {}
    extra: dict[str, dict] = {}
    status: list[dict] = []
    seen_names: set[str] = set()
    for d in (definitions or [])[:MAX_INDICATORS]:
        name = _text(d.get("name"))
        entry = {"id": _text(d.get("id"), 40), "name": name, "available": False, "detail": ""}
        status.append(entry)
        try:
            if not name:
                raise IndicatorProblem("El indicador necesita un nombre.")
            if name in RESERVED or name in cols or name in seen_names:
                raise IndicatorProblem(f"Ya existe una columna llamada «{name}»: usa otro nombre para el indicador.")
            builder = BUILDERS.get(d.get("type"))
            if builder is None:
                raise IndicatorProblem("Tipo de indicador no válido.")
            built = builder({**cols, **extra}, d)
        except IndicatorProblem as exc:
            entry["detail"] = str(exc)
            continue
        seen_names.add(name)
        # columnas del archivo que hay detrás (también a través de otro indicador)
        roots: list[str] = []
        for source in built["sources"]:
            for root in (extra[source]["roots"] if source in extra else [source]):
                if root not in roots:
                    roots.append(root)
        missing_numbers = sum(int(non_numeric.get(r, 0) or 0) for r in roots)
        extra[name] = {
            "name": name, "kind": built["kind"], "data": built["data"], "values": built["values"],
            "indicator": signature(d), "roots": roots, "non_numeric": missing_numbers,
            **({"order": built["order"]} if "order" in built else {}),
        }
        entry.update(available=True, kind=built["kind"], roots=roots, non_numeric=missing_numbers,
                     zero_division=built.get("zero_division", 0))
    return extra, status


def indicator_columns_meta(extra: dict[str, dict], rows: int, sheet: str = "") -> list[dict[str, Any]]:
    """Descripción de los indicadores en el formato que usa el constructor de gráficos."""
    total = rows or 1
    out = []
    for name, col in extra.items():
        data = col["data"]
        non_null = int(data.notna().sum())
        info: dict[str, Any] = {
            "id": f"{sheet}::indicador::{name}",
            "name": name,
            "sheet": sheet,
            "inferred_type": "numeric" if col["kind"] == "num" else "categorical",
            "non_null_count": non_null,
            "null_count": int(len(data) - non_null),
            "excluded_non_numeric_count": col["non_numeric"],
            "fill_rate": round(non_null / total, 4),
            "unique_count": int(data.nunique()),
            "chartable": True,
            "values": list(col["order"]) if col["kind"] == "cat" else None,
            "min": None, "max": None, "note": None,
            "indicator": True,
            "sources": col["roots"],
        }
        present = data.dropna()
        if col["kind"] == "num" and not present.empty:
            info["min"], info["max"] = round(float(present.min()), 4), round(float(present.max()), 4)
        out.append(info)
    return out
