<?php
declare(strict_types=1);

final class BackupService
{
    public const BUNDLE_VERSION = 1;
    public const MAX_RETENTION = 14;

    public const TABLES_ORDER = [
        'roles', 'users', 'districts', 'road_segment_sources', 'road_segment_imports',
        'road_segments', 'road_segment_history', 'institutions', 'locations', 'schools',
        'facility_categories', 'facility_subcategories', 'facilities', 'facility_history',
        'traffic_lights', 'atcs_locations', 'atcs_devices', 'cctv_cameras',
        'zoss_locations', 'zoss_facility_items', 'conventional_pju', 'conventional_pju_panels',
        'conventional_pju_lamps', 'solar_pju', 'solar_pju_panels', 'solar_pju_batteries',
        'solar_pju_controllers', 'solar_pju_lamps', 'inspections', 'damages',
        'damage_status_history', 'maintenance_activities', 'maintenance_details',
        'maintenance_schedules', 'photos', 'documents',
    ];

    /**
     * Mengambil metadata kolom tabel menggunakan prepared statement (MySQL information_schema / SQLite PRAGMA).
     */
    private static function fetchTableColumnMeta(PDO $pdo, string $table): array
    {
        if (!in_array($table, self::TABLES_ORDER, true)) {
            throw new InvalidArgumentException('Nama tabel tidak diizinkan dalam arsip cadangan.');
        }

        $driver = (string)$pdo->getAttribute(PDO::ATTR_DRIVER_NAME);
        $colTypes = [];

        if ($driver === 'sqlite') {
            $stmt = $pdo->prepare("PRAGMA table_info(`{$table}`)");
            $stmt->execute();
            foreach ($stmt->fetchAll() as $cm) {
                $colTypes[(string)$cm['name']] = [
                    'type' => strtolower((string)($cm['type'] ?? 'text')),
                    'null' => ((int)($cm['notnull'] ?? 0)) === 0,
                    'default' => $cm['dflt_value'] ?? null,
                    'auto_inc' => ((int)($cm['pk'] ?? 0)) === 1 && str_contains(strtolower((string)($cm['type'] ?? '')), 'int'),
                ];
            }
            return $colTypes;
        }

        $stmt = $pdo->prepare(
            'SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT, EXTRA
             FROM information_schema.COLUMNS
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?'
        );
        $stmt->execute([$table]);
        foreach ($stmt->fetchAll() as $cm) {
            $colTypes[(string)$cm['COLUMN_NAME']] = [
                'type' => strtolower((string)$cm['COLUMN_TYPE']),
                'null' => ((string)$cm['IS_NULLABLE']) === 'YES',
                'default' => $cm['COLUMN_DEFAULT'],
                'auto_inc' => str_contains(strtolower((string)$cm['EXTRA']), 'auto_increment'),
            ];
        }
        return $colTypes;
    }

