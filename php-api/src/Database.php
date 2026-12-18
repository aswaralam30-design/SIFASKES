<?php
declare(strict_types=1);

final class Database
{
    private static ?PDO $instance = null;

    /**
     * Memastikan file konfigurasi database.php berada di luar direktori webroot (public/).
     */
    public static function resolveConfigPath(): string
    {
        $publicRoot = realpath(dirname(__DIR__) . DIRECTORY_SEPARATOR . 'public') ?: '';
        $candidates = [];

        $envPath = trim((string)(getenv('SIFASKES_DB_CONFIG') ?: ''));
        if ($envPath !== '') {
            $candidates[] = $envPath;
        }

        // Lokasi di luar direktori proyek apabila ditempatkan berdampingan di server XAMPP
        $candidates[] = dirname(__DIR__, 2) . DIRECTORY_SEPARATOR . 'sifaskes-config' . DIRECTORY_SEPARATOR . 'database.php';
        // Lokasi standar di luar webroot (php-api/config/database.php sejajar di atas public/)
        $candidates[] = dirname(__DIR__) . DIRECTORY_SEPARATOR . 'config' . DIRECTORY_SEPARATOR . 'database.php';

        foreach ($candidates as $candidate) {
            if (!is_file($candidate)) {
                continue;
            }
            $realCandidate = realpath($candidate);
            if ($realCandidate === false) {
                continue;
            }
            if ($publicRoot !== '' && str_starts_with($realCandidate, $publicRoot . DIRECTORY_SEPARATOR)) {
                throw new RuntimeException('Konfigurasi database tidak boleh ditempatkan di dalam direktori webroot publik.');
            }
            return $realCandidate;
        }

        throw new RuntimeException('Berkas konfigurasi database belum tersedia di luar direktori webroot.');
    }

    public static function connect(): PDO
    {
        if (self::$instance !== null) {
            return self::$instance;
        }

        $configFile = self::resolveConfigPath();
        $cfg = require $configFile;
        if (!is_array($cfg)) {
            throw new RuntimeException('Format konfigurasi database tidak valid.');
        }

        $dsn = sprintf(
            'mysql:host=%s;port=%s;dbname=%s;charset=%s',
            $cfg['host'] ?? '127.0.0.1',
            $cfg['port'] ?? '3306',
            $cfg['database'] ?? 'sifaskes',
            $cfg['charset'] ?? 'utf8mb4'
        );

        self::$instance = new PDO($dsn, (string)($cfg['username'] ?? ''), (string)($cfg['password'] ?? ''), [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]);

        return self::$instance;
    }
}
