"""
Motor de consultas del constructor de gráficos (tipo Power BI).

Recibe: eje X, valor Y (conteo o columna numérica + operación), "dividir por",
filtros, Top N y orden. Devuelve SOLO datos agregados; los grupos con menos de
MIN_GROUP personas se ocultan (valor null) para que nadie pueda ser identificado.
Toda entrada se valida contra columnas/valores conocidos: no hay eval ni consultas de texto.
"""
from __future__ import annotations

import math
import re
from typing import Any

import numpy as np
import pandas as pd

from app.services.privacy import clean_text, norm

MIN_GROUP = 3
MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]
RE_AGE = re.compile(r"\b(edad|age|anos)\b")


class QueryError(ValueError):
    """Error con mensaje seguro para el usuario."""


def _num(x, nd=2):
    if x is None:
        return None
    x = float(x)
    if math.isnan(x) or math.isinf(x):
        return None
    return round(x, nd)



def ord_label(v) -> str:
    return str(int(v)) if float(v).is_integer() else f"{v:g}".replace(".", ",")


def _nice_step(raw: float, integer: bool) -> float:
    if raw <= 0:
        return 1
    mag = 10 ** math.floor(math.log10(raw))
    for m in (1, 2, 2.5, 5, 10):
        step = m * mag
        if step >= raw and (not integer or float(step).is_integer()):
            return step
    return 10 * mag


def num_bins(name: str, v: pd.Series) -> list[tuple[float, float, str]]:
    """Rangos 'bonitos' para una columna numérica: [(desde, hasta, etiqueta)]."""
    integer = bool((v % 1 == 0).all())
    lo, hi = float(v.min()), float(v.max())
    if lo == hi:
        return [(-math.inf, math.inf, ord_label(lo))]
    if RE_AGE.search(norm(name)) and hi - lo >= 25 and lo >= 0:
        groups = [(0, 12, "0–11"), (12, 18, "12–17"), (18, 30, "18–29"), (30, 45, "30–44"),
                  (45, 65, "45–64"), (65, 10_000, "65+")]
        return [(a, b, lab) for a, b, lab in groups if b > lo and a <= hi]
    step = _nice_step((hi - lo) / 7, integer)
    start = math.floor(lo / step) * step
    edges = [start]
    while edges[-1] <= hi:
        edges.append(round(start + step * len(edges), 10))
    bins, seen = [], set()
    for a, b in zip(edges[:-1], edges[1:]):
        a2, b2 = max(a, lo), min(b, hi + (1 if integer else 0))
        if integer:
            lab = f"{int(a2)}" if int(b2) - 1 <= int(a2) else f"{int(a2)}–{int(b2) - 1}"
        else:
            lab = f"{_num(a2):g}–{_num(b2):g}".replace(".", ",")
        while lab in seen:
            lab += " "
        seen.add(lab)
        bins.append((a, b, lab))
    return bins


def assign_bins(s: pd.Series, bins) -> pd.Series:
    labels = [b[2] for b in bins]
    if len(bins) == 1:
        return pd.Series(np.where(s.notna(), labels[0], None), index=s.index, dtype=object)
    edges = [bins[0][0]] + [b[1] for b in bins]
    return pd.cut(s, edges, right=False, labels=labels).astype(object).where(lambda x: x.notna(), None)


def date_bins(dt: pd.Series) -> tuple[pd.Series, list[str], str]:
    d = dt.dropna()
    if d.empty:
        return pd.Series(dtype=object), [], "mensual"
    span = (d.max().year - d.min().year) * 12 + d.max().month - d.min().month
    if span > 36:
        lab = dt.dt.year.map(lambda y: None if pd.isna(y) else str(int(y)))
        order = [str(y) for y in range(int(d.min().year), int(d.max().year) + 1)]
        return lab, order, "anual"
    fmt = lambda p: f"{MESES[p.month - 1]} {str(p.year)[2:]}"
    per = dt.dt.to_period("M")
    lab = per.map(lambda p: None if pd.isna(p) else fmt(p))
    order = [fmt(p) for p in pd.period_range(d.min().to_period("M"), d.max().to_period("M"), freq="M")]
    return lab, order, "mensual"



CHARTS = {"bar", "barh", "stacked", "line", "donut", "heatmap", "table"}
AGGS = {"count": "Cantidad de registros", "mean": "Promedio", "sum": "Suma",
        "median": "Mediana", "min": "Mínimo", "max": "Máximo"}
