# Panduan Pengguna SIFASKES
**Sistem Informasi Fasilitas Keselamatan Jalan — BPTD Kelas II Sulawesi Selatan**

Aplikasi ini digunakan secara terpusat di jaringan lokal kantor (LAN) serta mendukung pengisian survei lapangan secara *offline* dengan penyimpanan draf otomatis di perangkat. Hak akses dibagi ke dalam **tiga peran resmi**: **Super Admin**, **Admin**, dan **Teknisi**.

---

## Ringkasan Hak Akses Peran

| Fitur / Modul | Super Admin | Admin | Teknisi |
| :--- | :---: | :---: | :---: |
| Dashboard, Peta Digital & Analisis | Ya | Ya | Ya |
| Kualitas Data & Daftar Kekurangan | Ya | Ya | Lihat |
| Tambah / Edit / Hapus Data Fasilitas & Ruas Jalan | Ya | Ya | Lihat |
| Verifikasi Status (`Terverifikasi` / `Perlu Verifikasi`) | Ya | Ya | Tidak |
| Impor Excel/CSV & Ekspor Laporan PDF/Excel | Ya | Ya | Tidak |
| Pemeriksaan Kondisi & Catat Hasil Pemeliharaan | Ya | Ya | Ya |
| Catat Kerusakan Baru & Kelola Jadwal Pemeliharaan | Ya | Ya | Lihat/Update |
| Riwayat Aktivitas Audit | Ya | Ya | Tidak |
| Manajemen Pengguna & Hak Akses | Ya | Tidak | Tidak |
| Backup & Restore Sistem | Ya | Tidak | Tidak |

---

## 1. Panduan Super Admin
**Tanggung jawab utama:** Pengelolaan akun pengguna, keamanan sistem, pencadangan/pemulihan database, serta pengawasan penuh seluruh data aset.

1. **Aktivasi Awal & Manajemen Pengguna (`Pengguna & Hak Akses`)**
   - Saat server baru dipasang, aktifkan akun Super Admin pertama memakai **Token Aktivasi Server (`BOOTSTRAP_TOKEN`)**.
   - Buat akun untuk **Admin** (staf pengelola data kantor) dan **Teknisi** (petugas survei/perbaikan lapangan), lengkapi NIP dan kontak, serta nonaktifkan akun jika pegawai sudah tidak bertugas.
2. **Menjaga Kepatuhan & Kualitas Data (`Kualitas Data`)**
   - Pantau persentase kelengkapan koordinat, ruas jalan, STA, kecamatan, merek/model, tahun, dan data teknis per kategori maupun per 24 kabupaten/kota.
   - Jika terdapat peringatan data berstatus **Terverifikasi** namun koordinat, ruas jalan, atau kondisi fisiknya masih kosong/belum disurvei, gunakan tombol **Kembalikan ke Perlu Verifikasi** sebelum survei lapangan melengkapinya.
   - Ekspor daftar kekurangan ke Excel sebagai bahan penugasan tim lapangan.
3. **Backup & Pemulihan Data (`Backup, Pemulihan & XAMPP`)**
   - Buat backup manual **Paket Lengkap** sebelum perubahan data besar dan simpan salinannya di penyimpanan eksternal kantor.
   - Pastikan tugas terjadwal harian Windows Task Scheduler (`run_scheduled_backup.bat`) berjalan normal dan menyalin cadangan ke folder tujuan kedua (maksimal 14 salinan terbaru tersimpan otomatis).
   - Gunakan menu **Pemulihan Data (Restore)** hanya dengan berkas cadangan `.json` resmi; sistem otomatis membuat cadangan pra-restore sebelum memulihkan data.
4. **Audit Sistem (`Riwayat Aktivitas Audit`)**
   - Tinjau catatan aktivitas login, perubahan data fasilitas, impor massal, penghapusan, serta backup/restore secara berkala.

---

## 2. Panduan Admin
**Tanggung jawab utama:** Pengelolaan master ruas jalan nasional, inventarisasi fasilitas keselamatan jalan, validasi/verifikasi data, penjadwalan pemeliharaan, dan pelaporan.

1. **Master Data & Ruas Jalan Nasional (`Ruas Jalan Nasional Sulsel` & `Wilayah & Kewenangan Aset`)**
   - Pastikan daftar 182 ruas jalan nasional serta data koridor GIS selalu mutakhir.
   - Gunakan fitur impor CSV/GeoJSON/KML apabila ada pembaruan geometri ruas dari BBPJN Sulawesi Selatan.
