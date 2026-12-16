import math
import uuid
from datetime import date, datetime, time
from typing import Any

from fastapi import APIRouter, File, HTTPException, Response, UploadFile
import pandas as pd

from app.models.schemas import (
    ChartRequest,
    ChartResponse,
    ColumnMeta,
    HiddenColumn,
    HiddenColumnsRequest,
    HiddenColumnsResponse,
    HiddenSheetColumns,
    PreviewRequest,
    PreviewResponse,
    CompareRequest,
    CompareSourcesRequest,
    DeriveRequest,
    QueryRequest,
    IndicatorsRequest,
    UnionRequest,
    SessionStatusResponse,
    SheetMeta,
    SheetPreview,
    UploadResponse,
)
from app.services.chart_engine import chart_engine
from app.services.comparison import compare_sources, find_repeated_sheets
from app.services.data_cleaner import DataCleaner
from app.services.excel_parser import ExcelStructureDetector
from app.services.hidden_columns import (
    HiddenColumnError,
    HiddenColumnNeedsConfirmation,
    apply_changes,
    build_hidden_columns,
    describe,
)
from app.services.privacy import filter_sensitive_columns
from app.services.query_engine import QueryError, query_session, query_union
from app.services.derived_columns import DeriveError, derive_columns
from app.services.indicators import build_indicators, indicator_columns_meta
from app.services.sheet_union import build_union, describe_sheets, sheet_columns, union_columns_meta
from app.services.session_store import (
    ParsedSheetData,
    ParsedWorkbookSession,
    session_store,
)

router = APIRouter(prefix="/api/excel", tags=["excel"])

_detector = ExcelStructureDetector()
_cleaner = DataCleaner()
MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # v3: límite de tamaño del archivo


def _serialize_cell(value: Any) -> Any:
    if value is None:
        return None
    if isinstance(value, float) and math.isnan(value):
        return None
    if isinstance(value, pd.Timestamp):
        if pd.isna(value):
            return None
        return value.strftime("%d/%m/%Y")
    if isinstance(value, datetime):
        return value.strftime("%d/%m/%Y")
    if isinstance(value, date):
        return value.strftime("%d/%m/%Y")
    if isinstance(value, time):
        return value.strftime("%H:%M")
    if isinstance(value, float) and value.is_integer():
        return int(value)
    return value


