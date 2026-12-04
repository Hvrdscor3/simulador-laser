@echo off
title LJ - Puente del simulador laser
cd /d "%~dp0"
set "NODE=node"
where node >nul 2>nul && goto run
set "NODE=C:\Program Files\Adobe\Adobe Creative Cloud Experience\libs\node.exe"
if exist "%NODE%" goto run
echo.
echo  No encontre Node.js en esta PC.
echo  Instalalo desde https://nodejs.org (version LTS) y vuelve a abrir este archivo.
echo.
pause
exit /b 1
:run
echo.
echo  Puente LJ iniciado. Deja esta ventana abierta mientras usas el simulador.
echo  En PRO DMX abre el visor 3D una vez para que empiece a mandar datos.
echo.
start "" http://localhost:8770
"%NODE%" server.js
pause
