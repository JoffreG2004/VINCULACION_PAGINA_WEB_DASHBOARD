"""
v6 · Unir hojas de un mismo Excel para graficarlas juntas.

Reglas que se comprueban: cómo se comparan los títulos de columna, que la unión
suma las filas de las hojas y agrega el campo «Hoja», que una variable puede
tener un título distinto en cada hoja, qué pasa cuando falta en alguna hoja o
cambia de tipo, y que la protección de grupos pequeños sigue vigente.

Todos los datos son sintéticos: se inventan por código y el Excel se arma en memoria.
"""
import io
from collections import Counter
from datetime import date, timedelta

import openpyxl
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services.query_engine import QueryError
from app.services.session_store import session_store
from app.services.sheet_union import build_union, normalize_name, unit_of

client = TestClient(app)

SESION_EXPIRADA = "La sesión del archivo expiró o no existe. Vuelve a cargar el Excel."
ESTADOS = ["Activo", "Inactivo", "Pendiente"]
TURNOS = ["Mañana", "Tarde"]


# --------------------------------------------------------------------------- #
# Datos sintéticos y ayudantes
# --------------------------------------------------------------------------- #
def _registros(cantidad: int, desfase: int = 0) -> list[dict]:
    """Registros inventados y deterministas. Cada combinación de estado y turno
    queda con 3 o más registros, para que nada se oculte salvo que la prueba lo busque."""
    return [
        {
            "estado": ESTADOS[(i + desfase) % 3],
            "turno": TURNOS[(i // 3) % 2],
            "peso": 50.5 + (i * 7 + desfase) % 30,
            "fecha": date(2024, 1, 5) + timedelta(days=9 * i),
            "glicemia": 80 + (i * 11 + desfase) % 60,
            "puntaje": 10 + (i + desfase) % 7,
            "zona": f"Zona {i % 12 + 1}",
            "vacia": None,
        }
        for i in range(cantidad)
    ]


def _libro(hojas: dict[str, tuple[dict[str, str], list[dict]]]) -> bytes:
    """Excel en memoria. Por hoja: {título de columna: campo del registro} y sus registros."""
    wb = openpyxl.Workbook()
    wb.remove(wb.active)
    for nombre, (titulos, registros) in hojas.items():
        ws = wb.create_sheet(nombre)
        ws.append(list(titulos))
        for registro in registros:
            ws.append([registro[campo] for campo in titulos.values()])
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _subir(contenido: bytes, nombre: str = "sintetico.xlsx") -> dict:
    r = client.post("/api/excel/inspect", files={"file": (nombre, contenido)})
    assert r.status_code == 200
    return r.json()


def _tipos(carga: dict, hoja: str) -> dict[str, str]:
    """Tipo que el servidor le dio a cada columna de una hoja al cargarla."""
    datos = next(s for s in carga["sheets"] if s["sheet_name"] == hoja)
    return {c["name"]: c["inferred_type"] for c in datos["columns"]}


def _una_hoja(file_id: str, hoja: str, **consulta):
    return client.post("/api/excel/query", json={"file_id": file_id, "sheet_name": hoja, **consulta})


def _unida(file_id: str, hojas: list[str], variables: list[dict], **consulta):
    return client.post("/api/excel/query", json={
        "file_id": file_id, "sheet_name": hojas[0] if hojas else "",
        "sheets": hojas, "variables": variables, **consulta,
    })


def _union(file_id: str, hojas: list, variables: list[dict] | None = None):
    seleccion = [h if isinstance(h, dict) else {"sheet_name": h, "columns": None} for h in hojas]
    return client.post("/api/excel/union", json={
        "file_id": file_id, "sheets": seleccion, "variables": variables or [],
    })


def _por_etiqueta(respuesta: dict, serie: int | str = 0) -> dict:
    """{etiqueta del eje X: valor} de una serie (por posición o por nombre)."""
    if isinstance(serie, str):
        datos = next(s for s in respuesta["series"] if s["name"] == serie)
    else:
        datos = respuesta["series"][serie]
    return dict(zip(respuesta["labels"], datos["values"]))


def _conteos(registros: list[dict], campo: str = "estado") -> dict:
    return dict(Counter(r[campo] for r in registros))


def _numeros(registros: list[dict], campo: str) -> list[float]:
    return [r[campo] for r in registros if isinstance(r[campo], (int, float))]


def _promedio(valores: list[float]):
    return pytest.approx(sum(valores) / len(valores), abs=0.006)


# Tres hojas de un mismo libro. El estado y el peso cambian de título entre
# hojas, la glicemia no está en «Sede Sur» y la fecha no está en «Sede Centro».
NORTE, SUR, CENTRO = _registros(24, 0), _registros(30, 1), _registros(21, 2)
POR_HOJA = {"Sede Norte": NORTE, "Sede Sur": SUR, "Sede Centro": CENTRO}
HOJAS = list(POR_HOJA)
TODOS = NORTE + SUR + CENTRO
TITULO_ESTADO = {"Sede Norte": "Estado", "Sede Sur": "Estado", "Sede Centro": "Situación"}
TITULO_PESO = {"Sede Norte": "Peso (kg)", "Sede Sur": "PESO", "Sede Centro": "Peso (kg)"}

VARIABLES = [
    {"name": "Estado", "columns": TITULO_ESTADO},
    {"name": "Turno", "columns": {h: "Turno" for h in HOJAS}},
    {"name": "Peso", "columns": TITULO_PESO},
    {"name": "Glicemia", "columns": {"Sede Norte": "Glicemia", "Sede Centro": "Glicemia"}},
    {"name": "Fecha de ingreso", "columns": {"Sede Norte": "Fecha de ingreso", "Sede Sur": "Fecha de ingreso"}},
]


def _libro_tres_sedes() -> bytes:
    return _libro({
        "Sede Norte": ({"Estado": "estado", "Turno": "turno", "Peso (kg)": "peso",
                        "Fecha de ingreso": "fecha", "Glicemia": "glicemia"}, NORTE),
        "Sede Sur": ({"Estado": "estado", "Turno": "turno", "PESO": "peso", "Fecha de ingreso": "fecha"}, SUR),
        "Sede Centro": ({"Situación": "estado", "Turno": "turno", "Peso (kg)": "peso", "Glicemia": "glicemia"}, CENTRO),
    })


@pytest.fixture(scope="module")
def carga_sedes() -> dict:
    return _subir(_libro_tres_sedes())


@pytest.fixture(scope="module")
def sedes(carga_sedes) -> str:
    return carga_sedes["file_id"]


# --------------------------------------------------------------------------- #
# Cómo se comparan los títulos de columna
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("titulo, esperado", [
    ("Peso (kg)", "peso"),
    ("PESO", "peso"),
    ("  peso  ", "peso"),
    ("T.A", "t a"),
    ("Presión   Arterial", "presion arterial"),
    ("Glicemia [mg/dl]", "glicemia"),
    ("Fecha_de-Ingreso", "fecha de ingreso"),
    ("ÍNDICE: masa/corporal", "indice masa corporal"),
    ("Situación", "situacion"),
    ("", ""),
    (None, ""),
])
def test_el_titulo_normalizado_ignora_mayusculas_tildes_puntuacion_y_unidades(titulo, esperado):
    assert normalize_name(titulo) == esperado


def test_titulos_que_solo_difieren_en_forma_se_normalizan_igual():
    assert normalize_name("Peso (kg)") == normalize_name("PESO") == normalize_name("peso.")
    assert normalize_name("Presión arterial") == normalize_name("PRESION ARTERIAL (mmHg)")
    assert normalize_name("Peso") != normalize_name("Talla")


@pytest.mark.parametrize("titulo, esperado", [
    ("Peso (kg)", "kg"),
    ("Talla [CM]", "cm"),
    ("Glicemia ( mg/dL )", "mg/dl"),
    ("PESO", ""),
    ("Peso (kg) inicial", ""),                              # el paréntesis no está al final
    ("Nota (observación muy larga del registro)", ""),      # demasiado largo para ser una unidad
    ("", ""),
    (None, ""),
])
def test_la_unidad_es_lo_escrito_entre_parentesis_al_final_del_titulo(titulo, esperado):
    assert unit_of(titulo) == esperado


# --------------------------------------------------------------------------- #
# Lo que el servidor describe antes de unir
# --------------------------------------------------------------------------- #
def test_las_columnas_sinteticas_quedan_con_el_tipo_esperado_al_cargar(carga_sedes):
    assert carga_sedes["hidden_columns"] == 0
    assert _tipos(carga_sedes, "Sede Norte") == {
        "Estado": "categorical", "Turno": "categorical", "Peso (kg)": "numeric",
        "Fecha de ingreso": "date", "Glicemia": "numeric",
    }
    assert _tipos(carga_sedes, "Sede Sur") == {
        "Estado": "categorical", "Turno": "categorical", "PESO": "numeric", "Fecha de ingreso": "date",
    }
    assert _tipos(carga_sedes, "Sede Centro") == {
        "Situación": "categorical", "Turno": "categorical", "Peso (kg)": "numeric", "Glicemia": "numeric",
    }


def test_la_descripcion_de_hojas_trae_titulo_tipo_titulo_normalizado_y_unidad(sedes):
    r = _union(sedes, HOJAS)
    assert r.status_code == 200
    hojas = {s["sheet_name"]: s for s in r.json()["sheets"]}
    assert list(hojas) == HOJAS
    assert {h: s["rows"] for h, s in hojas.items()} == {"Sede Norte": 24, "Sede Sur": 30, "Sede Centro": 21}
    assert hojas["Sede Norte"]["columns"] == [
        {"name": "Estado", "kind": "cat", "norm": "estado", "unit": "", "non_numeric": 0},
        {"name": "Turno", "kind": "cat", "norm": "turno", "unit": "", "non_numeric": 0},
        {"name": "Peso (kg)", "kind": "num", "norm": "peso", "unit": "kg", "non_numeric": 0},
        {"name": "Fecha de ingreso", "kind": "date", "norm": "fecha de ingreso", "unit": "", "non_numeric": 0},
        {"name": "Glicemia", "kind": "num", "norm": "glicemia", "unit": "", "non_numeric": 0},
    ]
    # El mismo dato con otro título queda con el mismo título normalizado
    sur = {c["name"]: c for c in hojas["Sede Sur"]["columns"]}
    assert sur["PESO"] == {"name": "PESO", "kind": "num", "norm": "peso", "unit": "", "non_numeric": 0}


def test_la_descripcion_respeta_las_columnas_elegidas_por_hoja(sedes):
    r = _union(sedes, [{"sheet_name": "Sede Norte", "columns": ["Glicemia", "Estado", "No existe"]}, "Sede Sur"])
    hojas = {s["sheet_name"]: [c["name"] for c in s["columns"]] for s in r.json()["sheets"]}
    assert hojas == {
        "Sede Norte": ["Estado", "Glicemia"],                      # en el orden de la hoja
        "Sede Sur": ["Estado", "Turno", "PESO", "Fecha de ingreso"],
    }


def test_sin_dos_hojas_o_sin_variables_no_hay_columnas_unidas(sedes):
    una = _union(sedes, ["Sede Norte"], VARIABLES).json()
    assert [s["sheet_name"] for s in una["sheets"]] == ["Sede Norte"]
    assert (una["columns"], una["problems"], una["rows"]) == ([], [], 0)

    sin_variables = _union(sedes, HOJAS, []).json()
    assert len(sin_variables["sheets"]) == 3
    assert (sin_variables["columns"], sin_variables["problems"], sin_variables["rows"]) == ([], [], 0)

    # Una hoja que no está en el archivo no cuenta como hoja de la unión
    con_inexistente = _union(sedes, ["Sede Norte", "No existe"], VARIABLES).json()
    assert [s["sheet_name"] for s in con_inexistente["sheets"]] == ["Sede Norte"]
    assert con_inexistente["columns"] == []


def test_la_union_describe_sus_columnas_y_la_primera_es_hoja(sedes):
    d = _union(sedes, HOJAS, VARIABLES).json()
    assert d["rows"] == 75 and d["problems"] == []
    columnas = {c["name"]: c for c in d["columns"]}
    assert list(columnas) == ["Hoja", "Estado", "Turno", "Peso", "Glicemia", "Fecha de ingreso"]

    hoja = d["columns"][0]
    assert hoja["inferred_type"] == "categorical" and hoja["values"] == HOJAS
    assert (hoja["non_null_count"], hoja["null_count"], hoja["unique_count"]) == (75, 0, 3)

    assert columnas["Estado"]["inferred_type"] == "categorical"
    assert columnas["Estado"]["values"] == ESTADOS
    assert columnas["Estado"]["sheets"] == HOJAS
    assert columnas["Peso"]["inferred_type"] == "numeric"
    assert columnas["Peso"]["unit"] == "kg"
    assert columnas["Peso"]["min"] == min(r["peso"] for r in TODOS)
    assert columnas["Peso"]["max"] == max(r["peso"] for r in TODOS)
    assert columnas["Fecha de ingreso"]["inferred_type"] == "date"
    assert all(c["chartable"] for c in d["columns"])


# --------------------------------------------------------------------------- #
# Unir hojas: totales y el campo «Hoja»
# --------------------------------------------------------------------------- #
def test_unir_tres_hojas_suma_sus_filas_y_hoja_sirve_de_eje_x(sedes):
    r = _unida(sedes, HOJAS, VARIABLES, x="Hoja")
    assert r.status_code == 200
    d = r.json()
    assert d["total"] == 24 + 30 + 21
    assert _por_etiqueta(d) == {"Sede Norte": 24, "Sede Sur": 30, "Sede Centro": 21}
    assert d["x_label"] == "Hoja" and d["sheets"] == HOJAS
    assert d["suppressed"] == 0 and d["filtered_out"] == 0


def test_unir_dos_hojas_solo_cuenta_las_hojas_elegidas(sedes):
    d = _unida(sedes, ["Sede Sur", "Sede Centro"], VARIABLES, x="Hoja").json()
    assert d["total"] == 51
    assert _por_etiqueta(d) == {"Sede Sur": 30, "Sede Centro": 21}
    assert d["sheets"] == ["Sede Sur", "Sede Centro"]


def test_hoja_como_dividir_por_coincide_con_consultar_cada_hoja_por_separado(sedes):
    d = _unida(sedes, HOJAS, VARIABLES, x="Estado", series="Hoja").json()
    assert d["series_label"] == "Hoja"
    assert sorted(s["name"] for s in d["series"]) == sorted(HOJAS)
    for hoja in HOJAS:
        sola = _una_hoja(sedes, hoja, x=TITULO_ESTADO[hoja]).json()
        assert _por_etiqueta(d, hoja) == _por_etiqueta(sola) == _conteos(POR_HOJA[hoja])


def test_hoja_como_filtro_deja_solo_los_registros_de_esa_hoja(sedes):
    filtro = [{"col": "Hoja", "op": "in", "values": ["Sede Sur"]}]
    d = _unida(sedes, HOJAS, VARIABLES, x="Estado", filters=filtro).json()
    sola = _una_hoja(sedes, "Sede Sur", x="Estado").json()
    assert d["total"] == 30 and d["filtered_out"] == 45
    assert _por_etiqueta(d) == _por_etiqueta(sola) == _conteos(SUR)

    excluye = [{"col": "Hoja", "op": "not_in", "values": ["Sede Sur"]}]
    d = _unida(sedes, HOJAS, VARIABLES, x="Estado", filters=excluye).json()
    assert d["total"] == 45
    assert _por_etiqueta(d) == _conteos(NORTE + CENTRO)


def test_el_conteo_de_la_union_es_la_suma_de_los_conteos_de_cada_hoja(sedes):
    d = _unida(sedes, HOJAS, VARIABLES, x="Turno").json()
    suma = Counter()
    for hoja in HOJAS:
        suma.update(_por_etiqueta(_una_hoja(sedes, hoja, x="Turno").json()))
    assert _por_etiqueta(d) == dict(suma) == _conteos(TODOS, "turno")


# --------------------------------------------------------------------------- #
# Variables con título distinto por hoja o presentes solo en algunas
# --------------------------------------------------------------------------- #
def test_una_variable_con_titulos_distintos_por_hoja_se_une_como_una_sola(sedes):
    d = _unida(sedes, HOJAS, VARIABLES, x="Estado").json()
    assert d["total"] == 75
    assert _por_etiqueta(d) == _conteos(TODOS)

    # Columna numérica con título distinto: promedio y suma sobre todas las hojas
    d = _unida(sedes, HOJAS, VARIABLES, x="Turno", y="Peso", agg="mean").json()
    assert d["y_label"] == "Promedio de Peso"
    assert _por_etiqueta(d) == {
        turno: _promedio([r["peso"] for r in TODOS if r["turno"] == turno]) for turno in TURNOS
    }
    d = _unida(sedes, HOJAS, VARIABLES, x="Hoja", y="Peso", agg="sum").json()
    assert _por_etiqueta(d) == {
        hoja: pytest.approx(sum(r["peso"] for r in registros)) for hoja, registros in POR_HOJA.items()
    }
    for hoja in HOJAS:   # y coincide con medir cada hoja por separado
        sola = _una_hoja(sedes, hoja, x="Turno", y=TITULO_PESO[hoja], agg="sum").json()
        assert sum(sola["series"][0]["values"]) == pytest.approx(_por_etiqueta(d)[hoja])


def test_una_columna_numerica_que_falta_en_una_hoja_deja_esa_hoja_sin_dato(sedes):
    d = _union(sedes, HOJAS, VARIABLES).json()
    glicemia = next(c for c in d["columns"] if c["name"] == "Glicemia")
    assert glicemia["sheets"] == ["Sede Norte", "Sede Centro"]
    assert (glicemia["non_null_count"], glicemia["null_count"]) == (45, 30)

    r = _unida(sedes, HOJAS, VARIABLES, x="Hoja", y="Glicemia", agg="mean")
    assert r.status_code == 200
    d = r.json()
    valores = _por_etiqueta(d)
    assert valores["Sede Sur"] is None                       # sin dato: no es cero
    assert valores["Sede Norte"] == _promedio([r["glicemia"] for r in NORTE])
    assert valores["Sede Centro"] == _promedio([r["glicemia"] for r in CENTRO])
    assert d["suppressed"] == 0 and "all_suppressed" not in d


def test_una_columna_que_falta_en_una_hoja_no_aporta_registros_de_esa_hoja(sedes):
    # La fecha no está en «Sede Centro»: sus 21 filas quedan sin fecha y no se agrupan
    r = _unida(sedes, HOJAS, VARIABLES, x="Fecha de ingreso")
    assert r.status_code == 200 and r.json()["total"] == 24 + 30

    r = _unida(sedes, HOJAS, VARIABLES, x="Hoja", series="Turno",
               filters=[{"col": "Glicemia", "op": "gte", "value": "0"}])
    d = r.json()
    assert d["total"] == 45 and d["filtered_out"] == 30
    assert "Sede Sur" not in d["labels"]


# --------------------------------------------------------------------------- #
# Tipos que no coinciden entre hojas
# --------------------------------------------------------------------------- #
def _libro_tipos_distintos() -> bytes:
    """«Resultado» es un número en dos hojas y un texto en la tercera."""
    numerico = {"Estado": "estado", "Resultado": "puntaje"}
    textual = [{**r, "resultado": ["Alto", "Bajo"][i % 2]} for i, r in enumerate(CENTRO)]
    return _libro({
        "Sede Norte": (numerico, NORTE),
        "Sede Sur": (numerico, SUR),
        "Sede Centro": ({"Estado": "estado", "Resultado": "resultado"}, textual),
    })


VARIABLES_TIPOS = [
    {"name": "Resultado", "columns": {h: "Resultado" for h in HOJAS}},
    {"name": "Estado", "columns": {h: "Estado" for h in HOJAS}},
]


def test_una_variable_numerica_en_unas_hojas_y_texto_en_otra_no_se_une_y_se_explica():
    carga = _subir(_libro_tipos_distintos())
    assert _tipos(carga, "Sede Norte")["Resultado"] == "numeric"
    assert _tipos(carga, "Sede Sur")["Resultado"] == "numeric"
    assert _tipos(carga, "Sede Centro")["Resultado"] == "categorical"
    fid = carga["file_id"]

    r = _union(fid, HOJAS, VARIABLES_TIPOS)
    assert r.status_code == 200
    d = r.json()
    assert [c["name"] for c in d["columns"]] == ["Hoja", "Estado"]     # el resto sí se une
    assert [p["name"] for p in d["problems"]] == ["Resultado"]
    detalle = d["problems"][0]["detail"]
    assert "hoja «Sede Centro»" in detalle and "«Resultado»" in detalle
    assert "número" in detalle and "texto o categoría" in detalle
    assert "«Sede Norte»" not in detalle and "«Sede Sur»" not in detalle   # solo nombra la que difiere
    assert d["rows"] == 75


def test_la_union_sigue_funcionando_aunque_una_variable_no_se_pueda_unir():
    fid = _subir(_libro_tipos_distintos())["file_id"]
    d = _unida(fid, HOJAS, VARIABLES_TIPOS, x="Estado", series="Hoja").json()
    assert d["total"] == 75
    for hoja in HOJAS:
        assert _por_etiqueta(d, hoja) == _conteos(POR_HOJA[hoja])

    # La variable que no se unió no existe como columna de la unión
    r = _unida(fid, HOJAS, VARIABLES_TIPOS, x="Resultado")
    assert r.status_code == 400 and r.json()["detail"] == "Columna no válida."


# --------------------------------------------------------------------------- #
# Textos dentro de una columna numérica
# --------------------------------------------------------------------------- #
def _con_textos(registros: list[dict], textos: dict[int, str]) -> list[dict]:
    return [{**r, "glicemia": textos.get(i, r["glicemia"])} for i, r in enumerate(registros)]


MIXTA_NORTE = _con_textos(NORTE, {3: "rechaza", 15: "12 seg"})
MIXTA_SUR = _con_textos(SUR, {8: "sin ayuno"})
VARIABLES_MIXTAS = [
    {"name": "Glicemia", "columns": {"Sede Norte": "Glicemia", "Sede Sur": "Glicemia"}},
    {"name": "Estado", "columns": {"Sede Norte": "Estado", "Sede Sur": "Estado"}},
]


def _libro_con_textos_entre_numeros() -> bytes:
    titulos = {"Estado": "estado", "Glicemia": "glicemia"}
    return _libro({"Sede Norte": (titulos, MIXTA_NORTE), "Sede Sur": (titulos, MIXTA_SUR)})


def test_los_textos_dentro_de_una_columna_numerica_no_entran_al_promedio_y_se_informan():
    carga = _subir(_libro_con_textos_entre_numeros())
    fid = carga["file_id"]
    # pocos textos entre muchos números: la columna sigue siendo numérica
    assert _tipos(carga, "Sede Norte")["Glicemia"] == "numeric"
    assert _tipos(carga, "Sede Sur")["Glicemia"] == "numeric"

    dos = ["Sede Norte", "Sede Sur"]
    r = _unida(fid, dos, VARIABLES_MIXTAS, x="Hoja", y="Glicemia", agg="mean")
    assert r.status_code == 200
    d = r.json()
    assert d["y_non_numeric"] == 3
    assert d["total"] == 54                                   # las filas con texto siguen contando como registros
    assert _por_etiqueta(d) == {
        "Sede Norte": _promedio(_numeros(MIXTA_NORTE, "glicemia")),
        "Sede Sur": _promedio(_numeros(MIXTA_SUR, "glicemia")),
    }
    assert len(_numeros(MIXTA_NORTE, "glicemia")) == 22 and len(_numeros(MIXTA_SUR, "glicemia")) == 29

    # Con una sola hoja se informa lo de esa hoja
    sola = _una_hoja(fid, "Sede Norte", x="Estado", y="Glicemia", agg="mean").json()
    assert sola["y_non_numeric"] == 2
    # Y si la medida es el conteo no hay nada que advertir
    assert "y_non_numeric" not in _unida(fid, dos, VARIABLES_MIXTAS, x="Hoja").json()


def test_la_descripcion_de_la_union_informa_cuantos_valores_no_son_numeros():
    fid = _subir(_libro_con_textos_entre_numeros())["file_id"]
    d = _union(fid, ["Sede Norte", "Sede Sur"], VARIABLES_MIXTAS).json()
    por_hoja = {s["sheet_name"]: {c["name"]: c["non_numeric"] for c in s["columns"]} for s in d["sheets"]}
    assert por_hoja == {
        "Sede Norte": {"Estado": 0, "Glicemia": 2},
        "Sede Sur": {"Estado": 0, "Glicemia": 1},
    }
    unidas = {c["name"]: c for c in d["columns"]}
    assert unidas["Glicemia"]["excluded_non_numeric_count"] == 3
    assert unidas["Glicemia"]["non_null_count"] == 51
    assert unidas["Estado"]["excluded_non_numeric_count"] == 0
    # Los textos no viajan en la respuesta
    assert "rechaza" not in str(d) and "12 seg" not in str(d)


# --------------------------------------------------------------------------- #
# Grupos con menos de 3 registros
# --------------------------------------------------------------------------- #
def _con_estado_raro(registros: list[dict], posiciones: tuple[int, ...]) -> list[dict]:
    return [{**r, "estado": "Derivado" if i in posiciones else r["estado"]} for i, r in enumerate(registros)]


# Dos registros «Derivado» en una sola hoja, uno en cada turno
SUR_CON_RARO = _con_estado_raro(_registros(21, 1), (4, 7))
VARIABLES_PEQUENOS = [
    {"name": "Estado", "columns": {"Sede Norte": "Estado", "Sede Sur": "Estado"}},
    {"name": "Turno", "columns": {"Sede Norte": "Turno", "Sede Sur": "Turno"}},
]


def _libro_con_grupo_pequeno() -> bytes:
    titulos = {"Estado": "estado", "Turno": "turno"}
    return _libro({"Sede Norte": (titulos, NORTE), "Sede Sur": (titulos, SUR_CON_RARO)})


def test_un_grupo_con_menos_de_tres_registros_tambien_se_oculta_en_la_union():
    assert {r["turno"] for r in SUR_CON_RARO if r["estado"] == "Derivado"} == set(TURNOS)
    fid = _subir(_libro_con_grupo_pequeno())["file_id"]
    dos = ["Sede Norte", "Sede Sur"]

    d = _unida(fid, dos, VARIABLES_PEQUENOS, x="Estado").json()
    valores = _por_etiqueta(d)
    assert valores["Derivado"] is None and d["suppressed"] == 1
    esperado = _conteos(NORTE + SUR_CON_RARO)
    assert {k: v for k, v in valores.items() if k != "Derivado"} == {k: v for k, v in esperado.items() if k != "Derivado"}
    assert d["total"] == 45 and "all_suppressed" not in d

    # Dividido por hoja: oculto donde hay 2, cero donde no hay ninguno
    d = _unida(fid, dos, VARIABLES_PEQUENOS, x="Estado", series="Hoja").json()
    assert _por_etiqueta(d, "Sede Sur")["Derivado"] is None
    assert _por_etiqueta(d, "Sede Norte")["Derivado"] == 0
    assert d["suppressed"] == 1


def test_si_todos_los_grupos_de_la_union_son_pequenos_se_explica_y_no_se_muestra_nada():
    fid = _subir(_libro_con_grupo_pequeno())["file_id"]
    r = _unida(fid, ["Sede Norte", "Sede Sur"], VARIABLES_PEQUENOS, x="Turno",
               filters=[{"col": "Estado", "op": "in", "values": ["Derivado"]}])
    assert r.status_code == 200
    d = r.json()
    assert d["total"] == 2 and d["suppressed"] == 2
    assert d["all_suppressed"] is True
    assert d["series"][0]["values"] == [None, None]
    assert d["message"].startswith("Hay 2 registros con esta configuración")
    assert "menos de 3" in d["message"] and "privacidad" in d["message"]


# --------------------------------------------------------------------------- #
# Hoja que podría ser un consolidado de las otras
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("nombre_tercera_hoja", [
    "Consolidado",       # el nombre lo sugiere
    "Las dos sedes",     # el nombre no dice nada: tiene las mismas columnas y tantas filas como las otras dos juntas
])
def test_la_union_avisa_de_una_hoja_que_podria_ser_un_consolidado(nombre_tercera_hoja):
    titulos = {"Estado": "estado", "Turno": "turno", "Peso (kg)": "peso"}
    fid = _subir(_libro({
        "Sede Norte": (titulos, NORTE),
        "Sede Sur": (titulos, SUR),
        nombre_tercera_hoja: (titulos, NORTE + SUR),
    }))["file_id"]
    hojas = ["Sede Norte", "Sede Sur", nombre_tercera_hoja]
    d = _union(fid, hojas).json()
    assert {s["sheet_name"]: s["is_possible_summary_sheet"] for s in d["sheets"]} == {
        "Sede Norte": False, "Sede Sur": False, nombre_tercera_hoja: True,
    }
    assert [s["rows"] for s in d["sheets"]] == [24, 30, 54]


def test_las_hojas_normales_no_se_marcan_como_consolidado(sedes):
    d = _union(sedes, HOJAS).json()
    assert [s["is_possible_summary_sheet"] for s in d["sheets"]] == [False, False, False]


# --------------------------------------------------------------------------- #
# Pedidos no válidos: responden 400 con un mensaje que dice qué corregir
# --------------------------------------------------------------------------- #
def test_unir_menos_de_dos_hojas_no_es_valido(sedes):
    sesion = session_store.get(sedes)
    with pytest.raises(QueryError, match="Para unir hojas elige al menos dos"):
        build_union(sesion, ["Sede Norte"], VARIABLES)
    with pytest.raises(QueryError, match="Para unir hojas elige al menos dos"):
        build_union(sesion, [], VARIABLES)
    with pytest.raises(QueryError, match="La unión de hojas no es válida"):
        build_union(sesion, "Sede Norte", VARIABLES)


def test_la_misma_hoja_repetida_no_cuenta_como_dos_hojas(sedes):
    r = _unida(sedes, ["Sede Norte", "Sede Norte"], VARIABLES, x="Hoja")
    assert r.status_code == 400
    assert r.json()["detail"] == "Para unir hojas elige al menos dos."


def test_con_una_sola_hoja_en_la_lista_la_consulta_es_la_de_una_hoja(sedes):
    r = _unida(sedes, ["Sede Norte"], VARIABLES, x="Estado")
    assert r.status_code == 200
    assert r.json() == _una_hoja(sedes, "Sede Norte", x="Estado").json()
    assert "sheets" not in r.json()


def test_unir_una_hoja_que_no_esta_en_el_archivo_responde_400(sedes):
    r = _unida(sedes, ["Sede Norte", "Sede Oriente"], VARIABLES, x="Hoja")
    assert r.status_code == 400
    assert r.json()["detail"] == "La hoja «Sede Oriente» no está en el archivo cargado."


def test_una_variable_con_una_columna_que_no_existe_responde_400(sedes):
    variables = [{"name": "Estado", "columns": {"Sede Norte": "Estado", "Sede Sur": "Condición"}}]
    r = _unida(sedes, ["Sede Norte", "Sede Sur"], variables, x="Estado")
    assert r.status_code == 400
    assert r.json()["detail"] == "La columna «Condición» no existe en la hoja «Sede Sur» o no se puede graficar."


def test_en_la_descripcion_una_variable_sin_columnas_validas_queda_como_problema(sedes):
    variables = [
        {"name": "Estado", "columns": {"Sede Norte": "Estado", "Sede Sur": "Estado"}},
        {"name": "Condición", "columns": {"Sede Norte": "No existe", "Sede Sur": "Tampoco"}},
    ]
    r = _union(sedes, ["Sede Norte", "Sede Sur"], variables)
    assert r.status_code == 200
    d = r.json()
    assert [c["name"] for c in d["columns"]] == ["Hoja", "Estado"]
    assert d["problems"] == [{"name": "Condición", "detail": "No tiene columnas en las hojas elegidas."}]


def test_dos_variables_con_el_mismo_nombre_responden_400(sedes):
    variables = [
        {"name": "Estado", "columns": {"Sede Norte": "Estado", "Sede Sur": "Estado"}},
        {"name": "Estado", "columns": {"Sede Norte": "Turno", "Sede Sur": "Turno"}},
    ]
    for r in (_unida(sedes, ["Sede Norte", "Sede Sur"], variables, x="Estado"),
              _union(sedes, ["Sede Norte", "Sede Sur"], variables)):
        assert r.status_code == 400
        assert r.json()["detail"] == "Hay dos columnas unidas con el mismo nombre «Estado»."


def test_una_variable_no_puede_llamarse_hoja(sedes):
    variables = [{"name": "Hoja", "columns": {"Sede Norte": "Estado", "Sede Sur": "Estado"}}]
    for r in (_unida(sedes, ["Sede Norte", "Sede Sur"], variables, x="Hoja"),
              _union(sedes, ["Sede Norte", "Sede Sur"], variables)):
        assert r.status_code == 400
        assert "«Hoja»" in r.json()["detail"]


def test_el_mensaje_por_llamar_hoja_a_una_variable_explica_que_ese_nombre_esta_reservado(sedes):
    """Con una sola variable llamada «Hoja» el mensaje no debe hablar de dos
    columnas con el mismo nombre, sino de que ese nombre identifica cada hoja."""
    variables = [{"name": "Hoja", "columns": {"Sede Norte": "Estado", "Sede Sur": "Estado"}}]
    r = _unida(sedes, ["Sede Norte", "Sede Sur"], variables, x="Hoja")
    assert r.status_code == 400
    assert r.json()["detail"] == "«Hoja» es el nombre del campo que identifica cada hoja: elige otro nombre."


def test_dividir_por_la_misma_columna_del_eje_x_tambien_se_rechaza_en_la_union(sedes):
    r = _unida(sedes, HOJAS, VARIABLES, x="Hoja", series="Hoja")
    assert r.status_code == 400
    assert r.json()["detail"] == "«Dividir por» debe ser una columna distinta al eje X."


# --------------------------------------------------------------------------- #
# Lo que no cambia: consultas de una sola hoja y sesiones expiradas
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("consulta", [
    {"x": "Estado"},
    {"x": "Estado", "series": "Turno", "chart": "stacked"},
    {"x": "Turno", "y": "Peso (kg)", "agg": "mean"},
    {"x": "Estado", "pct": True, "filters": [{"col": "Turno", "op": "in", "values": ["Tarde"]}]},
    {"x": "Fecha de ingreso", "y": "Glicemia", "agg": "median", "chart": "line"},
])
def test_una_consulta_de_una_hoja_responde_igual_con_los_campos_nuevos_vacios(sedes, consulta):
    antes = _una_hoja(sedes, "Sede Norte", **consulta)
    despues = _una_hoja(sedes, "Sede Norte", **consulta, sheets=[], variables=[])
    assert antes.status_code == despues.status_code == 200
    assert despues.json() == antes.json()
    assert "sheets" not in despues.json()
    assert antes.json()["total"] + antes.json()["filtered_out"] == 24


def test_con_la_sesion_expirada_la_union_responde_404_con_el_mensaje_de_siempre():
    fid = _subir(_libro_tres_sedes())["file_id"]
    assert _union(fid, HOJAS, VARIABLES).status_code == 200
    assert client.delete(f"/api/excel/session/{fid}").status_code == 204

    for r in (_union(fid, HOJAS, VARIABLES), _union(fid, HOJAS), _unida(fid, HOJAS, VARIABLES, x="Hoja")):
        assert r.status_code == 404 and r.json()["detail"] == SESION_EXPIRADA
    assert _union("no-existe", HOJAS, VARIABLES).status_code == 404
