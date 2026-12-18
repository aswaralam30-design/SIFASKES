# Tahap 06 — Backup Otomatis Harian & Prosedur Restore Data

## 1. Uji Backup Otomatis CLI (Maksimal 14 Salinan)
1. Siapkan folder cadangan pada drive/partisi terpisah, misalnya `D:\Backup_SIFASKES`.
2. Pastikan isi `C:\xampp\sifaskes\scripts\run_scheduled_backup.bat` menunjuk ke `BACKUP_DEST=D:\Backup_SIFASKES` dan PHP `C:\xampp\php\php.exe`.
3. Jalankan uji manual melalui Command Prompt (Administrator):
   ```bat
   C:\xampp\sifaskes\scripts\run_scheduled_backup.bat
   ```
   Pastikan muncul pesan **`[OK] Cadangan otomatis berhasil dibuat`** dan berkas `.json` terbentuk di:
   - `C:\xampp\sifaskes\storage\backups\` (cadangan utama, maks 14 berkas terbaru)
   - `D:\Backup_SIFASKES\` (salinan kedua, maks 14 berkas terbaru)

## 2. Daftarkan Jadwal Harian di Windows Task Scheduler
Jalankan perintah berikut sekali di Command Prompt (**Run as administrator**):
```bat
schtasks /create /tn "SIFASKES_Backup_Harian" /tr "C:\xampp\sifaskes\scripts\run_scheduled_backup.bat" /sc DAILY /st 23:00 /ru SYSTEM /f
```
Setiap malam pukul `23:00`, server otomatis mencadangkan database beserta seluruh foto dan dokumen, menyalin ke folder sekunder, dan menghapus berkas yang lebih dari 14 salinan terbaru.

## 3. Backup Manual & Cara Restore (Super Admin)
- **Backup Manual:** Buka menu **Backup, Pemulihan & XAMPP** -> klik **Buat Backup Baru** -> unduh arsip `.json` ke hard disk eksternal / NAS kantor.
- **Restore Data:** Di menu yang sama, unggah berkas cadangan `.json`. Server PHP otomatis memvalidasi integritas struktur/kolom terlebih dahulu, membuat cadangan pra-restore (`AUTO-PRERESTORE-*.json`), lalu memulihkan data dalam satu transaksi PDO yang aman (otomatis *rollback* bila terjadi error).
