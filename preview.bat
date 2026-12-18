@echo off
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
node --experimental-strip-types "tests\preview.ts"
if errorlevel 1 (popd & exit /b 1)
start "" "%~dp0preview.html"
popd
