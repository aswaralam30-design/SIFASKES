# Panduan Instalasi & Operasional Server Lokal Kantor (XAMPP)
**SIFASKES — Sistem Informasi Fasilitas Keselamatan Jalan**
**BPTD Kelas II Sulawesi Selatan · Direktorat Jenderal Perhubungan Darat**

Dokumen ini menjelaskan instalasi, pengamanan jaringan lokal kantor (LAN tanpa internet), pencadangan otomatis, serta prosedur pembaruan aplikasi **SIFASKES** menggunakan **XAMPP (Apache + PHP 8.1+ + MariaDB/MySQL)**.

---

## Cara Cepat (Installer Otomatis Windows)
Tersedia skrip installer otomatis `install_xampp.bat` (memanggil `php-api/scripts/install_xampp.ps1`) untuk menyiapkan folder `C:\xampp\sifaskes\`, user MySQL non-root, impor/migrasi skema, build frontend, konfigurasi Apache (`Alias /sifaskes` + pembatasan subnet LAN), dan jadwal backup Task Scheduler sekaligus:
1. Pastikan layanan **MySQL** pada XAMPP sudah berstatus **Running**.
2. Klik kanan **`install_xampp.bat`** di folder proyek -> pilih **Run as administrator**.
3. Ikuti pertanyaan di layar (folder XAMPP, subnet IP LAN kantor, folder backup sekunder, dan kata sandi database).
4. Setelah selesai, **Stop -> Start** layanan **Apache** pada XAMPP Control Panel lalu buka `http://<IP-Server>/sifaskes/`.

*(Jika ingin memasang atau memeriksa pengaturan satu per satu secara manual, ikuti langkah lengkap di bawah ini).*

---

## 1. Prasyarat & Persiapan Server Kantor
1. Pasang **XAMPP** versi dengan **PHP 8.1 atau lebih baru** pada komputer/server khusus di jaringan lokal kantor (Windows Server / Windows 10/11).
2. Pastikan ekstensi PHP berikut aktif di `C:\xampp\php\php.ini`:
   - `extension=pdo_mysql`
   - `extension=fileinfo`
   - `extension=mbstring`
   - `extension=openssl`
   - `extension=sqlite3` *(opsional, hanya untuk menjalankan skrip pengujian unit lokal)*
3. Sesuaikan batas unggahan PHP di `C:\xampp\php\php.ini` (maksimal aplikasi 10 MB per berkas foto/dokumen):
   ```ini
   upload_max_filesize = 12M
   post_max_size = 32M
   memory_limit = 256M
   ```
4. Atur **IP LAN statis** pada komputer server (misalnya `192.168.1.10`) dan **jangan** membuka port Apache (`80`/`443`) atau MySQL (`3306`) ke internet publik (nonaktifkan *port forwarding* di router).

---

## 2. Pengaturan Database MariaDB / MySQL (User Non-Root)
1. Nyalakan layanan **MySQL / MariaDB** dari XAMPP Control Panel.
2. Impor skema awal `database/schema.sql` (berisi skema tabel, 3 peran resmi, 24 kabupaten/kota Sulawesi Selatan, kategori & subkategori perlengkapan jalan, instansi, serta 182 ruas jalan nasional BBPJN Sulawesi Selatan):
   ```bat
   C:\xampp\mysql\bin\mysql.exe -u root -p < C:\xampp\sifaskes-src\database\schema.sql
   ```
   *(Atau impor berkas `database\schema.sql` melalui phpMyAdmin di `http://127.0.0.1/phpmyadmin`).*
3. **Buat user MySQL khusus non-root** agar aplikasi tidak pernah memakai akun `root`:
   ```sql
   CREATE USER IF NOT EXISTS 'sifaskes_app_user'@'localhost' IDENTIFIED BY 'GantiDenganSandiKuat32Karakter!';
   CREATE USER IF NOT EXISTS 'sifaskes_app_user'@'127.0.0.1' IDENTIFIED BY 'GantiDenganSandiKuat32Karakter!';

   GRANT SELECT, INSERT, UPDATE, DELETE, LOCK TABLES, EXECUTE
     ON `sifaskes`.*
     TO 'sifaskes_app_user'@'localhost';

   GRANT SELECT, INSERT, UPDATE, DELETE, LOCK TABLES, EXECUTE
     ON `sifaskes`.*
     TO 'sifaskes_app_user'@'127.0.0.1';

   FLUSH PRIVILEGES;
   ```