    public static function validateBundle(PDO $pdo, mixed $bundle): array
    {
        if (!is_array($bundle) || array_is_list($bundle)) {
            throw new InvalidArgumentException('Format berkas pemulihan tidak valid: struktur objek bundle tidak ditemukan.');
        }
        if (($bundle['app'] ?? '') !== 'SIFASKES' && ($bundle['app'] ?? '') !== 'REKAP FASKESJAL') {
            throw new InvalidArgumentException('Identitas aplikasi pada arsip pemulihan tidak dikenali.');
        }
        if (!isset($bundle['version']) || !is_int($bundle['version']) || $bundle['version'] !== self::BUNDLE_VERSION) {
            throw new InvalidArgumentException('Versi format arsip cadangan tidak valid atau tidak didukung (wajib versi 1).');
        }
        if (!is_array($bundle['tables'] ?? null) || empty($bundle['tables'])) {
            throw new InvalidArgumentException('Struktur tabel pada arsip pemulihan tidak valid atau kosong.');
        }

        $allowedTables = array_flip(self::TABLES_ORDER);
        $validatedTables = [];

        foreach ($bundle['tables'] as $table => $rows) {
            if (!is_string($table) || !isset($allowedTables[$table])) {
                throw new InvalidArgumentException('Terdapat nama tabel yang tidak terdaftar dalam skema cadangan SIFASKES.');
            }
            if (!is_array($rows) || (!empty($rows) && !array_is_list($rows))) {
                throw new InvalidArgumentException("Data tabel '{$table}' pada arsip pemulihan harus berupa array.");
            }

            $colTypes = self::fetchTableColumnMeta($pdo, $table);
            if (empty($colTypes)) {
                throw new InvalidArgumentException("Struktur tabel '{$table}' tidak ditemukan pada database aktif.");
            }

            if (empty($rows)) {
                $validatedTables[$table] = ['cols' => [], 'rows' => []];
                continue;
            }

            $colSet = [];
            foreach ($rows as $idx => $row) {
                if (!is_array($row) || array_is_list($row)) {
                    throw new InvalidArgumentException('Baris ke-' . ($idx + 1) . " pada tabel '{$table}' bukan objek yang valid.");
                }
                foreach (array_keys($row) as $colKey) {
                    if (!is_string($colKey) || !preg_match('/^[a-zA-Z0-9_]+$/', $colKey) || !isset($colTypes[$colKey])) {
                        throw new InvalidArgumentException("Kolom '{$colKey}' pada tabel '{$table}' tidak dikenali dalam skema database.");
                    }
                    $colSet[$colKey] = true;
                }
            }

            $cols = array_keys($colSet);
            $convertedRows = [];
            foreach ($rows as $row) {
                $tuple = [];
                foreach ($cols as $colName) {
                    $val = $row[$colName] ?? null;
                    $meta = $colTypes[$colName];
                    if ($val === null) {
                        if (!$meta['null'] && $meta['default'] === null && !$meta['auto_inc']) {
                            throw new InvalidArgumentException("Kolom wajib '{$table}.{$colName}' tidak boleh bernilai kosong.");
                        }
                        $tuple[] = null;
                        continue;
                    }
                    if (is_array($val) || is_object($val)) {
                        throw new InvalidArgumentException("Tipe nilai kompleks pada '{$table}.{$colName}' tidak diizinkan.");
                    }
                    $t = $meta['type'];
                    if (str_contains($t, 'int')) {
                        if (is_bool($val)) {
                            $tuple[] = $val ? 1 : 0;
                        } elseif (is_int($val)) {
                            $tuple[] = $val;
                        } elseif (is_string($val) && preg_match('/^-?\d+$/', trim($val))) {
                            $tuple[] = (int)trim($val);
                        } else {
                            throw new InvalidArgumentException("Tipe kolom '{$table}.{$colName}' wajib bilangan bulat (INTEGER).");
                        }
                    } elseif (str_contains($t, 'decimal') || str_contains($t, 'float') || str_contains($t, 'double') || str_contains($t, 'real')) {
                        if ((is_int($val) || is_float($val)) && is_finite((float)$val)) {
                            $tuple[] = (float)$val;
                        } elseif (is_string($val) && is_numeric(trim($val))) {
                            $tuple[] = (float)trim($val);
                        } else {
                            throw new InvalidArgumentException("Tipe kolom '{$table}.{$colName}' wajib angka numerik.");
                        }
                    } else {
                        if (!is_string($val)) {
                            throw new InvalidArgumentException("Tipe kolom '{$table}.{$colName}' wajib teks.");
                        }
                        $tuple[] = $val;
                    }
                }
                $convertedRows[] = $tuple;
            }
            $validatedTables[$table] = ['cols' => $cols, 'rows' => $convertedRows];
        }

        $decodedFiles = [];
        if (isset($bundle['files'])) {
            if (!is_array($bundle['files'])) {
                throw new InvalidArgumentException('Daftar berkas pada arsip pemulihan harus berupa array.');
            }
            foreach ($bundle['files'] as $idx => $f) {
                if (!is_array($f)) {
                    throw new InvalidArgumentException('Entri berkas ke-' . ($idx + 1) . ' tidak valid.');
                }
                $bucket = $f['bucket'] ?? '';
                if ($bucket !== 'photos' && $bucket !== 'documents') {
                    throw new InvalidArgumentException('Kategori berkas pemulihan harus photos atau documents.');
                }
                $rawName = (string)($f['file_name'] ?? '');
                $safeName = basename($rawName);
                if (
                    $rawName === ''
                    || $safeName !== $rawName
                    || str_contains($rawName, '/')
                    || str_contains($rawName, '\\')
                    || str_contains($rawName, "\0")
                    || $safeName === '.'
                    || $safeName === '..'
                ) {
                    throw new InvalidArgumentException('Nama berkas pada arsip pemulihan tidak aman atau tidak valid.');
                }
                if (!is_string($f['data_base64'] ?? null)) {
                    throw new InvalidArgumentException("Data base64 berkas '{$safeName}' tidak valid.");
                }
                $cleanedB64 = preg_replace('/\s+/', '', (string)$f['data_base64']) ?? '';
                $binary = base64_decode($cleanedB64, true);
                if ($binary === false) {
                    throw new InvalidArgumentException("Data base64 untuk berkas '{$safeName}' rusak.");
                }
                if (strlen($binary) > SIFASKES_MAX_UPLOAD_BYTES) {
                    throw new InvalidArgumentException("Ukuran berkas '{$safeName}' dalam arsip melebihi batas maksimal 10 MB.");
                }
                $decodedFiles[] = ['bucket' => $bucket, 'file_name' => $safeName, 'binary' => $binary];
            }
        }

        return ['tables' => $validatedTables, 'files' => $decodedFiles];
    }

