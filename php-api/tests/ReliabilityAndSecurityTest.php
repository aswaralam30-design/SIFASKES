<?php
declare(strict_types=1);

/**
 * Pengujian Keandalan & Keamanan Backend PHP SIFASKES
 * Jalankan pada PHP 8.1+ (XAMPP):
 *   C:\xampp\php\php.exe php-api\tests\ReliabilityAndSecurityTest.php
 */

require_once dirname(__DIR__) . '/src/Database.php';
require_once dirname(__DIR__) . '/src/Helpers.php';
require_once dirname(__DIR__) . '/src/Auth.php';
require_once dirname(__DIR__) . '/src/BackupService.php';

function assertTrue(bool $cond, string $message): void
{
    if (!$cond) {
        throw new AssertionError("GAGAL: {$message}");
    }
}

function assertSameVal(mixed $expected, mixed $actual, string $message): void
{
    if ($expected !== $actual) {
        $expStr = var_export($expected, true);
        $actStr = var_export($actual, true);
        throw new AssertionError("GAGAL: {$message} (harapan={$expStr}, aktual={$actStr})");
    }
}

function createTempDir(string $prefix): string
{
    $dir = sys_get_temp_dir() . DIRECTORY_SEPARATOR . $prefix . '-' . bin2hex(random_bytes(4));
    mkdir($dir, 0750, true);
    return $dir;
}

function removeDirRecursive(string $dir): void
{
    if (!is_dir($dir)) {
        return;
    }
    foreach (scandir($dir) ?: [] as $entry) {
        if ($entry === '.' || $entry === '..') {
            continue;
        }
        $p = $dir . DIRECTORY_SEPARATOR . $entry;
        if (is_dir($p)) {
            removeDirRecursive($p);
        } else {
            @unlink($p);
        }
    }
    @rmdir($dir);
}

