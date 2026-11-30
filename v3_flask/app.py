# -*- coding: utf-8 -*-
"""
Dashboard de Vinculación - servidor seguro.

Flujo:
  1. El navegador sube un Excel (.xlsx) o CSV.
  2. Python lo lee SOLO en memoria (nunca se guarda en disco).
  3. Se detectan y descartan los campos sensibles (cédula, nombres, correos,
     teléfonos, direcciones, identificadores, texto libre...).
  4. Se devuelven al navegador ÚNICAMENTE datos agregados (conteos, promedios,
     histogramas). Nunca filas individuales.

Ejecutar:
    pip install -r requirements.txt
    python app.py            -> http://127.0.0.1:5000
"""
from __future__ import annotations

import hmac
import io
import logging
import math
import mimetypes
import os
import random
import re
import secrets
import threading
import time
import unicodedata
import zipfile
from collections import defaultdict, deque
from datetime import datetime, timedelta

import numpy as np
import pandas as pd
from flask import Flask, abort, jsonify, render_template, request, session

# Si defusedxml está instalado, openpyxl lo usa automáticamente
# (protege contra XXE y "billion laughs" dentro del .xlsx).
try:
    import defusedxml  # noqa: F401
except ImportError:  # pragma: no cover
    logging.warning("defusedxml no está instalado: instálalo para máxima seguridad.")

# En algunos Windows el registro marca .css/.js como "text/plain" y, con la
# cabecera nosniff, el navegador los bloquea (la página sale sin estilos).
mimetypes.add_type("text/css", ".css")
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("image/svg+xml", ".svg")

# --------------------------------------------------------------------------- #
# Configuración
# --------------------------------------------------------------------------- #
MAX_UPLOAD_MB = 5
MAX_UNZIPPED_MB = 60          # protección contra "zip bombs"
MAX_ZIP_ENTRIES = 500
MAX_ROWS = 50_000
MAX_COLS = 150
MAX_SHEETS = 10
MIN_GROUP = 3                 # grupos con menos de 3 personas se agrupan en "Otros"
MAX_CATEGORIES = 8
RATE_LIMITS = {"upload": (12, 60), "query": (300, 60)}   # solicitudes por minuto por IP
DATASET_TTL = 30 * 60         # los datos (ya sin datos personales) viven 30 min en memoria
MAX_DATASETS = 60
IS_PROD = os.environ.get("APP_ENV", "").lower() in ("prod", "production")

app = Flask(__name__)
app.config.update(
    SECRET_KEY=os.environ.get("SECRET_KEY") or secrets.token_hex(32),
    MAX_CONTENT_LENGTH=MAX_UPLOAD_MB * 1024 * 1024,
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Strict",
    SESSION_COOKIE_SECURE=IS_PROD,
    SESSION_COOKIE_NAME="__dash" if not IS_PROD else "__Host-dash",
    PERMANENT_SESSION_LIFETIME=timedelta(hours=2),
    JSON_SORT_KEYS=False,
)

if os.environ.get("TRUST_PROXY") == "1":  # si va detrás de Nginx / Render / etc.
    from werkzeug.middleware.proxy_fix import ProxyFix
    app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1)

log = logging.getLogger("dashboard")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")


# --------------------------------------------------------------------------- #
# Seguridad HTTP
# --------------------------------------------------------------------------- #
CSP = (
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; "
    "font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; "
    "form-action 'self'; frame-ancestors 'none'"
) + ("; upgrade-insecure-requests" if IS_PROD else "")


@app.after_request
def security_headers(resp):
    resp.headers["Content-Security-Policy"] = CSP
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["X-Frame-Options"] = "DENY"
    resp.headers["Referrer-Policy"] = "no-referrer"
    resp.headers["Cross-Origin-Opener-Policy"] = "same-origin"
    resp.headers["Cross-Origin-Resource-Policy"] = "same-origin"
    resp.headers["Permissions-Policy"] = (
        "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()"
    )
    if IS_PROD:
        resp.headers["Strict-Transport-Security"] = "max-age=63072000; includeSubDomains"
    if request.path.startswith("/api/"):
        resp.headers["Cache-Control"] = "no-store"
    resp.headers.pop("Server", None)
    return resp


def csrf_token() -> str:
    if "csrf" not in session:
        session["csrf"] = secrets.token_urlsafe(32)
        session.permanent = True
    return session["csrf"]


def check_request_security(bucket: str = "upload"):
    """CSRF + origen + rate limit para todas las llamadas a la API."""
    sent = request.headers.get("X-CSRF-Token", "")
    real = session.get("csrf", "")
    if not real or not hmac.compare_digest(sent, real):
        abort(403)
    origin = request.headers.get("Origin")
    if origin and origin.rstrip("/") != request.host_url.rstrip("/"):
        abort(403)
    if not rate_ok(f"{bucket}:{request.remote_addr or '?'}", RATE_LIMITS[bucket]):
        abort(429)


