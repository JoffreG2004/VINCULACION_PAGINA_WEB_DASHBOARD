# Cómo ejecutar la v3

## Requisitos

- **Python 3.10 o superior** (marcar "Add Python to PATH" al instalar).
- **Node.js 20 o superior** (https://nodejs.org, versión LTS).

Librerías de Python (backend):

| Librería | Para qué sirve |
|---|---|
| fastapi, uvicorn | Servidor de la API |
| python-multipart | Recibir el archivo subido |
| pandas, numpy | Análisis de datos |
| openpyxl, xlrd | Leer Excel .xlsx y .xls |
| pydantic | Validar las consultas |
| pytest, httpx | Pruebas (opcional) |

Librerías de la página (se instalan solas con `npm install`): react, recharts, lucide-react, html-to-image (exportar PNG), vite, tailwindcss.

## Opción rápida

Doble clic en **`iniciar.bat`** (dentro de la carpeta `v3`). Abre dos ventanas (backend y página)
y luego el navegador en **http://localhost:5173**. No cerrar esas ventanas mientras se usa.

## Opción manual (dos terminales de PowerShell)

Terminal 1 — backend:

```powershell
cd v3\backend
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --port 8000
```

Terminal 2 — página:

```powershell
cd v3
npm install
npm run dev
```

Abrir **http://localhost:5173**. Para probar: cargar `backend\tests\ejemplo_pacientes.xlsx` (datos ficticios).

## Pruebas (opcional)

```powershell
cd v3\backend
python -m pytest
```
