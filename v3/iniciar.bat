@echo off
cd /d "%~dp0"
echo Iniciando backend (puerto 8000)...
start "Backend v3" cmd /k "%~dp0backend\iniciar_backend.bat"
if not exist node_modules (
  echo Instalando dependencias de la pagina...
  call npm install
)
echo Iniciando pagina (puerto 5173)...
start "" http://localhost:5173
npm run dev
pause