4. Salin `php-api/config/database.example.php` menjadi `php-api/config/database.php` (atau letakkan di `C:\xampp\sifaskes-config\database.php`) **di luar direktori webroot publik**:
   ```php
   <?php
   declare(strict_types=1);

   return [
       'host' => '127.0.0.1',
       'port' => '3306',
       'database' => 'sifaskes',
       'username' => 'sifaskes_app_user',
       'password' => 'GantiDenganSandiKuat32Karakter!',
       'charset' => 'utf8mb4',
   ];
   ```
   > **Keamanan:** `php-api/src/Database.php` dan `php-api/src/Helpers.php` secara otomatis menolak jika `database.php` atau folder `storage/` diletakkan di dalam folder `public/` (webroot).

---

## 3. Build Frontend Produksi (Offline LAN & Subfolder)
Frontend dibangun menjadi berkas statis penuh (tanpa CDN atau font eksternal) dan menggunakan jalur relatif (`./`) agar dapat dibuka dari subpath seperti `http://192.168.1.10/sifaskes/`.

1. Pada komputer pengembang/server yang memiliki Node.js (v20+), salin `.env.example` menjadi `.env` dan sesuaikan opsi LAN sebelum build:
   ```dotenv
   VITE_DEFAULT_MAP_SOURCE="auto"
   VITE_LOCAL_TILE_URL="./tiles/{z}/{x}/{y}.png"
   VITE_ENABLE_GOOGLE_SHEETS="true"   # ubah ke "false" jika server LAN benar-benar offline
   ```
2. Jalankan instalasi & build produksi:
   ```bash
   npm install
   npm run build
   ```
3. Susun direktori server XAMPP dengan memisahkan webroot publik dari `src/`, `config/`, dan `storage/`:
   ```text
   C:\xampp\sifaskes\
   ├── config\
   │   └── database.php          <-- DI LUAR htdocs/public
   ├── scripts\
   │   ├── backup_cli.php
   │   └── run_scheduled_backup.bat
   ├── src\                      <-- Salinan php-api/src/ (DI LUAR htdocs/public)
   ├── storage\                  <-- Foto, dokumen, log, & cadangan (DI LUAR htdocs/public)
   └── public\                   <-- Hanya folder ini yang diekspos Apache
       ├── .htaccess             <-- Dari php-api/public/.htaccess
       ├── index.php             <-- Dari php-api/public/index.php
       ├── index.html            <-- Hasil npm run build (dist/index.html)
       ├── assets\               <-- Hasil npm run build (dist/assets/)
       └── tiles\                <-- (Opsional) Tile peta offline {z}/{x}/{y}.png
   ```
   - Salin isi `php-api/` ke `C:\xampp\sifaskes\`.
   - Salin **seluruh isi** `dist/` ke `C:\xampp\sifaskes\public\` (jangan menimpa `public/index.php` dan `public/.htaccess`).
   - Pastikan di `C:\xampp\sifaskes\public\index.php`, `DirectoryIndex` di Apache mengutamakan `index.html` untuk `/sifaskes/` sedangkan `/sifaskes/api/...` ditulis ulang ke `index.php` oleh `public/.htaccess`.

---

## 4. Konfigurasi Apache VirtualHost & Pembatasan IP Subnet LAN
1. Buka `C:\xampp\apache\conf\httpd.conf`, pastikan modul berikut aktif (tidak diawali `#`):
   ```apache
   LoadModule rewrite_module modules/mod_rewrite.so
   LoadModule setenvif_module modules/mod_setenvif.so
   LoadModule headers_module modules/mod_headers.so
   ```
