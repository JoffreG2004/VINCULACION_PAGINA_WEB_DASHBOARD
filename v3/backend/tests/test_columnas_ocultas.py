"""v6 · Columnas ocultas por defecto: lo que ve el usuario y cómo las habilita.

Todos los datos son sintéticos (inventados por código).
"""
import io
import re
from datetime import date, timedelta

import openpyxl
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services import privacy
from app.services.data_cleaner import DataCleaner
from app.services.session_store import session_store
from sintetico import build_synthetic_workbook
from test_privacidad_falsos_positivos import APELLIDOS, NOMBRES, _cedula

client = TestClient(app)


# --------------------------------------------------------------------------- #
# Lista de columnas ocultas que ve el usuario (solo títulos y motivo)
# --------------------------------------------------------------------------- #
def _excel_con_datos_personales() -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Sede Norte"
    ws.append(["N°", "NOMBRES", "CÉDULA", "Edad", "Indice calculado", "Ubicación"])
    for i in range(1, 16):
        ws.append([i, f"{NOMBRES[i % 10]} {APELLIDOS[i % 8]}", _cedula(i), 25 + (i * 7) % 9,
                   18.5 + i * 0.731234567891, ["San Rafael", "Santa Rosa", "La Merced"][i % 3]])
    ws2 = wb.create_sheet("Sede Sur")
    ws2.append(["Teléfono", "Edad", "Estado"])
    for i in range(1, 13):
        ws2.append([f"09{80000000 + i * 1237:08d}", 25 + (i * 7) % 9, ["Activo", "Inactivo"][i % 2]])
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_la_carga_informa_titulos_ocultos_por_hoja_sin_valores():
    r = client.post("/api/excel/inspect", files={"file": ("personales.xlsx", _excel_con_datos_personales())})
    assert r.status_code == 200
    data = r.json()

    detalle = {s["sheet_name"]: s["columns"] for s in data["hidden_columns_detail"]}
    assert [c["name"] for c in detalle["Sede Norte"]] == ["N°", "NOMBRES", "CÉDULA"]
    assert [c["name"] for c in detalle["Sede Sur"]] == ["Teléfono"]
    assert sum(len(cols) for cols in detalle.values()) == data["hidden_columns"] == 4   # el campo anterior se conserva
    motivos = {c["name"]: c["reason"] for c in detalle["Sede Norte"]}
    assert motivos["NOMBRES"] == privacy.HIDDEN_REASON_TEXT["persona"]
    assert motivos["CÉDULA"] == privacy.HIDDEN_REASON_TEXT["identificacion"]
    assert all(c["reason"] in privacy.HIDDEN_REASON_TEXT.values() for cols in detalle.values() for c in cols)

    # Las columnas clínicas y la ubicación quedan visibles en la hoja
    norte = next(s for s in data["sheets"] if s["sheet_name"] == "Sede Norte")
    assert {c["name"] for c in norte["columns"]} == {"Edad", "Indice calculado", "Ubicación"}

    # Ningún valor de una celda oculta viaja en la respuesta
    texto = r.text
    assert _cedula(1) not in texto and _cedula(7) not in texto
    assert "0980001237" not in texto
    assert f"{NOMBRES[1]} {APELLIDOS[1]}" not in texto


@pytest.mark.parametrize("titulo_mal_detectado", [
    "Maria Lopez", "Dr. Juan Paredes", _cedula(3), "0991234567", "persona1@ejemplo.org",
])
def test_titulo_con_forma_de_dato_personal_no_se_muestra(titulo_mal_detectado):
    """Si la fila de encabezados se detectó mal, el 'título' puede ser un dato."""
    mostrado = privacy.safe_hidden_header(titulo_mal_detectado, 4)
    assert mostrado == f"{privacy.UNCLEAR_HEADER} (posición 4)"
    assert titulo_mal_detectado not in mostrado


def test_titulo_normal_se_muestra_tal_cual():
    assert privacy.safe_hidden_header("FECHA DE NACIMIENTO", 2) == "FECHA DE NACIMIENTO"
    assert privacy.safe_hidden_header("N°", 1) == "N°"


