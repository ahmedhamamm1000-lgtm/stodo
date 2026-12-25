<?php
/**
 * موجة صوت — جسر التخزين السحابي وقاعدة البيانات لـ InfinityFree (PHP Bridge API)
 *
 * طريقة الاستخدام:
 * 1) ارفع هذا الملف إلى مجلد htdocs في حساب InfinityFree باسم api.php
 * 2) أنشئ ملف config.php بجانبه أو عدّل القيم بالأسفل ببيانات قاعدة بيانات InfinityFree
 *    ومفتاح سري قوي BRIDGE_SECRET (نفس القيمة في INFINITYFREE_BRIDGE_SECRET على الخادم).
 * 3) يُفضّل تفعيل HTTPS / SSL وتأمين مجلد uploads بملف .htaccess لمنع تنفيذ أي سكربتات.
 */

declare(strict_types=1);

// تحميل الإعدادات من ملف خارجي config.php إن وُجد (موصى به)
if (file_exists(__DIR__ . '/config.php')) {
    require_once __DIR__ . '/config.php';
}

if (!defined('DB_HOST')) define('DB_HOST', getenv('INFINITYFREE_DB_HOST') ?: 'sqlXXX.infinityfree.com');
if (!defined('DB_PORT')) define('DB_PORT', (int)(getenv('INFINITYFREE_DB_PORT') ?: 3306));
if (!defined('DB_NAME')) define('DB_NAME', getenv('INFINITYFREE_DB_NAME') ?: 'if0_XXXXXXXX_mawjat');
if (!defined('DB_USER')) define('DB_USER', getenv('INFINITYFREE_DB_USER') ?: 'if0_XXXXXXXX');
if (!defined('DB_PASS')) define('DB_PASS', getenv('INFINITYFREE_DB_PASSWORD') ?: '');
if (!defined('BRIDGE_SECRET')) define('BRIDGE_SECRET', getenv('INFINITYFREE_BRIDGE_SECRET') ?: '');

define('UPLOADS_DIR', __DIR__ . '/uploads');

const ALLOWED_EXTENSIONS = [
    'mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac',
    'mp4', 'webm', 'mov', 'mkv', 'm4v', 'avi',
    'jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'avif',
    'pdf', 'txt', 'md', 'json', 'csv', 'xml', 'zip',
    'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx',
];

const MIME_MAP = [
    'mp3' => 'audio/mpeg',
    'wav' => 'audio/wav',
    'm4a' => 'audio/mp4',
    'aac' => 'audio/aac',
    'ogg' => 'audio/ogg',
    'flac' => 'audio/flac',
    'mp4' => 'video/mp4',
    'webm' => 'video/webm',
    'mov' => 'video/quicktime',
    'mkv' => 'video/x-matroska',
    'm4v' => 'video/mp4',
    'avi' => 'video/x-msvideo',
    'jpg' => 'image/jpeg',
    'jpeg' => 'image/jpeg',
    'png' => 'image/png',
    'gif' => 'image/gif',
    'webp' => 'image/webp',
    'bmp' => 'image/bmp',
    'avif' => 'image/avif',
    'pdf' => 'application/pdf',
    'txt' => 'text/plain; charset=utf-8',
    'md' => 'text/markdown; charset=utf-8',
    'json' => 'application/json; charset=utf-8',
    'csv' => 'text/csv; charset=utf-8',
    'xml' => 'application/xml; charset=utf-8',
    'zip' => 'application/zip',
];

header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');

