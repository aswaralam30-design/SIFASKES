# Tahap 01 — Persiapan XAMPP, PHP 8.1+, dan IP Server Kantor

## 1. Pasang XAMPP di Komputer Server
1. Pasang **XAMPP** versi dengan **PHP 8.1 atau lebih baru** (disarankan ke `C:\xampp`).
2. Tetapkan **IP LAN Statis** pada komputer server kantor (contoh: `192.168.1.10`) melalui pengaturan *Network Adapter* Windows atau *DHCP Reservation* pada router kantor agar alamat akses aplikasi tidak berubah.

## 2. Aktifkan Ekstensi & Batas Unggahan di `php.ini`
Buka `C:\xampp\php\php.ini` menggunakan Notepad/editor teks, lalu pastikan pengaturan berikut aktif (tidak diawali tanda `;`):
```ini
extension=pdo_mysql
extension=fileinfo
extension=mbstring
extension=openssl
```
*(Opsional: aktifkan juga `extension=pdo_sqlite` hanya jika ingin menjalankan skrip pengujian unit lokal `ReliabilityAndSecurityTest.php`).*

Sesuaikan batas ukuran unggahan foto/dokumen (aplikasi membatasi maksimal 10 MB per berkas):
```ini
upload_max_filesize = 12M
post_max_size = 32M
memory_limit = 256M
```

## 3. Nyalakan Layanan XAMPP
1. Buka **XAMPP Control Panel** (sebagai Administrator).
2. Klik **Start** pada modul **Apache** dan **MySQL**.
3. Pastikan keduanya berstatus hijau (*Running*) sebelum lanjut ke **Tahap 02**.
