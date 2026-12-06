@echo off
setlocal
if "%~1"=="" (
  set "MSG=update: sync workspace"
) else (
  set "MSG=%~1"
)
git add .
git commit -m "%MSG%"
git push origin main
endlocal