2. Tambahkan konfigurasi di `C:\xampp\apache\conf\extra\httpd-vhosts.conf` (atau buat alias `/sifaskes`) dan **batasi akses hanya dari subnet IP LAN kantor**:

   ### Opsi A — Subpath `http://192.168.1.10/sifaskes/` (Alias)
   ```apache
   Alias /sifaskes "C:/xampp/sifaskes/public"

   <Directory "C:/xampp/sifaskes/public">
       Options -Indexes +FollowSymLinks
       AllowOverride All
       DirectoryIndex index.html index.php

       # Hanya izinkan akses dari localhost server dan subnet LAN kantor
       # Sesuaikan 192.168.1.0/24 dengan segmen IP LAN kantor BPTD
       Require ip 127.0.0.1 ::1 192.168.1.0/24

       # Variabel server wajib untuk keamanan & jalur penyimpanan
       SetEnv APP_ENV "production"
       SetEnv SESSION_SECRET "ISI_MINIMAL_32_KARAKTER_ACAK_YANG_AMAN"
       SetEnv BOOTSTRAP_TOKEN "ISI_TOKEN_AKTIVASI_SUPER_ADMIN_AWAL"
       SetEnv SIFASKES_DB_CONFIG "C:/xampp/sifaskes/config/database.php"
       SetEnv SIFASKES_STORAGE_DIR "C:/xampp/sifaskes/storage"
   </Directory>

   # Blokir akses langsung ke folder di luar public jika tersimpan di area yang terbaca Apache
   <Directory "C:/xampp/sifaskes/config">
       Require all denied
   </Directory>
   <Directory "C:/xampp/sifaskes/src">
       Require all denied
   </Directory>
   <Directory "C:/xampp/sifaskes/storage">
       Require all denied
   </Directory>
   ```

   ### Opsi B — VirtualHost Khusus `http://sifaskes.kantor.local/`
   ```apache
   <VirtualHost *:80>
       ServerName sifaskes.kantor.local
       DocumentRoot "C:/xampp/sifaskes/public"

       <Directory "C:/xampp/sifaskes/public">
           Options -Indexes +FollowSymLinks
           AllowOverride All
           DirectoryIndex index.html index.php
           Require ip 127.0.0.1 ::1 192.168.1.0/24

           SetEnv APP_ENV "production"
           SetEnv SESSION_SECRET "ISI_MINIMAL_32_KARAKTER_ACAK_YANG_AMAN"
           SetEnv BOOTSTRAP_TOKEN "ISI_TOKEN_AKTIVASI_SUPER_ADMIN_AWAL"
           SetEnv SIFASKES_DB_CONFIG "C:/xampp/sifaskes/config/database.php"
           SetEnv SIFASKES_STORAGE_DIR "C:/xampp/sifaskes/storage"
       </Directory>
   </VirtualHost>
   ```
3. Uji konfigurasi lalu mulai ulang Apache:
   ```bat
   C:\xampp\apache\bin\httpd.exe -t
   ```
   Pastikan muncul `Syntax OK`, kemudian restart Apache melalui XAMPP Control Panel.
4. *(Opsional)* Batasi juga **phpMyAdmin** di `C:\xampp\apache\conf\extra\httpd-xampp.conf` agar hanya dapat dibuka dari `127.0.0.1` (`Require local`), bukan dari komputer karyawan lain di LAN.

---

## 5. Aktivasi Awal Super Admin Pertama
1. Pastikan `BOOTSTRAP_TOKEN` sudah diisi pada konfigurasi Apache (`SetEnv BOOTSTRAP_TOKEN ...`).
2. Buka `http://192.168.1.10/sifaskes/` di browser.
3. Saat tabel `users` masih kosong, halaman akan menampilkan formulir **Aktivasi Super Admin Awal**.
4. Masukkan **Token Aktivasi Server (`BOOTSTRAP_TOKEN`)**, username, nama lengkap, dan kata sandi (minimal 8 karakter).
5. Setelah akun Super Admin pertama dibuat, fitur aktivasi awal otomatis terkunci permanen. Penambahan akun **Admin** dan **Teknisi** selanjutnya dilakukan oleh Super Admin melalui menu **Pengguna & Hak Akses**.

---

## 6. Cara Backup dan Restore Data

### A. Backup & Restore Manual melalui Aplikasi (Super Admin)
1. Masuk sebagai **Super Admin**, buka menu **Backup, Pemulihan & XAMPP**.
2. Klik **Buat Backup Baru** (pilih *Paket Lengkap* agar database beserta seluruh foto dan dokumen tersimpan dalam satu arsip `.json`), lalu klik **Unduh** untuk menyimpan salinannya ke hard disk eksternal / NAS kantor.
3. Untuk melakukan **Restore** dari berkas cadangan:
   - Pilih berkas `.json` cadangan melalui panel **Pemulihan Data (Restore)**.
   - Server PHP otomatis memvalidasi struktur berkas, versi skema, nama tabel, dan tipe kolom terlebih dahulu, membuat **cadangan otomatis pra-restore (`AUTO-PRERESTORE-*.json`)**, lalu menjalankan seluruh proses restore dalam **satu transaksi database (`beginTransaction` / `commit` / `rollBack`)**. Jika terjadi kegagalan di tengah proses, seluruh data lama tetap utuh tanpa perubahan.

