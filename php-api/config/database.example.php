<?php
declare(strict_types=1);

/**
 * Konfigurasi Database MySQL / MariaDB (XAMPP)
 * PENTING: Salin file ini menjadi database.php dan simpan di luar direktori publik (di luar htdocs/public).
 */
return [
    'host' => getenv('DB_HOST') ?: '127.0.0.1',
    'port' => getenv('DB_PORT') ?: '3306',
    'database' => getenv('DB_NAME') ?: 'sifaskes',
    'username' => getenv('DB_USER') ?: 'sifaskes_app_user',
    'password' => getenv('DB_PASS') ?: '',
    'charset' => 'utf8mb4',
];
