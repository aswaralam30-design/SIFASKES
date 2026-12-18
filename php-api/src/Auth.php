<?php
declare(strict_types=1);

final class Auth
{
    public const ALLOWED_ROLES = ['super_admin', 'admin', 'teknisi'];
    public const FILE_TOKEN_MAX_TTL_SEC = 60;
    private const TOKEN_TTL_SEC = 43200; // 12 jam
    private const RATE_MAX_ATTEMPTS = 7;
    private const RATE_WINDOW_SEC = 900; // 15 menit
    private const RATE_BLOCK_SEC = 900;  // 15 menit

    public static function startSession(): void
    {
        if (session_status() === PHP_SESSION_NONE && PHP_SAPI !== 'cli') {
            session_start([
                'cookie_httponly' => true,
                'cookie_samesite' => 'Lax',
                'use_strict_mode' => true,
            ]);
        }
    }

    private static function getSigningSecret(): string
    {
        $envSecret = trim((string)(getenv('SESSION_SECRET') ?: getenv('SIFASKES_AUTH_SECRET') ?: ''));
        $envMode = strtolower(trim((string)(getenv('APP_ENV') ?: getenv('NODE_ENV') ?: 'development')));

        if ($envMode === 'production' && strlen($envSecret) >= 32) {
            return $envSecret;
        }
        if (strlen($envSecret) >= 32) {
            return $envSecret;
        }

        $storageBase = function_exists('resolveStorageBaseDir')
            ? resolveStorageBaseDir()
            : (dirname(__DIR__) . DIRECTORY_SEPARATOR . 'storage');
        if (!is_dir($storageBase)) {
            mkdir($storageBase, 0750, true);
        }
        $secretFile = $storageBase . DIRECTORY_SEPARATOR . '.auth_secret';
        if (is_file($secretFile)) {
            $stored = trim((string)file_get_contents($secretFile));
            if (strlen($stored) >= 32) {
                return $stored;
            }
        }
        $generated = bin2hex(random_bytes(32));
        file_put_contents($secretFile, $generated, LOCK_EX);
        @chmod($secretFile, 0600);
        return $generated;
    }

    public static function isBootstrapTokenConfigured(): bool
    {
        $expected = trim((string)(getenv('BOOTSTRAP_TOKEN') ?: ''));
        return $expected !== '';
    }

    public static function verifyBootstrapToken(?string $submitted): array
    {
        $expected = trim((string)(getenv('BOOTSTRAP_TOKEN') ?: ''));
        if ($expected === '') {
            return ['configured' => false, 'valid' => false];
        }
        $cleanSubmitted = trim((string)($submitted ?? ''));
        if ($cleanSubmitted === '') {
            return ['configured' => true, 'valid' => false];
        }
        $expectedHash = hash('sha256', $expected, true);
        $submittedHash = hash('sha256', $cleanSubmitted, true);
        return [
            'configured' => true,
            'valid' => hash_equals($expectedHash, $submittedHash),
        ];
    }

    private static function base64UrlEncode(string $data): string
    {
        return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
    }

    private static function base64UrlDecode(string $data): string|false
    {
        $pad = strlen($data) % 4;
        if ($pad > 0) {
            $data .= str_repeat('=', 4 - $pad);
        }
        return base64_decode(strtr($data, '-_', '+/'), true);
    }

    public static function createToken(int $userId, string $role): string
    {
        $payload = [
            'uid' => $userId,
            'role' => $role,
            'exp' => time() + self::TOKEN_TTL_SEC,
        ];
        $encoded = self::base64UrlEncode(json_encode($payload, JSON_THROW_ON_ERROR));
        $sig = hash_hmac('sha256', $encoded, self::getSigningSecret(), true);
        return $encoded . '.' . self::base64UrlEncode($sig);
    }

    public static function verifyToken(string $token): ?array
    {
        $parts = explode('.', trim($token), 2);
        if (count($parts) !== 2) {
            return null;
        }
        [$encoded, $sigB64] = $parts;
        $expectedSig = self::base64UrlEncode(
            hash_hmac('sha256', $encoded, self::getSigningSecret(), true)
        );
        if (!hash_equals($expectedSig, $sigB64)) {
            return null;
        }
        $decoded = self::base64UrlDecode($encoded);
        if ($decoded === false) {
            return null;
        }
        $payload = json_decode($decoded, true);
        if (!is_array($payload) || empty($payload['uid']) || empty($payload['exp'])) {
            return null;
        }
        if ((int)$payload['exp'] < time()) {
            return null;
        }
        return $payload;
    }

