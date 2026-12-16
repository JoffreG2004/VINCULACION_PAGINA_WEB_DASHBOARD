"""
Privacidad: detección de columnas con datos personales.

Una columna se oculta POR DEFECTO cuando su TÍTULO o su CONTENIDO corresponden a
la identidad o al contacto de una persona (nombres, cédula, teléfono, correo,
dirección...). Mientras está oculta, sus datos no se envían al navegador: solo
se informa cuántas se ocultaron y el título de cada una con el motivo en
lenguaje simple (ver `filter_sensitive_columns`). El usuario puede habilitar
de forma explícita cualquier columna oculta; las que identifican o permiten
contactar a una persona piden una confirmación reforzada (ver
`NORMAL_LEVEL_REASONS` y `services/hidden_columns.py`).
(Portado de la v2 del prototipo; criterios afinados en la v6.)
"""
from __future__ import annotations

import re
import unicodedata
from datetime import datetime

import pandas as pd

_CTRL = re.compile(r"[\x00-\x1f\x7f-\x9f​-‏‪-‮⁦-⁩]")


def clean_text(value, max_len: int = 60) -> str:
    """Texto seguro para mostrar: sin caracteres de control, sin fórmulas, acotado."""
    s = _CTRL.sub("", str(value)).strip()
    s = re.sub(r"\s+", " ", s)
    s = s.replace("<", "‹").replace(">", "›")      # defensa extra además de textContent
    if s[:1] in ("=", "+", "-", "@", "\t", "\r"):  # inyección de fórmulas (CSV/Excel)
        s = "'" + s
    if len(s) > max_len:
        s = s[: max_len - 1] + "…"
    return s or "(vacío)"


# Palabras cortas que NO son siglas (se escriben en minúscula)
_SMALL = {"de", "del", "la", "las", "el", "los", "lo", "y", "e", "o", "u", "en", "por", "para",
          "con", "sin", "a", "al", "su", "sus", "no", "si", "sí", "un", "una", "que", "se", "le",
          "mi", "tu", "ya", "ni", "es", "fue", "muy", "mas", "más", "hay", "dia", "día", "año",
          "mes", "uno", "dos", "ver", "ojo", "pie", "sur", "eje", "red", "gen", "tos", "sed"}
# Unidades que van en minúscula
_UNITS = {"kg", "g", "mg", "mcg", "cm", "mm", "m", "km", "ml", "l", "dl", "h", "hr", "hrs", "min",
          "seg", "lb", "lbs", "mmhg", "bpm", "lpm", "kcal", "cc", "ui"}
# Siglas frecuentes (médicas y generales) que siempre van en mayúsculas
_ACRONYMS = {"epoc", "tdah", "vih", "sida", "acv", "irc", "erc", "hta", "dm", "dm1", "dm2", "imc",
             "covid", "tea", "toc", "itu", "ira", "eda", "ecv", "iam", "ivu", "gad", "phq", "sars",
             "ecg", "ekg", "tac", "rmn", "ups", "uce", "ute", "espe", "ucuenca", "utpl", "iess", "msp"}
_LETTERS = re.compile(r"[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ]")


def pretty(value, max_len: int = 60, is_name: bool = False) -> str:
    """Recorta espacios y convierte TEXTO EN MAYÚSCULAS a 'Texto en mayúsculas',
    respetando siglas (IMC, T.A, HTA) y unidades (kg, cm)."""
    s = str(value)
    if is_name:
        s = s.replace("_", " ")
    s = clean_text(s, max_len)
    letters = [c for c in s if c.isalpha()]
    if s.lower() in _SMALL:                            # "NO" -> "No", "SI" -> "Si"
        s = s.lower()
    elif len(letters) > 3 and all(c.isupper() for c in letters):
        out = []
        for tok in s.split(" "):
            core = _LETTERS.sub("", tok)
            low = core.lower()
            if low in _UNITS:
                tok = tok.lower().replace("mmhg", "mmHg")
            elif low in _ACRONYMS:
                pass                                   # sigla conocida: se deja igual
            elif "." in tok.strip(".,;:()") or (core and len(core) <= 3 and low not in _SMALL):
                pass                                   # sigla: se deja igual
            else:
                tok = tok.lower()
            out.append(tok)
        s = " ".join(out)
    # Primera letra en mayúscula
    for i, ch in enumerate(s):
        if ch.isalpha():
            if ch.islower():
                s = s[:i] + ch.upper() + s[i + 1:]
            break
    return s


def norm(s) -> str:
    s = unicodedata.normalize("NFKD", str(s)).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


