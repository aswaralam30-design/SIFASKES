# Tahapan Menjalankan SIFASKES Hingga Siap Pakai di XAMPP
**BPTD Kelas II Sulawesi Selatan — Jaringan Lokal Kantor (LAN)**

Ikuti berkas di dalam folder ini secara berurutan dari **01 sampai 07**, atau gunakan peluncur otomatis **`JALANKAN_INSTALER_OTOMATIS.bat`** (klik kanan -> *Run as administrator*).

## Daftar Tahapan
1. **`01_Persiapan_XAMPP_dan_PHP.md`** — Pemasangan XAMPP (PHP 8.1+), ekstensi `php.ini`, IP statis server, dan menyalakan Apache + MySQL.
2. **`02_Buat_Database_dan_User_NonRoot.md`** — Impor `database/schema.sql` dan pembuatan akun MySQL non-root (`sifaskes_app_user`).
3. **`03_Build_Frontend_dan_Susun_Folder.md`** — Build frontend (`npm run build`), penyusunan `C:\xampp\sifaskes\` (memisahkan `public/` dari `config/`, `src/`, `storage/`), serta pembuatan `database.php`.
4. **`04_Konfigurasi_Apache_dan_Jaringan_LAN.md`** — Pengaturan Apache (`Alias /sifaskes`, pembatasan subnet IP kantor, variabel keamanan `SESSION_SECRET` & `BOOTSTRAP_TOKEN`), uji `httpd.exe -t`, dan aturan Windows Firewall LAN.
5. **`05_Aktivasi_SuperAdmin_dan_Buat_Akun.md`** — Aktivasi akun Super Admin pertama, pembuatan akun Admin & Teknisi, serta akses dari komputer lain di jaringan kantor.
6. **`06_Backup_Otomatis_dan_Restore.md`** — Pengaturan jadwal backup otomatis harian via Windows Task Scheduler (retensi maksimal 14 salinan) dan prosedur Restore.
7. **`07_Pembaruan_Aplikasi_Tanpa_Hapus_Data.md`** — Langkah memperbarui versi aplikasi dan skema database tanpa kehilangan data lama.

## Referensi Tambahan
- Panduan operasional harian **Super Admin, Admin, dan Teknisi**: `docs/PANDUAN_PENGGUNA.md`
- Panduan teknis ringkas XAMPP: `php-api/README_XAMPP.md`
