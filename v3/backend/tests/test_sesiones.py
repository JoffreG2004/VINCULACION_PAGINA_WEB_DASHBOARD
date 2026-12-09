"""
v6 · Varios análisis a la vez: cada archivo cargado tiene su propia sesión en
memoria, independiente de las demás, y se puede liberar al cerrar su análisis.
Solo datos sintéticos.
"""
from fastapi.testclient import TestClient

from app.main import app
from app.services.session_store import session_store
from test_columnas_ocultas import _excel_mixto, _id_de, _ocultas, _previa, _subir

client = TestClient(app)

SESION_EXPIRADA = "La sesión del archivo expiró o no existe. Vuelve a cargar el Excel."


def _estado(file_id: str) -> dict:
    r = client.get(f"/api/excel/session/{file_id}")
    assert r.status_code == 200
    return r.json()


def _conteo(file_id: str):
    return client.post("/api/excel/query", json={"file_id": file_id, "sheet_name": "Sede Norte", "x": "Estado"})


def test_cerrar_un_analisis_libera_su_sesion_y_deja_de_responder():
    fid = _subir(_excel_mixto())["file_id"]
    assert _estado(fid) == {"active": True}

    assert client.delete(f"/api/excel/session/{fid}").status_code == 204
    assert _estado(fid) == {"active": False}
    assert session_store.get(fid) is None
    for r in (_conteo(fid), _ocultas(fid),
              client.post("/api/excel/preview", json={"file_id": fid, "selections": [{"sheet_name": "Sede Norte", "columns": ["Estado"]}]})):
        assert r.status_code == 404 and r.json()["detail"] == SESION_EXPIRADA


def test_liberar_una_sesion_que_no_existe_no_falla():
    assert client.delete("/api/excel/session/no-existe").status_code == 204
    fid = _subir(_excel_mixto())["file_id"]
    assert client.delete(f"/api/excel/session/{fid}").status_code == 204
    assert client.delete(f"/api/excel/session/{fid}").status_code == 204
    assert _estado("no-existe") == {"active": False}


def test_cerrar_un_analisis_no_afecta_a_los_demas():
    a, b, c = (_subir(_excel_mixto())["file_id"] for _ in range(3))
    antes = _conteo(c).json()
    client.delete(f"/api/excel/session/{b}")
    assert [_estado(x)["active"] for x in (a, b, c)] == [True, False, True]
    assert _conteo(a).status_code == 200 and _conteo(c).json() == antes


def test_el_mismo_archivo_en_dos_analisis_no_comparte_nada():
    """Lo habilitado en un análisis no aparece en el otro, aunque sea el mismo Excel."""
    a, b = _subir(_excel_mixto())["file_id"], _subir(_excel_mixto())["file_id"]
    assert a != b
    estado_a, estado_b = _ocultas(a).json(), _ocultas(b).json()
    ids_a = {c["id"] for s in estado_a["sheets"] for c in s["columns"]}
    ids_b = {c["id"] for s in estado_b["sheets"] for c in s["columns"]}
    grupos_a = {c["group"] for s in estado_a["sheets"] for c in s["columns"]}
    grupos_b = {c["group"] for s in estado_b["sheets"] for c in s["columns"]}
    assert not ids_a & ids_b and not grupos_a & grupos_b

    _ocultas(a, [(_id_de(estado_a, "Sede Norte", "CÉDULA"), True)], confirmar=True)
    assert _ocultas(a).json()["identity_enabled_count"] == 1
    assert _ocultas(b).json() == estado_b                       # el otro análisis sigue por defecto
    assert "CÉDULA" in _previa(a, "Sede Norte", ["CÉDULA"])[0]["rows"][0]
    assert "CÉDULA" not in str(_previa(b, "Sede Norte", ["CÉDULA", "Estado"]))
    # Un identificador de columna de un análisis no sirve en el otro
    assert _ocultas(b, [(_id_de(estado_a, "Sede Norte", "Observaciones"), True)]).status_code == 404


def test_consultar_el_estado_no_renueva_el_tiempo_de_vida():
    fid = _subir(_excel_mixto())["file_id"]
    sesion = session_store.get(fid)
    sesion.created_at -= 1800
    marca = sesion.created_at
    assert _estado(fid) == {"active": True}
    assert sesion.created_at == marca
    sesion.created_at -= 1801                                   # ya pasó el tiempo de vida
    assert _estado(fid) == {"active": False}
    assert _conteo(fid).status_code == 404


# --------------------------------------------------------------------------- #
# Retomar un análisis cuya sesión sigue viva (sin volver a subir el archivo)
# --------------------------------------------------------------------------- #
def _resumen(file_id: str):
    return client.get(f"/api/excel/session/{file_id}/summary")


def test_el_resumen_de_una_sesion_viva_es_igual_al_de_la_carga():
    carga = _subir(_excel_mixto())
    r = _resumen(carga["file_id"])
    assert r.status_code == 200
    assert r.json() == carga


def test_el_resumen_no_cambia_al_habilitar_columnas_ocultas():
    """Lo habilitado se consulta aparte: el resumen sigue siendo el de la carga
    y no trae la descripción ni los valores de esas columnas."""
    carga = _subir(_excel_mixto())
    fid = carga["file_id"]
    estado = _ocultas(fid).json()
    ids = [c["id"] for s in estado["sheets"] for c in s["columns"]]
    assert ids
    cambios = [{"column_id": i, "visible": True} for i in ids]
    r = client.post("/api/excel/hidden-columns", json={"file_id": fid, "changes": cambios, "confirm_identity": True})
    assert r.status_code == 200 and r.json()["enabled_count"] == len(ids)
    assert _resumen(fid).json() == carga


def test_el_resumen_de_una_sesion_expirada_responde_404():
    fid = _subir(_excel_mixto())["file_id"]
    client.delete(f"/api/excel/session/{fid}")
    r = _resumen(fid)
    assert r.status_code == 404 and r.json()["detail"] == SESION_EXPIRADA
    assert _resumen("no-existe").status_code == 404
