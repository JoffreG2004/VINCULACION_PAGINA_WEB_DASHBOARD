"""
v6 · Indicadores que define el usuario (umbral, combinar columnas y razón).

Reglas que se comprueban: en qué grupo cae un valor que está justo en el corte,
qué pasa con las celdas vacías, con el texto dentro de una columna numérica y
con la división entre cero, cómo se apoya un indicador en otro, el corte que
cambia según otra columna, el orden de los grupos, el uso del indicador como
cualquier columna del constructor de gráficos (también con hojas unidas), los
mensajes cuando la definición no es válida, y cuándo un indicador se puede
comparar entre dos archivos.

Todos los datos son sintéticos: se inventan por código y el Excel se arma en
memoria. Los números (140, 18.5, 0.90…) son solo datos de la prueba: el motor
no conoce ninguna medida en particular.

Controles negativos (qué cambio en producción haría fallar estas pruebas):
  1. Borde del corte · `indicators._assign` usa `side="right"`. Con
     `side="left"` un valor igual al corte caería en el grupo de abajo y fallan
     `test_motor_un_valor_igual_al_corte_va_al_grupo_de_arriba_fila_por_fila`,
     `test_con_un_corte_...` y `test_con_varios_cortes_...`.
  2. División entre cero · `indicators._ratio` tiene dos defensas
     (`divisor.where(divisor != 0)` y `data.where(np.isfinite(data))`). Quitar
     una sola no cambia el resultado; sin las dos, la fila quedaría con
     infinito y fallan `test_motor_dividir_entre_cero_...` y
     `test_dividir_entre_cero_deja_la_fila_sin_dato_...`. Si se cambia la
     cuenta `zero` de esa función, falla el aviso `zero_division`.
  3. Orden de los grupos · `query_engine._group` devuelve `col["order"]` para
     los indicadores. Sin esa rama los grupos saldrían en orden alfabético y
     fallan `test_los_grupos_salen_en_el_orden_definido_...`.
  4. Regla distinta en la comparación · `comparison._compare` agrupa por
     `col["indicator"]` (la huella de `indicators.signature`). Si la huella no
     incluyera los cortes o los nombres de los grupos, fallan
     `test_comparar_con_otro_corte_...` y `test_comparar_con_otros_nombres_...`.
"""
import json
import math
from collections import Counter

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services.indicators import build_indicators
from test_union_hojas import SESION_EXPIRADA, _libro, _por_etiqueta, _subir, _tipos

client = TestClient(app)

HOJA = "Mediciones"
GRUPOS = ["Alfa", "Beta", "Gama"]
TURNOS = ["Mañana", "Tarde"]
MIN_GRUPO = 3   # un grupo con menos registros se oculta

# Valores que se repiten en ciclo. Incluyen números exactamente iguales a los
# cortes usados en las pruebas (140, 100, 126, 130, 80, 90, 85) y números justo
# por debajo (139.9, 99.9, 125.9, 129, 79, 89.9, 84.9).
_GLICEMIA = [139.9, 140, 140.1, 99.9, 100, 126, 125.9, 80]
_SISTOLICA = [110, 120, 130, 129, 140, 150]
_DIASTOLICA = [70, 80, 79, 85, 90]
_CINTURA = [84.9, 85, 89.9, 90, 95, 80, 70]
_CADERA = [90, 95, 100, 105]

# Filas con algo especial (por posición): vacíos, textos, ceros y bordes exactos
_ESPECIALES = {
    3: {"glicemia": None},
    4: {"glicemia": None},
    5: {"glicemia": "no se tomó"},
    6: {"glicemia": "pendiente"},
    7: {"talla_cm": 0, "talla_m": 0},
    8: {"sistolica": None},
    9: {"diastolica": None},
    10: {"talla_cm": None, "talla_m": None},
    11: {"cadera": 120},
    12: {"peso": "sin balanza"},
    13: {"peso": "sin balanza"},
    16: {"talla_cm": 0, "talla_m": 0},
    20: {"cadera": 120},
    21: {"cintura": 90, "cadera": 100},     # razón exactamente 0.90
    22: {"cintura": 85, "cadera": 100},     # razón exactamente 0.85
    24: {"cintura": 89.9, "cadera": 100},   # justo por debajo de 0.90
    25: {"cintura": 84.9, "cadera": 100},   # justo por debajo de 0.85
}


