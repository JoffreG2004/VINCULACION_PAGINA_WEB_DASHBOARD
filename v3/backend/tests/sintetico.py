"""Excel sintético para pruebas: inventario de una ferretería inventada.

Todo el contenido es generado por código y no corresponde a ninguna persona ni
empresa real. Sirve para comprobar que la aplicación funciona con un Excel de
un dominio distinto al médico:

- 3 hojas (una por bodega), con nombres de columna que cambian entre hojas.
- Título combinado en la fila 1 y encabezados en la fila 4 (no en la fila 1).
- Una tabla de totales al final de cada hoja, separada por filas vacías.
- Una columna con valores mixtos (números y texto) y otra con un nombre de
  persona inventado, para ejercitar el filtro de datos personales.

Los datos son deterministas (sin azar) para que las pruebas sean repetibles.
"""
from __future__ import annotations

import io
from datetime import datetime

import openpyxl

HEADER_ROW = 4

CATEGORIAS = ["Herramientas", "Pinturas", "Electricidad", "Plomería", "Jardinería"]
ESTADOS = ["Disponible", "Agotado", "Por llegar"]
ENCARGADOS = ["Ana Torres", "Luis Paredes", "Carmen Viteri"]

# nombre de hoja -> (cantidad de filas, encabezados)
SHEETS: dict[str, tuple[int, list[str]]] = {
    "Bodega Norte": (
        40,
        ["Código", "Categoría", "Stock", "Precio unitario", "Fecha de ingreso",
         "Estado", "Garantía (meses)", "Encargado"],
    ),
    "Bodega Sur": (
        35,
        ["Código", "Categoría", "Stock", "Precio unitario", "Fecha de ingreso",
         "Estado", "Garantía (meses)", "Encargado"],
    ),
    # Misma información con otros nombres de columna (caso frecuente en Excel reales)
    "Bodega Centro": (
        30,
        ["Código", "Categoría", "Existencias", "Precio (USD)", "Fecha de ingreso",
         "Estado", "Garantía", "Encargado"],
    ),
}

TOTAL_ROWS = sum(n for n, _ in SHEETS.values())


def _garantia(i: int):
    """Columna mixta: casi siempre un número de meses, a veces un texto."""
    if i % 10 == 0:
        return "consultar"
    if i % 13 == 0:
        return "No aplica"
    return [6, 12, 18, 24, 36][i % 5]


def _row(sheet_idx: int, i: int) -> list:
    return [
        f"FER-{sheet_idx}{i:04d}",
        CATEGORIAS[(i + sheet_idx) % len(CATEGORIAS)],
        (i * 7 + sheet_idx * 3) % 120,
        round(1.5 + ((i * 37 + sheet_idx * 11) % 400) / 4, 2),
        datetime(2026, (i % 6) + 1, (i % 27) + 1),
        ESTADOS[(i + sheet_idx) % len(ESTADOS)],
        _garantia(i),
        ENCARGADOS[(i + sheet_idx) % len(ENCARGADOS)],
    ]


def build_synthetic_workbook() -> bytes:
    """Devuelve los bytes de un .xlsx sintético de inventario."""
    wb = openpyxl.Workbook()
    wb.remove(wb.active)

    for sheet_idx, (name, (n_rows, headers)) in enumerate(SHEETS.items(), start=1):
        ws = wb.create_sheet(name)
        ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=len(headers))
        ws.cell(row=1, column=1, value=f"INVENTARIO DE FERRETERÍA · {name.upper()}")
        # filas 2 y 3 vacías; encabezados en la fila 4
        for col_idx, header in enumerate(headers, start=1):
            ws.cell(row=HEADER_ROW, column=col_idx, value=header)

        for i in range(1, n_rows + 1):
            for col_idx, value in enumerate(_row(sheet_idx, i), start=1):
                ws.cell(row=HEADER_ROW + i, column=col_idx, value=value)

        # 2 filas vacías y luego una tabla de totales que no debe contarse
        base = HEADER_ROW + n_rows + 3
        ws.cell(row=base, column=1, value="RESUMEN POR ESTADO")
        ws.cell(row=base, column=2, value="Cantidad")
        for offset, estado in enumerate(ESTADOS, start=1):
            ws.cell(row=base + offset, column=1, value=estado)
            ws.cell(row=base + offset, column=2, value=n_rows // len(ESTADOS))
        ws.cell(row=base + len(ESTADOS) + 1, column=1, value="TOTAL")
        ws.cell(row=base + len(ESTADOS) + 1, column=2, value=n_rows)

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