    public static function hasUnsupportedQueryToken(): bool
    {
        return isset($_GET['token']) && trim((string)$_GET['token']) !== '';
    }

    public static function extractBearerToken(): ?string
    {
        // Dukungan token melalui query string (?token=) dihapus sepenuhnya demi keamanan
        $header = $_SERVER['HTTP_AUTHORIZATION']
            ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION']
            ?? '';
        if ($header === '' && function_exists('apache_request_headers')) {
            $headers = apache_request_headers();
            foreach ($headers as $k => $v) {
                if (strcasecmp((string)$k, 'Authorization') === 0) {
                    $header = (string)$v;
                    break;
                }
            }
        }
        if (preg_match('/^Bearer\s+(\S+)$/i', trim((string)$header), $m)) {
            return $m[1];
        }
        return null;
    }

    private static function loadActiveUserById(PDO $pdo, int $userId): ?array
    {
        if ($userId <= 0) {
            return null;
        }
        $stmt = $pdo->prepare(
            'SELECT u.id, u.username, u.full_name, u.nip, u.email, u.phone, u.photo_path, u.is_active, u.last_login_at, u.created_at, r.code AS role
             FROM users u
             INNER JOIN roles r ON r.id = u.role_id
             WHERE u.id = ? AND u.is_active = 1 LIMIT 1'
        );
        $stmt->execute([$userId]);
        $user = $stmt->fetch();
        if ($user && in_array($user['role'], self::ALLOWED_ROLES, true)) {
            $user['id'] = (int)$user['id'];
            $user['is_active'] = (int)$user['is_active'];
            return $user;
        }
        return null;
    }

    public static function currentUser(PDO $pdo): ?array
    {
        if (self::hasUnsupportedQueryToken()) {
            return null;
        }

        $userId = null;

        $token = self::extractBearerToken();
        if ($token !== null) {
            $payload = self::verifyToken($token);
            if ($payload !== null) {
                $userId = (int)$payload['uid'];
            }
        }

        if ($userId === null) {
            self::startSession();
            if (!empty($_SESSION['user_id'])) {
                $userId = (int)$_SESSION['user_id'];
            }
        }

        if ($userId === null || $userId <= 0) {
            return null;
        }

        return self::loadActiveUserById($pdo, $userId);
    }

    public static function requireRole(PDO $pdo, array $roles): array
    {
        if (self::hasUnsupportedQueryToken()) {
            respondJson(401, ['error' => 'Autentikasi melalui parameter query ?token= tidak didukung. Gunakan header Authorization.']);
        }
        $user = self::currentUser($pdo);
        if (!$user) {
            respondJson(401, ['error' => 'Sesi tidak valid. Silakan login kembali.']);
        }
        if (!in_array($user['role'], $roles, true)) {
            respondJson(403, ['error' => 'Akses ditolak untuk peran pengguna Anda.']);
        }
        return $user;
    }

    public static function createFileDownloadToken(
        PDO $pdo,
        int $userId,
        string $targetPath,
        int $ttlSeconds = self::FILE_TOKEN_MAX_TTL_SEC
    ): array {
        $clampedTtl = max(1, min(self::FILE_TOKEN_MAX_TTL_SEC, $ttlSeconds));
        $rawToken = self::base64UrlEncode(random_bytes(32));
        $tokenHash = hash('sha256', $rawToken);
        $nowMs = (int)floor(microtime(true) * 1000);
        $expiresAtMs = $nowMs + ($clampedTtl * 1000);

        $pdo->prepare('DELETE FROM file_download_tokens WHERE expires_at < ? OR used_at IS NOT NULL')
            ->execute([$nowMs - 300000]);
        $pdo->prepare(
            'INSERT INTO file_download_tokens (token_hash, user_id, target_path, expires_at, used_at)
             VALUES (?, ?, ?, ?, NULL)'
        )->execute([$tokenHash, $userId, $targetPath, $expiresAtMs]);

        return [
            'token' => $rawToken,
            'expiresIn' => $clampedTtl,
        ];
    }

