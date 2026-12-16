from typing import Any, Literal, Optional
from pydantic import BaseModel, Field


ColumnType = Literal["numeric", "categorical", "date", "compound_ratio", "text_id"]


class ColumnMeta(BaseModel):
    id: str
    name: str
    sheet: str
    inferred_type: ColumnType
    non_null_count: int
    null_count: int
    excluded_non_numeric_count: int = 0
    fill_rate: float
    unique_count: int
    is_derived: bool = False
    auto_named: bool = False
    chartable: bool = True
    recommended_charts: list[str] = Field(default_factory=list)
    note: Optional[str] = None
    # v3: datos para el constructor (valores para filtros y rango numérico/fechas)
    values: Optional[list[str]] = None
    min: Optional[Any] = None
    max: Optional[Any] = None


class SheetMeta(BaseModel):
    sheet_name: str
    header_row: int
    total_rows: int
    is_possible_summary_sheet: bool = False
    warnings: list[str] = Field(default_factory=list)
    columns: list[ColumnMeta] = Field(default_factory=list)


class HiddenColumn(BaseModel):
    name: str    # título de la columna (nunca valores de sus celdas)
    reason: str  # motivo en lenguaje simple


class HiddenSheetColumns(BaseModel):
    sheet_name: str
    columns: list[HiddenColumn] = Field(default_factory=list)


class UploadResponse(BaseModel):
    file_id: str
    file_name: str
    total_sheets: int
    total_columns: int
    total_records: int
    sheets: list[SheetMeta]
    hidden_columns: int = 0  # v3: columnas con datos personales ocultas (solo la cantidad)
    # v6: títulos de las columnas ocultas por hoja y el motivo (sin valores de celdas)
    hidden_columns_detail: list[HiddenSheetColumns] = Field(default_factory=list)


# --------------------------------------------------------------------------- #
# v6 · Columnas ocultas por defecto que el usuario puede habilitar
# --------------------------------------------------------------------------- #
class HiddenColumnChange(BaseModel):
    column_id: str = Field(max_length=64)
    visible: bool


class HiddenColumnsRequest(BaseModel):
    file_id: str = Field(max_length=64)
    changes: list[HiddenColumnChange] = Field(default_factory=list, max_length=2000)
    # El usuario aceptó la confirmación reforzada (necesaria para identidad y contacto)
    confirm_identity: bool = False


class HiddenColumnState(BaseModel):
    id: str       # identificador opaco (no es el título)
    name: str     # título que puede mostrarse
    reason: str
    level: Literal["normal", "identity"] = "identity"  # identity: pide confirmación reforzada
    group: str = ""  # clave opaca compartida por la misma columna en otras hojas
    enabled: bool = False
    # Solo cuando está habilitada: sus columnas, listas para el Paso 2
    columns: list[ColumnMeta] = Field(default_factory=list)


class HiddenSheetState(BaseModel):
    sheet_name: str
    header_row: int
    total_rows: int
    is_possible_summary_sheet: bool = False
    warnings: list[str] = Field(default_factory=list)
    columns: list[HiddenColumnState] = Field(default_factory=list)


class HiddenColumnsResponse(BaseModel):
    sheets: list[HiddenSheetState] = Field(default_factory=list)
    enabled_count: int = 0
    identity_enabled_count: int = 0  # columnas de identidad o contacto visibles ahora


class SheetSelection(BaseModel):
    sheet_name: str
    columns: list[str]


class PreviewRequest(BaseModel):
    file_id: str
    selections: list[SheetSelection]
    limit: int = Field(default=50, ge=1, le=500)
    offset: int = Field(default=0, ge=0)


class SheetPreview(BaseModel):
    sheet_name: str
    columns: list[str]
    total_rows: int
    returned_rows: int
    has_more: bool
    rows: list[dict[str, Any]]


class SessionStatusResponse(BaseModel):
    """v6 · Estado de la sesión en memoria de un archivo cargado."""
    active: bool


