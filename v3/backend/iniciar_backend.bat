@echo off
cd /d "%~dp0"
python -c "import fastapi, multipart, xlrd" 2>NUL || python -m pip install -r requirements.txt
python -m uvicorn app.main:app --port 8000