@router.post("/inspect", response_model=UploadResponse)
@router.post("/upload", response_model=UploadResponse)
async def upload_excel(file: UploadFile = File(...)) -> UploadResponse:
    file_name = file.filename or "archivo.xlsx"
    lower_name = file_name.lower()
    if not (lower_name.endswith(".xlsx") or lower_name.endswith(".xls") or lower_name.endswith(".xlsm")):
        raise HTTPException(
            status_code=400,
            detail="Formato no compatible. Sube un archivo Excel (.xlsx o .xls).",
        )

    file_bytes = await file.read(MAX_UPLOAD_BYTES + 1)
    if not file_bytes:
        raise HTTPException(status_code=400, detail="El archivo está vacío.")
    if len(file_bytes) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=400, detail="El archivo supera el límite de 10 MB.")

    try:
        raw_tables = _detector.parse_workbook(file_bytes, file_name)
    except Exception as exc:
        # v3: no se envían detalles internos del error al navegador
        raise HTTPException(
            status_code=400,
            detail="No se pudo leer el archivo Excel. Verifica que no esté dañado o protegido.",
        ) from exc

    if not raw_tables:
        raise HTTPException(
            status_code=400,
            detail="No se detectaron hojas con tablas de datos válidas en el archivo.",
        )

    file_id = str(uuid.uuid4())
    session_sheets: dict[str, ParsedSheetData] = {}
    sheet_order: list[str] = []
    sheets_meta: list[SheetMeta] = []
    total_columns = 0
    total_records = 0
    hidden_total = 0
    hidden_detail: list[HiddenSheetColumns] = []
    pending_sheets: dict[str, ParsedSheetData] = {}

    for table in raw_tables:
        cols_order, cols_meta, cleaned_cols = _cleaner.profile_sheet(
            sheet_name=table.sheet_name,
            columns=table.columns,
            auto_named_columns=table.auto_named_columns,
            rows=table.rows,
        )
        # v3: las columnas con nombres, identificaciones o contactos no se cargan
        sheet_hidden: list[dict[str, Any]] = []
        full_order, full_meta, full_cleaned = cols_order, cols_meta, cleaned_cols
        cols_order, cols_meta, cleaned_cols, hidden = filter_sensitive_columns(
            cols_order, cols_meta, cleaned_cols, table.rows, sheet_hidden
        )
        # v6: las columnas ocultas se conservan aparte en la sesión en memoria,
        # por si el usuario decide habilitar alguna. Ningún otro endpoint las lee.
        hidden_columns = build_hidden_columns(
            sheet_hidden, full_meta, full_cleaned, table.rows, _serialize_cell, group_salt=file_id
        )
        hidden_total += hidden
        if sheet_hidden:
            # v6: se informa el título y el motivo de cada columna oculta (nunca sus valores)
            hidden_detail.append(
                HiddenSheetColumns(
                    sheet_name=table.sheet_name,
                    columns=[HiddenColumn(name=item["name"], reason=item["reason"]) for item in sheet_hidden],
                )
            )
        if not cols_order:
            if hidden_columns:
                pending_sheets[table.sheet_name] = ParsedSheetData(
                    sheet_name=table.sheet_name,
                    header_row=table.header_row,
                    is_possible_summary_sheet=table.is_possible_summary_sheet,
                    warnings=list(table.warnings),
                    columns_order=[],
                    columns_meta={},
                    raw_rows=[{} for _ in table.rows],
                    cleaned_columns={},
                    hidden=hidden_columns,
                    full_order=list(full_order),
                )
            continue

        # Build rows including derived columns so preview works for both original and derived columns
        enriched_rows: list[dict[str, Any]] = []
        for row_idx, raw_row in enumerate(table.rows):
            row_dict: dict[str, Any] = {}
            for col_name in cols_order:
                if col_name in raw_row and cols_meta[col_name].get("inferred_type") != "categorical":
                    row_dict[col_name] = _serialize_cell(raw_row[col_name])
                else:
                    # Derived column
                    row_dict[col_name] = _serialize_cell(cleaned_cols[col_name][row_idx])
            enriched_rows.append(row_dict)

        sheet_warnings = list(table.warnings)
        if table.is_possible_summary_sheet:
            sheet_warnings.append(
                "Esta hoja podría corresponder a un consolidado o resumen de otras hojas."
            )

        parsed_sheet = ParsedSheetData(
            sheet_name=table.sheet_name,
            header_row=table.header_row,
            is_possible_summary_sheet=table.is_possible_summary_sheet,
            warnings=sheet_warnings,
            columns_order=cols_order,
            columns_meta=cols_meta,
            raw_rows=enriched_rows,
            cleaned_columns=cleaned_cols,
            hidden=hidden_columns,
            full_order=list(full_order),
        )
        session_sheets[table.sheet_name] = parsed_sheet
        sheet_order.append(table.sheet_name)

        col_meta_models = [ColumnMeta(**cols_meta[c]) for c in cols_order]
        sheets_meta.append(
            SheetMeta(
                sheet_name=table.sheet_name,
                header_row=table.header_row,
                total_rows=len(enriched_rows),
                is_possible_summary_sheet=table.is_possible_summary_sheet,
                warnings=sheet_warnings,
                columns=col_meta_models,
            )
        )

        total_columns += len(col_meta_models)
        if not table.is_possible_summary_sheet:
            total_records += len(enriched_rows)

    if total_records == 0:
        total_records = sum(len(s.raw_rows) for s in session_sheets.values())

    session = ParsedWorkbookSession(
        file_id=file_id,
        file_name=file_name,
        created_at=0.0,
        sheets=session_sheets,
        sheet_order=sheet_order,
        pending_sheets=pending_sheets,
        all_sheet_order=[t.sheet_name for t in raw_tables],
    )
    import time as _time
    session.created_at = _time.time()
    session_store.save(session)

    return UploadResponse(
        file_id=file_id,
        file_name=file_name,
        total_sheets=len(sheets_meta),
        total_columns=total_columns,
        total_records=total_records,
        sheets=sheets_meta,
        hidden_columns=hidden_total,
        hidden_columns_detail=hidden_detail,
    )


