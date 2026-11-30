"""v3 · Pruebas del constructor tipo Power BI y de la protección de datos personales."""
from pathlib import Path

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)
SAMPLE = Path(__file__).parent / "ejemplo_pacientes.xlsx"


def _upload():
    with SAMPLE.open("rb") as fh:
        r = client.post("/api/excel/inspect", files={"file": ("ejemplo.xlsx", fh)})
    assert r.status_code == 200
    return r.json()


def _q(fid, **kw):
    return client.post("/api/excel/query", json={"file_id": fid, "sheet_name": "PACIENTES", **kw})


def test_columnas_personales_no_llegan_al_navegador():
    data = _upload()
    assert data["hidden_columns"] >= 6
    names = {c["name"] for s in data["sheets"] for c in s["columns"]}
    for bad in ("CÉDULA", "NOMBRES Y APELLIDOS", "TELÉFONO", "MÉDICO RESPONSABLE", "Cédula", "Correo"):
        assert bad not in names
    assert "EDAD" in names and "CIUDAD" in names


def test_preview_no_entrega_columnas_ocultas():
    fid = _upload()["file_id"]
    r = client.post("/api/excel/preview", json={"file_id": fid, "selections": [
        {"sheet_name": "PACIENTES", "columns": ["CÉDULA", "NOMBRES Y APELLIDOS", "EDAD"]}]})
    cols = r.json()["sheets_preview"][0]["columns"]
    assert cols == ["EDAD"]


def test_ejemplo_top10_hombres_mayores_de_60_por_ciudad():
    fid = _upload()["file_id"]
    r = _q(fid, chart="barh", x="CIUDAD", top=10, order="desc", filters=[
        {"col": "EDAD", "op": "gte", "value": "60"},
        {"col": "SEXO", "op": "in", "values": ["Masculino"]}])
    d = r.json()
    assert r.status_code == 200 and len(d["labels"]) == 10
    vals = d["series"][0]["values"]
    assert vals == sorted(vals, reverse=True)


def test_dividir_por_y_promedios():
    fid = _upload()["file_id"]
    d = _q(fid, chart="stacked", x="CIUDAD", series="DIAGNÓSTICO", top=5).json()
    assert len(d["labels"]) == 5 and len(d["series"]) >= 3
    d = _q(fid, chart="bar", x="EDAD", y="GLUCOSA (MG/DL)", agg="mean").json()
    assert d["labels"][0] == "0–11" and d["y_label"].startswith("Promedio")


def test_grupos_pequenos_se_ocultan():
    fid = _upload()["file_id"]
    d = _q(fid, chart="bar", x="CIUDAD", series="DIAGNÓSTICO",
           filters=[{"col": "EDAD", "op": "gte", "value": "85"}]).json()
    visibles = [v for s in d["series"] for v in s["values"] if v is not None]
    assert all(v == 0 or v >= 3 for v in visibles)


def test_consultas_invalidas_se_rechazan():
    fid = _upload()["file_id"]
    assert _q(fid, x="CÉDULA").status_code == 400
    assert _q(fid, x="CIUDAD'; DROP TABLE x;--").status_code == 400
    assert _q(fid, x="CIUDAD", agg="__import__('os')").status_code == 422
    assert _q(fid, x="CIUDAD", filters=[{"col": "EDAD", "op": "gt", "value": "1"}] * 11).status_code == 422
    assert _q("no-existe", x="CIUDAD").status_code == 404
    d = _q(fid, x="CIUDAD", filters=[{"col": "CIUDAD", "op": "in", "values": ["<script>alert(1)</script>"]}]).json()
    assert "<script>" not in str(d)
