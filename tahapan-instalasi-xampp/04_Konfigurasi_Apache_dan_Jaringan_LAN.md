# Tahap 04 — Konfigurasi Apache, Pembatasan LAN, dan Firewall

## 1. Aktifkan Modul Apache yang Diperlukan
Buka `C:\xampp\apache\conf\httpd.conf` dan pastikan 3 baris ini **tidak** diawali tanda `#`:
```apache
LoadModule rewrite_module modules/mod_rewrite.so
LoadModule setenvif_module modules/mod_setenvif.so
LoadModule headers_module modules/mod_headers.so
```

## 2. Buat Berkas Konfigurasi `httpd-sifaskes.conf`
Buat berkas baru `C:\xampp\apache\conf\extra\httpd-sifaskes.conf` berisi:
```apache
Alias /sifaskes "C:/xampp/sifaskes/public"

<Directory "C:/xampp/sifaskes/public">
    Options -Indexes +FollowSymLinks
    AllowOverride All
    # Wajib index.html lebih dulu agar browser membuka tampilan React, bukan index.php
    DirectoryIndex index.html index.php

    # Batasi akses hanya untuk server lokal dan subnet IP LAN kantor
    # Ubah 192.168.1.0/24 sesuai segmen IP LAN kantor Anda
    Require ip 127.0.0.1 ::1 192.168.1.0/24

    SetEnv APP_ENV "production"
    SetEnv SESSION_SECRET "ISI_TEKS_ACAK_MINIMAL_32_KARAKTER_UNIK"
    SetEnv BOOTSTRAP_TOKEN "ISI_TOKEN_AKTIVASI_SUPER_ADMIN_AWAL"
    SetEnv SIFASKES_DB_CONFIG "C:/xampp/sifaskes/config/database.php"
    SetEnv SIFASKES_STORAGE_DIR "C:/xampp/sifaskes/storage"
</Directory>

<Directory "C:/xampp/sifaskes/config">
    Require all denied
</Directory>
<Directory "C:/xampp/sifaskes/src">
    Require all denied
</Directory>
<Directory "C:/xampp/sifaskes/storage">
    Require all denied
</Directory>
<Directory "C:/xampp/sifaskes/scripts">
    Require all denied
</Directory>
```
Lalu tambahkan baris berikut di bagian paling bawah `C:\xampp\apache\conf\httpd.conf`:
```apache
Include "conf/extra/httpd-sifaskes.conf"
```

## 3. Uji Konfigurasi & Restart Apache
1. Jalankan di Command Prompt:
   ```bat
   C:\xampp\apache\bin\httpd.exe -t
   ```
   Pastikan hasilnya **`Syntax OK`**.
2. Di **XAMPP Control Panel**, klik **Stop** lalu **Start** pada **Apache**.

## 4. Atur Windows Firewall pada Komputer Server
- Izinkan koneksi masuk **Port 80 (Apache HTTP Server)** khusus untuk profil jaringan **Private / Domain** (jaringan kantor), dan **jangan** membuka port **3306 (MySQL)** maupun *port forwarding* ke internet publik.