2. **Inventarisasi & Impor Massal (`Inventarisasi Umum` / Modul APILL, CCTV, ZoSS, PJU)**
   - Untuk menambah data banyak via Excel, **unduh terlebih dahulu Template Excel sesuai kategori** dari modal *Impor Excel* agar kolom teknis sesuai.
   - Pastikan seluruh koordinat berada di wilayah **Sulawesi Selatan**. Baris di luar wilayah akan ditolak otomatis dan dapat diunduh lewat **Unduh Laporan Baris Gagal (.xlsx)**.
   - Kolom kondisi fisik yang dibiarkan kosong saat impor otomatis dicatat sebagai **Belum Disurvei** (bukan *Baik*), agar tidak menimbulkan data palsu.
   - Gunakan fitur pengisian massal atau pemilih koordinat peta untuk melengkapi titik lokasi dan memilih ruas jalan terdekat.
3. **Aturan Verifikasi Data**
   - Status **Terverifikasi** hanya dapat diberikan jika **koordinat Sulawesi Selatan**, **ruas jalan nasional**, dan **kondisi fisik hasil survei (bukan Belum Disurvei)** sudah terisi lengkap.
   - Pantau menu **Kualitas Data** secara berkala dan kembalikan aset dengan data kosong ke status **Perlu Verifikasi** bila perlu ditinjau ulang.
4. **Pemantauan Kerusakan, Penjadwalan & Laporan**
   - Tindak lanjuti temuan kerusakan dari teknisi melalui menu **Kerusakan & Rekomendasi** dan tugaskan perbaikan di **Jadwal Pemeliharaan** serta **Perbaikan & Pemeliharaan**.
   - Cetak atau ekspor laporan inventarisasi, kerusakan, dan progres pemeliharaan di menu **Laporan PDF & Excel**.

---

## 3. Panduan Teknisi
**Tanggung jawab utama:** Survei kondisi aset di lapangan, pelaporan hasil pemeriksaan, pelaksanaan perbaikan, dan sinkronisasi data lapangan saat koneksi kembali tersedia.

1. **Peta Digital & Pencarian Aset Lapangan (`Peta Digital Fasilitas`)**
   - Gunakan peta untuk menemukan titik aset dan ruas jalan nasional di sekitar lokasi kerja.
   - Jika kantor menggunakan peta lokal (*offline*), pilih sumber **Peta Lokal** pada pengaturan peta di layar apabila internet tidak tersedia.
2. **Pemeriksaan Kondisi Lapangan (`Pemeriksaan Kondisi`)**
   - Pilih fasilitas yang disurvei (atau cari menggunakan kode inventarisasi), catat tanggal pemeriksaan, kondisi fisik nyata (*Baik*, *Rusak Ringan*, *Rusak Sedang*, *Rusak Berat*, atau *Hilang*), status operasional, serta unggah foto kondisi lapangan (maksimal 10 MB, format JPG/PNG/WebP).
   - Khusus **APILL**, lengkapi data jumlah tiang, lampu, jumlah fase, waktu siklus, dan durasi tiap fase sesuai kondisi pengontrol di simpang.
3. **Mode Lapangan Offline & Antrean Sinkronisasi**
   - Saat berada di lokasi tanpa sinyal/jaringan kantor, formulir pemeriksaan dan perbaikan otomatis menyimpan **draf lokal** dan memasukkan pengiriman ke **Antrean Lapangan** di perangkat.
   - Ketika perangkat kembali terhubung ke jaringan Wi-Fi/LAN kantor, buka indikator **Lapangan** di bagian atas aplikasi dan klik **Sinkronkan Semua** agar data otomatis terkirim ke server.
4. **Pelaksanaan Perbaikan (`Perbaikan & Pemeliharaan` & `Jadwal Pemeliharaan`)**
   - Lihat daftar pekerjaan dan jadwal rutin yang ditugaskan kepada Anda.
   - Perbarui progres pekerjaan menjadi *Dalam proses* atau *Selesai*, catat material yang digunakan, kondisi akhir setelah perbaikan, lalu lampirkan foto dokumentasi hasil pekerjaan.
5. **Keamanan Akun Mandiri**
   - Segera ubah kata sandi bawaan Anda setelah login pertama kali melalui menu profil di pojok kanan atas (**Ubah Kata Sandi**).
