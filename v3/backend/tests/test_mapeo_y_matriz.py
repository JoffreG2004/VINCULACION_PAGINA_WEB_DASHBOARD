"""v7 · Mapeo de columnas, indicadores por rangos, ayuno y matriz X/Y.
Todos los datos son inventados."""
import io

import pytest
from fastapi.testclient import TestClient
from openpyxl import Workbook

from app.main import app
from app.services.derived_columns import ATE, FASTED, FASTING_COLUMN, UNKNOWN, fasting_state
from app.services.indicators import signature

client = TestClient(app)

PRESION = ["Óptima", "Normal", "Normal alta", "Grado 1", "Grado 2", "Grado 3"]
GLICEMIA = ["Sin alerta", "Por confirmar", "Prediabetes", "Diabetes"]


def _libro(hojas: dict[str, list[list]]) -> bytes:
    wb = Workbook()
    wb.remove(wb.active)
    for nombre, filas in hojas.items():
        ws = wb.create_sheet(nombre)
        for fila in filas:
            ws.append(fila)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _subir(hojas) -> str:
    r = client.post("/api/excel/inspect", files={"file": ("inventado.xlsx", _libro(hojas))})
    assert r.status_code == 200, r.text
    return r.json()["file_id"]


def _consulta(file_id, hoja, **q):
    r = client.post("/api/excel/query", json={"file_id": file_id, "sheet_name": hoja, **q})
    assert r.status_code == 200, r.text
    return r.json()


def _conteo(r) -> dict:
    return dict(zip(r["labels"], r["series"][0]["values"]))


def _presion(aliases=None):
    return {"name": "Nivel", "type": "grade", "labels": PRESION, "missing_label": "Sin dato", "aliases": aliases or {},
            "parts": [{"source": "Sistólica", "cuts": [120, 130, 140, 160, 180], "min": 50, "max": 300},
                      {"source": "Diastólica", "cuts": [80, 85, 90, 100, 110], "min": 20, "max": 200}]}


# cada pareja se repite 3 veces para que ningún grupo quede oculto
PAREJAS = [(119, 79), (110, 82), (135, 70), (139, 90), (160, 80), (120, 110), (150, 85), (11, 70)]
NIVEL = ["Óptima", "Normal", "Normal alta", "Grado 1", "Grado 2", "Grado 3", "Grado 1", "Sin dato"]


def test_vale_el_nivel_mas_alto_y_un_valor_imposible_queda_sin_dato():
    filas = [["Sistólica", "Diastólica"]] + [list(p) for p in PAREJAS for _ in range(3)]
    fid = _subir({"A": filas})
    got = _conteo(_consulta(fid, "A", chart="bar", x="Nivel", indicators=[_presion()]))
    esperado = {n: 3 * NIVEL.count(n) for n in PRESION + ["Sin dato"]}
    assert got == esperado
    r = client.post("/api/excel/indicators", json={
        "file_id": fid, "indicators": [{**_presion(), "id": "p"}], "sheets": [{"sheet_name": "A"}]}).json()
    assert r["status"]["p"]["out_of_range_by_place"] == {"A": 3}


def test_el_mapeo_funciona_en_cada_hoja_y_en_la_union():
    a = [["T.A SISTOLICA", "T.A DIASTOLICA"]] + [list(p) for p in PAREJAS for _ in range(3)]
    b = [["Máxima", "Mínima"]] + [list(p) for p in PAREJAS for _ in range(4)]
    fid = _subir({"Norte": a, "Sur": b})
    alias = {"Sistólica": {"Norte": "T.A SISTOLICA", "Sur": "Máxima"},
             "Diastólica": {"Norte": "T.A DIASTOLICA", "Sur": "Mínima"}}
    norte = _conteo(_consulta(fid, "Norte", chart="bar", x="Nivel", indicators=[_presion(alias)]))
    sur = _conteo(_consulta(fid, "Sur", chart="bar", x="Nivel", indicators=[_presion(alias)]))
    unida = _conteo(_consulta(fid, "", sheets=["Norte", "Sur"], chart="bar", x="Nivel", indicators=[_presion(alias)],
                              variables=[{"name": k, "columns": v} for k, v in alias.items()]))
    assert unida == {k: norte[k] + sur[k] for k in norte}
    assert norte["Grado 1"] == 6 and sur["Grado 1"] == 8