ORDERS = {"desc", "asc", "natural"}
MAX_SERIES = 8
MAX_MATRIX_COLS = 16   # v7 · la matriz admite más columnas que una leyenda de colores
MAX_X = 40
RE_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _to_float(v) -> float | None:
    try:
        f = float(str(v).replace(",", ".")[:30])
        return f if math.isfinite(f) else None
    except (TypeError, ValueError):
        return None


def _group(col: dict, idx) -> tuple[pd.Series, list[str], bool]:
    """Etiquetas de agrupación para una columna + orden natural + si el orden es 'natural'."""
    data = col["data"].loc[idx]
    kind = col["kind"]
    if kind == "cat":
        present = data.dropna().unique().tolist()
        if col.get("order"):   # v6 · indicador: sus grupos van en el orden en que se definieron
            return data, [v for v in col["order"] if v in present], True
        order = sorted([v for v in present if v != "Otros"], key=str.casefold)
        if "Otros" in present:
            order.append("Otros")
        return data, order, False
    if kind == "ord":
        lab = data.map(lambda v: None if pd.isna(v) else ord_label(v))
        order = [ord_label(v) for v in sorted(data.dropna().unique())]
        return lab, order, True
    if kind == "num":
        full = col["data"].dropna()
        bins = num_bins(col["name"], full)
        return assign_bins(data, bins), [b[2] for b in bins], True
    lab, order, _ = date_bins(data)
    return lab, order, True


def _bounds(col: dict, idx, labels: list[str]) -> list[dict | None] | None:
    """v7 · Límites de cada rango de una columna numérica o de fechas, para poder
    filtrar por la celda elegida en la matriz. None si la columna es de categorías."""
    if col["kind"] == "num":
        edge = lambda v: None if math.isinf(v) else v
        found = {lab: {"from": edge(a), "to": edge(b)} for a, b, lab in num_bins(col["name"], col["data"].dropna())}
    elif col["kind"] == "date":
        data = col["data"].loc[idx]
        lab, _, step = date_bins(data)
        found = {}
        for text, value in zip(lab, data):
            if text is not None and text not in found and not pd.isna(value):
                per = value.to_period("Y" if step == "anual" else "M")
                found[text] = {"from": per.start_time.date().isoformat(), "to": per.end_time.date().isoformat()}
    else:
        return None
    return [found.get(v) for v in labels]


def apply_limits(cols: dict, limits) -> dict:
    """v7 · Un valor imposible (glicemia 0, sistólica 11) es un error de digitación:
    queda sin dato para que no estire la escala ni cambie los promedios.
    limits: {columna: [mínimo, máximo]}, de las columnas que mapeó el usuario."""
    out = dict(cols)
    for name, pair in (limits or {}).items():
        col = cols.get(str(name))
        if col is None or col["kind"] != "num" or not isinstance(pair, (list, tuple)) or len(pair) != 2:
            continue
        lo, hi = _to_float(pair[0]), _to_float(pair[1])
        bad = pd.Series(False, index=col["data"].index)
        if lo is not None:
            bad |= (col["data"] < lo).fillna(False)
        if hi is not None:
            bad |= (col["data"] > hi).fillna(False)
        if bad.any():
            # una columna puede pasar dos veces (antes y después de los indicadores)
            before = col.get("impossible")
            out[name] = {**col, "data": col["data"].where(~bad), "impossible": bad if before is None else (before | bad)}
    return out