@router.post("/preview", response_model=PreviewResponse)
async def preview_excel(req: PreviewRequest) -> PreviewResponse:
    session = session_store.get(req.file_id)
    if session is None:
        raise HTTPException(
            status_code=404,
            detail="La sesión del archivo expiró o no existe. Vuelve a cargar el Excel.",
        )

    sheets_preview: list[SheetPreview] = []
    total_selected_columns = 0

    for selection in req.selections:
        sheet = session.sheets.get(selection.sheet_name)
        if sheet is None:
            continue

        valid_cols = [c for c in selection.columns if c in sheet.columns_meta]
        if not valid_cols:
            continue

        total_selected_columns += len(valid_cols)
        total_rows = len(sheet.raw_rows)
        sliced = sheet.raw_rows[req.offset : req.offset + req.limit]
        projected_rows = [
            {col: row.get(col) for col in valid_cols}
            for row in sliced
        ]

        sheets_preview.append(
            SheetPreview(
                sheet_name=sheet.sheet_name,
                columns=valid_cols,
                total_rows=total_rows,
                returned_rows=len(projected_rows),
                has_more=(req.offset + len(projected_rows)) < total_rows,
                rows=projected_rows,
            )
        )

    mode = "multi_sheet" if len(sheets_preview) > 1 else "single_sheet"

    return PreviewResponse(
        file_name=session.file_name,
        mode=mode,
        total_selected_columns=total_selected_columns,
        sheets_preview=sheets_preview,
    )


@router.post("/chart", response_model=ChartResponse)
async def generate_chart(req: ChartRequest) -> ChartResponse:
    session = session_store.get(req.file_id)
    if session is None:
        raise HTTPException(
            status_code=404,
            detail="La sesión del archivo expiró o no existe. Vuelve a cargar el Excel.",
        )

    try:
        return chart_engine.generate_chart(session, req)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/query")
async def query_chart(req: QueryRequest) -> dict:
    """v3 · Constructor tipo Power BI: X, Y, operación, dividir por, filtros y Top N.
    Devuelve solo datos agregados; grupos con menos de 3 personas se ocultan."""
    session = session_store.get(req.file_id)
    if session is None:
        raise HTTPException(
            status_code=404,
            detail="La sesión del archivo expiró o no existe. Vuelve a cargar el Excel.",
        )
    try:
        if len(req.sheets) >= 2:
            return query_union(session, req.model_dump())   # v6: varias hojas unidas
        return query_session(session, req.model_dump(exclude={"sheets", "variables"}))
    except QueryError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/indicators")
async def describe_indicators(req: IndicatorsRequest) -> dict:
    """v6 · Indicadores del usuario: en qué hojas (y en la unión de hojas) se puede
    calcular cada uno, y cómo quedan como columnas para el constructor de gráficos.
    Solo títulos, tipos, nombres de grupos y conteos: sin valores de celdas."""
    session = session_store.get(req.file_id)
    if session is None:
        raise HTTPException(
            status_code=404,
            detail="La sesión del archivo expiró o no existe. Vuelve a cargar el Excel.",
        )
    definitions = [i.model_dump() for i in req.indicators]
    out: dict[str, Any] = {"sheets": {}, "union": [], "status": {}}

    def note(where: str, status: list[dict]) -> None:
        for entry in status:
            item = out["status"].setdefault(entry["id"] or entry["name"], {"name": entry["name"], "available": [], "problems": []})
            if entry["available"]:
                item["available"].append(where)
                if entry.get("zero_division"):
                    item["zero_division"] = item.get("zero_division", 0) + entry["zero_division"]
                    # por lugar ('' = hojas unidas): las mismas filas pueden contarse en una hoja y en la unión
                    item.setdefault("zero_division_by_place", {})[where] = entry["zero_division"]
                if entry.get("out_of_range"):
                    item.setdefault("out_of_range_by_place", {})[where] = entry["out_of_range"]
            else:
                item["problems"].append({"where": where, "detail": entry["detail"]})

    for selection in req.sheets:
        sheet = session.sheets.get(selection.sheet_name)
        if sheet is None:
            continue
        cols = sheet_columns(sheet, selection.columns)
        non_numeric = {c: int((sheet.columns_meta.get(c) or {}).get("excluded_non_numeric_count", 0) or 0) for c in cols}
        extra, status = build_indicators(cols, definitions, non_numeric, sheet.sheet_name)
        out["sheets"][sheet.sheet_name] = indicator_columns_meta(extra, len(sheet.raw_rows), sheet.sheet_name)
        note(sheet.sheet_name, status)

    if len(req.union_sheets) >= 2:
        allowed = {s.sheet_name: (None if s.columns is None else set(s.columns)) for s in req.sheets}
        variables = [
            {"name": v.name, "columns": {
                sheet: col for sheet, col in v.columns.items()
                if sheet in allowed and (allowed[sheet] is None or col in allowed[sheet])}}
            for v in req.variables
        ]
        try:
            union = build_union(session, req.union_sheets, variables)
        except QueryError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        extra, status = build_indicators(union["cols"], definitions, {m["name"]: m["non_numeric"] for m in union["meta"]})
        out["union"] = indicator_columns_meta(extra, union["rows"])
        note("", status)   # '' = hojas unidas
    return out


