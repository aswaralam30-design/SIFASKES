<#
.SYNOPSIS
  Installer Otomatis Aplikasi SIFASKES untuk XAMPP (Windows LAN Server)
  BPTD Kelas II Sulawesi Selatan

.DESCRIPTION
  Skrip ini menyiapkan database MySQL (user non-root + schema.sql / migrasi),
  membangun/menyalin frontend statis + backend PHP dengan pemisahan webroot,
  mengonfigurasi Apache (Alias /sifaskes + pembatasan IP LAN), dan menjadwalkan
  backup harian otomatis via Windows Task Scheduler.
#>

[CmdletBinding()]
param(
    [string]$XamppDir = "C:\xampp",
    [string]$TargetDir = "C:\xampp\sifaskes",
    [string]$LanSubnet = "192.168.1.0/24",
    [string]$BackupDest = "D:\Backup_SIFASKES"
)

$ErrorActionPreference = "Stop"

function New-RandomHex([int]$ByteCount) {
    $bytes = New-Object byte[] $ByteCount
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        $rng.GetBytes($bytes)
    } finally {
        $rng.Dispose()
    }
    return ([System.BitConverter]::ToString($bytes) -replace "-", "").ToLowerInvariant()
}

function Prompt-WithDefault([string]$Label, [string]$DefaultValue) {
    $ans = Read-Host "$Label [$DefaultValue]"
    if ([string]::IsNullOrWhiteSpace($ans)) {
        return $DefaultValue
    }
    return $ans.Trim()
}

