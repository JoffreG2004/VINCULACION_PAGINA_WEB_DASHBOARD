"""
v6 · Comparación entre análisis (cada análisis es un Excel cargado aparte).

Reglas que se comprueban: cuándo dos o más fuentes son comparables y qué se
calcula, cuándo no lo son y cómo se explica, la diferencia entre «sin dato»,
«cero» y «grupo oculto», y el aviso de hojas repetidas entre archivos.

Todos los datos son sintéticos: se inventan por código y el Excel se arma en memoria.
"""
import re
import statistics
from collections import Counter

import pytest
from fastapi.testclient import TestClient

from app.main import app
from test_union_hojas import (
    ESTADOS,
    MIXTA_NORTE,
    MIXTA_SUR,
    _con_estado_raro,
    _libro,
    _libro_tres_sedes,
    _registros,
    _subir,
    _tipos,
)

client = TestClient(app)

ENERO, FEBRERO, MARZO = _registros(24, 0), _registros(30, 1), _registros(21, 2)

# El mismo contenido con dos juegos de títulos
TITULOS = {"Estado": "estado", "Turno": "turno", "Peso (kg)": "peso", "Glicemia": "glicemia",
           "Fecha de ingreso": "fecha", "Puntaje": "puntaje", "Zona": "zona", "Vacía": "vacia"}
OTROS_TITULOS = {"Situación": "estado", "Jornada": "turno", "Masa corporal (kg)": "peso", "Azúcar en sangre": "glicemia"}


def _archivo(registros: list[dict], hoja: str = "Registros", titulos: dict | None = None) -> str:
    """Sube un Excel sintético de una hoja y devuelve el identificador de su sesión."""
    return _subir(_libro({hoja: (titulos or TITULOS, registros)}))["file_id"]


def _fuente(ident: str, file_id: str, etiqueta: str, x: dict, y: dict | None = None,
            hojas: list[str] | None = None) -> dict:
    return {"id": ident, "file_id": file_id, "label": etiqueta,
            "sheets": list(x) if hojas is None else hojas, "x": x, "y": y or {}}


def _comparar(medida: str, fuentes: list[dict], **extra):
    return client.post("/api/excel/compare", json={"measure": medida, "sources": fuentes, **extra})


def _fuentes_descritas(fuentes: list[tuple[str, str, list[str]]]):
    """fuentes: [(id, file_id, [hojas])]"""
    return client.post("/api/excel/compare/sources", json={"sources": [
        {"id": ident, "file_id": fid, "sheets": [{"sheet_name": h, "columns": None} for h in hojas]}
        for ident, fid, hojas in fuentes
    ]})


def _serie(respuesta: dict, ident: str) -> dict:
    return next(s for s in respuesta["series"] if s["id"] == ident)


def _valores(respuesta: dict, ident: str) -> dict:
    return dict(zip(respuesta["labels"], _serie(respuesta, ident)["values"]))


def _marcas(respuesta: dict, ident: str) -> dict:
    return dict(zip(respuesta["labels"], _serie(respuesta, ident)["flags"]))


def _conteos(registros: list[dict], campo: str = "estado") -> dict:
    return dict(Counter(r[campo] for r in registros))


def _medida_por_estado(registros: list[dict], medida: str, campo: str = "peso") -> dict:
    calcular = {"mean": statistics.fmean, "median": statistics.median, "sum": sum}[medida]
    grupos: dict[str, list[float]] = {}
    for r in registros:
        grupos.setdefault(r["estado"], []).append(r[campo])
    return {estado: pytest.approx(calcular(valores), abs=0.006) for estado, valores in grupos.items()}


def _no_comparable(r) -> dict:
    """La respuesta dice que no se puede comparar, por qué y qué cambiar."""
    assert r.status_code == 200
    d = r.json()
    assert d["comparable"] is False
    assert isinstance(d["reason"], str) and d["reason"].strip()
    assert isinstance(d["fix"], str) and d["fix"].strip()
    return d


@pytest.fixture(scope="module")
def enero() -> str:
    return _archivo(ENERO)


@pytest.fixture(scope="module")
def febrero() -> str:
    return _archivo(FEBRERO)


@pytest.fixture(scope="module")
def febrero_otros_titulos() -> str:
    return _archivo(FEBRERO, "Datos", OTROS_TITULOS)


