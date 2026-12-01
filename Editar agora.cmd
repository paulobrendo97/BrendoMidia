@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul || (echo Instale o Node.js 22 ou superior: https://nodejs.org & pause & exit /b 1)
if not exist node_modules\@runwayml\sdk call npm install --silent
node estudio.mjs auto
if errorlevel 1 (
  echo Verifique os avisos acima.
) else (
  echo Fila conferida. As entregas ficam na pasta publicacoes.
)
pause