    public static function createSnapshot(
        PDO $pdo,
        string $backupType,
        string $storageNote,
        string $prefix,
        ?int $createdById,
        string $createdByUsername,
        ?array $dirsOverride = null
    ): array {
        $dirs = $dirsOverride ?? ensureStorageDirs();
        $code = $prefix . '-' . date('Ymd') . '-' . substr((string)time(), -5) . '-' . strtoupper(bin2hex(random_bytes(2)));
        $fileName = $code . '.json';
        $payloadTables = [];

        foreach (self::TABLES_ORDER as $tbl) {
            $stmt = $pdo->prepare("SELECT * FROM `{$tbl}`");
            $stmt->execute();
            $payloadTables[$tbl] = $stmt->fetchAll();
        }

        $filesPayload = [];
        if ($backupType !== 'Database') {
            foreach (['photos' => $dirs['photos'], 'documents' => $dirs['documents']] as $bucket => $dir) {
                if (!is_dir($dir)) {
                    continue;
                }
                foreach (scandir($dir) ?: [] as $fn) {
                    if ($fn === '.' || $fn === '..') {
                        continue;
                    }
                    $fp = $dir . DIRECTORY_SEPARATOR . $fn;
                    if (is_file($fp)) {
                        $content = file_get_contents($fp);
                        if ($content !== false) {
                            $filesPayload[] = [
                                'bucket' => $bucket,
                                'file_name' => $fn,
                                'data_base64' => base64_encode($content),
                            ];
                        }
                    }
                }
            }
        }

        $bundle = [
            'app' => 'SIFASKES',
            'version' => self::BUNDLE_VERSION,
            'institution' => 'Kementerian Perhubungan - Ditjen Perhubungan Darat - BPTD Kelas II Sulawesi Selatan',
            'backup_code' => $code,
            'backup_type' => $backupType,
            'created_at' => gmdate('c'),
            'created_by' => $createdByUsername,
            'tables' => $payloadTables,
            'files' => $filesPayload,
        ];

        $jsonStr = json_encode($bundle, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
        if (!is_dir($dirs['backups'])) {
            mkdir($dirs['backups'], 0750, true);
        }
        $targetPath = $dirs['backups'] . DIRECTORY_SEPARATOR . $fileName;
        if (file_put_contents($targetPath, $jsonStr, LOCK_EX) === false) {
            throw new RuntimeException('Gagal menulis berkas cadangan ke media penyimpanan.');
        }
        $size = strlen($jsonStr);

        $pdo->prepare('INSERT INTO backups (backup_code, backup_type, file_name, file_size, storage_note, created_by) VALUES (?, ?, ?, ?, ?, ?)')
            ->execute([$code, $backupType, $fileName, $size, $storageNote, $createdById]);

        return [
            'backup_code' => $code,
            'file_name' => $fileName,
            'file_path' => $targetPath,
            'file_size' => $size,
            'bundle' => $bundle,
        ];
    }

    public static function pruneRetention(string $backupsDir, PDO $pdo, int $maxKeep = self::MAX_RETENTION): array
    {
        $maxKeep = min(self::MAX_RETENTION, max(1, $maxKeep));
        if (!is_dir($backupsDir)) {
            return [];
        }
        $files = [];
        foreach (scandir($backupsDir) ?: [] as $fn) {
            if (preg_match('/^(BKP|AUTO)-.*\.json$/i', $fn)) {
                $fp = $backupsDir . DIRECTORY_SEPARATOR . $fn;
                if (is_file($fp)) {
                    $files[] = ['name' => $fn, 'path' => $fp, 'mtime' => (int)filemtime($fp)];
                }
            }
        }
        usort($files, static fn(array $a, array $b): int => ($b['mtime'] <=> $a['mtime']) ?: strcmp($b['name'], $a['name']));
        if (count($files) <= $maxKeep) {
            return [];
        }

        $removed = [];
        $delStmt = $pdo->prepare('DELETE FROM backups WHERE file_name = ?');
        foreach (array_slice($files, $maxKeep) as $old) {
            @unlink($old['path']);
            $delStmt->execute([$old['name']]);
            $removed[] = $old['name'];
        }
        return $removed;
    }

    /**
     * Memangkas salinan berkas cadangan pada direktori eksternal agar maksimal tersisa $maxKeep salinan terbaru.
     */
    public static function pruneDirectoryCopies(string $dir, int $maxKeep = self::MAX_RETENTION): array
    {
        $maxKeep = min(self::MAX_RETENTION, max(1, $maxKeep));
        if (!is_dir($dir)) {
            return [];
        }
        $files = [];
        foreach (scandir($dir) ?: [] as $fn) {
            if (preg_match('/^(BKP|AUTO)-.*\.json$/i', $fn)) {
                $fp = $dir . DIRECTORY_SEPARATOR . $fn;
                if (is_file($fp)) {
                    $files[] = ['name' => $fn, 'path' => $fp, 'mtime' => (int)filemtime($fp)];
                }
            }
        }
        usort($files, static fn(array $a, array $b): int => ($b['mtime'] <=> $a['mtime']) ?: strcmp($b['name'], $a['name']));
        if (count($files) <= $maxKeep) {
            return [];
        }

        $removed = [];
        foreach (array_slice($files, $maxKeep) as $old) {
            if (@unlink($old['path'])) {
                $removed[] = $old['name'];
            }
        }
        return $removed;
    }

    /**
     * Menjalankan pencadangan otomatis CLI (untuk Windows Task Scheduler), menyalin ke folder sekunder,
     * dan mempertahankan maksimal 14 salinan terbaru di folder utama maupun folder sekunder.
     */
    public static function runScheduledCliBackup(
        PDO $pdo,
        string $externalBackupDir,
        ?array $dirsOverride = null
    ): array {
        $dirs = $dirsOverride ?? ensureStorageDirs();
        $destDir = trim($externalBackupDir);
        if ($destDir === '') {
            throw new InvalidArgumentException('Folder tujuan cadangan sekunder wajib ditentukan.');
        }

        $snap = self::createSnapshot(
            $pdo,
            'Paket Lengkap',
            'Cadangan otomatis terjadwal (Task Scheduler / CLI)',
            'AUTO-DAILY',
            null,
            'system-scheduler',
            $dirs
        );
        $prunedPrimary = self::pruneRetention($dirs['backups'], $pdo, self::MAX_RETENTION);

        if (!is_dir($destDir) && !mkdir($destDir, 0750, true) && !is_dir($destDir)) {
            throw new RuntimeException("Gagal membuat direktori tujuan cadangan sekunder: {$destDir}");
        }

        $externalPath = rtrim($destDir, "\\/") . DIRECTORY_SEPARATOR . $snap['file_name'];
        if (!@copy($snap['file_path'], $externalPath)) {
            throw new RuntimeException("Gagal menyalin berkas cadangan ke direktori sekunder: {$externalPath}");
        }
        $prunedExternal = self::pruneDirectoryCopies($destDir, self::MAX_RETENTION);

        return [
            'backup_code' => $snap['backup_code'],
            'file_name' => $snap['file_name'],
            'primary_path' => $snap['file_path'],
            'external_path' => $externalPath,
            'file_size' => $snap['file_size'],
            'pruned_primary' => $prunedPrimary,
            'pruned_external' => $prunedExternal,
        ];
    }

    public static function restoreBundle(
        PDO $pdo,
        mixed $bundle,
        ?int $actorId,
        string $actorUsername,
        ?array $dirsOverride = null
    ): array {
        // 1. Validasi penuh sebelum menyentuh tabel atau membuat cadangan
        $validated = self::validateBundle($pdo, $bundle);
        $dirs = $dirsOverride ?? ensureStorageDirs();

        // 2. Buat cadangan otomatis sebelum penghapusan/pemulihan data
        $preRestore = self::createSnapshot(
            $pdo,
            'Paket Lengkap',
            'Cadangan otomatis sebelum pemulihan data',
            'AUTO-PRERESTORE',
            $actorId,
            $actorUsername,
            $dirs
        );
        self::pruneRetention($dirs['backups'], $pdo, self::MAX_RETENTION);

        $tablesToProcess = array_values(array_filter(
            self::TABLES_ORDER,
            static fn(string $t): bool => isset($validated['tables'][$t])
        ));
        $deleteOrder = array_reverse($tablesToProcess);

        // 3. Eksekusi penuh di dalam satu transaksi PDO
        $pdo->beginTransaction();
        try {
            foreach ($deleteOrder as $table) {
                $delStmt = $pdo->prepare("DELETE FROM `{$table}`");
                $delStmt->execute();
            }
            foreach ($tablesToProcess as $table) {
                $entry = $validated['tables'][$table];
                if (empty($entry['rows']) || empty($entry['cols'])) {
                    continue;
                }
                $colList = implode(', ', array_map(static fn(string $c): string => "`{$c}`", $entry['cols']));
                $placeholders = implode(', ', array_fill(0, count($entry['cols']), '?'));
                $insStmt = $pdo->prepare("INSERT INTO `{$table}` ({$colList}) VALUES ({$placeholders})");
                foreach ($entry['rows'] as $rowValues) {
                    $insStmt->execute($rowValues);
                }
            }
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }

        // 4. Tulis berkas media setelah commit transaksi berhasil
        foreach (['photos', 'documents'] as $bucket) {
            if (!is_dir($dirs[$bucket])) {
                mkdir($dirs[$bucket], 0750, true);
            }
        }
        foreach ($validated['files'] as $f) {
            $baseDir = realpath($f['bucket'] === 'documents' ? $dirs['documents'] : $dirs['photos']);
            if ($baseDir === false) {
                throw new RuntimeException('Direktori media penyimpanan tidak tersedia.');
            }
            $destPath = $baseDir . DIRECTORY_SEPARATOR . $f['file_name'];
            if (file_put_contents($destPath, $f['binary'], LOCK_EX) === false) {
                throw new RuntimeException('Gagal menulis salah satu berkas media saat pemulihan.');
            }
        }

        return [
            'pre_restore_backup' => $preRestore['file_name'],
            'pre_restore_code' => $preRestore['backup_code'],
            'restored_tables' => count($tablesToProcess),
            'restored_files' => count($validated['files']),
        ];
    }
}
