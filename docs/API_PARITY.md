# Dokumen Kesetaraan API (Node.js/Express vs PHP/MySQL)

Dokumen ini memetakan seluruh endpoint `/api/*` antara backend utama **Node.js + Express + SQLite** (`server/`) dan backend alternatif **PHP 8.1+ + PDO MySQL** (`php-api/`) pada aplikasi **SIFASKES – BPTD Kelas II Sulawesi Selatan**.

---

## Ringkasan Aturan Keamanan & Peran Aktif

Kedua backend menerapkan aturan dasar yang sama:
- **Peran Aktif (RBAC)**: `super_admin`, `admin`, `teknisi` (peran `operator` telah dihapus di Node maupun PHP).
- **Autentikasi**: Bearer JWT HS256 (`Authorization: Bearer <token>`), tanpa dukungan token pada query string `?token=`.
- **Unduhan Media & Cadangan**: Menggunakan token sekali pakai berumur pendek (maksimal 60 detik) melalui `POST /api/files/token` (`?ft=...`).
- **Bootstrap Super Admin Pertama**: Wajib menyertakan `bootstrap_token` yang cocok dengan variabel lingkungan `BOOTSTRAP_TOKEN`.
- **Pembatasan Percobaan Login**: Dihitung terpisah per `username` dan per `IP` pada tabel database `login_rate_limits`.
- **Keamanan Berkas**: Validasi *magic bytes* pada unggahan foto/dokumen serta header `X-Content-Type-Options: nosniff` dan `Content-Disposition` saat menyajikan file.

---

## Pemetaan Endpoint & Status Kesetaraan

Keterangan Status:
- **Setara**: Jalur, otorisasi peran (RBAC), validasi utama, transaksi database, dan bentuk respons telah diselaraskan.
- **Belum Setara (Sebagian)**: Endpoint tersedia di kedua backend, tetapi masih terdapat perbedaan struktur submodul/validasi spesifik.
- **Khusus Node**: Hanya tersedia pada backend Node.js/SQLite.
- **Khusus PHP**: Hanya tersedia pada backend PHP/MySQL.

### 1. Autentikasi & Manajemen Pengguna

| Metode | Endpoint | Hak Akses | Status Kesetaraan | Catatan Perilaku |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/auth/status` | Publik / Opsional Token | **Setara** | Mengembalikan `needs_bootstrap` dan profil pengguna aktif bila token valid. |
| `POST` | `/api/auth/bootstrap` | Publik (hanya saat `users` kosong) | **Setara** | Memvalidasi `BOOTSTRAP_TOKEN` secara *timing-safe*, membuat `super_admin` pertama, dan menerbitkan JWT. |
| `POST` | `/api/auth/login` | Publik (terbatas rate limit) | **Setara** | Rate limit terpisah per `username` dan `IP` di tabel `login_rate_limits`. |
| `POST` | `/api/auth/change-password` | Semua peran terautentikasi | **Setara** | Memverifikasi sandi lama, minimal 8 karakter untuk sandi baru. |
| `POST` | `/api/auth/logout` | Semua peran terautentikasi | **Setara** | Mencatat log audit keluar sistem. |
| `GET` | `/api/users` | Semua peran terautentikasi | **Setara** | Daftar akun pengguna beserta nama peran. |
| `POST` | `/api/users` | `super_admin` | **Setara** | Membuat akun dengan peran `super_admin`, `admin`, atau `teknisi`. |
| `PATCH` | `/api/users/:id` | `super_admin` | **Setara** | Memperbarui profil, peran, status aktif, atau reset kata sandi. |
| `POST` | `/api/users/:id/photo` | `super_admin` | **Setara** | Validasi magic bytes gambar (JPEG/PNG/WebP), menyimpan ke `storage/photos`. |
| `DELETE` | `/api/users/:id/photo` | `super_admin` | **Setara** | Menghapus foto profil pengguna dan memperbarui kolom `photo_path`. |

### 2. Data Referensi & Ruas Jalan Nasional

| Metode | Endpoint | Hak Akses | Status Kesetaraan | Catatan Perilaku |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/reference` | Semua peran terautentikasi | **Setara** | Mengembalikan peran (`super_admin`, `admin`, `teknisi`), kabupaten/kota, instansi, kategori/subkategori, sekolah, sumber ruas, dan status. |
| `GET` | `/api/districts` | Semua peran terautentikasi | **Khusus PHP** | Daftar kab/kota langsung; pada Node sudah tercakup dalam `/api/reference`. |
| `GET` | `/api/road-segments` | Semua peran terautentikasi | **Setara** | Daftar 182 ruas jalan nasional beserta koordinat/geometri. |
| `POST` | `/api/road-segments` | `super_admin`, `admin` | **Setara** | Menambah ruas jalan baru dan mencatat riwayat `road_segment_history`. |
| `PATCH` | `/api/road-segments/:id` | `super_admin`, `admin` | **Setara** | Memperbarui data/geometri ruas jalan dan mencatat perubahan di riwayat. |
| `POST` | `/api/road-segments/import` | `super_admin`, `admin` | **Setara** | Impor massal ruas jalan dalam satu transaksi database (`BEGIN/COMMIT/ROLLBACK`), mencatat batch `road_segment_imports` dan `road_segment_history`. |
| `POST` | `/api/road-segments/import-gis` | `super_admin`, `admin` | **Setara** | Memperbarui kolom `geometry_json` ruas jalan berdasarkan fitur LineString/MultiLineString hasil parsing GIS. |

