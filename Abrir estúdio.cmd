@echo off
rem Abre o Estudio do Brendo no navegador (site local, so neste PC). Feche esta janela para desligar.
cd /d "%~dp0"
title Estudio do Brendo
node site\servidor.mjs --abrir
pause
