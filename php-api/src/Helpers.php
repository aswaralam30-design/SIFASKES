<?php
declare(strict_types=1);

const SIFASKES_MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
const SIFASKES_SULSEL_MIN_LAT = -7.8;
const SIFASKES_SULSEL_MAX_LAT = -1.5;
const SIFASKES_SULSEL_MIN_LON = 118.2;
const SIFASKES_SULSEL_MAX_LON = 122.2;

function jsonInput(): array
{
    $raw = file_get_contents('php://input');
    $decoded = json_decode($raw ?: '{}', true);
    return is_array($decoded) ? $decoded : [];
}

function respondJson(int $status, array $payload): never
{
    if (!headers_sent()) {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        header('X-Content-Type-Options: nosniff');
    }
    echo json_encode($payload, JSON_UNESCAPED_UNICODE);
    exit;
}

function logServerException(string $context, Throwable $e): void
{
    $message = sprintf('[SIFASKES][%s] %s: %s', $context, $e::class, $e->getMessage());
    error_log($message);
    try {
        $dirs = ensureStorageDirs();
        $logDir = $dirs['logs'];
        $line = sprintf("[%s] %s\n", gmdate('c'), $message);
        @file_put_contents($logDir . DIRECTORY_SEPARATOR . 'api-error.log', $line, FILE_APPEND | LOCK_EX);
    } catch (Throwable) {
        // Abaikan jika penyimpanan log lokal belum tersedia
    }
}

function dbPrepareAll(PDO $pdo, string $sql, array $params = []): array
{
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    return $stmt->fetchAll();
}

function dbPrepareOne(PDO $pdo, string $sql, array $params = []): array|false
{
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    return $stmt->fetch();
}

function dbPrepareScalar(PDO $pdo, string $sql, array $params = []): mixed
{
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    return $stmt->fetchColumn();
}

function toNullableNumber(mixed $val): int|float|null
{
    if ($val === null || $val === '') {
        return null;
    }
    if (!is_numeric($val)) {
        return null;
    }
    $num = (float)$val;
    if (!is_finite($num)) {
        return null;
    }
    return floor($num) === $num ? (int)$num : $num;
}

function toNullableText(mixed $val): ?string
{
    if ($val === null) {
        return null;
    }
    $s = trim((string)$val);
    return $s !== '' ? $s : null;
}

function isValidSulselCoordinatePhp(?float $lat, ?float $lon): bool
{
    if ($lat === null || $lon === null) {
        return false;
    }
    if (!is_finite($lat) || !is_finite($lon)) {
        return false;
    }
    return $lat >= SIFASKES_SULSEL_MIN_LAT
        && $lat <= SIFASKES_SULSEL_MAX_LAT
        && $lon >= SIFASKES_SULSEL_MIN_LON
        && $lon <= SIFASKES_SULSEL_MAX_LON;
}

function normalizeConditionStatus(?string $raw, string $fallback = 'Baik'): string
{
    $val = strtolower(trim((string)$raw));
    if ($val === '') {
        return $fallback;
    }
    return match ($val) {
        'baik' => 'Baik',
        'rusak ringan' => 'Rusak Ringan',
        'rusak sedang' => 'Rusak Sedang',
        'rusak berat', 'tidak berfungsi' => 'Rusak Berat',
        'hilang' => 'Hilang',
        'belum disurvei', 'belum disurvey', 'belum diperiksa' => 'Belum Disurvei',
        default => in_array((string)$raw, ['Baik', 'Rusak Ringan', 'Rusak Sedang', 'Rusak Berat', 'Hilang', 'Belum Disurvei'], true)
            ? (string)$raw
            : $fallback,
    };
}