function Escape-SqlString([string]$Val) {
    return $Val.Replace("\", "\\").Replace("'", "''")
}

Write-Host "====================================================================" -ForegroundColor Cyan
Write-Host "  INSTALER OTOMATIS SIFASKES - BPTD KELAS II SULAWESI SELATAN" -ForegroundColor Cyan
Write-Host "  Mode Server Lokal Kantor (XAMPP + Apache + PHP 8.1+ + MariaDB)" -ForegroundColor Cyan
Write-Host "====================================================================" -ForegroundColor Cyan
Write-Host ""

$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$PhpApiSrc = Join-Path $ProjectRoot "php-api"
$SchemaFile = Join-Path $ProjectRoot "database\schema.sql"
$MigrationsDir = Join-Path $ProjectRoot "database\migrations"
$DistDir = Join-Path $ProjectRoot "dist"

# 1. Konfirmasi parameter instalasi
$XamppDir = Prompt-WithDefault "1. Lokasi folder instalasi XAMPP" $XamppDir
$TargetDir = Prompt-WithDefault "2. Folder tujuan aplikasi SIFASKES (di luar htdocs)" $TargetDir
$LanSubnet = Prompt-WithDefault "3. Subnet IP LAN kantor yang diizinkan (pisahkan spasi jika lebih dari 1)" $LanSubnet
$BackupDest = Prompt-WithDefault "4. Folder cadangan otomatis harian (partisi/drive lain)" $BackupDest

$PhpExe = Join-Path $XamppDir "php\php.exe"
$MysqlExe = Join-Path $XamppDir "mysql\bin\mysql.exe"
$HttpdConf = Join-Path $XamppDir "apache\conf\httpd.conf"
$HttpdExe = Join-Path $XamppDir "apache\bin\httpd.exe"
$ExtraConfDir = Join-Path $XamppDir "apache\conf\extra"

if (-not (Test-Path $PhpExe)) { throw "PHP XAMPP tidak ditemukan di: $PhpExe" }
if (-not (Test-Path $MysqlExe)) { throw "MySQL/MariaDB XAMPP tidak ditemukan di: $MysqlExe" }
if (-not (Test-Path $HttpdConf)) { throw "Konfigurasi Apache httpd.conf tidak ditemukan di: $HttpdConf" }
if (-not (Test-Path $SchemaFile)) { throw "Berkas skema database tidak ditemukan di: $SchemaFile" }

# 2. Pastikan layanan MySQL hidup & cek build frontend
$mysqlRunning = Get-Process -Name "mysqld" -ErrorAction SilentlyContinue
if (-not $mysqlRunning) {
    Write-Host ""
    Write-Warning "Proses MySQL/MariaDB belum terlihat berjalan. Pastikan layanan MySQL di XAMPP Control Panel sudah berstatus Running sebelum melanjutkan."
    $cont = Read-Host "Ketik 'y' jika MySQL sudah menyala untuk melanjutkan"
    if ($cont -ne "y" -and $cont -ne "Y") { exit 1 }
}

$needBuild = -not (Test-Path (Join-Path $DistDir "index.html"))
if (-not $needBuild) {
    $rebuildAns = Read-Host "Folder build frontend 'dist\' sudah tersedia. Bangun ulang (npm run build)? [y/N]"
    if ($rebuildAns -eq "y" -or $rebuildAns -eq "Y") { $needBuild = $true }
}

if ($needBuild) {
    $npmCmd = Get-Command npm -ErrorAction SilentlyContinue
    if (-not $npmCmd) {
        throw "Node.js/npm belum terpasang dan folder dist\index.html belum ada. Jalankan 'npm install && npm run build' terlebih dahulu di komputer pengembang lalu salin folder dist\."
    }
    Write-Host ""
    Write-Host "[1/6] Membangun antarmuka produksi (npm run build)..." -ForegroundColor Yellow
    Push-Location $ProjectRoot
    try {
        if (-not (Test-Path (Join-Path $ProjectRoot "node_modules"))) {
            & npm install
            if ($LASTEXITCODE -ne 0) { throw "npm install gagal." }
        }
        & npm run build
        if ($LASTEXITCODE -ne 0) { throw "npm run build gagal." }
    } finally {
        Pop-Location
    }
} else {
    Write-Host "[1/6] Menggunakan hasil build frontend siap pakai di dist\." -ForegroundColor Green
}

# 3. Salin file aplikasi ke TargetDir tanpa menimpa storage\ maupun database.php lama
Write-Host "[2/6] Menyiapkan struktur folder di $TargetDir..." -ForegroundColor Yellow
$ConfigDir = Join-Path $TargetDir "config"
$SrcDir = Join-Path $TargetDir "src"
$ScriptsDir = Join-Path $TargetDir "scripts"
$PublicDir = Join-Path $TargetDir "public"
$StorageDir = Join-Path $TargetDir "storage"

foreach ($d in @($TargetDir, $ConfigDir, $SrcDir, $ScriptsDir, $PublicDir, $StorageDir,
                 (Join-Path $StorageDir "photos"), (Join-Path $StorageDir "documents"),
                 (Join-Path $StorageDir "backups"), (Join-Path $StorageDir "logs"))) {
    if (-not (Test-Path $d)) { New-Item -ItemType Directory -Path $d -Force | Out-Null }
}

Copy-Item -Path (Join-Path $PhpApiSrc "src\*") -Destination $SrcDir -Recurse -Force
Copy-Item -Path (Join-Path $PhpApiSrc "scripts\*") -Destination $ScriptsDir -Recurse -Force
Copy-Item -Path (Join-Path $PhpApiSrc "config\database.example.php") -Destination $ConfigDir -Force
Copy-Item -Path (Join-Path $PhpApiSrc "config\.htaccess") -Destination $ConfigDir -Force
Copy-Item -Path (Join-Path $PhpApiSrc ".htaccess") -Destination $TargetDir -Force

# Salin aset frontend dist\ ke public\, lalu pastikan public\index.php & .htaccess PHP tetap terjaga
Copy-Item -Path (Join-Path $DistDir "*") -Destination $PublicDir -Recurse -Force
Copy-Item -Path (Join-Path $PhpApiSrc "public\index.php") -Destination (Join-Path $PublicDir "index.php") -Force
Copy-Item -Path (Join-Path $PhpApiSrc "public\.htaccess") -Destination (Join-Path $PublicDir ".htaccess") -Force

# Lindungi folder internal dengan .htaccess
foreach ($privDir in @($SrcDir, $StorageDir, $ScriptsDir)) {
    $ht = Join-Path $privDir ".htaccess"
    if (-not (Test-Path $ht)) {
        Set-Content -Path $ht -Value "Require all denied`n" -Encoding ASCII
    }
}

# 4. Pengaturan Database MySQL (Non-Root User + Schema / Migrasi)
Write-Host "[3/6] Mengonfigurasi database MySQL & user non-root..." -ForegroundColor Yellow
$RootPwdSecure = Read-Host "Masukkan kata sandi user 'root' MySQL saat ini (kosongkan jika bawaan XAMPP tanpa sandi)" -AsSecureString
$RootPwdBstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($RootPwdSecure)
$RootPwd = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($RootPwdBstr)

$AppDbUser = "sifaskes_app_user"
$AppPwdSecure = Read-Host "Masukkan kata sandi baru untuk user MySQL '$AppDbUser' (kosongkan untuk acak otomatis)" -AsSecureString
$AppPwdBstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($AppPwdSecure)
$AppDbPass = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($AppPwdBstr)
if ([string]::IsNullOrWhiteSpace($AppDbPass)) {
    $AppDbPass = "Sfk_" + (New-RandomHex 14)
}

function Invoke-MysqlFile([string]$SqlFilePath, [string]$DbName = "") {
    $args = @("-h", "127.0.0.1", "-u", "root")
    if (-not [string]::IsNullOrEmpty($DbName)) { $args += $DbName }
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $MysqlExe
    $psi.Arguments = ($args -join " ")
    if (-not [string]::IsNullOrEmpty($RootPwd)) {
        $psi.EnvironmentVariables["MYSQL_PWD"] = $RootPwd
    }
    $psi.RedirectStandardInput = $true
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.UseShellExecute = $false
    $proc = [System.Diagnostics.Process]::Start($psi)
    $sqlContent = Get-Content -Path $SqlFilePath -Raw -Encoding UTF8
    $proc.StandardInput.Write($sqlContent)
    $proc.StandardInput.Close()
    $stderr = $proc.StandardError.ReadToEnd()
    $proc.WaitForExit()
    if ($proc.ExitCode -ne 0) {
        throw "Gagal mengeksekusi SQL ($SqlFilePath): $stderr"
    }
}

function Invoke-MysqlQuery([string]$QueryText) {
    $tmpSql = [System.IO.Path]::GetTempFileName()
    try {
        Set-Content -Path $tmpSql -Value $QueryText -Encoding UTF8
        Invoke-MysqlFile $tmpSql
    } finally {
        Remove-Item $tmpSql -ErrorAction SilentlyContinue
    }
}

# Cek apakah tabel users sudah ada di database sifaskes
$prevMysqlPwd = $env:MYSQL_PWD
if (-not [string]::IsNullOrEmpty($RootPwd)) { $env:MYSQL_PWD = $RootPwd }
try {
    $checkArgs = @("-h", "127.0.0.1", "-u", "root", "-N", "-B", "-e", "SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA='sifaskes' AND TABLE_NAME='users';")
    $hasUsersTable = (& $MysqlExe @checkArgs 2>$null)
} finally {
    if ($null -eq $prevMysqlPwd) { Remove-Item Env:\MYSQL_PWD -ErrorAction SilentlyContinue } else { $env:MYSQL_PWD = $prevMysqlPwd }
}

if ([string]$hasUsersTable -eq "1") {
    Write-Host "    Database 'sifaskes' sudah terpasang -> menjalankan migrasi aman (data lama tetap utuh)." -ForegroundColor Green
    if (Test-Path $MigrationsDir) {
        Get-ChildItem -Path $MigrationsDir -Filter "*.sql" | Sort-Object Name | ForEach-Object {
            Write-Host "    -> Menerapkan migrasi: $($_.Name)"
            Invoke-MysqlFile $_.FullName "sifaskes"
        }
    }
} else {
    Write-Host "    Mengimpor skema awal database/schema.sql..."
    Invoke-MysqlFile $SchemaFile
}

$EscPass = Escape-SqlString $AppDbPass
$grantSql = @"
CREATE USER IF NOT EXISTS '$AppDbUser'@'localhost' IDENTIFIED BY '$EscPass';
CREATE USER IF NOT EXISTS '$AppDbUser'@'127.0.0.1' IDENTIFIED BY '$EscPass';
ALTER USER '$AppDbUser'@'localhost' IDENTIFIED BY '$EscPass';
ALTER USER '$AppDbUser'@'127.0.0.1' IDENTIFIED BY '$EscPass';
GRANT SELECT, INSERT, UPDATE, DELETE, LOCK TABLES, EXECUTE ON sifaskes.* TO '$AppDbUser'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE, LOCK TABLES, EXECUTE ON sifaskes.* TO '$AppDbUser'@'127.0.0.1';
FLUSH PRIVILEGES;
"@
Invoke-MysqlQuery $grantSql

$DbConfigPath = Join-Path $ConfigDir "database.php"
if (Test-Path $DbConfigPath) {
    Copy-Item $DbConfigPath "$DbConfigPath.bak.$(Get-Date -Format 'yyyyMMddHHmmss')" -Force
}
$dbPhpContent = @"
<?php
declare(strict_types=1);

return [
    'host' => '127.0.0.1',
    'port' => '3306',
    'database' => 'sifaskes',
    'username' => '$AppDbUser',
    'password' => '$EscPass',
    'charset' => 'utf8mb4',
];
"@
Set-Content -Path $DbConfigPath -Value $dbPhpContent -Encoding UTF8

# 5. Konfigurasi Apache (httpd.conf + httpd-sifaskes.conf)
Write-Host "[4/6] Mengonfigurasi Apache & pembatasan subnet LAN..." -ForegroundColor Yellow
$SessionSecret = New-RandomHex 32
$BootstrapToken = "SIFASKES-" + (New-RandomHex 8).ToUpperInvariant()

$httpdRaw = Get-Content -Path $HttpdConf -Raw -Encoding UTF8
$httpdBak = "$HttpdConf.bak.$(Get-Date -Format 'yyyyMMddHHmmss')"
Copy-Item -Path $HttpdConf -Destination $httpdBak -Force

foreach ($modLine in @(
    "LoadModule rewrite_module modules/mod_rewrite.so",
    "LoadModule setenvif_module modules/mod_setenvif.so",
    "LoadModule headers_module modules/mod_headers.so"
)) {
    $escaped = [regex]::Escape($modLine)
    $httpdRaw = [regex]::Replace($httpdRaw, "(?m)^#\s*$escaped", $modLine)
}

$IncludeRel = "conf/extra/httpd-sifaskes.conf"
if ($httpdRaw -notmatch [regex]::Escape($IncludeRel)) {
    $httpdRaw = $httpdRaw.TrimEnd() + "`r`n`r`n# Konfigurasi Aplikasi SIFASKES`r`nInclude `"$IncludeRel`"`r`n"
}
Set-Content -Path $HttpdConf -Value $httpdRaw -Encoding UTF8

$PublicSlash = $PublicDir.Replace("\", "/")
$DbConfigSlash = $DbConfigPath.Replace("\", "/")
$StorageSlash = $StorageDir.Replace("\", "/")
$TargetSlash = $TargetDir.Replace("\", "/")

$vHostConfPath = Join-Path $ExtraConfDir "httpd-sifaskes.conf"
$vHostContent = @"
# Konfigurasi Apache untuk SIFASKES - BPTD Kelas II Sulawesi Selatan
Alias /sifaskes "$PublicSlash"

<Directory "$PublicSlash">
    Options -Indexes +FollowSymLinks
    AllowOverride All
    DirectoryIndex index.html index.php

    Require ip 127.0.0.1 ::1 $LanSubnet

    SetEnv APP_ENV "production"
    SetEnv SESSION_SECRET "$SessionSecret"
    SetEnv BOOTSTRAP_TOKEN "$BootstrapToken"
    SetEnv SIFASKES_DB_CONFIG "$DbConfigSlash"
    SetEnv SIFASKES_STORAGE_DIR "$StorageSlash"
</Directory>

<Directory "$TargetSlash/config">
    Require all denied
</Directory>
<Directory "$TargetSlash/src">
    Require all denied
</Directory>
<Directory "$TargetSlash/storage">
    Require all denied
</Directory>
<Directory "$TargetSlash/scripts">
    Require all denied
</Directory>
"@
Set-Content -Path $vHostConfPath -Value $vHostContent -Encoding UTF8

& $HttpdExe -t
if ($LASTEXITCODE -ne 0) {
    throw "Konfigurasi Apache gagal divalidasi (httpd -t). Silakan periksa $vHostConfPath."
}

# 6. Konfigurasi skrip backup otomatis & Windows Task Scheduler
Write-Host "[5/6] Menyiapkan skrip backup otomatis (maksimal 14 salinan)..." -ForegroundColor Yellow
if (-not (Test-Path $BackupDest)) {
    try { New-Item -ItemType Directory -Path $BackupDest -Force | Out-Null } catch { }
}
$BatPath = Join-Path $ScriptsDir "run_scheduled_backup.bat"
$batContent = @"
@echo off
setlocal
set "PHP_EXE=$PhpExe"
set "CLI_SCRIPT=$ScriptsDir\backup_cli.php"
set "BACKUP_DEST=$BackupDest"
set "SIFASKES_DB_CONFIG=$DbConfigPath"
set "SIFASKES_STORAGE_DIR=$StorageDir"

if not exist "%PHP_EXE%" exit /b 1
if not exist "%BACKUP_DEST%" mkdir "%BACKUP_DEST%" 2>nul

"%PHP_EXE%" "%CLI_SCRIPT%" "--dest=%BACKUP_DEST%"
endlocal & exit /b %ERRORLEVEL%
"@
Set-Content -Path $BatPath -Value $batContent -Encoding ASCII

$regTaskAns = Read-Host "Daftarkan jadwal backup otomatis harian pukul 23:00 ke Windows Task Scheduler? [Y/n]"
if ($regTaskAns -ne "n" -and $regTaskAns -ne "N") {
    & schtasks /create /tn "SIFASKES_Backup_Harian" /tr "`"$BatPath`"" /sc DAILY /st 23:00 /ru SYSTEM /f | Out-Null
    if ($LASTEXITCODE -eq 0) {
        Write-Host "    Jadwal Windows Task Scheduler 'SIFASKES_Backup_Harian' berhasil didaftarkan." -ForegroundColor Green
    } else {
        Write-Warning "Gagal mendaftarkan Task Scheduler (pastikan dijalankan sebagai Administrator)."
    }
}

# 7. Simpan info aktivasi awal sementara (di luar public/)
Write-Host "[6/6] Menyelesaikan instalasi..." -ForegroundColor Yellow
$InfoPath = Join-Path $ConfigDir "INFO_AKTIVASI_AWAL.txt"
$LanIp = (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.IPAddress -notlike "127.*" -and $_.IPAddress -notlike "169.254.*" } |
    Select-Object -First 1 -ExpandProperty IPAddress)