class PreviewResponse(BaseModel):
    file_name: str
    mode: Literal["single_sheet", "multi_sheet"]
    total_selected_columns: int
    sheets_preview: list[SheetPreview]


class ChartRequest(BaseModel):
    file_id: str
    chart_type: Literal["pie", "bar", "line"]
    sheet_name: str
    column: str
    secondary_column: Optional[str] = None
    aggregation: Literal["count", "avg", "sum"] = "count"
    compare_sheets: Optional[list[str]] = None


class ChartKpi(BaseModel):
    label: str
    value: str
    detail: str


class ChartInsight(BaseModel):
    headline: str
    detail: str


class ChartResponse(BaseModel):
    chart_type: str
    title: str
    subtitle: str
    kpis: list[ChartKpi]
    data: list[dict[str, Any]]
    x_label: str
    y_label: str
    insight: ChartInsight
    warnings: list[str] = Field(default_factory=list)


# --------------------------------------------------------------------------- #
# v3 · Constructor de gráficos (tipo Power BI)
# --------------------------------------------------------------------------- #
class QueryFilter(BaseModel):
    col: str = Field(max_length=200)
    op: str = Field(max_length=10)
    values: list[str] = Field(default_factory=list, max_length=300)
    value: Optional[str] = Field(default=None, max_length=30)
    value2: Optional[str] = Field(default=None, max_length=30)


# --------------------------------------------------------------------------- #
# v6 · Indicadores que define el usuario (umbrales, combinación de columnas, razones)
# --------------------------------------------------------------------------- #
class IndicatorCondition(BaseModel):
    source: str = Field(max_length=200)
    op: Literal[">=", ">", "<=", "<"] = ">="
    value: float


class IndicatorCase(BaseModel):
    """Cortes propios para ciertas categorías de otra columna."""
    values: list[str] = Field(default_factory=list, max_length=50)
    cuts: list[float] = Field(default_factory=list, max_length=8)


class IndicatorBy(BaseModel):
    column: str = Field(max_length=200)
    cases: list[IndicatorCase] = Field(default_factory=list, max_length=10)


class IndicatorPart(BaseModel):
    """v7 · Una columna numérica de un indicador por rangos, con sus propios cortes."""
    source: str = Field(max_length=200)
    cuts: list[float] = Field(default_factory=list, max_length=8)
    # fuera de estos límites el valor es imposible: se trata como «sin dato»
    min: Optional[float] = None
    max: Optional[float] = None


class IndicatorDef(BaseModel):
    """La regla completa la define el usuario; el servidor no trae medidas propias."""
    id: str = Field(default="", max_length=40)
    name: str = Field(max_length=120)
    type: Literal["threshold", "combine", "ratio", "grade"]
    # v7 · mapeo: { nombre común: { hoja: título real de la columna } }
    aliases: dict[str, dict[str, str]] = Field(default_factory=dict, max_length=12)
    # grade
    parts: list[IndicatorPart] = Field(default_factory=list, max_length=3)
    # threshold
    source: str = Field(default="", max_length=200)
    cuts: list[float] = Field(default_factory=list, max_length=8)
    labels: list[str] = Field(default_factory=list, max_length=9)
    missing_label: str = Field(default="", max_length=60)
    by: Optional[IndicatorBy] = None
    # combine
    conditions: list[IndicatorCondition] = Field(default_factory=list, max_length=3)
    mode: Literal["any", "all"] = "any"
    # ratio
    a: str = Field(default="", max_length=200)
    b: str = Field(default="", max_length=200)
    power: Literal[1, 2] = 1
    b_scale: float = Field(default=1, gt=0)


# --------------------------------------------------------------------------- #
# v6 · Unir hojas de un mismo Excel
# --------------------------------------------------------------------------- #
class UnionVariable(BaseModel):
    """Una columna unida: su título y, por cada hoja, la columna que la representa."""
    name: str = Field(max_length=200)
    columns: dict[str, str] = Field(default_factory=dict)


class UnionSheetSelection(BaseModel):
    sheet_name: str = Field(max_length=200)
    columns: Optional[list[str]] = None  # columnas elegidas en el Paso 2; None = todas


