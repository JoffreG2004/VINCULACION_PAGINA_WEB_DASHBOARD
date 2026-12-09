"""v6 · Columnas ocultas por defecto dentro de una unión de hojas o de una comparación.

Regla: mientras no se habilitan, no entran ni se listan. Una vez habilitadas se
comportan igual que en una sola hoja: los valores con forma de dato personal van
a «Otros» y los grupos con menos de 3 registros se ocultan.

Todos los datos son sintéticos (inventados por código).
"""
import io
import json

import openpyxl
from fastapi.testclient import TestClient

from app.main import app
from test_privacidad_falsos_positivos import APELLIDOS, NOMBRES, _cedula

client = TestClient(app)
HOJAS = ["Sede Norte", "Sede Sur"]
BARRIOS = ["San Rafael", "Santa Rosa", "La Merced"]
TELEFONO = "0987654321"   # un valor con forma de dato personal escrito en una columna de texto


def _libro() -> bytes:
    wb = openpyxl.Workbook()
    for k, titulo in enumerate(HOJAS):
        ws = wb.active if k == 0 else wb.create_sheet(titulo)
        ws.title = titulo
        ws.append(["N°", "NOMBRES", "CÉDULA", "Edad", "Estado", "Barrio de residencia"])
        for i in range(1, 31):
            barrio = TELEFONO if i in (4, 11) else "Los Pinos" if i == 7 else BARRIOS[i % 3]
            ws.append([i, f"{NOMBRES[(i + k) % 10]} {APELLIDOS[i % 8]}", _cedula(i + k * 50), 25 + (i * 7) % 9,
                       ["Activo", "Inactivo", "Derivado"][i % 3], barrio])
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _subir() -> str:
    return client.post("/api/excel/inspect", files={"file": ("sedes.xlsx", _libro())}).json()["file_id"]


def _habilitar_todo(file_id: str) -> dict:
    estado = client.post("/api/excel/hidden-columns", json={"file_id": file_id}).json()
    cambios = [{"column_id": c["id"], "visible": True} for s in estado["sheets"] for c in s["columns"]]
    r = client.post("/api/excel/hidden-columns", json={"file_id": file_id, "changes": cambios, "confirm_identity": True})
    assert r.status_code == 200
    return r.json()


def _unida(file_id: str, columna: str, **extra):
    return client.post("/api/excel/query", json={
        "file_id": file_id, "sheet_name": "", "sheets": HOJAS, "x": columna,
        "variables": [{"name": columna, "columns": {h: columna for h in HOJAS}}], **extra})


def _descripcion(file_id: str) -> dict:
    return client.post("/api/excel/union", json={
        "file_id": file_id, "sheets": [{"sheet_name": h, "columns": None} for h in HOJAS]}).json()


def test_sin_habilitar_las_columnas_ocultas_no_se_listan_ni_se_pueden_unir():
    fid = _subir()
    titulos = {c["name"] for s in _descripcion(fid)["sheets"] for c in s["columns"]}
    assert titulos == {"Edad", "Estado"}
    for oculta in ("NOMBRES", "CÉDULA", "Barrio de residencia", "N°"):
        assert _unida(fid, oculta).status_code == 400


def test_sin_habilitar_las_columnas_ocultas_no_entran_en_una_comparacion():
    a, b = _subir(), _subir()
    descritas = client.post("/api/excel/compare/sources", json={"sources": [
        {"id": "a1", "file_id": a, "sheets": [{"sheet_name": h, "columns": None} for h in HOJAS]},
        {"id": "a2", "file_id": b, "sheets": [{"sheet_name": h, "columns": None} for h in HOJAS]}]}).json()
    assert {c["name"] for s in descritas["sources"] for h in s["sheets"] for c in h["columns"]} == {"Edad", "Estado"}
    r = client.post("/api/excel/compare", json={"measure": "count", "sources": [
        {"id": "a1", "file_id": a, "label": "Uno", "sheets": HOJAS, "x": {h: "Barrio de residencia" for h in HOJAS}},
        {"id": "a2", "file_id": b, "label": "Dos", "sheets": HOJAS, "x": {h: "Barrio de residencia" for h in HOJAS}}]})
    assert r.status_code == 400


def test_habilitada_en_la_union_conserva_otros_y_la_supresion_de_grupos_pequenos():
    fid = _subir()
    _habilitar_todo(fid)
    una = client.post("/api/excel/query", json={"file_id": fid, "sheet_name": HOJAS[0], "x": "Barrio de residencia"}).json()
    unida = _unida(fid, "Barrio de residencia")
    assert unida.status_code == 200
    datos = unida.json()
    por_etiqueta = dict(zip(datos["labels"], datos["series"][0]["values"]))

    # el valor con forma de dato personal va a «Otros», igual que en una sola hoja
    assert "Otros" in una["labels"] and "Otros" in datos["labels"]
    assert por_etiqueta["Otros"] == 4            # 2 registros por hoja
    assert TELEFONO not in json.dumps(datos, ensure_ascii=False)
    # «Los pinos» tiene 1 registro por hoja (2 en total): grupo oculto
    assert por_etiqueta["Los pinos"] is None
    assert datos["suppressed"] == 1


def test_una_columna_de_nombres_habilitada_no_se_puede_graficar_tampoco_en_la_union():
    fid = _subir()
    _habilitar_todo(fid)
    assert _unida(fid, "NOMBRES").status_code == 400
    assert "NOMBRES" not in {c["name"] for s in _descripcion(fid)["sheets"] for c in s["columns"]}


def test_habilitada_en_la_comparacion_conserva_otros_y_la_supresion():
    a, b = _subir(), _subir()
    _habilitar_todo(a)
    _habilitar_todo(b)
    r = client.post("/api/excel/compare", json={"measure": "count", "sources": [
        {"id": "a1", "file_id": a, "label": "Uno", "sheets": HOJAS[:1], "x": {HOJAS[0]: "Barrio de residencia"}},
        {"id": "a2", "file_id": b, "label": "Dos", "sheets": HOJAS, "x": {h: "Barrio de residencia" for h in HOJAS}}]})
    assert r.status_code == 200
    datos = r.json()
    assert datos["comparable"] is True
    assert TELEFONO not in json.dumps(datos, ensure_ascii=False)
    uno = dict(zip(datos["labels"], zip(datos["series"][0]["values"], datos["series"][0]["flags"])))
    dos = dict(zip(datos["labels"], zip(datos["series"][1]["values"], datos["series"][1]["flags"])))
    assert uno["Otros"] == (None, "s")           # 2 registros: oculto
    assert dos["Otros"] == (4, "")
    assert uno["Los pinos"] == (None, "s") and dos["Los pinos"] == (None, "s")