# --------------------------------------------------------------------------- #
# Detección de datos sensibles
#   Los datos de una columna oculta nunca salen del servidor. Su título sí se
#   informa (salvo que el propio título parezca un dato personal).
# --------------------------------------------------------------------------- #
# Palabras del título de la columna, agrupadas por el motivo que se le explica
# al usuario. Una ubicación genérica (centro, sede, lugar de atención) no
# identifica a una persona; la dirección o el domicilio sí.
SENSITIVE_WORD_GROUPS = {
    "identificacion": {
        "cedula", "ci", "dni", "pasaporte", "ruc", "identificacion", "identidad", "documento",
        "id", "uuid", "matricula", "codigo", "cod", "placa", "expediente", "historia", "hc",
        "nui", "nuip", "curp", "rut", "nss", "ssn", "carnet", "credencial",
    },
    "persona": {
        "nombre", "nombres", "apellido", "apellidos", "name", "names", "surname", "fullname",
        "representante", "tutor", "padre", "madre", "conyuge", "firma", "paciente", "alumno",
        "estudiante", "persona", "medico", "doctor", "dr", "dra", "docente", "profesor",
        "responsable", "encargado", "titular", "propietario", "autor", "evaluador",
        "psicologo", "enfermero", "enfermera", "usuario", "user", "username", "login",
        "contacto", "familiar", "acudiente",
    },
    "contacto": {
        "correo", "email", "mail", "gmail", "telefono", "celular", "movil", "whatsapp", "phone",
        "tlf", "telf", "fono", "direccion", "domicilio", "address", "calle", "barrio", "postal",
        "coordenadas", "latitud", "longitud", "ip",
    },
    "credencial": {"password", "contrasena", "clave", "token", "tarjeta", "cuenta", "iban"},
    "imagen": {"foto", "imagen"},
    "notas": {"observacion", "observaciones", "comentario", "comentarios", "nota_libre"},
}
SENSITIVE_WORDS = set().union(*SENSITIVE_WORD_GROUPS.values())

# Frases del título -> motivo
SENSITIVE_PHRASE_GROUPS = {
    "fecha nacimiento": "nacimiento",
    "fecha de nacimiento": "nacimiento",
    "nacimiento": "nacimiento",
    "numero de documento": "identificacion",
    "nro documento": "identificacion",
    "num documento": "identificacion",
    "nombre completo": "persona",
    "lugar de nacimiento": "nacimiento",
}
SENSITIVE_PHRASES = tuple(SENSITIVE_PHRASE_GROUPS)

# Motivo en lenguaje simple (lo lee un médico, no un programador)
# Cada motivo cabe en una sola línea corta.
HIDDEN_REASON_TEXT = {
    "identificacion": "El título indica un número de identificación.",
    "persona": "El título indica nombres de personas.",
    "contacto": "El título indica datos de contacto o dirección.",
    "credencial": "El título indica claves o datos de cuentas.",
    "imagen": "El título indica fotos de personas.",
    "notas": "El título indica notas escritas a mano.",
    "nacimiento": "El título indica fecha o lugar de nacimiento.",
    "valores_cedula": "Sus valores parecen números de cédula.",
    "valores_ruc": "Sus valores parecen números de RUC.",
    "valores_correo": "Sus valores son correos electrónicos.",
    "valores_telefono": "Sus valores parecen números de teléfono.",
    "valores_numero_largo": "Sus valores son números largos, como códigos.",
    "valores_persona": "Sus valores parecen nombres de personas.",
    "valores_codigo": "Sus valores son códigos de cada registro.",
    "valores_numero_registro": "Tiene un número distinto en cada fila.",
}
UNCLEAR_HEADER = "Columna sin título claro"

# Nivel de una columna oculta, según el motivo por el que se ocultó:
#   "normal"   -> el usuario la habilita con una confirmación simple.
#   "identity" -> identifica o permite contactar a una persona (nombres,
#                 identificaciones, teléfono, correo, dirección, claves):
#                 solo se habilita con confirmación reforzada.
LEVEL_NORMAL = "normal"
LEVEL_IDENTITY = "identity"
NORMAL_LEVEL_REASONS = {
    "notas", "nacimiento", "imagen",
    "valores_numero_largo", "valores_codigo", "valores_numero_registro",
}

# Un nombre de persona es casi único por fila; una categoría o un lugar se
# repiten. Por debajo de esta proporción de valores distintos la columna se
# considera "de pocos valores que se repiten".
LOW_CARDINALITY_RATIO = 0.5
# Proporción de valores distintos a partir de la cual un texto de 2 a 5
# palabras se toma como "Nombre Apellido" (casi un valor distinto por fila).
NEAR_UNIQUE_RATIO = 0.8
# Una categoría que aparece en al menos estas filas no identifica a una persona.
MIN_REPEATED_ROWS = 3

