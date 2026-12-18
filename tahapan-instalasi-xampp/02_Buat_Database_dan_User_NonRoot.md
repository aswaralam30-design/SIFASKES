# Tahap 02 — Membuat Database & User MySQL Non-Root

> **Catatan:** Jika Anda menjalankan **`JALANKAN_INSTALER_OTOMATIS.bat`**, tahap ini dikerjakan otomatis oleh skrip. Gunakan panduan ini bila mengerjakan manual atau memeriksa hasil instalasi.

## 1. Impor Skema Database Awal
Jalankan perintah berikut dari Command Prompt di server (sesuaikan lokasi folder proyek):
```bat
C:\xampp\mysql\bin\mysql.exe -u root -p < D:\source-sifaskes\database\schema.sql
```
*(Atau buka `http://127.0.0.1/phpmyadmin`, lalu impor berkas `database/schema.sql`).*

Langkah ini otomatis membuat database **`sifaskes`** berisi struktur tabel lengkap, 3 peran resmi (`super_admin`, `admin`, `teknisi`), 24 kabupaten/kota Sulawesi Selatan, kategori & subkategori fasilitas, instansi, serta 182 ruas jalan nasional.

## 2. Buat User MySQL Khusus Aplikasi (Bukan `root`)
Jalankan perintah SQL berikut pada phpMyAdmin (tab **SQL**) atau MySQL CLI:
```sql
CREATE USER IF NOT EXISTS 'sifaskes_app_user'@'localhost' IDENTIFIED BY 'GantiDenganSandiKuatAnda!';
CREATE USER IF NOT EXISTS 'sifaskes_app_user'@'127.0.0.1' IDENTIFIED BY 'GantiDenganSandiKuatAnda!';

GRANT SELECT, INSERT, UPDATE, DELETE, LOCK TABLES, EXECUTE
  ON `sifaskes`.*
  TO 'sifaskes_app_user'@'localhost';

GRANT SELECT, INSERT, UPDATE, DELETE, LOCK TABLES, EXECUTE
  ON `sifaskes`.*
  TO 'sifaskes_app_user'@'127.0.0.1';

FLUSH PRIVILEGES;
```

## 3. Batasi Akses phpMyAdmin (Disarankan)
Buka `C:\xampp\apache\conf\extra\httpd-xampp.conf` dan pastikan bagian `<Directory "C:/xampp/phpMyAdmin">` menggunakan `Require local` agar phpMyAdmin hanya dapat dibuka dari komputer server saja, bukan dari PC karyawan lain di LAN.