class UnionRequest(BaseModel):
    file_id: str = Field(max_length=64)
    sheets: list[UnionSheetSelection] = Field(default_factory=list, max_length=60)
    variables: list[UnionVariable] = Field(default_factory=list, max_length=400)


class IndicatorsRequest(BaseModel):
    """Dónde se puede usar cada indicador: en cada hoja elegida y en la unión de hojas."""
    file_id: str = Field(max_length=64)
    indicators: list[IndicatorDef] = Field(default_factory=list, max_length=30)
    sheets: list[UnionSheetSelection] = Field(default_factory=list, max_length=60)
    union_sheets: list[str] = Field(default_factory=list, max_length=60)
    variables: list[UnionVariable] = Field(default_factory=list, max_length=400)


# --------------------------------------------------------------------------- #
# v6 · Comparación entre análisis (varios archivos cargados)
# --------------------------------------------------------------------------- #
class CompareSourceSheets(BaseModel):
    id: str = Field(max_length=32)        # identificador del análisis en el navegador
    file_id: str = Field(max_length=64)
    sheets: list[UnionSheetSelection] = Field(default_factory=list, max_length=60)
    indicators: list[IndicatorDef] = Field(default_factory=list, max_length=30)


class DeriveItem(BaseModel):
    """v7 · Columna de texto que el usuario mapeó y de la que se calcula otra."""
    sheet_name: str = Field(max_length=200)
    column: str = Field(max_length=200)
    kind: Literal["fasting"]


class DeriveRequest(BaseModel):
    file_id: str = Field(max_length=64)
    items: list[DeriveItem] = Field(default_factory=list, max_length=120)


class CompareSourcesRequest(BaseModel):
    sources: list[CompareSourceSheets] = Field(default_factory=list, max_length=6)


class CompareSource(BaseModel):
    id: str = Field(max_length=32)
    file_id: str = Field(max_length=64)
    label: str = Field(default="", max_length=80)
    sheets: list[str] = Field(default_factory=list, max_length=60)
    x: dict[str, str] = Field(default_factory=dict)   # por hoja, la columna de la variable a comparar
    y: dict[str, str] = Field(default_factory=dict)   # por hoja, la columna numérica a medir
    indicators: list[IndicatorDef] = Field(default_factory=list, max_length=30)


class CompareRequest(BaseModel):
    sources: list[CompareSource] = Field(default_factory=list, max_length=6)
    measure: Literal["count", "pct", "mean", "median", "sum"] = "count"
    x_name: str = Field(default="", max_length=200)
    y_name: str = Field(default="", max_length=200)


class QueryRequest(BaseModel):
    file_id: str = Field(max_length=64)
    sheet_name: str = Field(max_length=200)
    chart: Literal["bar", "barh", "stacked", "line", "donut", "heatmap", "table"] = "bar"
    x: str = Field(max_length=200)
    y: str = Field(default="count", max_length=200)
    agg: Literal["count", "mean", "sum", "median", "min", "max"] = "count"
    series: Optional[str] = Field(default=None, max_length=200)
    filters: list[QueryFilter] = Field(default_factory=list, max_length=10)
    top: int = Field(default=0, ge=0, le=50)
    order: Optional[Literal["desc", "asc", "natural"]] = None
    pct: bool = False
    # v6: unir hojas. Si vienen dos o más, la consulta se hace sobre todas juntas
    # (con el campo «Hoja») usando las columnas unidas indicadas en `variables`.
    sheets: list[str] = Field(default_factory=list, max_length=60)
    variables: list[UnionVariable] = Field(default_factory=list, max_length=400)
    # v6: indicadores definidos por el usuario; se pueden usar como cualquier columna
    indicators: list[IndicatorDef] = Field(default_factory=list, max_length=30)
    # v7: valores posibles de las columnas mapeadas {columna: [mínimo, máximo]}; lo demás queda sin dato
    limits: dict[str, tuple[float, float]] = Field(default_factory=dict, max_length=40)
