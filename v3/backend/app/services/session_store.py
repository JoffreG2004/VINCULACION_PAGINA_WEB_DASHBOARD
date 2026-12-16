import threading
import time
import uuid
from dataclasses import dataclass, field
from typing import Any, Optional


@dataclass
class HiddenColumnData:
    """Columna que el filtro de datos personales ocultó. Vive solo en la sesión
    en memoria: ningún endpoint la entrega mientras `enabled` sea False."""
    column_id: str                 # identificador opaco que usa el navegador
    name: str                      # título que puede mostrarse
    reason: str                    # motivo en lenguaje simple
    columns: list[str]             # título real + columnas calculadas a partir de ella
    meta: dict[str, dict[str, Any]]
    cleaned: dict[str, list[Any]]  # valores ya limpios y tipados
    row_values: dict[str, list[Any]]  # valores por fila para la vista previa
    level: str = "identity"        # "normal" o "identity" (pide confirmación reforzada)
    group: str = ""                # clave opaca: la misma columna en otras hojas la comparte
    enabled: bool = False


@dataclass
class ParsedSheetData:
    sheet_name: str
    header_row: int
    is_possible_summary_sheet: bool
    warnings: list[str]
    columns_order: list[str]
    columns_meta: dict[str, dict[str, Any]]
    raw_rows: list[dict[str, Any]]
    cleaned_columns: dict[str, list[Any]]
    # v6: columnas ocultas por defecto (por identificador) y orden original de
    # todas las columnas de la hoja, para devolver cada una a su lugar.
    hidden: dict[str, HiddenColumnData] = field(default_factory=dict)
    full_order: list[str] = field(default_factory=list)


@dataclass
class ParsedWorkbookSession:
    file_id: str
    file_name: str
    created_at: float
    sheets: dict[str, ParsedSheetData] = field(default_factory=dict)
    sheet_order: list[str] = field(default_factory=list)
    # v6: hojas cuyas columnas quedaron todas ocultas (no participan en nada
    # hasta que el usuario habilite alguna) y orden original de todas las hojas.
    pending_sheets: dict[str, ParsedSheetData] = field(default_factory=dict)
    all_sheet_order: list[str] = field(default_factory=list)


class SessionStore:
    """Caché temporal en memoria para libros Excel parseados con expiración TTL."""

    def __init__(self, ttl_seconds: int = 3600):
        self._ttl_seconds = ttl_seconds
        self._store: dict[str, ParsedWorkbookSession] = {}
        self._lock = threading.Lock()

    def _cleanup_expired(self) -> None:
        now = time.time()
        expired = [
            fid
            for fid, session in self._store.items()
            if (now - session.created_at) > self._ttl_seconds
        ]
        for fid in expired:
            del self._store[fid]

    def save(self, session: ParsedWorkbookSession) -> str:
        with self._lock:
            self._cleanup_expired()
            if not session.file_id:
                session.file_id = str(uuid.uuid4())
            self._store[session.file_id] = session
            return session.file_id

    def get(self, file_id: str) -> Optional[ParsedWorkbookSession]:
        with self._lock:
            self._cleanup_expired()
            session = self._store.get(file_id)
            if session is not None:
                # Refresh sliding TTL on active access
                session.created_at = time.time()
            return session

    def exists(self, file_id: str) -> bool:
        """Indica si la sesión sigue viva, sin renovar su tiempo de vida."""
        with self._lock:
            self._cleanup_expired()
            return file_id in self._store

    def delete(self, file_id: str) -> None:
        with self._lock:
            self._store.pop(file_id, None)


session_store = SessionStore(ttl_seconds=3600)