def test_la_firma_anterior_del_filtro_sigue_funcionando():
    """Quien llama sin la lista de detalle recibe lo mismo que antes (4 valores)."""
    rows = [{"NOMBRES": f"{NOMBRES[i % 10]} {APELLIDOS[i % 8]}", "Edad": 25 + (i * 7) % 9} for i in range(12)]
    order, meta, cleaned = DataCleaner().profile_sheet("Hoja", ["NOMBRES", "Edad"], set(), rows)
    visibles, _, _, ocultas = privacy.filter_sensitive_columns(order, meta, cleaned, rows)
    assert visibles == ["Edad"] and ocultas == 1


# --------------------------------------------------------------------------- #
# El usuario decide qué columnas ocultas se muestran
# --------------------------------------------------------------------------- #
NOTAS = ["Sin novedad", "Requiere control", "Pendiente de entrega"]


def _excel_mixto() -> bytes:
    """Dos hojas con columnas visibles, columnas ocultas que SÍ se pueden habilitar
    (N°, fecha de nacimiento, observaciones) y columnas de identidad o contacto."""
    wb = openpyxl.Workbook()
    for idx, (hoja, filas) in enumerate([("Sede Norte", 20), ("Sede Sur", 14)]):
        ws = wb.active if idx == 0 else wb.create_sheet()
        ws.title = hoja
        ws.append(["N°", "NOMBRES", "CÉDULA", "Estado", "Tipo de nota", "Observaciones",
                   "Fecha de ingreso", "Fecha de nacimiento", "Cantidad"])
        for i in range(filas):
            nota = NOTAS[0] if i < 10 else (NOTAS[1] if i < 18 else NOTAS[2])
            dia = date(2024, 1, 5) + timedelta(days=11 * i)
            ws.append([i + 1, f"{NOMBRES[i % 10]} {APELLIDOS[i % 8]}", _cedula(i + idx * 50),
                       ["Activo", "Inactivo"][i % 2], nota, nota, dia, dia, 3 + (i * 5) % 7])
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _subir(contenido: bytes, nombre: str = "archivo.xlsx") -> dict:
    r = client.post("/api/excel/inspect", files={"file": (nombre, contenido)})
    assert r.status_code == 200
    return r.json()


def _ocultas(file_id: str, cambios: list[tuple[str, bool]] | None = None):
    return client.post("/api/excel/hidden-columns", json={
        "file_id": file_id,
        "changes": [{"column_id": cid, "visible": visible} for cid, visible in (cambios or [])],
    })


def _id_de(estado: dict, hoja: str, titulo: str) -> str:
    grupo = next(s for s in estado["sheets"] if s["sheet_name"] == hoja)
    return next(c["id"] for c in grupo["columns"] if c["name"] == titulo)


def _previa(file_id: str, hoja: str, columnas: list[str]) -> list[dict]:
    return client.post("/api/excel/preview", json={
        "file_id": file_id, "limit": 500,
        "selections": [{"sheet_name": hoja, "columns": columnas}]}).json()["sheets_preview"]


def _vista(file_id: str, carga: dict) -> dict:
    """Todo lo que el navegador puede pedir de un archivo: vista previa y un conteo por hoja."""
    selecciones = [{"sheet_name": s["sheet_name"], "columns": [c["name"] for c in s["columns"]]} for s in carga["sheets"]]
    previa = client.post("/api/excel/preview", json={"file_id": file_id, "selections": selecciones, "limit": 500}).json()
    conteos = {}
    for s in carga["sheets"]:
        x = next(c["name"] for c in s["columns"] if c["inferred_type"] == "categorical")
        conteos[s["sheet_name"]] = client.post("/api/excel/query", json={
            "file_id": file_id, "sheet_name": s["sheet_name"], "x": x}).json()
    return {"previa": previa, "conteos": conteos}


def _sin_id(carga: dict) -> dict:
    return {k: v for k, v in carga.items() if k != "file_id"}