def test_las_columnas_sinteticas_quedan_con_el_tipo_esperado_al_cargar():
    carga = _subir(_libro({"Registros": (TITULOS, ENERO), "Datos": (OTROS_TITULOS, FEBRERO)}))
    assert carga["hidden_columns"] == 0
    assert _tipos(carga, "Registros") == {
        "Estado": "categorical", "Turno": "categorical", "Peso (kg)": "numeric", "Glicemia": "numeric",
        "Fecha de ingreso": "date", "Puntaje": "numeric", "Zona": "categorical", "Vacía": "text_id",
    }
    assert _tipos(carga, "Datos") == {
        "Situación": "categorical", "Jornada": "categorical", "Masa corporal (kg)": "numeric",
        "Azúcar en sangre": "numeric",
    }


# --------------------------------------------------------------------------- #
# Columnas compatibles
# --------------------------------------------------------------------------- #
def test_la_misma_variable_categorica_en_dos_archivos_da_una_serie_por_analisis(enero, febrero):
    r = _comparar("count", [
        _fuente("a", enero, "Enero", {"Registros": "Estado"}),
        _fuente("b", febrero, "Febrero", {"Registros": "Estado"}),
    ])
    assert r.status_code == 200
    d = r.json()
    assert d["comparable"] is True
    assert [(s["id"], s["name"], s["total"]) for s in d["series"]] == [("a", "Enero", 24), ("b", "Febrero", 30)]
    assert sorted(d["labels"]) == ESTADOS
    assert _valores(d, "a") == _conteos(ENERO)
    assert _valores(d, "b") == _conteos(FEBRERO)
    assert all(set(s["flags"]) == {""} and len(s["flags"]) == len(d["labels"]) for s in d["series"])
    assert (d["x_label"], d["y_label"], d["unit"]) == ("Estado", "Cantidad de registros", "")
    assert (d["total"], d["suppressed"], d["y_non_numeric"], d["trend"]) == (54, 0, 0, False)
    assert "«Enero»" in d["explanation"] and "«Febrero»" in d["explanation"] and "«Estado»" in d["explanation"]


def test_el_porcentaje_se_calcula_dentro_de_cada_analisis_y_suma_cien(enero, febrero):
    marzo = _archivo(MARZO)
    d = _comparar("pct", [
        _fuente("a", enero, "Enero", {"Registros": "Turno"}),
        _fuente("b", febrero, "Febrero", {"Registros": "Turno"}),
        _fuente("c", marzo, "Marzo", {"Registros": "Turno"}),
    ]).json()
    assert d["comparable"] is True and d["unit"] == "%" and d["y_label"] == "Porcentaje de registros"
    for ident, registros in (("a", ENERO), ("b", FEBRERO), ("c", MARZO)):
        valores = _valores(d, ident)
        assert sum(valores.values()) == pytest.approx(100, abs=0.2)
        assert valores == {
            turno: round(n / len(registros) * 100, 1) for turno, n in _conteos(registros, "turno").items()
        }
    # 12 de 21 y 9 de 21: cada análisis usa su propio total, no el de todos juntos
    assert _valores(d, "c") == {"Mañana": 57.1, "Tarde": 42.9}
    assert "dentro de cada análisis" in d["explanation"]


@pytest.mark.parametrize("medida, nombre", [("mean", "Promedio"), ("median", "Mediana"), ("sum", "Suma")])
def test_promedio_mediana_y_suma_de_una_columna_numerica_por_analisis(enero, febrero, medida, nombre):
    d = _comparar(medida, [
        _fuente("a", enero, "Enero", {"Registros": "Estado"}, {"Registros": "Peso (kg)"}),
        _fuente("b", febrero, "Febrero", {"Registros": "Estado"}, {"Registros": "Peso (kg)"}),
    ]).json()
    assert d["comparable"] is True
    assert _valores(d, "a") == _medida_por_estado(ENERO, medida)
    assert _valores(d, "b") == _medida_por_estado(FEBRERO, medida)
    assert (d["y_label"], d["unit"], d["measure"]) == (f"{nombre} de Peso (kg)", "kg", medida)
    assert all(set(s["flags"]) == {""} for s in d["series"])


def test_columnas_con_titulos_distintos_se_comparan_si_el_usuario_las_asocia(enero, febrero_otros_titulos):
    fuentes = [
        _fuente("a", enero, "Enero", {"Registros": "Estado"}, {"Registros": "Peso (kg)"}),
        _fuente("b", febrero_otros_titulos, "Febrero", {"Datos": "Situación"}, {"Datos": "Masa corporal (kg)"}),
    ]
    d = _comparar("count", fuentes).json()
    assert d["comparable"] is True
    assert _valores(d, "a") == _conteos(ENERO) and _valores(d, "b") == _conteos(FEBRERO)
    assert d["x_label"] == "Estado"                           # sin nombre elegido se usa el primer título

    d = _comparar("mean", fuentes, x_name="Condición", y_name="Peso").json()
    assert d["comparable"] is True
    assert _valores(d, "a") == _medida_por_estado(ENERO, "mean")
    assert _valores(d, "b") == _medida_por_estado(FEBRERO, "mean")
    assert (d["x_label"], d["y_label"], d["unit"]) == ("Condición", "Promedio de Peso", "kg")