function json_response(int $status, array $payload): void {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function read_json_body(): array {
    $raw = file_get_contents('php://input');
    if ($raw === false || trim($raw) === '') {
        return [];
    }
    $decoded = json_decode($raw, true);
    return is_array($decoded) ? $decoded : [];
}

function get_header_value(string $name): string {
    $upper = 'HTTP_' . strtoupper(str_replace('-', '_', $name));
    if (isset($_SERVER[$upper]) && is_string($_SERVER[$upper])) {
        return trim($_SERVER[$upper]);
    }
    if (function_exists('getallheaders')) {
        $headers = getallheaders();
        if (is_array($headers)) {
            foreach ($headers as $k => $v) {
                if (strtolower($k) === strtolower($name) && is_string($v)) {
                    return trim($v);
                }
            }
        }
    }
    return '';
}

function verify_secret(): void {
    if (BRIDGE_SECRET === '' || strlen(BRIDGE_SECRET) < 12) {
        json_response(500, ['ok' => false, 'error' => 'BRIDGE_SECRET غير مضبوط داخل config.php أو api.php']);
    }
    $provided = get_header_value('X-Bridge-Secret');
    if ($provided === '') {
        $auth = get_header_value('Authorization');
        if (stripos($auth, 'Bearer ') === 0) {
            $provided = trim(substr($auth, 7));
        }
    }
    if ($provided === '' || !hash_equals(BRIDGE_SECRET, $provided)) {
        json_response(401, ['ok' => false, 'error' => 'Unauthorized: invalid bridge secret']);
    }
}

function ensure_uploads_dir(): void {
    if (!is_dir(UPLOADS_DIR)) {
        mkdir(UPLOADS_DIR, 0755, true);
    }
    $htaccess = UPLOADS_DIR . '/.htaccess';
    if (!file_exists($htaccess)) {
        $rules = "Options -Indexes -ExecCGI\n<FilesMatch \"\\.(php|phtml|php5|php7|php8|phar|cgi|pl|py|sh)$\">\n  Require all denied\n</FilesMatch>\n";
        @file_put_contents($htaccess, $rules);
    }
}

function safe_media_path(string $filename): ?string {
    if ($filename === '' || strpos($filename, '/') !== false || strpos($filename, '\\') !== false || strpos($filename, "\0") !== false) {
        return null;
    }
    $base = basename($filename);
    if ($base !== $filename || $base[0] === '.') {
        return null;
    }
    if (!preg_match('/^[a-zA-Z0-9_-]{4,80}\.([a-zA-Z0-9]{2,5})$/', $base, $m)) {
        return null;
    }
    $ext = strtolower($m[1]);
    if (!in_array($ext, ALLOWED_EXTENSIONS, true)) {
        return null;
    }
    ensure_uploads_dir();
    $dirReal = realpath(UPLOADS_DIR);
    if ($dirReal === false) {
        return null;
    }
    return $dirReal . DIRECTORY_SEPARATOR . $base;
}

function get_pdo(): PDO {
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }
    $dsn = sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', DB_HOST, DB_PORT, DB_NAME);
    $pdo = new PDO($dsn, DB_USER, DB_PASS, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
    return $pdo;
}

function ensure_tables(PDO $pdo): void {
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS `media_files` (
          `id` VARCHAR(32) NOT NULL,
          `title` VARCHAR(255) NOT NULL,
          `original_name` VARCHAR(512) NOT NULL,
          `filename` VARCHAR(255) NOT NULL,
          `size` BIGINT UNSIGNED NOT NULL DEFAULT 0,
          `mime_type` VARCHAR(128) NOT NULL DEFAULT 'application/octet-stream',
          `media_type` ENUM('audio', 'video', 'image', 'document') NOT NULL DEFAULT 'audio',
          `uploaded_at` VARCHAR(64) NOT NULL,
          `source` ENUM('upload', 'url') NOT NULL DEFAULT 'upload',
          `source_url` TEXT NULL,
          `favorite` TINYINT(1) NOT NULL DEFAULT 0,
          `duration` INT UNSIGNED NULL,
          `notes` TEXT NULL,
          `sort_order` INT NOT NULL DEFAULT 0,
          `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          PRIMARY KEY (`id`),
          UNIQUE KEY `uq_media_filename` (`filename`),
          KEY `idx_media_type` (`media_type`),
          KEY `idx_media_order` (`sort_order`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    ");
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS `ai_memory` (
          `mem_key` VARCHAR(120) NOT NULL,
          `mem_value` LONGTEXT NOT NULL,
          `tags_json` TEXT NULL,
          `updated_at` VARCHAR(64) NOT NULL,
          PRIMARY KEY (`mem_key`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    ");
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS `app_settings` (
          `setting_key` VARCHAR(100) NOT NULL,
          `setting_value` TEXT NOT NULL,
          `updated_at` VARCHAR(64) NOT NULL,
          PRIMARY KEY (`setting_key`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    ");
}

function row_to_song(array $row): array {
    $song = [
        'id' => (string)$row['id'],
        'title' => (string)$row['title'],
        'originalName' => (string)$row['original_name'],
        'filename' => (string)$row['filename'],
        'size' => (int)$row['size'],
        'mimeType' => (string)$row['mime_type'],
        'mediaType' => (string)$row['media_type'],
        'uploadedAt' => (string)$row['uploaded_at'],
        'source' => (string)$row['source'] === 'url' ? 'url' : 'upload',
        'favorite' => ((int)$row['favorite']) === 1,
        'order' => (int)$row['sort_order'],
    ];
    if ($row['source_url'] !== null && $row['source_url'] !== '') {
        $song['sourceUrl'] = (string)$row['source_url'];
    }
    if ($row['duration'] !== null && (int)$row['duration'] > 0) {
        $song['duration'] = (int)$row['duration'];
    }
    if ($row['notes'] !== null && $row['notes'] !== '') {
        $song['notes'] = (string)$row['notes'];
    }
    return $song;
}

verify_secret();

$action = isset($_GET['action']) && is_string($_GET['action']) ? trim($_GET['action']) : 'ping';

try {
    $pdo = get_pdo();
    ensure_tables($pdo);

    switch ($action) {
        case 'ping':
        case 'init': {
            $filesCount = (int)$pdo->query('SELECT COUNT(*) FROM `media_files`')->fetchColumn();
            $memCount = (int)$pdo->query('SELECT COUNT(*) FROM `ai_memory`')->fetchColumn();
            ensure_uploads_dir();
            json_response(200, [
                'ok' => true,
                'provider' => 'infinityfree',
                'filesCount' => $filesCount,
                'memoryCount' => $memCount,
                'uploadsWritable' => is_writable(UPLOADS_DIR),
                'phpVersion' => PHP_VERSION,
                'uploadMaxFilesize' => ini_get('upload_max_filesize') ?: '',
            ]);
        }

        case 'list_files': {
            $stmt = $pdo->query('SELECT * FROM `media_files` ORDER BY `sort_order` ASC, `uploaded_at` DESC');
            $rows = $stmt->fetchAll();
            json_response(200, [
                'ok' => true,
                'files' => array_map('row_to_song', $rows),
            ]);
        }

        case 'upsert_file': {
            $body = read_json_body();
            $id = isset($body['id']) ? trim((string)$body['id']) : '';
            $title = isset($body['title']) ? trim((string)$body['title']) : '';
            $originalName = isset($body['originalName']) ? (string)$body['originalName'] : $title;
            $filename = isset($body['filename']) ? trim((string)$body['filename']) : '';
            if ($id === '' || $title === '' || safe_media_path($filename) === null) {
                json_response(400, ['ok' => false, 'error' => 'بيانات الملف غير صالحة']);
            }
            $mediaType = in_array($body['mediaType'] ?? '', ['audio', 'video', 'image', 'document'], true)
                ? (string)$body['mediaType']
                : 'audio';
            $source = ($body['source'] ?? 'upload') === 'url' ? 'url' : 'upload';
            $sql = 'INSERT INTO `media_files`
                (`id`, `title`, `original_name`, `filename`, `size`, `mime_type`, `media_type`, `uploaded_at`, `source`, `source_url`, `favorite`, `duration`, `notes`, `sort_order`)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON DUPLICATE KEY UPDATE
                `title` = VALUES(`title`),
                `original_name` = VALUES(`original_name`),
                `size` = VALUES(`size`),
                `mime_type` = VALUES(`mime_type`),
                `media_type` = VALUES(`media_type`),
                `source` = VALUES(`source`),
                `source_url` = VALUES(`source_url`),
                `favorite` = VALUES(`favorite`),
                `duration` = VALUES(`duration`),
                `notes` = VALUES(`notes`),
                `sort_order` = VALUES(`sort_order`)';
            $stmt = $pdo->prepare($sql);
            $stmt->execute([
                substr($id, 0, 32),
                substr($title, 0, 255),
                substr($originalName, 0, 512),
                $filename,
                max(0, (int)($body['size'] ?? 0)),
                substr((string)($body['mimeType'] ?? 'application/octet-stream'), 0, 128),
                $mediaType,
                substr((string)($body['uploadedAt'] ?? gmdate('c')), 0, 64),
                $source,
                isset($body['sourceUrl']) && $body['sourceUrl'] !== '' ? (string)$body['sourceUrl'] : null,
                !empty($body['favorite']) ? 1 : 0,
                isset($body['duration']) && is_numeric($body['duration']) && (int)$body['duration'] > 0 ? (int)$body['duration'] : null,
                isset($body['notes']) && trim((string)$body['notes']) !== '' ? trim((string)$body['notes']) : null,
                isset($body['order']) && is_numeric($body['order']) ? (int)$body['order'] : 0,
            ]);
            json_response(200, ['ok' => true, 'id' => $id]);
        }

        case 'update_file': {
            $body = read_json_body();
            $id = isset($body['id']) ? trim((string)$body['id']) : '';
            if ($id === '') {
                json_response(400, ['ok' => false, 'error' => 'معرّف الملف مطلوب']);
            }
            $fields = [];
            $params = [];
            if (array_key_exists('title', $body) && is_string($body['title'])) {
                $fields[] = '`title` = ?';
                $params[] = substr(trim($body['title']), 0, 255);
            }
            if (array_key_exists('favorite', $body)) {
                $fields[] = '`favorite` = ?';
                $params[] = !empty($body['favorite']) ? 1 : 0;
            }
            if (array_key_exists('duration', $body) && is_numeric($body['duration'])) {
                $fields[] = '`duration` = ?';
                $params[] = max(0, (int)$body['duration']);
            }
            if (array_key_exists('notes', $body)) {
                $fields[] = '`notes` = ?';
                $val = is_string($body['notes']) ? trim($body['notes']) : '';
                $params[] = $val !== '' ? $val : null;
            }
            if (array_key_exists('order', $body) && is_numeric($body['order'])) {
                $fields[] = '`sort_order` = ?';
                $params[] = max(0, (int)$body['order']);
            }
            if (count($fields) === 0) {
                json_response(400, ['ok' => false, 'error' => 'لا توجد حقول للتحديث']);
            }
            $params[] = $id;
            $stmt = $pdo->prepare('UPDATE `media_files` SET ' . implode(', ', $fields) . ' WHERE `id` = ?');
            $stmt->execute($params);
            json_response(200, ['ok' => true, 'id' => $id]);
        }

        case 'delete_file': {
            $body = read_json_body();
            $id = isset($body['id']) ? trim((string)$body['id']) : '';
            $filename = isset($body['filename']) ? trim((string)$body['filename']) : '';
            if ($id !== '') {
                $find = $pdo->prepare('SELECT `filename` FROM `media_files` WHERE `id` = ? LIMIT 1');
                $find->execute([$id]);
                $row = $find->fetch();
                if ($row && isset($row['filename'])) {
                    $filename = (string)$row['filename'];
                }
                $del = $pdo->prepare('DELETE FROM `media_files` WHERE `id` = ?');
                $del->execute([$id]);
            }
            if ($filename !== '') {
                $path = safe_media_path($filename);
                if ($path !== null && is_file($path)) {
                    @unlink($path);
                }
            }
            json_response(200, ['ok' => true, 'deleted' => true]);
        }

        case 'reorder_files': {
            $body = read_json_body();
            $orderedIds = $body['orderedIds'] ?? [];
            if (!is_array($orderedIds)) {
                json_response(400, ['ok' => false, 'error' => 'orderedIds غير صالح']);
            }
            $pdo->beginTransaction();
            $stmt = $pdo->prepare('UPDATE `media_files` SET `sort_order` = ? WHERE `id` = ?');
            foreach (array_values($orderedIds) as $idx => $rawId) {
                if (is_string($rawId) && trim($rawId) !== '') {
                    $stmt->execute([(int)$idx, trim($rawId)]);
                }
            }
            $pdo->commit();
            json_response(200, ['ok' => true]);
        }

        case 'bulk_files': {
            $body = read_json_body();
            $bulkAction = (string)($body['bulkAction'] ?? '');
            $ids = $body['ids'] ?? [];
            if (!in_array($bulkAction, ['delete', 'favorite', 'unfavorite'], true) || !is_array($ids) || count($ids) === 0) {
                json_response(400, ['ok' => false, 'error' => 'طلب جماعي غير صالح']);
            }
            $cleanIds = array_values(array_filter(array_map('strval', $ids), fn($v) => trim($v) !== ''));
            if (count($cleanIds) === 0) {
                json_response(200, ['ok' => true]);
            }
            $placeholders = implode(',', array_fill(0, count($cleanIds), '?'));
            if ($bulkAction === 'delete') {
                $find = $pdo->prepare("SELECT `filename` FROM `media_files` WHERE `id` IN ($placeholders)");
                $find->execute($cleanIds);
                foreach ($find->fetchAll() as $row) {
                    $p = safe_media_path((string)$row['filename']);
                    if ($p !== null && is_file($p)) {
                        @unlink($p);
                    }
                }
                $del = $pdo->prepare("DELETE FROM `media_files` WHERE `id` IN ($placeholders)");
                $del->execute($cleanIds);
            } else {
                $fav = $bulkAction === 'favorite' ? 1 : 0;
                $params = array_merge([$fav], $cleanIds);
                $upd = $pdo->prepare("UPDATE `media_files` SET `favorite` = ? WHERE `id` IN ($placeholders)");
                $upd->execute($params);
            }
            json_response(200, ['ok' => true]);
        }

        case 'upload_file': {
            $filename = isset($_POST['filename']) ? trim((string)$_POST['filename']) : '';
            $target = safe_media_path($filename);
            if ($target === null) {
                json_response(400, ['ok' => false, 'error' => 'اسم ملف غير مسموح']);
            }
            if (!isset($_FILES['file']) || !is_array($_FILES['file']) || ($_FILES['file']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
                json_response(400, ['ok' => false, 'error' => 'لم يتم استلام الملف المرفوع']);
            }
            $tmp = (string)$_FILES['file']['tmp_name'];
            $head = @file_get_contents($tmp, false, null, 0, 32);
            if (is_string($head)) {
                $lower = ltrim(strtolower($head));
                if (str_starts_with($lower, '<!doctype') || str_starts_with($lower, '<html') || str_starts_with($lower, '<script') || str_starts_with($lower, '<?php')) {
                    json_response(400, ['ok' => false, 'error' => 'محتوى الملف غير مسموح']);
                }
            }
            if (!move_uploaded_file($tmp, $target)) {
                json_response(500, ['ok' => false, 'error' => 'فشل حفظ الملف على InfinityFree']);
            }
            json_response(200, ['ok' => true, 'filename' => $filename, 'size' => (int)filesize($target)]);
        }

        case 'download_file': {
            $filename = isset($_GET['filename']) ? trim((string)$_GET['filename']) : '';
            $target = safe_media_path($filename);
            if ($target === null || !is_file($target)) {
                json_response(404, ['ok' => false, 'error' => 'الملف غير موجود']);
            }
            $size = (int)filesize($target);
            $ext = strtolower(pathinfo($target, PATHINFO_EXTENSION));
            $mime = MIME_MAP[$ext] ?? 'application/octet-stream';
            header('Content-Type: ' . $mime);
            header('Accept-Ranges: bytes');
            header('Content-Length: ' . $size);
            $fp = fopen($target, 'rb');
            if ($fp !== false) {
                fpassthru($fp);
                fclose($fp);
            }
            exit;
        }

        case 'list_memory': {
            $rows = $pdo->query('SELECT `mem_key`, `mem_value`, `tags_json`, `updated_at` FROM `ai_memory` ORDER BY `updated_at` DESC')->fetchAll();
            $entries = array_map(function ($r) {
                $tags = [];
                if (isset($r['tags_json']) && is_string($r['tags_json']) && $r['tags_json'] !== '') {
                    $decoded = json_decode($r['tags_json'], true);
                    if (is_array($decoded)) $tags = $decoded;
                }
                return [
                    'key' => (string)$r['mem_key'],
                    'value' => (string)$r['mem_value'],
                    'tags' => $tags,
                    'updatedAt' => (string)$r['updated_at'],
                ];
            }, $rows);
            json_response(200, ['ok' => true, 'memory' => $entries]);
        }

        case 'upsert_memory': {
            $body = read_json_body();
            $key = isset($body['key']) ? trim((string)$body['key']) : '';
            $value = isset($body['value']) ? (string)$body['value'] : '';
            if ($key === '' || strlen($key) > 120 || $value === '') {
                json_response(400, ['ok' => false, 'error' => 'بيانات الذاكرة غير صالحة']);
            }
            $tags = isset($body['tags']) && is_array($body['tags']) ? json_encode(array_values($body['tags']), JSON_UNESCAPED_UNICODE) : '[]';
            $updatedAt = isset($body['updatedAt']) ? (string)$body['updatedAt'] : gmdate('c');
            $stmt = $pdo->prepare(
                'INSERT INTO `ai_memory` (`mem_key`, `mem_value`, `tags_json`, `updated_at`) VALUES (?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE `mem_value` = VALUES(`mem_value`), `tags_json` = VALUES(`tags_json`), `updated_at` = VALUES(`updated_at`)'
            );
            $stmt->execute([$key, $value, $tags, $updatedAt]);
            json_response(200, ['ok' => true, 'key' => $key]);
        }

        case 'delete_memory': {
            $body = read_json_body();
            $key = isset($body['key']) ? trim((string)$body['key']) : '';
            if ($key !== '') {
                $stmt = $pdo->prepare('DELETE FROM `ai_memory` WHERE `mem_key` = ?');
                $stmt->execute([$key]);
            }
            json_response(200, ['ok' => true, 'deleted' => true]);
        }

        case 'get_setting': {
            $key = isset($_GET['key']) ? trim((string)$_GET['key']) : '';
            $stmt = $pdo->prepare('SELECT `setting_value` FROM `app_settings` WHERE `setting_key` = ? LIMIT 1');
            $stmt->execute([$key]);
            $row = $stmt->fetch();
            json_response(200, ['ok' => true, 'value' => $row ? (string)$row['setting_value'] : null]);
        }

        case 'set_setting': {
            $body = read_json_body();
            $key = isset($body['key']) ? trim((string)$body['key']) : '';
            $value = isset($body['value']) ? (string)$body['value'] : '';
            if ($key === '') {
                json_response(400, ['ok' => false, 'error' => 'مفتاح الإعداد مطلوب']);
            }
            $stmt = $pdo->prepare(
                'INSERT INTO `app_settings` (`setting_key`, `setting_value`, `updated_at`) VALUES (?, ?, ?)
                 ON DUPLICATE KEY UPDATE `setting_value` = VALUES(`setting_value`), `updated_at` = VALUES(`updated_at`)'
            );
            $stmt->execute([$key, $value, gmdate('c')]);
            json_response(200, ['ok' => true]);
        }

        default:
            json_response(400, ['ok' => false, 'error' => 'Action not supported']);
    }
} catch (Throwable $e) {
    json_response(500, ['ok' => false, 'error' => 'خطأ في خادم قاعدة البيانات على InfinityFree']);
}