@pytest.mark.parametrize("libro", [build_synthetic_workbook, _excel_mixto])
def test_por_defecto_todo_queda_igual_y_la_carga_no_trae_identificadores(libro):
    carga = _subir(libro())
    antes = _vista(carga["file_id"], carga)

    # La respuesta de la carga conserva exactamente sus campos de siempre
    assert set(carga) == {"file_id", "file_name", "total_sheets", "total_columns", "total_records",
                          "sheets", "hidden_columns", "hidden_columns_detail"}
    assert all(set(c) == {"name", "reason"} for s in carga["hidden_columns_detail"] for c in s["columns"])

    r = _ocultas(carga["file_id"])
    assert r.status_code == 200
    estado = r.json()
    assert estado["enabled_count"] == 0
    assert sum(len(s["columns"]) for s in estado["sheets"]) == carga["hidden_columns"] > 0
    assert all(not c["enabled"] and c["columns"] == [] for s in estado["sheets"] for c in s["columns"])
    # Mismos títulos y motivos que informa la carga, hoja por hoja
    assert [(s["sheet_name"], [(c["name"], c["reason"]) for c in s["columns"]]) for s in estado["sheets"]] == \
           [(s["sheet_name"], [(c["name"], c["reason"]) for c in s["columns"]]) for s in carga["hidden_columns_detail"]]

    # Consultar el estado no cambia nada, y otra carga del mismo archivo responde igual
    assert _vista(carga["file_id"], carga) == antes
    assert _sin_id(_subir(libro())) == _sin_id(carga)


def test_el_identificador_es_opaco_y_distinto_en_cada_carga():
    a = _ocultas(_subir(_excel_mixto())["file_id"]).json()
    b = _ocultas(_subir(_excel_mixto())["file_id"]).json()
    ids_a = [c["id"] for s in a["sheets"] for c in s["columns"]]
    ids_b = [c["id"] for s in b["sheets"] for c in s["columns"]]
    assert len(set(ids_a)) == len(ids_a) == 10
    assert all(re.fullmatch(r"[0-9a-f]{32}", i) for i in ids_a)
    assert not set(ids_a) & set(ids_b)


def test_solo_se_pueden_habilitar_las_columnas_que_no_son_de_identidad_ni_contacto():
    estado = _ocultas(_subir(_excel_mixto())["file_id"]).json()
    norte = next(s for s in estado["sheets"] if s["sheet_name"] == "Sede Norte")
    assert {c["name"]: c["can_enable"] for c in norte["columns"]} == {
        "N°": True, "Observaciones": True, "Fecha de nacimiento": True,
        "NOMBRES": False, "CÉDULA": False,
    }
    # En el inventario sintético lo oculto es un código y un encargado: nada habilitable
    inventario = _ocultas(_subir(build_synthetic_workbook())["file_id"]).json()
    assert not any(c["can_enable"] for s in inventario["sheets"] for c in s["columns"])


def _excel_de_identidad_y_contacto() -> bytes:
    """Identidad y contacto por título y, con títulos neutros, por contenido."""
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Registro"
    ws.append(["Nombres", "Apellidos", "Cédula", "Teléfono", "Correo", "Dirección",
               "Dato A", "Dato B", "Dato C", "Dato D", "Observaciones", "Estado", "Cantidad"])
    for i in range(24):
        persona = f"{NOMBRES[i % 10]} {APELLIDOS[i % 8]} {APELLIDOS[(i + 3) % 8]}"
        ws.append([NOMBRES[i % 10], f"{APELLIDOS[i % 8]} {APELLIDOS[(i * 3 + 1) % 8]}", _cedula(i),
                   f"09{80000000 + i * 1237:08d}", f"persona{i}@ejemplo.org", f"Calle {i + 1} y Avenida {i % 5}",
                   _cedula(100 + i), f"09{90000000 + i * 733:08d}", f"contacto{i}@ejemplo.org", persona,
                   f"persona{i}@ejemplo.org",          # notas que en realidad contienen correos
                   ["Activo", "Inactivo"][i % 2], 3 + (i * 5) % 7])
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


IDENTIDAD_Y_CONTACTO = ["Nombres", "Apellidos", "Cédula", "Teléfono", "Correo", "Dirección",
                        "Dato A", "Dato B", "Dato C", "Dato D", "Observaciones"]