def test_una_fuente_con_varias_hojas_suma_solo_las_hojas_asociadas(enero):
    """La hoja que entra en la fuente pero no tiene columna asociada no aporta registros."""
    sedes = _subir(_libro_tres_sedes())["file_id"]
    norte, centro = _registros(24, 0), _registros(21, 2)
    d = _comparar("count", [
        _fuente("a", enero, "Un archivo", {"Registros": "Estado"}),
        _fuente("b", sedes, "Varias hojas", {"Sede Norte": "Estado", "Sede Centro": "Situación"},
                hojas=["Sede Norte", "Sede Sur", "Sede Centro"]),
    ]).json()
    assert d["comparable"] is True
    assert _serie(d, "b")["total"] == 45
    assert _valores(d, "b") == _conteos(norte + centro)
    assert _valores(d, "a") == _conteos(ENERO)


@pytest.mark.parametrize("columna, ordenado", [("Estado", False), ("Puntaje", True), ("Fecha de ingreso", True)])
def test_solo_un_eje_numerico_o_de_fechas_se_puede_ver_como_tendencia(enero, febrero, columna, ordenado):
    d = _comparar("count", [
        _fuente("a", enero, "Enero", {"Registros": columna}),
        _fuente("b", febrero, "Febrero", {"Registros": columna}),
    ]).json()
    assert d["comparable"] is True and d["trend"] is ordenado
    assert sum(v or 0 for v in _serie(d, "a")["values"]) == 24
    assert sum(v or 0 for v in _serie(d, "b")["values"]) == 30


def test_la_comparacion_informa_los_valores_no_numericos_de_la_columna_medida():
    titulos = {"Estado": "estado", "Glicemia": "glicemia"}
    a, b = _archivo(MIXTA_NORTE, titulos=titulos), _archivo(MIXTA_SUR, titulos=titulos)
    fuentes = [
        _fuente("a", a, "Enero", {"Registros": "Estado"}, {"Registros": "Glicemia"}),
        _fuente("b", b, "Febrero", {"Registros": "Estado"}, {"Registros": "Glicemia"}),
    ]
    d = _comparar("mean", fuentes).json()
    assert d["comparable"] is True and d["y_non_numeric"] == 3
    solo_numeros = [r for r in MIXTA_NORTE if isinstance(r["glicemia"], (int, float))]
    assert len(solo_numeros) == 22
    assert _valores(d, "a") == _medida_por_estado(solo_numeros, "mean", "glicemia")
    assert _comparar("count", fuentes).json()["y_non_numeric"] == 0   # el conteo no mide esa columna


# --------------------------------------------------------------------------- #
# Etiquetas de los análisis
# --------------------------------------------------------------------------- #
def test_las_etiquetas_repetidas_entre_fuentes_se_distinguen_con_un_sufijo(enero, febrero):
    marzo = _archivo(MARZO)
    d = _comparar("count", [
        _fuente("a", enero, "Consulta externa", {"Registros": "Estado"}),
        _fuente("b", febrero, "Consulta externa", {"Registros": "Estado"}),
        _fuente("c", marzo, "Consulta externa", {"Registros": "Estado"}),
    ]).json()
    assert d["comparable"] is True
    assert [(s["id"], s["name"]) for s in d["series"]] == [
        ("a", "Consulta externa"), ("b", "Consulta externa (2)"), ("c", "Consulta externa (3)"),
    ]
    # Cada serie conserva los datos de su fuente
    assert [s["total"] for s in d["series"]] == [24, 30, 21]
    assert _valores(d, "b") == _conteos(FEBRERO)


def test_las_fuentes_sin_etiqueta_reciben_nombres_no_vacios_y_distintos(enero, febrero):
    d = _comparar("count", [
        _fuente("a", enero, "", {"Registros": "Estado"}),
        _fuente("b", febrero, "   ", {"Registros": "Estado"}),
    ]).json()
    assert d["comparable"] is True
    nombres = [s["name"] for s in d["series"]]
    assert all(n.strip() for n in nombres) and len(set(nombres)) == 2
    assert nombres[1] == f"{nombres[0]} (2)"
    assert _valores(d, "a") == _conteos(ENERO) and _valores(d, "b") == _conteos(FEBRERO)