@router.post("/derive")
async def derive_mapped_columns(req: DeriveRequest) -> dict:
    """v7 · Calcula «Estado de ayuno» a partir de la columna de última comida que el
    usuario mapeó. Queda en la sesión en memoria como una columna más. Devuelve su
    descripción, nunca los textos."""
    session = session_store.get(req.file_id)
    if session is None:
        raise HTTPException(
            status_code=404,
            detail="La sesión del archivo expiró o no existe. Vuelve a cargar el Excel.",
        )
    try:
        return derive_columns(session, [i.model_dump() for i in req.items], _serialize_cell)
    except DeriveError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/union")
async def describe_union(req: UnionRequest) -> dict:
    """v6 · Unir hojas de un mismo Excel. Devuelve las hojas pedidas con sus
    columnas (título, tipo, título normalizado) para que el usuario decida qué
    se une, y, si hay dos o más hojas, las columnas unidas ya validadas para el
    constructor de gráficos. Sin valores de celdas fuera de los que ya usa el
    constructor (categorías para filtros)."""
    session = session_store.get(req.file_id)
    if session is None:
        raise HTTPException(
            status_code=404,
            detail="La sesión del archivo expiró o no existe. Vuelve a cargar el Excel.",
        )
    sheets = describe_sheets(session, [s.model_dump() for s in req.sheets])
    out: dict[str, Any] = {"sheets": sheets, "columns": [], "problems": [], "rows": 0}
    if len(sheets) >= 2 and req.variables:
        allowed = {s["sheet_name"]: {c["name"] for c in s["columns"]} for s in sheets}
        variables = []
        for v in req.variables:
            cols = {sheet: col for sheet, col in v.columns.items() if col in allowed.get(sheet, set())}
            variables.append({"name": v.name, "columns": cols})
        try:
            union = build_union(session, [s["sheet_name"] for s in sheets], variables)
        except QueryError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        out.update(columns=union_columns_meta(union), problems=union["problems"], rows=union["rows"])
    return out


@router.post("/hidden-columns", response_model=HiddenColumnsResponse)
async def hidden_columns(req: HiddenColumnsRequest) -> HiddenColumnsResponse:
    """v6 · Columnas que el sistema ocultó por defecto. Sin cambios devuelve su
    estado; con cambios habilita o vuelve a ocultar las indicadas. Lo habilitado
    vale para este archivo, vive en la sesión en memoria y se pierde al expirar.
    Las columnas de identidad o contacto solo se habilitan si el pedido trae la
    confirmación reforzada del usuario (`confirm_identity`)."""
    session = session_store.get(req.file_id)
    if session is None:
        raise HTTPException(
            status_code=404,
            detail="La sesión del archivo expiró o no existe. Vuelve a cargar el Excel.",
        )
    try:
        apply_changes(
            session,
            [(c.column_id, c.visible) for c in req.changes],
            _serialize_cell,
            identity_confirmed=req.confirm_identity,
        )
    except HiddenColumnError as exc:
        raise HTTPException(
            status_code=404,
            detail="Esa columna no existe en este archivo. Vuelve a cargar el Excel e inténtalo de nuevo.",
        ) from exc
    except HiddenColumnNeedsConfirmation as exc:
        raise HTTPException(
            status_code=403,
            detail="Para mostrar columnas que identifican a personas debes confirmarlo de forma expresa.",
        ) from exc
    sheets = describe(session)
    return HiddenColumnsResponse(
        sheets=sheets,
        enabled_count=sum(1 for s in sheets for c in s["columns"] if c["enabled"]),
        identity_enabled_count=sum(
            1 for s in sheets for c in s["columns"] if c["enabled"] and c["level"] == "identity"
        ),
    )


