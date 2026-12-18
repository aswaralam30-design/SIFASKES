@echo off
REM ============================================================================
REM Peluncur Installer Otomatis SIFASKES untuk XAMPP (Windows)
REM Klik kanan berkas ini lalu pilih "Run as administrator"
REM ============================================================================

setlocal
set "PS_SCRIPT=%~dp0php-api\scripts\install_xampp.ps1"

if not exist "%PS_SCRIPT%" (
  echo [GAGAL] Skrip installer tidak ditemukan di: %PS_SCRIPT%
  pause
  exit /b 1
)

powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%PS_SCRIPT%"
set "RC=%ERRORLEVEL%"

echo.
if not "%RC%"=="0" (
  echo [PERINGATAN] Instalasi berhenti dengan kode kesalahan %RC%.
)
pause
endlocal & exit /b %RC%