if (-not $LanIp) { $LanIp = "192.168.1.10" }

$infoContent = @"
SIFASKES - BPTD Kelas II Sulawesi Selatan
Tanggal Instalasi : $(Get-Date -Format "yyyy-MM-dd HH:mm:ss")
URL Lokal Server  : http://127.0.0.1/sifaskes/
URL Jaringan LAN  : http://$LanIp/sifaskes/
Database User     : $AppDbUser
BOOTSTRAP_TOKEN   : $BootstrapToken
Folder Backup 2   : $BackupDest

PENTING: Hapus file ini setelah akun Super Admin pertama selesai diaktifkan.
"@
Set-Content -Path $InfoPath -Value $infoContent -Encoding UTF8

Write-Host ""
Write-Host "====================================================================" -ForegroundColor Green
Write-Host "  INSTALASI SIFASKES SELESAI!" -ForegroundColor Green
Write-Host "====================================================================" -ForegroundColor Green
Write-Host "  1. Restart layanan APACHE di XAMPP Control Panel (Stop -> Start)."
Write-Host "  2. Buka browser ke: http://$LanIp/sifaskes/ (atau http://127.0.0.1/sifaskes/)"
Write-Host "  3. Jika baru pertama kali dipasang, aktifkan Super Admin memakai:"
Write-Host "     BOOTSTRAP_TOKEN : $BootstrapToken" -ForegroundColor Cyan
Write-Host "  4. Detail tersimpan sementara di: $InfoPath"
Write-Host "====================================================================" -ForegroundColor Green