_hits: dict[str, deque] = defaultdict(deque)
_hits_lock = threading.Lock()


def rate_ok(ip: str, rule: tuple[int, int]) -> bool:
    limit, window = rule
    now = time.monotonic()
    with _hits_lock:
        q = _hits[ip]
        while q and now - q[0] > window:
            q.popleft()
        if len(q) >= limit:
            return False
        q.append(now)
        if len(_hits) > 10_000:  # evita crecer sin límite
            _hits.clear()
        return True


class UserError(Exception):
    """Error con mensaje seguro para mostrar al usuario."""


@app.errorhandler(UserError)
def _user_error(e):
    return jsonify(ok=False, error=str(e)), 400


@app.errorhandler(403)
def _e403(_):
    return jsonify(ok=False, error="Solicitud no autorizada. Recarga la página."), 403


@app.errorhandler(413)
def _e413(_):
    return jsonify(ok=False, error=f"El archivo supera el límite de {MAX_UPLOAD_MB} MB."), 413


@app.errorhandler(429)
def _e429(_):
    return jsonify(ok=False, error="Demasiadas solicitudes. Espera un minuto."), 429


@app.errorhandler(404)
def _e404(_):
    return jsonify(ok=False, error="No encontrado."), 404


@app.errorhandler(405)
def _e405(_):
    return jsonify(ok=False, error="Método no permitido."), 405


@app.errorhandler(Exception)
def _e500(e):
    # Nunca se envían detalles internos (rutas, trazas) al navegador.
    log.error("Error interno: %s", type(e).__name__)
    return jsonify(ok=False, error="No se pudo procesar la solicitud."), 500


# --------------------------------------------------------------------------- #
# Limpieza de texto (anti-inyección)
# --------------------------------------------------------------------------- #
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
# Lectura segura de archivos
# --------------------------------------------------------------------------- #
def read_upload(storage) -> dict[str, pd.DataFrame]:
    filename = (storage.filename or "").lower()
    ext = filename.rsplit(".", 1)[-1] if "." in filename else ""
    if ext not in ("xlsx", "csv"):
        raise UserError("Formato no permitido. Usa un archivo .xlsx o .csv.")
    raw = storage.read(MAX_UPLOAD_MB * 1024 * 1024 + 1)
    if not raw:
        raise UserError("El archivo está vacío.")
    if len(raw) > MAX_UPLOAD_MB * 1024 * 1024:
        raise UserError(f"El archivo supera el límite de {MAX_UPLOAD_MB} MB.")

    if ext == "xlsx":
        if raw[:4] != b"PK\x03\x04":
            raise UserError("El archivo no es un Excel (.xlsx) válido.")
        try:
            with zipfile.ZipFile(io.BytesIO(raw)) as z:
                infos = z.infolist()
                if len(infos) > MAX_ZIP_ENTRIES:
                    raise UserError("El archivo Excel tiene una estructura no permitida.")
                if sum(i.file_size for i in infos) > MAX_UNZIPPED_MB * 1024 * 1024:
                    raise UserError("El archivo Excel es demasiado grande al descomprimirse.")
                names = {i.filename for i in infos}
                if "xl/workbook.xml" not in names:
                    raise UserError("El archivo no es un Excel (.xlsx) válido.")
                if any(n.endswith("vbaProject.bin") for n in names):
                    raise UserError("No se aceptan archivos con macros.")
        except zipfile.BadZipFile:
            raise UserError("El archivo Excel está dañado.")
        try:
            sheets = pd.read_excel(io.BytesIO(raw), sheet_name=None, engine="openpyxl",
                                   nrows=MAX_ROWS + 1)
        except UserError:
            raise
        except Exception:
            raise UserError("No se pudo leer el Excel. Verifica que no esté protegido o dañado.")
    else:
        if b"\x00" in raw[:4096]:
            raise UserError("El CSV no es un archivo de texto válido.")
        for enc in ("utf-8-sig", "latin-1"):
            try:
                text = raw.decode(enc)
                break
            except UnicodeDecodeError:
                continue
        try:
            df = pd.read_csv(io.StringIO(text), sep=None, engine="python", nrows=MAX_ROWS + 1,
                             dtype=str, keep_default_na=True)
        except Exception:
            raise UserError("No se pudo leer el CSV.")
        sheets = {"Datos": df}
    del raw

    if not sheets:
        raise UserError("El archivo no contiene hojas con datos.")
    if len(sheets) > MAX_SHEETS:
        sheets = dict(list(sheets.items())[:MAX_SHEETS])
    return sheets


# --------------------------------------------------------------------------- #
# Análisis (solo agregados)
# --------------------------------------------------------------------------- #
MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]
RE_AGE = re.compile(r"\b(edad|age|anos)\b")


def _num(x, nd=2):
    if x is None:
        return None
    x = float(x)
    if math.isnan(x) or math.isinf(x):
        return None
    return round(x, nd)