# --------------------------------------------------------------------------- #
# No comparables: no se grafica, se explica el motivo y qué cambiar
# --------------------------------------------------------------------------- #
def test_una_variable_de_texto_en_unas_fuentes_y_numerica_en_otra_no_es_comparable(enero, febrero):
    marzo = _archivo(MARZO, "Mediciones")
    d = _no_comparable(_comparar("count", [
        _fuente("a", enero, "Enero", {"Registros": "Estado"}),
        _fuente("b", febrero, "Febrero", {"Registros": "Estado"}),
        _fuente("c", marzo, "Marzo", {"Mediciones": "Peso (kg)"}),
    ]))
    assert "«Peso (kg)» (hoja «Mediciones» de «Marzo»)" in d["reason"]
    assert "es número" in d["reason"] and "texto o categoría" in d["reason"]
    assert "«Enero»" not in d["reason"] and "«Febrero»" not in d["reason"]   # solo nombra la que difiere
    assert "series" not in d and "labels" not in d


def test_una_medida_numerica_sobre_una_columna_de_texto_no_es_comparable(enero, febrero):
    d = _no_comparable(_comparar("mean", [
        _fuente("a", enero, "Enero", {"Registros": "Estado"}, {"Registros": "Peso (kg)"}),
        _fuente("b", febrero, "Febrero", {"Registros": "Estado"}, {"Registros": "Turno"}),
    ]))
    assert "«Turno» (hoja «Registros» de «Febrero»)" in d["reason"]
    assert "no un número" in d["reason"] and "promedio" in d["reason"]
    assert "series" not in d


def test_una_medida_numerica_sin_columna_a_medir_en_una_hoja_no_es_comparable(enero, febrero):
    d = _no_comparable(_comparar("sum", [
        _fuente("a", enero, "Enero", {"Registros": "Estado"}, {"Registros": "Peso (kg)"}),
        _fuente("b", febrero, "Febrero", {"Registros": "Estado"}),
    ]))
    assert d["reason"] == "Falta la columna a medir en la hoja «Registros» de «Febrero»."


def test_columnas_a_medir_con_unidades_distintas_no_son_comparables(enero):
    libras = _archivo(FEBRERO, "Datos", {"Estado": "estado", "Peso (lb)": "peso"})
    d = _no_comparable(_comparar("mean", [
        _fuente("a", enero, "Enero", {"Registros": "Estado"}, {"Registros": "Peso (kg)"}),
        _fuente("b", libras, "Febrero", {"Datos": "Estado"}, {"Datos": "Peso (lb)"}),
    ]))
    assert "unidades distintas" in d["reason"] and "a medir" in d["reason"]
    assert "«Peso (kg)» (hoja «Registros» de «Enero») usa «kg»" in d["reason"]
    assert "«Peso (lb)» (hoja «Datos» de «Febrero») usa «lb»" in d["reason"]
    assert "series" not in d


def test_variables_a_comparar_con_unidades_distintas_no_son_comparables(enero):
    libras = _archivo(FEBRERO, "Datos", {"Estado": "estado", "Peso (lb)": "peso"})
    d = _no_comparable(_comparar("count", [
        _fuente("a", enero, "Enero", {"Registros": "Peso (kg)"}),
        _fuente("b", libras, "Febrero", {"Datos": "Peso (lb)"}),
    ]))
    assert "unidades distintas" in d["reason"] and "a comparar" in d["reason"]
    assert "«kg»" in d["reason"] and "«lb»" in d["reason"]


def test_categorias_sin_ningun_valor_en_comun_no_son_comparables(enero):
    otros = {"Activo": "Abierto", "Inactivo": "Cerrado", "Pendiente": "En curso"}
    distinto = _archivo([{**r, "estado": otros[r["estado"]]} for r in FEBRERO])
    d = _no_comparable(_comparar("count", [
        _fuente("a", enero, "Enero", {"Registros": "Estado"}),
        _fuente("b", distinto, "Febrero", {"Registros": "Estado"}),
    ]))
    assert "no comparten ninguna categoría" in d["reason"]
    assert "series" not in d


def test_basta_una_categoria_en_comun_para_comparar(enero):
    otros = {"Activo": "Activo", "Inactivo": "Cerrado", "Pendiente": "En curso"}
    parcial = [{**r, "estado": otros[r["estado"]]} for r in FEBRERO]
    d = _comparar("count", [
        _fuente("a", enero, "Enero", {"Registros": "Estado"}),
        _fuente("b", _archivo(parcial), "Febrero", {"Registros": "Estado"}),
    ]).json()
    assert d["comparable"] is True
    assert _valores(d, "a") == {**_conteos(ENERO), "Cerrado": 0, "En curso": 0}
    assert _valores(d, "b") == {**_conteos(parcial), "Inactivo": 0, "Pendiente": 0}