def _filter_mask(cols: dict, filters) -> pd.Series:
    any_col = next(iter(cols.values()))["data"]
    mask = pd.Series(True, index=any_col.index)
    if not isinstance(filters, list) or len(filters) > 10:
        raise QueryError("Filtros no válidos.")
    for f in filters:
        if not isinstance(f, dict):
            raise QueryError("Filtros no válidos.")
        col = cols.get(str(f.get("col", "")))
        if not col:
            raise QueryError("Filtro sobre una columna no válida.")
        op, data = f.get("op"), col["data"]
        if col["kind"] in ("cat", "ord"):
            if op not in ("in", "not_in"):
                raise QueryError("Operación de filtro no válida.")
            raw = f.get("values") or []
            if not isinstance(raw, list):
                raise QueryError("Filtros no válidos.")
            vals = [str(v) for v in raw[:300] if str(v) in col["values"]]  # solo valores conocidos
            if not vals:
                continue
            lab = data if col["kind"] == "cat" else data.map(lambda v: None if pd.isna(v) else ord_label(v))
            m = lab.isin(vals)
            mask &= m if op == "in" else (~m & lab.notna())
        elif col["kind"] == "num":
            a, b = _to_float(f.get("value")), _to_float(f.get("value2"))
            ops = {"gt": lambda: data > a, "gte": lambda: data >= a, "lt": lambda: data < a,
                   "lte": lambda: data <= a, "eq": lambda: data == a,
                   "between": lambda: data.between(min(a, b), max(a, b))}
            if op not in ops:
                raise QueryError("Operación de filtro no válida.")
            if a is None or (op == "between" and b is None):
                continue
            mask &= ops[op]().fillna(False)
        else:  # fecha
            va, vb = str(f.get("value", ""))[:10], str(f.get("value2", ""))[:10]
            da = pd.Timestamp(va) if RE_DATE.match(va) else None
            db = pd.Timestamp(vb) if RE_DATE.match(vb) else None
            if op == "gte" and da is not None:
                mask &= (data >= da).fillna(False)
            elif op == "lte" and da is not None:
                mask &= (data <= da).fillna(False)
            elif op == "between" and da is not None and db is not None:
                mask &= data.between(min(da, db), max(da, db)).fillna(False)
            elif op not in ("gte", "lte", "between"):
                raise QueryError("Operación de filtro no válida.")
    return mask


