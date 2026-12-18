@echo off
REM ============================================================================
REM SIFASKES - Skrip Batch Pencadangan Otomatis Harian (Windows Task Scheduler)
REM ============================================================================
REM Cara mendaftarkan ke Windows Task Scheduler (jalankan CMD sebagai Administrator):
REM   schtasks /create /tn "SIFASKES_Backup_Harian" /tr "C:\xampp\htdocs\sifaskes\php-api\scripts\run_scheduled_backup.bat" /sc DAILY /st 23:00 /ru SYSTEM /f
REM ============================================================================

setlocal
set "PHP_EXE=C:\xampp\php\php.exe"
set "SCRIPT_DIR=%~dp0"
set "CLI_SCRIPT=%SCRIPT_DIR%backup_cli.php"

REM Ubah tujuan folder sekunder sesuai drive/folder cadangan kantor (mis. D:\Backup_SIFASKES)
if "%SIFASKES_AUTO_BACKUP_DIR%"=="" (
  set "BACKUP_DEST=D:\Backup_SIFASKES"
) else (
  set "BACKUP_DEST=%SIFASKES_AUTO_BACKUP_DIR%"
)

if not exist "%PHP_EXE%" (
  echo [GAGAL] PHP XAMPP tidak ditemukan di %PHP_EXE%.
  exit /b 1
)

if not exist "%BACKUP_DEST%" (
  mkdir "%BACKUP_DEST%" 2>nul
)

"%PHP_EXE%" "%CLI_SCRIPT%" "--dest=%BACKUP_DEST%"
set "EXIT_CODE=%ERRORLEVEL%"

endlocal & exit /b %EXIT_CODE%