def test_el_servidor_rechaza_habilitar_identidad_y_contacto_aunque_el_navegador_lo_pida():
    carga = _subir(_excel_de_identidad_y_contacto())
    fid = carga["file_id"]
    assert [c["name"] for c in carga["sheets"][0]["columns"]] == ["Estado", "Cantidad"]
    antes = _vista(fid, carga)
    estado0 = _ocultas(fid).json()
    columnas = {c["name"]: c for c in estado0["sheets"][0]["columns"]}
    assert sorted(columnas) == sorted(IDENTIDAD_Y_CONTACTO)
    assert not any(c["can_enable"] for c in columnas.values())

    for titulo in IDENTIDAD_Y_CONTACTO:
        r = _ocultas(fid, [(columnas[titulo]["id"], True)])
        assert r.status_code == 403, titulo
        assert "no se puede mostrar" in r.json()["detail"]
        assert _previa(fid, "Registro", [titulo, "Estado"])[0]["columns"] == ["Estado"]
        assert client.post("/api/excel/query", json={"file_id": fid, "sheet_name": "Registro", "x": titulo}).status_code == 400

    # Nada cambió, y el servidor ni siquiera conserva los valores de esas columnas
    assert _ocultas(fid).json() == estado0
    assert _vista(fid, carga) == antes
    hoja = session_store.get(fid).sheets["Registro"]
    assert len(hoja.hidden) == len(IDENTIDAD_Y_CONTACTO)
    assert all(not h.can_enable and not h.columns and not h.meta and not h.cleaned and not h.row_values
               for h in hoja.hidden.values())
    assert set(hoja.columns_meta) == set(hoja.cleaned_columns) == {"Estado", "Cantidad"}
    assert all(set(fila) == {"Estado", "Cantidad"} for fila in hoja.raw_rows)


def test_un_pedido_mixto_con_una_columna_no_habilitable_no_cambia_nada():
    carga = _subir(_excel_mixto())
    fid = carga["file_id"]
    estado0 = _ocultas(fid).json()
    r = _ocultas(fid, [(_id_de(estado0, "Sede Norte", "Observaciones"), True),
                       (_id_de(estado0, "Sede Norte", "CÉDULA"), True)])
    assert r.status_code == 403
    assert _ocultas(fid).json() == estado0


def test_una_columna_oculta_no_se_puede_pedir_por_su_titulo():
    fid = _subir(_excel_mixto())["file_id"]
    previa = _previa(fid, "Sede Norte", ["Observaciones", "N°", "Estado"])[0]
    assert previa["columns"] == ["Estado"]
    assert all(set(fila) == {"Estado"} for fila in previa["rows"])
    r = client.post("/api/excel/query", json={"file_id": fid, "sheet_name": "Sede Norte", "x": "Observaciones"})
    assert r.status_code == 400


def test_habilitar_afecta_solo_a_esa_columna_de_esa_hoja_de_ese_archivo():
    carga = _subir(_excel_mixto())
    otra = _subir(_excel_mixto())
    fid = carga["file_id"]
    antes, antes_otra = _vista(fid, carga), _vista(otra["file_id"], otra)
    cid = _id_de(_ocultas(fid).json(), "Sede Norte", "Observaciones")

    r = _ocultas(fid, [(cid, True)])
    assert r.status_code == 200
    estado = r.json()
    assert estado["enabled_count"] == 1
    habilitadas = [(s["sheet_name"], c["name"]) for s in estado["sheets"] for c in s["columns"] if c["enabled"]]
    assert habilitadas == [("Sede Norte", "Observaciones")]
    columna = next(c for s in estado["sheets"] for c in s["columns"] if c["enabled"])
    assert [(m["name"], m["sheet"], m["inferred_type"]) for m in columna["columns"]] == \
           [("Observaciones", "Sede Norte", "categorical")]

    # Ahora sí entra a la vista previa y a los gráficos de esa hoja...
    previa = _previa(fid, "Sede Norte", ["Observaciones", "N°", "Estado"])[0]
    assert previa["columns"] == ["Observaciones", "Estado"]
    assert all(fila["Observaciones"] for fila in previa["rows"])
    assert client.post("/api/excel/query", json={"file_id": fid, "sheet_name": "Sede Norte", "x": "Observaciones"}).status_code == 200
    # ...y sigue fuera en la otra hoja
    assert _previa(fid, "Sede Sur", ["Observaciones", "Estado"])[0]["columns"] == ["Estado"]

    # Lo que ya se veía no cambia en este archivo ni en el otro
    assert _vista(fid, carga) == antes
    assert _vista(otra["file_id"], otra) == antes_otra
    assert _ocultas(otra["file_id"]).json()["enabled_count"] == 0
    # El identificador de un archivo no sirve en otro
    assert _ocultas(otra["file_id"], [(cid, True)]).status_code == 404


