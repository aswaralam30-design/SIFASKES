<?php
declare(strict_types=1);

/**
 * Skrip CLI Pencadangan Otomatis SIFASKES (untuk Windows Task Scheduler di server XAMPP)
 *
 * Pemakaian:
 *   C:\xampp\php\php.exe php-api\scripts\backup_cli.php --dest=D:\Backup_SIFASKES
 *   atau atur environment variable SIFASKES_AUTO_BACKUP_DIR=D:\Backup_SIFASKES
 *
 * Skrip ini:
 *   1. Membuat cadangan penuh database + berkas media ke folder storage/backups
 *   2. Menyalin berkas cadangan tersebut ke folder tujuan sekunder (--dest)
 *   3. Menghapus otomatis cadangan lama bila jumlahnya melebihi 14 salinan terbaru
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit("Akses ditolak. Skrip ini hanya boleh dijalankan melalui PHP CLI.\n");
}

$rootDir = dirname(__DIR__);
require_once $rootDir . '/src/Database.php';
require_once $rootDir . '/src/Helpers.php';
require_once $rootDir . '/src/BackupService.php';

$destDir = trim((string)(getenv('SIFASKES_AUTO_BACKUP_DIR') ?: ''));
foreach (array_slice($argv ?? [], 1) as $arg) {
    if (str_starts_with($arg, '--dest=')) {
        $destDir = trim(substr($arg, 7));
    } elseif (!str_starts_with($arg, '--') && $destDir === '') {
        $destDir = trim($arg);
    }
}

if ($destDir === '') {
    $destDir = dirname($rootDir) . DIRECTORY_SEPARATOR . 'sifaskes-external-backups';
}

try {
    $pdo = Database::connect();
    $res = BackupService::runScheduledCliBackup($pdo, $destDir);
    logAudit(
        $pdo,
        null,
        'Cadangan Otomatis Terjadwal',
        'backups',
        $res['backup_code'],
        "Cadangan CLI otomatis '{$res['file_name']}' tersimpan ke '{$res['external_path']}' (retensi maks 14 salinan)"
    );

    echo "[OK] Cadangan otomatis berhasil dibuat: {$res['file_name']} (" . number_format((int)$res['file_size']) . " byte)\n";
    echo "     Salinan utama   : {$res['primary_path']}\n";
    echo "     Salinan sekunder: {$res['external_path']}\n";
    if (!empty($res['pruned_primary']) || !empty($res['pruned_external'])) {
        $totalPruned = count($res['pruned_primary']) + count($res['pruned_external']);
        echo "     Retensi         : {$totalPruned} berkas cadangan lama (> 14 salinan) dihapus.\n";
    }
    exit(0);
} catch (Throwable $e) {
    logServerException('backup_cli', $e);
    fwrite(STDERR, "[GAGAL] Pencadangan otomatis gagal: {$e->getMessage()}\n");
    exit(1);
}