@router.post("/compare/sources")
async def compare_describe(req: CompareSourcesRequest) -> dict:
    """v6 · Fuentes de una comparación: por cada análisis, si su sesión sigue viva
    y las columnas de las hojas pedidas (título, tipo, título normalizado). Avisa
    de hojas repetidas entre archivos; las huellas con que se detectan no salen
    del servidor."""
    sources = []
    loaded = []
    for src in req.sources:
        session = session_store.get(src.file_id)
        selection = [s.model_dump() for s in src.sheets]
        indicators = [i.model_dump() for i in src.indicators]
        sheets = describe_sheets(session, selection, indicators) if session is not None else []
        sources.append({"id": src.id, "active": session is not None, "sheets": sheets})
        loaded.append({"id": src.id, "session": session, "sheets": [s["sheet_name"] for s in sheets]})
    return {"sources": sources, "repeated": find_repeated_sheets(loaded)}


@router.post("/compare")
async def compare(req: CompareRequest) -> dict:
    """v6 · Compara una variable entre dos o más análisis. Devuelve solo
    agregados (con la misma supresión de grupos pequeños) o, si no son
    comparables, el motivo y qué cambiar."""
    sources = [
        {"id": s.id, "label": s.label, "session": session_store.get(s.file_id),
         "sheets": list(dict.fromkeys(s.sheets)), "x": s.x, "y": s.y,
         "indicators": [i.model_dump() for i in s.indicators]}
        for s in req.sources
    ]
    try:
        return compare_sources(sources, req.measure, req.x_name, req.y_name)
    except QueryError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/session/{file_id}", response_model=SessionStatusResponse)
async def session_status(file_id: str) -> SessionStatusResponse:
    """v6 · Indica si la sesión en memoria de un archivo sigue viva. No renueva
    su tiempo de vida ni devuelve datos del archivo."""
    return SessionStatusResponse(active=session_store.exists(file_id))


@router.get("/session/{file_id}/summary", response_model=UploadResponse)
async def session_summary(file_id: str) -> UploadResponse:
    """v6 · Resumen de un archivo cuya sesión sigue viva, igual al que devolvió su
    carga: sirve para retomar el análisis sin volver a subir el Excel. Las
    columnas ocultas por defecto no se incluyen aunque estén habilitadas; su
    estado se consulta en `/hidden-columns`."""
    session = session_store.get(file_id)
    if session is None:
        raise HTTPException(
            status_code=404,
            detail="La sesión del archivo expiró o no existe. Vuelve a cargar el Excel.",
        )
    by_name = {**session.pending_sheets, **session.sheets}
    all_sheets = [by_name[n] for n in (session.all_sheet_order or list(by_name)) if n in by_name]
    sheets_meta: list[SheetMeta] = []
    hidden_detail: list[HiddenSheetColumns] = []
    for sheet in all_sheets:
        if sheet.hidden:
            hidden_detail.append(
                HiddenSheetColumns(
                    sheet_name=sheet.sheet_name,
                    columns=[HiddenColumn(name=h.name, reason=h.reason) for h in sheet.hidden.values()],
                )
            )
        from_hidden = {c for h in sheet.hidden.values() for c in h.columns}
        columns = [c for c in sheet.columns_order if c not in from_hidden]
        if not columns:
            continue
        sheets_meta.append(
            SheetMeta(
                sheet_name=sheet.sheet_name,
                header_row=sheet.header_row,
                total_rows=len(sheet.raw_rows),
                is_possible_summary_sheet=sheet.is_possible_summary_sheet,
                warnings=list(sheet.warnings),
                columns=[ColumnMeta(**sheet.columns_meta[c]) for c in columns],
            )
        )
    total_records = sum(s.total_rows for s in sheets_meta if not s.is_possible_summary_sheet)
    if total_records == 0:
        total_records = sum(s.total_rows for s in sheets_meta)
    return UploadResponse(
        file_id=session.file_id,
        file_name=session.file_name,
        total_sheets=len(sheets_meta),
        total_columns=sum(len(s.columns) for s in sheets_meta),
        total_records=total_records,
        sheets=sheets_meta,
        hidden_columns=sum(len(s.columns) for s in hidden_detail),
        hidden_columns_detail=hidden_detail,
    )


@router.delete("/session/{file_id}", status_code=204)
async def close_session(file_id: str) -> Response:
    """v6 · Libera la sesión en memoria de un archivo (al cerrar su análisis).
    Si ya no existe no pasa nada."""
    session_store.delete(file_id)
    return Response(status_code=204)
