"""
Privacidad: detección y eliminación de columnas con datos personales.

Regla de oro: ante la duda, la columna se OCULTA. Ni sus datos ni su nombre se
envían al navegador; solo se informa cuántas columnas se ocultaron.
(Portado de la v2 del prototipo.)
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
#   Regla de oro: ante la duda, la columna se OCULTA. Sus datos y su nombre
#   nunca salen del servidor; solo se informa cuántas columnas se ocultaron.
# --------------------------------------------------------------------------- #
SENSITIVE_WORDS = {
    # identificación
    "cedula", "ci", "dni", "pasaporte", "ruc", "identificacion", "identidad", "documento",
    "id", "uuid", "matricula", "codigo", "cod", "placa", "expediente", "historia", "hc",
    "nui", "nuip", "curp", "rut", "nss", "ssn", "carnet", "credencial",
    # nombres / personas
    "nombre", "nombres", "apellido", "apellidos", "name", "names", "surname", "fullname",
    "representante", "tutor", "padre", "madre", "conyuge", "firma", "paciente", "alumno",
    "estudiante", "persona", "medico", "doctor", "dr", "dra", "docente", "profesor",
    "responsable", "encargado", "titular", "propietario", "autor", "evaluador",
    "psicologo", "enfermero", "enfermera", "usuario", "user", "username", "login",
    "contacto", "familiar", "acudiente",
    # contacto / ubicación
    "correo", "email", "mail", "gmail", "telefono", "celular", "movil", "whatsapp", "phone",
    "tlf", "telf", "fono", "direccion", "domicilio", "address", "calle", "barrio", "postal",
    "coordenadas", "latitud", "longitud", "ip", "ubicacion",
    # credenciales / financiero / otros
    "password", "contrasena", "clave", "token", "tarjeta", "cuenta", "iban", "foto",
    "imagen", "observacion", "observaciones", "comentario", "comentarios", "nota_libre",
}
SENSITIVE_PHRASES = (
    "fecha nacimiento", "fecha de nacimiento", "nacimiento", "numero de documento",
    "nro documento", "num documento", "nombre completo", "lugar de nacimiento",
)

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


def sensitive_by_name(col: str) -> bool:
    n = norm(col)
    if any(p in n for p in SENSITIVE_PHRASES):
        return True
    toks = set(n.split()) | set(norm(re.sub(r"([a-z])([A-Z])", r"\1 \2", str(col))).split())
    return bool(toks & SENSITIVE_WORDS)


def looks_like_person(value: str) -> bool:
    toks = [t for t in norm(value).split() if t not in TITLES]
    if not toks:
        return False
    if len(toks) == 1:
        return toks[0] in FIRST_NAMES
    return toks[0] in FIRST_NAMES or (len(toks) >= 2 and toks[1] in FIRST_NAMES and len(toks) <= 4)


def looks_like_identifier(value: str) -> bool:
    v = str(value).strip()
    d = RE_DIGITS.sub("", v[:-2] if v.endswith(".0") else v)
    return bool(RE_EMAIL.search(v)) or bool(RE_LONGNUM.search(d)) or bool(RE_PHONE.match(d))


def sensitive_by_content(s: pd.Series) -> bool:
    vals = s.dropna()
    if vals.empty:
        return False
    # Fechas (de ingreso, aplicación...) no identifican por sí solas; la fecha de
    # nacimiento ya se oculta por el nombre de la columna.
    if pd.api.types.is_datetime64_any_dtype(s) or \
            vals.head(50).map(lambda x: isinstance(x, (datetime, pd.Timestamp))).mean() >= 0.9 or \
            vals.astype(str).head(200).str.match(r"^\d{1,4}[-/]\d{1,2}[-/]\d{1,4}([ T]\d{1,2}:\d{2}(:\d{2})?)?$").mean() >= 0.9:
        return False
    sample = vals.sample(min(len(vals), 400), random_state=0) if len(vals) > 400 else vals
    txt = sample.astype(str).str.strip()
    n = len(txt)
    uniq_ratio = vals.astype(str).nunique() / max(len(vals), 1)
    digits = txt.map(lambda x: RE_DIGITS.sub("", x[:-2] if x.endswith(".0") else x))

    if digits.map(lambda d: (len(d) == 10 and cedula_valida(d)) or (len(d) == 9 and cedula_valida("0" + d))).mean() >= 0.3:
        return True                                   # cédulas
    if digits.map(lambda d: len(d) == 13 and d.isdigit()).mean() >= 0.3:
        return True                                   # RUC
    if txt.map(lambda x: bool(RE_EMAIL.search(x))).mean() >= 0.2:
        return True                                   # correos
    if digits.map(lambda d: bool(RE_PHONE.match(d)) or bool(RE_PHONE.match("0" + d))).mean() >= 0.3:
        return True                                   # teléfonos
    if digits.map(lambda d: d.isdigit() and len(d) >= 7).mean() >= 0.3:
        return True                                   # números largos (códigos, cuentas)

    if not pd.api.types.is_numeric_dtype(s):
        if txt.map(looks_like_person).mean() >= 0.3:
            return True                               # nombres de personas
        if txt.map(lambda x: bool(RE_WORDS.match(x))).mean() >= 0.6 and uniq_ratio >= 0.5:
            return True                               # texto tipo "Nombre Apellido" muy variado
        if txt.str.len().mean() > 40:
            return True                               # texto libre
        if uniq_ratio > 0.6 and vals.astype(str).nunique() > 12:
            return True                               # casi un valor distinto por persona
        if txt.str.match(r"^[A-Za-z]{0,4}[-_ ]?\d{3,}$").mean() >= 0.5:
            return True                               # códigos tipo "EST-00123"
    else:
        num = pd.to_numeric(vals, errors="coerce").dropna()
        if len(num) > 10 and uniq_ratio >= 0.95 and (num % 1 == 0).all():
            srt = num.sort_values()
            if (srt.diff().dropna() == 1).mean() >= 0.8 or srt.abs().median() >= 1000:
                return True                           # entero distinto por fila = ID
    return False



# --------------------------------------------------------------------------- #
# Integración con el flujo de Enrique (mínima): quitar columnas sensibles
# --------------------------------------------------------------------------- #
def filter_sensitive_columns(cols_order, cols_meta, cleaned_cols, rows):
    """Quita columnas con nombres/identificaciones/contactos. No renombra ni cambia nada más.
    Devuelve (orden, meta, valores_limpios, cantidad_ocultas)."""
    hidden_bases: set[str] = set()
    order, meta_out, clean_out, hidden = [], {}, {}, 0
    for col in cols_order:
        meta = cols_meta[col]
        if meta.get("is_derived"):
            base = str(col).split(" (Valor")[0]
            if base in hidden_bases:
                continue
            raw = cleaned_cols[col]
        else:
            raw = [r.get(col) for r in rows]
        s = pd.Series(raw, dtype=object)
        if meta.get("inferred_type") == "numeric":
            s = pd.to_numeric(s, errors="coerce")
        if sensitive_by_name(col) or sensitive_by_content(s):
            hidden += 1
            hidden_bases.add(col)
            continue
        values = cleaned_cols[col]
        meta = dict(meta)
        if meta.get("inferred_type") == "categorical":
            # una categoría que parezca nombre o identificación se manda a "Otros"
            values = [None if v is None else ("Otros" if looks_like_identifier(str(v)) or looks_like_person(str(v)) else v)
                      for v in values]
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
        order.append(col)
        meta_out[col] = meta
        clean_out[col] = values
    return order, meta_out, clean_out, hidden