def _safe_label(v) -> str | None:
    """Etiqueta de categoría; None si parece un dato personal (se manda a 'Otros')."""
    s = str(v).strip()
    if not s or looks_like_identifier(s) or looks_like_person(s):
        return None
    return pretty(s, 40)


def normalize_categories(s: pd.Series) -> pd.Series:
    """Unifica mayúsculas/espacios ('FEMENINO ' = 'Femenino') y manda a 'Otros'
    cualquier valor que parezca un nombre o una identificación."""
    vals = s.dropna().astype(str).map(lambda x: re.sub(r"\s+", " ", x).strip())
    vals = vals[vals != ""]
    if vals.empty:
        return pd.Series(dtype=object)
    low = vals.str.lower()
    first: dict[str, str] = {}
    for lo_, v in zip(low, vals):
        first.setdefault(lo_, v)
    mapping = {lo_: (_safe_label(v) or "Otros") for lo_, v in first.items()}
    return low.map(mapping)


def ord_label(v) -> str:
    return str(int(v)) if float(v).is_integer() else f"{v:g}".replace(".", ",")


def _nice_step(raw: float, integer: bool) -> float:
    if raw <= 0:
        return 1
    mag = 10 ** math.floor(math.log10(raw))
    for m in (1, 2, 2.5, 5, 10):
        step = m * mag
        if step >= raw and (not integer or float(step).is_integer()):
            return step
    return 10 * mag


def num_bins(name: str, v: pd.Series) -> list[tuple[float, float, str]]:
    """Rangos 'bonitos' para una columna numérica: [(desde, hasta, etiqueta)]."""
    integer = bool((v % 1 == 0).all())
    lo, hi = float(v.min()), float(v.max())
    if lo == hi:
        return [(-math.inf, math.inf, ord_label(lo))]
    if RE_AGE.search(norm(name)) and hi - lo >= 25 and lo >= 0:
        groups = [(0, 12, "0–11"), (12, 18, "12–17"), (18, 30, "18–29"), (30, 45, "30–44"),
                  (45, 65, "45–64"), (65, 10_000, "65+")]
        return [(a, b, lab) for a, b, lab in groups if b > lo and a <= hi]
    step = _nice_step((hi - lo) / 7, integer)
    start = math.floor(lo / step) * step
    edges = [start]
    while edges[-1] <= hi:
        edges.append(round(start + step * len(edges), 10))
    bins, seen = [], set()
    for a, b in zip(edges[:-1], edges[1:]):
        a2, b2 = max(a, lo), min(b, hi + (1 if integer else 0))
        if integer:
            lab = f"{int(a2)}" if int(b2) - 1 <= int(a2) else f"{int(a2)}–{int(b2) - 1}"
        else:
            lab = f"{_num(a2):g}–{_num(b2):g}".replace(".", ",")
        while lab in seen:
            lab += " "
        seen.add(lab)
        bins.append((a, b, lab))
    return bins


def assign_bins(s: pd.Series, bins) -> pd.Series:
    labels = [b[2] for b in bins]
    if len(bins) == 1:
        return pd.Series(np.where(s.notna(), labels[0], None), index=s.index, dtype=object)
    edges = [bins[0][0]] + [b[1] for b in bins]
    return pd.cut(s, edges, right=False, labels=labels).astype(object).where(lambda x: x.notna(), None)


def date_bins(dt: pd.Series) -> tuple[pd.Series, list[str], str]:
    d = dt.dropna()
    if d.empty:
        return pd.Series(dtype=object), [], "mensual"
    span = (d.max().year - d.min().year) * 12 + d.max().month - d.min().month
    if span > 36:
        lab = dt.dt.year.map(lambda y: None if pd.isna(y) else str(int(y)))
        order = [str(y) for y in range(int(d.min().year), int(d.max().year) + 1)]
        return lab, order, "anual"
    fmt = lambda p: f"{MESES[p.month - 1]} {str(p.year)[2:]}"
    per = dt.dt.to_period("M")
    lab = per.map(lambda p: None if pd.isna(p) else fmt(p))
    order = [fmt(p) for p in pd.period_range(d.min().to_period("M"), d.max().to_period("M"), freq="M")]
    return lab, order, "mensual"


def view_categorical(s: pd.Series, ordinal: bool) -> dict | None:
    vals = s.dropna()
    if vals.empty:
        return None
    counts = vals.value_counts()
    if ordinal:
        counts = counts.sort_index()
    items, other = [], 0
    for k, c in counts.items():
        label = ord_label(k) if ordinal else k
        if label == "Otros" or c < MIN_GROUP:
            other += int(c)
        else:
            items.append({"label": label, "count": int(c)})
    if not ordinal and len(items) > MAX_CATEGORIES - 1:
        other += sum(i["count"] for i in items[MAX_CATEGORIES - 1:])
        items = items[: MAX_CATEGORIES - 1]
    if other:
        items.append({"label": "Otros", "count": other, "other": True})
    if not [i for i in items if not i.get("other")] or (len(items) < 2 and not ordinal):
        return None
    return {"kind": "cat", "ordinal": ordinal, "total": int(sum(i["count"] for i in items)),
            "items": items}


