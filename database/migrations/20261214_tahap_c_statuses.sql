-- Migrasi aman untuk database MySQL/MariaDB SIFASKES yang sudah berjalan
-- Menambahkan opsi kondisi 'Belum Disurvei' dan status verifikasi 'Perlu Verifikasi'
-- tanpa mengubah atau menghapus baris inventarisasi yang sudah ada.

ALTER TABLE `facilities`
  MODIFY COLUMN `condition_status` ENUM(
    'Baik',
    'Rusak Ringan',
    'Rusak Sedang',
    'Rusak Berat',
    'Hilang',
    'Belum Disurvei',
    'Rusak ringan',
    'Rusak sedang',
    'Rusak berat',
    'Tidak berfungsi',
    'Belum diperiksa'
  ) NOT NULL DEFAULT 'Baik',
  MODIFY COLUMN `verification_status` ENUM(
    'Terverifikasi',
    'Belum Diverifikasi',
    'Perlu Verifikasi',
    'Perlu Perbaikan Data'
  ) NOT NULL DEFAULT 'Belum Diverifikasi';