def test_volver_a_ocultar_deja_todo_como_al_cargar():
    carga = _subir(_excel_mixto())
    fid = carga["file_id"]
    antes = _vista(fid, carga)
    estado0 = _ocultas(fid).json()
    cid = _id_de(estado0, "Sede Sur", "N°")

    assert _ocultas(fid, [(cid, True)]).json()["enabled_count"] == 1
    assert _ocultas(fid, [(cid, True)]).json()["enabled_count"] == 1      # repetir no duplica
    assert _previa(fid, "Sede Sur", ["N°", "Estado"])[0]["columns"] == ["N°", "Estado"]
    estado = _ocultas(fid, [(cid, False)]).json()

    assert estado == estado0
    assert _vista(fid, carga) == antes
    previa = _previa(fid, "Sede Sur", ["N°", "Estado"])[0]
    assert previa["columns"] == ["Estado"]
    assert all(set(fila) == {"Estado"} for fila in previa["rows"])


def test_identificador_inexistente_da_error_claro_y_no_cambia_nada():
    fid = _subir(_excel_mixto())["file_id"]
    estado0 = _ocultas(fid).json()
    cid = _id_de(estado0, "Sede Norte", "Observaciones")

    r = _ocultas(fid, [(cid, True), ("no-existe", True)])
    assert r.status_code == 404
    assert "no existe en este archivo" in r.json()["detail"]
    assert _ocultas(fid).json() == estado0          # ni siquiera el cambio válido se aplicó
    # El título no sirve como identificador
    assert _ocultas(fid, [("Observaciones", True)]).status_code == 404


def test_sesion_expirada_da_error_claro():
    fid = _subir(_excel_mixto())["file_id"]
    cid = _id_de(_ocultas(fid).json(), "Sede Norte", "Observaciones")
    session_store.delete(fid)          # lo mismo que ocurre al expirar

    for r in (_ocultas(fid), _ocultas(fid, [(cid, True)])):
        assert r.status_code == 404
        assert "expiró" in r.json()["detail"]
    assert _ocultas("00000000-0000-0000-0000-000000000000").status_code == 404


def test_la_columna_habilitada_recibe_la_misma_limpieza_y_tipado_que_las_demas():
    """En el libro, «Observaciones» repite los valores de «Tipo de nota» y
    «Fecha de nacimiento» los de «Fecha de ingreso»: deben quedar idénticas."""
    carga = _subir(_excel_mixto())
    fid = carga["file_id"]
    estado = _ocultas(fid).json()
    estado = _ocultas(fid, [(_id_de(estado, "Sede Norte", "Observaciones"), True),
                            (_id_de(estado, "Sede Norte", "Fecha de nacimiento"), True)]).json()
    por_nombre = {c["name"]: c for c in carga["sheets"][0]["columns"]}
    for c in estado["sheets"][0]["columns"]:
        por_nombre.update({m["name"]: m for m in c["columns"]})

    campos = ("inferred_type", "values", "min", "max", "non_null_count", "unique_count", "chartable", "fill_rate")
    for habilitada, gemela in (("Observaciones", "Tipo de nota"), ("Fecha de nacimiento", "Fecha de ingreso")):
        assert {k: por_nombre[habilitada][k] for k in campos} == {k: por_nombre[gemela][k] for k in campos}
    assert por_nombre["Fecha de nacimiento"]["inferred_type"] == "date"

    columnas = ["Tipo de nota", "Observaciones", "Fecha de ingreso", "Fecha de nacimiento"]
    filas = _previa(fid, "Sede Norte", columnas)[0]
    assert filas["columns"] == columnas                      # cada una vuelve a su posición original
    assert all(f["Observaciones"] == f["Tipo de nota"] and f["Fecha de nacimiento"] == f["Fecha de ingreso"]
               for f in filas["rows"])

    for habilitada, gemela in (("Observaciones", "Tipo de nota"), ("Fecha de nacimiento", "Fecha de ingreso")):
        a = client.post("/api/excel/query", json={"file_id": fid, "sheet_name": "Sede Norte", "x": gemela}).json()
        b = client.post("/api/excel/query", json={"file_id": fid, "sheet_name": "Sede Norte", "x": habilitada}).json()
        assert (a["labels"], a["series"][0]["values"], a["total"]) == (b["labels"], b["series"][0]["values"], b["total"])


