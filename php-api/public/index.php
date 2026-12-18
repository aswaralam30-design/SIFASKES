<?php
declare(strict_types=1);

/**
 * SIFASKES — PHP 8.1+ REST API Entry Point (XAMPP LAN Deployment)
 * Lokasi webroot Apache: C:\xampp\htdocs\sifaskes\public
 */

ini_set('display_errors', '0');
ini_set('log_errors', '1');

require_once dirname(__DIR__) . '/src/Database.php';
require_once dirname(__DIR__) . '/src/Helpers.php';
require_once dirname(__DIR__) . '/src/Auth.php';
require_once dirname(__DIR__) . '/src/BackupService.php';
require_once dirname(__DIR__) . '/src/RoutesFacilities.php';
require_once dirname(__DIR__) . '/src/RoutesOperations.php';

set_error_handler(static function (int $severity, string $message, string $file, int $line): bool {
    if (!(error_reporting() & $severity)) {
        return false;
    }
    throw new ErrorException($message, 0, $severity, $file, $line);
});

set_exception_handler(static function (Throwable $e): never {
    logServerException('api.uncaught', $e);
    respondJson(500, [
        'error' => 'Terjadi gangguan pada layanan server atau database. Silakan hubungi administrator.',
    ]);
});

$pdo = Database::connect();
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$path = (string)parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
$route = preg_replace('#^.*/api#', '', $path) ?: '/';

// ======================== AUTHENTIKASI & AKUN ========================
if ($route === '/auth/status' && $method === 'GET') {
    $count = (int)dbPrepareScalar($pdo, 'SELECT COUNT(*) FROM users');
    $user = Auth::currentUser($pdo);
    respondJson(200, [
        'needsBootstrap' => $count === 0,
        'bootstrapConfigured' => Auth::isBootstrapTokenConfigured(),
        'user' => $user,
    ]);
}

if ($route === '/auth/bootstrap' && $method === 'POST') {
    $count = (int)dbPrepareScalar($pdo, 'SELECT COUNT(*) FROM users');
    if ($count > 0) {
        respondJson(403, ['error' => 'Aktivasi awal Super Admin sudah terkunci karena akun telah tersedia.']);
    }
    $data = jsonInput();
    $submittedBootstrap = $data['bootstrap_token'] ?? ($_SERVER['HTTP_X_BOOTSTRAP_TOKEN'] ?? null);
    $tokenCheck = Auth::verifyBootstrapToken(is_string($submittedBootstrap) ? $submittedBootstrap : null);
    if (!$tokenCheck['configured']) {
        respondJson(503, ['error' => 'Aktivasi Super Admin dinonaktifkan karena variabel BOOTSTRAP_TOKEN belum dikonfigurasi pada server.']);
    }
    if (!$tokenCheck['valid']) {
        logAudit($pdo, null, 'Aktivasi Super Admin Ditolak', 'users', null, 'Percobaan aktivasi awal Super Admin gagal karena BOOTSTRAP_TOKEN tidak sesuai');
        respondJson(403, ['error' => 'Token aktivasi awal (BOOTSTRAP_TOKEN) tidak valid.']);
    }
    $username = trim((string)($data['username'] ?? ''));
    $fullName = trim((string)($data['full_name'] ?? ''));
    $password = (string)($data['password'] ?? '');
    if (strlen($username) < 4 || !preg_match('/^[a-zA-Z0-9._-]+$/', $username)) {
        respondJson(400, ['error' => 'Username minimal 4 karakter (huruf, angka, titik, atau garis bawah).']);
    }
    if (strlen($fullName) < 3) {
        respondJson(400, ['error' => 'Nama lengkap wajib diisi minimal 3 karakter.']);
    }
    if (strlen($password) < 8) {
        respondJson(400, ['error' => 'Kata sandi Super Admin minimal 8 karakter.']);
    }

    $roleId = (int)dbPrepareScalar($pdo, 'SELECT id FROM roles WHERE code = ? LIMIT 1', ['super_admin']);
    if (!$roleId) {
        respondJson(500, ['error' => 'Referensi peran Super Admin tidak ditemukan.']);
    }
    $stmt = $pdo->prepare('INSERT INTO users (role_id, username, full_name, email, nip, password_hash, is_active) VALUES (?, ?, ?, ?, ?, ?, 1)');
    $stmt->execute([
        $roleId,
        $username,
        $fullName,
        toNullableText($data['email'] ?? null),
        toNullableText($data['nip'] ?? null),
        Auth::hashPassword($password),
    ]);
    $userId = (int)$pdo->lastInsertId();
    Auth::startSession();
    $_SESSION['user_id'] = $userId;
    $token = Auth::createToken($userId, 'super_admin');
    $user = Auth::currentUser($pdo);
    logAudit($pdo, $user, 'Aktivasi Super Admin', 'users', (string)$userId, "Akun Super Admin awal '{$username}' diaktifkan");
    respondJson(201, ['token' => $token, 'user' => $user]);
}