def view_numeric(name: str, v: pd.Series) -> dict | None:
    v = v.dropna()
    v = v[np.isfinite(v)]
    if len(v) < MIN_GROUP:
        return None
    bins = num_bins(name, v)
    labs = assign_bins(v, bins)
    counts = labs.value_counts()
    items = [{"label": b[2], "count": int(counts.get(b[2], 0))} for b in bins]
    while items and items[0]["count"] == 0:
        items.pop(0)
    while items and items[-1]["count"] == 0:
        items.pop()
    unit = "años" if RE_AGE.search(norm(name)) else ""
    return {
        "kind": "num", "total": int(len(v)), "items": items, "unit": unit,
        "stats": {"mean": _num(v.mean()), "median": _num(v.median()), "min": _num(v.min()),
                  "max": _num(v.max()), "std": _num(v.std(ddof=0))},
    }


def view_dates(dt: pd.Series) -> dict | None:
    d = dt.dropna()
    if len(d) < MIN_GROUP:
        return None
    lab, order, gran = date_bins(d)
    counts = lab.value_counts()
    items = [{"label": o, "count": int(counts.get(o, 0))} for o in order]
    return {"kind": "date", "total": int(len(d)), "items": items, "granularity": gran}


def _detect_type(s: pd.Series) -> tuple[str, pd.Series]:
    nonnull = s.dropna()
    if pd.api.types.is_datetime64_any_dtype(s):
        return "fecha", s
    if pd.api.types.is_bool_dtype(s):
        return "categórica", s.map({True: "Sí", False: "No"})
    num = pd.to_numeric(nonnull, errors="coerce")
    if len(nonnull) and num.notna().mean() >= 0.9:
        num = num.dropna()
        if (num % 1 == 0).all() and num.nunique() <= 10:
            return "ordinal", pd.to_numeric(s, errors="coerce")
        return "numérica", pd.to_numeric(s, errors="coerce")
    if any(isinstance(x, (datetime, pd.Timestamp)) for x in nonnull.head(20)):
        return "fecha", s
    txt = nonnull.astype(str).head(200)
    if len(txt) and txt.str.match(r"^\d{1,4}[-/]\d{1,2}[-/]\d{1,4}").mean() >= 0.9:
        return "fecha", s
    return "categórica", s


