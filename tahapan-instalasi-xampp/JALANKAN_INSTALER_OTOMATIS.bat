@echo off
REM ============================================================================
REM Peluncur Installer Otomatis SIFASKES dari Folder Tahapan XAMPP
REM Klik kanan berkas ini -> pilih "Run as administrator"
REM ============================================================================

setlocal
set "ROOT_INSTALLER=%~dp0..\install_xampp.bat"

if not exist "%ROOT_INSTALLER%" (
  echo [GAGAL] Berkas install_xampp.bat tidak ditemukan di folder induk.
  pause
  exit /b 1
)

call "%ROOT_INSTALLER%"
endlocal & exit /b %ERRORLEVEL%