### B. Jadwal Backup Otomatis Harian (Windows Task Scheduler + PHP CLI)
Aplikasi menyediakan skrip `php-api/scripts/backup_cli.php` dan `php-api/scripts/run_scheduled_backup.bat` untuk mencadangkan database + foto + dokumen ke folder utama (`storage/backups`) sekaligus menyalinnya ke **folder/drive sekunder lain** (misalnya `D:\Backup_SIFASKES`) serta **otomatis menghapus salinan lama jika melebihi 14 berkas terbaru**.

1. Buka `C:\xampp\sifaskes\scripts\run_scheduled_backup.bat`, sesuaikan variabel berikut jika diperlukan:
   ```bat
   set "PHP_EXE=C:\xampp\php\php.exe"
   set "BACKUP_DEST=D:\Backup_SIFASKES"
   ```
   *(Jika konfigurasi PHP CLI memakai environment variable terpisah dari Apache, pastikan `SIFASKES_DB_CONFIG` dan `SIFASKES_STORAGE_DIR` sudah disetel di System Environment Variables Windows, atau letakkan `database.php` di `C:\xampp\sifaskes\config\database.php` yang otomatis terbaca).*
2. Uji jalankan manual sekali melalui Command Prompt (Administrator):
   ```bat
   C:\xampp\sifaskes\scripts\run_scheduled_backup.bat
   ```
   Pastikan muncul pesan `[OK] Cadangan otomatis berhasil dibuat...` dan berkas `.json` muncul di `D:\Backup_SIFASKES`.
3. Daftarkan jadwal otomatis setiap hari pukul `23:00` di **Windows Task Scheduler**:
   ```bat
   schtasks /create /tn "SIFASKES_Backup_Harian" /tr "C:\xampp\sifaskes\scripts\run_scheduled_backup.bat" /sc DAILY /st 23:00 /ru SYSTEM /f
   ```

---

## 7. Cara Memperbarui Aplikasi Tanpa Menghapus Data Lama
Ikuti langkah berikut setiap kali ada pembaruan versi aplikasi SIFASKES:
1. **Wajib buat cadangan penuh terlebih dahulu** melalui menu **Backup, Pemulihan & XAMPP** atau dengan menjalankan `run_scheduled_backup.bat`.
2. **Jangan menimpa** folder/berkas berikut pada server:
   - `C:\xampp\sifaskes\config\database.php`
   - `C:\xampp\sifaskes\storage\` (seluruh foto, dokumen, backup, log, dan `.auth_secret`)
   - `C:\xampp\sifaskes\public\tiles\` (jika menggunakan tile peta offline)
3. Jika pembaruan mencakup perubahan database, **jangan** mengimpor ulang `schema.sql` ke database yang sudah berisi data operasional, melainkan jalankan berkas migrasi aman di folder `database/migrations/` sesuai urutan tanggal, misalnya:
   ```bat
   C:\xampp\mysql\bin\mysql.exe -u sifaskes_app_user -p sifaskes < C:\xampp\sifaskes-src\database\migrations\20261214_tahap_c_statuses.sql
   ```
4. Perbarui file kode di `C:\xampp\sifaskes\src\`, `C:\xampp\sifaskes\scripts\`, dan `C:\xampp\sifaskes\public\index.php`.
5. Bangun ulang frontend (`npm run build`) dan salin hasil `dist\index.html` serta `dist\assets\` ke `C:\xampp\sifaskes\public\`.
6. Jalankan verifikasi backend PHP di server (opsional namun sangat disarankan):
   ```bat
   C:\xampp\php\php.exe C:\xampp\sifaskes-src\php-api\tests\ReliabilityAndSecurityTest.php
   ```
7. Arahkan pengguna kantor melakukan *hard refresh* browser (`Ctrl + F5`) agar aset antarmuka terbaru termuat penuh.

---

## 8. Panduan Operasional Pengguna
Untuk petunjuk pemakaian harian sesuai peran masing-masing (**Super Admin**, **Admin**, dan **Teknisi**), silakan merujuk ke dokumen `docs/PANDUAN_PENGGUNA.md`.