if ($route === '/auth/login' && $method === 'POST') {
    $data = jsonInput();
    $username = trim((string)($data['username'] ?? ''));
    $password = (string)($data['password'] ?? '');
    if ($username === '' || $password === '') {
        respondJson(400, ['error' => 'Username dan kata sandi wajib diisi.']);
    }

    $ip = (string)($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0');
    $rate = Auth::checkLoginRateLimit($pdo, $ip, $username);
    if (!$rate['allowed']) {
        $minutes = max(1, (int)ceil($rate['retryAfterSec'] / 60));
        respondJson(429, ['error' => "Terlalu banyak percobaan masuk gagal. Silakan coba lagi dalam {$minutes} menit."]);
    }

    $stmt = $pdo->prepare(
        'SELECT u.*, r.code AS role FROM users u INNER JOIN roles r ON r.id = u.role_id WHERE u.username = ? LIMIT 1'
    );
    $stmt->execute([$username]);
    $row = $stmt->fetch();

    if (!$row || !(int)$row['is_active'] || !Auth::verifyPassword($password, (string)$row['password_hash'])) {
        $fail = Auth::recordLoginFailure($pdo, $ip, $username);
        if ($fail['blocked']) {
            respondJson(429, ['error' => 'Terlalu banyak percobaan masuk gagal. Akun/sesi dikunci sementara selama 15 menit.']);
        }
        respondJson(401, ['error' => "Username atau kata sandi tidak sesuai, atau akun tidak aktif. (Sisa percobaan: {$fail['remainingAttempts']})"]);
    }

    if (!in_array($row['role'], Auth::ALLOWED_ROLES, true)) {
        respondJson(403, ['error' => 'Peran akun tidak valid.']);
    }

    Auth::resetLoginRateLimit($pdo, $ip, $username);
    Auth::startSession();
    $_SESSION['user_id'] = (int)$row['id'];
    $pdo->prepare('UPDATE users SET last_login_at = NOW() WHERE id = ?')->execute([(int)$row['id']]);
    $token = Auth::createToken((int)$row['id'], (string)$row['role']);
    $user = Auth::currentUser($pdo);
    logAudit($pdo, $user, 'Login', 'users', (string)$row['id'], "Login pengguna '{$row['username']}' ({$row['role']})");
    respondJson(200, ['token' => $token, 'user' => $user]);
}

if ($route === '/auth/change-password' && $method === 'POST') {
    $user = Auth::requireRole($pdo, Auth::ALLOWED_ROLES);
    $data = jsonInput();
    $currentPassword = (string)($data['current_password'] ?? '');
    $newPassword = (string)($data['new_password'] ?? '');
    if ($currentPassword === '' || $newPassword === '') {
        respondJson(400, ['error' => 'Kata sandi saat ini dan kata sandi baru wajib diisi.']);
    }
    if (strlen($newPassword) < 8) {
        respondJson(400, ['error' => 'Kata sandi baru minimal 8 karakter.']);
    }
    if ($currentPassword === $newPassword) {
        respondJson(400, ['error' => 'Kata sandi baru harus berbeda dari kata sandi saat ini.']);
    }
    $stmt = $pdo->prepare('SELECT id, username, password_hash FROM users WHERE id = ? AND is_active = 1');
    $stmt->execute([$user['id']]);
    $row = $stmt->fetch();
    if (!$row || !Auth::verifyPassword($currentPassword, (string)$row['password_hash'])) {
        respondJson(401, ['error' => 'Kata sandi saat ini tidak sesuai.']);
    }
    $pdo->prepare('UPDATE users SET password_hash = ?, updated_at = NOW() WHERE id = ?')
        ->execute([Auth::hashPassword($newPassword), (int)$row['id']]);
    logAudit($pdo, $user, 'Ubah Kata Sandi', 'users', (string)$row['id'], "Pengguna '{$row['username']}' memperbarui kata sandi akun secara mandiri");
    respondJson(200, ['ok' => true]);
}

if ($route === '/auth/logout' && $method === 'POST') {
    $user = Auth::currentUser($pdo);
    if ($user) {
        logAudit($pdo, $user, 'Logout', 'users', (string)$user['id'], "Logout pengguna '{$user['username']}'");
    }
    Auth::startSession();
    session_destroy();
    respondJson(200, ['ok' => true]);
}

// ======================== MANAJEMEN PENGGUNA ========================
if ($route === '/users' && $method === 'GET') {
    Auth::requireRole($pdo, Auth::ALLOWED_ROLES);
    $rows = dbPrepareAll(
        $pdo,
        'SELECT u.id, u.username, u.full_name, u.nip, u.email, u.phone, u.photo_path, u.is_active, u.last_login_at, u.created_at,
                r.code AS role, r.name AS role_name
         FROM users u INNER JOIN roles r ON r.id = u.role_id ORDER BY u.id ASC'
    );
    respondJson(200, ['users' => $rows]);
}

if ($route === '/users' && $method === 'POST') {
    $user = Auth::requireRole($pdo, ['super_admin']);
    $data = jsonInput();
    $username = trim((string)($data['username'] ?? ''));
    $fullName = trim((string)($data['full_name'] ?? ''));
    $password = (string)($data['password'] ?? '');
    $roleCode = trim((string)($data['role'] ?? ''));
    if (!in_array($roleCode, Auth::ALLOWED_ROLES, true)) {
        respondJson(400, ['error' => 'Peran tidak valid. Hanya super_admin, admin, atau teknisi yang diizinkan.']);
    }
    if (strlen($username) < 4 || !preg_match('/^[a-zA-Z0-9._-]+$/', $username) || strlen($fullName) < 3 || strlen($password) < 8) {
        respondJson(400, ['error' => 'Periksa username (min 4), nama lengkap (min 3), dan kata sandi (min 8).']);
    }
    $dup = $pdo->prepare('SELECT id FROM users WHERE username = ?');
    $dup->execute([$username]);
    if ($dup->fetch()) {
        respondJson(409, ['error' => "Username '{$username}' sudah digunakan."]);
    }
    $rStmt = $pdo->prepare('SELECT id FROM roles WHERE code = ?');
    $rStmt->execute([$roleCode]);
    $roleId = (int)$rStmt->fetchColumn();
    $pdo->prepare('INSERT INTO users (role_id, username, full_name, nip, email, phone, password_hash, is_active, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)')
        ->execute([$roleId, $username, $fullName, toNullableText($data['nip'] ?? null), toNullableText($data['email'] ?? null), toNullableText($data['phone'] ?? null), Auth::hashPassword($password), $user['id']]);
    $newId = (int)$pdo->lastInsertId();
    logAudit($pdo, $user, 'Tambah Pengguna', 'users', (string)$newId, "Membuat akun '{$username}' ({$roleCode})");
    respondJson(201, ['id' => $newId]);
}

if (preg_match('#^/users/(\d+)$#', $route, $m) && $method === 'PATCH') {
    $user = Auth::requireRole($pdo, ['super_admin']);
    $targetId = (int)$m[1];
    $s = $pdo->prepare('SELECT id, username FROM users WHERE id = ?');
    $s->execute([$targetId]);
    $existing = $s->fetch();
    if (!$existing) {
        respondJson(404, ['error' => 'Pengguna tidak ditemukan.']);
    }
    $data = jsonInput();
    $fullName = trim((string)($data['full_name'] ?? ''));
    $roleCode = trim((string)($data['role'] ?? ''));
    $isActive = (isset($data['is_active']) && ($data['is_active'] === 0 || $data['is_active'] === false)) ? 0 : 1;
    if (!in_array($roleCode, Auth::ALLOWED_ROLES, true) || strlen($fullName) < 3) {
        respondJson(400, ['error' => 'Nama lengkap minimal 3 karakter dan peran harus valid.']);
    }
    if ($targetId === (int)$user['id'] && $isActive === 0) {
        respondJson(400, ['error' => 'Anda tidak dapat menonaktifkan akun Anda sendiri.']);
    }
    $rStmt = $pdo->prepare('SELECT id FROM roles WHERE code = ?');
    $rStmt->execute([$roleCode]);
    $roleId = (int)$rStmt->fetchColumn();
    $pdo->prepare('UPDATE users SET role_id = ?, full_name = ?, nip = ?, email = ?, phone = ?, is_active = ?, updated_at = NOW() WHERE id = ?')
        ->execute([$roleId, $fullName, toNullableText($data['nip'] ?? null), toNullableText($data['email'] ?? null), toNullableText($data['phone'] ?? null), $isActive, $targetId]);
    $newPass = (string)($data['password'] ?? '');
    if ($newPass !== '') {
        if (strlen($newPass) < 8) {
            respondJson(400, ['error' => 'Kata sandi baru minimal 8 karakter.']);
        }
        $pdo->prepare('UPDATE users SET password_hash = ? WHERE id = ?')->execute([Auth::hashPassword($newPass), $targetId]);
    }
    logAudit($pdo, $user, 'Ubah Pengguna', 'users', (string)$targetId, "Memperbarui akun '{$existing['username']}'");
    respondJson(200, ['ok' => true]);
}

if (preg_match('#^/users/(\d+)/photo$#', $route, $m) && $method === 'POST') {
    $user = Auth::requireRole($pdo, Auth::ALLOWED_ROLES);
    $targetId = (int)$m[1];
    if ($user['role'] !== 'super_admin' && (int)$user['id'] !== $targetId) {
        respondJson(403, ['error' => 'Hanya Super Admin atau pemilik akun yang dapat mengubah foto pengguna.']);
    }
    if (empty($_FILES['file'])) {
        respondJson(400, ['error' => 'Berkas foto pengguna tidak ditemukan.']);
    }
    $file = $_FILES['file'];
    $uploadErr = (int)($file['error'] ?? UPLOAD_ERR_NO_FILE);
    if ($uploadErr === UPLOAD_ERR_INI_SIZE || $uploadErr === UPLOAD_ERR_FORM_SIZE) {
        respondJson(413, ['error' => 'Ukuran foto melebihi batas maksimal 10 MB.']);
    }
    if ($uploadErr !== UPLOAD_ERR_OK) {
        respondJson(400, ['error' => 'Berkas foto gagal diunggah ke server.']);
    }
    if ((int)$file['size'] <= 0 || (int)$file['size'] > SIFASKES_MAX_UPLOAD_BYTES) {
        respondJson(400, ['error' => 'Ukuran foto profil maksimal 10 MB.']);
    }
    $magic = inspectUploadedFileMagic((string)$file['tmp_name'], (string)($file['name'] ?? 'avatar.jpg'), 'photo');
    if (empty($magic['valid'])) {
        respondJson(400, ['error' => (string)($magic['error'] ?? 'Format foto profil harus JPG, PNG, atau WEBP.')]);
    }
    $s = $pdo->prepare('SELECT id, username, photo_path FROM users WHERE id = ?');
    $s->execute([$targetId]);
    $existing = $s->fetch();
    if (!$existing) {
        respondJson(404, ['error' => 'Pengguna tidak ditemukan.']);
    }
    $dirs = ensureStorageDirs();
    $uniqueName = 'avatar-' . time() . '-' . bin2hex(random_bytes(6)) . '.' . $magic['ext'];
    $destPath = $dirs['photos'] . DIRECTORY_SEPARATOR . $uniqueName;
    if (!move_uploaded_file($file['tmp_name'], $destPath)) {
        respondJson(500, ['error' => 'Gagal menyimpan foto profil ke penyimpanan lokal.']);
    }
    $relPath = "/api/files/photos/{$uniqueName}";
    $pdo->prepare('UPDATE users SET photo_path = ?, updated_at = NOW() WHERE id = ?')->execute([$relPath, $targetId]);
    logAudit($pdo, $user, 'Unggah Foto Profil', 'users', (string)$targetId, "Memperbarui foto profil akun '{$existing['username']}'");
    respondJson(201, ['photo_path' => $relPath]);
}

if (preg_match('#^/users/(\d+)/photo$#', $route, $m) && $method === 'DELETE') {
    $user = Auth::requireRole($pdo, ['super_admin']);
    $targetId = (int)$m[1];
    $s = $pdo->prepare('SELECT id, username FROM users WHERE id = ?');
    $s->execute([$targetId]);
    $existing = $s->fetch();
    if (!$existing) {
        respondJson(404, ['error' => 'Pengguna tidak ditemukan.']);
    }
    $pdo->prepare('UPDATE users SET photo_path = NULL, updated_at = NOW() WHERE id = ?')->execute([$targetId]);
    logAudit($pdo, $user, 'Hapus Foto Profil', 'users', (string)$targetId, "Menghapus foto profil akun '{$existing['username']}'");
    respondJson(200, ['ok' => true]);
}

// ======================== REFERENSI & RUAS JALAN NASIONAL ========================
if ($route === '/reference' && $method === 'GET') {
    Auth::requireRole($pdo, Auth::ALLOWED_ROLES);
    respondJson(200, [
        'roles' => dbPrepareAll($pdo, 'SELECT id, code, name, description FROM roles ORDER BY id ASC'),
        'districts' => dbPrepareAll($pdo, 'SELECT id, code, name, type, capital FROM districts ORDER BY name ASC'),
        'institutions' => dbPrepareAll($pdo, 'SELECT id, code, name, category, notes FROM institutions ORDER BY id ASC'),
        'categories' => dbPrepareAll($pdo, 'SELECT id, code, name, module_key FROM facility_categories ORDER BY id ASC'),
        'subcategories' => dbPrepareAll(
            $pdo,
            'SELECT fs.id, fs.category_id, fc.code AS category_code, fs.code, fs.name
             FROM facility_subcategories fs INNER JOIN facility_categories fc ON fc.id = fs.category_id
             ORDER BY fs.category_id ASC, fs.id ASC'
        ),
    ]);
}

if ($route === '/districts' && $method === 'GET') {
    Auth::requireRole($pdo, Auth::ALLOWED_ROLES);
    respondJson(200, ['districts' => dbPrepareAll($pdo, 'SELECT * FROM districts ORDER BY name ASC')]);
}

if ($route === '/road-segments' && $method === 'GET') {
    Auth::requireRole($pdo, Auth::ALLOWED_ROLES);
    $segments = dbPrepareAll(
        $pdo,
        'SELECT rs.*, d.name AS district_name, u.full_name AS updated_by_name
         FROM road_segments rs
         LEFT JOIN districts d ON d.id = rs.district_id
         LEFT JOIN users u ON u.id = rs.updated_by
         ORDER BY rs.segment_number ASC'
    );
    $imports = dbPrepareAll(
        $pdo,
        'SELECT rsi.*, u.full_name AS imported_by_name, rss.source_name
         FROM road_segment_imports rsi
         INNER JOIN road_segment_sources rss ON rss.id = rsi.source_id
         INNER JOIN users u ON u.id = rsi.imported_by
         ORDER BY rsi.created_at DESC LIMIT 50'
    );
    $history = dbPrepareAll(
        $pdo,
        'SELECT rsh.*, rs.segment_number, rs.segment_name, u.full_name AS changed_by_name
         FROM road_segment_history rsh
         INNER JOIN road_segments rs ON rs.id = rsh.road_segment_id
         LEFT JOIN users u ON u.id = rsh.changed_by
         ORDER BY rsh.changed_at DESC LIMIT 100'
    );
    respondJson(200, ['road_segments' => $segments, 'imports' => $imports, 'history' => $history]);
}

if ($route === '/road-segments' && $method === 'POST') {
    $user = Auth::requireRole($pdo, ['super_admin', 'admin']);
    $body = jsonInput();
    $segNum = trim((string)($body['segment_number'] ?? ''));
    $segName = trim((string)($body['segment_name'] ?? ''));
    if ($segNum === '' || $segName === '') {
        respondJson(400, ['error' => 'Nomor ruas dan nama ruas jalan nasional wajib diisi.']);
    }
    $dup = $pdo->prepare('SELECT id FROM road_segments WHERE segment_number = ?');
    $dup->execute([$segNum]);
    if ($dup->fetch()) {
        respondJson(409, ['error' => "Nomor ruas '{$segNum}' sudah tercatat di daftar ruas jalan nasional."]);
    }
    $sourceId = (int)dbPrepareScalar($pdo, 'SELECT id FROM road_segment_sources LIMIT 1');
    $districtId = toNullableNumber($body['district_id'] ?? null);
    $distRaw = null;
    if ($districtId) {
        $ds = $pdo->prepare('SELECT name FROM districts WHERE id = ?');
        $ds->execute([(int)$districtId]);
        $distRaw = $ds->fetchColumn() ?: null;
    }
    $pdo->prepare(
        'INSERT INTO road_segments (
            segment_number, segment_name, district_id, district_name_raw, length_km,
            start_point, end_point, sta_start, sta_end, geometry_json, admin_notes,
            is_active, source_id, source_name, source_document_number, data_year,
            retrieval_date, verification_status, updated_by
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )->execute([
        $segNum, $segName, $districtId, $distRaw, toNullableNumber($body['length_km'] ?? null),
        toNullableText($body['start_point'] ?? null), toNullableText($body['end_point'] ?? null),
        toNullableText($body['sta_start'] ?? null), toNullableText($body['sta_end'] ?? null),
        toNullableText($body['geometry_json'] ?? null), toNullableText($body['admin_notes'] ?? null),
        (isset($body['is_active']) && (int)$body['is_active'] === 0) ? 0 : 1,
        $sourceId, 'BBPJN Sulawesi Selatan', toNullableText($body['source_document_number'] ?? null),
        toNullableNumber($body['data_year'] ?? null) ?: (int)date('Y'),
        toNullableText($body['retrieval_date'] ?? null) ?: date('Y-m-d'),
        $body['verification_status'] ?? 'Menunggu Verifikasi', $user['id'],
    ]);
    $segId = (int)$pdo->lastInsertId();
    $pdo->prepare("INSERT INTO road_segment_history (road_segment_id, change_type, new_data_json, changed_by) VALUES (?, 'Impor Awal', ?, ?)")
        ->execute([$segId, json_encode(['segmentNumber' => $segNum, 'segmentName' => $segName]), $user['id']]);
    logAudit($pdo, $user, 'Tambah Ruas Jalan Nasional', 'road_segments', (string)$segId, "Menambah ruas '{$segNum} - {$segName}'");
    respondJson(201, ['id' => $segId]);
}

if ($route === '/road-segments/import' && $method === 'POST') {
    $user = Auth::requireRole($pdo, ['super_admin', 'admin']);
    $body = jsonInput();
    $rows = is_array($body['rows'] ?? null) ? $body['rows'] : [];
    if (empty($rows)) {
        respondJson(400, ['error' => 'Tidak ada baris data ruas jalan nasional untuk diimpor.']);
    }
    $fileName = trim((string)($body['file_name'] ?? 'ruas_jalan_nasional.csv'));
    $docNo = toNullableText($body['document_number'] ?? null);
    $dataYear = toNullableNumber($body['data_year'] ?? null) ?: (int)date('Y');
    $retDate = toNullableText($body['retrieval_date'] ?? null) ?: date('Y-m-d');
    $updateDup = !empty($body['update_duplicates']);
    $sourceId = (int)dbPrepareScalar($pdo, 'SELECT id FROM road_segment_sources LIMIT 1');
    $districts = dbPrepareAll($pdo, 'SELECT id, name FROM districts');

    $matchDistrict = static function (?string $raw) use ($districts): ?int {
        if (!$raw) {
            return null;
        }
        $clean = trim(str_ireplace(['kabupaten', 'kab.', 'kota'], '', $raw));
        foreach ($districts as $d) {
            $dClean = trim(str_ireplace(['kabupaten', 'kota'], '', (string)$d['name']));
            if (strcasecmp((string)$d['name'], $raw) === 0 || ($clean !== '' && stripos($dClean, $clean) !== false)) {
                return (int)$d['id'];
            }
        }
        return null;
    };

    $inserted = 0;
    $updated = 0;
    $skipped = 0;
    $importId = 0;

    $pdo->beginTransaction();
    try {
        $pdo->prepare(
            'INSERT INTO road_segment_imports (source_id, file_name, document_number, data_year, retrieval_date, total_rows, inserted_rows, updated_rows, skipped_rows, imported_by)
             VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, ?)'
        )->execute([$sourceId, $fileName, $docNo, $dataYear, $retDate, count($rows), $user['id']]);
        $importId = (int)$pdo->lastInsertId();

        foreach ($rows as $r) {
            $segNum = trim((string)($r['segment_number'] ?? ''));
            $segName = trim((string)($r['segment_name'] ?? ''));
            if ($segNum === '' || $segName === '') {
                $skipped++;
                continue;
            }
            $distRaw = toNullableText($r['district_name_raw'] ?? null);
            $distId = $matchDistrict($distRaw);
            $lenKm = toNullableNumber($r['length_km'] ?? null);
            $chk = $pdo->prepare('SELECT * FROM road_segments WHERE segment_number = ?');
            $chk->execute([$segNum]);
            $existing = $chk->fetch();
            if ($existing) {
                if (!$updateDup) {
                    $skipped++;
                    continue;
                }
                $pdo->prepare(
                    'UPDATE road_segments SET segment_name = ?, district_id = ?, district_name_raw = ?, length_km = ?, start_point = ?, end_point = ?, sta_start = ?, sta_end = ?, geometry_json = ?, admin_notes = ?, is_active = ?, import_id = ?, source_document_number = ?, data_year = ?, retrieval_date = ?, updated_by = ?, updated_at = NOW() WHERE id = ?'
                )->execute([
                    $segName, $distId, $distRaw, $lenKm,
                    toNullableText($r['start_point'] ?? null), toNullableText($r['end_point'] ?? null),
                    toNullableText($r['sta_start'] ?? null), toNullableText($r['sta_end'] ?? null),
                    toNullableText($r['geometry_json'] ?? null), toNullableText($r['admin_notes'] ?? null),
                    (isset($r['is_active']) && (int)$r['is_active'] === 0) ? 0 : 1,
                    $importId, $docNo, $dataYear, $retDate, $user['id'], (int)$existing['id'],
                ]);
                $pdo->prepare("INSERT INTO road_segment_history (road_segment_id, change_type, previous_data_json, new_data_json, changed_by) VALUES (?, 'Pembaruan Data', ?, ?, ?)")
                    ->execute([(int)$existing['id'], json_encode($existing), json_encode($r), $user['id']]);
                $updated++;
            } else {
                $pdo->prepare(
                    "INSERT INTO road_segments (segment_number, segment_name, district_id, district_name_raw, length_km, start_point, end_point, sta_start, sta_end, geometry_json, admin_notes, is_active, source_id, import_id, source_name, source_document_number, data_year, retrieval_date, verification_status, updated_by)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'BBPJN Sulawesi Selatan', ?, ?, ?, 'Menunggu Verifikasi', ?)"
                )->execute([
                    $segNum, $segName, $distId, $distRaw, $lenKm,
                    toNullableText($r['start_point'] ?? null), toNullableText($r['end_point'] ?? null),
                    toNullableText($r['sta_start'] ?? null), toNullableText($r['sta_end'] ?? null),
                    toNullableText($r['geometry_json'] ?? null), toNullableText($r['admin_notes'] ?? null),
                    (isset($r['is_active']) && (int)$r['is_active'] === 0) ? 0 : 1,
                    $sourceId, $importId, $docNo, $dataYear, $retDate, $user['id'],
                ]);
                $segId = (int)$pdo->lastInsertId();
                $pdo->prepare("INSERT INTO road_segment_history (road_segment_id, change_type, new_data_json, changed_by) VALUES (?, 'Impor Awal', ?, ?)")
                    ->execute([$segId, json_encode($r), $user['id']]);
                $inserted++;
            }
        }
        $pdo->prepare('UPDATE road_segment_imports SET inserted_rows = ?, updated_rows = ?, skipped_rows = ? WHERE id = ?')
            ->execute([$inserted, $updated, $skipped, $importId]);
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        logServerException('road_segments.import', $e);
        respondJson(500, ['error' => 'Gagal mengimpor data ruas jalan nasional ke database. Seluruh baris dalam batch dibatalkan.']);
    }

    logAudit($pdo, $user, 'Impor Ruas Jalan Nasional', 'road_segment_imports', (string)$importId, "Impor ruas jalan '{$fileName}': {$inserted} ditambah, {$updated} diperbarui, {$skipped} dilewati");
    respondJson(201, ['importId' => $importId, 'inserted' => $inserted, 'updated' => $updated, 'skipped' => $skipped]);
}