### 3. Inventarisasi Fasilitas & Submodul Teknis

| Metode | Endpoint | Hak Akses | Status Kesetaraan | Catatan Perilaku |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/facilities` | Semua peran terautentikasi | **Belum Setara (Sebagian)** | Node memakai `module_key='cctv'` dan relasi `apill_facility_id` pada `cctv_cameras`; PHP masih membaca `module_key='atcs_cctv'` dan `atcs_locations` sebagai fallback legacy. |
| `GET` | `/api/facilities/integrity-check` | Semua peran terautentikasi | **Setara** | Memeriksa duplikasi kode/koordinat berdekatan serta status verifikasi. |
| `POST` | `/api/facilities` | `super_admin`, `admin` | **Belum Setara (Sebagian)** | Node memvalidasi kepemilikan `subcategory_id` terhadap `category_id` dan kewajiban tautan `apill_facility_id` untuk kategori CCTV/ATCS; PHP belum menerapkan validasi ketat tautan CCTV–APILL tersebut. |
| `PATCH` | `/api/facilities/:id` | `super_admin`, `admin` | **Belum Setara (Sebagian)** | Keduanya telah memvalidasi koordinat Sulsel dan mencatat snapshot `facility_history`, namun penanganan pembaruan submodul CCTV vs ATCS legacy masih berbeda seperti pada `POST`. |
| `DELETE` | `/api/facilities/:id` | `super_admin` | **Setara** | Menghapus aset beserta entri relasional anak secara *cascade*. |
| `POST` | `/api/facilities/import` | `super_admin`, `admin` | **Setara** | Validasi baris per baris (kode unik, kab/kota, koordinat Sulsel, tahun, `import_source`), transaksi DB, serta penulisan otomatis baris `traffic_lights` untuk kategori APILL. |
| `POST` | `/api/facilities/import-gis-points` | `super_admin`, `admin` | **Setara** | Impor/pembaruan koordinat aset dari titik GeoJSON/KML dengan validasi batas geografis Sulawesi Selatan. |
| `POST` | `/api/zoss/:zossLocationId/items` | `super_admin`, `admin` | **Setara** | Menambah komponen fasilitas pendukung ZoSS. |
| `POST` | `/api/atcs/:atcsLocationId/devices` | `super_admin`, `admin` | **Khusus PHP** | Endpoint legacy perangkat ATCS (di Node fitur ATCS telah digabungkan ke `controller_type` pada modul APILL). |

### 4. Inspeksi, Kerusakan, Pemeliharaan, Jadwal, & Berkas

| Metode | Endpoint | Hak Akses | Status Kesetaraan | Catatan Perilaku |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/inspections` | Semua peran terautentikasi | **Setara** | Riwayat inspeksi lapangan. |
| `POST` | `/api/inspections` | `super_admin`, `admin`, `teknisi` | **Setara** | Menyimpan inspeksi baru dalam transaksi + memperbarui kondisi aset (`facilities`) + log riwayat aset. |
| `PATCH` | `/api/inspections/:id` | `super_admin`, `admin`, `teknisi` | **Setara** | Memperbarui hasil inspeksi dan kondisi fasilitas terkait. |
| `DELETE` | `/api/inspections/:id` | `super_admin`, `admin` | **Setara** | Menghapus entri inspeksi. |
| `GET` | `/api/damages` | Semua peran terautentikasi | **Setara** | Daftar laporan kerusakan beserta status penanganan. |
| `POST` | `/api/damages` | `super_admin`, `admin`, `teknisi` | **Setara** | Mencatat kerusakan baru + riwayat status awal `Dilaporkan`. |
| `PATCH` | `/api/damages/:id` | `super_admin`, `admin`, `teknisi` | **Setara** | Mengubah detail/keparahan kerusakan. |
| `PATCH` | `/api/damages/:id/status` | `super_admin`, `admin`, `teknisi` | **Setara** | Mengubah status kerusakan dalam transaksi dan menambah `damage_status_history`. |
| `DELETE` | `/api/damages/:id` | `super_admin`, `admin` | **Setara** | Menghapus entri kerusakan. |
| `GET` | `/api/maintenance` | Semua peran terautentikasi | **Setara** | Daftar pekerjaan pemeliharaan lengkap dengan detail material/komponen. |
| `POST` | `/api/maintenance` | `super_admin`, `admin`, `teknisi` | **Setara** | Menyimpan pekerjaan pemeliharaan, detail material, dan pembaruan kondisi aset dalam transaksi. |
| `PATCH` | `/api/maintenance/:id` | `super_admin`, `admin`, `teknisi` | **Setara** | Memperbarui data pemeliharaan serta rincian material. |
| `DELETE` | `/api/maintenance/:id` | `super_admin`, `admin` | **Setara** | Menghapus data pemeliharaan. |
| `GET` | `/api/schedules` | Semua peran terautentikasi | **Setara** | Daftar jadwal pemeliharaan berkala. |
| `POST` | `/api/schedules` | `super_admin`, `admin` | **Setara** | Menambah jadwal pemeliharaan berkala. |
| `PATCH` | `/api/schedules/:id` | `super_admin`, `admin`, `teknisi` | **Setara** | Memperbarui jadwal atau tanggal pelaksanaan terakhir/berikutnya. |
| `DELETE` | `/api/schedules/:id` | `super_admin`, `admin` | **Setara** | Menghapus jadwal pemeliharaan. |
| `GET` | `/api/media` | Semua peran terautentikasi | **Setara** | Daftar metadata foto dan dokumen lampiran. |
| `POST` | `/api/media/upload` | `super_admin`, `admin`, `teknisi` | **Setara** | Validasi *magic bytes*, penyimpanan aman dengan nama acak ke `storage/photos` atau `storage/documents`. |
| `POST` | `/api/files/token` | Semua peran terautentikasi | **Setara** | Menerbitkan token unduhan sekali pakai (`ft`) berumur maksimal 60 detik untuk berkas media atau file backup. |
| `GET` | `/api/files/:bucket/:filename` | Token `ft` sekali pakai | **Setara** | Memverifikasi dan menandai token telah dipakai (`used_at`), mengirim file dengan header `X-Content-Type-Options: nosniff` dan `Content-Disposition`. |