def test_el_mapeo_usa_solo_el_titulo_confirmado_en_esa_hoja():
    """Dos glicemias en la misma hoja: no se mezclan."""
    filas = [["Glucosa 1", "Glucosa 2"]] + [[90, 300]] * 4 + [[300, 90]] * 5
    fid = _subir({"A": filas, "B": [["Glucosa 2"]] + [[95]] * 2 + [[180]] * 3})
    d = {"name": "G", "type": "grade", "labels": ["baja", "alta"], "parts": [{"source": "Glicemia", "cuts": [200]}],
         "aliases": {"Glicemia": {"A": "Glucosa 1", "B": "Glucosa 2"}}}
    assert _conteo(_consulta(fid, "A", chart="bar", x="G", indicators=[d])) == {"baja": 4, "alta": 5}


def test_la_firma_no_depende_de_los_titulos_mapeados():
    assert signature(_presion({"Sistólica": {"A": "x"}})) == signature(_presion())
    otro = _presion()
    otro["parts"][0]["cuts"] = [120, 130, 140, 160, 190]
    assert signature(otro) != signature(_presion())


@pytest.mark.parametrize("texto, esperado", [
    ("Ayunas", FASTED), ("En ayunas ", FASTED), ("Hace 12 horas", FASTED), ("8 h", FASTED), ("Hace ocho horas", FASTED),
    ("Hace 2 horas y media", ATE), ("Dos horas", ATE), ("1h 30m", ATE), ("media hora", ATE), ("45 min", ATE), ("7 horas", ATE),
    ("07:00", UNKNOWN), ("7:30 am", UNKNOWN), ("7 pm del día anterior", UNKNOWN), ("No", UNKNOWN), ("", UNKNOWN),
    (None, UNKNOWN), ("no está en ayunas", UNKNOWN), ("ayunas, hace 3 horas", UNKNOWN), ("2 horas o 10 horas", UNKNOWN),
])
def test_estado_de_ayuno_es_prudente(texto, esperado):
    assert fasting_state(texto) == esperado


def _glicemia():
    return {"name": "G", "type": "grade", "labels": GLICEMIA, "missing_label": "Sin dato",
            "parts": [{"source": "Glicemia", "cuts": [100, 200, 200], "min": 20, "max": 1000}],
            "by": {"column": FASTING_COLUMN, "cases": [
                {"values": [FASTED], "cuts": [100, 100, 126]}, {"values": [ATE], "cuts": [200, 200, 200]}]}}


def test_la_glicemia_se_lee_segun_el_ayuno():
    casos = [(99, "Ayunas", 0), (100, "Ayunas", 2), (126, "Ayunas", 3), (150, "Hace 2 horas", 0), (200, "Hace 2 horas", 3),
             (99, "07:00", 0), (126, "07:00", 1), (200, "07:00", 3)]
    filas = [["Glicemia", "Última comida"]] + [[g, c] for g, c, _ in casos for _ in range(3)] + [[0, "Ayunas"]] * 3
    fid = _subir({"A": filas})
    r = client.post("/api/excel/derive", json={
        "file_id": fid, "items": [{"sheet_name": "A", "column": "Última comida", "kind": "fasting"}]})
    assert r.status_code == 200, r.text
    meta = r.json()["sheets"][0]["columns"][0]
    assert meta["name"] == FASTING_COLUMN and meta["values"] == [FASTED, ATE, UNKNOWN]
    assert "07:00" not in r.text
    got = _conteo(_consulta(fid, "A", chart="bar", x="G", indicators=[_glicemia()]))
    esperado = {n: 3 * sum(1 for c in casos if c[2] == i) for i, n in enumerate(GLICEMIA)}
    assert got == {**esperado, "Sin dato": 3}
    # repetirlo no duplica la columna
    assert client.post("/api/excel/derive", json={
        "file_id": fid, "items": [{"sheet_name": "A", "column": "Última comida", "kind": "fasting"}]}).status_code == 200
    ids = [c["name"] for s in client.get(f"/api/excel/session/{fid}/summary").json()["sheets"] for c in s["columns"]]
    assert ids.count(FASTING_COLUMN) == 1


