# Tahap 03 — Build Frontend & Susun Struktur Folder Server

## 1. Build Frontend Statis (Offline-Ready)
Lakukan pada komputer yang terpasang **Node.js (v20+)**:
1. Di folder proyek SIFASKES, salin `.env.example` menjadi `.env` dan sesuaikan opsi LAN berikut:
   ```dotenv
   VITE_DEFAULT_MAP_SOURCE="auto"
   VITE_LOCAL_TILE_URL="./tiles/{z}/{x}/{y}.png"
   VITE_ENABLE_GOOGLE_SHEETS="true"   # ubah ke "false" untuk LAN murni offline
   ```
2. Jalankan perintah build:
   ```bash
   npm install
   npm run build
   ```
   Hasil build statis siap pakai (tanpa CDN maupun font eksternal) terbentuk di folder `dist\`.

## 2. Susun Folder `C:\xampp\sifaskes\` (Terpisah dari Webroot Publik)
1. Salin **seluruh isi** `php-api\` dari proyek ke `C:\xampp\sifaskes\`.
2. Salin **seluruh isi** `dist\` ke `C:\xampp\sifaskes\public\` (**jangan menimpa** berkas `index.php` dan `.htaccess` yang sudah ada di `public\`).
3. Pastikan susunan akhirnya seperti berikut:
   ```text
   C:\xampp\sifaskes\
   ├── config\
   │   ├── .htaccess
   │   └── database.php          <-- DI LUAR folder public/
   ├── scripts\
   │   ├── backup_cli.php
   │   └── run_scheduled_backup.bat
   ├── src\                      <-- DI LUAR folder public/
   ├── storage\                  <-- Foto, dokumen, cadangan, log (DI LUAR public/)
   └── public\                   <-- Satu-satunya folder yang diakses Apache
       ├── .htaccess
       ├── index.php
       ├── index.html            (hasil build dist\)
       ├── assets\               (hasil build dist\assets\)
       └── tiles\                (opsional: tile peta lokal {z}\{x}\{y}.png)
   ```

## 3. Buat Berkas Koneksi Database (`config\database.php`)
Salin `C:\xampp\sifaskes\config\database.example.php` menjadi `C:\xampp\sifaskes\config\database.php` lalu isi kredensial user non-root dari **Tahap 02**:
```php
<?php
declare(strict_types=1);

return [
    'host' => '127.0.0.1',
    'port' => '3306',
    'database' => 'sifaskes',
    'username' => 'sifaskes_app_user',
    'password' => 'GantiDenganSandiKuatAnda!',
    'charset' => 'utf8mb4',
];
```
