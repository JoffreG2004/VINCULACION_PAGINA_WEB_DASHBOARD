"""La aplicación debe funcionar con cualquier Excel: prueba con un inventario
sintético (dominio no médico) generado por código en tests/sintetico.py."""
from fastapi.testclient import TestClient

from app.main import app
from sintetico import HEADER_ROW, SHEETS, TOTAL_ROWS, build_synthetic_workbook

client = TestClient(app)


def _upload() -> dict:
    r = client.post(
        "/api/excel/inspect",
        files={"file": ("sintetico_inventario.xlsx", build_synthetic_workbook())},
    )
    assert r.status_code == 200
    return r.json()


def test_sintetico_detecta_estructura_de_las_tres_hojas():
    data = _upload()
    assert data["total_sheets"] == len(SHEETS) == 3
    assert data["total_records"] == TOTAL_ROWS
    for sheet in data["sheets"]:
        n_rows, _ = SHEETS[sheet["sheet_name"]]
        assert sheet["header_row"] == HEADER_ROW          # encabezados fuera de la fila 1
        assert sheet["total_rows"] == n_rows              # la tabla de totales no se cuenta
        assert sheet["is_possible_summary_sheet"] is False
        assert any("resumen" in w.lower() for w in sheet["warnings"])


def test_sintetico_columna_mixta_sigue_siendo_numerica():
    data = _upload()
    norte = next(s for s in data["sheets"] if s["sheet_name"] == "Bodega Norte")
    garantia = next(c for c in norte["columns"] if c["name"] == "Garantía (meses)")
    assert garantia["inferred_type"] == "numeric"
    assert garantia["excluded_non_numeric_count"] > 0
    assert garantia["non_null_count"] + garantia["excluded_non_numeric_count"] == 40


def test_sintetico_oculta_codigo_y_persona_y_permite_graficar():
    data = _upload()
    for sheet in data["sheets"]:
        names = {c["name"] for c in sheet["columns"]}
        assert "Código" not in names and "Encargado" not in names
        assert "Categoría" in names and "Estado" in names
    assert data["hidden_columns"] == 6

    r = client.post("/api/excel/query", json={
        "file_id": data["file_id"], "sheet_name": "Bodega Sur", "chart": "bar", "x": "Categoría"})
    assert r.status_code == 200
    body = r.json()
    assert len(body["labels"]) == 5
    assert sum(body["series"][0]["values"]) == 35