def test_con_menos_de_dos_fuentes_no_hay_comparacion(enero):
    d = _no_comparable(_comparar("count", [_fuente("a", enero, "Enero", {"Registros": "Estado"})]))
    assert d["reason"] == "Para comparar se necesitan al menos dos análisis."
    assert _no_comparable(_comparar("count", []))["reason"] == d["reason"]


def test_si_todos_los_grupos_son_pequenos_en_todas_las_fuentes_no_se_compara():
    """Doce zonas con dos registros cada una: ningún grupo llega a tres."""
    a, b = _archivo(ENERO), _archivo(_registros(24, 1))
    d = _no_comparable(_comparar("count", [
        _fuente("a", a, "Enero", {"Registros": "Zona"}),
        _fuente("b", b, "Febrero", {"Registros": "Zona"}),
    ]))
    assert "menos de 3" in d["reason"] and "privacidad" in d["reason"]
    assert d["suppressed"] == 24
    assert all(v is None for s in d["series"] for v in s["values"])
    assert all(f == "s" for s in d["series"] for f in s["flags"])


# --------------------------------------------------------------------------- #
# Fuentes sin datos
# --------------------------------------------------------------------------- #
def test_una_fuente_sin_ninguna_hoja_asociada_no_es_comparable(enero, febrero):
    for sin_asociar in (_fuente("b", febrero, "Febrero", {}, hojas=["Registros"]),
                        _fuente("b", febrero, "Febrero", {}, hojas=[])):
        d = _no_comparable(_comparar("count", [_fuente("a", enero, "Enero", {"Registros": "Estado"}), sin_asociar]))
        assert d["reason"] == "«Febrero» no tiene ninguna hoja con la variable a comparar."
        assert "series" not in d


def test_una_fuente_con_la_columna_totalmente_vacia_no_es_comparable(enero, febrero):
    r = _comparar("count", [
        _fuente("a", enero, "Enero", {"Registros": "Estado"}),
        _fuente("b", febrero, "Febrero", {"Registros": "Vacía"}),
    ])
    d = _no_comparable(r)
    assert "«Febrero»" in d["reason"]


def test_una_hoja_o_columna_que_no_existe_en_la_fuente_responde_400(enero, febrero):
    a = _fuente("a", enero, "Enero", {"Registros": "Estado"})
    r = _comparar("count", [a, _fuente("b", febrero, "Febrero", {"Otra hoja": "Estado"})])
    assert r.status_code == 400
    assert r.json()["detail"] == "La hoja «Otra hoja» no está en «Febrero»."

    r = _comparar("count", [a, _fuente("b", febrero, "Febrero", {"Registros": "Condición"})])
    assert r.status_code == 400
    assert r.json()["detail"] == (
        "La columna «Condición» (variable a comparar) no existe en la hoja «Registros» de «Febrero» o no se puede graficar."
    )


def test_una_medida_desconocida_se_rechaza(enero, febrero):
    r = _comparar("max", [
        _fuente("a", enero, "Enero", {"Registros": "Estado"}),
        _fuente("b", febrero, "Febrero", {"Registros": "Estado"}),
    ])
    assert r.status_code == 422


# --------------------------------------------------------------------------- #
# Sesión expirada de una fuente
# --------------------------------------------------------------------------- #
def test_si_la_sesion_de_una_fuente_expiro_se_dice_cual_y_no_se_compara(enero):
    vencida = _archivo(FEBRERO)
    fuentes = [
        _fuente("a", enero, "Enero", {"Registros": "Estado"}),
        _fuente("b", vencida, "Febrero", {"Registros": "Estado"}),
    ]
    assert _comparar("count", fuentes).json()["comparable"] is True
    assert client.delete(f"/api/excel/session/{vencida}").status_code == 204

    d = _no_comparable(_comparar("count", fuentes))
    assert d["expired"] == "b"
    assert d["reason"] == "La sesión de «Febrero» expiró. Vuelve a cargar su archivo o elige otra fuente."
    assert "series" not in d

    r = _fuentes_descritas([("a", enero, ["Registros"]), ("b", vencida, ["Registros"])])
    assert r.status_code == 200
    descritas = {s["id"]: s for s in r.json()["sources"]}
    assert descritas["a"]["active"] is True and descritas["b"]["active"] is False
    assert [s["sheet_name"] for s in descritas["a"]["sheets"]] == ["Registros"]
    assert descritas["b"]["sheets"] == []
    assert r.json()["repeated"] == []


