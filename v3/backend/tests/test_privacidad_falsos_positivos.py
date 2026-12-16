"""v6 · Filtro de datos personales: falsos positivos corregidos y protección intacta.

Todos los datos son sintéticos (inventados por código). Cada prueba cubre un
criterio: qué deja de ocultarse sin ser personal y qué debe seguir oculto.

Solo se usan funciones que ya existían antes de la v6, para que estas pruebas
describan el COMPORTAMIENTO del filtro y no la forma de llamarlo. La lista de
columnas ocultas que ve el usuario se prueba en test_columnas_ocultas.py.
"""
import pytest

from app.services import privacy
from app.services.data_cleaner import DataCleaner

NOMBRES = ["Ana", "Luis", "Carmen", "Pedro", "Sofia", "Diego", "Laura", "Mateo", "Paula", "Jorge"]
APELLIDOS = ["Torres", "Paredes", "Viteri", "Salazar", "Cevallos", "Andrade", "Mora", "Benitez"]


def _edades(n: int) -> list[int]:
    """Edades que se repiten (una numeración 1, 2, 3... se ocultaría como número de registro)."""
    return [25 + (i * 7) % 9 for i in range(n)]


def _cedula(i: int) -> str:
    """Cédula sintética válida (provincia 17 + dígito verificador módulo 10)."""
    base = f"17{(1000000 + i * 7919) % 10000000:07d}"
    total = 0
    for pos, ch in enumerate(base):
        n = int(ch) * (2 if pos % 2 == 0 else 1)
        total += n - 9 if n > 9 else n
    return base + str((10 - total % 10) % 10)


def _filtrar(columnas: dict[str, list]):
    """Pasa columnas sintéticas por el perfilado y el filtro, como hace la carga."""
    nombres = list(columnas)
    n = len(next(iter(columnas.values())))
    rows = [{c: columnas[c][i] for c in nombres} for i in range(n)]
    order, meta, cleaned = DataCleaner().profile_sheet("Hoja", nombres, set(), rows)
    visibles, meta_v, limpio, ocultas = privacy.filter_sensitive_columns(order, meta, cleaned, rows)
    return {"visibles": visibles, "meta": meta_v, "valores": limpio, "ocultas": ocultas}


# --------------------------------------------------------------------------- #
# Falsos positivos corregidos
# --------------------------------------------------------------------------- #
def test_medida_con_muchos_decimales_no_es_un_identificador():
    """Una razón calculada (24.221453287) no es un número largo ni una cédula."""
    r = _filtrar({
        "Grupo": ["A", "B"] * 10,
        "Indice calculado": [18.5 + i * 0.731234567891 for i in range(20)],
        "Razon": [0.75 + i * 0.0123456789 for i in range(20)],
    })
    assert r["ocultas"] == 0
    assert r["meta"]["Indice calculado"]["inferred_type"] == "numeric"
    assert r["meta"]["Razon"]["inferred_type"] == "numeric"


def test_decimal_escrito_como_texto_tampoco_se_oculta():
    r = _filtrar({
        "Grupo": ["A", "B"] * 10,
        "Medida": [f"{20 + i},{1234567 + i}" for i in range(20)],
    })
    assert "Medida" in r["visibles"]


@pytest.mark.parametrize("medida", ["24.221453287", "0,8712345678", "1234567.891"])
def test_un_decimal_no_tiene_forma_de_identificador(medida):
    assert not privacy.looks_like_identifier(medida)


@pytest.mark.parametrize("identificador", ["1712345678", "1712345678.0", "099-123-4567", "17.123.456-7"])
def test_un_entero_largo_sigue_teniendo_forma_de_identificador(identificador):
    assert privacy.looks_like_identifier(identificador)


def test_ubicacion_de_pocos_lugares_se_puede_agrupar():
    """Lugares que se repiten no son personas aunque contengan un nombre de pila."""
    lugares = ["San Rafael", "Santa Rosa", "Centro Norte", "La Merced"]
    r = _filtrar({
        "Ubicación": [lugares[i % 4] for i in range(40)],
        "Edad": _edades(40),
    })
    assert "Ubicación" in r["visibles"]
    # (el perfilado deja las categorías como "San rafael"; se compara sin mayúsculas)
    assert {v.casefold() for v in r["meta"]["Ubicación"]["values"]} == {v.casefold() for v in lugares}
    assert "Otros" not in r["valores"]["Ubicación"]
    assert not privacy.sensitive_by_name("Ubicación")


def test_texto_largo_no_se_oculta_por_ser_largo():
    frases = [
        f"Paciente refiere antecedente número {i} con tratamiento habitual y control cada seis meses"
        for i in range(15)
    ]
    r = _filtrar({"Antecedentes": frases, "Grupo": ["A", "B", "C"] * 5})
    assert "Antecedentes" in r["visibles"]