    public static function consumeFileDownloadToken(
        PDO $pdo,
        string $rawToken,
        string $targetPath
    ): ?array {
        $cleaned = trim($rawToken);
        if ($cleaned === '') {
            return null;
        }
        $tokenHash = hash('sha256', $cleaned);
        $nowMs = (int)floor(microtime(true) * 1000);
        $driver = (string)$pdo->getAttribute(PDO::ATTR_DRIVER_NAME);
        $lockClause = $driver === 'mysql' ? ' FOR UPDATE' : '';

        $pdo->beginTransaction();
        try {
            $stmt = $pdo->prepare(
                'SELECT token_hash, user_id, target_path, expires_at, used_at
                 FROM file_download_tokens WHERE token_hash = ?' . $lockClause
            );
            $stmt->execute([$tokenHash]);
            $row = $stmt->fetch();
            if (
                !$row
                || $row['used_at'] !== null
                || (int)$row['expires_at'] < $nowMs
                || (string)$row['target_path'] !== $targetPath
            ) {
                $pdo->rollBack();
                return null;
            }
            $upd = $pdo->prepare(
                'UPDATE file_download_tokens SET used_at = ?
                 WHERE token_hash = ? AND used_at IS NULL AND expires_at >= ?'
            );
            $upd->execute([$nowMs, $tokenHash, $nowMs]);
            if ($upd->rowCount() !== 1) {
                $pdo->rollBack();
                return null;
            }
            $userId = (int)$row['user_id'];
            $pdo->commit();
        } catch (Throwable) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            return null;
        }

