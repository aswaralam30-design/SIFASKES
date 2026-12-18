# Tahap 07 — Memperbarui Aplikasi Tanpa Menghapus Data Lama

Ikuti urutan ini setiap kali melakukan pembaruan versi SIFASKES pada server XAMPP yang sudah beroperasi:

1. **Buat Cadangan Penuh Sebelum Update**
   - Jalankan `C:\xampp\sifaskes\scripts\run_scheduled_backup.bat` atau buat cadangan manual *Paket Lengkap* dari menu **Super Admin**.
2. **Lindungi Data & Konfigurasi Produksi**
   - **JANGAN** menimpa atau menghapus folder/berkas berikut:
     - `C:\xampp\sifaskes\config\database.php`
     - `C:\xampp\sifaskes\storage\` *(berisi foto, dokumen, backup, log, dan `.auth_secret`)*
     - `C:\xampp\sifaskes\public\tiles\` *(jika menggunakan tile peta offline)*
3. **Jalankan Migrasi SQL Aman (Jika Ada Perubahan Database)**
   - **Jangan** mengimpor ulang `database/schema.sql` jika tabel sudah berisi data. Jalankan berkas migrasi di folder `database/migrations/`, contoh:
     ```bat
     C:\xampp\mysql\bin\mysql.exe -u sifaskes_app_user -p sifaskes < D:\source-sifaskes\database\migrations\20261214_tahap_c_statuses.sql
     ```
4. **Perbarui Berkas Program & Frontend**
   - Salin pembaruan `php-api\src\`, `php-api\scripts\`, dan `php-api\public\index.php` ke `C:\xampp\sifaskes\`.
   - Jalankan `npm run build` pada folder proyek terbaru lalu salin `dist\index.html` serta `dist\assets\` ke `C:\xampp\sifaskes\public\`.
5. **Verifikasi Akhir**
   - Jalankan uji backend PHP (jika `pdo_sqlite` aktif di PHP CLI):
     ```bat
     C:\xampp\php\php.exe D:\source-sifaskes\php-api\tests\ReliabilityAndSecurityTest.php
     ```
   - Minta pengguna kantor menekan **`Ctrl + F5`** pada browser agar versi antarmuka terbaru termuat penuh.
