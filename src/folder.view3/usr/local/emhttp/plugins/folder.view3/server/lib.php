<?php
    define('FV3_DEBUG_MODE', file_exists('/tmp/fv3_debug_enabled'));
    $fv3_debug_log_file = "/tmp/folder_view3_php_debug.log";

    function fv3_atomic_write(string $path, $data, int $perms = 0660): bool {
        // Reject a non-string payload (e.g. json_encode()/file_get_contents() returned false) so a failed encode/read never blanks a good file.
        if (!is_string($data)) return false;
        $tmp = $path . '.tmp.' . getmypid() . '.' . uniqid('', true);
        // Treat a short/partial write as failure too — file_put_contents returns a byte count (not false) on a truncated write, e.g. flash ENOSPC.
        if (@file_put_contents($tmp, $data) !== strlen($data)) { @unlink($tmp); return false; }
        @chmod($tmp, $perms);
        if (@rename($tmp, $path)) return true;
        @unlink($tmp);
        return false;
    }

    // WebUI values come from container labels and are rendered into <a href> — allow only http(s)/relative, block javascript:/data: etc.
    function fv3_safe_http_url(string $url): string {
        $url = trim($url);
        if ($url === '') return '';
        if (preg_match('#^https?://#i', $url) || $url[0] === '/') return $url;
        return '';
    }

    function fv3_read_json(string $path): array {
        if (!file_exists($path)) return [];
        $raw = @file_get_contents($path);
        if ($raw === false) return [];
        $data = json_decode($raw, true);
        return is_array($data) ? $data : [];
    }

    // Like fv3_read_json but keeps the tri-state: [] = file absent (a legitimate fresh
    // state), null = file EXISTS but is unreadable or malformed. Use before any write
    // that would persist "empty" — corrupt-as-empty must fail closed, never fall through.
    function fv3_read_json_strict(string $path): ?array {
        if (!file_exists($path)) return [];
        $raw = @file_get_contents($path);
        if ($raw === false) return null;
        if (trim($raw) === '') return [];
        $data = json_decode($raw, true);
        return is_array($data) ? $data : null;
    }

    // Shared guard for the flock'd settings read-modify-write: a corrupt (non-empty,
    // undecodable) settings.json aborts the request instead of resetting every other
    // setting on the next save.
    function fv3_decode_settings_or_abort($fp, $raw): array {
        // A failed stream read (false) is as unreadable as corrupt JSON — never treat
        // either as an empty file, or the next save resets every other setting.
        if (is_string($raw) && trim($raw) === '') return [];
        $data = is_string($raw) ? json_decode($raw, true) : null;
        // A JSON list is not a settings map either: merging into one keeps its entries as junk keys
        if (!is_array($data) || ($data !== [] && array_is_list($data))) {
            flock($fp, LOCK_UN);
            fclose($fp);
            fv3_error_log('settings-decode', 'settings.json is unreadable or corrupt');
            http_response_code(500);
            header('Content-Type: application/json');
            echo json_encode(['error' => 'settings.json is unreadable — refusing to save so other settings are not reset']);
            exit;
        }
        return $data;
    }

    function fv3_debug_log($message) {
        if (FV3_DEBUG_MODE) {
            global $fv3_debug_log_file;
            $timestamp = date("Y-m-d H:i:s");
            if (is_array($message) || is_object($message)) {
                $message = json_encode($message);
            }
            @file_put_contents($fv3_debug_log_file, "[$timestamp] $message\n", FILE_APPEND);
            @chmod($fv3_debug_log_file, 0600);
        }
    }

    if (FV3_DEBUG_MODE && isset($_GET['type']) && basename($_SERVER['SCRIPT_NAME']) === 'read_info.php') {
        @file_put_contents($fv3_debug_log_file, "--- FolderView3 lib.php readInfo Start ---\n");
    }

    // Masks secret-shaped values in query, JSON, header and URL-userinfo form. Mirrors fv3RedactString()
    // in scripts/debug.js — keep the two pattern lists identical.
    function fv3_redact(string $s): string {
        $rules = [
            '/((?:token|api[_-]?key|key|secret|password|passwd|pass|auth|authorization|credential)=)[^&\s"\'\\\\]+/i' => '$1[redacted]',
            '/("[^"\\\\]*(?:token|api[_-]?key|secret|password|passwd|authorization|credential|private[_-]?key|access[_-]?key)[^"\\\\]*"\s*:\s*")(?:[^"\\\\]|\\\\.)*(")/i' => '$1[redacted]$2',
            '/((?:authorization|x-api-key|x-auth-token|cookie|set-cookie)\s*:\s*)[^\r\n"\'\\\\]+/i' => '$1[redacted]',
            '#(://)[^/\s@"\'\\\\]+@#' => '$1[redacted]@',
        ];
        foreach ($rules as $re => $to) { $r = preg_replace($re, $to, $s); if ($r !== null) $s = $r; }
        return $s;
    }

    // Always-on (unlike fv3_debug_log, gated behind /tmp/fv3_debug_enabled): every endpoint
    // error lands here so a report never depends on debug mode having been armed in advance.
    function fv3_error_log(string $context, string $message): void {
        global $configDir;
        static $seen = [];
        $entry = "$context: " . fv3_redact($message);
        // The log lives on the flash: an entry is written once per request, and a repeat of the
        // previous line at most once a minute
        if (isset($seen[$entry])) return;
        $seen[$entry] = true;
        if (!is_dir($configDir)) { @mkdir($configDir, 0770, true); }
        $path = "$configDir/error.log";
        // Every call inside is @-suppressed: a warning here would re-enter the error handler
        $fp = @fopen($path, 'c+');
        if (!$fp) return;
        if (@flock($fp, LOCK_EX)) {
            $st = @fstat($fp);
            $size = is_array($st) ? (int)$st['size'] : 0;
            if ($size > 0 && fv3_error_log_repeats($fp, $size, $entry)) {
                @flock($fp, LOCK_UN);
                @fclose($fp);
                return;
            }
            // Cap growth under the same lock as the append, keeping the newest ~150KB from a line boundary
            if ($size > 262144) {
                $all = @stream_get_contents($fp, -1, 0);
                $tail = is_string($all) ? substr($all, -153600) : '';
                $nl = strpos($tail, "\n");
                if ($nl !== false) $tail = substr($tail, $nl + 1);
                @ftruncate($fp, 0);
                @rewind($fp);
                @fwrite($fp, $tail);
            }
            @fseek($fp, 0, SEEK_END);
            @fwrite($fp, '[' . date('Y-m-d H:i:s') . "] $entry\n");
            @fflush($fp);
            @flock($fp, LOCK_UN);
        }
        @fclose($fp);
        @chmod($path, 0600);
    }

    // True when the same entry was written within the last minute (the newest ~2KB of the log is checked)
    function fv3_error_log_repeats($fp, int $size, string $entry): bool {
        $chunk = min($size, 2048);
        if (@fseek($fp, -$chunk, SEEK_END) !== 0) return false;
        $tail = @stream_get_contents($fp);
        if (!is_string($tail)) return false;
        foreach (explode("\n", $tail) as $line) {
            if (preg_match('/^\[(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)\] (.*)$/', $line, $m) && $m[2] === $entry && (time() - (int)strtotime($m[1])) < 60) return true;
        }
        return false;
    }

    // Tail for read_error_log.php: '' when there is no log yet, null when one exists but cannot be read
    function fv3_read_error_log_tail(): ?string {
        global $configDir;
        $path = "$configDir/error.log";
        if (!file_exists($path)) return '';
        $raw = @file_get_contents($path);
        if ($raw === false) return null;
        $lines = explode("\n", trim($raw));
        return implode("\n", array_slice($lines, -200));
    }

    // Safety net for anything not caught explicitly: log, then answer the generic JSON 500 so the
    // client sees a failure rather than a blank 200 that fv3SafeParse would mask
    set_exception_handler(function(\Throwable $e) {
        fv3_error_log('uncaught', get_class($e) . ': ' . $e->getMessage() . ' at ' . basename($e->getFile()) . ':' . $e->getLine());
        if (!headers_sent()) { http_response_code(500); header('Content-Type: application/json'); }
        echo json_encode(['error' => 'Internal error']);
    });
    // Non-fatal PHP errors don't end the request, so only log them; deprecations are noise, not failures.
    // Only files under FV3's folder: a warning raised in Unraid's code (libvirt.php...) stays in Unraid's phplog alone
    set_error_handler(function(int $severity, string $message, string $file, int $line): bool {
        if (!(error_reporting() & $severity) || ($severity & (E_DEPRECATED | E_USER_DEPRECATED))) return false;
        if (!str_starts_with($file, dirname(__DIR__) . '/')) return false;
        fv3_error_log('php-error', "$message at " . basename($file) . ":$line");
        return false;
    });

    function fv3_validate_type($type): string {
        // Untyped on purpose: a crafted type[]=x request reaches every endpoint as an
        // array, and a string-typed parameter would fatal (TypeError) instead of 400ing.
        if (!is_string($type) || !in_array($type, ['docker', 'vm'], true)) {
            http_response_code(400);
            exit;
        }
        return $type;
    }

    // A POST field as a string, else a 400: like type above, an x[]= array must not reach a typed param
    function fv3_post_string(string $key, string $default = ''): string {
        $value = $_POST[$key] ?? $default;
        if (!is_string($value)) {
            http_response_code(400);
            exit;
        }
        return $value;
    }

    // For a field whose absence would read as "empty" and wipe saved state: missing is a 400, never a default
    function fv3_post_required(string $key): string {
        if (!array_key_exists($key, $_POST)) {
            http_response_code(400);
            header('Content-Type: application/json');
            echo json_encode(['error' => "Missing field: $key"]);
            exit;
        }
        return fv3_post_string($key);
    }

    function fv3_security_headers(): void {
        header('X-Content-Type-Options: nosniff');
        header('X-Frame-Options: DENY');
        header('Referrer-Policy: strict-origin-when-cross-origin');
        header('Cache-Control: no-store');
    }

    function fv3_require_post(): void {
        if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
            http_response_code(405);
            header('Allow: POST');
            exit;
        }
    }

    function fv3_post_init(): void {
        fv3_security_headers();
        fv3_require_post();
        // langs/script.php reads this header as "the plugin's own script answered", not Unraid's CSRF drop or its login page
        header('X-FV3-Answer: 1');
        // CSRF is enforced globally by Unraid's local_prepend.php (php auto_prepend_file):
        // it validates csrf_token against $var['csrf_token'] on every POST and then unsets
        // both $_POST['csrf_token'] and $_SERVER['HTTP_X_CSRF_TOKEN'] before this script runs.
        // A second check here cannot see the token (already consumed) and would 403 every
        // legitimate request, so we rely on Unraid's enforcement.
    }

    // A save that went through answers JSON: with fv3_post_init()'s header it is how langs/script.php tells the plugin's
    // answer from a POST that never reached it. Never call it after a write that failed
    // $extra: fields the answer carries beside success (create.php: the new folder's id)
    function fv3_ok(array $extra = []): void {
        header('Content-Type: application/json');
        echo json_encode(['success' => true] + $extra);
    }

    function fv3_get_init(): void {
        fv3_security_headers();
        if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
            http_response_code(405);
            header('Allow: GET');
            exit;
        }
    }

    $folderVersion = 1.0;
    $configDir = "/boot/config/plugins/folder.view3";
    $fv3DockerManDir = "/boot/config/plugins/dockerMan";
    $fv3PlusPluginDir = "/usr/local/emhttp/plugins/folderview.plus";
    $sourceDir = "/usr/local/emhttp/plugins/folder.view3";
    $documentRoot = $_SERVER['DOCUMENT_ROOT'] ?? '/usr/local/emhttp';

    require_once("$documentRoot/webGui/include/Helpers.php");
    require_once("$documentRoot/plugins/dynamix.docker.manager/include/DockerClient.php");
    if (file_exists("$documentRoot/plugins/dynamix.vm.manager/include/libvirt_helpers.php")) {
        require_once("$documentRoot/plugins/dynamix.vm.manager/include/libvirt_helpers.php");
    }

    function fv3_require_libvirt_helpers(): bool {
        global $documentRoot;
        static $loaded = null;
        if ($loaded !== null) return $loaded;
        $path = "$documentRoot/plugins/dynamix.vm.manager/include/libvirt_helpers.php";
        if (!file_exists($path)) { $loaded = false; return false; }
        try {
            require_once($path);
            $loaded = true;
        } catch (\Throwable $e) {
            fv3_debug_log("fv3_require_libvirt_helpers: Failed to load libvirt_helpers.php - " . $e->getMessage());
            $loaded = false;
        }
        return $loaded;
    }

    function fv3_get_tailscale_ip_from_container(string $containerName): ?string {
        if (empty($containerName) || !preg_match('/^[a-zA-Z0-9_.-]+$/', $containerName)) {
            fv3_debug_log("    fv3_get_tailscale_ip_from_container: Invalid container name for exec: $containerName");
            return null;
        }
        $command = "docker exec " . escapeshellarg($containerName) . " tailscale ip -4 2>/dev/null";
        fv3_debug_log("    fv3_get_tailscale_ip_from_container: Executing: $command for $containerName");
        $output = [];
        $return_var = -1;
        @exec($command, $output, $return_var);
        
        if ($return_var === 0 && !empty($output) && filter_var(trim($output[0]), FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
            $ip = trim($output[0]);
            fv3_debug_log("    fv3_get_tailscale_ip_from_container: Found IP for $containerName: $ip");
            return $ip;
        }
        fv3_debug_log("    fv3_get_tailscale_ip_from_container: No valid IP found for $containerName. Output: " . json_encode($output) . ", Return: $return_var");
        return null;
    }

    function fv3_get_tailscale_fqdn_from_container(string $containerName): ?string {
        if (empty($containerName) || !preg_match('/^[a-zA-Z0-9_.-]+$/', $containerName)) {
            fv3_debug_log("    fv3_get_tailscale_fqdn_from_container: Invalid container name for exec: $containerName");
            return null;
        }
        $command = "docker exec " . escapeshellarg($containerName) . " tailscale status --peers=false --json 2>/dev/null";
        fv3_debug_log("    fv3_get_tailscale_fqdn_from_container: Executing: $command for $containerName");
        $output_lines = [];
        $return_var = -1;
        @exec($command, $output_lines, $return_var);
        $json_output = implode("\n", $output_lines);

        if ($return_var === 0 && !empty($json_output)) {
            $status_data = json_decode($json_output, true);
            if (isset($status_data['Self']['DNSName'])) {
                $dnsName = rtrim($status_data['Self']['DNSName'], '.'); 
                fv3_debug_log("    fv3_get_tailscale_fqdn_from_container: Found DNSName for $containerName: " . $dnsName);
                return $dnsName;
            }
        }
        fv3_debug_log("    fv3_get_tailscale_fqdn_from_container: No DNSName found for $containerName. Output: " . $json_output . ", Return: $return_var");
        return null;
    }

    // FolderView Plus serves its own icons (bundled, uploaded, third-party) under /plugins/folderview.plus/; uninstalling deletes them.
    // Matched after %XX decoding, \ read as /, lower-casing, and . and .. resolved
    function fv3_is_plus_icon(string $icon): bool {
        $path = preg_match('#^https?://#i', $icon) ? (string)parse_url($icon, PHP_URL_PATH) : explode('?', $icon, 2)[0];
        $path = str_replace('\\', '/', rawurldecode($path));
        if (!str_starts_with($path, '/')) return false;
        $segs = [];
        foreach (explode('/', strtolower($path)) as $seg) {
            if ($seg === '' || $seg === '.') continue;
            if ($seg === '..') { array_pop($segs); continue; }
            $segs[] = $seg;
        }
        return array_slice($segs, 0, 2) === ['plugins', 'folderview.plus'];
    }

    // While FolderView Plus is not installed, its icons named by a path on this server read as no icon (the question mark); a full
    // http(s) link is kept, as the read cannot tell this server's name from another's. The read writes nothing
    function fv3_without_dead_plus_icons(array $folders): array {
        global $fv3PlusPluginDir;
        if (is_dir($fv3PlusPluginDir)) return $folders;
        foreach ($folders as $id => $folder) {
            $icon = is_string($folder['icon'] ?? null) ? trim($folder['icon']) : '';
            if (preg_match('#^/(?!/)#', $icon) && fv3_is_plus_icon($icon)) $folders[$id]['icon'] = '';
        }
        return $folders;
    }

    // Names of organizer folders FV3 created/manages — user-made native folders are never listed here
    function readOrganizerRegistry(): array {
        global $configDir;
        $reg = fv3_read_json("$configDir/organizer-registry.json");
        $names = [];
        foreach ((array)($reg['folders'] ?? []) as $n) {
            if (is_string($n) && $n !== '' && strlen($n) <= 100) $names[] = $n;
        }
        return ['folders' => array_values(array_unique($names))];
    }

    function updateOrganizerRegistry(array $names): bool {
        global $configDir;
        $clean = [];
        foreach ($names as $n) {
            if (!is_string($n)) continue;
            $n = trim(preg_replace('/[\x00-\x1f\x7f]/', '', $n));
            if ($n === '' || strlen($n) > 100) continue;
            $clean[] = $n;
            if (count($clean) >= 200) break;
        }
        $clean = array_values(array_unique($clean));
        return fv3_atomic_write("$configDir/organizer-registry.json", json_encode(['folders' => $clean], JSON_PRETTY_PRINT));
    }

    // Container names from getDockerContainers(). 'complete' is false when the read is empty
    // or any entry is unnamed — a degraded list must not drive autostart pruning (#214).
    // DockerClient echoes its socket error when Docker is not running; buffer it out of the JSON response
    function fv3_docker_quiet(callable $read) {
        ob_start();
        try {
            return $read();
        } finally {
            $printed = ob_get_clean();
            if ($printed !== '' && $printed !== false) fv3_debug_log('Docker client: ' . trim($printed));
        }
    }

    function fv3_read_container_names(DockerClient $dockerClient): array {
        $cts = fv3_docker_quiet(fn() => $dockerClient->getDockerContainers());
        // [] is "no containers", or Docker not running: Unraid's client answers [] for both
        $empty = $cts === [];
        if (!is_array($cts)) { $cts = []; }
        $names = [];
        $complete = !empty($cts);
        foreach ($cts as $c) {
            $n = is_array($c) ? ($c['Name'] ?? '') : '';
            // Drop non-strings too — one would reach preg_match() and fatal on PHP 8
            if (!is_string($n) || $n === '') { $complete = false; continue; }
            $names[] = $n;
        }
        return ['names' => $names, 'complete' => $complete, 'empty' => $empty];
    }

    // `folder.view3: <name>` label claims keyed by container name — getDockerContainers()
    // carries no Labels, so read the same raw endpoint readInfo() uses. Returns null on a
    // failed/partial/unnamed read so callers fail closed rather than treat label-assigned
    // containers as unassigned (#214 class). $facts gets what a folder's Match reads of each (fv3_match_facts).
    function fv3_read_container_labels(DockerClient $dockerClient, array $allContainerNames, ?array &$facts = null): ?array {
        $ctLabels = [];
        $facts = [];
        $rawCts = fv3_docker_quiet(fn() => $dockerClient->getDockerJSON("/containers/json?all=1"));
        if (!is_array($rawCts)) {
            fv3_debug_log("fv3_read_container_labels: read unavailable");
            return null;
        }
        // The image each was created from, as Unraid lists it (inspect; cached by the name read before this one)
        $created = array_column(fv3_docker_quiet(fn() => $dockerClient->getDockerContainers()) ?: [], 'Image', 'Name');
        $answered = [];
        foreach ($rawCts as $rc) {
            $rcRaw = is_array($rc) ? ($rc['Names'][0] ?? '') : '';
            // is_string first: a nested array here would fatal ltrim() on PHP 8
            if (!is_string($rcRaw) || ltrim($rcRaw, '/') === '') {
                fv3_debug_log("fv3_read_container_labels: unnamed container in read");
                return null;
            }
            $rcName = ltrim($rcRaw, '/');
            $answered[$rcName] = true;
            $facts[$rcName] = fv3_match_facts(is_string($created[$rcName] ?? null) ? array_replace_recursive($rc, ['info' => ['Config' => ['Image' => $created[$rcName]]]]) : $rc);
            $rcLabel = $rc['Labels']['folder.view3'] ?? '';
            if (is_string($rcLabel) && $rcLabel !== '') { $ctLabels[$rcName] = $rcLabel; }
        }
        // Identity, not cardinality: a same-size response (concurrent rename between the two
        // Docker reads) would leave a container with no label answer and place it as unassigned.
        foreach ($allContainerNames as $n) {
            if (!isset($answered[$n])) {
                fv3_debug_log("fv3_read_container_labels: '$n' missing from label read");
                return null;
            }
        }
        return $ctLabels;
    }

    // An image's own Config.Env, which the Variables tab subtracts from the container's. null = unreadable.
    function fv3_read_image_env(string $imageId): ?array {
        $code = null;
        // A closure, not fn(): getDockerJSON reports the HTTP status through $code by reference
        $image = fv3_docker_quiet(function () use ($imageId, &$code) {
            return (new DockerClient())->getDockerJSON('/images/' . $imageId . '/json', 'GET', $code);
        });
        if ($code !== true || !is_array($image)) return null;
        $env = $image['Config']['Env'] ?? [];
        return is_array($env) ? array_values(array_filter($env, 'is_string')) : null;
    }

    // True only when Docker gives its list and $name is not in it: without an answer the container may still be there
    function fv3_container_gone(string $name): bool {
        $code = null;
        // Not an inspect of $name: Docker takes a name like `db` for the start of another container's id
        $cts = fv3_docker_quiet(function () use (&$code) {
            return (new DockerClient())->getDockerJSON('/containers/json?all=1', 'GET', $code);
        });
        return $code === true && !in_array("/$name", array_merge([], ...array_filter(array_column($cts, 'Names'), 'is_array')), true);
    }

    // The same for a VM, by its UUID. The lookup is false on any error, so only libvirt's own "not found" counts
    function fv3_vm_gone(string $uuid): bool {
        global $lv;
        if (!fv3_require_libvirt_helpers() || !isset($lv) || !$lv->enabled()) return false;
        return !@$lv->domain_get_domain_by_uuid($uuid) && str_starts_with((string)$lv->get_last_error(), 'Domain not found');
    }

    function readSettings() : string {
        global $configDir;
        $raw = @file_get_contents("$configDir/settings.json");
        $data = $raw !== false ? json_decode($raw, true) : null;
        // A missing, blank, hand-edited or list-shaped file is answered as '{}'; only the locked writers create the file
        if (!is_array($data) || ($data !== [] && array_is_list($data))) return '{}';
        return json_encode(fv3_normalize_settings($data), JSON_FORCE_OBJECT);
    }

    // Unraid's settings that change how its Docker, VMs and Dashboard pages draw, for the debug file: these keys alone, null for a file not read
    function fv3_unraid_settings(): array {
        $pick = fn($cfg, array $keys): ?array => is_array($cfg) ? array_intersect_key($cfg, array_flip($keys)) : null;
        return [
            'version' => $pick(@parse_ini_file('/etc/unraid-version'), ['version'])['version'] ?? null,
            'display' => $pick(parse_plugin_cfg('dynamix', true)['display'] ?? null, ['width', 'font', 'resize', 'tabs', 'theme', 'locale', 'rtl']),
            'docker' => $pick(@parse_ini_file('/boot/config/docker.cfg'), ['DOCKER_ENABLED', 'DOCKER_READMORE']),
            'vm' => $pick(@parse_ini_file('/boot/config/domain.cfg'), ['SERVICE', 'USAGE']),
        ];
    }

    // The one place that knows which settings exist and what each accepts
    function fv3_settings_rules(): array {
        return [
            'enum' => [
                'dashboard_docker_layout' => ['classic', 'fullwidth', 'accordion', 'inset', 'embossed'],
                'dashboard_vm_layout'     => ['classic', 'fullwidth', 'accordion', 'inset', 'embossed'],
                'dashboard_animation'            => ['yes', 'no'],
                'dashboard_docker_expand_toggle' => ['yes', 'no'],
                'dashboard_docker_greyscale'     => ['yes', 'no'],
                'dashboard_docker_folder_label'  => ['yes', 'no'],
                'dashboard_vm_expand_toggle'     => ['yes', 'no'],
                'dashboard_vm_greyscale'         => ['yes', 'no'],
                'dashboard_vm_folder_label'      => ['yes', 'no'],
                'dashboard_context'              => ['0', '1', '2', '3'],
                'dashboard_context_trigger'      => ['0', '1'],
                'dashboard_context_graph'        => ['0', '1', '2', '3', '4'],
                'default_preview'          => ['0', '1', '2', '3', '4'],
                'default_preview_hover'    => ['yes', 'no'],
                'default_preview_status'   => ['none', 'symbol', 'grayscale'],
                'default_preview_grayscale'=> ['yes', 'no'],
                'default_preview_webui'    => ['yes', 'no'],
                'default_preview_logs'     => ['yes', 'no'],
                'default_preview_console'  => ['yes', 'no'],
                'default_preview_update'   => ['yes', 'no'],
                'default_preview_update_folder'      => ['yes', 'no'],
                'dashboard_update_container'         => ['yes', 'no'],
                'dashboard_update_folder'            => ['yes', 'no'],
                'default_preview_vertical_bars' => ['yes', 'no'],
                'default_preview_border'   => ['yes', 'no'],
                'default_row_separator'    => ['yes', 'no'],
                'default_overflow'         => ['default', 'scroll', 'expand'],
                'default_context'          => ['0', '1', '2', '3'],
                'default_context_trigger'  => ['0', '1'],
                'default_context_graph'    => ['0', '1', '2', '3', '4'],
                'default_update_column'    => ['yes', 'no']
            ],
            'seconds' => ['default_context_graph_time', 'dashboard_context_graph_time'],
            'text'   => ['default_vertical_bars_color', 'default_border_color', 'default_separator_color', 'default_preview_text_width',
                'default_update_folder_color', 'default_update_color', 'dashboard_update_folder_color', 'dashboard_update_container_color'],
        ];
    }

    // One verdict for one key: ['store' => v] to save, ['clear' => true] to remove, null to refuse
    function fv3_sanitize_setting(string $key, $value): ?array {
        $rules = fv3_settings_rules();
        if (!is_scalar($value)) return null;
        $value = (string)$value;
        // Invalid UTF-8 would make json_encode() fail at write time — refuse it at the boundary instead
        if (preg_match('//u', $value) !== 1) return null;
        if (isset($rules['enum'][$key])) {
            return in_array($value, $rules['enum'][$key], true) ? ['store' => $value] : null;
        }
        if (in_array($key, $rules['seconds'], true)) {
            // Whole seconds, kept to the 5–600 the graph draws (fv3GraphDuration); 0 or empty falls back to its 60 s default
            if (preg_match('/^[0-9]*$/', $value) !== 1) return null;
            $seconds = (int)$value;
            return $seconds === 0 ? ['clear' => true] : ['store' => (string)min(600, max(5, $seconds))];
        }
        if (in_array($key, $rules['text'], true)) {
            if (strlen($value) > 50) return null;
            $value = preg_replace('/[<>"\'\\\\]/', '', $value);
            return $value === '' ? ['clear' => true] : ['store' => $value];
        }
        return null;
    }

    // The map every reader and writer sees: entries the rules refuse are dropped, the rest sanitised
    function fv3_normalize_settings(array $data): array {
        $clean = [];
        foreach ($data as $k => $v) {
            $verdict = fv3_sanitize_setting((string)$k, $v);
            if ($verdict !== null && isset($verdict['store'])) $clean[(string)$k] = $verdict['store'];
        }
        return $clean;
    }

    // Serialises every writer of one config file (settings.json, docker.json, vm.json, autostart.json), imports included. A separate
    // lock file: replacing $file gives it a new inode, so a lock on the file itself would stop serialising
    function fv3_config_lock(string $file) {
        global $configDir;
        if (!is_dir($configDir)) { @mkdir($configDir, 0770, true); }
        // 'e': a child process must never inherit the handle, or it keeps the lock after this request ends
        $lock = @fopen("$configDir/$file.lock", 'ce');
        if (!$lock) return null;
        if (!flock($lock, LOCK_EX)) { fclose($lock); return null; }
        return $lock;
    }

    function fv3_config_unlock($lock): void {
        flock($lock, LOCK_UN);
        fclose($lock);
    }

    // Locks those of docker.json, vm.json, settings.json and autostart.json that $wanted names, always in this order so two requests can
    // never wait on each other. Returns the handles, or the name of the file it could not lock with nothing left locked
    function fv3_config_lock_each(array $wanted): array|string {
        $locks = [];
        foreach (array_intersect(['docker.json', 'vm.json', 'settings.json', 'autostart.json'], $wanted) as $file) {
            $lock = fv3_config_lock($file);
            if (!$lock) { array_map('fv3_config_unlock', $locks); return $file; }
            $locks[] = $lock;
        }
        return $locks;
    }

    // Every interactive write to settings.json goes through here: the live file is only ever
    // replaced whole, so a failed encode or a short write leaves the previous copy intact
    function fv3_write_settings(callable $apply): void {
        global $configDir;
        $path = "$configDir/settings.json";
        $lock = fv3_config_lock('settings.json');
        if (!$lock) {
            fv3_error_log('fv3_write_settings', 'could not lock settings.json');
            http_response_code(500);
            header('Content-Type: application/json');
            echo json_encode(['error' => 'Could not lock settings.json — nothing was saved']);
            exit;
        }
        $raw = file_exists($path) ? @file_get_contents($path) : '';
        $data = $apply(fv3_normalize_settings(fv3_decode_settings_or_abort($lock, $raw)));
        $ok = fv3_atomic_write($path, json_encode($data));
        fv3_config_unlock($lock);
        if (!$ok) {
            fv3_error_log('fv3_write_settings', 'could not write settings.json');
            http_response_code(500);
            header('Content-Type: application/json');
            echo json_encode(['error' => 'Could not write settings.json — the previous settings are unchanged']);
            exit;
        }
    }

    function updateSettings(string $key, string $value) : void {
        $verdict = fv3_sanitize_setting($key, $value);
        if ($verdict === null) { http_response_code(400); exit; }
        fv3_write_settings(function (array $data) use ($key, $verdict): array {
            if (isset($verdict['clear'])) { unset($data[$key]); } else { $data[$key] = $verdict['store']; }
            return $data;
        });
    }

    // All or nothing: one refused entry fails the whole batch before anything is written, as the single endpoint does
    function updateSettingsBatch(array $settings) : void {
        $verdicts = [];
        $refused = [];
        foreach ($settings as $key => $value) {
            $key = (string)$key;
            $verdict = fv3_sanitize_setting($key, $value);
            if ($verdict === null) { $refused[] = $key; continue; }
            $verdicts[$key] = $verdict;
        }
        if ($refused) {
            http_response_code(400);
            header('Content-Type: application/json');
            echo json_encode(['error' => 'Invalid setting: ' . implode(', ', $refused)]);
            exit;
        }
        fv3_write_settings(function (array $data) use ($verdicts): array {
            foreach ($verdicts as $key => $verdict) {
                if (isset($verdict['clear'])) { unset($data[$key]); } else { $data[$key] = $verdict['store']; }
            }
            return $data;
        });
    }

    // Theme listing, import, toggle and delete, and the styles/ confinement helpers they share
    require_once(__DIR__ . '/themes.php');
    require_once(__DIR__ . '/lib.foreign_import.php');
    require_once(__DIR__ . '/lib.folders.php');
    // Docker and VM order: userprefs.cfg, the autostart file, folder membership and the page order
    require_once(__DIR__ . '/lib.order.php');
    // A folder's regex with its Match and Ignore case, for membership and the foreign import
    require_once(__DIR__ . '/lib.match.php');
    // The containers the pages have seen, to follow a renamed one
    require_once(__DIR__ . '/lib.known.php');

    function exportAll() : array {
        global $configDir;
        $unraidIni = @parse_ini_file('/etc/unraid-version');
        // Strict reads: a config file that exists but can't be parsed aborts the export —
        // a backup silently exporting corrupt-as-empty would wipe good data when imported.
        $sections = [];
        foreach (['docker' => 'docker.json', 'vm' => 'vm.json', 'settings' => 'settings.json',
                  'autostart' => 'autostart.json', 'css_config' => 'css-config.json'] as $bk => $bf) {
            $sec = fv3_read_json_strict("$configDir/$bf");
            if ($sec === null) return ['error' => "$bf is unreadable or corrupt — export aborted so an incomplete backup can't overwrite good data on import"];
            $sections[$bk] = $sec;
        }
        $bundle = [
            'fv3_export_version' => 1,
            'plugin_version' => trim(@file_get_contents("$configDir/version") ?: ''),
            'unraid_version' => is_array($unraidIni) && isset($unraidIni['version']) ? $unraidIni['version'] : '',
            'exported' => date('c'),
            'docker' => $sections['docker'],
            'vm' => $sections['vm'],
            'settings' => $sections['settings'],
            'autostart' => $sections['autostart'],
            'css_config' => $sections['css_config'],
            'custom_styles' => []
        ];
        foreach (['docker', 'vm'] as $ot) {
            $snapExport = fv3_export_order_snapshot($ot);
            if ($snapExport !== null) { $bundle["order_$ot"] = $snapExport; }
        }
        $stylesDir = "$configDir/styles";
        $cssSize = 0;
        if (is_dir($stylesDir)) {
            $items = new RecursiveIteratorIterator(
                new RecursiveDirectoryIterator($stylesDir, RecursiveDirectoryIterator::SKIP_DOTS),
                RecursiveIteratorIterator::SELF_FIRST
            );
            foreach ($items as $item) {
                if ($item->isFile() && (preg_match('/\.css$/i', $item->getFilename()) || $item->getFilename() === '.fv3-source')) {
                    if (preg_match('/^_fv3-generated\./', $item->getFilename())) continue;
                    $relPath = substr($item->getRealPath(), strlen(realpath($stylesDir)) + 1);
                    if (fv3_is_theme_scratch($relPath)) continue;
                    $content = file_get_contents($item->getRealPath());
                    $cssSize += strlen($content);
                    $bundle['custom_styles'][$relPath] = $content;
                }
            }
        }
        if ($cssSize > 2097152) {
            $bundle['custom_styles'] = [];
            $bundle['css_skipped'] = true;
            $bundle['css_skipped_reason'] = 'Custom CSS files exceeded 2MB — export them manually via File Manager.';
        }
        return $bundle;
    }

    function importAll(string $json) : array {
        global $configDir;
        if (strlen($json) > 5242880) return ['error' => 'Bundle too large (5MB max)'];
        $bundle = json_decode($json, true);
        if (!$bundle || !isset($bundle['fv3_export_version'])) return ['error' => 'Invalid FV3 export file'];
        if (!is_dir($configDir)) @mkdir($configDir, 0770, true);
        // Every staged write lands under the config folder, so refuse the whole import unless its path
        // is real: one that resolves through a symlink, or doesn't exist, is not imported into.
        if (realpath($configDir) !== $configDir) {
            return ['error' => 'Plugin config directory failed its confinement check — import aborted'];
        }
        $shape = null;  // second decode, objects kept, only used to tell an empty [] from an empty {}
        $files = [];  // relative path => content, applied together by fv3_replace_files()
        $clear = [];  // relative paths the bundle says to remove
        foreach (['docker', 'vm', 'settings', 'autostart', 'css_config', 'order_docker', 'order_vm'] as $key) {
            if (!isset($bundle[$key]) || !is_array($bundle[$key])) continue;
            $data = $bundle[$key];
            if ($key === 'order_docker' || $key === 'order_vm') {
                $t = $key === 'order_docker' ? 'docker' : 'vm';
                // Exactly [] means the source had no snapshot: clear the destination's so it can't position the
                // imported folders. A bundle without the key, or a malformed {}, leaves the destination alone.
                if ($data === []) {
                    if ($shape === null) { $shape = json_decode($json); }
                    if (!isset($shape->$key) || !is_array($shape->$key)) { continue; }
                    $clear[] = "order-$t.json";
                    continue;
                }
                // Same validation as export: a malformed wrapper is corrupt/tampered input and
                // must not fall through to the clear branch or to a destructive restore.
                $entries = fv3_validate_order_snapshot($data);
                if ($entries === null) { continue; }
                $files["order-$t.json"] = json_encode(['fv3_order_version' => 1, 'entries' => $entries], JSON_PRETTY_PRINT);
                continue;
            }
            // A key outside the id rule could break out of class/onclick markup (XSS): re-key it, keep the folder
            if ($key === 'docker' || $key === 'vm') {
                $clean = [];
                foreach ($data as $fid => $folder) {
                    if (!is_array($folder)) { continue; }
                    $clean[fv3_is_folder_id($fid) ? (string)$fid : generateId()] = $folder;
                }
                // Imported bundles (and folder.view2 exports) can hold one container in two
                // folders — first folder in bundle order keeps it (issue #62)
                $data = fv3_dedupe_explicit_members($clean);
            }
            // Same validation an interactive save gets, before it is written AND before it is generated
            if ($key === 'css_config') { $data = fv3_sanitize_css_config($data); $bundle['css_config'] = $data; }
            // Same rules as an interactive save: unknown keys, bad values and non-scalars never reach settings.json
            if ($key === 'settings') {
                // A JSON list is not a settings map: leave the destination alone, as a malformed order snapshot does
                if ($data !== [] && array_is_list($data)) continue;
                $data = fv3_normalize_settings($data);
            }
            $flags = JSON_PRETTY_PRINT;
            if (empty($data)) $flags |= JSON_FORCE_OBJECT;
            $files[$key === 'css_config' ? 'css-config.json' : "$key.json"] = json_encode($data, $flags);
        }
        if (isset($bundle['custom_styles']) && is_array($bundle['custom_styles'])) {
            foreach ($bundle['custom_styles'] as $relPath => $content) {
                if (!is_string($content) || !is_string($relPath)) continue;
                if (!preg_match('/\.css$/i', $relPath) && basename($relPath) !== '.fv3-source') continue;
                if (str_contains($relPath, "\0") || preg_match('/\.\./', $relPath)) continue;
                $files["styles/$relPath"] = $content;
            }
        }
        // The generated CSS joins the same swap, so a failed write can't leave it out of step with css-config.json
        if (isset($bundle['css_config']) && is_array($bundle['css_config'])) {
            foreach (fv3_render_css_files($bundle['css_config']) as $name => $css) {
                if ($css !== null) { $files["styles/$name"] = $css; } else { unset($files["styles/$name"]); $clear[] = "styles/$name"; }
            }
        }
        // An interactive save must not interleave with the swap, so it waits on the same locks
        $locks = fv3_config_lock_each(array_keys($files));
        if (is_string($locks)) return ['error' => "Could not lock $locks — nothing was imported"];
        $result = fv3_replace_files($configDir, $files, $clear);
        array_map('fv3_config_unlock', $locks);
        if (isset($result['error'])) return $result;
        $restored = [];
        foreach ($result['applied'] as $rel => $hadOld) {
            if (strpos($rel, 'styles/_fv3-generated.') !== 0) $restored[] = isset($files[$rel]) ? $rel : "$rel (cleared)";
        }
        // A restored order copy gives a server with no saved Docker order one. Then the restored folder layout / autostart mode
        // reach the live start order. The restore is done either way: these come back as `order_warning` and `warning`
        $orderFailed = isset($files['order-docker.json']) ? fv3_create_docker_order(json_decode($files['order-docker.json'], true)['entries'] ?? []) : null;
        $syncFailed = syncContainerOrder('docker');
        return ['success' => true, 'restored' => $restored] + ($orderFailed !== null ? ['order_warning' => $orderFailed] : [])
            + ($syncFailed !== null ? ['warning' => $syncFailed] : []);
    }

    // Writes $files and removes $clear (paths relative to $baseDir) as one step: staged first, then swapped in with the
    // old copies set aside, and a failed swap puts them back. styles/ paths are confined to the real styles folder.
    function fv3_replace_files(string $baseDir, array $files, array $clear): array {
        $stage = "$baseDir/.fv3-import-" . bin2hex(random_bytes(6));
        if (!@mkdir($stage, 0770)) return ['error' => 'Could not create a staging folder for the import'];
        $stageReal = (string)realpath($stage);
        $discard = function (array $result) use ($stage, $baseDir): array { fv3_remove_tree($stage, $baseDir); return $result; };
        $baseReal = (string)realpath($baseDir);
        // Where a path may land: styles/ paths in the real styles folder, which must itself resolve inside $baseDir
        $baseFor = function (string $rel) use ($baseDir, $baseReal): string {
            if (strpos($rel, 'styles/') !== 0) return $baseReal;
            return fv3_path_within("$baseDir/styles", $baseReal) ? (string)realpath("$baseDir/styles") : '';
        };
        foreach ($files as $rel => $content) {
            if (!fv3_mkdir_within(dirname("$stage/$rel"), $stageReal) || !fv3_atomic_write("$stage/$rel", $content)) {
                return $discard(['error' => "Could not write $rel — nothing was imported"]);
            }
        }
        $applied = [];  // rel => true when its previous copy now sits in $stage/.old
        $madeDirs = []; // folders the swap created, deepest first, removed again on rollback
        $move = function (string $rel, bool $hasNew) use ($baseDir, $stage, $stageReal, $baseFor, &$applied, &$madeDirs): bool {
            $live = "$baseDir/$rel";
            $old = "$stage/.old/$rel";
            $made = [];
            for ($d = dirname($live); $d !== $baseDir && !file_exists($d) && !is_link($d); $d = dirname($d)) { $made[] = $d; }
            if (strpos($rel, 'styles/') === 0 && !is_dir("$baseDir/styles")) @mkdir("$baseDir/styles", 0770, true);
            $ok = fv3_mkdir_within(dirname($live), $baseFor($rel));
            $madeDirs = array_merge($made, $madeDirs);
            if (!$ok) return false;
            $exists = file_exists($live) || is_link($live);
            if ($exists && !(fv3_mkdir_within(dirname($old), $stageReal) && @rename($live, $old))) return false;
            if ($hasNew && !@rename("$stage/$rel", $live)) {
                // An old copy that can't go straight back is left to the rollback, which retries and reports it
                if ($exists && !@rename($old, $live)) $applied[$rel] = true;
                return false;
            }
            $applied[$rel] = $exists;
            return true;
        };
        $rollback = function (string $failed) use ($baseDir, $baseReal, $stage, $discard, $baseFor, &$applied, &$madeDirs): array {
            $stuck = [];
            foreach (array_reverse(array_keys($applied)) as $rel) {
                $live = "$baseDir/$rel";
                $gone = !$applied[$rel] && !file_exists($live) && !is_link($live);
                // Re-confined first; a previous copy goes back over the new file, a file that had none is deleted
                $undone = $gone || (fv3_path_within(dirname($live), $baseFor($rel)) && ($applied[$rel] ? @rename("$stage/.old/$rel", $live) : @unlink($live)));
                if (!$undone) $stuck[] = $rel;
            }
            foreach ($madeDirs as $d) {
                if (fv3_path_within($d, $baseReal)) @rmdir($d);
                // A folder still standing is named too, so "nothing was imported" is never claimed over a leftover
                if (is_dir($d)) $stuck[] = substr($d, strlen($baseDir) + 1) . '/';
            }
            if ($stuck) {
                // `partial` lets a caller that maps errors to fixed codes keep this case distinct
                return ['error' => "Could not replace $failed, and could not undo " . implode(', ', $stuck)
                    . '; previous copies, where there were any, are in ' . basename($stage) . '/.old', 'partial' => true];
            }
            return $discard(['error' => "Could not replace $failed — nothing was imported"]);
        };
        foreach (array_keys($files) as $rel) {
            if (!$move($rel, true)) return $rollback($rel);
        }
        foreach ($clear as $rel) {
            if ((file_exists("$baseDir/$rel") || is_link("$baseDir/$rel")) && !$move($rel, false)) return $rollback($rel);
        }
        return $discard(['applied' => $applied]);
    }

    // 'null' for a file that cannot be read or holds no JSON config: the page must not take it for an empty one and save over it
    function readCssConfig() : string {
        global $configDir;
        $path = "$configDir/css-config.json";
        $raw = file_exists($path) ? @file_get_contents($path) : '';
        if (is_string($raw) && trim($raw) === '') return '{}';
        if (is_string($raw) && is_array(json_decode($raw, true))) return $raw;
        fv3_error_log('read_css_config', 'css-config.json is unreadable or corrupt');
        return 'null';
    }

    function readCssDefaults() : array {
        return [
            'folder-view3-graph-cpu' => '#2b8da3',
            'folder-view3-graph-mem' => '#5d6db6',
            'fv3-accent-color' => 'var(--color-orange, #f0a30a)',
            'fv3-folder-preview-bg' => 'transparent',
            'fv3-preview-icon-size' => '32px',
            'fv3-folder-icon-size' => '36px',
            'fv3-folder-name-bg' => 'transparent',
            'fv3-row-bg' => 'transparent',
            'fv3-toggle-color' => '',
            'fv3-toggle-hover-color' => '',
            'fv3-appname-max-width' => '120px',
            'fv3-scrollbar-color' => 'rgba(255, 140, 47, 0.5)',
            'fv3-tab-active-bg' => 'rgba(128, 128, 128, 0.15)',
            'fv3-tab-active-border' => 'rgba(128, 128, 128, 0.3)',
            'fv3-panel-border' => 'rgba(128, 128, 128, 0.2)',
            'fv3-panel-bg' => 'rgba(128, 128, 128, 0.08)',
            'fv3-surface-tint' => 'rgba(128, 128, 128, 0.1)',
            'fv3-hover-bg' => 'rgba(128, 128, 128, 0.2)',
            'fv3-border' => '1px solid rgba(128, 128, 128, 0.3)',
            'fv3-inset-bg' => 'transparent',
            'fv3-inset-fill' => 'none',
            'fv3-inset-border-color' => 'rgba(128, 128, 128, 0.3)',
            'fv3-inset-showcase-fill' => 'none',
            'fv3-inset-showcase-border' => 'rgba(128, 128, 128, 0.2)',
            'fv3-embossed-border' => 'rgba(128, 128, 128, 0.3)',
            'fv3-embossed-accent' => 'var(--color-orange, #f0a30a)',
            'fv3-embossed-bg' => 'transparent',
            'fv3-embossed-inner-border' => 'rgba(128, 128, 128, 0.2)',
            'fv3-embossed-inner-bg' => 'var(--fv3-panel-bg, rgba(128, 128, 128, 0.08))',
            'fv3-chevron-color' => 'inherit',
            'fv3-chevron-size' => '14px',
            'fv3-preview-border-color' => 'currentColor',
            'fv3-vertical-bars-color' => 'currentColor',
            'fv3-separator-color' => 'rgba(128, 128, 128, 0.5)',
            'fv3-folder-name-color' => 'inherit',
            'fv3-folder-name-size' => 'inherit',
            'fv3-folder-name-weight' => 'inherit',
            'fv3-appname-color' => 'inherit',
            'fv3-appname-size' => 'inherit',
            'fv3-folder-row-border-width' => '0',
            'fv3-folder-row-border-color' => 'transparent',
            'fv3-folder-row-radius' => '0',
            'fv3-folder-row-padding' => '0',
            'fv3-preview-row-border-width' => '0',
            'fv3-preview-row-border-color' => 'transparent',
            'fv3-showcase-bg' => 'transparent',
            'fv3-row-alt-bg' => 'var(--dynamix-tablesorter-tbody-row-alt-bg-color, rgba(128, 128, 128, 0.08))',
            'fv3-folder-name-min-width' => '220px'
        ];
    }

    // Allowlisted keys, stripped custom CSS, scalar variable values: the CSS endpoint and a restore
    // must not disagree about what is storable
    function fv3_sanitize_css_config(array $config) : array {
        $allowedKeys = ['preset', 'global', 'dashboard', 'docker', 'vm', 'custom_css', 'custom_css_dashboard', 'custom_css_docker', 'custom_css_vm', 'toggle_style', 'custom_presets', 'user_notes', 'page_presets', 'page_values'];
        foreach (array_keys($config) as $k) {
            if (!in_array($k, $allowedKeys, true)) { unset($config[$k]); }
        }
        foreach (['custom_css', 'custom_css_dashboard', 'custom_css_docker', 'custom_css_vm'] as $cssKey) {
            if (isset($config[$cssKey]) && is_string($config[$cssKey])) {
                $config[$cssKey] = preg_replace('/@import\b/i', '', $config[$cssKey]);
                $config[$cssKey] = preg_replace('/expression\s*\(/i', '', $config[$cssKey]);
                $config[$cssKey] = preg_replace('/javascript\s*:/i', '', $config[$cssKey]);
                if (strlen($config[$cssKey]) > 10240) $config[$cssKey] = substr($config[$cssKey], 0, 10240);
            }
        }
        foreach (['global', 'dashboard', 'docker', 'vm'] as $section) {
            if (isset($config[$section]) && is_array($config[$section])) {
                foreach ($config[$section] as $varName => $val) {
                    if (!is_string($val) || strlen($val) > 200) { unset($config[$section][$varName]); }
                }
            }
        }
        return $config;
    }

    function updateCssConfig(string $json) : void {
        global $configDir;
        if (strlen($json) > 51200) { http_response_code(400); echo 'Config too large'; exit; }
        // Decoded plain first: as an assoc array {} and [] are both [], and a top-level array is not a config
        $shape = json_decode($json);
        if (json_last_error() !== JSON_ERROR_NONE || !($shape instanceof stdClass)) { http_response_code(400); echo 'Invalid JSON'; exit; }
        $config = json_decode($json, true);
        $config = fv3_sanitize_css_config($config);
        // Rendered from the array form, before the object cast below
        $files = [];
        $clear = [];
        foreach (fv3_render_css_files($config) as $name => $css) {
            if ($css !== null) { $files["styles/$name"] = $css; } else { $clear[] = "styles/$name"; }
        }
        // Ensure map keys are always serialized as JSON objects (PHP encodes empty arrays as [])
        foreach (['global', 'dashboard', 'docker', 'vm', 'page_presets', 'page_values'] as $mapKey) {
            if (isset($config[$mapKey]) && is_array($config[$mapKey])) {
                $config[$mapKey] = (object)$config[$mapKey];
            }
        }
        // An emptied config must still land as {} — PHP encodes an empty array as []
        $files['css-config.json'] = json_encode($config ?: new stdClass(), JSON_PRETTY_PRINT);
        // Staged together and committed by the swap importAll uses; where a rollback itself fails, the
        // error names what it could not undo rather than leaving the CSS ahead of css-config.json silently
        if (!is_dir($configDir)) { @mkdir($configDir, 0770, true); }
        $result = fv3_replace_files($configDir, $files, $clear);
        if (isset($result['error'])) {
            fv3_error_log('updateCssConfig', $result['error']);
            http_response_code(500);
            header('Content-Type: application/json');
            echo json_encode(['error' => $result['error']]);
            exit;
        }
    }

    // File names under styles/ => generated CSS, or null where that file must not exist
    function fv3_render_css_files(array $config) : array {
        $defaults = readCssDefaults();
        $out = [];

        $sanitize = function($varName, $value) use ($defaults) {
            if (!isset($defaults[$varName])) return null;
            if ($value === $defaults[$varName]) return null;
            $safeVar = preg_replace('/[^a-zA-Z0-9-]/', '', $varName);
            $safeVal = str_replace([';', '{', '}', '<', '>'], '', $value);
            $safeVal = preg_replace('/expression\s*\(/i', '', $safeVal);
            $safeVal = preg_replace('/@import\b/i', '', $safeVal);
            return "    --{$safeVar}: {$safeVal};\n";
        };

        // Sanitized here so both writers are covered (updateCssConfig strips too)
        $sanitizeCustom = function($css) {
            $css = preg_replace('/@import\b/i', '', $css);
            $css = preg_replace('/expression\s*\(/i', '', $css);
            $css = preg_replace('/javascript\s*:/i', '', $css);
            if (strlen($css) > 10240) $css = substr($css, 0, 10240);
            return $css;
        };

        // Global variables + custom CSS → combined file (loaded on all pages)
        $globalCss = ":root {\n";
        $hasGlobal = false;
        if (isset($config['global']) && is_array($config['global'])) {
            foreach ($config['global'] as $varName => $value) {
                $line = $sanitize($varName, $value);
                if ($line) { $globalCss .= $line; $hasGlobal = true; }
            }
        }
        $globalCss .= "}\n";
        if (isset($config['custom_css']) && is_string($config['custom_css']) && trim($config['custom_css']) !== '') {
            $globalCss .= "\n" . $sanitizeCustom($config['custom_css']) . "\n";
            $hasGlobal = true;
        }
        $out['_fv3-generated.docker-vm-dashboard.css'] = $hasGlobal ? $globalCss : null;

        // Page-scoped variables + custom CSS → per-page files
        foreach (['dashboard', 'docker', 'vm'] as $scope) {
            $scopeCss = '';
            $hasScope = false;

            // Page-scoped variables from variable editor
            if (isset($config[$scope]) && is_array($config[$scope])) {
                $varBlock = ":root {\n";
                $hasVars = false;
                foreach ($config[$scope] as $varName => $value) {
                    $line = $sanitize($varName, $value);
                    if ($line) { $varBlock .= $line; $hasVars = true; }
                }
                $varBlock .= "}\n";
                if ($hasVars) { $scopeCss .= $varBlock; $hasScope = true; }
            }

            // Page-scoped custom CSS
            $scopeKey = "custom_css_{$scope}";
            if (isset($config[$scopeKey]) && is_string($config[$scopeKey]) && trim($config[$scopeKey]) !== '') {
                $scopeCss .= "\n" . $sanitizeCustom($config[$scopeKey]) . "\n";
                $hasScope = true;
            }

            $out["_fv3-generated.{$scope}.css"] = $hasScope ? $scopeCss : null;
        }
        return $out;
    }

    // Mirrors DockerContainers.php:82 — ':???' net-ref wins, then Unraid's per-container cache.
    // Only 'updated' comes from that cache; WebUi/Shell stay live here (the cache holds unresolved [IP]/[PORT:n]).
    function fv3_container_update_status(array $ct, string $name, array $cache, DockerUpdate $DockerUpdate): ?bool {
        if (substr($ct['HostConfig']['NetworkMode'] ?? '', -4) === ':???') return false;
        $entry = $cache[$name] ?? null;
        if (is_array($entry) && array_key_exists('updated', $entry)) {
            $updated = $entry['updated'] === 'true' ? true : ($entry['updated'] === 'false' ? false : null);
        } else {
            $updated = $DockerUpdate->getUpdateStatus($ct['info']['Config']['Image']);
        }
        // The status is per tag; Docker's list shows an image ID once the tag has left this container's image
        return $updated === true && strpos($ct['Image'] ?? '', 'sha256:') === 0 ? false : $updated;
    }

    // The copy Unraid saved of a container's icon, as the path its Docker page shows; '' when it has none. Not from docker.json: an update
    // drops the container's row there. After a restart only the kept copy exists, until Unraid's own list puts it back at the path
    function fv3_saved_icon(string $name): string {
        $icon = "/state/plugins/dynamix.docker.manager/images/$name-icon.png";
        $saved = is_file(($_SERVER['DOCUMENT_ROOT'] ?? '/usr/local/emhttp') . $icon) || is_file("/var/lib/docker/unraid/images/$name-icon.png");
        return $saved ? $icon : '';
    }

    // Whether addRoute() (Unraid's Docker Helpers.php) has a WireGuard network to route br0 containers to; an unreadable config counts as one
    function fv3_wireguard_route(string $configs = '/etc/wireguard/wg*.cfg'): bool {
        foreach (glob($configs) ?: [] as $file) {
            $config = @file_get_contents($file);
            if ($config === false || preg_match('/^Network:0="[^"]/m', $config)) return true;
        }
        return false;
    }

    // The actions Unraid's own buttons run differently from its API for this container (unraid/api 2175 and 2176, and Events.php's
    // Tailscale check): shared.js sends these to Unraid's handler. $ct is Docker's list entry with its details in 'info'
    function fv3_unraid_only_actions(array $ct, string $stopTimeout, bool $wireguardRoute): array {
        $route = $wireguardRoute && array_key_first($ct['NetworkSettings']['Networks'] ?? []) === 'br0';
        $tailscaleOnHost = ($ct['HostConfig']['NetworkMode'] ?? '') === 'host' && ($ct['Command'] ?? '') === '/opt/unraid/tailscale';
        return array_keys(array_filter([
            'start' => $route || $tailscaleOnHost,
            'stop' => $stopTimeout !== '10',
            'restart' => $route || ($ct['info']['Config']['StopTimeout'] ?? 10) !== 10,
        ]));
    }

    // Template text read back as Unraid's xml_decode() does (dynamix.docker.manager Helpers.php): most fields are stored encoded twice
    function fv3_xml_decode(string $raw): string {
        return trim(html_entity_decode($raw, ENT_XML1, 'UTF-8'));
    }

    function fv3_template_tag(DOMDocument $doc, string $tag, string $default = ''): string {
        return fv3_xml_decode($doc->getElementsByTagName($tag)->item(0)->nodeValue ?? $default);
    }

    // The charset keeps a hostile label out of the inline onclick JS string the shell is rendered into;
    // Unraid 7.4's OpenTerminal.php runs only sh and bash, so a path to either is cut to its name
    function fv3_console_shell($raw): string {
        $shell = trim(preg_replace('/[^a-zA-Z0-9 _.\/-]/', '', (string)$raw));
        if ($shell === '') return 'sh';
        return in_array(basename($shell), ['sh', 'bash'], true) ? basename($shell) : $shell;
    }

    // Template data for the advanced preview's Variables tab; variables keep the template's order
    function fv3_template_extras(DOMDocument $doc): array {
        $variables = [];
        foreach ($doc->getElementsByTagName('Config') as $config) {
            if (fv3_xml_decode($config->getAttribute('Type')) !== 'Variable') continue;
            $target = fv3_xml_decode($config->getAttribute('Target'));
            if ($target === '') continue;
            $variables[] = [
                'target' => $target,
                'name'   => fv3_xml_decode($config->getAttribute('Name')),
                'mask'   => strtolower(fv3_xml_decode($config->getAttribute('Mask'))) === 'true',
            ];
        }
        return [
            'extraParams' => fv3_template_tag($doc, 'ExtraParams'),
            'postArgs'    => fv3_template_tag($doc, 'PostArgs'),
            'variables'   => $variables,
        ];
    }

    function readInfo(string $type): array {
        fv3_debug_log("readInfo called for type: $type");
        $info = [];
        if ($type == "docker") {
            global $dockerManPaths, $documentRoot;
            global $driver, $host, $dockercfg;
            if (!isset($driver) || !is_array($driver)) { $driver = DockerUtil::driver(); fv3_debug_log("Initialized \$driver: " . json_encode($driver)); }
            // DockerUtil::host() only exists on Unraid 7.1.0+; fall back to the request's server address on 7.0.0/7.0.1
            if (!isset($host)) { $host = method_exists('DockerUtil', 'host') ? DockerUtil::host() : ($_SERVER['SERVER_ADDR'] ?? ''); fv3_debug_log("Initialized \$host: " . $host); }

            $dockerClient = new DockerClient();
            $DockerUpdate = new DockerUpdate();
            $dockerTemplates = new DockerTemplates();

            $cts = $dockerClient->getDockerJSON("/containers/json?all=1");
            if (!is_array($cts)) $cts = [];
            $autoStartFile = $dockerManPaths['autostart-file'] ?? "/var/lib/docker/unraid-autostart";
            // Missing is the normal state (no autostart set yet); only an existing-but-unreadable
            // file fails closed.
            if (file_exists($autoStartFile)) {
                $autoStartLines = fv3_read_autostart_lines($autoStartFile);
                if ($autoStartLines === null) throw new \RuntimeException("autostart file $autoStartFile is unreadable");
            } else {
                $autoStartLines = [];
            }
            $autoStart = array_map('var_split', $autoStartLines);
            $dockerInfoCache = DockerUtil::loadJSON($dockerManPaths['webui-info'] ?? "/usr/local/emhttp/state/plugins/dynamix.docker.manager/docker.json");
            if (!is_array($dockerInfoCache)) $dockerInfoCache = [];

            // Only curate the file while FV3 actually manages autostart order
            $ctNames = array_map(function($c) { return ltrim($c['Names'][0] ?? '', '/'); }, $cts);
            if (readAutostartConfig()['mode'] !== 'off') {
                $cleanedLines = fv3_prune_stale_autostart($autoStartLines, $ctNames,
                    !empty($ctNames) && !in_array('', $ctNames, true));
                if (count($cleanedLines) < count($autoStartLines)) {
                    file_put_contents($autoStartFile, implode("\n", $cleanedLines) . "\n", LOCK_EX);
                    $autoStart = array_map('var_split', $cleanedLines);
                }
            }

            $allXmlTemplates = [];
            foreach ($dockerTemplates->getTemplates('all') as $templateFile) {
                $doc = new DOMDocument();
                if (@$doc->load($templateFile['path'])) { 
                    $templateName = trim($doc->getElementsByTagName('Name')->item(0)->nodeValue ?? '');
                    $templateImage = DockerUtil::ensureImageTag($doc->getElementsByTagName('Repository')->item(0)->nodeValue ?? '');
                    if ($templateName && $templateImage) {
                        $allXmlTemplates[$templateName . '|' . $templateImage] = [
                            'WebUi'             => fv3_template_tag($doc, 'WebUI'),
                            'TSUrlRaw'          => fv3_template_tag($doc, 'TailscaleWebUI'),
                            'TSServeMode'       => fv3_template_tag($doc, 'TailscaleServe', 'no'),
                            'TSTailscaleEnabled'=> strtolower(fv3_template_tag($doc, 'TailscaleEnabled', 'false')) === 'true',
                            'registry'          => fv3_template_tag($doc, 'Registry'),
                            'Support'           => fv3_template_tag($doc, 'Support'),
                            'Project'           => fv3_template_tag($doc, 'Project'),
                            'DonateLink'        => fv3_template_tag($doc, 'DonateLink'),
                            'ReadMe'            => fv3_template_tag($doc, 'ReadMe'),
                            'Shell'             => fv3_template_tag($doc, 'Shell', 'sh'),
                            'extras'            => fv3_template_extras($doc),
                            'path'              => $templateFile['path']
                        ];
                    }
                }
            }
            unset($doc);

            $stopTimeout = (string)($dockercfg['DOCKER_TIMEOUT'] ?? 10);
            $wireguardRoute = fv3_wireguard_route();

            foreach ($cts as $key => &$ct) {
                $ct['info'] = $dockerClient->getContainerDetails($ct['Id']);
                if (empty($ct['info'])) { fv3_debug_log("Skipped container due to empty details: ID " . ($ct['Id'] ?? 'N/A')); continue; }

                $containerName = substr($ct['info']['Name'], 1);
                $ct['info']['Name'] = $containerName;
                fv3_debug_log("Processing Container: $containerName (ID: " . ($ct['Id'] ?? 'N/A') . ")");

                $ct['info']['State']['Autostart'] = in_array($containerName, $autoStart);
                $ct['info']['Config']['Image'] = DockerUtil::ensureImageTag($ct['info']['Config']['Image']);
                // After ensureImageTag: `app` and `app:latest` are one image
                $ct['origin'] = (object)fv3_container_origin($ct['info']);
                $ct['info']['State']['Updated'] = fv3_container_update_status($ct, $containerName, $dockerInfoCache, $DockerUpdate);
                $ct['info']['SavedIcon'] = fv3_saved_icon($containerName);
                $ct['info']['State']['manager'] = $ct['Labels']['net.unraid.docker.managed'] ?? false;
                $ct['info']['State']['UnraidActions'] = fv3_unraid_only_actions($ct, $stopTimeout, $wireguardRoute);
                $ct['shortId'] = substr(str_replace('sha256:', '', $ct['Id']), 0, 12);
                $ct['shortImageId'] = substr(str_replace('sha256:', '', $ct['ImageID']), 0, 12);
                $ct['info']['State']['WebUi'] = ''; $ct['info']['State']['TSWebUi'] = '';
                $ct['info']['Shell'] = 'sh'; $ct['info']['template'] = null;
                $rawWebUiString = ''; $rawTsXmlUrl = ''; $tsServeModeFromXml = 'no';
                $isTailscaleEnabledForContainer = false;

                $templateKey = $containerName . '|' . $ct['info']['Config']['Image'];
                $templateData = $allXmlTemplates[$templateKey] ?? null;

                if ($ct['info']['State']['manager'] == 'dockerman' && !is_null($templateData)) {
                    $rawWebUiString = $templateData['WebUi']; $rawTsXmlUrl = $templateData['TSUrlRaw'];
                    $tsServeModeFromXml = $templateData['TSServeMode'];
                    $isTailscaleEnabledForContainer = $templateData['TSTailscaleEnabled'];
                    $ct['info']['registry'] = $templateData['registry']; $ct['info']['Support'] = $templateData['Support']; $ct['info']['Project'] = $templateData['Project']; $ct['info']['DonateLink'] = $templateData['DonateLink']; $ct['info']['ReadMe'] = $templateData['ReadMe']; $ct['info']['Shell'] = $templateData['Shell'] ?: 'sh'; $ct['info']['template'] = ['path' => $templateData['path']] + $templateData['extras'];
                } else {
                    $rawWebUiString = $ct['Labels']['net.unraid.docker.webui'] ?? '';
                    $rawTsXmlUrl = $ct['Labels']['net.unraid.docker.tailscale.webui'] ?? '';
                    $tsServeModeFromXml = $ct['Labels']['net.unraid.docker.tailscale.servemode'] ?? (($ct['Labels']['net.unraid.docker.tailscale.funnel'] ?? '') === 'true' ? 'funnel' : 'no');
                    $isTailscaleEnabledForContainer = strtolower($ct['Labels']['net.unraid.docker.tailscale.enabled'] ?? 'false') === 'true';
                    $ct['info']['Shell'] = $ct['Labels']['net.unraid.docker.shell'] ?? 'sh';
                }
                $ct['info']['Shell'] = fv3_console_shell($ct['info']['Shell']);
                fv3_debug_log("  $containerName: Using ".($templateData && $ct['info']['State']['manager'] == 'dockerman' ? "XML" : "Label")." data. TailscaleEnabled: " . ($isTailscaleEnabledForContainer ? 'true' : 'false'));
                fv3_debug_log("    $containerName: Raw WebUI: '$rawWebUiString', Raw TS XML URL: '$rawTsXmlUrl', TS Serve Mode: '$tsServeModeFromXml'");
                
                // --- Populate $ct['info']['Ports'] ---
                $ct['info']['Ports'] = [];
                $currentNetworkMode = $ct['HostConfig']['NetworkMode'] ?? 'unknown';
                $currentNetworkDriver = $driver[$currentNetworkMode] ?? null;
                
                $containerIpAddress = null; 
                if ($currentNetworkMode !== 'host' && $currentNetworkDriver !== 'bridge') {
                    $containerNetworkSettings = $ct['NetworkSettings']['Networks'][$currentNetworkMode] ?? null;
                    if ($containerNetworkSettings && !empty($containerNetworkSettings['IPAddress'])) { $containerIpAddress = $containerNetworkSettings['IPAddress']; }
                } elseif ($currentNetworkMode === 'host') {
                    $containerIpAddress = $host; 
                }
                fv3_debug_log("  $containerName: NetworkMode: $currentNetworkMode, Driver: " . ($currentNetworkDriver ?: 'N/A') . ", ContainerIP (for custom/host): " . ($containerIpAddress ?: 'N/A'));
                fv3_debug_log("  $containerName: HostConfig.PortBindings: " . json_encode($ct['info']['HostConfig']['PortBindings'] ?? []));
                fv3_debug_log("  $containerName: Config.ExposedPorts: " . json_encode($ct['info']['Config']['ExposedPorts'] ?? []));

                if (isset($ct['info']['HostConfig']['PortBindings']) && is_array($ct['info']['HostConfig']['PortBindings']) && !empty($ct['info']['HostConfig']['PortBindings'])) {
                    fv3_debug_log("  $containerName: Processing HostConfig.PortBindings...");
                    foreach ($ct['info']['HostConfig']['PortBindings'] as $containerPortProtocol => $hostBindings) {
                        if (is_array($hostBindings) && !empty($hostBindings)) {
                            list($privatePort, $protocol) = explode('/', $containerPortProtocol);
                            $protocol = strtoupper($protocol ?: 'TCP');
                            $hostBinding = $hostBindings[0];
                            $publicIp = ($hostBinding['HostIp'] === '0.0.0.0' || empty($hostBinding['HostIp'])) ? $host : $hostBinding['HostIp'];
                            $publicPort = $hostBinding['HostPort'] ?? null; 

                            fv3_debug_log("    $containerName Binding: Private=$privatePort/$protocol, Public=$publicIp:" . ($publicPort ?: 'N/A'));
                            $ct['info']['Ports'][] = [
                                'PrivateIP'   => null, // For bridge mappings, the "private IP" is internal to Docker, not usually the container's specific IP on another net
                                'PrivatePort' => $privatePort,
                                'PublicIP'    => $publicIp,
                                'PublicPort'  => $publicPort, 
                                'NAT'         => true, 
                                'Type'        => $protocol
                            ];
                        }
                    }
                } elseif (isset($ct['info']['Config']['ExposedPorts']) && is_array($ct['info']['Config']['ExposedPorts'])) {
                    fv3_debug_log("  $containerName: Processing Config.ExposedPorts (Network: $currentNetworkMode)...");
                    foreach ($ct['info']['Config']['ExposedPorts'] as $containerPortProtocol => $emptyValue) {
                        list($privatePort, $protocol) = explode('/', $containerPortProtocol);
                        $protocol = strtoupper($protocol ?: 'TCP');
                        
                        $effectiveIp = null;
                        $effectivePort = $privatePort; 

                        if ($currentNetworkMode === 'host') {
                            $effectiveIp = $host;
                        } elseif ($currentNetworkMode !== 'none' && $containerIpAddress) {
                            $effectiveIp = $containerIpAddress;
                        }
                        
                        fv3_debug_log("    $containerName Exposed: Private=$privatePort/$protocol, EffectiveIP=" . ($effectiveIp ?: 'null') . ", EffectivePort=$effectivePort");
                        $ct['info']['Ports'][] = [
                            'PrivateIP'   => $containerIpAddress, 
                            'PrivatePort' => $privatePort,
                            'PublicIP'    => $effectiveIp, 
                            'PublicPort'  => $effectivePort, 
                            'NAT'         => false,
                            'Type'        => $protocol
                        ];
                     }
                }
                
                if ($currentNetworkMode === 'none') {
                    fv3_debug_log("  $containerName: NetworkMode is 'none'. Adjusting public port aspects.");
                    $tempPorts = [];
                    if(isset($ct['info']['Config']['ExposedPorts']) && is_array($ct['info']['Config']['ExposedPorts'])){
                        foreach($ct['info']['Config']['ExposedPorts'] as $containerPortProtocol => $emptyValue) {
                            list($privatePort, $protocol) = explode('/', $containerPortProtocol);
                            $protocol = strtoupper($protocol ?: 'TCP');
                            $tempPorts[] = [
                                'PrivateIP'   => null, // No specific container IP accessible
                                'PrivatePort' => $privatePort,
                                'PublicIP'    => null,
                                'PublicPort'  => null, 
                                'NAT'         => false, 
                                'Type'        => $protocol
                            ];
                        }
                    }
                    $ct['info']['Ports'] = $tempPorts;
                }
                ksort($ct['info']['Ports']);
                fv3_debug_log("  $containerName: Final ct[info][Ports]: " . json_encode($ct['info']['Ports']));

                $finalWebUi = '';
                if (!empty($rawWebUiString)) {
                    if (strpos($rawWebUiString, '[IP]') === false && strpos($rawWebUiString, '[PORT:') === false) { $finalWebUi = $rawWebUiString; } 
                    else {
                        $webUiIp = $host;
                        if ($currentNetworkMode === 'host') { $webUiIp = $host; }
                        elseif ($currentNetworkDriver !== 'bridge' && $containerIpAddress) { $webUiIp = $containerIpAddress; }

                        // A container:xxx container shares another container's network namespace
                        // (e.g. a VPN sidecar like Gluetun) and has no IP/ports of its own — the
                        // ports are published by the parent. Resolve [IP]/[PORT:] against the
                        // parent's host port bindings instead of giving up on the WebUI link.
                        $portsForResolution = $ct['info']['Ports'];
                        if (strpos($currentNetworkMode, 'container:') === 0) {
                            $webUiIp = $host;
                            $portsForResolution = [];
                            $parentRef = substr($currentNetworkMode, strlen('container:'));
                            $parentDetails = $dockerClient->getContainerDetails($parentRef);
                            $parentBindings = $parentDetails['HostConfig']['PortBindings'] ?? [];
                            if (is_array($parentBindings)) {
                                foreach ($parentBindings as $containerPortProtocol => $hostBindings) {
                                    if (is_array($hostBindings) && !empty($hostBindings)) {
                                        list($pPriv) = explode('/', $containerPortProtocol);
                                        $portsForResolution[] = ['PrivatePort' => $pPriv, 'PublicPort' => $hostBindings[0]['HostPort'] ?? null, 'NAT' => true];
                                    }
                                }
                            }
                            fv3_debug_log("  $containerName: container: mode, parent '$parentRef' bindings: " . json_encode($portsForResolution));
                        }

                        if ($currentNetworkMode === 'none') { $finalWebUi = ''; }
                        else {
                            $tempWebUi = str_replace("[IP]", $webUiIp ?: '', $rawWebUiString);
                            if (preg_match("%\[PORT:(\d+)\]%", $tempWebUi, $matches)) {
                                $internalPortFromTemplate = $matches[1]; $mappedPublicPort = $internalPortFromTemplate;
                                foreach ($portsForResolution as $p) {
                                    if (isset($p['PrivatePort']) && $p['PrivatePort'] == $internalPortFromTemplate) {
                                        $isNatEquivalent = (($p['NAT'] ?? false) === true);
                                        $mappedPublicPort = ($isNatEquivalent && !empty($p['PublicPort'])) ? $p['PublicPort'] : $p['PrivatePort'];
                                        break;
                                    }
                                }
                                $tempWebUi = preg_replace("%\[PORT:\d+\]%", $mappedPublicPort, $tempWebUi);
                            }
                            $finalWebUi = $tempWebUi;
                        }
                    }
                }
                $ct['info']['State']['WebUi'] = fv3_safe_http_url($finalWebUi);
                fv3_debug_log("  $containerName: Resolved Standard WebUi: '$finalWebUi'");
                
                $finalTsWebUi = '';
                if ($isTailscaleEnabledForContainer) { 
                    fv3_debug_log("  $containerName: Tailscale is ENABLED. Attempting to resolve TS WebUI.");
                    $baseTsTemplateFromHelper = '';
                    if (!empty($rawTsXmlUrl) && function_exists('generateTSwebui')) {
                        $baseTsTemplateFromHelper = generateTSwebui($rawTsXmlUrl, $tsServeModeFromXml, $rawWebUiString);
                    } elseif (!empty($rawTsXmlUrl) && !function_exists('generateTSwebui')) {
                        fv3_require_libvirt_helpers();
                        if (function_exists('generateTSwebui')) {
                            $baseTsTemplateFromHelper = generateTSwebui($rawTsXmlUrl, $tsServeModeFromXml, $rawWebUiString);
                        }
                    } elseif (!empty($ct['Labels']['net.unraid.docker.tailscale.webui'])) {
                        $baseTsTemplateFromHelper = $ct['Labels']['net.unraid.docker.tailscale.webui'];
                    }
                    fv3_debug_log("    $containerName: Base TS WebUI from generateTSwebui/label: '$baseTsTemplateFromHelper'");

                    if (!empty($baseTsTemplateFromHelper)) {
                        if (strpos($baseTsTemplateFromHelper, '[hostname]') !== false || strpos($baseTsTemplateFromHelper, '[HOSTNAME]') !== false) {
                            $tsFqdn = fv3_get_tailscale_fqdn_from_container($containerName); 
                            if ($tsFqdn) {
                                $finalTsWebUi = str_replace(["[hostname][magicdns]", "[HOSTNAME][MAGICDNS]"], $tsFqdn, $baseTsTemplateFromHelper);
                                if (strpos($baseTsTemplateFromHelper, 'http://[hostname]') === 0) {
                                    $finalTsWebUi = str_replace('http://', 'https://', $finalTsWebUi);
                                }
                            } else { fv3_debug_log("    $containerName: TS WebUI: Could not resolve [hostname] via exec."); $finalTsWebUi = ''; }
                        } elseif (strpos($baseTsTemplateFromHelper, '[noserve]') !== false || strpos($baseTsTemplateFromHelper, '[NOSERVE]') !== false) {
                            $tsIP = fv3_get_tailscale_ip_from_container($containerName); 
                            if ($tsIP) {
                                $finalTsWebUi = str_replace(["[noserve]", "[NOSERVE]"], $tsIP, $baseTsTemplateFromHelper);
                                $internalPortForTS = null;
                                if (preg_match('/\[PORT:(\d+)\]/i', $baseTsTemplateFromHelper, $portMatches)) { 
                                    $internalPortForTS = $portMatches[1];
                                } elseif (preg_match('/\[PORT:(\d+)\]/i', $rawWebUiString, $portMatches)) { 
                                    $internalPortForTS = $portMatches[1];
                                } elseif (preg_match('/:(\d+)/', $finalTsWebUi, $portMatchesNoserve)) { 
                                    $internalPortForTS = $portMatchesNoserve[1];
                                }
                                
                                if ($internalPortForTS !== null) {
                                   $finalTsWebUi = preg_replace('/\[PORT:\d+\]/i', $internalPortForTS, $finalTsWebUi);
                                   if (strpos($baseTsTemplateFromHelper, '[noserve]:[PORT:') === false && preg_match('/:(\d+)/', $baseTsTemplateFromHelper, $portMatchesRawBase)) {
                                       if ($portMatchesRawBase[1] != $internalPortForTS) { 
                                          $finalTsWebUi = str_replace(":$portMatchesRawBase[1]", ":$internalPortForTS", $finalTsWebUi);
                                       }
                                   }
                                }
                            } else { fv3_debug_log("    $containerName: TS WebUI: Could not resolve [noserve] via exec."); $finalTsWebUi = ''; }
                        } else {
                            $finalTsWebUi = $baseTsTemplateFromHelper; 
                        }
                    }
                } else {
                    fv3_debug_log("  $containerName: Tailscale is NOT enabled or no TS URL defined in template/label.");
                }
                $ct['info']['State']['TSWebUi'] = fv3_safe_http_url($finalTsWebUi);
                fv3_debug_log("  $containerName: Resolved TS WebUi: '$finalTsWebUi'");
                
                $info[$containerName] = $ct;
            }
            unset($ct); 

        } elseif ($type == "vm") {
            fv3_debug_log("VM: Entering VM block.");
            if (!fv3_require_libvirt_helpers()) { fv3_debug_log("VM: libvirt_helpers.php not available."); return []; }
            fv3_debug_log("VM: libvirt_helpers loaded OK.");
            try {
                global $lv;
                if (!isset($lv)) {
                    fv3_debug_log("VM: Creating Libvirt instance...");
                    $lv = new Libvirt();
                    fv3_debug_log("VM: Libvirt instance created. Connecting...");
                    if (!$lv->connect()) { fv3_debug_log("VM: Libvirt connection failed."); return []; }
                    fv3_debug_log("VM: Libvirt connected.");
                }
                fv3_debug_log("VM: Calling get_domains()...");
                $vms = $lv->get_domains();
                fv3_debug_log("VM: Found " . count($vms) . " VMs.");
            } catch (\Throwable $e) {
                fv3_debug_log("VM: FATAL - Libvirt init/connect crashed: " . $e->getMessage() . " in " . $e->getFile() . ":" . $e->getLine());
                return [];
            }
            if (!empty($vms)) {
                foreach ($vms as $vm) {
                    $res = $lv->get_domain_by_name($vm);
                    if (!$res) { fv3_debug_log("VM: Could not get domain by name for $vm."); continue; }
                    $dom = $lv->domain_get_info($res);
                    $vncPort = '';
                    try {
                        $xml = $lv->domain_get_xml($res);
                        if ($xml) {
                            $xmlObj = @simplexml_load_string($xml);
                            $graphics = $xmlObj ? $xmlObj->xpath('//graphics[@type="vnc"]') : [];
                            if (!empty($graphics)) {
                                $ws = (string)($graphics[0]['websocket'] ?? '');
                                $raw = $ws ?: (string)$graphics[0]['port'];
                                $vncPort = ctype_digit($raw) ? $raw : '';
                            }
                        }
                    } catch (\Throwable $e) {
                        fv3_debug_log("VM: VNC port extraction failed for $vm: " . $e->getMessage());
                    }
                    $info[$vm] = [
                        'uuid' => $lv->domain_get_uuid($res), 'name' => $vm,
                        'description' => $lv->domain_get_description($res),
                        'autostart' => $lv->domain_get_autostart($res),
                        'state' => $lv->domain_state_translate($dom['state']),
                        'icon' => $lv->domain_get_icon_url($res),
                        'logs' => (is_file("/var/log/libvirt/qemu/$vm.log") ? "libvirt/qemu/$vm.log" : ''),
                        'vnc_port' => $vncPort
                    ];
                }
            }
        }
        fv3_debug_log("readInfo for type: $type completed.");
        return $info;
    }

    function pathToMultiDimArray($dir) {
        $final = [];
        try {
            if (!is_dir($dir) || !is_readable($dir)) return $final;
            $elements = array_diff(scandir($dir), ['.', '..']);
            foreach ($elements as $el) {
                $newEl = "{$dir}/{$el}";
                if(is_dir($newEl)) {
                    array_push($final, ["name" => $el, "path" => $newEl, "sub" => pathToMultiDimArray($newEl)]);
                } else if(is_file($newEl)) {
                    array_push($final, ["name" => $el, "path" => $newEl]);
                }
            }
        } catch (Throwable $err) { fv3_debug_log("Error in pathToMultiDimArray for $dir: " . $err->getMessage()); }
        return $final;
    }
    function dirToArrayOfFiles($dir, $fileFilter = NULL, $folderFilter = NULL) {
        $final = [];
        if (!is_array($dir)) return $final; 
        foreach ($dir as $el) {
            if (!is_array($el) || !isset($el['name'])) continue; 
            if(isset($el['sub']) && (!isset($folderFilter) || (isset($folderFilter) && !preg_match($folderFilter, $el['name'])))) {
                $final = array_merge($final, dirToArrayOfFiles($el['sub'], $fileFilter, $folderFilter));
            } else if(!isset($el['sub']) && (!isset($fileFilter) || (isset($fileFilter) && preg_match($fileFilter, $el['name'])))) {
                array_push($final, $el);
            }
        }
        return $final;
    }
?>