def analyze(sheets: dict[str, pd.DataFrame]) -> tuple[dict, list[dict]]:
    """Devuelve (respuesta para el navegador, datos limpios para el constructor).
    Los datos limpios NO contienen columnas sensibles y nunca se envían como filas."""
    out_sheets, store, hidden, available = [], [], 0, 0
    for sheet_name, df in sheets.items():
        df = df.dropna(how="all").dropna(axis=1, how="all")
        if df.empty:
            continue
        truncated = len(df) > MAX_ROWS
        df = df.iloc[:MAX_ROWS, :MAX_COLS].reset_index(drop=True)
        si = len(out_sheets)
        columns, cols_store = [], {}
        for ci in range(df.shape[1]):
            raw_name = str(df.columns[ci])
            name = f"Columna {ci + 1}" if raw_name.startswith("Unnamed") or not raw_name.strip() else raw_name
            s = df.iloc[:, ci]
            if sensitive_by_name(name) or sensitive_by_content(s):
                hidden += 1          # ni el nombre ni los datos salen del servidor
                continue
            ctype, s2 = _detect_type(s)
            meta: dict = {}
            if ctype == "fecha":
                data = pd.to_datetime(s2, errors="coerce", dayfirst=True)
                view, kind = view_dates(data), "date"
                if view:
                    meta = {"min": data.min().strftime("%Y-%m-%d"), "max": data.max().strftime("%Y-%m-%d")}
            elif ctype == "numérica":
                data = pd.to_numeric(s2, errors="coerce").astype(float)
                data = data.where(np.isfinite(data))
                view, kind = view_numeric(name, data), "num"
                if view:
                    meta = {"min": view["stats"]["min"], "max": view["stats"]["max"],
                            "age": bool(RE_AGE.search(norm(name)))}
            elif ctype == "ordinal":
                data = pd.to_numeric(s2, errors="coerce")
                view, kind = view_categorical(data, ordinal=True), "ord"
                if view:
                    meta = {"values": [ord_label(v) for v in sorted(data.dropna().unique())]}
            else:
                data = normalize_categories(s2).reindex(df.index)
                view, kind = view_categorical(data, ordinal=False), "cat"
                if view:
                    vc = data.value_counts()
                    vals = [v for v in vc.index[:300] if v != "Otros"]
                    vals.sort(key=lambda x: x.casefold())
                    if "Otros" in vc.index:
                        vals.append("Otros")
                    meta = {"values": vals, "card": int(len(vc))}
            if not view:
                continue
            key = f"{si}:{ci}"
            pname = pretty(name, is_name=True)
            columns.append({"key": key, "name": pname,
                            "type": "categórica" if ctype == "ordinal" else ctype,
                            "kind": kind, "view": view, **meta})
            cols_store[key] = {"name": pname, "kind": kind, "data": data,
                               "values": set(meta.get("values") or [])}
        rows = int(len(df))
        del df
        if not columns:
            continue
        available += len(columns)
        sname = pretty(sheet_name, 40, is_name=True)
        out_sheets.append({"name": sname, "rows": rows, "truncated": truncated, "columns": columns})
        store.append({"name": sname, "rows": rows, "cols": cols_store})

    if not out_sheets:
        raise UserError("No se encontraron columnas analizables (o todas contenían datos personales).")
    return {
        "ok": True,
        "totals": {"rows": max(s["rows"] for s in out_sheets), "sheets": len(out_sheets),
                   "available": available, "hidden": hidden},
        "sheets": out_sheets,
        "policy": {"min_group": MIN_GROUP, "ttl_min": DATASET_TTL // 60},
    }, store


# --------------------------------------------------------------------------- #
# Memoria temporal de datos limpios (para el constructor de gráficos)
#   - Solo columnas SIN datos personales.
#   - Atada a la sesión de quien subió el archivo; expira a los 30 min.
# --------------------------------------------------------------------------- #
_DATASETS: dict[str, dict] = {}
_DS_LOCK = threading.Lock()


def _session_id() -> str:
    if "sid" not in session:
        session["sid"] = secrets.token_urlsafe(18)
        session.permanent = True
    return session["sid"]


def ds_save(store: list[dict]) -> None:
    now = time.time()
    with _DS_LOCK:
        for tok in [t for t, d in _DATASETS.items() if now - d["t"] > DATASET_TTL]:
            _DATASETS.pop(tok, None)
        old = session.get("ds")
        if old:
            _DATASETS.pop(old, None)
        while len(_DATASETS) >= MAX_DATASETS:
            _DATASETS.pop(min(_DATASETS, key=lambda t: _DATASETS[t]["t"]), None)
        tok = secrets.token_urlsafe(24)
        _DATASETS[tok] = {"t": now, "owner": _session_id(), "sheets": store}
    session["ds"] = tok


def ds_get() -> list[dict]:
    tok = session.get("ds")
    with _DS_LOCK:
        d = _DATASETS.get(tok) if tok else None
        if not d or not hmac.compare_digest(d["owner"], session.get("sid", "")) \
                or time.time() - d["t"] > DATASET_TTL:
            if tok:
                _DATASETS.pop(tok, None)
            raise UserError("Los datos expiraron por seguridad. Vuelve a cargar el archivo.")
        d["t"] = time.time()
        return d["sheets"]


# --------------------------------------------------------------------------- #
# Consultas del constructor (tipo Power BI)
# --------------------------------------------------------------------------- #
CHARTS = {"bar", "barh", "stacked", "line", "donut", "heatmap", "table"}
AGGS = {"count": "Cantidad de registros", "mean": "Promedio", "sum": "Suma",
        "median": "Mediana", "min": "Mínimo", "max": "Máximo"}
ORDERS = {"desc", "asc", "natural"}
MAX_SERIES = 8
MAX_X = 40
RE_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _to_float(v) -> float | None:
    try:
        f = float(str(v).replace(",", ".")[:30])
        return f if math.isfinite(f) else None
    except (TypeError, ValueError):
        return None


def _group(col: dict, idx) -> tuple[pd.Series, list[str], bool]:
    """Etiquetas de agrupación para una columna + orden natural + si el orden es 'natural'."""
    data = col["data"].loc[idx]
    kind = col["kind"]
    if kind == "cat":
        present = data.dropna().unique().tolist()
        order = sorted([v for v in present if v != "Otros"], key=str.casefold)
        if "Otros" in present:
            order.append("Otros")
        return data, order, False
    if kind == "ord":
        lab = data.map(lambda v: None if pd.isna(v) else ord_label(v))
        order = [ord_label(v) for v in sorted(data.dropna().unique())]
        return lab, order, True
    if kind == "num":
        full = col["data"].dropna()
        bins = num_bins(col["name"], full)
        return assign_bins(data, bins), [b[2] for b in bins], True
    lab, order, _ = date_bins(data)
    return lab, order, True


def _filter_mask(cols: dict, filters) -> pd.Series:
    any_col = next(iter(cols.values()))["data"]
    mask = pd.Series(True, index=any_col.index)
    if not isinstance(filters, list) or len(filters) > 10:
        raise UserError("Filtros no válidos.")
    for f in filters:
        if not isinstance(f, dict):
            raise UserError("Filtros no válidos.")
        col = cols.get(str(f.get("col", "")))
        if not col:
            raise UserError("Filtro sobre una columna no válida.")
        op, data = f.get("op"), col["data"]
        if col["kind"] in ("cat", "ord"):
            if op not in ("in", "not_in"):
                raise UserError("Operación de filtro no válida.")
            raw = f.get("values") or []
            if not isinstance(raw, list):
                raise UserError("Filtros no válidos.")
            vals = [str(v) for v in raw[:300] if str(v) in col["values"]]  # solo valores conocidos
            if not vals:
                continue
            lab = data if col["kind"] == "cat" else data.map(lambda v: None if pd.isna(v) else ord_label(v))
            m = lab.isin(vals)
            mask &= m if op == "in" else (~m & lab.notna())
        elif col["kind"] == "num":
            a, b = _to_float(f.get("value")), _to_float(f.get("value2"))
            ops = {"gt": lambda: data > a, "gte": lambda: data >= a, "lt": lambda: data < a,
                   "lte": lambda: data <= a, "eq": lambda: data == a,
                   "between": lambda: data.between(min(a, b), max(a, b))}
            if op not in ops:
                raise UserError("Operación de filtro no válida.")
            if a is None or (op == "between" and b is None):
                continue
            mask &= ops[op]().fillna(False)
        else:  # fecha
            va, vb = str(f.get("value", ""))[:10], str(f.get("value2", ""))[:10]
            da = pd.Timestamp(va) if RE_DATE.match(va) else None
            db = pd.Timestamp(vb) if RE_DATE.match(vb) else None
            if op == "gte" and da is not None:
                mask &= (data >= da).fillna(False)
            elif op == "lte" and da is not None:
                mask &= (data <= da).fillna(False)
            elif op == "between" and da is not None and db is not None:
                mask &= data.between(min(da, db), max(da, db)).fillna(False)
            elif op not in ("gte", "lte", "between"):
                raise UserError("Operación de filtro no válida.")
    return mask


def run_query(sheets: list[dict], q: dict) -> dict:
    if not isinstance(q, dict):
        raise UserError("Consulta no válida.")
    try:
        sheet = sheets[int(q.get("sheet", 0))]
    except (ValueError, TypeError, IndexError):
        raise UserError("Hoja no válida.")
    cols = sheet["cols"]

    def col(key):
        c = cols.get(str(key))
        if not c:
            raise UserError("Columna no válida.")
        return c

    chart = q.get("chart") if q.get("chart") in CHARTS else "bar"
    xk = str(q.get("x", ""))
    x = col(xk)
    sk = q.get("series") or None
    if chart == "donut":
        sk = None
    s = None
    if sk:
        if str(sk) == xk:
            raise UserError("«Dividir por» debe ser una columna distinta al eje X.")
        s = col(sk)
    if chart == "heatmap" and s is None:
        raise UserError("El mapa de calor necesita una columna en «Dividir por».")

    agg = q.get("agg") if q.get("agg") in AGGS else "count"
    yk = q.get("y") or "count"
    ycol = None
    if yk == "count":
        agg = "count"
    else:
        ycol = col(yk)
        if ycol["kind"] not in ("num", "ord"):
            raise UserError("El valor (Y) debe ser una columna numérica.")
        if agg == "count":
            agg = "mean"
    pct = bool(q.get("pct")) and agg in ("count", "sum")
    try:
        top = max(0, min(50, int(q.get("top") or 0)))
    except (TypeError, ValueError):
        top = 0
    order = q.get("order") if q.get("order") in ORDERS else None

    mask = _filter_mask(cols, q.get("filters") or [])
    idx = mask[mask].index
    xl, xorder, x_natural = _group(x, idx)
    d = pd.DataFrame({"x": xl})
    if s is not None:
        sl, sorder, s_natural = _group(s, idx)
        d["s"] = sl
    if ycol is not None:
        d["y"] = pd.to_numeric(ycol["data"].loc[idx], errors="coerce")
    d = d.dropna(subset=["x"] + (["s"] if s is not None else []))
    total = int(len(d))
    if total == 0:
        return {"ok": True, "empty": True, "labels": [], "series": [], "total": 0,
                "message": "No hay registros que cumplan los filtros."}

    # Leyenda: máximo 8 grupos (el resto se junta en "Otros")
    series_names = [None]
    if s is not None:
        sc = d["s"].value_counts()
        if len(sc) > MAX_SERIES:
            keep = set(sc.index[: MAX_SERIES - 1])
            d["s"] = d["s"].where(d["s"].isin(keep), "Otros")
            sc = d["s"].value_counts()
        present = set(sc.index)
        if s_natural:
            series_names = [v for v in sorder if v in present]
        else:
            series_names = [v for v in sc.index if v != "Otros"] + (["Otros"] if "Otros" in present else [])

    keys = ["x", "s"] if s is not None else ["x"]
    g = d.groupby(keys, sort=False)
    n = g.size()
    if agg == "count":
        val, nn = n.astype(float), n
    else:
        val, nn = getattr(g["y"], agg)(), g["y"].count()

    # Ranking de X (para Top N y orden)
    if agg == "count":
        rank = d.groupby("x").size().astype(float)
    elif agg == "sum":
        rank = d.groupby("x")["y"].sum()
    else:
        rank = d.groupby("x")["y"].agg(agg)
    present_x = [v for v in xorder if v in rank.index]
    order = order or ("natural" if x_natural else "desc")
    hidden_x = 0
    if top:
        ranked = rank.sort_values(ascending=(order == "asc")).index.tolist()
        chosen = set(ranked[:top])
        hidden_x = len(present_x) - len(chosen & set(present_x))
        present_x = [v for v in present_x if v in chosen]
    elif len(present_x) > MAX_X:
        chosen = set(rank.sort_values(ascending=False).index[:MAX_X])
        hidden_x = len(present_x) - MAX_X
        present_x = [v for v in present_x if v in chosen]
    if order in ("desc", "asc"):
        present_x.sort(key=lambda v: (rank.get(v, 0) if pd.notna(rank.get(v, 0)) else -1),
                       reverse=(order == "desc"))

    suppressed = 0
    out_series = []
    for sname in series_names:
        values = []
        for xv in present_x:
            k = (xv, sname) if s is not None else xv
            cnt = int(nn.get(k, 0)) if k in nn.index else 0
            if cnt == 0:
                values.append(0 if agg in ("count", "sum") else None)
                continue
            if cnt < MIN_GROUP:
                suppressed += 1
                values.append(None)   # grupo muy pequeño: se oculta
                continue
            v = float(val.get(k))
            if pct:
                v = v / (float(d["y"].sum()) if agg == "sum" else total) * 100
            values.append(_num(v, 2))
        out_series.append({"name": clean_text(sname, 40) if sname is not None else
                           (AGGS[agg] if agg == "count" else f"{AGGS[agg]} de {ycol['name']}"),
                           "values": values})

    return {
        "ok": True, "chart": chart, "labels": [clean_text(v, 40) for v in present_x],
        "series": out_series, "total": total, "filtered_out": int(sheet["rows"] - len(idx)),
        "suppressed": suppressed, "hidden_x": hidden_x, "pct": pct, "agg": agg,
        "y_label": ("Porcentaje del total" if pct else
                    AGGS["count"] if agg == "count" else f"{AGGS[agg]} de {ycol['name']}"),
        "x_label": x["name"], "series_label": s["name"] if s is not None else None,
        "unit": "%" if pct else "",
    }

# --------------------------------------------------------------------------- #
# Datos de demostración (100 % ficticios)
# --------------------------------------------------------------------------- #
def _fake_cedula(rng: random.Random) -> str:
    while True:
        d = f"{rng.randint(1, 24):02d}" + "".join(str(rng.randint(0, 9)) for _ in range(7))
        total = 0
        for i, ch in enumerate(d):
            n = int(ch) * (2 if i % 2 == 0 else 1)
            total += n - 9 if n > 9 else n
        d += str((10 - total % 10) % 10)
        if cedula_valida(d):
            return d


def demo_sheets(seed: int = 7) -> dict[str, pd.DataFrame]:
    rng = random.Random(seed)
    nombres = ["Ana", "Luis", "María", "Carlos", "Sofía", "Jorge", "Valeria", "Andrés", "Camila",
               "Diego", "Paula", "Mateo", "Daniela", "Kevin", "Gabriela", "Josué", "Emilia",
               "Segundo", "Rosa", "Manuel", "Carmen", "José", "Luz", "Pedro"]
    apellidos = ["Pérez", "Torres", "Mendoza", "Vera", "Castro", "Zambrano", "Andrade",
                 "Morales", "Cedeño", "Rivas", "Loor", "Bravo", "Macías", "Ortiz", "Jaramillo"]
    ciudades = [("Quito", "Pichincha", 24), ("Guayaquil", "Guayas", 20), ("Cuenca", "Azuay", 14),
                ("Loja", "Loja", 12), ("Ambato", "Tungurahua", 7), ("Machala", "El Oro", 6),
                ("Portoviejo", "Manabí", 6), ("Riobamba", "Chimborazo", 5), ("Ibarra", "Imbabura", 4),
                ("Zamora", "Zamora Chinchipe", 3), ("Esmeraldas", "Esmeraldas", 3),
                ("Latacunga", "Cotopaxi", 3), ("Tena", "Napo", 2), ("Puyo", "Pastaza", 2)]
    diag_por_edad = lambda e: (
        ["Hipertensión", "Diabetes tipo 2", "Artrosis", "Ninguno", "EPOC", "Ansiedad"],
        [30, 22, 16, 14, 8, 10]) if e >= 60 else (
        ["Ninguno", "Ansiedad", "Hipertensión", "Diabetes tipo 2", "Asma", "Obesidad"],
        [34, 18, 12, 8, 12, 16])
    base = datetime(2026, 1, 5)
    pac = []
    for i in range(620):
        edad = int(min(95, max(1, rng.gauss(47, 21))))
        city, prov, _ = rng.choices(ciudades, [c[2] for c in ciudades])[0]
        dx, w = diag_por_edad(edad)
        diag = rng.choices(dx, w)[0]
        sexo = rng.choice(["Masculino", "Femenino"])
        sist = int(rng.gauss(118 + (edad - 40) * 0.45 + (14 if diag == "Hipertensión" else 0), 12))
        glu = int(rng.gauss(95 + (60 if diag == "Diabetes tipo 2" else 0) + edad * 0.15, 14))
        imc = round(rng.gauss(25.5 + (5 if diag == "Obesidad" else 0), 3.6), 1)
        pac.append({
            "N°": i + 1,
            "CÉDULA": _fake_cedula(rng),
            "NOMBRES Y APELLIDOS": f"{rng.choice(nombres)} {rng.choice(apellidos)} {rng.choice(apellidos)}".upper(),
            "TELÉFONO": f"09{rng.randint(10000000, 99999999)}",
            "EDAD": edad,
            "SEXO": sexo.upper() if rng.random() < 0.5 else sexo,
            "CIUDAD": city,
            "PROVINCIA": prov,
            "DIAGNÓSTICO": diag,
            "PRESIÓN SISTÓLICA (MMHG)": sist,
            "GLUCOSA (MG/DL)": glu,
            "IMC": imc,
            "FECHA DE ATENCIÓN": base + timedelta(days=int(rng.triangular(0, 320, 220))),
            "ESTADO": rng.choices(["Controlado", "En tratamiento", "Derivado"], [50, 38, 12])[0],
            "MÉDICO RESPONSABLE": rng.choice(["Dr. Ricardo Vera", "Dra. Paola Cedeño", "Dr. Luis Bravo"]),
        })

    carreras = ["Software", "Enfermería", "Psicología", "Administración", "Derecho"]
    enc = []
    for i in range(248):
        score = max(0, min(21, int(rng.gauss(8, 4.6))))
        enc.append({
            "Cédula": _fake_cedula(rng),
            "Nombres completos": f"{rng.choice(nombres)} {rng.choice(apellidos)}",
            "Correo": f"est{rng.randint(1000, 9999)}@demo.edu.ec",
            "Edad": max(17, min(35, int(rng.gauss(21, 2.6)))),
            "Sexo": rng.choices(["Femenino", "Masculino", "Otro"], [52, 45, 3])[0],
            "Carrera": rng.choice(carreras),
            "Semestre": rng.randint(1, 9),
            "Puntaje GAD-7": score,
            "Nivel de ansiedad": ("Mínima" if score <= 4 else "Leve" if score <= 9
                                  else "Moderada" if score <= 14 else "Severa"),
            "Horas de sueño": round(max(3.5, min(10, rng.gauss(6.4, 1.2))), 1),
        })
    return {"PACIENTES": pd.DataFrame(pac), "Encuesta estudiantes": pd.DataFrame(enc)}


# --------------------------------------------------------------------------- #
# Rutas
# --------------------------------------------------------------------------- #
def _static_version() -> str:
    """Huella de los archivos estáticos: si cambian, el navegador descarga la versión nueva."""
    import hashlib
    h = hashlib.sha256()
    for rel in ("css/styles.css", "js/app.js"):
        try:
            with open(os.path.join(app.static_folder, rel), "rb") as fh:
                h.update(fh.read())
        except OSError:
            pass
    return h.hexdigest()[:10]


@app.get("/")
def index():
    return render_template("index.html", csrf=csrf_token(), max_mb=MAX_UPLOAD_MB,
                           v=_static_version())


@app.post("/api/upload")
def api_upload():
    check_request_security("upload")
    f = request.files.get("archivo")
    if f is None:
        raise UserError("No se recibió ningún archivo.")
    sheets = read_upload(f)
    result, store = analyze(sheets)
    del sheets
    ds_save(store)
    result["source"] = "archivo"
    log.info("Archivo procesado: %s filas, %s columnas ocultas",
             result["totals"]["rows"], result["totals"]["hidden"])
    return jsonify(result)


@app.post("/api/demo")
def api_demo():
    check_request_security("upload")
    result, store = analyze(demo_sheets())
    ds_save(store)
    result["source"] = "demo"
    return jsonify(result)


@app.post("/api/query")
def api_query():
    check_request_security("query")
    if request.content_length and request.content_length > 32_000:
        raise UserError("Consulta demasiado grande.")
    q = request.get_json(silent=True)
    return jsonify(run_query(ds_get(), q))


if __name__ == "__main__":
    host = os.environ.get("HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", "5000"))
    try:
        from waitress import serve  # servidor de producción (funciona en Windows)
        print(f"Dashboard en http://{host}:{port}  (Ctrl+C para detener)")
        serve(app, host=host, port=port, threads=6)
    except ImportError:
        app.run(host=host, port=port, debug=False)
