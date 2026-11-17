@echo off
chcp 65001 >nul
title Central de Conteúdo - Lohan Akin
cd /d "%~dp0"
echo ===================================================
echo   Iniciando a Central de Conteudo no seu PC...
echo   Seus dados ficam salvos em: data\central-db.json
echo ===================================================
start "" "http://localhost:3000"
call npm.cmd run dev
pause