def test_respuestas_cortas_muy_variadas_no_se_ocultan():
    """Casi un valor distinto por fila no basta: no tienen forma de dato personal."""
    respuestas = [f"hace {i + 1} horas" if i % 2 else f"{i * 10 + 15} min" for i in range(30)]
    r = _filtrar({"Tiempo desde la comida": respuestas, "Grupo": ["A", "B", "C"] * 10})
    assert "Tiempo desde la comida" in r["visibles"]


def test_frases_de_varias_palabras_que_se_repiten_no_son_nombres():
    frases = ["Presion alta", "Azucar alta", "Sin novedad", "Dolor lumbar", "Vision borrosa",
              "Presion baja", "Dolor articular", "Alergia estacional", "Control anual"]
    valores = [frases[i % 9] for i in range(17)]      # 9 distintos en 17 filas
    r = _filtrar({"Motivo": valores, "Edad": _edades(17)})
    assert "Motivo" in r["visibles"]


def test_misma_columna_se_trata_igual_con_contenido_distinto():
    """Consistencia entre hojas: corta en una, larga y variada en otra; visible en ambas."""
    hoja_corta = _filtrar({"Antecedentes": ["Ninguno", "Alergia", "Asma"] * 6, "Edad": _edades(18)})
    hoja_larga = _filtrar({
        "Antecedentes": [f"Refiere molestia {i} desde hace varios meses, en control con especialista" for i in range(18)],
        "Edad": _edades(18),
    })
    assert "Antecedentes" in hoja_corta["visibles"]
    assert "Antecedentes" in hoja_larga["visibles"]


# --------------------------------------------------------------------------- #
# Lo que debe seguir oculto exactamente igual
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("titulo", [
    "NOMBRES", "APELLIDOS", "Nombres y Apellidos del paciente", "CÉDULA", "CI", "Número de cédula",
    "FECHA DE NACIMIENTO", "Teléfono", "Celular", "Correo", "Email", "Dirección", "Domicilio", "Barrio",
    "Coordenadas", "Médico responsable", "Código", "Historia clínica", "Observaciones",
])
def test_titulos_de_identidad_o_contacto_siguen_ocultos(titulo):
    assert privacy.sensitive_by_name(titulo)
    r = _filtrar({titulo: [f"valor {i % 3}" for i in range(12)], "Edad": _edades(12)})
    assert titulo not in r["visibles"] and r["ocultas"] == 1


def test_cedulas_se_ocultan_por_contenido_aunque_el_titulo_no_lo_diga():
    como_texto = _filtrar({"Dato A": [_cedula(i) for i in range(20)], "Edad": _edades(20)})
    como_numero = _filtrar({"Dato A": [float(_cedula(i)) for i in range(20)], "Edad": _edades(20)})
    assert "Dato A" not in como_texto["visibles"]
    assert "Dato A" not in como_numero["visibles"]


def test_telefonos_y_correos_se_ocultan_por_contenido():
    r = _filtrar({
        "Dato B": [f"09{80000000 + i * 1237:08d}" for i in range(20)],
        "Dato C": [f"persona{i}@ejemplo.org" for i in range(20)],
        "Edad": _edades(20),
    })
    assert r["visibles"] == ["Edad"] and r["ocultas"] == 2


def test_nombres_de_personas_se_ocultan_aunque_el_titulo_no_lo_diga():
    personas = [f"{NOMBRES[i % 10]} {APELLIDOS[i % 8]} {APELLIDOS[(i + 3) % 8]}" for i in range(24)]
    r = _filtrar({"Atendido": personas, "Edad": _edades(24)})
    assert "Atendido" not in r["visibles"]


def test_apellidos_casi_unicos_se_ocultan_aunque_el_titulo_no_lo_diga():
    apellidos = [f"{APELLIDOS[i % 8]} {APELLIDOS[(i * 3 + 1) % 8]}{'' if i < 8 else 'z'}" for i in range(16)]
    assert len(set(apellidos)) / len(apellidos) >= 0.8   # casi un valor distinto por fila
    r = _filtrar({"Dato D": apellidos, "Edad": _edades(16)})
    assert "Dato D" not in r["visibles"]


def test_categoria_poco_frecuente_con_forma_de_nombre_va_a_otros():
    """En una columna de muchos valores distintos, un nombre suelto no se muestra."""
    valores = [f"Grupo {i}" for i in range(9)] * 2 + ["Maria Lopez", "Grupo 0"]
    r = _filtrar({"Equipo": valores, "Edad": _edades(20)})
    assert "Equipo" in r["visibles"]
    assert "maria lopez" not in {v.casefold() for v in r["meta"]["Equipo"]["values"]}
    assert "Otros" in r["valores"]["Equipo"]