function normalizeOperationalStatus(?string $raw, ?string $conditionStatus = null): string
{
    $val = strtolower(trim((string)$raw));
    if ($val !== '') {
        return match ($val) {
            'berfungsi normal', 'beroperasi normal', 'menyala normal', 'menyala', 'normal' => 'Berfungsi Normal',
            'berfungsi sebagian', 'beroperasi sebagian', 'menyala sebagian', 'berkedip / redup', 'redup' => 'Berfungsi Sebagian',
            'tidak berfungsi', 'mati', 'mati total', 'mati / tidak berfungsi' => 'Tidak Berfungsi',
            'dalam perbaikan' => 'Dalam Perbaikan',
            'belum dioperasikan', 'belum diperiksa', 'belum disurvei', 'belum disurvey' => 'Belum Dioperasikan',
            default => in_array((string)$raw, [
                'Berfungsi Normal',
                'Berfungsi Sebagian',
                'Tidak Berfungsi',
                'Dalam Perbaikan',
                'Belum Dioperasikan',
            ], true) ? (string)$raw : 'Berfungsi Normal',
        };
    }

    return match ($conditionStatus) {
        'Baik' => 'Berfungsi Normal',
        'Rusak Ringan', 'Rusak Sedang' => 'Berfungsi Sebagian',
        'Rusak Berat', 'Hilang' => 'Tidak Berfungsi',
        'Belum Disurvei', 'Belum diperiksa' => 'Belum Dioperasikan',
        default => 'Berfungsi Normal',
    };
}

function checkFacilityVerificationEligibilityPhp(array $row): array
{
    $missing = [];
    $lat = toNullableNumber($row['latitude'] ?? null);
    $lon = toNullableNumber($row['longitude'] ?? null);

    if ($lat === null || $lon === null) {
        $missing[] = 'Koordinat lokasi (Lintang & Bujur)';
    } elseif (!isValidSulselCoordinatePhp((float)$lat, (float)$lon)) {
        $missing[] = 'Koordinat lokasi di wilayah Sulawesi Selatan';
    }

    $roadId = toNullableNumber($row['road_segment_id'] ?? null);
    if ($roadId === null || (int)$roadId <= 0) {
        $missing[] = 'Ruas jalan nasional referensi';
    }

    $cond = trim((string)($row['condition_status'] ?? ''));
    if ($cond === '' || strcasecmp($cond, 'Belum Disurvei') === 0 || strcasecmp($cond, 'Belum diperiksa') === 0) {
        $missing[] = 'Kondisi fisik hasil survei (bukan Belum Disurvei)';
    }

    return [
        'eligible' => empty($missing),
        'missing' => $missing,
    ];
}