# Nombres de pila frecuentes (para reconocer columnas con nombres de personas
# aunque la columna no se llame "nombre", p. ej. "Responsable": "Dr. Juan Pérez").
FIRST_NAMES = set("""
ana maria jose juan luis carlos jorge pedro pablo miguel angel antonio manuel francisco javier
david daniel diego andres alejandro fernando ricardo roberto eduardo sergio raul oscar mario
marco marcos victor hugo cesar jaime julio rafael ramon alberto alfredo arturo enrique ernesto
felipe gabriel gonzalo gustavo hector ivan joaquin jesus kevin leonardo lucas martin mateo
matias nicolas omar patricio renato rodrigo samuel santiago sebastian simon tomas walter
wilson xavier bryan brian anthony steven christian cristian edison byron fausto galo freddy
josue emilio esteban adrian alan alex alexander bruno camilo dario elias emanuel fabian
franklin geovanny giovanny henry isaac ismael jean jefferson jhon john jonathan jordan
kleber leonel marlon mauricio michael milton nelson orlando paul rene richard ronald
rolando segundo stalin teodoro ulises vicente washington wellington william yandri
sofia valentina camila valeria isabella daniela gabriela andrea paola carolina mariana fernanda
natalia lucia paula sara laura carla monica patricia veronica diana adriana alejandra
alexandra angela beatriz carmen catalina cecilia claudia cristina dayana diana dolores elena
elizabeth emilia erika estefania esther evelyn fatima gloria grace ines irene isabel
jacqueline janeth jenny jessica johanna josefina juana julia karina karla katherine
kimberly leticia lorena lourdes luisa luz magdalena margarita maritza marlene martha mayra
melany mercedes micaela michelle miriam nancy nathaly nelly noemi norma olga pamela
priscila rocio rosa rosario ruth sandra silvia sonia susana tamara tatiana teresa vanessa
victoria viviana ximena yadira yolanda zoila nayeli ashley britany dayanna emely genesis
""".split())

RE_EMAIL = re.compile(r"[^@\s]+@[^@\s]+\.[a-z]{2,}", re.I)
RE_PHONE = re.compile(r"^(\+?593|0)?9\d{8}$|^0[2-7]\d{7}$")
RE_WORDS = re.compile(r"^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ'´.]{2,}(\s+[A-Za-zÁÉÍÓÚÜÑáéíóúüñ'´.]{2,}){1,4}$")
RE_DIGITS = re.compile(r"[\s\-.]")
RE_LONGNUM = re.compile(r"\d{6,}")
RE_DECIMAL = re.compile(r"^[+-]?\d+[.,](\d+)$")
TITLES = {"dr", "dra", "lic", "ing", "msc", "mg", "phd", "sr", "sra", "srta", "psic", "enf", "abg"}


def cedula_valida(d: str) -> bool:
    """Algoritmo módulo 10 de la cédula ecuatoriana."""
    if len(d) != 10 or not d.isdigit() or not (1 <= int(d[:2]) <= 24 or d[:2] == "30"):
        return False
    total = 0
    for i, ch in enumerate(d[:9]):
        n = int(ch) * (2 if i % 2 == 0 else 1)
        total += n - 9 if n > 9 else n
    return (10 - total % 10) % 10 == int(d[9])


def identifier_digits(value) -> str:
    """Dígitos de un valor para compararlo con cédulas, teléfonos o códigos.

    Un valor con parte decimal (24.22, 0,87) es una medida, no un identificador:
    devuelve "" para que ninguna regla de identificación lo tome en cuenta.
    Los enteros guardados como 1712345678.0 sí se evalúan."""
    v = str(value).strip()
    m = RE_DECIMAL.match(v)
    if m:
        if m.group(1).strip("0"):
            return ""
        v = re.split(r"[.,]", v)[0]
    return RE_DIGITS.sub("", v)


def name_reason(col: str) -> str | None:
    """Motivo (clave de HIDDEN_REASON_TEXT) por el que el título es sensible, o None."""
    n = norm(col)
    for phrase, reason in SENSITIVE_PHRASE_GROUPS.items():
        if phrase in n:
            return reason
    toks = set(n.split()) | set(norm(re.sub(r"([a-z])([A-Z])", r"\1 \2", str(col))).split())
    for reason, words in SENSITIVE_WORD_GROUPS.items():
        if toks & words:
            return reason
    return None