def test_texto_con_forma_de_formula_se_neutraliza_igual_en_una_columna_habilitada():
    valores = ["@lote interno", "-pendiente", "Entregado"]
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Turnos"
    ws.append(["Area", "Observaciones", "Cantidad"])
    for i in range(18):
        ws.append([valores[i % 3], valores[i % 3], 2 + i % 4])
    buf = io.BytesIO()
    wb.save(buf)
    fid = _subir(buf.getvalue())["file_id"]
    _ocultas(fid, [(_id_de(_ocultas(fid).json(), "Turnos", "Observaciones"), True)])

    a = client.post("/api/excel/query", json={"file_id": fid, "sheet_name": "Turnos", "x": "Area"}).json()
    b = client.post("/api/excel/query", json={"file_id": fid, "sheet_name": "Turnos", "x": "Observaciones"}).json()
    assert a["labels"] == b["labels"] and len(b["labels"]) == 3
    assert not any(etiqueta[:1] in "=+-@" for etiqueta in b["labels"])


def test_los_grupos_de_menos_de_tres_siguen_ocultos_en_una_columna_habilitada():
    fid = _subir(_excel_mixto())["file_id"]
    _ocultas(fid, [(_id_de(_ocultas(fid).json(), "Sede Norte", "Observaciones"), True)])

    q = client.post("/api/excel/query", json={
        "file_id": fid, "sheet_name": "Sede Norte", "x": "Observaciones", "order": "desc"}).json()
    assert q["series"][0]["values"] == [10.0, 8.0, None]      # el grupo de 2 filas no muestra su valor
    assert q["suppressed"] == 1
    cruce = client.post("/api/excel/query", json={
        "file_id": fid, "sheet_name": "Sede Norte", "x": "Estado", "series": "Observaciones"}).json()
    assert cruce["suppressed"] >= 1
    assert all(v is None or v == 0 or v >= 3 for serie in cruce["series"] for v in serie["values"])


def test_hoja_con_todas_sus_columnas_ocultas_aparece_solo_al_habilitar():
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Datos"
    ws.append(["Estado", "Cantidad"])
    for i in range(12):
        ws.append([["Activo", "Inactivo"][i % 2], 3 + i % 5])
    ws2 = wb.create_sheet("Notas")
    ws2.append(["Observaciones", "Teléfono"])
    for i in range(12):
        ws2.append([NOTAS[i % 3], f"09{80000000 + i * 1237:08d}"])
    buf = io.BytesIO()
    wb.save(buf)
    carga = _subir(buf.getvalue())
    fid = carga["file_id"]
    assert [s["sheet_name"] for s in carga["sheets"]] == ["Datos"]
    antes = _vista(fid, carga)
    assert _previa(fid, "Notas", ["Observaciones", "Teléfono"]) == []

    estado0 = _ocultas(fid).json()
    grupo = next(s for s in estado0["sheets"] if s["sheet_name"] == "Notas")
    assert grupo["total_rows"] == 12 and len(grupo["columns"]) == 2
    cid = _id_de(estado0, "Notas", "Observaciones")

    _ocultas(fid, [(cid, True)])
    previa = _previa(fid, "Notas", ["Observaciones", "Teléfono"])[0]
    assert previa["columns"] == ["Observaciones"] and previa["total_rows"] == 12     # el teléfono sigue fuera
    assert _vista(fid, carga) == antes

    assert _ocultas(fid, [(cid, False)]).json() == estado0
    assert _previa(fid, "Notas", ["Observaciones", "Teléfono"]) == []
    assert _vista(fid, carga) == antes


def test_el_estado_de_columnas_ocultas_no_trae_valores_de_celdas():
    r = client.post("/api/excel/inspect", files={"file": ("personales.xlsx", _excel_con_datos_personales())})
    texto = _ocultas(r.json()["file_id"]).text
    assert _cedula(1) not in texto and "0980001237" not in texto
    assert f"{NOMBRES[1]} {APELLIDOS[1]}" not in texto


def test_cada_motivo_cabe_en_una_linea_corta_y_no_nombra_reglas():
    for motivo in privacy.HIDDEN_REASON_TEXT.values():
        assert len(motivo) <= 50 and "\n" not in motivo and motivo.endswith(".")
        assert "_" not in motivo and "regla" not in motivo.lower()