def test_calcular_el_ayuno_con_una_columna_que_no_existe_no_cambia_nada():
    fid = _subir({"A": [["Glicemia"]] + [[90 + i] for i in range(9)]})
    r = client.post("/api/excel/derive", json={"file_id": fid, "items": [{"sheet_name": "A", "column": "X", "kind": "fasting"}]})
    assert r.status_code == 400 and "ya no está" in r.json()["detail"]


def test_la_celda_de_la_matriz_se_puede_filtrar_y_da_el_mismo_conteo():
    filas = [["Edad", "Diastólica"]] + [[20 + (i * 7) % 60, 60 + (i * 3) % 45] for i in range(200)]
    fid = _subir({"A": filas})
    m = _consulta(fid, "A", chart="heatmap", x="Edad", series="Diastólica")
    assert len(m["x_bounds"]) == len(m["labels"]) and len(m["series_bounds"]) == len(m["series"])
    revisadas = 0
    for j, serie in enumerate(m["series"]):
        for i, valor in enumerate(serie["values"]):
            if not valor:
                continue
            filtros = []
            for col, b in (("Edad", m["x_bounds"][i]), ("Diastólica", m["series_bounds"][j])):
                if b["from"] is not None:
                    filtros.append({"col": col, "op": "gte", "value": str(b["from"])})
                if b["to"] is not None:
                    filtros.append({"col": col, "op": "lt", "value": str(b["to"])})
            assert _consulta(fid, "A", chart="bar", x="Edad", filters=filtros)["total"] == valor
            revisadas += 1
    assert revisadas > 5


def test_la_matriz_admite_mas_columnas_y_no_pierde_otros():
    """Con más rangos que los admitidos, «Otros» sigue a la vista (antes se perdía)."""
    filas = [["Grupo", "Mes"]] + [["a", f"2024-{m:02d}-15"] for m in range(1, 13) for _ in range(4)]
    fid = _subir({"A": filas})
    matriz = _consulta(fid, "A", chart="heatmap", x="Grupo", series="Mes")
    assert len(matriz["series"]) == 12
    barras = _consulta(fid, "A", chart="stacked", x="Grupo", series="Mes")
    assert barras["series"][-1]["name"] == "Otros"
    assert sum(s["values"][0] for s in barras["series"]) == 48


# --- Valores imposibles y límites de cada grupo en todos los gráficos ------- #

def test_un_valor_imposible_no_entra_en_el_promedio_ni_en_los_rangos():
    filas = [["Lugar", "Glicemia"]] + [["Norte", 100]] * 4 + [["Norte", 0]] + [["Sur", 120]] * 4 + [["Sur", 5000]]
    fid = _subir({"A": filas})
    base = {"chart": "bar", "x": "Lugar", "y": "Glicemia", "agg": "mean"}
    assert _conteo(_consulta(fid, "A", **base))["Norte"] == 80   # sin mapear no se toca nada
    r = _consulta(fid, "A", **base, limits={"Glicemia": [20, 1000]})
    assert _conteo(r) == {"Norte": 100, "SUR": 120}
    assert r["impossible"] == 2
    z = _consulta(fid, "A", chart="bar", x="Glicemia", limits={"Glicemia": [20, 1000]})
    assert z["total"] == 8 and z["impossible"] == 2
    # solo se avisa en los gráficos que usan esa columna
    assert "impossible" not in _consulta(fid, "A", chart="bar", x="Lugar", limits={"Glicemia": [20, 1000]})


