@echo off
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
node --experimental-strip-types "tests\fmt.test.ts"
set RC=%errorlevel%
popd
exit /b %RC%
