@echo off 
setlocal 
set "MSG=%%~1" 
if "%%MSG%%"=="" set "MSG=update: sync workspace" 
git add . && git commit -m "%%MSG%%" && git push origin main 