def run_query(sheets: list[dict], q: dict) -> dict:
    if not isinstance(q, dict):
        raise QueryError("Consulta no válida.")
    try:
        sheet = sheets[int(q.get("sheet", 0))]
    except (ValueError, TypeError, IndexError):
        raise QueryError("Hoja no válida.")
    cols = sheet["cols"]

    def col(key):
        c = cols.get(str(key))
        if not c:
            raise QueryError("Columna no válida.")
        return c

    chart = q.get("chart") if q.get("chart") in CHARTS else "bar"
    xk = str(q.get("x", ""))
    x = col(xk)
    sk = q.get("series") or None
    if chart == "donut":
        sk = None
    s = None
    if sk:
        if str(sk) == xk:
            raise QueryError("«Dividir por» debe ser una columna distinta al eje X.")
        s = col(sk)
    if chart == "heatmap" and s is None:
        raise QueryError("El mapa de calor necesita una columna en «Dividir por».")

    agg = q.get("agg") if q.get("agg") in AGGS else "count"
    yk = q.get("y") or "count"
    ycol = None
    if yk == "count":
        agg = "count"
    else:
        ycol = col(yk)
        if ycol["kind"] not in ("num", "ord"):
            raise QueryError("El valor (Y) debe ser una columna numérica.")
        if agg == "count":
            agg = "mean"
    pct = bool(q.get("pct")) and agg in ("count", "sum")
    try:
        top = max(0, min(50, int(q.get("top") or 0)))
    except (TypeError, ValueError):
        top = 0
    order = q.get("order") if q.get("order") in ORDERS else None

    mask = _filter_mask(cols, q.get("filters") or [])
    idx = mask[mask].index
    xl, xorder, x_natural = _group(x, idx)
    d = pd.DataFrame({"x": xl})
    if s is not None:
        sl, sorder, s_natural = _group(s, idx)
        d["s"] = sl
    if ycol is not None:
        d["y"] = pd.to_numeric(ycol["data"].loc[idx], errors="coerce")
    d = d.dropna(subset=["x"] + (["s"] if s is not None else []))
    total = int(len(d))
    if total == 0:
        return {"ok": True, "empty": True, "labels": [], "series": [], "total": 0,
                "message": "No hay registros que cumplan los filtros."}

    # Leyenda: máximo 8 grupos (el resto se junta en "Otros")
    series_names = [None]
    if s is not None:
        sc = d["s"].value_counts()
        max_series = MAX_MATRIX_COLS if chart == "heatmap" else MAX_SERIES
        if len(sc) > max_series:
            keep = set(sc.index[: max_series - 1])
            d["s"] = d["s"].where(d["s"].isin(keep), "Otros")
            sc = d["s"].value_counts()
        present = set(sc.index)
        if s_natural:
            series_names = [v for v in sorder if v in present]
            if "Otros" in present and "Otros" not in series_names:
                series_names.append("Otros")
        else:
            series_names = [v for v in sc.index if v != "Otros"] + (["Otros"] if "Otros" in present else [])

    keys = ["x", "s"] if s is not None else ["x"]
    g = d.groupby(keys, sort=False)
    n = g.size()
    if agg == "count":
        val, nn = n.astype(float), n
    else:
        val, nn = getattr(g["y"], agg)(), g["y"].count()

    # Ranking de X (para Top N y orden)
    if agg == "count":
        rank = d.groupby("x").size().astype(float)
    elif agg == "sum":
        rank = d.groupby("x")["y"].sum()
    else:
        rank = d.groupby("x")["y"].agg(agg)
    present_x = [v for v in xorder if v in rank.index]
    order = order or ("natural" if x_natural else "desc")
    hidden_x = 0
    if top:
        ranked = rank.sort_values(ascending=(order == "asc")).index.tolist()
        chosen = set(ranked[:top])
        hidden_x = len(present_x) - len(chosen & set(present_x))
        present_x = [v for v in present_x if v in chosen]
    elif len(present_x) > MAX_X:
        chosen = set(rank.sort_values(ascending=False).index[:MAX_X])
        hidden_x = len(present_x) - MAX_X
        present_x = [v for v in present_x if v in chosen]
    if order in ("desc", "asc"):
        present_x.sort(key=lambda v: (rank.get(v, 0) if pd.notna(rank.get(v, 0)) else -1),
                       reverse=(order == "desc"))

    suppressed = 0
    visible = 0
    out_series = []
    for sname in series_names:
        values = []
        flags = []
        for xv in present_x:
            k = (xv, sname) if s is not None else xv
            cnt = int(nn.get(k, 0)) if k in nn.index else 0
            if cnt == 0:
                values.append(0 if agg in ("count", "sum") else None)
                flags.append("" if agg in ("count", "sum") else "nd")
                continue
            if cnt < MIN_GROUP:
                suppressed += 1
                values.append(None)   # grupo muy pequeño: se oculta
                flags.append("s")
                continue
            visible += 1
            flags.append("")
            v = float(val.get(k))
            if pct:
                v = v / (float(d["y"].sum()) if agg == "sum" else total) * 100
            values.append(_num(v, 2))
        out_series.append({"name": clean_text(sname, 40) if sname is not None else
                           (AGGS[agg] if agg == "count" else f"{AGGS[agg]} de {ycol['name']}"),
                           "values": values, "flags": flags})   # '' · 's': oculto por tener menos de 3 · 'nd': sin dato

    # v6 · si todos los grupos son muy pequeños no queda nada que dibujar: se explica por qué
    nothing_to_show = {}
    if visible == 0 and suppressed > 0:
        grupos = "el único grupo tiene" if suppressed == 1 else f"los {suppressed} grupos tienen"
        nothing_to_show = {
            "all_suppressed": True,
            "message": (
                f"Hay {total} {'registro' if total == 1 else 'registros'} con esta configuración, pero {grupos} "
                f"menos de {MIN_GROUP} y se ocultan por privacidad. Prueba quitando un filtro o agrupando por otra columna."
            ),
        }

    # v6 · valores que no son números dentro de la columna medida: se informan y no entran al cálculo
    non_numeric = int((sheet.get("non_numeric") or {}).get(ycol["name"], 0)) if ycol is not None else 0
    if non_numeric > 0:
        nothing_to_show["y_non_numeric"] = non_numeric

    # v7 · valores imposibles de las columnas de este gráfico, dentro de lo filtrado
    wrong = pd.Series(False, index=idx)
    for used in (x, s, ycol):
        if used is not None and used.get("impossible") is not None:
            wrong |= used["impossible"].loc[idx]
    if wrong.any():
        nothing_to_show["impossible"] = int(wrong.sum())

    return {
        **nothing_to_show,
        "ok": True, "chart": chart, "labels": [clean_text(v, 40) for v in present_x],
        "series": out_series, "total": total, "filtered_out": int(sheet["rows"] - len(idx)),
        "suppressed": suppressed, "hidden_x": hidden_x, "pct": pct, "agg": agg,
        "y_label": ("Porcentaje del total" if pct else
                    AGGS["count"] if agg == "count" else f"{AGGS[agg]} de {ycol['name']}"),
        "x_label": x["name"], "series_label": s["name"] if s is not None else None,
        "unit": "%" if pct else "",
        "x_bounds": _bounds(x, idx, present_x),
        "series_bounds": _bounds(s, idx, series_names) if s is not None else None,
    }