def test_las_fuentes_activas_se_describen_con_titulo_tipo_y_unidad_sin_valores(enero):
    r = _fuentes_descritas([("a", enero, ["Registros"])])
    fuente = r.json()["sources"][0]
    assert (fuente["id"], fuente["active"]) == ("a", True)
    hoja = fuente["sheets"][0]
    assert (hoja["sheet_name"], hoja["rows"], hoja["is_possible_summary_sheet"]) == ("Registros", 24, False)
    columnas = {c["name"]: c for c in hoja["columns"]}
    assert "Vacía" not in columnas                             # sin datos no se puede graficar
    assert columnas["Peso (kg)"] == {"name": "Peso (kg)", "kind": "num", "norm": "peso", "unit": "kg", "non_numeric": 0}
    assert {c["kind"] for c in columnas.values()} == {"cat", "num", "date"}
    assert all(set(c) == {"name", "kind", "norm", "unit", "non_numeric"} for c in columnas.values())
    assert "Activo" not in r.text and "Zona 1" not in r.text


# --------------------------------------------------------------------------- #
# «n/d» (sin dato) no es cero, y «<3» es un grupo oculto
# --------------------------------------------------------------------------- #
# «Derivado»: 4 registros en la primera fuente, ninguno en la segunda, 2 en la tercera
CON_CUATRO = _con_estado_raro(ENERO, (0, 5, 10, 15))
CON_DOS = _con_estado_raro(MARZO, (4, 7))


@pytest.fixture(scope="module")
def fuentes_con_categoria_desigual() -> list[dict]:
    y = {"Registros": "Peso (kg)"}
    return [
        _fuente("a", _archivo(CON_CUATRO), "Enero", {"Registros": "Estado"}, y),
        _fuente("b", _archivo(FEBRERO), "Febrero", {"Registros": "Estado"}, y),
        _fuente("c", _archivo(CON_DOS), "Marzo", {"Registros": "Estado"}, y),
    ]


@pytest.mark.parametrize("medida", ["mean", "median"])
def test_una_categoria_sin_registros_en_una_fuente_es_dato_no_disponible_y_no_cero(
        fuentes_con_categoria_desigual, medida):
    d = _comparar(medida, fuentes_con_categoria_desigual).json()
    assert d["comparable"] is True and "Derivado" in d["labels"]

    esperado = _medida_por_estado(CON_CUATRO, medida)
    assert _valores(d, "a")["Derivado"] == esperado["Derivado"] and _marcas(d, "a")["Derivado"] == ""
    assert _valores(d, "b")["Derivado"] is None and _marcas(d, "b")["Derivado"] == "nd"
    # Las demás categorías de esa fuente sí tienen dato
    assert {k: v for k, v in _valores(d, "b").items() if k != "Derivado"} == _medida_por_estado(FEBRERO, medida)
    assert {k: f for k, f in _marcas(d, "b").items() if k != "Derivado"} == {e: "" for e in ESTADOS}


def test_con_conteo_una_categoria_sin_registros_vale_cero(fuentes_con_categoria_desigual):
    d = _comparar("count", fuentes_con_categoria_desigual).json()
    assert _valores(d, "a")["Derivado"] == 4 and _marcas(d, "a")["Derivado"] == ""
    assert _valores(d, "b")["Derivado"] == 0 and _marcas(d, "b")["Derivado"] == ""


@pytest.mark.parametrize("medida", ["count", "pct", "mean"])
def test_un_grupo_con_menos_de_tres_registros_se_oculta_y_se_marca_distinto_de_sin_dato(
        fuentes_con_categoria_desigual, medida):
    d = _comparar(medida, fuentes_con_categoria_desigual).json()
    assert d["comparable"] is True
    assert _valores(d, "c")["Derivado"] is None and _marcas(d, "c")["Derivado"] == "s"
    assert d["suppressed"] == 1 and d["min_group"] == 3
    # El resto de esa fuente se sigue viendo
    assert all(v is not None for k, v in _valores(d, "c").items() if k != "Derivado")


# --------------------------------------------------------------------------- #
# Hojas repetidas entre archivos (riesgo de contar dos veces)
# --------------------------------------------------------------------------- #
DOS_SEDES = {"Estado": "estado", "Turno": "turno", "Peso (kg)": "peso", "Fecha de ingreso": "fecha"}


def _libro_dos_sedes(norte: list[dict], sur: list[dict], nombres=("Sede Norte", "Sede Sur")) -> bytes:
    return _libro({nombres[0]: (DOS_SEDES, norte), nombres[1]: (DOS_SEDES, sur)})