function createMemoryPdo(): PDO
{
    $pdo = new PDO('sqlite::memory:', null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
    $pdo->exec('PRAGMA foreign_keys = ON;');

    $tablesSql = [
        'CREATE TABLE roles (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, description TEXT)',
        'CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, role_id INTEGER NOT NULL REFERENCES roles(id), username TEXT NOT NULL UNIQUE, full_name TEXT NOT NULL, nip TEXT, email TEXT, phone TEXT, photo_path TEXT, password_hash TEXT NOT NULL, is_active INTEGER NOT NULL DEFAULT 1, last_login_at TEXT, created_at TEXT)',
        'CREATE TABLE districts (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, type TEXT, capital TEXT)',
        'CREATE TABLE road_segment_sources (id INTEGER PRIMARY KEY AUTOINCREMENT, source_name TEXT NOT NULL)',
        'CREATE TABLE road_segment_imports (id INTEGER PRIMARY KEY AUTOINCREMENT, source_id INTEGER NOT NULL REFERENCES road_segment_sources(id))',
        'CREATE TABLE road_segments (id INTEGER PRIMARY KEY AUTOINCREMENT, segment_number TEXT NOT NULL UNIQUE, segment_name TEXT NOT NULL)',
        'CREATE TABLE road_segment_history (id INTEGER PRIMARY KEY AUTOINCREMENT, road_segment_id INTEGER NOT NULL REFERENCES road_segments(id) ON DELETE CASCADE)',
        'CREATE TABLE institutions (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL)',
        'CREATE TABLE locations (id INTEGER PRIMARY KEY AUTOINCREMENT, district_id INTEGER NOT NULL REFERENCES districts(id), location_name TEXT NOT NULL)',
        'CREATE TABLE schools (id INTEGER PRIMARY KEY AUTOINCREMENT, district_id INTEGER NOT NULL REFERENCES districts(id), name TEXT NOT NULL)',
        'CREATE TABLE facility_categories (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, module_key TEXT)',
        'CREATE TABLE facility_subcategories (id INTEGER PRIMARY KEY AUTOINCREMENT, category_id INTEGER NOT NULL REFERENCES facility_categories(id), code TEXT NOT NULL UNIQUE, name TEXT NOT NULL)',
        'CREATE TABLE facilities (id INTEGER PRIMARY KEY AUTOINCREMENT, inventory_code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, category_id INTEGER NOT NULL REFERENCES facility_categories(id), district_id INTEGER NOT NULL REFERENCES districts(id), location_id INTEGER NOT NULL REFERENCES locations(id), notes TEXT)',
        'CREATE TABLE facility_history (id INTEGER PRIMARY KEY AUTOINCREMENT, facility_id INTEGER NOT NULL REFERENCES facilities(id) ON DELETE CASCADE)',
        'CREATE TABLE traffic_lights (id INTEGER PRIMARY KEY AUTOINCREMENT, facility_id INTEGER NOT NULL REFERENCES facilities(id) ON DELETE CASCADE)',
        'CREATE TABLE atcs_locations (id INTEGER PRIMARY KEY AUTOINCREMENT, facility_id INTEGER NOT NULL REFERENCES facilities(id) ON DELETE CASCADE)',
        'CREATE TABLE atcs_devices (id INTEGER PRIMARY KEY AUTOINCREMENT, atcs_location_id INTEGER NOT NULL REFERENCES atcs_locations(id) ON DELETE CASCADE)',
        'CREATE TABLE cctv_cameras (id INTEGER PRIMARY KEY AUTOINCREMENT, facility_id INTEGER NOT NULL REFERENCES facilities(id) ON DELETE CASCADE)',
        'CREATE TABLE zoss_locations (id INTEGER PRIMARY KEY AUTOINCREMENT, facility_id INTEGER NOT NULL REFERENCES facilities(id) ON DELETE CASCADE)',
        'CREATE TABLE zoss_facility_items (id INTEGER PRIMARY KEY AUTOINCREMENT, zoss_location_id INTEGER NOT NULL REFERENCES zoss_locations(id) ON DELETE CASCADE)',
        'CREATE TABLE conventional_pju (id INTEGER PRIMARY KEY AUTOINCREMENT, facility_id INTEGER NOT NULL REFERENCES facilities(id) ON DELETE CASCADE)',
        'CREATE TABLE conventional_pju_panels (id INTEGER PRIMARY KEY AUTOINCREMENT, conventional_pju_id INTEGER NOT NULL REFERENCES conventional_pju(id) ON DELETE CASCADE)',
        'CREATE TABLE conventional_pju_lamps (id INTEGER PRIMARY KEY AUTOINCREMENT, conventional_pju_id INTEGER NOT NULL REFERENCES conventional_pju(id) ON DELETE CASCADE)',
        'CREATE TABLE solar_pju (id INTEGER PRIMARY KEY AUTOINCREMENT, facility_id INTEGER NOT NULL REFERENCES facilities(id) ON DELETE CASCADE)',
        'CREATE TABLE solar_pju_panels (id INTEGER PRIMARY KEY AUTOINCREMENT, solar_pju_id INTEGER NOT NULL REFERENCES solar_pju(id) ON DELETE CASCADE)',
        'CREATE TABLE solar_pju_batteries (id INTEGER PRIMARY KEY AUTOINCREMENT, solar_pju_id INTEGER NOT NULL REFERENCES solar_pju(id) ON DELETE CASCADE)',
        'CREATE TABLE solar_pju_controllers (id INTEGER PRIMARY KEY AUTOINCREMENT, solar_pju_id INTEGER NOT NULL REFERENCES solar_pju(id) ON DELETE CASCADE)',
        'CREATE TABLE solar_pju_lamps (id INTEGER PRIMARY KEY AUTOINCREMENT, solar_pju_id INTEGER NOT NULL REFERENCES solar_pju(id) ON DELETE CASCADE)',
        'CREATE TABLE inspections (id INTEGER PRIMARY KEY AUTOINCREMENT, facility_id INTEGER NOT NULL REFERENCES facilities(id) ON DELETE CASCADE)',
        'CREATE TABLE damages (id INTEGER PRIMARY KEY AUTOINCREMENT, facility_id INTEGER NOT NULL REFERENCES facilities(id) ON DELETE CASCADE)',
        'CREATE TABLE damage_status_history (id INTEGER PRIMARY KEY AUTOINCREMENT, damage_id INTEGER NOT NULL REFERENCES damages(id) ON DELETE CASCADE)',
        'CREATE TABLE maintenance_activities (id INTEGER PRIMARY KEY AUTOINCREMENT, facility_id INTEGER NOT NULL REFERENCES facilities(id) ON DELETE CASCADE)',
        'CREATE TABLE maintenance_details (id INTEGER PRIMARY KEY AUTOINCREMENT, maintenance_id INTEGER NOT NULL REFERENCES maintenance_activities(id) ON DELETE CASCADE)',
        'CREATE TABLE maintenance_schedules (id INTEGER PRIMARY KEY AUTOINCREMENT, facility_id INTEGER NOT NULL REFERENCES facilities(id) ON DELETE CASCADE)',
        'CREATE TABLE photos (id INTEGER PRIMARY KEY AUTOINCREMENT, file_name TEXT, file_path TEXT)',
        'CREATE TABLE documents (id INTEGER PRIMARY KEY AUTOINCREMENT, file_name TEXT, file_path TEXT)',
        'CREATE TABLE backups (id INTEGER PRIMARY KEY AUTOINCREMENT, backup_code TEXT NOT NULL, backup_type TEXT NOT NULL, file_name TEXT NOT NULL, file_size INTEGER NOT NULL, storage_note TEXT, created_by INTEGER)',
        'CREATE TABLE login_rate_limits (rate_key TEXT PRIMARY KEY, failures_json TEXT NOT NULL, blocked_until INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL DEFAULT 0)',
        'CREATE TABLE file_download_tokens (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, target_path TEXT NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER)',
    ];

    foreach ($tablesSql as $sql) {
        $pdo->exec($sql);
    }

    $pdo->exec("INSERT INTO roles (id, code, name) VALUES (1, 'super_admin', 'Super Admin'), (2, 'admin', 'Admin'), (3, 'teknisi', 'Teknisi')");
    $pdo->exec("INSERT INTO users (id, role_id, username, full_name, password_hash, is_active) VALUES (1, 1, 'sa_bptd', 'Super Admin Uji', 'hash', 1)");
    $pdo->exec("INSERT INTO districts (id, code, name) VALUES (1, '7371', 'Kota Makassar')");
    $pdo->exec("INSERT INTO facility_categories (id, code, name, module_key) VALUES (1, 'APILL', 'APILL', 'apill')");
    $pdo->exec("INSERT INTO locations (id, district_id, location_name) VALUES (1, 1, 'Simpang Lima Mandai')");
    $pdo->exec("INSERT INTO facilities (id, inventory_code, name, category_id, district_id, location_id, notes) VALUES (1, 'APILL-001', 'APILL Simpang Lima', 1, 1, 1, 'DATA_ASLI')");

    return $pdo;
}

$tests = [];

$tests['auth_query_token_ditolak_dan_file_token_sekali_pakai'] = static function (): void {
    $pdo = createMemoryPdo();
    $jwt = Auth::createToken(1, 'super_admin');

    $_SERVER['HTTP_AUTHORIZATION'] = '';
    $_GET['token'] = $jwt;
    assertTrue(Auth::hasUnsupportedQueryToken(), 'Parameter ?token= wajib terdeteksi sebagai tidak didukung');
    assertSameVal(null, Auth::currentUser($pdo), 'currentUser wajib menolak autentikasi saat ?token= dikirim');

    $_GET = [];
    $_SERVER['HTTP_AUTHORIZATION'] = 'Bearer ' . $jwt;
    $user = Auth::currentUser($pdo);
    assertTrue(is_array($user) && $user['username'] === 'sa_bptd', 'Bearer token valid harus mengembalikan profil aktif');

    $issued = Auth::createFileDownloadToken($pdo, 1, '/api/files/photos/uji.jpg', 60);
    assertTrue($issued['expiresIn'] <= 60, 'Masa berlaku token file maksimal 60 detik');

    assertSameVal(null, Auth::consumeFileDownloadToken($pdo, $issued['token'], '/api/files/photos/lain.jpg'), 'Token file tidak boleh berlaku untuk path berbeda');
    $firstUse = Auth::consumeFileDownloadToken($pdo, $issued['token'], '/api/files/photos/uji.jpg');
    assertTrue(is_array($firstUse) && $firstUse['id'] === 1, 'Pemakaian pertama token file yang sah harus berhasil');
    $secondUse = Auth::consumeFileDownloadToken($pdo, $issued['token'], '/api/files/photos/uji.jpg');
    assertSameVal(null, $secondUse, 'Pemakaian ulang token file harus ditolak');

    $_SERVER['HTTP_AUTHORIZATION'] = '';
};

$tests['restore_validasi_cadangan_otomatis_dan_rollback_saat_gagal'] = static function (): void {
    $pdo = createMemoryPdo();
    $tmp = createTempDir('sifaskes-php-restore');
    $dirs = [
        'base' => $tmp,
        'photos' => $tmp . '/photos',
        'documents' => $tmp . '/documents',
        'backups' => $tmp . '/backups',
        'logs' => $tmp . '/logs',
    ];
    foreach ($dirs as $d) {
        if (!is_dir($d)) {
            mkdir($d, 0750, true);
        }
    }

    try {
        $snap = BackupService::createSnapshot($pdo, 'Paket Lengkap', 'Uji baseline', 'BKP', 1, 'sa_bptd', $dirs);
        $validBundle = $snap['bundle'];

        // 1. Uji validasi bundle rusak (versi salah / tabel tak dikenal / tipe kolom salah)
        $badVer = $validBundle;
        $badVer['version'] = 99;
        $threw = false;
        try {
            BackupService::validateBundle($pdo, $badVer);
        } catch (InvalidArgumentException) {
            $threw = true;
        }
        assertTrue($threw, 'Versi bundle bukan 1 wajib ditolak');

        $badTable = $validBundle;
        $badTable['tables']['tabel_asing'] = [['id' => 1]];
        $threw = false;
        try {
            BackupService::validateBundle($pdo, $badTable);
        } catch (InvalidArgumentException) {
            $threw = true;
        }
        assertTrue($threw, 'Tabel asing wajib ditolak');

        // 2. Uji rollback transaksi penuh saat FK gagal di tengah restore
        $brokenFkBundle = $validBundle;
        $brokenFkBundle['tables']['facilities'] = [
            [
                'id' => 1,
                'inventory_code' => 'APILL-RUSAK',
                'name' => 'Tidak Boleh Tersimpan',
                'category_id' => 1,
                'district_id' => 999999, // FK invalid
                'location_id' => 1,
                'notes' => 'HARUS_ROLLBACK',
            ],
        ];
        $restoreFailed = false;
        try {
            BackupService::restoreBundle($pdo, $brokenFkBundle, 1, 'sa_bptd', $dirs);
        } catch (Throwable) {
            $restoreFailed = true;
        }
        assertTrue($restoreFailed, 'Restore dengan pelanggaran FK harus gagal dan memicu rollBack()');

        $row = dbPrepareOne($pdo, 'SELECT inventory_code, notes FROM facilities WHERE id = ?', [1]);
        assertSameVal('APILL-001', $row['inventory_code'] ?? null, 'Kode inventarisasi lama harus tetap utuh setelah rollback');
        assertSameVal('DATA_ASLI', $row['notes'] ?? null, 'Catatan data lama harus tetap utuh setelah rollback');

        $preFiles = glob($dirs['backups'] . '/AUTO-PRERESTORE-*.json') ?: [];
        assertTrue(count($preFiles) >= 1, 'Cadangan otomatis pra-pemulihan harus dibuat sebelum transaksi restore');

        // 3. Uji restore berhasil setelah data sementara dimodifikasi
        $pdo->prepare('UPDATE facilities SET notes = ? WHERE id = ?')->execute(['DIUBAH', 1]);
        $okRes = BackupService::restoreBundle($pdo, $validBundle, 1, 'sa_bptd', $dirs);
        assertTrue($okRes['restored_tables'] > 0, 'Restore valid harus mengembalikan seluruh tabel');
        $restoredRow = dbPrepareOne($pdo, 'SELECT notes FROM facilities WHERE id = ?', [1]);
        assertSameVal('DATA_ASLI', $restoredRow['notes'] ?? null, 'Restore valid harus memulihkan isi catatan awal');
    } finally {
        removeDirRecursive($tmp);
    }
};

$tests['upload_validasi_finfo_dan_batas_10_mb'] = static function (): void {
    $tmp = createTempDir('sifaskes-php-upload');
    try {
        // JPEG asli
        $jpgPath = $tmp . '/foto.jpg';
        file_put_contents($jpgPath, "\xFF\xD8\xFF\xE0\x00\x10JFIF\x00\x01\x01\x01\x00H\x00H\x00\x00\xFF\xD9");
        $resJpg = inspectUploadedFileMagic($jpgPath, 'foto.jpg', 'photo');
        assertTrue(!empty($resJpg['valid']) && $resJpg['mime'] === 'image/jpeg', 'JPEG asli wajib diterima');

        // File PHP disamarkan jadi .jpg wajib ditolak finfo + magic bytes
        $fakePhpPath = $tmp . '/palsu.jpg';
        file_put_contents($fakePhpPath, "<?php echo 'bahaya'; ?>");
        $resFake = inspectUploadedFileMagic($fakePhpPath, 'palsu.jpg', 'photo');
        assertTrue(empty($resFake['valid']), 'Skrip PHP dengan ekstensi .jpg wajib ditolak');

        // PDF asli
        $pdfPath = $tmp . '/dok.pdf';
        file_put_contents($pdfPath, "%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF");
        $resPdf = inspectUploadedFileMagic($pdfPath, 'dok.pdf', 'document');
        assertTrue(!empty($resPdf['valid']) && $resPdf['ext'] === 'pdf', 'PDF asli wajib diterima');

        // Melebihi 10 MB wajib ditolak
        $bigPath = $tmp . '/besar.csv';
        $fh = fopen($bigPath, 'wb');
        fwrite($fh, str_repeat("A,B,C\n", 1800000)); // > 10 MB
        fclose($fh);
        $resBig = inspectUploadedFileMagic($bigPath, 'besar.csv', 'document');
        assertTrue(empty($resBig['valid']), 'Berkas di atas 10 MB wajib ditolak');
    } finally {
        removeDirRecursive($tmp);
    }
};

$tests['rate_limit_mysql_terpisah_per_username_dan_ip'] = static function (): void {
    $pdo = createMemoryPdo();
    for ($i = 0; $i < 6; $i++) {
        $fail = Auth::recordLoginFailure($pdo, '192.168.1.10', 'admin_satu');
        assertTrue(!$fail['blocked'], 'Percobaan 1-6 belum memblokir');
    }
    $seventh = Auth::recordLoginFailure($pdo, '192.168.1.10', 'admin_satu');
    assertTrue($seventh['blocked'], 'Percobaan ke-7 wajib memblokir IP & username');

    $checkSameIpOtherUser = Auth::checkLoginRateLimit($pdo, '192.168.1.10', 'admin_lain');
    assertTrue(!$checkSameIpOtherUser['allowed'], 'IP yang diblokir harus tetap tertahan walau username diganti');

    $checkOtherIpSameUser = Auth::checkLoginRateLimit($pdo, '192.168.1.25', 'admin_satu');
    assertTrue(!$checkOtherIpSameUser['allowed'], 'Username yang diblokir harus tetap tertahan walau IP diganti');

    $checkClean = Auth::checkLoginRateLimit($pdo, '192.168.1.99', 'teknisi_bersih');
    assertTrue($checkClean['allowed'], 'IP dan username lain yang bersih harus diizinkan');

    // Uji username sangat panjang tidak melampaui VARCHAR(128)
    [$ipKey, $userKey] = Auth::rateLimitKeys('192.168.1.50', str_repeat('a', 300));
    assertTrue(strlen($ipKey) <= 128 && strlen($userKey) <= 128, 'Kunci rate limit tidak boleh melebihi 128 karakter');
};

$tests['storage_dan_config_di_luar_webroot'] = static function (): void {
    $publicDir = realpath(dirname(__DIR__) . '/public');
    $storageBase = resolveStorageBaseDir();
    assertTrue($publicDir !== false, 'Direktori public harus tersedia');
    assertTrue(!str_starts_with($storageBase, $publicDir . DIRECTORY_SEPARATOR), 'Folder storage harus berada di luar webroot public/');
    assertTrue(is_file(dirname(__DIR__) . '/.htaccess'), 'File .htaccess pelindung akar php-api wajib ada');
    assertTrue(is_file(dirname(__DIR__) . '/config/.htaccess'), 'File .htaccess pelindung config wajib ada');
    assertTrue(is_file(dirname(__DIR__) . '/src/.htaccess'), 'File .htaccess pelindung src wajib ada');
};

$tests['kualitas_data_aturan_verifikasi_sulsel_dan_belum_disurvei'] = static function (): void {
    // 1. Kondisi kosong tidak boleh otomatis menjadi 'Baik', melainkan 'Belum Disurvei'
    assertSameVal('Belum Disurvei', normalizeConditionStatus(null, 'Belum Disurvei'), 'Kondisi kosong saat impor wajib menjadi Belum Disurvei');
    assertSameVal('Belum Disurvei', normalizeConditionStatus('', 'Belum Disurvei'), 'String kosong kondisi wajib menjadi Belum Disurvei');
    assertSameVal('Belum Dioperasikan', normalizeOperationalStatus(null, 'Belum Disurvei'), 'Kondisi Belum Disurvei harus memetakan operasional ke Belum Dioperasikan');

    // 2. Validasi wilayah Sulawesi Selatan
    assertTrue(isValidSulselCoordinatePhp(-5.1477, 119.4327), 'Koordinat Makassar harus berada dalam batas Sulawesi Selatan');
    assertTrue(!isValidSulselCoordinatePhp(-6.2088, 106.8456), 'Koordinat Jakarta wajib ditolak karena di luar Sulawesi Selatan');
    assertTrue(!isValidSulselCoordinatePhp(null, 119.4327), 'Koordinat tidak lengkap wajib ditolak');

    // 3. Kelayakan status Terverifikasi (koordinat Sulsel + ruas jalan + kondisi tersurvei)
    $ineligIncomplete = checkFacilityVerificationEligibilityPhp([
        'latitude' => null,
        'longitude' => null,
        'road_segment_id' => null,
        'condition_status' => 'Belum Disurvei',
    ]);
    assertTrue(!$ineligIncomplete['eligible'], 'Fasilitas kosong/Belum Disurvei tidak boleh berstatus Terverifikasi');
    assertTrue(count($ineligIncomplete['missing']) === 3, 'Daftar kekurangan verifikasi harus mencatat koordinat, ruas jalan, dan kondisi');

    $ineligOutside = checkFacilityVerificationEligibilityPhp([
        'latitude' => -6.2088,
        'longitude' => 106.8456,
        'road_segment_id' => 12,
        'condition_status' => 'Baik',
    ]);
    assertTrue(!$ineligOutside['eligible'], 'Koordinat di luar Sulawesi Selatan tidak layak Terverifikasi');

    $eligOk = checkFacilityVerificationEligibilityPhp([
        'latitude' => -5.1477,
        'longitude' => 119.4327,
        'road_segment_id' => 12,
        'condition_status' => 'Rusak Ringan',
    ]);
    assertTrue($eligOk['eligible'] && empty($eligOk['missing']), 'Fasilitas dengan koordinat Sulsel, ruas jalan, dan kondisi tersurvei harus layak Terverifikasi');
};

$tests['backup_cli_terjadwal_salin_folder_lain_dan_retensi_14'] = static function (): void {
    $pdo = createMemoryPdo();
    $tmp = createTempDir('sifaskes-php-cli-backup');
    $dirs = [
        'base' => $tmp,
        'photos' => $tmp . '/photos',
        'documents' => $tmp . '/documents',
        'backups' => $tmp . '/backups',
        'logs' => $tmp . '/logs',
    ];
    foreach ($dirs as $d) {
        if (!is_dir($d)) {
            mkdir($d, 0750, true);
        }
    }
    $externalDir = $tmp . '/external_backup';
    mkdir($externalDir, 0750, true);

    try {
        // Buat 16 file cadangan tiruan lama agar diuji pemangkasan ke maksimal 14 salinan
        for ($i = 1; $i <= 16; $i++) {
            $fname = sprintf('AUTO-DAILY-202601%02d-00001-AA%02d.json', $i, $i);
            $mtime = time() - (20 - $i) * 3600;
            file_put_contents($dirs['backups'] . '/' . $fname, '{}');
            touch($dirs['backups'] . '/' . $fname, $mtime);
            file_put_contents($externalDir . '/' . $fname, '{}');
            touch($externalDir . '/' . $fname, $mtime);
        }

        $res = BackupService::runScheduledCliBackup($pdo, $externalDir, $dirs);
        assertTrue(is_file($res['primary_path']), 'Berkas cadangan utama wajib tersimpan');
        assertTrue(is_file($res['external_path']), 'Salinan cadangan sekunder wajib tersalin ke folder tujuan');

        $primaryFiles = glob($dirs['backups'] . '/*.json') ?: [];
        $externalFiles = glob($externalDir . '/*.json') ?: [];
        assertSameVal(14, count($primaryFiles), 'Folder cadangan utama harus menyisakan maksimal 14 salinan');
        assertSameVal(14, count($externalFiles), 'Folder cadangan sekunder harus menyisakan maksimal 14 salinan');
        assertTrue(in_array(basename($res['external_path']), array_map('basename', $externalFiles), true), 'Cadangan terbaru wajib tetap dipertahankan di folder sekunder');
    } finally {
        removeDirRecursive($tmp);
    }
};

$passed = 0;
foreach ($tests as $name => $fn) {
    $fn();
    $passed++;
    echo "[OK] {$name}\n";
}
echo "\nSemua {$passed} pengujian backend PHP berhasil lulus.\n";
