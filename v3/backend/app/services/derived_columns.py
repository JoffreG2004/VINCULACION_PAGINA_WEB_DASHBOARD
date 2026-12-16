"""
v7 · Columnas que se calculan a partir de un texto que el usuario mapeó.

«Estado de ayuno» lee cómo se anotó la última comida («Ayunas», «Hace 2 horas»,
«1h 30m») y la reduce a tres grupos. Es prudente a propósito: una hora de reloj
(«07:00») no dice cuánto tiempo pasó hasta la medición, así que queda como «Ayuno
no confirmado», igual que una celda vacía o un texto que no se entiende.
"""
from __future__ import annotations

import re
from typing import Any, Callable

from app.services.privacy import norm
from app.services.session_store import ParsedWorkbookSession

FASTING_COLUMN = "Estado de ayuno"
FASTED = "En ayunas (8 h o más)"
ATE = "Comió hace menos de 8 h"
UNKNOWN = "Ayuno no confirmado"
FASTING_VALUES = [FASTED, ATE, UNKNOWN]
FASTING_HOURS = 8      # ADA: sin consumo calórico durante al menos 8 horas

_WORDS = {
    "un": 1, "una": 1, "uno": 1, "dos": 2, "tres": 3, "cuatro": 4, "cinco": 5, "seis": 6, "siete": 7,
    "ocho": 8, "nueve": 9, "diez": 10, "once": 11, "doce": 12, "trece": 13, "catorce": 14, "quince": 15,
    "veinte": 20, "treinta": 30, "cuarenta": 40,
}
_RE_FASTED = re.compile(r"\bayun(as|o)\b")
_RE_NOT_FASTED = re.compile(r"\b(no|sin|nada de|rompio)\b.{0,12}\bayun(as|o)\b")
_RE_CLOCK = re.compile(r"\d{1,2}\s*:\s*\d{2}|\b(am|pm|a m|p m|ayer|anterior|anoche|manana|tarde|noche)\b")
_RE_HOURS = re.compile(r"(\d+(?:[.,]\d+)?)\s*(?:horas?|hrs?|hs?)(?![a-z])")
_RE_MINUTES = re.compile(r"(\d+)\s*(?:minutos?|mins?|m)(?![a-z])")


class DeriveError(ValueError):
    """Mensaje apto para el usuario."""


def fasting_state(value: Any) -> str:
    raw = str(value or "").strip().lower()
    if not raw:
        return UNKNOWN
    text = norm(raw)
    if _RE_NOT_FASTED.search(text):
        return UNKNOWN
    if _RE_FASTED.search(text):
        # «ayunas, hace 3 horas» se contradice: no se da por confirmado
        short = [float(v.replace(",", ".")) for v in _RE_HOURS.findall(raw)]
        return UNKNOWN if any(h < FASTING_HOURS for h in short) else FASTED
    if _RE_CLOCK.search(raw) or _RE_CLOCK.search(text):
        return UNKNOWN
    text = re.sub(r"\b[a-z]+\b", lambda m: str(_WORDS.get(m.group(0), m.group(0))), raw.replace(",", "."))
    hours = [float(v) for v in _RE_HOURS.findall(text)]
    minutes = [int(v) for v in _RE_MINUTES.findall(text)]
    half = bool(re.search(r"\bmedia\b", text))
    if not hours and not minutes:
        # «hora y media», «media hora»
        if re.search(r"\bhora\b", text):
            return ATE
        return UNKNOWN
    if len(hours) > 1 or len(minutes) > 1:
        return UNKNOWN                      # «2 horas o 10 horas»: no está claro
    total = sum(hours) + sum(minutes) / 60 + (0.5 if half and hours else 0)
    return FASTED if total >= FASTING_HOURS else ATE


def derive_columns(session: ParsedWorkbookSession, items: list[dict], serialize: Callable[[Any], Any]) -> dict[str, Any]:
    """Deja «Estado de ayuno» solo en las hojas pedidas. Si algo no es válido no se cambia nada."""
    targets = []
    for item in items:
        sheet = session.sheets.get(item["sheet_name"])
        if sheet is None or item["column"] not in sheet.columns_meta:
            raise DeriveError(f"La columna «{item['column']}» ya no está en la hoja «{item['sheet_name']}».")
        current = sheet.columns_meta.get(FASTING_COLUMN)
        if item["column"] == FASTING_COLUMN or (current and not current.get("mapped")):
            raise DeriveError(f"La hoja «{item['sheet_name']}» ya trae una columna llamada «{FASTING_COLUMN}».")
        targets.append((sheet, item["column"]))

    # hojas que ya no tienen mapeada la última comida: se quita su columna calculada
    kept = {sheet.sheet_name for sheet, _ in targets}
    for sheet in session.sheets.values():
        if sheet.sheet_name in kept or not (sheet.columns_meta.get(FASTING_COLUMN) or {}).get("mapped"):
            continue
        sheet.columns_meta.pop(FASTING_COLUMN)
        sheet.cleaned_columns.pop(FASTING_COLUMN, None)
        for order in (sheet.columns_order, sheet.full_order):
            if FASTING_COLUMN in order:
                order.remove(FASTING_COLUMN)
        for row in sheet.raw_rows:
            row.pop(FASTING_COLUMN, None)
        object.__setattr__(sheet, "_query_cache", None)

    out = []
    for sheet, source in targets:
        values = [fasting_state(serialize(row.get(source))) for row in sheet.raw_rows]
        present = [v for v in FASTING_VALUES if v in values]
        meta = {
            "id": f"{sheet.sheet_name}::{FASTING_COLUMN}",
            "name": FASTING_COLUMN,
            "sheet": sheet.sheet_name,
            "inferred_type": "categorical",
            "non_null_count": len(values),
            "null_count": 0,
            "excluded_non_numeric_count": 0,
            "fill_rate": 100.0 if values else 0.0,
            "unique_count": len(present),
            "is_derived": True,
            "auto_named": False,
            "chartable": True,
            "recommended_charts": ["pie", "bar"],
            "note": f"Calculada a partir de «{source}».",
            "values": present,
            "mapped": True,
        }
        sheet.columns_meta[FASTING_COLUMN] = meta
        sheet.cleaned_columns[FASTING_COLUMN] = values
        for order in (sheet.columns_order, sheet.full_order):
            if FASTING_COLUMN not in order:
                order.append(FASTING_COLUMN)
        for row, value in zip(sheet.raw_rows, values):
            row[FASTING_COLUMN] = value
        object.__setattr__(sheet, "_query_cache", None)
        out.append({"sheet_name": sheet.sheet_name, "columns": [{k: v for k, v in meta.items() if k != "mapped"}]})
    return {"sheets": out}