function logAudit(
    PDO $pdo,
    ?array $user,
    string $activity,
    string $entityType,
    ?string $entityId,
    string $summary
): void {
    $stmt = $pdo->prepare(
        'INSERT INTO audit_logs (user_id, username, activity_type, entity_type, entity_id, summary, ip_address)
         VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    $stmt->execute([
        $user['id'] ?? null,
        $user['username'] ?? null,
        $activity,
        $entityType,
        $entityId,
        $summary,
        $_SERVER['REMOTE_ADDR'] ?? null,
    ]);
}

function resolveStorageBaseDir(): string
{
    $publicRoot = realpath(dirname(__DIR__) . DIRECTORY_SEPARATOR . 'public') ?: '';
    $envDir = trim((string)(getenv('SIFASKES_STORAGE_DIR') ?: ''));
    $base = $envDir !== '' ? $envDir : (dirname(__DIR__) . DIRECTORY_SEPARATOR . 'storage');

    if ($publicRoot !== '') {
        $normBase = rtrim(str_replace(['/', '\\'], DIRECTORY_SEPARATOR, $base), DIRECTORY_SEPARATOR);
        $normPub = rtrim(str_replace(['/', '\\'], DIRECTORY_SEPARATOR, $publicRoot), DIRECTORY_SEPARATOR);
        if ($normBase === $normPub || str_starts_with($normBase, $normPub . DIRECTORY_SEPARATOR)) {
            throw new RuntimeException('Direktori penyimpanan berkas tidak boleh berada di dalam webroot publik.');
        }
    }

    return $base;
}

function ensureStorageDirs(): array
{
    $base = resolveStorageBaseDir();
    $dirs = [
        'base' => $base,
        'photos' => $base . DIRECTORY_SEPARATOR . 'photos',
        'documents' => $base . DIRECTORY_SEPARATOR . 'documents',
        'backups' => $base . DIRECTORY_SEPARATOR . 'backups',
        'logs' => $base . DIRECTORY_SEPARATOR . 'logs',
    ];
    foreach ($dirs as $dir) {
        if (!is_dir($dir)) {
            mkdir($dir, 0750, true);
        }
    }

    // Pastikan direktori penyimpanan selalu terlindungi bila berada di dalam struktur web
    $htaccessPath = $base . DIRECTORY_SEPARATOR . '.htaccess';
    if (!is_file($htaccessPath)) {
        @file_put_contents($htaccessPath, "Require all denied\n");
    }

    return $dirs;
}

function haversineDistanceKm(float $lat1, float $lon1, float $lat2, float $lon2): float
{
    $r = 6371.0;
    $dLat = deg2rad($lat2 - $lat1);
    $dLon = deg2rad($lon2 - $lon1);
    $a = sin($dLat / 2) ** 2 + cos(deg2rad($lat1)) * cos(deg2rad($lat2)) * sin($dLon / 2) ** 2;
    return 2.0 * $r * asin(min(1.0, sqrt($a)));
}

function sanitizeDownloadFilename(string $rawName): string
{
    $base = basename($rawName !== '' ? $rawName : 'berkas');
    $cleaned = preg_replace('/[\r\n\t\0"\/\\\\]/', '_', $base) ?? 'berkas';
    $cleaned = trim((string)(preg_replace('/[^\w.\- ()]/', '_', $cleaned) ?? 'berkas'));
    return $cleaned !== '' ? $cleaned : 'berkas';
}

function detectFileMimeWithFinfo(string $filePath): ?string
{
    if (!class_exists('finfo')) {
        return null;
    }
    $fi = new finfo(FILEINFO_MIME_TYPE);
    $detected = $fi->file($filePath);
    if (!is_string($detected) || $detected === '') {
        return null;
    }
    return strtolower(trim(explode(';', $detected, 2)[0]));
}

function inspectUploadedFileMagic(string $filePath, string $originalName, string $kind): array
{
    if (!is_file($filePath) || !is_readable($filePath)) {
        return ['valid' => false, 'error' => 'Gagal membaca berkas unggahan untuk verifikasi tipe.'];
    }
    $size = filesize($filePath);
    if ($size === false || $size <= 0) {
        return ['valid' => false, 'error' => 'Berkas kosong atau tidak dapat dibaca.'];
    }
    if ($size > SIFASKES_MAX_UPLOAD_BYTES) {
        return ['valid' => false, 'error' => 'Ukuran berkas maksimal 10 MB.'];
    }

    $bytes = file_get_contents($filePath);
    if ($bytes === false || $bytes === '') {
        return ['valid' => false, 'error' => 'Berkas kosong atau tidak dapat dibaca.'];
    }

    $finfoMime = detectFileMimeWithFinfo($filePath);
    $clientExt = strtolower(pathinfo($originalName, PATHINFO_EXTENSION));

    if ($kind === 'photo') {
        $allowedPhotoMimes = ['image/jpeg', 'image/png', 'image/webp'];
        if ($finfoMime !== null && !in_array($finfoMime, $allowedPhotoMimes, true)) {
            return [
                'valid' => false,
                'error' => 'Tipe konten foto ditolak oleh pemeriksa berkas. Hanya JPEG, PNG, atau WebP asli yang diizinkan.',
            ];
        }

        if (str_starts_with($bytes, "\xFF\xD8\xFF")) {
            return ['valid' => true, 'mime' => 'image/jpeg', 'ext' => 'jpg'];
        }
        if (str_starts_with($bytes, "\x89PNG\x0D\x0A\x1A\x0A")) {
            return ['valid' => true, 'mime' => 'image/png', 'ext' => 'png'];
        }
        if (strlen($bytes) >= 12 && substr($bytes, 0, 4) === 'RIFF' && substr($bytes, 8, 4) === 'WEBP') {
            return ['valid' => true, 'mime' => 'image/webp', 'ext' => 'webp'];
        }
        return [
            'valid' => false,
            'error' => 'Isi berkas foto tidak valid. Hanya berkas JPEG, PNG, atau WebP asli yang diizinkan.',
        ];
    }

    if (str_starts_with($bytes, '%PDF-')) {
        if ($finfoMime !== null && !in_array($finfoMime, ['application/pdf', 'application/x-pdf'], true)) {
            return ['valid' => false, 'error' => 'Konten berkas PDF tidak konsisten dan ditolak.'];
        }
        return ['valid' => true, 'mime' => 'application/pdf', 'ext' => 'pdf'];
    }

    if (str_starts_with($bytes, "PK\x03\x04")) {
        $allowedZipMimes = [
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'application/zip',
            'application/x-zip-compressed',
            'application/octet-stream',
        ];
        if ($finfoMime !== null && !in_array($finfoMime, $allowedZipMimes, true)) {
            return ['valid' => false, 'error' => 'Tipe arsip dokumen Office tidak valid.'];
        }
        $hasContentTypes = str_contains($bytes, '[Content_Types].xml');
        $hasXl = str_contains($bytes, 'xl/');
        $hasWord = str_contains($bytes, 'word/');
        if ($hasContentTypes && $hasXl && $clientExt !== 'docx') {
            return [
                'valid' => true,
                'mime' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                'ext' => 'xlsx',
            ];
        }
        if ($hasContentTypes && $hasWord && $clientExt !== 'xlsx') {
            return [
                'valid' => true,
                'mime' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                'ext' => 'docx',
            ];
        }
        return ['valid' => false, 'error' => 'Arsip ZIP bukan dokumen XLSX atau DOCX yang valid.'];
    }

    // Validasi CSV berbasis finfo (wajib teks biasa / csv, bukan HTML/SVG/PHP/eksekutabel)
    $allowedCsvMimes = ['text/plain', 'text/csv', 'application/csv', 'text/x-csv'];
    $looksCsv = ($finfoMime !== null && in_array($finfoMime, ['text/csv', 'application/csv', 'text/x-csv'], true))
        || ($clientExt === 'csv' && ($finfoMime === null || in_array($finfoMime, $allowedCsvMimes, true)));
    if ($looksCsv) {
        $binaryPrefixes = ["\xFF\xD8\xFF", "\x89PNG\x0D\x0A\x1A\x0A", '%PDF-', "PK\x03\x04", 'MZ', "\x7FELF", 'GIF8'];
        foreach ($binaryPrefixes as $prefix) {
            if (str_starts_with($bytes, $prefix)) {
                return ['valid' => false, 'error' => 'Isi berkas CSV tidak valid.'];
            }
        }
        if (preg_match('/[\x00-\x08\x0B\x0C\x0E-\x1F]/', $bytes)) {
            return ['valid' => false, 'error' => 'Berkas CSV mengandung karakter biner tidak sah.'];
        }
        if (function_exists('mb_check_encoding') && !mb_check_encoding($bytes, 'UTF-8')) {
            return ['valid' => false, 'error' => 'Berkas CSV harus menggunakan pengkodean UTF-8 yang valid.'];
        }
        $trimmed = trim(ltrim($bytes, "\xEF\xBB\xBF"));
        $sample = strtolower(substr($trimmed, 0, 2048));
        if (
            $trimmed !== ''
            && !str_starts_with($sample, '<!doctype')
            && !str_starts_with($sample, '<html')
            && !str_contains($sample, '<script')
            && !str_starts_with($sample, '<svg')
            && !str_starts_with($sample, '<?php')
        ) {
            return ['valid' => true, 'mime' => 'text/csv', 'ext' => 'csv'];
        }
    }

    return [
        'valid' => false,
        'error' => 'Isi berkas dokumen tidak sesuai format yang diizinkan (PDF, XLSX, DOCX, atau CSV).',
    ];
}

function detectServeMimeFromFile(string $filePath, string $bucket): ?string
{
    $ext = strtolower(pathinfo($filePath, PATHINFO_EXTENSION)) ?: ($bucket === 'documents' ? 'csv' : 'jpg');
    $res = inspectUploadedFileMagic($filePath, "file.{$ext}", $bucket === 'photos' ? 'photo' : 'document');
    if (empty($res['valid'])) {
        return null;
    }
    return $res['mime'] === 'text/csv' ? 'text/csv; charset=utf-8' : $res['mime'];
}