def sensitive_by_name(col: str) -> bool:
    return name_reason(col) is not None


def looks_like_person(value: str) -> bool:
    toks = [t for t in norm(value).split() if t not in TITLES]
    if not toks:
        return False
    if len(toks) == 1:
        return toks[0] in FIRST_NAMES
    return toks[0] in FIRST_NAMES or (len(toks) >= 2 and toks[1] in FIRST_NAMES and len(toks) <= 4)


def looks_like_identifier(value: str) -> bool:
    v = str(value).strip()
    d = identifier_digits(v)
    return bool(RE_EMAIL.search(v)) or bool(RE_LONGNUM.search(d)) or bool(RE_PHONE.match(d))


def content_reason(s: pd.Series) -> str | None:
    """Motivo (clave de HIDDEN_REASON_TEXT) por el que el contenido es de identidad
    o contacto de una persona, o None si no lo es.

    Que una columna tenga texto largo o muchos valores distintos NO es motivo
    para ocultarla: solo cuenta que sus valores tengan forma de dato personal."""
    vals = s.dropna()
    if vals.empty:
        return None
    # Fechas (de ingreso, aplicación...) no identifican por sí solas; la fecha de
    # nacimiento ya se oculta por el nombre de la columna.
    if pd.api.types.is_datetime64_any_dtype(s) or \
            vals.head(50).map(lambda x: isinstance(x, (datetime, pd.Timestamp))).mean() >= 0.9 or \
            vals.astype(str).head(200).str.match(r"^\d{1,4}[-/]\d{1,2}[-/]\d{1,4}([ T]\d{1,2}:\d{2}(:\d{2})?)?$").mean() >= 0.9:
        return None
    sample = vals.sample(min(len(vals), 400), random_state=0) if len(vals) > 400 else vals
    txt = sample.astype(str).str.strip()
    n = len(txt)
    uniq_ratio = vals.astype(str).nunique() / max(len(vals), 1)
    digits = txt.map(identifier_digits)

    if digits.map(lambda d: (len(d) == 10 and cedula_valida(d)) or (len(d) == 9 and cedula_valida("0" + d))).mean() >= 0.3:
        return "valores_cedula"
    if digits.map(lambda d: len(d) == 13 and d.isdigit()).mean() >= 0.3:
        return "valores_ruc"
    if txt.map(lambda x: bool(RE_EMAIL.search(x))).mean() >= 0.2:
        return "valores_correo"
    if digits.map(lambda d: bool(RE_PHONE.match(d)) or bool(RE_PHONE.match("0" + d))).mean() >= 0.3:
        return "valores_telefono"
    if digits.map(lambda d: d.isdigit() and len(d) >= 7).mean() >= 0.3:
        return "valores_numero_largo"             # códigos, cuentas

    if not pd.api.types.is_numeric_dtype(s):
        # Pocos valores que se repiten en muchas filas son categorías o lugares,
        # no personas, aunque alguno coincida con un nombre de pila.
        if uniq_ratio >= LOW_CARDINALITY_RATIO and txt.map(looks_like_person).mean() >= 0.3:
            return "valores_persona"
        if txt.map(lambda x: bool(RE_WORDS.match(x))).mean() >= 0.6 and uniq_ratio >= NEAR_UNIQUE_RATIO:
            return "valores_persona"              # "Nombre Apellido": casi un valor distinto por fila
        if txt.str.match(r"^[A-Za-z]{0,4}[-_ ]?\d{3,}$").mean() >= 0.5:
            return "valores_codigo"               # códigos tipo "EST-00123"
    else:
        num = pd.to_numeric(vals, errors="coerce").dropna()
        if len(num) > 10 and uniq_ratio >= 0.95 and (num % 1 == 0).all():
            srt = num.sort_values()
            if (srt.diff().dropna() == 1).mean() >= 0.8 or srt.abs().median() >= 1000:
                return "valores_numero_registro"  # entero distinto por fila = ID
    return None


def sensitive_by_content(s: pd.Series) -> bool:
    return content_reason(s) is not None


def safe_hidden_header(col, position: int) -> str:
    """Título de una columna oculta que sí puede mostrarse al usuario.

    Si la fila de encabezados se detectó mal, el "título" puede ser el dato de
    una persona (un nombre, una cédula, un teléfono, un correo). En ese caso no
    se envía el texto: solo la posición de la columna."""
    text = str(col)
    if looks_like_identifier(text) or looks_like_person(text):
        return f"{UNCLEAR_HEADER} (posición {position})"
    return clean_text(text, 80)