        return self::loadActiveUserById($pdo, $userId);
    }

    public static function requireFileAccess(PDO $pdo, array $roles, string $targetPath): array
    {
        if (self::hasUnsupportedQueryToken()) {
            respondJson(401, ['error' => 'Unduhan melalui parameter ?token= tidak didukung. Gunakan header Authorization atau token sekali pakai (?ft=).']);
        }
        // Prioritaskan autentikasi melalui header Authorization: Bearer <token> (fetch -> blob)
        $user = null;
        $bearer = self::extractBearerToken();
        if ($bearer !== null) {
            $payload = self::verifyToken($bearer);
            if ($payload !== null) {
                $user = self::loadActiveUserById($pdo, (int)$payload['uid']);
            }
        }
        // Fallback: token sekali pakai berumur pendek (?ft=...) khusus untuk jalur berkas tersebut
        if ($user === null && !empty($_GET['ft'])) {
            $user = self::consumeFileDownloadToken($pdo, (string)$_GET['ft'], $targetPath);
        }
        if ($user === null) {
            self::startSession();
            if (!empty($_SESSION['user_id'])) {
                $user = self::loadActiveUserById($pdo, (int)$_SESSION['user_id']);
            }
        }

        if (!$user) {
            respondJson(401, ['error' => 'Token akses berkas tidak valid atau sudah kedaluwarsa.']);
        }
        if (!in_array($user['role'], $roles, true)) {
            respondJson(403, ['error' => 'Akses ditolak untuk berkas ini.']);
        }
        return $user;
    }

    public static function hashPassword(string $password): string
    {
        return password_hash($password, PASSWORD_DEFAULT);
    }

    public static function verifyPassword(string $password, string $hash): bool
    {
        if (str_starts_with($hash, 'scrypt$')) {
            $parts = explode('$', $hash);
            if (count($parts) === 3) {
                return false;
            }
        }
        return password_verify($password, $hash);
    }

    public static function rateLimitKeys(string $ip, string $username): array
    {
        $normIp = strtolower(trim($ip)) ?: 'unknown';
        $normUser = strtolower(trim($username)) ?: 'unknown';
        $ipKey = strlen($normIp) > 100
            ? 'ip:h:' . substr(hash('sha256', $normIp), 0, 48)
            : 'ip:' . $normIp;
        $userKey = strlen($normUser) > 100
            ? 'user:h:' . substr(hash('sha256', $normUser), 0, 48)
            : 'user:' . $normUser;
        return [$ipKey, $userKey];
    }

    public static function checkLoginRateLimit(PDO $pdo, string $ip, string $username): array
    {
        [$ipKey, $userKey] = self::rateLimitKeys($ip, $username);
        $nowMs = (int)floor(microtime(true) * 1000);
        $stmt = $pdo->prepare('SELECT rate_key, blocked_until FROM login_rate_limits WHERE rate_key IN (?, ?)');
        $stmt->execute([$ipKey, $userKey]);
        $maxBlocked = 0;
        foreach ($stmt->fetchAll() as $row) {
            $blockedUntil = (int)($row['blocked_until'] ?? 0);
            if ($blockedUntil > $maxBlocked) {
                $maxBlocked = $blockedUntil;
            }
        }
        if ($maxBlocked > $nowMs) {
            return [
                'allowed' => false,
                'retryAfterSec' => max(1, (int)ceil(($maxBlocked - $nowMs) / 1000)),
            ];
        }
        return ['allowed' => true, 'retryAfterSec' => 0];
    }

    private static function incrementRateLimitKey(PDO $pdo, string $key, int $nowMs): array
    {
        $windowMs = self::RATE_WINDOW_SEC * 1000;
        $blockMs = self::RATE_BLOCK_SEC * 1000;
        $driver = (string)$pdo->getAttribute(PDO::ATTR_DRIVER_NAME);
        $lockClause = $driver === 'mysql' ? ' FOR UPDATE' : '';

        $stmt = $pdo->prepare('SELECT failures_json FROM login_rate_limits WHERE rate_key = ?' . $lockClause);
        $stmt->execute([$key]);
        $row = $stmt->fetch();
        $failures = [];
        if ($row && !empty($row['failures_json'])) {
            $decoded = json_decode((string)$row['failures_json'], true);
            if (is_array($decoded)) {
                $failures = array_values(array_filter(
                    $decoded,
                    static fn($ts): bool => is_numeric($ts) && ($nowMs - (int)$ts) < $windowMs
                ));
            }
        }
        $failures[] = $nowMs;
        $count = count($failures);
        $blocked = $count >= self::RATE_MAX_ATTEMPTS;
        $blockedUntil = $blocked ? ($nowMs + $blockMs) : 0;

        if ($driver === 'sqlite') {
            $pdo->prepare(
                'INSERT INTO login_rate_limits (rate_key, failures_json, blocked_until, updated_at)
                 VALUES (?, ?, ?, ?)
                 ON CONFLICT(rate_key) DO UPDATE SET
                   failures_json = excluded.failures_json,
                   blocked_until = excluded.blocked_until,
                   updated_at = excluded.updated_at'
            )->execute([$key, json_encode($failures), $blockedUntil, $nowMs]);
        } else {
            $pdo->prepare(
                'INSERT INTO login_rate_limits (rate_key, failures_json, blocked_until, updated_at)
                 VALUES (?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE
                   failures_json = VALUES(failures_json),
                   blocked_until = VALUES(blocked_until),
                   updated_at = VALUES(updated_at)'
            )->execute([$key, json_encode($failures), $blockedUntil, $nowMs]);
        }

        return [
            'blocked' => $blocked,
            'remainingAttempts' => $blocked ? 0 : max(0, self::RATE_MAX_ATTEMPTS - $count),
        ];
    }

    public static function recordLoginFailure(PDO $pdo, string $ip, string $username): array
    {
        [$ipKey, $userKey] = self::rateLimitKeys($ip, $username);
        $nowMs = (int)floor(microtime(true) * 1000);

        $pdo->beginTransaction();
        try {
            $ipRes = self::incrementRateLimitKey($pdo, $ipKey, $nowMs);
            $userRes = self::incrementRateLimitKey($pdo, $userKey, $nowMs);
            $staleCutoff = $nowMs - (self::RATE_WINDOW_SEC * 2000);
            $pdo->prepare('DELETE FROM login_rate_limits WHERE updated_at < ? AND blocked_until < ?')
                ->execute([$staleCutoff, $nowMs]);
            $pdo->commit();
            return [
                'blocked' => $ipRes['blocked'] || $userRes['blocked'],
                'remainingAttempts' => min($ipRes['remainingAttempts'], $userRes['remainingAttempts']),
            ];
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }
    }

    public static function resetLoginRateLimit(PDO $pdo, string $ip, string $username): void
    {
        [$ipKey, $userKey] = self::rateLimitKeys($ip, $username);
        $pdo->prepare('DELETE FROM login_rate_limits WHERE rate_key IN (?, ?)')->execute([$ipKey, $userKey]);
    }
}