def _filas(cantidad: int, desfase: int = 0) -> list[dict]:
    """Registros inventados y deterministas."""
    filas = []
    for i in range(cantidad):
        j = i + desfase
        talla_cm = 150 + (j % 9) * 5
        fila = {
            "grupo": GRUPOS[j % 3],
            "turno": TURNOS[(i // 3) % 2],
            "glicemia": _GLICEMIA[j % 8],
            "sistolica": _SISTOLICA[j % 6],
            "diastolica": _DIASTOLICA[j % 5],
            "peso": 50.5 + (j * 7) % 30,
            "talla_cm": talla_cm,
            "talla_m": talla_cm / 100,
            "cintura": _CINTURA[j % 7],
            "cadera": _CADERA[j % 4],
        }
        fila.update(_ESPECIALES.get(i, {}))
        filas.append(fila)
    return filas


TITULOS = {
    "Grupo": "grupo", "Turno": "turno", "Glicemia": "glicemia", "Sistólica": "sistolica",
    "Diastólica": "diastolica", "Peso (kg)": "peso", "Talla (m)": "talla_m", "Talla (cm)": "talla_cm",
    "Cintura": "cintura", "Cadera": "cadera",
}
FILAS = _filas(48)


# --------------------------------------------------------------------------- #
# Cálculo de referencia hecho en la prueba (sin usar el código de producción)
# --------------------------------------------------------------------------- #
def _es_numero(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def _tramo(valor, cortes: list[float], nombres: list[str], sin_dato=None):
    """Grupo de un valor: igual al corte cuenta como «de arriba»."""
    if not _es_numero(valor):
        return sin_dato
    return nombres[sum(1 for c in cortes if valor >= c)]


def _razon(fila: dict, a: str, b: str, potencia: int = 1, escala: float = 1):
    if not _es_numero(fila[a]) or not _es_numero(fila[b]):
        return None
    divisor = (fila[b] / escala) ** potencia
    return None if divisor == 0 else fila[a] / divisor


_COMPARADORES = {">=": lambda v, c: v >= c, ">": lambda v, c: v > c, "<=": lambda v, c: v <= c, "<": lambda v, c: v < c}


def _combinado(fila: dict, condiciones: list[tuple], modo: str, nombres: list[str], sin_dato=None):
    if any(not _es_numero(fila[campo]) for campo, _, _ in condiciones):
        return sin_dato
    cumple = [_COMPARADORES[op](fila[campo], valor) for campo, op, valor in condiciones]
    return nombres[0] if (all(cumple) if modo == "all" else any(cumple)) else nombres[1]


def _cuenta(etiquetas) -> dict:
    return dict(Counter(e for e in etiquetas if e is not None))


def _visibles(conteos: dict) -> dict:
    """Como responde el servidor: un grupo con menos de 3 registros sale oculto (null)."""
    return {k: (v if v >= MIN_GRUPO else None) for k, v in conteos.items()}


def _promedios(grupos: dict[str, list[float]]) -> dict:
    return {k: pytest.approx(sum(v) / len(v), abs=0.006) for k, v in grupos.items()}


# --------------------------------------------------------------------------- #
# Definiciones de ejemplo
# --------------------------------------------------------------------------- #
NOMBRES_NIVEL = ["Normal", "Elevada", "Alta", "Muy alta"]   # a propósito NO están en orden alfabético
CORTES_NIVEL = [100, 126, 140]


def _umbral(nombre: str, origen: str, cortes: list, nombres: list, ident: str = "", **extra) -> dict:
    return {"id": ident or f"id-{nombre}", "name": nombre, "type": "threshold", "source": origen,
            "cuts": cortes, "labels": nombres, **extra}


def _razon_def(nombre: str, a: str, b: str, potencia: int = 1, escala: float = 1, ident: str = "") -> dict:
    return {"id": ident or f"id-{nombre}", "name": nombre, "type": "ratio", "a": a, "b": b,
            "power": potencia, "b_scale": escala}


def _combinar(nombre: str, condiciones: list[tuple], modo: str, nombres: list, ident: str = "", **extra) -> dict:
    return {"id": ident or f"id-{nombre}", "name": nombre, "type": "combine", "mode": modo, "labels": nombres,
            "conditions": [{"source": s, "op": op, "value": v} for s, op, v in condiciones], **extra}


NIVEL = _umbral("Nivel", "Glicemia", CORTES_NIVEL, NOMBRES_NIVEL)
INDICE = _razon_def("Índice", "Peso (kg)", "Talla (m)", potencia=2)
INDICE_CM = _razon_def("Índice", "Peso (kg)", "Talla (cm)", potencia=2, escala=100)
CORTES_TRAMO = [18.5, 25, 30]
NOMBRES_TRAMO = ["Tramo 1", "Tramo 2", "Tramo 3", "Tramo 4"]
TRAMO = _umbral("Tramo", "Índice", CORTES_TRAMO, NOMBRES_TRAMO)


# --------------------------------------------------------------------------- #
# Ayudantes de las llamadas
# --------------------------------------------------------------------------- #
@pytest.fixture(scope="module")
def archivo() -> str:
    return _subir(_libro({HOJA: (TITULOS, FILAS)}))["file_id"]


def _consulta(file_id: str, indicadores: list[dict] | None, hoja: str = HOJA, **consulta):
    cuerpo = {"file_id": file_id, "sheet_name": hoja, **consulta}
    if indicadores is not None:
        cuerpo["indicators"] = indicadores
    return client.post("/api/excel/query", json=cuerpo)


def _ok(r) -> dict:
    assert r.status_code == 200, r.text
    return r.json()


def _describir(file_id: str, indicadores: list[dict], hojas: list[str] | None = None,
               unidas: list[str] | None = None, variables: list[dict] | None = None):
    return client.post("/api/excel/indicators", json={
        "file_id": file_id, "indicators": indicadores,
        "sheets": [{"sheet_name": h, "columns": None} for h in (hojas or [HOJA])],
        "union_sheets": unidas or [], "variables": variables or [],
    })


def _meta(respuesta: dict, nombre: str, hoja: str = HOJA) -> dict:
    return next(c for c in respuesta["sheets"][hoja] if c["name"] == nombre)


def _problema(file_id: str, definicion: dict, antes: list[dict] | None = None) -> str:
    """Motivo por el que un indicador no se puede usar en la hoja (falla si sí se puede)."""
    d = _ok(_describir(file_id, (antes or []) + [definicion]))
    estado = d["status"][definicion["id"]]
    assert estado["available"] == []
    assert definicion["name"] == "" or all(c["name"] != definicion["name"] or definicion["name"] in
                                           {a["name"] for a in (antes or [])} for c in d["sheets"][HOJA])
    assert [p["where"] for p in estado["problems"]] == [HOJA]
    return estado["problems"][0]["detail"]


# --------------------------------------------------------------------------- #
# Los datos sintéticos quedan como se espera al cargarlos
# --------------------------------------------------------------------------- #
def test_las_columnas_sinteticas_quedan_visibles_y_con_el_tipo_esperado():
    carga = _subir(_libro({HOJA: (TITULOS, FILAS)}))
    assert carga["hidden_columns"] == 0
    assert _tipos(carga, HOJA) == {
        "Grupo": "categorical", "Turno": "categorical", "Glicemia": "numeric", "Sistólica": "numeric",
        "Diastólica": "numeric", "Peso (kg)": "numeric", "Talla (m)": "numeric", "Talla (cm)": "numeric",
        "Cintura": "numeric", "Cadera": "numeric",
    }
    columnas = {c["name"]: c for c in carga["sheets"][0]["columns"]}
    # dos textos entre muchos números: la columna sigue siendo numérica y los textos se cuentan aparte
    assert columnas["Glicemia"]["excluded_non_numeric_count"] == 2
    assert columnas["Peso (kg)"]["excluded_non_numeric_count"] == 2


def test_los_datos_de_prueba_tienen_valores_justo_en_los_cortes_y_lejos_de_ellos_en_la_razon():
    """Sin esto las pruebas de borde no probarían nada."""
    glicemias = [f["glicemia"] for f in FILAS]
    for corte, debajo in ((100, 99.9), (126, 125.9), (140, 139.9)):
        assert glicemias.count(corte) >= 3 and glicemias.count(debajo) >= 3
    assert any(_razon(f, "cintura", "cadera") == 0.9 and f["grupo"] == "Alfa" for f in FILAS)
    assert any(_razon(f, "cintura", "cadera") == 0.85 and f["grupo"] == "Beta" for f in FILAS)
    # peso / talla² nunca queda pegado a un corte: el redondeo no puede cambiar de grupo a nadie
    indices = [v for v in (_razon(f, "peso", "talla_m", 2) for f in FILAS) if v is not None]
    assert min(abs(v - c) for v in indices for c in CORTES_TRAMO) > 1e-6


# --------------------------------------------------------------------------- #
# El motor, fila por fila
# --------------------------------------------------------------------------- #
def _columna_num(nombre: str, valores: list) -> dict:
    return {"name": nombre, "kind": "num", "data": pd.Series(valores, dtype=float)}


def _columna_cat(nombre: str, valores: list) -> dict:
    return {"name": nombre, "kind": "cat", "data": pd.Series(valores, dtype=object), "values": set(valores)}


def _sin_nan(valores: list) -> list:
    return [None if v is None or (isinstance(v, float) and math.isnan(v)) else v for v in valores]


def test_motor_un_valor_igual_al_corte_va_al_grupo_de_arriba_fila_por_fila():
    cols = {"Valor": _columna_num("Valor", [139.9, 140, 140.1, None, 99.9, 100, 126, 125.9])}
    extra, estado = build_indicators(cols, [
        _umbral("Un corte", "Valor", [140], ["Abajo", "Arriba"]),
        _umbral("Tres cortes", "Valor", [100, 126, 140], NOMBRES_NIVEL),
    ])
    assert [e["available"] for e in estado] == [True, True]
    assert extra["Un corte"]["data"].tolist() == [
        "Abajo", "Arriba", "Arriba", None, "Abajo", "Abajo", "Abajo", "Abajo"]
    assert extra["Tres cortes"]["data"].tolist() == [
        "Alta", "Muy alta", "Muy alta", None, "Normal", "Elevada", "Alta", "Elevada"]


def test_motor_dividir_entre_cero_deja_la_fila_sin_dato_y_nunca_infinito():
    cols = {"A": _columna_num("A", [50, 60, 0, None, 70]), "B": _columna_num("B", [2, 0, 0, 0, None])}
    extra, estado = build_indicators(cols, [_razon_def("Cociente", "A", "B"), _razon_def("Cuadrado", "A", "B", 2)])
    assert _sin_nan(extra["Cociente"]["data"].tolist()) == [25.0, None, None, None, None]
    assert _sin_nan(extra["Cuadrado"]["data"].tolist()) == [12.5, None, None, None, None]
    # se avisa cuántas filas tenían numerador y un divisor igual a cero
    assert [e["zero_division"] for e in estado] == [2, 2]


def test_motor_el_ajuste_del_divisor_equivale_a_cambiar_la_unidad():
    cols = {"A": _columna_num("A", [60, 72.5]), "Cm": _columna_num("Cm", [150, 180]),
            "M": _columna_num("M", [1.5, 1.8])}
    extra, _ = build_indicators(cols, [_razon_def("En cm", "A", "Cm", 2, 100), _razon_def("En m", "A", "M", 2)])
    assert extra["En cm"]["data"].tolist() == pytest.approx([60 / 1.5 ** 2, 72.5 / 1.8 ** 2])
    assert extra["En cm"]["data"].tolist() == pytest.approx(extra["En m"]["data"].tolist())


def test_motor_cada_categoria_usa_su_corte_y_la_que_no_tiene_caso_queda_sin_grupo():
    cols = {"Valor": _columna_num("Valor", [0.90, 0.89, 0.85, 0.84, 0.95, None]),
            "Clase": _columna_cat("Clase", ["A", "A", "B", "B", "C", "A"])}
    por_clase = {"column": "Clase", "cases": [{"values": ["A"], "cuts": [0.90]}, {"values": ["B"], "cuts": [0.85]}]}
    extra, _ = build_indicators(cols, [
        _umbral("Sin base", "Valor", [], ["Dentro", "Fuera"], by=por_clase),
        _umbral("Con base", "Valor", [1.0], ["Dentro", "Fuera"], by=por_clase),
    ])
    assert extra["Sin base"]["data"].tolist() == ["Fuera", "Dentro", "Fuera", "Dentro", None, None]
    # con cortes base, la categoría sin caso usa los cortes base (0.95 < 1.0)
    assert extra["Con base"]["data"].tolist() == ["Fuera", "Dentro", "Fuera", "Dentro", "Dentro", None]


def test_motor_combinar_con_alguna_y_con_todas_fila_por_fila():
    cols = {"S": _columna_num("S", [130, 129, 130, 129, None, 150]),
            "D": _columna_num("D", [80, 80, 79, 79, 90, None])}
    condiciones = [("S", ">=", 130), ("D", ">=", 80)]
    extra, _ = build_indicators(cols, [
        _combinar("Alguna", condiciones, "any", ["Sí", "No"]),
        _combinar("Todas", condiciones, "all", ["Sí", "No"]),
        _combinar("Con aviso", condiciones, "any", ["Sí", "No"], missing_label="Incompleto"),
    ])
    assert extra["Alguna"]["data"].tolist() == ["Sí", "Sí", "Sí", "No", None, None]
    assert extra["Todas"]["data"].tolist() == ["Sí", "No", "No", "No", None, None]
    # aunque la otra condición ya se cumpla, sin uno de los datos la fila no se clasifica
    assert extra["Con aviso"]["data"].tolist() == ["Sí", "Sí", "Sí", "No", "Incompleto", "Incompleto"]


# --------------------------------------------------------------------------- #
# 1 · Borde del corte
# --------------------------------------------------------------------------- #
def test_con_un_corte_el_valor_igual_al_corte_cuenta_arriba_y_el_que_esta_justo_debajo_abajo(archivo):
    definicion = _umbral("Corte único", "Glicemia", [140], ["Por debajo", "Desde el corte"])
    d = _ok(_consulta(archivo, [definicion], x="Corte único"))
    esperado = _cuenta(_tramo(f["glicemia"], [140], ["Por debajo", "Desde el corte"]) for f in FILAS)
    assert _por_etiqueta(d) == esperado
    # el grupo de arriba son exactamente los 140 y los 140.1; los 139.9 quedan abajo
    glicemias = [f["glicemia"] for f in FILAS]
    assert esperado["Desde el corte"] == glicemias.count(140) + glicemias.count(140.1) == 12
    assert esperado["Por debajo"] == 32


def test_con_varios_cortes_cada_valor_igual_a_un_corte_cuenta_en_el_grupo_de_arriba(archivo):
    d = _ok(_consulta(archivo, [NIVEL], x="Nivel"))
    assert _por_etiqueta(d) == _cuenta(_tramo(f["glicemia"], CORTES_NIVEL, NOMBRES_NIVEL) for f in FILAS)
    glicemias = [f["glicemia"] for f in FILAS]
    assert _por_etiqueta(d) == {
        "Normal": glicemias.count(80) + glicemias.count(99.9),          # 99.9 < 100
        "Elevada": glicemias.count(100) + glicemias.count(125.9),       # 100 ≥ 100 y 125.9 < 126
        "Alta": glicemias.count(126) + glicemias.count(139.9),          # 126 ≥ 126 y 139.9 < 140
        "Muy alta": glicemias.count(140) + glicemias.count(140.1),      # 140 ≥ 140
    }
    assert _por_etiqueta(d) == {"Normal": 11, "Elevada": 10, "Alta": 11, "Muy alta": 12}


# --------------------------------------------------------------------------- #
# 2 · Celdas vacías
# --------------------------------------------------------------------------- #
def test_las_celdas_vacias_quedan_sin_grupo_y_no_se_cuentan(archivo):
    con_numero = sum(1 for f in FILAS if _es_numero(f["glicemia"]))
    assert con_numero == 44
    d = _ok(_consulta(archivo, [NIVEL], x="Nivel"))
    assert d["total"] == con_numero
    assert sum(_por_etiqueta(d).values()) == con_numero
    m = _meta(_ok(_describir(archivo, [NIVEL])), "Nivel")
    assert (m["non_null_count"], m["null_count"]) == (con_numero, len(FILAS) - con_numero)


def test_con_un_nombre_para_los_que_no_tienen_dato_esas_filas_cuentan_en_ese_grupo_y_el_total_cuadra(archivo):
    definicion = {**NIVEL, "missing_label": "Sin toma"}
    d = _ok(_consulta(archivo, [definicion], x="Nivel"))
    esperado = _cuenta(_tramo(f["glicemia"], CORTES_NIVEL, NOMBRES_NIVEL, "Sin toma") for f in FILAS)
    assert _por_etiqueta(d) == esperado
    assert esperado["Sin toma"] == 4          # dos celdas vacías y dos con texto
    assert d["total"] == len(FILAS) == 48
    m = _meta(_ok(_describir(archivo, [definicion])), "Nivel")
    assert m["values"] == NOMBRES_NIVEL + ["Sin toma"]
    assert (m["non_null_count"], m["null_count"]) == (48, 0)


# --------------------------------------------------------------------------- #
# 3 · Texto dentro de una columna numérica
# --------------------------------------------------------------------------- #
def test_el_texto_en_la_columna_numerica_no_entra_en_ningun_grupo_y_se_informa(archivo):
    d = _ok(_describir(archivo, [NIVEL]))
    m = _meta(d, "Nivel")
    assert m["excluded_non_numeric_count"] == 2
    assert m["sources"] == ["Glicemia"]
    assert d["status"]["id-Nivel"] == {"name": "Nivel", "available": [HOJA], "problems": []}
    # las filas con texto no caen en ningún tramo (tampoco en el más bajo)
    consulta = _ok(_consulta(archivo, [NIVEL], x="Nivel"))
    assert sum(_por_etiqueta(consulta).values()) == sum(1 for f in FILAS if _es_numero(f["glicemia"]))
    assert set(consulta["labels"]) == set(NOMBRES_NIVEL)


def test_la_razon_como_medida_avisa_cuantos_valores_de_sus_columnas_no_eran_numeros(archivo):
    d = _ok(_consulta(archivo, [INDICE], x="Grupo", y="Índice", agg="mean"))
    assert d["y_non_numeric"] == 2     # los dos textos de «Peso (kg)»
    m = _meta(_ok(_describir(archivo, [INDICE, TRAMO])), "Índice")
    assert m["excluded_non_numeric_count"] == 2
    # un indicador apoyado en la razón arrastra el mismo aviso
    assert _meta(_ok(_describir(archivo, [INDICE, TRAMO])), "Tramo")["excluded_non_numeric_count"] == 2


def test_una_medida_sin_textos_no_trae_el_aviso_de_valores_no_numericos(archivo):
    razon = _razon_def("Proporción", "Cintura", "Cadera")
    d = _ok(_consulta(archivo, [razon], x="Grupo", y="Proporción", agg="mean"))
    assert "y_non_numeric" not in d


# --------------------------------------------------------------------------- #
# 4 · Razón y división entre cero
# --------------------------------------------------------------------------- #
def test_dividir_entre_cero_deja_la_fila_sin_dato_sin_infinito_y_se_informa(archivo):
    d = _ok(_describir(archivo, [INDICE]))
    validos = [v for v in (_razon(f, "peso", "talla_m", 2) for f in FILAS) if v is not None]
    assert len(validos) == 43      # 48 menos 2 tallas en cero, 1 talla vacía y 2 pesos con texto
    m = _meta(d, "Índice")
    assert m["inferred_type"] == "numeric"
    assert (m["non_null_count"], m["null_count"]) == (43, 5)
    assert m["min"] == pytest.approx(min(validos), abs=0.0001)
    assert m["max"] == pytest.approx(max(validos), abs=0.0001)
    assert math.isfinite(m["min"]) and math.isfinite(m["max"])
    assert m["values"] is None
    assert d["status"]["id-Índice"] == {"name": "Índice", "available": [HOJA], "problems": [], "zero_division": 2,
                                         "zero_division_by_place": {HOJA: 2}}


def test_un_indicador_sin_divisiones_entre_cero_no_trae_ese_aviso(archivo):
    d = _ok(_describir(archivo, [NIVEL, _razon_def("Proporción", "Cintura", "Cadera")]))
    assert "zero_division" not in d["status"]["id-Nivel"]
    assert "zero_division" not in d["status"]["id-Proporción"]


def test_el_divisor_en_centimetros_con_ajuste_100_da_lo_mismo_que_en_metros(archivo):
    en_m = _meta(_ok(_describir(archivo, [INDICE])), "Índice")
    en_cm = _meta(_ok(_describir(archivo, [INDICE_CM])), "Índice")
    assert en_cm["sources"] == ["Peso (kg)", "Talla (cm)"]
    for campo in ("min", "max", "non_null_count", "null_count"):
        assert en_cm[campo] == en_m[campo]
    a = _ok(_consulta(archivo, [INDICE], x="Grupo", y="Índice", agg="mean"))
    b = _ok(_consulta(archivo, [INDICE_CM], x="Grupo", y="Índice", agg="mean"))
    assert _por_etiqueta(a) == _por_etiqueta(b)


def test_la_razon_simple_divide_a_entre_b(archivo):
    razon = _razon_def("Proporción", "Cintura", "Cadera")
    m = _meta(_ok(_describir(archivo, [razon])), "Proporción")
    valores = [_razon(f, "cintura", "cadera") for f in FILAS]
    assert m["non_null_count"] == 48
    assert m["min"] == pytest.approx(min(valores), abs=0.0001) == pytest.approx(70 / 120, abs=0.0001)
    assert m["max"] == pytest.approx(max(valores), abs=0.0001)


# --------------------------------------------------------------------------- #
# 5 · Umbral sobre una razón (un indicador apoyado en otro)
# --------------------------------------------------------------------------- #
def test_un_umbral_sobre_una_razon_agrupa_bien_y_declara_las_dos_columnas_del_archivo(archivo):
    esperado = _cuenta(_tramo(_razon(f, "peso", "talla_m", 2), CORTES_TRAMO, NOMBRES_TRAMO) for f in FILAS)
    assert sum(esperado.values()) == 43
    d = _ok(_consulta(archivo, [INDICE_CM, TRAMO], x="Tramo"))
    assert _por_etiqueta(d) == _visibles(esperado)
    assert d["labels"] == [n for n in NOMBRES_TRAMO if n in esperado]
    m = _meta(_ok(_describir(archivo, [INDICE_CM, TRAMO])), "Tramo")
    assert m["inferred_type"] == "categorical"
    assert m["sources"] == ["Peso (kg)", "Talla (cm)"]
    assert m["values"] == NOMBRES_TRAMO


def test_en_un_umbral_sobre_una_razon_la_division_entre_cero_cuenta_como_sin_dato(archivo):
    definicion = {**TRAMO, "missing_label": "Sin cálculo"}
    d = _ok(_consulta(archivo, [INDICE, definicion], x="Tramo"))
    etiquetas = _por_etiqueta(d)
    assert etiquetas["Sin cálculo"] == 5     # 2 divisiones entre cero, 1 talla vacía y 2 pesos con texto
    assert d["total"] == 48


def test_un_indicador_no_puede_apoyarse_en_otro_definido_despues(archivo):
    d = _ok(_describir(archivo, [TRAMO, INDICE]))
    assert d["status"]["id-Tramo"]["available"] == []
    assert d["status"]["id-Tramo"]["problems"] == [
        {"where": HOJA, "detail": "Falta la columna «Índice» (columna a partir en grupos)."}]
    assert d["status"]["id-Índice"]["available"] == [HOJA]


# --------------------------------------------------------------------------- #
# 6 · Corte distinto según otra columna de categorías
# --------------------------------------------------------------------------- #
CASOS_POR_GRUPO = {"column": "Grupo", "cases": [{"values": ["Alfa"], "cuts": [0.90]},
                                                {"values": ["Beta"], "cuts": [0.85]}]}
PROPORCION = _razon_def("Proporción", "Cintura", "Cadera")
CORTE_DE = {"Alfa": [0.90], "Beta": [0.85]}


def _riesgo_esperado(base: list[float]) -> list:
    return [(_tramo(_razon(f, "cintura", "cadera"), CORTE_DE.get(f["grupo"], base), ["Bajo", "Alto"])
             if CORTE_DE.get(f["grupo"], base) else None) for f in FILAS]


def test_cada_categoria_usa_su_propio_corte_y_la_que_no_tiene_caso_queda_sin_grupo(archivo):
    riesgo = _umbral("Riesgo", "Proporción", [], ["Bajo", "Alto"], by=CASOS_POR_GRUPO)
    esperado = _riesgo_esperado([])
    d = _ok(_consulta(archivo, [PROPORCION, riesgo], x="Grupo", series="Riesgo"))
    por_grupo = {g: _cuenta(e for e, f in zip(esperado, FILAS) if f["grupo"] == g) for g in GRUPOS}
    assert d["labels"] == ["Alfa", "Beta"]            # «Gama» no tiene caso ni cortes base: no aparece
    assert [s["name"] for s in d["series"]] == ["Bajo", "Alto"]
    for nombre in ("Bajo", "Alto"):
        assert _por_etiqueta(d, nombre) == {g: por_grupo[g][nombre] for g in ("Alfa", "Beta")}
    assert d["total"] == sum(1 for f in FILAS if f["grupo"] != "Gama") == 32
    # la misma razón (0.9) es «Alto» con el corte 0.85 y también con 0.90; 0.85 solo lo es en «Beta»
    assert por_grupo["Alfa"] != por_grupo["Beta"]
    m = _meta(_ok(_describir(archivo, [PROPORCION, riesgo])), "Riesgo")
    assert m["sources"] == ["Cintura", "Cadera", "Grupo"]
    assert m["null_count"] == 16


def test_con_cortes_base_las_categorias_sin_caso_usan_los_cortes_base(archivo):
    riesgo = _umbral("Riesgo", "Proporción", [0.80], ["Bajo", "Alto"], by=CASOS_POR_GRUPO)
    esperado = _riesgo_esperado([0.80])
    d = _ok(_consulta(archivo, [PROPORCION, riesgo], x="Grupo", series="Riesgo"))
    assert d["labels"] == GRUPOS
    for nombre in ("Bajo", "Alto"):
        assert _por_etiqueta(d, nombre) == {
            g: sum(1 for e, f in zip(esperado, FILAS) if f["grupo"] == g and e == nombre) for g in GRUPOS}
    assert d["total"] == 48


def test_el_corte_por_categoria_directo_sobre_una_columna_del_archivo(archivo):
    casos = {"column": "Grupo", "cases": [{"values": ["Alfa"], "cuts": [90]}, {"values": ["Beta", "Gama"], "cuts": [85]}]}
    definicion = _umbral("Contorno", "Cintura", [], ["Dentro", "Fuera"], by=casos)
    esperado = _cuenta(_tramo(f["cintura"], [90] if f["grupo"] == "Alfa" else [85], ["Dentro", "Fuera"]) for f in FILAS)
    d = _ok(_consulta(archivo, [definicion], x="Contorno"))
    assert _por_etiqueta(d) == esperado
    assert sum(esperado.values()) == 48
    # con un solo corte de 85 para todos el resultado sería otro: el corte por categoría sí se aplica
    assert esperado != _cuenta(_tramo(f["cintura"], [85], ["Dentro", "Fuera"]) for f in FILAS)


# --------------------------------------------------------------------------- #
# 7 · Combinar columnas
# --------------------------------------------------------------------------- #
CONDICIONES = [("Sistólica", ">=", 130), ("Diastólica", ">=", 80)]
CAMPOS = [("sistolica", ">=", 130), ("diastolica", ">=", 80)]


@pytest.mark.parametrize("modo", ["any", "all"])
def test_combinar_dos_columnas_cuenta_los_que_cumplen_alguna_o_todas(archivo, modo):
    definicion = _combinar("Presión", CONDICIONES, modo, ["Cumple", "No cumple"])
    esperado = _cuenta(_combinado(f, CAMPOS, modo, ["Cumple", "No cumple"]) for f in FILAS)
    d = _ok(_consulta(archivo, [definicion], x="Presión"))
    assert _por_etiqueta(d) == esperado
    assert d["total"] == sum(esperado.values()) == 46      # dos filas con un dato faltante quedan sin grupo
    m = _meta(_ok(_describir(archivo, [definicion])), "Presión")
    assert m["sources"] == ["Sistólica", "Diastólica"]
    assert (m["non_null_count"], m["null_count"]) == (46, 2)


def test_con_alguna_y_con_todas_los_conteos_son_distintos_y_exactos(archivo):
    alguna = _ok(_consulta(archivo, [_combinar("Presión", CONDICIONES, "any", ["Cumple", "No cumple"])], x="Presión"))
    todas = _ok(_consulta(archivo, [_combinar("Presión", CONDICIONES, "all", ["Cumple", "No cumple"])], x="Presión"))
    completas = [f for f in FILAS if _es_numero(f["sistolica"]) and _es_numero(f["diastolica"])]
    assert _por_etiqueta(alguna)["Cumple"] == sum(1 for f in completas if f["sistolica"] >= 130 or f["diastolica"] >= 80)
    assert _por_etiqueta(todas)["Cumple"] == sum(1 for f in completas if f["sistolica"] >= 130 and f["diastolica"] >= 80)
    assert _por_etiqueta(alguna)["Cumple"] > _por_etiqueta(todas)["Cumple"]


def test_al_combinar_la_fila_con_un_dato_faltante_va_al_grupo_sin_dato_si_tiene_nombre(archivo):
    definicion = _combinar("Presión", CONDICIONES, "any", ["Cumple", "No cumple"], missing_label="Sin toma")
    d = _ok(_consulta(archivo, [definicion], x="Presión"))
    esperado = _cuenta(_combinado(f, CAMPOS, "any", ["Cumple", "No cumple"], "Sin toma") for f in FILAS)
    assert esperado["Sin toma"] == 2
    assert _por_etiqueta(d) == _visibles(esperado)
    assert d["total"] == 48
    assert d["labels"] == ["Cumple", "No cumple", "Sin toma"]


def test_los_operadores_estrictos_dejan_fuera_el_valor_igual(archivo):
    estricto = _combinar("Presión", [("Sistólica", ">", 130), ("Diastólica", ">", 80)], "any", ["Cumple", "No cumple"])
    esperado = _cuenta(_combinado(f, [("sistolica", ">", 130), ("diastolica", ">", 80)], "any", ["Cumple", "No cumple"])
                       for f in FILAS)
    amplio = _cuenta(_combinado(f, CAMPOS, "any", ["Cumple", "No cumple"]) for f in FILAS)
    assert esperado["Cumple"] < amplio["Cumple"]
    assert _por_etiqueta(_ok(_consulta(archivo, [estricto], x="Presión"))) == esperado
    menores = [("Sistólica", "<", 130), ("Diastólica", "<=", 80)]
    esperado = _cuenta(_combinado(f, [("sistolica", "<", 130), ("diastolica", "<=", 80)], "all", ["Sí", "No"])
                       for f in FILAS)
    d = _ok(_consulta(archivo, [_combinar("Presión", menores, "all", ["Sí", "No"])], x="Presión"))
    assert _por_etiqueta(d) == esperado


def test_combinar_tres_condiciones(archivo):
    condiciones = CONDICIONES + [("Cintura", ">=", 90)]
    campos = CAMPOS + [("cintura", ">=", 90)]
    d = _ok(_consulta(archivo, [_combinar("Triple", condiciones, "all", ["Sí", "No"])], x="Triple"))
    assert _por_etiqueta(d) == _visibles(_cuenta(_combinado(f, campos, "all", ["Sí", "No"]) for f in FILAS))


# --------------------------------------------------------------------------- #
# 8 · Orden de los grupos
# --------------------------------------------------------------------------- #
def test_los_grupos_salen_en_el_orden_definido_y_no_en_orden_alfabetico(archivo):
    assert NOMBRES_NIVEL != sorted(NOMBRES_NIVEL)
    assert _ok(_consulta(archivo, [NIVEL], x="Nivel"))["labels"] == NOMBRES_NIVEL
    assert _meta(_ok(_describir(archivo, [NIVEL])), "Nivel")["values"] == NOMBRES_NIVEL
    # también cuando el indicador es «dividir por»
    d = _ok(_consulta(archivo, [NIVEL], x="Turno", series="Nivel"))
    assert [s["name"] for s in d["series"]] == NOMBRES_NIVEL


def test_el_grupo_sin_dato_va_al_final(archivo):
    definicion = {**NIVEL, "missing_label": "Aún sin dato"}     # alfabéticamente iría primero
    assert _ok(_consulta(archivo, [definicion], x="Nivel"))["labels"] == NOMBRES_NIVEL + ["Aún sin dato"]


def test_el_orden_definido_se_respeta_aunque_los_nombres_esten_al_reves(archivo):
    nombres = ["Zeta", "Yota", "Beta bis", "Alfa bis"]
    d = _ok(_consulta(archivo, [_umbral("Nivel", "Glicemia", CORTES_NIVEL, nombres)], x="Nivel"))
    assert d["labels"] == nombres
    assert d["series"][0]["values"] == [11, 10, 11, 12]


# --------------------------------------------------------------------------- #
# 9 · El indicador se usa como cualquier columna
# --------------------------------------------------------------------------- #
def test_el_indicador_como_eje_x_con_otra_columna_en_dividir_por(archivo):
    d = _ok(_consulta(archivo, [NIVEL], x="Nivel", series="Grupo"))
    assert d["x_label"] == "Nivel" and d["series_label"] == "Grupo"
    for grupo in GRUPOS:
        esperado = _cuenta(_tramo(f["glicemia"], CORTES_NIVEL, NOMBRES_NIVEL) for f in FILAS if f["grupo"] == grupo)
        assert _por_etiqueta(d, grupo) == _visibles({n: esperado.get(n, 0) for n in NOMBRES_NIVEL}) | {
            n: 0 for n in NOMBRES_NIVEL if esperado.get(n, 0) == 0}


def test_el_indicador_como_dividir_por(archivo):
    d = _ok(_consulta(archivo, [NIVEL], x="Grupo", series="Nivel"))
    assert d["series_label"] == "Nivel"
    assert d["total"] == 44
    ocultos = 0
    for nombre in NOMBRES_NIVEL:
        esperado = {g: sum(1 for f in FILAS if f["grupo"] == g and _tramo(f["glicemia"], CORTES_NIVEL, NOMBRES_NIVEL) == nombre)
                    for g in GRUPOS}
        ocultos += sum(1 for v in esperado.values() if 0 < v < MIN_GRUPO)
        assert _por_etiqueta(d, nombre) == {g: (v if v == 0 or v >= MIN_GRUPO else None) for g, v in esperado.items()}
    assert d["suppressed"] == ocultos


def test_el_indicador_como_filtro_deja_solo_las_filas_de_sus_grupos(archivo):
    filtro = [{"col": "Nivel", "op": "in", "values": ["Alta", "Muy alta"]}]
    d = _ok(_consulta(archivo, [NIVEL], x="Grupo", filters=filtro))
    dentro = [f for f in FILAS if _tramo(f["glicemia"], CORTES_NIVEL, NOMBRES_NIVEL) in ("Alta", "Muy alta")]
    assert _por_etiqueta(d) == _cuenta(f["grupo"] for f in dentro)
    assert d["total"] == len(dentro) == 23
    assert d["filtered_out"] == 48 - 23
    # «no es» deja fuera también a las filas sin grupo
    fuera = _ok(_consulta(archivo, [NIVEL], x="Grupo", filters=[{**filtro[0], "op": "not_in"}]))
    assert fuera["total"] == 44 - 23


def test_la_razon_como_filtro_numerico(archivo):
    filtro = [{"col": "Índice", "op": "gte", "value": "25"}]
    d = _ok(_consulta(archivo, [INDICE], x="Grupo", filters=filtro))
    dentro = [f for f in FILAS if (_razon(f, "peso", "talla_m", 2) or 0) >= 25]
    assert _por_etiqueta(d) == _visibles(_cuenta(f["grupo"] for f in dentro))
    assert d["total"] == len(dentro)


def test_la_razon_como_medida_da_el_promedio_por_grupo(archivo):
    d = _ok(_consulta(archivo, [INDICE], x="Grupo", y="Índice", agg="mean"))
    grupos: dict[str, list[float]] = {}
    for f in FILAS:
        valor = _razon(f, "peso", "talla_m", 2)
        if valor is not None:
            grupos.setdefault(f["grupo"], []).append(valor)
    assert _por_etiqueta(d) == _promedios(grupos)
    assert d["y_label"] == "Promedio de Índice"
    assert all(v is not None and math.isfinite(v) for v in d["series"][0]["values"])


def test_la_razon_como_medida_con_un_indicador_en_el_eje_x(archivo):
    d = _ok(_consulta(archivo, [NIVEL, INDICE], x="Nivel", y="Índice", agg="mean"))
    grupos: dict[str, list[float]] = {}
    for f in FILAS:
        nivel, valor = _tramo(f["glicemia"], CORTES_NIVEL, NOMBRES_NIVEL), _razon(f, "peso", "talla_m", 2)
        if nivel is not None and valor is not None:
            grupos.setdefault(nivel, []).append(valor)
    assert _por_etiqueta(d) == _promedios(grupos)


def test_un_indicador_de_grupos_no_sirve_como_medida(archivo):
    r = _consulta(archivo, [NIVEL], x="Grupo", y="Nivel", agg="mean")
    assert r.status_code == 400
    assert r.json()["detail"] == "El valor (Y) debe ser una columna numérica."


# --------------------------------------------------------------------------- #
# 10 · Grupos pequeños
# --------------------------------------------------------------------------- #
def test_un_grupo_del_indicador_con_menos_de_tres_registros_sale_oculto(archivo):
    definicion = _umbral("Tamaño", "Cadera", [110], ["Habitual", "Amplia"])
    esperado = _cuenta(_tramo(f["cadera"], [110], ["Habitual", "Amplia"]) for f in FILAS)
    assert esperado == {"Habitual": 46, "Amplia": 2}
    d = _ok(_consulta(archivo, [definicion], x="Tamaño"))
    assert _por_etiqueta(d) == {"Habitual": 46, "Amplia": None}
    assert d["suppressed"] == 1
    assert d["total"] == 48


# --------------------------------------------------------------------------- #
# 11 · Hojas unidas
# --------------------------------------------------------------------------- #
NORTE, SUR, CENTRO = _filas(30, 0), _filas(33, 1), _filas(27, 2)
HOJAS = ["Norte", "Sur", "Centro"]
VARIABLES = [
    {"name": "Grupo", "columns": {h: "Grupo" for h in HOJAS}},
    {"name": "Glicemia", "columns": {"Norte": "Glicemia", "Sur": "Glicemia"}},
    {"name": "Contorno", "columns": {"Norte": "Cintura", "Sur": "Perímetro", "Centro": "Cintura"}},
]
CONTORNO = _umbral("Contorno alto", "Contorno", [90], ["No", "Sí"])


@pytest.fixture(scope="module")
def tres_hojas() -> str:
    carga = _subir(_libro({
        "Norte": ({"Grupo": "grupo", "Glicemia": "glicemia", "Cintura": "cintura"}, NORTE),
        "Sur": ({"Grupo": "grupo", "Glicemia": "glicemia", "Perímetro": "cintura"}, SUR),
        "Centro": ({"Grupo": "grupo", "Cintura": "cintura"}, CENTRO),
    }))
    assert carga["hidden_columns"] == 0
    assert _tipos(carga, "Norte") == {"Grupo": "categorical", "Glicemia": "numeric", "Cintura": "numeric"}
    assert _tipos(carga, "Sur") == {"Grupo": "categorical", "Glicemia": "numeric", "Perímetro": "numeric"}
    assert _tipos(carga, "Centro") == {"Grupo": "categorical", "Cintura": "numeric"}
    return carga["file_id"]


def _unida(file_id: str, indicadores: list[dict], **consulta):
    return client.post("/api/excel/query", json={
        "file_id": file_id, "sheet_name": HOJAS[0], "sheets": HOJAS, "variables": VARIABLES,
        "indicators": indicadores, **consulta})


def test_con_hojas_unidas_el_conteo_del_indicador_es_la_suma_de_las_hojas(tres_hojas):
    d = _ok(_unida(tres_hojas, [NIVEL], x="Nivel"))
    por_hoja = [_cuenta(_tramo(f["glicemia"], CORTES_NIVEL, NOMBRES_NIVEL) for f in filas) for filas in (NORTE, SUR)]
    suma = {n: por_hoja[0][n] + por_hoja[1][n] for n in NOMBRES_NIVEL}
    assert _por_etiqueta(d) == suma
    assert d["labels"] == NOMBRES_NIVEL
    # coincide con consultar cada hoja por separado
    for hoja, esperado in zip(("Norte", "Sur"), por_hoja):
        assert _por_etiqueta(_ok(_consulta(tres_hojas, [NIVEL], hoja=hoja, x="Nivel"))) == esperado
    # «Centro» no tiene esa columna: sus filas no suman
    assert d["total"] == sum(suma.values()) == sum(1 for f in NORTE + SUR if _es_numero(f["glicemia"]))


def test_con_hojas_unidas_el_indicador_usa_la_columna_unida_aunque_cambie_de_titulo(tres_hojas):
    d = _ok(_unida(tres_hojas, [CONTORNO], x="Contorno alto", series="Hoja"))
    for hoja, filas in zip(HOJAS, (NORTE, SUR, CENTRO)):
        assert _por_etiqueta(d, hoja) == _cuenta(_tramo(f["cintura"], [90], ["No", "Sí"]) for f in filas)
    assert d["total"] == 90


def test_indicadores_informa_en_que_hoja_falta_la_columna_y_las_demas_siguen_disponibles(tres_hojas):
    d = _ok(_describir(tres_hojas, [NIVEL, CONTORNO], hojas=HOJAS, unidas=HOJAS, variables=VARIABLES))
    nivel = d["status"]["id-Nivel"]
    assert nivel["available"] == ["Norte", "Sur", ""]          # '' = hojas unidas
    assert nivel["problems"] == [
        {"where": "Centro", "detail": "Falta la columna «Glicemia» (columna a partir en grupos)."}]
    assert [c["name"] for c in d["sheets"]["Norte"]] == ["Nivel"]
    assert [c["name"] for c in d["sheets"]["Sur"]] == ["Nivel"]
    assert d["sheets"]["Centro"] == []
    # el indicador sobre la columna unida «Contorno» solo existe en la unión
    contorno = d["status"]["id-Contorno alto"]
    assert contorno["available"] == [""]
    assert [p["where"] for p in contorno["problems"]] == HOJAS
    assert {p["detail"] for p in contorno["problems"]} == {"Falta la columna «Contorno» (columna a partir en grupos)."}
    assert [c["name"] for c in d["union"]] == ["Nivel", "Contorno alto"]
    union = {c["name"]: c for c in d["union"]}
    con_numero = sum(1 for f in NORTE + SUR if _es_numero(f["glicemia"]))
    assert (union["Nivel"]["non_null_count"], union["Nivel"]["null_count"]) == (con_numero, 90 - con_numero)
    assert union["Nivel"]["excluded_non_numeric_count"] == 4     # dos textos en cada una de las dos hojas
    assert union["Nivel"]["sources"] == ["Glicemia"]
    assert union["Contorno alto"]["non_null_count"] == 90
    assert union["Contorno alto"]["values"] == ["No", "Sí"]


def test_sin_hojas_unidas_la_respuesta_no_trae_indicadores_de_union(archivo):
    d = _ok(_describir(archivo, [NIVEL]))
    assert d["union"] == []
    assert list(d["sheets"]) == [HOJA]


# --------------------------------------------------------------------------- #
# 12 · Definiciones que no valen: mensaje claro y nunca un error interno
# --------------------------------------------------------------------------- #
YA_EXISTE = "Ya existe una columna llamada «{}»: usa otro nombre para el indicador."
CORTES_MAL = "Los cortes deben ir de menor a mayor y no repetirse."
SIN_DATO_REPETIDO = "El grupo «sin dato» no puede llamarse igual que otro grupo."


@pytest.mark.parametrize("definicion, mensaje", [
    (_umbral("", "Glicemia", [140], ["a", "b"], ident="x"), "El indicador necesita un nombre."),
    (_umbral("   ", "Glicemia", [140], ["a", "b"], ident="x"), "El indicador necesita un nombre."),
    (_umbral("Glicemia", "Glicemia", [140], ["a", "b"], ident="x"), YA_EXISTE.format("Glicemia")),
    (_umbral("Grupo", "Glicemia", [140], ["a", "b"], ident="x"), YA_EXISTE.format("Grupo")),
    (_umbral("Hoja", "Glicemia", [140], ["a", "b"], ident="x"), YA_EXISTE.format("Hoja")),
    (_umbral("Nuevo", "Glicemia", [126, 100], ["a", "b", "c"], ident="x"), CORTES_MAL),
    (_umbral("Nuevo", "Glicemia", [100, 100], ["a", "b", "c"], ident="x"), CORTES_MAL),
    (_umbral("Nuevo", "Glicemia", [], [], ident="x"), "Define al menos un corte."),
    (_umbral("Nuevo", "Glicemia", [100, 126], ["a", "b"], ident="x"),
     "Hace falta un nombre para cada uno de los 3 grupos."),
    (_umbral("Nuevo", "Glicemia", [100], ["a", "b", "c"], ident="x"),
     "Hace falta un nombre para cada uno de los 2 grupos."),
    (_umbral("Nuevo", "Glicemia", [100], ["a", " "], ident="x"),
     "Hace falta un nombre para cada uno de los 2 grupos."),
    (_umbral("Nuevo", "Glicemia", [100, 126], ["a", "b", "a"], ident="x"), "Dos grupos no pueden llamarse igual."),
    (_umbral("Nuevo", "Grupo", [100], ["a", "b"], ident="x"),
     "La columna «Grupo» (columna a partir en grupos) no es numérica."),
    (_umbral("Nuevo", "No existe", [100], ["a", "b"], ident="x"),
     "Falta la columna «No existe» (columna a partir en grupos)."),
    (_umbral("Nuevo", "Glicemia", [100], ["a", "b"], ident="x", missing_label="b"), SIN_DATO_REPETIDO),
    (_umbral("Nuevo", "Glicemia", [100], ["a", "b"], ident="x", by={"column": "Peso (kg)", "cases": [{"values": ["1"], "cuts": [90]}]}),
     "La columna «Peso (kg)» (la que cambia el corte) debe ser de categorías."),
    (_umbral("Nuevo", "Glicemia", [100], ["a", "b"], ident="x", by={"column": "Otra", "cases": [{"values": ["1"], "cuts": [90]}]}),
     "Falta la columna «Otra» (la que cambia el corte)."),
    (_umbral("Nuevo", "Glicemia", [100], ["a", "b"], ident="x", by={"column": "Grupo", "cases": [{"values": ["Alfa"], "cuts": [90, 95]}]}),
     "Todos los casos deben tener la misma cantidad de cortes."),
    (_umbral("Nuevo", "Glicemia", [100], ["a", "b"], ident="x", by={"column": "Grupo", "cases": [{"values": [], "cuts": [90]}]}),
     "Cada caso necesita al menos una categoría y sus cortes."),
    (_umbral("Nuevo", "Glicemia", [100], ["a", "b"], ident="x", by={"column": "Grupo", "cases": []}),
     "Define al menos un caso para la columna que cambia el corte."),
    (_combinar("Nuevo", [("Sistólica", ">=", 130)], "any", ["a", "b"], ident="x"),
     "Combinar columnas necesita dos o tres condiciones."),
    (_combinar("Nuevo", [("Sistólica", ">=", 130), ("Grupo", ">=", 1)], "any", ["a", "b"], ident="x"),
     "La columna «Grupo» (columna de una condición) no es numérica."),
    (_combinar("Nuevo", [("Sistólica", ">=", 130), ("Nada", ">=", 1)], "any", ["a", "b"], ident="x"),
     "Falta la columna «Nada» (columna de una condición)."),
    (_combinar("Nuevo", CONDICIONES, "any", ["a", "b", "c"], ident="x"),
     "Hace falta un nombre para cada uno de los 2 grupos."),
    (_combinar("Nuevo", CONDICIONES, "any", ["a", "a"], ident="x"), "Dos grupos no pueden llamarse igual."),
    (_combinar("Nuevo", CONDICIONES, "any", ["a", "b"], ident="x", missing_label="a"), SIN_DATO_REPETIDO),
    (_razon_def("Nuevo", "Grupo", "Cadera", ident="x"), "La columna «Grupo» (numerador) no es numérica."),
    (_razon_def("Nuevo", "Cintura", "Turno", ident="x"), "La columna «Turno» (divisor) no es numérica."),
    (_razon_def("Nuevo", "Cintura", "Nada", ident="x"), "Falta la columna «Nada» (divisor)."),
])
def test_una_definicion_que_no_vale_deja_el_indicador_no_disponible_con_un_mensaje_claro(archivo, definicion, mensaje):
    assert _problema(archivo, definicion) == mensaje
    # y usarlo en una consulta es un error del pedido (400), no un fallo del servidor
    if definicion["name"].strip() and definicion["name"] not in TITULOS:
        r = _consulta(archivo, [definicion], x=definicion["name"])
        assert r.status_code == 400
        assert r.json()["detail"] == "Columna no válida."


def test_dos_indicadores_no_pueden_llamarse_igual_y_el_primero_sigue_disponible(archivo):
    segundo = _razon_def("Nivel", "Cintura", "Cadera", ident="segundo")
    assert _problema(archivo, segundo, antes=[NIVEL]) == YA_EXISTE.format("Nivel")
    d = _ok(_describir(archivo, [NIVEL, segundo]))
    assert d["status"]["id-Nivel"]["available"] == [HOJA]
    assert [c["inferred_type"] for c in d["sheets"][HOJA]] == ["categorical"]


def test_un_indicador_que_no_vale_no_estorba_a_los_demas(archivo):
    malo = _umbral("Malo", "Glicemia", [126, 100], ["a", "b", "c"])
    d = _ok(_consulta(archivo, [malo, NIVEL], x="Nivel"))
    assert _por_etiqueta(d) == {"Normal": 11, "Elevada": 10, "Alta": 11, "Muy alta": 12}


def test_consultar_con_un_indicador_no_disponible_responde_400_y_no_500(archivo):
    malo = _umbral("Malo", "Glicemia", [126, 100], ["a", "b", "c"])
    for consulta in (dict(x="Malo"), dict(x="Grupo", series="Malo"), dict(x="Grupo", y="Malo", agg="mean")):
        r = _consulta(archivo, [malo], **consulta)
        assert r.status_code == 400
        assert r.json()["detail"] == "Columna no válida."
    r = _consulta(archivo, [malo], x="Grupo", filters=[{"col": "Malo", "op": "in", "values": ["a"]}])
    assert r.status_code == 400
    assert r.json()["detail"] == "Filtro sobre una columna no válida."


def test_usar_un_indicador_que_no_se_envio_responde_400(archivo):
    r = _consulta(archivo, [], x="Nivel")
    assert r.status_code == 400
    assert r.json()["detail"] == "Columna no válida."


@pytest.mark.parametrize("cambio", [
    {"type": "formula"}, {"b_scale": 0}, {"b_scale": -1}, {"power": 3}, {"mode": "ninguna"},
    {"cuts": ["mucho"]}, {"cuts": list(range(9))}, {"conditions": [{"source": "Cintura", "op": "=", "value": 1}]},
])
def test_un_pedido_con_campos_fuera_de_lo_permitido_se_rechaza_sin_error_interno(archivo, cambio):
    definicion = {**NIVEL, "a": "Cintura", "b": "Cadera", **cambio}
    assert _describir(archivo, [definicion]).status_code == 422
    assert _consulta(archivo, [definicion], x="Grupo").status_code == 422


# --------------------------------------------------------------------------- #
# 13 · Lo que ya funcionaba sigue igual
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("consulta", [
    dict(x="Grupo"),
    dict(x="Grupo", series="Turno"),
    dict(x="Turno", y="Glicemia", agg="mean"),
    dict(x="Cintura", y="Peso (kg)", agg="median", filters=[{"col": "Grupo", "op": "in", "values": ["Alfa", "Beta"]}]),
    dict(x="Grupo", chart="donut", pct=True),
])
def test_una_consulta_que_no_usa_indicadores_responde_igual_con_o_sin_ellos(archivo, consulta):
    sin_campo = _ok(_consulta(archivo, None, **consulta))
    assert _ok(_consulta(archivo, [], **consulta)) == sin_campo
    assert _ok(_consulta(archivo, [NIVEL, INDICE, TRAMO], **consulta)) == sin_campo
    # tampoco la cambia un indicador que no se puede calcular
    assert _ok(_consulta(archivo, [_umbral("Malo", "No existe", [1], ["a", "b"])], **consulta)) == sin_campo


def test_con_hojas_unidas_una_consulta_que_no_usa_indicadores_responde_igual(tres_hojas):
    cuerpo = {"file_id": tres_hojas, "sheet_name": "Norte", "sheets": HOJAS, "variables": VARIABLES, "x": "Hoja"}
    sin_campo = _ok(client.post("/api/excel/query", json=cuerpo))
    assert _ok(client.post("/api/excel/query", json={**cuerpo, "indicators": []})) == sin_campo
    assert _ok(client.post("/api/excel/query", json={**cuerpo, "indicators": [NIVEL, CONTORNO]})) == sin_campo
    assert _por_etiqueta(sin_campo) == {"Norte": 30, "Sur": 33, "Centro": 27}


def test_sin_indicadores_la_descripcion_responde_vacia(archivo):
    assert _ok(_describir(archivo, [])) == {"sheets": {HOJA: []}, "union": [], "status": {}}


# --------------------------------------------------------------------------- #
# 14 · Comparación entre archivos
# --------------------------------------------------------------------------- #
OTRAS_FILAS = _filas(36, 3)
OTROS_TITULOS = {"Categoría": "grupo", "Azúcar en sangre": "glicemia", "Masa (kg)": "peso", "Estatura (m)": "talla_m"}
NIVEL_OTRO_TITULO = _umbral("Nivel", "Azúcar en sangre", CORTES_NIVEL, NOMBRES_NIVEL)


@pytest.fixture(scope="module")
def otro_archivo() -> str:
    carga = _subir(_libro({"Datos": (OTROS_TITULOS, OTRAS_FILAS)}), "otro.xlsx")
    assert carga["hidden_columns"] == 0
    assert _tipos(carga, "Datos") == {"Categoría": "categorical", "Azúcar en sangre": "numeric",
                                      "Masa (kg)": "numeric", "Estatura (m)": "numeric"}
    return carga["file_id"]


def _fuente(ident: str, file_id: str, etiqueta: str, hoja: str, x: str, indicadores: list[dict], y: str = "") -> dict:
    return {"id": ident, "file_id": file_id, "label": etiqueta, "sheets": [hoja], "x": {hoja: x},
            "y": {hoja: y} if y else {}, "indicators": indicadores}


def _comparar(medida: str, fuentes: list[dict]):
    return client.post("/api/excel/compare", json={"measure": medida, "sources": fuentes})


def _valores(respuesta: dict, ident: str) -> dict:
    serie = next(s for s in respuesta["series"] if s["id"] == ident)
    return dict(zip(respuesta["labels"], serie["values"]))


def _no_comparable(r) -> dict:
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["comparable"] is False
    assert isinstance(d["reason"], str) and d["reason"].strip()
    assert isinstance(d["fix"], str) and d["fix"].strip()
    assert "series" not in d
    return d


def _niveles(filas: list[dict]) -> dict:
    return _cuenta(_tramo(f["glicemia"], CORTES_NIVEL, NOMBRES_NIVEL) for f in filas)


def test_comparar_el_mismo_indicador_en_dos_archivos_con_titulos_distintos(archivo, otro_archivo):
    d = _ok(_comparar("count", [
        _fuente("a", archivo, "Primero", HOJA, "Nivel", [NIVEL]),
        _fuente("b", otro_archivo, "Segundo", "Datos", "Nivel", [NIVEL_OTRO_TITULO]),
    ]))
    assert d["comparable"] is True
    assert set(d["labels"]) == set(NOMBRES_NIVEL)
    assert _valores(d, "a") == _niveles(FILAS)
    assert _valores(d, "b") == _niveles(OTRAS_FILAS)
    assert d["suppressed"] == 0
    totales = {s["id"]: s["total"] for s in d["series"]}
    assert totales == {"a": sum(_niveles(FILAS).values()), "b": sum(_niveles(OTRAS_FILAS).values())}


def test_en_la_comparacion_los_grupos_del_indicador_salen_en_el_orden_definido(archivo, otro_archivo):
    d = _ok(_comparar("count", [
        _fuente("a", archivo, "Primero", HOJA, "Nivel", [NIVEL]),
        _fuente("b", otro_archivo, "Segundo", "Datos", "Nivel", [NIVEL_OTRO_TITULO]),
    ]))
    assert d["labels"] == NOMBRES_NIVEL


def test_comparar_el_mismo_indicador_aunque_se_llame_distinto_en_cada_analisis(archivo, otro_archivo):
    otro_nombre = {**NIVEL_OTRO_TITULO, "name": "Clasificación", "id": "otro-id"}
    d = _ok(_comparar("pct", [
        _fuente("a", archivo, "Primero", HOJA, "Nivel", [NIVEL]),
        _fuente("b", otro_archivo, "Segundo", "Datos", "Clasificación", [otro_nombre]),
    ]))
    assert d["comparable"] is True
    conteos, total = _niveles(OTRAS_FILAS), sum(_niveles(OTRAS_FILAS).values())
    assert _valores(d, "b") == {n: pytest.approx(conteos[n] / total * 100, abs=0.06) for n in NOMBRES_NIVEL}


def test_comparar_con_otro_corte_no_es_comparable_y_explica_el_motivo(archivo, otro_archivo):
    otro_corte = _umbral("Nivel", "Azúcar en sangre", [100, 126, 141], NOMBRES_NIVEL)
    d = _no_comparable(_comparar("count", [
        _fuente("a", archivo, "Primero", HOJA, "Nivel", [NIVEL]),
        _fuente("b", otro_archivo, "Segundo", "Datos", "Nivel", [otro_corte]),
    ]))
    assert d["reason"] == (
        "El indicador a comparar no está definido igual en todas las fuentes: «Nivel» (hoja «Mediciones» de «Primero») "
        "y «Nivel» (hoja «Datos» de «Segundo») usan cortes, grupos o fórmulas distintos.")
    assert "misma regla" in d["fix"]


def test_comparar_con_otros_nombres_de_grupo_no_es_comparable(archivo, otro_archivo):
    otros_nombres = _umbral("Nivel", "Azúcar en sangre", CORTES_NIVEL, ["Normal", "Elevada", "Alta", "Crítica"])
    d = _no_comparable(_comparar("count", [
        _fuente("a", archivo, "Primero", HOJA, "Nivel", [NIVEL]),
        _fuente("b", otro_archivo, "Segundo", "Datos", "Nivel", [otros_nombres]),
    ]))
    assert d["reason"].startswith("El indicador a comparar no está definido igual en todas las fuentes")
    assert "usan cortes, grupos o fórmulas distintos" in d["reason"]


def test_comparar_con_y_sin_grupo_para_los_sin_dato_no_es_comparable(archivo, otro_archivo):
    con_grupo = {**NIVEL_OTRO_TITULO, "missing_label": "Sin toma"}
    d = _no_comparable(_comparar("count", [
        _fuente("a", archivo, "Primero", HOJA, "Nivel", [NIVEL]),
        _fuente("b", otro_archivo, "Segundo", "Datos", "Nivel", [con_grupo]),
    ]))
    assert d["reason"].startswith("El indicador a comparar no está definido igual en todas las fuentes")


def test_comparar_un_indicador_con_una_columna_normal_no_es_comparable(archivo, otro_archivo):
    d = _no_comparable(_comparar("count", [
        _fuente("a", archivo, "Primero", HOJA, "Nivel", [NIVEL]),
        _fuente("b", otro_archivo, "Segundo", "Datos", "Categoría", []),
    ]))
    assert d["reason"] == (
        "El indicador a comparar no está definido igual en todas las fuentes: «Categoría» (hoja «Datos» de «Segundo») "
        "es una columna del archivo y «Nivel» (hoja «Mediciones» de «Primero») es un indicador.")


def test_comparar_el_promedio_de_una_razon_definida_igual_en_los_dos_archivos(archivo, otro_archivo):
    indice_otro = _razon_def("Índice", "Masa (kg)", "Estatura (m)", potencia=2)
    d = _ok(_comparar("mean", [
        _fuente("a", archivo, "Primero", HOJA, "Grupo", [INDICE], y="Índice"),
        _fuente("b", otro_archivo, "Segundo", "Datos", "Categoría", [indice_otro], y="Índice"),
    ]))
    assert d["comparable"] is True
    for ident, filas in (("a", FILAS), ("b", OTRAS_FILAS)):
        grupos: dict[str, list[float]] = {}
        for f in filas:
            valor = _razon(f, "peso", "talla_m", 2)
            if valor is not None:
                grupos.setdefault(f["grupo"], []).append(valor)
        assert _valores(d, ident) == _promedios(grupos)
    assert d["y_non_numeric"] == 4      # dos textos de peso en cada archivo


def test_comparar_razones_con_formula_distinta_no_es_comparable(archivo, otro_archivo):
    sin_cuadrado = _razon_def("Índice", "Masa (kg)", "Estatura (m)", potencia=1)
    d = _no_comparable(_comparar("mean", [
        _fuente("a", archivo, "Primero", HOJA, "Grupo", [INDICE], y="Índice"),
        _fuente("b", otro_archivo, "Segundo", "Datos", "Categoría", [sin_cuadrado], y="Índice"),
    ]))
    assert d["reason"].startswith("El indicador a medir no está definido igual en todas las fuentes")


def test_comparar_con_un_indicador_que_no_vale_responde_400_y_no_500(archivo, otro_archivo):
    malo = _umbral("Nivel", "Azúcar en sangre", [126, 100], ["a", "b", "c"])
    r = _comparar("count", [
        _fuente("a", archivo, "Primero", HOJA, "Nivel", [NIVEL]),
        _fuente("b", otro_archivo, "Segundo", "Datos", "Nivel", [malo]),
    ])
    assert r.status_code == 400
    assert r.json()["detail"] == (
        "La columna «Nivel» (variable a comparar) no existe en la hoja «Datos» de «Segundo» o no se puede graficar.")


def test_las_fuentes_de_la_comparacion_listan_los_indicadores_con_la_huella_de_su_regla(archivo, otro_archivo):
    def fuentes(segundo: list[dict]):
        r = client.post("/api/excel/compare/sources", json={"sources": [
            {"id": "a", "file_id": archivo, "sheets": [{"sheet_name": HOJA, "columns": None}], "indicators": [NIVEL, INDICE]},
            {"id": "b", "file_id": otro_archivo, "sheets": [{"sheet_name": "Datos", "columns": None}], "indicators": segundo},
        ]})
        return {s["id"]: {c["name"]: c for c in s["sheets"][0]["columns"]} for s in _ok(r)["sources"]}

    igual = fuentes([NIVEL_OTRO_TITULO])
    assert igual["a"]["Nivel"]["kind"] == "cat" and igual["a"]["Índice"]["kind"] == "num"
    assert igual["a"]["Nivel"]["non_numeric"] == 2
    # misma regla con otra columna de origen: misma huella
    assert isinstance(igual["a"]["Nivel"]["indicator"], str) and igual["a"]["Nivel"]["indicator"]
    assert igual["a"]["Nivel"]["indicator"] == igual["b"]["Nivel"]["indicator"]
    assert igual["a"]["Nivel"]["indicator"] != igual["a"]["Índice"]["indicator"]
    # las columnas del archivo no llevan huella y la huella no nombra columnas
    assert "indicator" not in igual["a"]["Glicemia"] and "indicator" not in igual["b"]["Categoría"]
    assert "Glicemia" not in igual["a"]["Nivel"]["indicator"]
    # otro corte u otros nombres: otra huella
    otro_corte = fuentes([_umbral("Nivel", "Azúcar en sangre", [100, 126, 141], NOMBRES_NIVEL)])
    assert otro_corte["b"]["Nivel"]["indicator"] != igual["a"]["Nivel"]["indicator"]
    otros_nombres = fuentes([_umbral("Nivel", "Azúcar en sangre", CORTES_NIVEL, ["N", "E", "A", "M"])])
    assert otros_nombres["b"]["Nivel"]["indicator"] != igual["a"]["Nivel"]["indicator"]
    # un indicador que no se puede calcular en esa hoja no aparece
    assert "Nivel" not in fuentes([NIVEL])["b"]


# --------------------------------------------------------------------------- #
# 15 · Sesión expirada
# --------------------------------------------------------------------------- #
def test_indicadores_con_la_sesion_expirada_responde_404_con_el_mensaje_estandar():
    r = _describir("sesion-que-no-existe", [NIVEL])
    assert r.status_code == 404
    assert r.json()["detail"] == SESION_EXPIRADA


def test_consultar_un_indicador_con_la_sesion_expirada_responde_404():
    r = _consulta("sesion-que-no-existe", [NIVEL], x="Nivel")
    assert r.status_code == 404
    assert r.json()["detail"] == SESION_EXPIRADA


# --------------------------------------------------------------------------- #
# 16 · Privacidad
# --------------------------------------------------------------------------- #
CAMPOS_PERMITIDOS = {
    "id", "name", "sheet", "inferred_type", "non_null_count", "null_count", "excluded_non_numeric_count",
    "fill_rate", "unique_count", "chartable", "values", "min", "max", "note", "indicator", "sources",
}


def test_la_descripcion_de_indicadores_no_contiene_valores_de_celdas(archivo):
    por_grupo = _umbral("Contorno", "Cintura", [], ["Dentro", "Fuera"], by={
        "column": "Grupo", "cases": [{"values": ["Alfa"], "cuts": [90]}, {"values": ["Beta", "Gama"], "cuts": [85]}]})
    presion = _combinar("Presión", CONDICIONES, "any", ["Cumple", "No cumple"], missing_label="Sin toma")
    d = _ok(_describir(archivo, [NIVEL, por_grupo, presion, INDICE, TRAMO]))
    assert set(d) == {"sheets", "union", "status"}
    columnas = d["sheets"][HOJA]
    assert [c["name"] for c in columnas] == ["Nivel", "Contorno", "Presión", "Índice", "Tramo"]
    for c in columnas:
        assert set(c) == CAMPOS_PERMITIDOS
        assert c["indicator"] is True
        assert set(c["sources"]) <= set(TITULOS)
        # los grupos son solo los nombres que escribió el usuario
        if c["inferred_type"] == "categorical":
            assert (c["min"], c["max"]) == (None, None)
    assert _meta(d, "Nivel")["values"] == NOMBRES_NIVEL
    assert _meta(d, "Contorno")["values"] == ["Dentro", "Fuera"]
    assert _meta(d, "Presión")["values"] == ["Cumple", "No cumple", "Sin toma"]
    for estado in d["status"].values():
        assert set(estado) <= {"name", "available", "problems", "zero_division", "zero_division_by_place"}
    # ni textos de celdas ni categorías de las columnas del archivo
    texto = json.dumps(d, ensure_ascii=False)
    for valor in GRUPOS + TURNOS + ["no se tomó", "pendiente", "sin balanza"]:
        assert valor not in texto
    # de los indicadores de grupos no sale ningún número de las celdas (139.9 está en «Glicemia»)
    solo_grupos = json.dumps(_ok(_describir(archivo, [NIVEL, por_grupo, presion])), ensure_ascii=False)
    for numero in ("139.9", "140.1", "125.9", "84.9", "89.9"):
        assert numero not in solo_grupos


def test_el_mensaje_de_un_indicador_que_no_vale_no_contiene_valores_de_celdas(archivo):
    d = _ok(_describir(archivo, [_umbral("Nuevo", "Turno", [1], ["a", "b"]), _razon_def("Otro", "Grupo", "Cadera")]))
    texto = json.dumps(d, ensure_ascii=False)
    for valor in GRUPOS + TURNOS + ["no se tomó", "pendiente", "sin balanza"]:
        assert valor not in texto


def test_la_division_entre_cero_se_informa_por_lugar_sin_contar_dos_veces_la_union():
    """Pedidas a la vez las hojas y su unión, cada lugar informa sus propias filas con cero en el divisor."""
    filas = lambda ceros: [{"g": "AB"[i % 2], "a": 50 + (i * 7) % 13, "b": 0 if i < ceros else 3 + (i * 5) % 4} for i in range(14)]
    carga = _subir(_libro({
        "Uno": ({"Grupo": "g", "Medida A": "a", "Medida B": "b"}, filas(1)),
        "Dos": ({"Grupo": "g", "Medida A": "a", "Medida B": "b"}, filas(2)),
    }))
    assert carga["hidden_columns"] == 0
    razon = {"id": "r1", "name": "A entre B", "type": "ratio", "a": "Medida A", "b": "Medida B", "power": 1, "b_scale": 1}
    variables = [{"name": n, "columns": {"Uno": n, "Dos": n}} for n in ("Medida A", "Medida B")]
    d = _ok(_describir(carga["file_id"], [razon], hojas=["Uno", "Dos"], unidas=["Uno", "Dos"], variables=variables))
    estado = d["status"]["r1"]
    assert estado["available"] == ["Uno", "Dos", ""]
    assert estado["zero_division_by_place"] == {"Uno": 1, "Dos": 2, "": 3}