# --------------------------------------------------------------------------- #
# Integración con el flujo de Enrique (mínima): quitar columnas sensibles
# --------------------------------------------------------------------------- #
def finish_visible_column(meta: dict, values: list) -> tuple[dict, list]:
    """Deja una columna lista para mostrarse: categorías con forma de dato
    personal agrupadas en "Otros", valores para filtros y rangos. Es el mismo
    cierre para una columna visible desde la carga y para una habilitada después."""
    meta = dict(meta)
    if meta.get("inferred_type") == "categorical":
        # Una categoría que parezca identificación se manda a "Otros". Una que
        # parezca nombre de persona también, salvo que la columna sea de pocos
        # valores que se repiten y esa categoría aparezca en varias filas: ahí
        # es un lugar o un grupo (p. ej. un centro), no una persona.
        counts = pd.Series([v for v in values if v is not None], dtype=object).value_counts()
        low_cardinality = len(counts) / max(int(counts.sum()), 1) < LOW_CARDINALITY_RATIO

        def _is_personal_category(v) -> bool:
            if looks_like_identifier(str(v)):
                return True
            if not looks_like_person(str(v)):
                return False
            return not (low_cardinality and counts.get(v, 0) >= MIN_REPEATED_ROWS)

        values = [None if v is None else ("Otros" if _is_personal_category(v) else v) for v in values]
        vc = pd.Series([v for v in values if v is not None], dtype=object).value_counts()
        vals = sorted([str(v) for v in vc.index[:300] if v != "Otros"], key=str.casefold)
        if "Otros" in vc.index:
            vals.append("Otros")
        meta["values"] = vals
    elif meta.get("inferred_type") == "numeric":
        num = pd.to_numeric(pd.Series(values, dtype=object), errors="coerce").dropna()
        if len(num):
            meta["min"], meta["max"] = float(num.min()), float(num.max())
    elif meta.get("inferred_type") == "date":
        dt = pd.to_datetime(pd.Series(values, dtype=object), errors="coerce").dropna()
        if len(dt):
            meta["min"], meta["max"] = dt.min().strftime("%Y-%m-%d"), dt.max().strftime("%Y-%m-%d")
    return meta, values


def filter_sensitive_columns(cols_order, cols_meta, cleaned_cols, rows, hidden_details=None):
    """Quita columnas con nombres/identificaciones/contactos. No renombra ni cambia nada más.
    Devuelve (orden, meta, valores_limpios, cantidad_ocultas).

    Si se pasa la lista `hidden_details`, se le agrega por cada columna oculta
    {"name": título que puede mostrarse, "reason": motivo en lenguaje simple}
    y, solo para uso interno del servidor, "column" (título real), "derived"
    (columnas calculadas a partir de ella, que quedan fuera con ella) y
    "level" (qué confirmación necesita para habilitarse).
    Nunca se agregan valores de las celdas."""
    hidden_bases: set[str] = set()
    detail_by_column: dict[str, dict] = {}
    order, meta_out, clean_out, hidden = [], {}, {}, 0
    position = 0
    for col in cols_order:
        meta = cols_meta[col]
        if not meta.get("is_derived"):
            position += 1
        if meta.get("is_derived"):
            base = str(col).split(" (Valor")[0]
            if base in hidden_bases:
                if base in detail_by_column:
                    detail_by_column[base]["derived"].append(col)
                continue
            raw = cleaned_cols[col]
        else:
            raw = [r.get(col) for r in rows]
        s = pd.Series(raw, dtype=object)
        if meta.get("inferred_type") == "numeric":
            s = pd.to_numeric(s, errors="coerce")
        by_name, by_content = name_reason(col), content_reason(s)
        reason = by_name or by_content
        if reason:
            hidden += 1
            hidden_bases.add(col)
            if hidden_details is not None:
                shown = safe_hidden_header(col, position)
                detail_by_column[col] = {
                    "name": shown,
                    "reason": HIDDEN_REASON_TEXT[reason],
                    "column": col,
                    "derived": [],
                    # Nivel normal solo si ni el título ni el contenido son de
                    # identidad o contacto, y el título mismo no parece un dato.
                    "level": LEVEL_NORMAL
                    if all(r is None or r in NORMAL_LEVEL_REASONS for r in (by_name, by_content))
                    and not shown.startswith(UNCLEAR_HEADER)
                    else LEVEL_IDENTITY,
                }
                hidden_details.append(detail_by_column[col])
            continue
        meta, values = finish_visible_column(meta, cleaned_cols[col])
        order.append(col)
        meta_out[col] = meta
        clean_out[col] = values
    return order, meta_out, clean_out, hidden