# --------------------------------------------------------------------------- #
# Adaptador: sesión de Enrique (cleaned_columns + columns_meta) -> columnas tipadas
# --------------------------------------------------------------------------- #
KIND_BY_TYPE = {"numeric": "num", "categorical": "cat", "date": "date"}


def column_store(sheet) -> dict[str, dict[str, Any]]:
    """Convierte una hoja parseada en {nombre: {name, kind, data, values}} (solo columnas graficables)."""
    cache = getattr(sheet, "_query_cache", None)
    if cache is not None:
        return cache
    out: dict[str, dict[str, Any]] = {}
    for col in sheet.columns_order:
        meta = sheet.columns_meta.get(col) or {}
        kind = KIND_BY_TYPE.get(meta.get("inferred_type"))
        if not kind:
            continue
        vals = sheet.cleaned_columns.get(col) or []
        if kind == "num":
            data = pd.to_numeric(pd.Series(vals, dtype=object), errors="coerce").astype(float)
            data = data.where(np.isfinite(data))
        elif kind == "date":
            data = pd.to_datetime(pd.Series(vals, dtype=object), errors="coerce")
        else:
            data = pd.Series(vals, dtype=object).where(lambda s: s.notna(), None)
        out[col] = {"name": col, "kind": kind, "data": data,
                    "values": set(meta.get("values") or [])}
    try:
        object.__setattr__(sheet, "_query_cache", out)
    except Exception:
        pass
    return out


def query_session(session, q: dict) -> dict:
    if not isinstance(q, dict):
        raise QueryError("Consulta no válida.")
    sheet = session.sheets.get(str(q.get("sheet_name", "")))
    if sheet is None:
        raise QueryError("Hoja no válida.")
    cols = column_store(sheet)
    if not cols:
        raise QueryError("La hoja no tiene columnas graficables.")
    non_numeric = _non_numeric_counts(sheet, cols)
    cols, non_numeric = _with_indicators(apply_limits(cols, q.get("limits")), non_numeric, q.get("indicators"), sheet.sheet_name)
    cols = apply_limits(cols, q.get("limits"))   # también a los calculados (IMC)
    store = [{"name": sheet.sheet_name, "rows": len(sheet.raw_rows), "cols": cols, "non_numeric": non_numeric}]
    return run_query(store, {**q, "sheet": 0})


def _with_indicators(cols: dict, non_numeric: dict[str, int], definitions,
                     sheet: str | None = None) -> tuple[dict, dict[str, int]]:
    """v6 · Suma a las columnas los indicadores definidos por el usuario que se pueden calcular aquí."""
    if not definitions:
        return cols, non_numeric
    from app.services.indicators import build_indicators

    extra, _ = build_indicators(cols, definitions, non_numeric, sheet)
    return {**cols, **extra}, {**non_numeric, **{name: col["non_numeric"] for name, col in extra.items()}}


def _non_numeric_counts(sheet, cols) -> dict[str, int]:
    return {
        name: int((sheet.columns_meta.get(name) or {}).get("excluded_non_numeric_count", 0) or 0)
        for name, col in cols.items() if col["kind"] == "num"
    }


def query_union(session, q: dict) -> dict:
    """v6 · La misma consulta sobre varias hojas unidas (campo extra «Hoja»).
    q["sheets"]: hojas que entran. q["variables"]: columnas unidas pedidas por el usuario."""
    from app.services.sheet_union import build_union

    union = build_union(session, q.get("sheets") or [], q.get("variables") or [])
    cols, non_numeric = _with_indicators(
        apply_limits(union["cols"], q.get("limits")), {m["name"]: m["non_numeric"] for m in union["meta"]}, q.get("indicators"))
    cols = apply_limits(cols, q.get("limits"))
    store = [{"name": "Hojas unidas", "rows": union["rows"], "cols": cols, "non_numeric": non_numeric}]
    result = run_query(store, {**q, "sheet": 0})
    result["sheets"] = union["sheets"]
    return result
