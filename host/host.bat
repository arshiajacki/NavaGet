@echo off
setlocal
rem The installed package has its own Deno in bin; a source checkout uses the one on PATH.
set "DENO=%~dp0..\bin\deno.exe"
if not exist "%DENO%" set "DENO=deno"
set DENO_NO_UPDATE_CHECK=1
"%DENO%" run --quiet --no-prompt --no-config -A "%~dp0host.js" %*