### 5. Log Audit, Cadangan (Backup), & Pemulihan (Restore)

| Metode | Endpoint | Hak Akses | Status Kesetaraan | Catatan Perilaku |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/audit-logs` | `super_admin`, `admin` | **Setara** | Daftar aktivitas audit (maks 250 entri terbaru). |
| `POST` | `/api/audit-logs/export-event` | Semua peran terautentikasi | **Setara** | Mencatat peristiwa ekspor laporan Excel/PDF/GIS ke `audit_logs`. |
| `GET` | `/api/backups` | `super_admin` | **Setara** | Daftar arsip cadangan yang tercatat di database. |
| `POST` | `/api/backups/create` | `super_admin` | **Setara** | Membuat bundle JSON versi `1` (`version: 1`) di `storage/backups` dengan retensi otomatis maksimal 14 berkas terakhir (`BKP-*` / `AUTO-*`). |
| `GET` | `/api/backups/download/:fileName` | Token `ft` sekali pakai (`super_admin`) | **Setara** | Mengunduh file `.json` cadangan dengan token sekali pakai (`ft`). |
| `GET` | `/api/backups/download-sqlite` | `super_admin` | **Khusus Node** | Mengunduh berkas database biner SQLite mentah (`faskesjal.db`). Tidak relevan pada backend PHP/MySQL. |
| `POST` | `/api/backups/restore` | `super_admin` | **Setara** | Validasi skema bundle (versi `1`, whitelist tabel, nama & tipe kolom, path berkas aman) sebelum menyentuh data, membuat cadangan `AUTO-PRERESTORE-*` otomatis, dan menjalankan seluruh penghapusan serta pengisian ulang dalam satu transaksi database (`COMMIT` / `ROLLBACK` penuh). |

---

## Catatan Keandalan Data Tambahan

1. **Migrasi Skema Bernomor**:
   - Backend Node menjalankan migrasi bernomor (`1..8` di `server/migrations.ts`) yang tercatat pada tabel `schema_migrations` dengan `PRAGMA foreign_keys = ON`.
   - Definisi tabel `schema_migrations` juga telah diselaraskan pada `database/schema.sql` untuk lingkungan MySQL/PHP.
2. **Jadwal Cadangan Otomatis Harian (Node)**:
   - Backend Node menjadwalkan cadangan harian otomatis ke `storage/backups/` berdasarkan variabel lingkungan `AUTO_BACKUP_ENABLED`, `AUTO_BACKUP_TIME`, dan `AUTO_BACKUP_RETENTION` (maksimal 14 cadangan terakhir).
   - Pada lingkungan XAMPP/PHP, pencadangan terjadwal dijalankan menggunakan `Task Scheduler` / `cron` dengan memanggil endpoint atau skrip ekspor sesuai kebutuhan host.