def test_los_limites_tambien_valen_en_hojas_unidas():
    fid = _subir({"A": [["Glucosa"]] + [[100]] * 4 + [[0]], "B": [["Glic"]] + [[200]] * 4 + [[1]]})
    r = _consulta(fid, "", sheets=["A", "B"], variables=[{"name": "Glicemia", "columns": {"A": "Glucosa", "B": "Glic"}}],
                  chart="bar", x="Hoja", y="Glicemia", agg="min", limits={"Glicemia": [20, 1000]})
    assert _conteo(r) == {"A": 100, "B": 200} and r["impossible"] == 2


@pytest.mark.parametrize("chart", ["bar", "line", "donut"])
def test_filtrar_por_un_grupo_devuelve_justo_ese_grupo(chart):
    fid = _subir({"A": [["Sexo", "Edad"]] + [[sx, e] for e in range(20, 90) for sx in ("F", "M")]})
    r = _consulta(fid, "A", chart=chart, x="Edad")
    for label, n, b in zip(r["labels"], r["series"][0]["values"], r["x_bounds"]):
        filtros = [{"col": "Edad", "op": op, "values": [], "value": str(v)} for op, v in (("gte", b["from"]), ("lt", b["to"])) if v is not None]
        assert _consulta(fid, "A", chart="bar", x="Edad", filters=filtros)["total"] == n, label


def test_limites_mal_escritos_se_rechazan():
    fid = _subir({"A": [["Edad"]] + [[30]] * 4})
    r = client.post("/api/excel/query", json={"file_id": fid, "sheet_name": "A", "x": "Edad", "limits": {"Edad": [0]}})
    assert r.status_code == 422


def test_indicio_de_diabetes_por_edad_cuenta_casos_y_personas_con_dato():
    """Lo que pide la vista «Indicio de diabetes»: casos y personas con glicemia, por grupo de edad y por presión 140/90."""
    filas = [["EDAD", "TAS", "TAD", "GLI"]]
    filas += [[50, 120, 70, 210]] * 3 + [[50, 120, 70, 90]] * 7      # 45–64: 3 de 10
    filas += [[80, 150, 70, 250]] * 2 + [[80, 130, 95, 90]] * 4      # 75 o más: 2 casos, se ocultan
    filas += [[45, 139, 89, 90]] * 3 + [[70, 120, 70, None]] * 3     # 45 ya es 45–64; sin glicemia no cuenta
    fid = _subir({"A": filas})
    indicadores = [
        {"name": "Indicio", "type": "grade", "labels": GLICEMIA, "missing_label": "Sin dato", "aliases": {"Glicemia": {"A": "GLI"}},
         "parts": [{"source": "Glicemia", "cuts": [100, 200, 200], "min": 20, "max": 1000}]},
        {"name": "Edad grupos", "type": "threshold", "source": "Edad", "cuts": [45, 65, 75], "aliases": {"Edad": {"A": "EDAD"}},
         "labels": ["Menos de 45", "45–64", "65–74", "75 o más"]},
        {"name": "Alta", "type": "grade", "labels": ["Menos", "140/90 o más"], "aliases": {"S": {"A": "TAS"}, "D": {"A": "TAD"}},
         "parts": [{"source": "S", "cuts": [140]}, {"source": "D", "cuts": [90]}]},
    ]
    def pide(x, op, valores):
        return _conteo(_consulta(fid, "A", chart="bar", x=x, indicators=indicadores,
                                 filters=[{"col": "Indicio", "op": op, "values": valores}]))
    assert pide("Edad grupos", "not_in", ["Sin dato"]) == {"45–64": 13, "75 o más": 6}
    assert pide("Edad grupos", "in", ["Diabetes"]) == {"45–64": 3, "75 o más": None}
    assert pide("Alta", "not_in", ["Sin dato"]) == {"Menos": 13, "140/90 o más": 6}