def _repetidas(libro_a: bytes, libro_b: bytes, hojas_a: list[str], hojas_b: list[str]):
    a, b = _subir(libro_a)["file_id"], _subir(libro_b)["file_id"]
    r = _fuentes_descritas([("uno", a, hojas_a), ("dos", b, hojas_b)])
    assert r.status_code == 200
    return r


def test_el_mismo_libro_subido_dos_veces_avisa_de_cada_hoja_repetida():
    libro = _libro_dos_sedes(ENERO, FEBRERO)
    hojas = ["Sede Norte", "Sede Sur"]
    r = _repetidas(libro, libro, hojas, hojas)
    assert r.json()["repeated"] == [
        {"a": {"source": "uno", "sheet": "Sede Norte"}, "b": {"source": "dos", "sheet": "Sede Norte"}, "overlap_pct": 100},
        {"a": {"source": "uno", "sheet": "Sede Sur"}, "b": {"source": "dos", "sheet": "Sede Sur"}, "overlap_pct": 100},
    ]


def test_el_aviso_de_hoja_repetida_no_trae_huellas_ni_valores_de_celdas():
    libro = _libro_dos_sedes(ENERO, FEBRERO)
    r = _repetidas(libro, libro, ["Sede Norte"], ["Sede Norte"])
    d = r.json()
    assert set(d) == {"sources", "repeated"} and len(d["repeated"]) == 1
    aviso = d["repeated"][0]
    assert set(aviso) == {"a", "b", "overlap_pct"}
    assert set(aviso["a"]) == set(aviso["b"]) == {"source", "sheet"}
    assert not re.search(r"[0-9a-fA-F]{32,}", r.text)          # ninguna huella de fila
    for valor in ("Activo", "Inactivo", "Pendiente", "Tarde", "50.5", "2024"):
        assert valor not in r.text


def test_solo_se_avisa_de_las_hojas_que_entran_en_la_comparacion():
    libro = _libro_dos_sedes(ENERO, FEBRERO)
    r = _repetidas(libro, libro, ["Sede Norte", "Sede Sur"], ["Sede Sur"])
    assert r.json()["repeated"] == [
        {"a": {"source": "uno", "sheet": "Sede Sur"}, "b": {"source": "dos", "sheet": "Sede Sur"}, "overlap_pct": 100},
    ]


def test_dos_hojas_con_el_mismo_nombre_y_contenido_distinto_no_se_informan():
    r = _repetidas(_libro_dos_sedes(ENERO, FEBRERO), _libro_dos_sedes(_registros(24, 1), _registros(30, 2)),
                   ["Sede Norte", "Sede Sur"], ["Sede Norte", "Sede Sur"])
    assert r.json()["repeated"] == []


def test_el_mismo_contenido_con_otro_nombre_de_hoja_no_se_informa():
    r = _repetidas(_libro_dos_sedes(ENERO, FEBRERO),
                   _libro_dos_sedes(ENERO, FEBRERO, nombres=("Consulta externa", "Hospitalización")),
                   ["Sede Norte", "Sede Sur"], ["Consulta externa", "Hospitalización"])
    assert r.json()["repeated"] == []


def test_el_nombre_de_hoja_se_compara_sin_mayusculas_ni_tildes():
    r = _repetidas(_libro_dos_sedes(ENERO, FEBRERO, nombres=("Atención", "Sede Sur")),
                   _libro_dos_sedes(ENERO, FEBRERO, nombres=("ATENCION", "Otra sede")),
                   ["Atención", "Sede Sur"], ["ATENCION", "Otra sede"])
    assert r.json()["repeated"] == [
        {"a": {"source": "uno", "sheet": "Atención"}, "b": {"source": "dos", "sheet": "ATENCION"}, "overlap_pct": 100},
    ]


def test_dos_hojas_iguales_dentro_del_mismo_analisis_no_son_un_aviso_entre_archivos():
    a = _subir(_libro_dos_sedes(ENERO, ENERO))["file_id"]
    b = _subir(_libro({"Datos": (DOS_SEDES, MARZO)}))["file_id"]
    r = _fuentes_descritas([("uno", a, ["Sede Norte", "Sede Sur"]), ("dos", b, ["Datos"])])
    assert r.json()["repeated"] == []


