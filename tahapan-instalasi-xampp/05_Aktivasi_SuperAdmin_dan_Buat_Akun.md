# Tahap 05 — Aktivasi Super Admin Pertama & Akses dari PC Kantor Lain

## 1. Aktivasi Akun Super Admin Pertama
1. Buka browser di server atau PC LAN kantor ke alamat:
   `http://<IP-Server-XAMPP>/sifaskes/` (contoh: `http://192.168.1.10/sifaskes/`).
2. Saat database masih kosong, halaman otomatis menampilkan formulir **Aktivasi Super Admin Awal**.
3. Isi formulir:
   - **Token Aktivasi Server (`BOOTSTRAP_TOKEN`)**: sesuai nilai di `httpd-sifaskes.conf` (atau lihat sementara pada `C:\xampp\sifaskes\config\INFO_AKTIVASI_AWAL.txt`).
   - **Username**, **Nama Lengkap**, dan **Kata Sandi** (minimal 8 karakter).
4. Setelah berhasil login, segera hapus berkas sementara `C:\xampp\sifaskes\config\INFO_AKTIVASI_AWAL.txt` jika ada. Fitur aktivasi awal otomatis terkunci permanen.

## 2. Buat Akun Admin dan Teknisi
1. Masuk sebagai **Super Admin** -> buka menu **Pengguna & Hak Akses**.
2. Tambahkan akun untuk staf **Admin** (pengelola data & verifikasi) dan **Teknisi** (petugas survei & pemeliharaan lapangan).

## 3. Cara Akses & Login dari PC atau HP Lain di Kantor
- Pastikan perangkat terhubung ke jaringan LAN/Wi-Fi kantor yang IP-nya masuk dalam aturan `Require ip` pada **Tahap 04**.
- Buka alamat `http://<IP-Server-XAMPP>/sifaskes/` (jangan gunakan `localhost` dari PC lain).
- Semua pengguna melihat data inventarisasi yang sama secara terpusat dari MySQL server XAMPP.
- Untuk petunjuk tugas masing-masing peran, baca `docs/PANDUAN_PENGGUNA.md`.