if (preg_match('#^/road-segments/(\d+)$#', $route, $m) && $method === 'PATCH') {
    $user = Auth::requireRole($pdo, ['super_admin', 'admin']);
    $id = (int)$m[1];
    $s = $pdo->prepare('SELECT * FROM road_segments WHERE id = ?');
    $s->execute([$id]);
    $existing = $s->fetch();
    if (!$existing) {
        respondJson(404, ['error' => 'Ruas jalan tidak ditemukan.']);
    }
    $body = jsonInput();
    $segName = trim((string)($body['segment_name'] ?? $existing['segment_name']));
    $verStatus = (string)($body['verification_status'] ?? $existing['verification_status']);
    $isActive = array_key_exists('is_active', $body) ? ($body['is_active'] ? 1 : 0) : (int)$existing['is_active'];
    $lenKm = array_key_exists('length_km', $body) ? toNullableNumber($body['length_km']) : $existing['length_km'];

    $pdo->prepare(
        'UPDATE road_segments SET segment_name = ?, district_id = ?, length_km = ?, start_point = ?, end_point = ?, sta_start = ?, sta_end = ?, geometry_json = ?, admin_notes = ?, is_active = ?, verification_status = ?, updated_by = ?, updated_at = NOW() WHERE id = ?'
    )->execute([
        $segName,
        array_key_exists('district_id', $body) ? toNullableNumber($body['district_id']) : $existing['district_id'],
        $lenKm,
        array_key_exists('start_point', $body) ? toNullableText($body['start_point']) : $existing['start_point'],
        array_key_exists('end_point', $body) ? toNullableText($body['end_point']) : $existing['end_point'],
        array_key_exists('sta_start', $body) ? toNullableText($body['sta_start']) : $existing['sta_start'],
        array_key_exists('sta_end', $body) ? toNullableText($body['sta_end']) : $existing['sta_end'],
        array_key_exists('geometry_json', $body) ? toNullableText($body['geometry_json']) : $existing['geometry_json'],
        array_key_exists('admin_notes', $body) ? toNullableText($body['admin_notes']) : $existing['admin_notes'],
        $isActive, $verStatus, $user['id'], $id,
    ]);
    $chgType = $verStatus !== $existing['verification_status'] ? 'Verifikasi' : 'Pembaruan Data';
    $pdo->prepare('INSERT INTO road_segment_history (road_segment_id, change_type, previous_data_json, new_data_json, changed_by) VALUES (?, ?, ?, ?, ?)')
        ->execute([$id, $chgType, json_encode($existing), json_encode($body), $user['id']]);
    logAudit($pdo, $user, 'Perbarui Ruas Jalan Nasional', 'road_segments', (string)$id, "Memperbarui ruas '{$existing['segment_number']}' ({$verStatus})");
    respondJson(200, ['ok' => true]);
}