# --------------------------------------------------------------------------- #
# Nadie se cuenta dos veces dentro de una misma fuente
# --------------------------------------------------------------------------- #
def test_una_hoja_repetida_en_la_lista_de_una_fuente_se_cuenta_una_sola_vez():
    enero, febrero = _archivo(ENERO), _archivo(FEBRERO)
    r = _comparar("count", [
        _fuente("a1", enero, "Enero", {"Registros": "Estado"}, hojas=["Registros", "Registros", "Registros"]),
        _fuente("a2", febrero, "Febrero", {"Registros": "Estado"}),
    ])
    assert r.status_code == 200
    datos = r.json()
    assert _serie(datos, "a1")["total"] == len(ENERO)
    assert _serie(datos, "a2")["total"] == len(FEBRERO)
    assert sum(v for v in _serie(datos, "a1")["values"] if v is not None) <= len(ENERO)


def test_el_total_de_cada_fuente_nunca_supera_los_registros_de_sus_hojas():
    fid = _subir(_libro_tres_sedes())["file_id"]
    otro = _archivo(ENERO)
    descritas = client.post("/api/excel/compare/sources", json={"sources": [{"id": "a1", "file_id": fid, "sheets": [
        {"sheet_name": n, "columns": None} for n in ("Sede Norte", "Sede Sur", "Sede Centro")]}]}).json()
    filas = {s["sheet_name"]: s["rows"] for s in descritas["sources"][0]["sheets"]}
    assert len(filas) == 3
    datos = _comparar("count", [
        _fuente("a1", fid, "Sedes", {n: "Turno" for n in filas}),
        _fuente("a2", otro, "Enero", {"Registros": "Turno"}),
    ]).json()
    assert datos["comparable"] is True
    assert _serie(datos, "a1")["total"] <= sum(filas.values())


def test_la_union_de_hojas_no_es_una_hoja_que_se_pueda_elegir_como_fuente():
    fid, otro = _subir(_libro_tres_sedes())["file_id"], _archivo(ENERO)
    descritas = _fuentes_descritas([("a1", fid, ["Sede Norte", "Sede Sur", "Sede Centro", "Hojas unidas", "Varias hojas (unidas)"])]).json()
    assert [s["sheet_name"] for s in descritas["sources"][0]["sheets"]] == ["Sede Norte", "Sede Sur", "Sede Centro"]
    r = _comparar("count", [
        _fuente("a1", fid, "Sedes", {"Sede Norte": "Estado", "Hojas unidas": "Estado"}),
        _fuente("a2", otro, "Enero", {"Registros": "Estado"}),
    ])
    assert r.status_code == 400


# --------------------------------------------------------------------------- #
# Registros sin dato en la variable comparada
# --------------------------------------------------------------------------- #
def test_los_registros_sin_dato_en_la_variable_se_informan_por_fuente():
    """Si a unos registros les falta el dato de la variable, no entran en la
    comparación: la respuesta dice cuántos son y cuántos registros tienen las hojas,
    para que «registros analizados» no parezca un error de conteo."""
    con_vacios = [dict(r) for r in ENERO]
    con_vacios[0]["estado"] = None
    con_vacios[5]["estado"] = None
    a, b = _archivo(con_vacios), _archivo(FEBRERO)
    datos = _comparar("count", [
        _fuente("a1", a, "Enero", {"Registros": "Estado"}),
        _fuente("a2", b, "Febrero", {"Registros": "Estado"}),
    ]).json()
    assert datos["comparable"] is True
    uno, dos = _serie(datos, "a1"), _serie(datos, "a2")
    assert (uno["rows"], uno["total"], uno["no_value"]) == (len(ENERO), len(ENERO) - 2, 2)
    assert (dos["rows"], dos["total"], dos["no_value"]) == (len(FEBRERO), len(FEBRERO), 0)
    # nada se oculta por tamaño de grupo: la diferencia es solo por los vacíos
    assert datos["suppressed"] == 0
    assert sum(v for v in uno["values"] if v is not None) == uno["total"]


def test_los_registros_de_varias_hojas_de_una_fuente_se_suman():
    fid = _subir(_libro_tres_sedes())["file_id"]
    otro = _archivo(ENERO)
    hojas = ("Sede Norte", "Sede Sur", "Sede Centro")
    descritas = client.post("/api/excel/compare/sources", json={"sources": [{"id": "a1", "file_id": fid, "sheets": [
        {"sheet_name": n, "columns": None} for n in hojas]}]}).json()
    filas = sum(s["rows"] for s in descritas["sources"][0]["sheets"])
    datos = _comparar("count", [
        _fuente("a1", fid, "Sedes", {n: "Turno" for n in hojas}),
        _fuente("a2", otro, "Enero", {"Registros": "Turno"}),
    ]).json()
    serie = _serie(datos, "a1")
    assert serie["rows"] == filas
    assert serie["no_value"] == serie["rows"] - serie["total"] >= 0
