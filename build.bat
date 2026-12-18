@echo off
chcp 65001 >nul
setlocal
pushd "%~dp0" || exit /b 1
node build.mjs
if errorlevel 1 (popd & exit /b 1)
popd
echo build ok