if ($route === '/road-segments/import-gis' && $method === 'POST') {
    $user = Auth::requireRole($pdo, ['super_admin', 'admin']);
    $body = jsonInput();
    $corridors = is_array($body['corridors'] ?? null) ? $body['corridors'] : [];
    $fileName = trim((string)($body['file_name'] ?? 'koridor_gis.geojson'));
    if (empty($corridors)) {
        respondJson(400, ['error' => 'Tidak ada geometri koridor jalan untuk diterapkan.']);
    }

    $allSegments = dbPrepareAll($pdo, 'SELECT id, segment_number, segment_name, geometry_json FROM road_segments');
    $byNumber = [];
    $byName = [];
    foreach ($allSegments as $seg) {
        $byNumber[strtoupper(trim((string)$seg['segment_number']))] = $seg;
        $byName[strtoupper(trim((string)$seg['segment_name']))] = $seg;
    }

    $updStmt = $pdo->prepare('UPDATE road_segments SET geometry_json = ?, updated_by = ?, updated_at = NOW() WHERE id = ?');
    $histStmt = $pdo->prepare("INSERT INTO road_segment_history (road_segment_id, change_type, previous_data_json, new_data_json, changed_by) VALUES (?, 'Impor GIS', ?, ?, ?)");

    $updated = 0;
    $unmatched = 0;
    $unmatchedNames = [];

    $pdo->beginTransaction();
    try {
        foreach ($corridors as $item) {
            $segNum = strtoupper(trim((string)($item['segment_number'] ?? '')));
            $segName = strtoupper(trim((string)($item['segment_name'] ?? '')));
            $geomJson = trim((string)($item['geometry_json'] ?? ''));
            if ($geomJson === '') {
                $unmatched++;
                continue;
            }
            $target = ($segNum !== '' && isset($byNumber[$segNum])) ? $byNumber[$segNum] : (($segName !== '' && isset($byName[$segName])) ? $byName[$segName] : null);
            if (!$target) {
                $unmatched++;
                $unmatchedNames[] = $segNum !== '' ? $segNum : ($segName !== '' ? $segName : 'Koridor tanpa nomor');
                continue;
            }
            $updStmt->execute([$geomJson, $user['id'], (int)$target['id']]);
            $histStmt->execute([
                (int)$target['id'],
                json_encode(['geometry_json' => !empty($target['geometry_json']) ? '[tersedia]' : null]),
                json_encode(['file_name' => $fileName, 'source' => 'GIS']),
                $user['id'],
            ]);
            $updated++;
        }
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        logServerException('road_segments.import_gis', $e);
        respondJson(500, ['error' => 'Gagal menyimpan geometri koridor GIS ke database.']);
    }

    logAudit($pdo, $user, 'Impor Geometri GIS Ruas', 'road_segments', null, "Impor GIS '{$fileName}': {$updated} koridor ruas diperbarui, {$unmatched} tidak cocok");
    respondJson(200, ['updated' => $updated, 'unmatched' => $unmatched, 'unmatchedNames' => array_slice($unmatchedNames, 0, 15)]);
}

// ======================== DELEGASI MODUL FASILITAS & OPERASIONAL ========================
if (handleFacilitiesRoutes($pdo, $method, $route)) {
    exit;
}

if (handleOperationsRoutes($pdo, $method, $route)) {
    exit;
}

respondJson(404, ['error' => 'Endpoint API PHP tidak ditemukan.']);
