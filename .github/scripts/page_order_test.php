<?php
// php .github/scripts/page_order_test.php [plugin-dir] — the order syncContainerOrder() writes the autostart file in, and the list
// read_unraid_order.php hands the page. The fixture's order is what docker.js draws; docker_new_folder_order_test.js holds the page to the same file.
$fv3tPlugin = $argv[1] ?? dirname(__DIR__, 2) . '/src/folder.view3/usr/local/emhttp/plugins/folder.view3';
$fv3tTmp = realpath(sys_get_temp_dir()) . '/fv3-page-order-test-' . bin2hex(random_bytes(4));

// lib.php requires these two Unraid host files at load time; this DockerClient answers with the names a case sets
$fv3tDockerClient = <<<'PHP'
<?php
class DockerClient {
    // fv3tDown = an answer that is not a list; fv3tOff = Docker stopped, as Unraid's client answers it: the socket error printed, then []
    function getDockerContainers() {
        // fv3tWriteDuringRead = [file, text]: written while Docker is read, as a save landing mid-request would be
        if (isset($GLOBALS['fv3tWriteDuringRead'])) { file_put_contents(...$GLOBALS['fv3tWriteDuringRead']); unset($GLOBALS['fv3tWriteDuringRead']); }
        // fv3tCreated = container name => the image it was created from, which Unraid's list gives as Image (inspect's Config.Image)
        return ($GLOBALS['fv3tDown'] ?? false) ? null : array_map(fn($n) => ['Name' => $n] + (isset($GLOBALS['fv3tCreated'][$n]) ? ['Image' => $GLOBALS['fv3tCreated'][$n]] : []), $this->getDockerJSON(''));
    }
    // fv3tLabels = container name => its folder.view3 label; fv3tRaw = container name => more fields of its raw entry (Image, Labels, networks)
    function getDockerJSON($url) {
        if ($GLOBALS['fv3tOff'] ?? false) { echo "Couldn't create socket: [2] No such file or directory"; return []; }
        if ($url === '') return $GLOBALS['fv3tNames'] ?? [];
        if (($GLOBALS['fv3tLabelsDown'] ?? false) || ($GLOBALS['fv3tDown'] ?? false)) return null;
        return array_map(fn($n) => array_replace_recursive(['Names' => ["/$n"], 'Labels' => array_filter(['folder.view3' => $GLOBALS['fv3tLabels'][$n] ?? null])], $GLOBALS['fv3tRaw'][$n] ?? []), $GLOBALS['fv3tNames'] ?? []);
    }
}
class DockerUpdate {}
PHP;
foreach (['webGui/include/Helpers.php' => '<?php', 'plugins/dynamix.docker.manager/include/DockerClient.php' => $fv3tDockerClient] as $rel => $src) {
    @mkdir(dirname("$fv3tTmp/docroot/$rel"), 0777, true);
    file_put_contents("$fv3tTmp/docroot/$rel", $src);
}
$_SERVER['DOCUMENT_ROOT'] = "$fv3tTmp/docroot";
require "$fv3tPlugin/server/lib.php";
// lib.php's own handlers answer JSON and exit 0 — a warning or a crash here must fail the run instead
set_error_handler(function (int $severity, string $message, string $file, int $line): bool {
    if (!(error_reporting() & $severity) || ($severity & (E_DEPRECATED | E_USER_DEPRECATED))) return false;
    throw new ErrorException($message, 0, $severity, $file, $line);
});
set_exception_handler(function (Throwable $e): void {
    fwrite(STDERR, $e . "\n");
    exit(1);
});

$fixture = json_decode(file_get_contents(dirname(__DIR__) . '/fixtures/new-folder-order.json'), true);
// $prefs = the values of userprefs.cfg, $labels = container name => its folder.view3 label
$order = function (array $folders, array $names, array $prefs, array $labels = []): array {
    return fv3_page_order(fv3_compute_folder_membership($folders, $names, $labels, $prefs), $names, $prefs);
};
$folder = fn(string $name, array $containers = [], string $regex = '') => ['name' => $name, 'containers' => $containers, 'regex' => $regex];

// The real readers and the real writer, pointed at a temp copy of Unraid's dockerMan folder and of the autostart file
$configDir = "$fv3tTmp/config";
$fv3DockerManDir = "$fv3tTmp/dockerMan";
$fv3tAutostart = "$fv3tTmp/unraid-autostart";
mkdir($configDir);
mkdir($fv3DockerManDir);
file_put_contents("$fv3DockerManDir/dockerMan.cfg", "autostart-file=\"$fv3tAutostart\"\n");
// userprefs.cfg as Unraid writes it; $cutOff is one caught halfway through a save
$userprefs = fn(array $prefs): string => implode('', array_map(fn($i, $n) => "$i=\"$n\"\n", array_keys($prefs), $prefs));
$cutOff = "0=\"b\"\n1=\"a";
$setPrefs = function (?string $cfg) use ($fv3DockerManDir): void {
    @unlink("$fv3DockerManDir/userprefs.cfg");
    if ($cfg !== null) file_put_contents("$fv3DockerManDir/userprefs.cfg", $cfg);
};
$prefsOf = function (?string $cfg) use ($setPrefs): ?array { $setPrefs($cfg); return fv3_docker_prefs(); };
$listed = function (?array $names, ?string $cfg) use ($setPrefs): array {
    $GLOBALS['fv3tNames'] = $names ?? [];
    $GLOBALS['fv3tDown'] = $names === null;
    $setPrefs($cfg);
    try { return readUnraidOrder('docker'); } finally { $GLOBALS['fv3tDown'] = false; }
};
// What a real syncContainerOrder() answers (null, or why the file could not be put in order) and the autostart file it left. $break
// sets a failure up. null = that file does not exist ($names: an answer that is not a list); a string $autostart is written as is
$sync = function (?array $folders, ?array $names, ?string $cfg, $autostart, ?callable $break = null) use ($setPrefs, $configDir, $fv3tAutostart): array {
    $GLOBALS['fv3tNames'] = $names ?? [];
    $GLOBALS['fv3tDown'] = $names === null;
    $setPrefs($cfg);
    @unlink("$configDir/docker.json");
    @unlink("$configDir/order-docker.json");
    @unlink($fv3tAutostart);
    if ($folders !== null) file_put_contents("$configDir/docker.json", json_encode((object)$folders));
    if ($autostart !== null) file_put_contents($fv3tAutostart, is_array($autostart) ? implode("\n", $autostart) . "\n" : $autostart);
    if ($break) $break();
    try {
        $answer = syncContainerOrder('docker');
        if (!file_exists($fv3tAutostart)) return [$answer, null];
        return [$answer, is_array($autostart) ? file($fv3tAutostart, FILE_IGNORE_NEW_LINES) : file_get_contents($fv3tAutostart)];
    } finally {
        @chmod($fv3tAutostart, 0644);
        $GLOBALS['fv3tSequence'] = json_decode((string)@file_get_contents("$configDir/autostart.json"), true)['sequence'] ?? null;
        @unlink("$configDir/autostart.json");
        $GLOBALS['fv3tLabelsDown'] = false;
        $GLOBALS['fv3tDown'] = false;
    }
};
// $sync's run, answering with userprefs.cfg as the run left it (null = no file) in place of the autostart file
$syncPrefs = function (?array $folders, array $names, ?string $cfg, ?callable $break = null) use ($sync, $fv3DockerManDir): array {
    [$answer] = $sync($folders, $names, $cfg, null, $break);
    $file = "$fv3DockerManDir/userprefs.cfg";
    return [$answer, file_exists($file) ? file_get_contents($file) : null];
};
// $sync's run with $sequence saved as the custom start order and $known (name => what known-docker.json has on it, a string is its raw
// text): the answer, the start order and the sequence it left
$renamed = function (array $sequence, $known, array $names, array $autostart, ?callable $break = null, string $mode = 'custom') use ($sync, $configDir): array {
    try {
        $run = $sync([], $names, null, $autostart, function () use ($sequence, $known, $configDir, $break, $mode) {
            file_put_contents("$configDir/autostart.json", json_encode(['mode' => $mode, 'sequence' => $sequence]));
            file_put_contents("$configDir/known-docker.json", is_string($known) ? $known : json_encode((object)$known));
            if ($break) $break();
        });
        return [...$run, $GLOBALS['fv3tSequence']];
    } finally {
        @unlink("$configDir/known-docker.json");
        @unlink("$configDir/autostart.json.lock");
    }
};
$was = fn(string ...$names): array => ['image' => 'img/x', 'was' => $names];
$plain = ['image' => 'img/x'];
// updateAutostartConfig() as the Autostart tab calls it, with the folder config as given
$autostartSave = function (string $mode, string $foldersJson, array $waits = [], bool $readOnly = false) use ($setPrefs, $configDir, $fv3tAutostart): array {
    $GLOBALS['fv3tNames'] = ['a', 'b'];
    $setPrefs(null);
    file_put_contents("$configDir/docker.json", $foldersJson);
    file_put_contents($fv3tAutostart, "b\na\n");
    if ($readOnly) chmod($fv3tAutostart, 0444);
    try { return updateAutostartConfig($mode, [], $waits); } finally { @chmod($fv3tAutostart, 0644); @unlink("$configDir/autostart.json"); }
};
// syncContainerOrder() with the plugin's config folder gone, as when the flash is not mounted
$syncWithoutConfigDir = function (array $names) use ($sync, $configDir): array {
    try { return $sync([], $names, null, ['b', 'a'], fn() => rename($configDir, "$configDir.gone")); } finally { rename("$configDir.gone", $configDir); }
};
// A shipped endpoint as its own process (it exits, and its require is an absolute Unraid path), on the same temp files.
// $globals feed the DockerClient stub; `swapped` = the require was pointed at this plugin copy
$endpoint = function (string $name, string $method, array $fields, array $globals) use ($fv3tPlugin, $fv3tTmp, $configDir, $fv3DockerManDir): array {
    $copy = "$fv3tTmp/$name";
    file_put_contents($copy, str_replace('require_once("/usr/local/emhttp/plugins/folder.view3/server/lib.php");',
        'require_once(' . var_export("$fv3tPlugin/server/lib.php", true) . '); $configDir = ' . var_export($configDir, true) . '; $fv3DockerManDir = ' . var_export($fv3DockerManDir, true) . ';',
        file_get_contents("$fv3tPlugin/server/$name"), $swapped));
    $boot = '$_SERVER["DOCUMENT_ROOT"] = ' . var_export("$fv3tTmp/docroot", true) . '; $_SERVER["REQUEST_METHOD"] = ' . var_export($method, true) . '; $_' . $method . ' = ' . var_export($fields, true) . ';'
        . ' foreach (' . var_export($globals, true) . ' as $k => $v) { $GLOBALS[$k] = $v; }'
        . ' register_shutdown_function(function () { fwrite(STDERR, (string)(http_response_code() ?: 200)); });'
        . ' include ' . var_export($copy, true) . ';';
    $proc = proc_open([PHP_BINARY, '-r', $boot], [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes);
    $body = stream_get_contents($pipes[1]);
    $status = stream_get_contents($pipes[2]);
    proc_close($proc);
    return ['swapped' => $swapped, 'status' => $status, 'body' => json_decode($body, true) ?? $body];
};
$post = function (array $fields, array $names, ?string $cfg, ?string $foldersJson = '{}') use ($setPrefs, $configDir, $fv3tAutostart, $endpoint): array {
    $setPrefs($cfg);
    @unlink("$configDir/docker.json");
    if ($foldersJson !== null) file_put_contents("$configDir/docker.json", $foldersJson);
    file_put_contents($fv3tAutostart, "b\na\n");
    return $endpoint('sync_order.php', 'POST', $fields, ['fv3tNames' => $names]) + ['file' => file($fv3tAutostart, FILE_IGNORE_NEW_LINES)];
};
// A restore through import_all.php, and a FolderView Plus import through import_foreign.php, with userprefs.cfg as given
$restore = function (?string $cfg) use ($setPrefs, $configDir, $endpoint, $folder): array {
    $setPrefs($cfg);
    $bundle = json_encode(['fv3_export_version' => 1, 'docker' => ['xyz' => $folder('Restored', ['a'])]]);
    $r = $endpoint('import_all.php', 'POST', ['bundle' => $bundle], ['fv3tNames' => ['a', 'b']]);
    return [$r['status'], $r['body']['success'] ?? null, $r['body']['restored'] ?? null, $r['body']['warning'] ?? null, isset(json_decode((string)@file_get_contents("$configDir/docker.json"), true)['xyz'])];
};
// read_autostart.php after `old` became `new`: its status, the sequence it gives and the one in the file then. $saved: autostart.json's other fields
$tabReads = function (string $mode, array $names, array $saved = []) use ($configDir, $fv3tAutostart, $endpoint, $was): array {
    file_put_contents("$configDir/autostart.json", json_encode($saved + ['mode' => $mode, 'sequence' => ['a', 'old', 'z']]));
    file_put_contents("$configDir/known-docker.json", json_encode(['a' => (object)[], 'new' => $was('old'), 'z' => (object)[]]));
    file_put_contents($fv3tAutostart, "a\nz\n");
    try {
        $r = $endpoint('read_autostart.php', 'GET', [], ['fv3tNames' => $names]);
        return [$r['status'], $r['body']['sequence'] ?? $r['body'], json_decode(file_get_contents("$configDir/autostart.json"), true)['sequence']];
    } finally { @unlink("$configDir/autostart.json"); @unlink("$configDir/known-docker.json"); }
};
// The Autostart tab's Apply of $sent through update_autostart.php, over $saved as autostart.json (null = no file, a string = its text):
// the status, the sequence answered, then the file's mode, sequence and version
$tabSaves = function (string $mode, array $sent, $saved) use ($setPrefs, $configDir, $fv3tAutostart, $endpoint): array {
    $setPrefs(null);
    file_put_contents("$configDir/docker.json", '{}');
    @unlink("$configDir/autostart.json");
    if ($saved !== null) file_put_contents("$configDir/autostart.json", is_string($saved) ? $saved : json_encode($saved));
    file_put_contents($fv3tAutostart, "b\na\n");
    try {
        $r = $endpoint('update_autostart.php', 'POST', ['mode' => $mode, 'sequence' => json_encode($sent), 'waits' => '{}'], ['fv3tNames' => ['a', 'b']]);
        $now = json_decode((string)file_get_contents("$configDir/autostart.json"), true);
        return [$r['status'], $r['body']['sequence'] ?? $r['body'], $now['mode'] ?? null, $now['sequence'] ?? null, $now['fv3_autostart_version'] ?? null];
    } finally { @unlink("$configDir/autostart.json"); @unlink("$configDir/autostart.json.lock"); }
};
// A backup from before `old` became `new`, restored through import_all.php: the start order and the sequence it left
$restoreSequence = function () use ($setPrefs, $configDir, $fv3tAutostart, $endpoint, $was): array {
    $setPrefs(null);
    file_put_contents("$configDir/docker.json", '{}');
    file_put_contents("$configDir/known-docker.json", json_encode(['a' => (object)[], 'new' => $was('old'), 'z' => (object)[]]));
    file_put_contents($fv3tAutostart, "a\nz\nnew 5\n");
    $bundle = json_encode(['fv3_export_version' => 1, 'autostart' => ['mode' => 'custom', 'sequence' => ['z', 'old', 'a']]]);
    try {
        $r = $endpoint('import_all.php', 'POST', ['bundle' => $bundle], ['fv3tNames' => ['a', 'new', 'z']]);
        return [$r['status'], $r['body']['warning'] ?? null, file($fv3tAutostart, FILE_IGNORE_NEW_LINES), json_decode(file_get_contents("$configDir/autostart.json"), true)];
    } finally { @unlink("$configDir/autostart.json"); @unlink("$configDir/autostart.json.lock"); @unlink("$configDir/known-docker.json"); }
};
$foreign = function (?string $cfg) use ($setPrefs, $configDir, $endpoint): array {
    $setPrefs($cfg);
    file_put_contents("$configDir/docker.json", '{}');
    $bundle = file_get_contents(dirname(__DIR__) . '/fixtures/folderview-plus/backup-docker.json');
    $r = $endpoint('import_foreign.php', 'POST', ['bundle' => $bundle, 'type' => 'docker', 'action' => 'apply'], ['fv3tNames' => ['a', 'b']]);
    return [$r['status'], $r['body']['success'] ?? null, $r['body']['warning'] ?? null, count(json_decode((string)@file_get_contents("$configDir/docker.json"), true) ?: []) > 0];
};
$containersOf = fn(array $order): array => array_values(array_filter($order, fn($n) => !str_starts_with($n, 'folder-')));
// What the shipped read_membership.php answers (status, then container => folder name A-Z) with the given userprefs.cfg;
// an overlapping regex and two labels make which folder wins a real contest
$membership = function (?string $cfg) use ($setPrefs, $configDir, $endpoint, $fixture, $folder): array {
    $setPrefs($cfg);
    file_put_contents("$configDir/docker.json", json_encode($fixture['folders'] + ['dup' => $folder('Dup', [], '^(r|y|alpha)')]));
    $r = $endpoint('read_membership.php', 'GET', ['type' => 'docker'], ['fv3tNames' => $fixture['containers'], 'fv3tLabels' => ['mid' => 'Zulu', 's1' => 'Old']]);
    $map = $r['body']['membership'] ?? $r['body'];
    if (is_array($map)) ksort($map);
    return [$r['swapped'], $r['status'], $map];
};
$wait = fn(array $names): array => array_map(fn($n) => $n === 'z1' ? 'z1 30' : $n, $names);
// read_membership.php with folders whose Match reads each container's raw entry (networks, Compose project) or the image Unraid lists
$matched = function () use ($setPrefs, $configDir, $endpoint, $folder): array {
    $setPrefs(null);
    file_put_contents("$configDir/docker.json", json_encode(['n' => $folder('Net', [], '^br0$') + ['regexMatch' => 'network'], 'c' => $folder('Stack', [], '^immich$') + ['regexMatch' => 'compose'],
        'i' => $folder('Radarr', [], 'linuxserver\\/radarr') + ['regexMatch' => 'image'], 'p' => $folder('Media', [], 'PLEX') + ['regexIgnoreCase' => true], 'b' => $folder('Bad', [], '[') + ['regexMatch' => 'image']]));
    $net = fn(string $n) => ['HostConfig' => ['NetworkMode' => $n], 'NetworkSettings' => ['Networks' => [$n => []]]];
    $r = $endpoint('read_membership.php', 'GET', ['type' => 'docker'], ['fv3tNames' => ['vpn', 'vlan', 'immich_server', 'tv', 'Plex', 'movies', 'sonarr'],
        'fv3tRaw' => ['vpn' => $net('br0'), 'vlan' => $net('br0.10'), 'immich_server' => ['Labels' => ['com.docker.compose.project' => 'immich']], 'movies' => ['Image' => 'sha256:' . str_repeat('b', 64)]],
        'fv3tCreated' => ['tv' => 'linuxserver/radarr:latest', 'movies' => 'lscr.io/linuxserver/radarr:latest', 'sonarr' => 'lscr.io/linuxserver/sonarr:latest']]);
    $map = $r['body']['membership'] ?? $r['body'];
    if (is_array($map)) ksort($map);
    return [$r['status'], $map];
};
// read.php's folders: Match and Ignore case as the editor and the pages may trust them
$readBack = function () use ($configDir, $endpoint, $folder): array {
    file_put_contents("$configDir/docker.json", json_encode(['a' => $folder('A'), 'b' => $folder('B') + ['regexMatch' => 'image', 'regexIgnoreCase' => true],
        'c' => $folder('C') + ['regexMatch' => 'constructor', 'regexIgnoreCase' => 'yes'], 'd' => $folder('D') + ['regexMatch' => ['image'], 'regexIgnoreCase' => 1]]));
    $body = $endpoint('read.php', 'GET', ['type' => 'docker'], [])['body'];
    return array_map(fn($f) => [$f['regexMatch'] ?? null, $f['regexIgnoreCase'] ?? null], is_array($body) ? $body : []);
};

$cases = [
    ['fixture: new folders stack as the page meets them, new containers below them, then the saved order',
        $order($fixture['folders'], $fixture['containers'], $fixture['prefs']), $fixture['autostart']],
    ['new containers sort naturally, case ignored',
        $order([], ['zed', 'app10', 'App2', 'app9', 'Bob', 'alice', 'old'], ['old']), ['alice', 'App2', 'app9', 'app10', 'Bob', 'zed', 'old']],
    ['an empty new folder adds only its placeholder',
        $order(['e' => $folder('Empty')], ['a'], ['a']), ['folder-e', 'a']],
    ['nothing new: the saved order, members before their folder',
        $order(['o' => $folder('Old', ['a'])], ['a', 'b'], ['folder-o', 'a', 'b']), ['a', 'folder-o', 'b']],
    ['a regex member moves up with its new folder, even when userprefs.cfg lists it',
        $order(['n' => $folder('New', [], '^web')], ['db', 'web1'], ['db', 'web1']), ['web1', 'folder-n', 'db']],
    ['names compare as text: 010 is not 10',
        $order(['f' => $folder('F', ['10'])], ['10', '010'], ['folder-f', '10']), ['010', '10', 'folder-f']],
    ['two all-digit names in one folder both stay',
        $order(['f' => $folder('F', ['10', '010'])], ['10', '010'], ['folder-f']), ['10', '010', 'folder-f']],
    ['an all-digit name in one folder does not take its look-alike from another',
        $order(['a' => $folder('A', ['10']), 'b' => $folder('B', ['010'])], ['10', '010'], ['folder-a', 'folder-b']), ['10', 'folder-a', '010', 'folder-b']],
    ['an all-digit container name claimed by label stays with its folder',
        $order(['l' => $folder('Lab')], ['10', 'other'], ['other', 'folder-l'], ['10' => 'Lab']), ['other', '10', 'folder-l']],
    ['a label claim on an all-digit name beats another folder\'s regex',
        $order(['r' => $folder('Rx', [], '^1'), 'l' => $folder('Lab')], ['10'], ['folder-r', 'folder-l'], ['10' => 'Lab']), ['folder-r', '10', 'folder-l']],
    ['a label claim holds for a name that only looks like another folder\'s member',
        $order(['a' => $folder('A', ['10']), 'l' => $folder('Lab')], ['10', '010'], ['folder-a', 'folder-l'], ['010' => 'Lab']), ['10', 'folder-a', '010', 'folder-l']],
    ['a member Docker does not have is dropped, even when a look-alike exists',
        $order(['f' => $folder('F', ['010'])], ['10'], ['folder-f', '10']), ['folder-f', '10']],
    ['a regex takes a name that only looks like another folder\'s member',
        $order(['a' => $folder('A', ['10']), 'b' => $folder('B', [], '^0')], ['10', '010'], ['folder-a', 'folder-b']), ['10', 'folder-a', '010', 'folder-b']],
    ['regex members follow the saved order, not the order Docker lists them in',
        $order(['r' => $folder('Rx', [], '^web')], ['web1', 'web2', 'db'], ['db', 'web2', 'web1', 'folder-r']), ['db', 'web2', 'web1', 'folder-r']],
    ['label members follow the saved order too',
        $order(['l' => $folder('Lab')], ['a', 'b'], ['folder-l', 'b', 'a'], ['a' => 'Lab', 'b' => 'Lab']), ['b', 'a', 'folder-l']],
    ['an unsaved regex member comes after the saved ones',
        $order(['r' => $folder('Rx', [], '^web')], ['web1', 'web2'], ['web2', 'folder-r']), ['web2', 'web1', 'folder-r']],
    ['explicit members keep the editor\'s order, ahead of regex members',
        $order(['f' => $folder('F', ['b', 'a'], '^c')], ['a', 'b', 'c2', 'c1'], ['folder-f', 'c1', 'c2']), ['b', 'a', 'c1', 'c2', 'folder-f']],
    ['no userprefs.cfg: regex members sort naturally, whatever order Docker lists them in',
        $order(['r' => $folder('Rx', [], '^web')], ['web10', 'web2'], []), ['web2', 'web10', 'folder-r']],
    ['a name in userprefs.cfg that Docker no longer has is skipped',
        $order([], ['a'], ['ghost', 'a']), ['a']],
    ['a look-alike of a live name in userprefs.cfg is still skipped',
        $order([], ['10'], ['010', '10']), ['10']],
    ['two look-alike names both keep their saved place',
        $order([], ['10', '010'], ['10', '010']), ['10', '010']],
    ['no userprefs.cfg: folder names and loose containers mixed A-Z',
        $order(['b' => $folder('Beta', ['x'])], ['x', 'alpha', 'zed'], []), ['alpha', 'x', 'folder-b', 'zed']],
    ['no userprefs.cfg: folder names compared as the page shows them, trimmed of spaces, tabs, no-break spaces and the BOM',
        $order(['z' => $folder(' Zulu'), 'm' => $folder("\u{A0}Mike"), 'b' => $folder("\tbeta\u{FEFF}"), 'a' => $folder('Alpha')], ['plex'], []),
        ['folder-a', 'folder-b', 'folder-m', 'plex', 'folder-z']],
    ['no userprefs.cfg: a look-alike of a folder member keeps its own A-Z place',
        $order(['f' => $folder('F', ['10'])], ['10', '1e1', '0first'], []), ['0first', '1e1', '10', 'folder-f']],
    ['two folders\' regexes match a container: the folder userprefs.cfg names first takes it, as the page draws it',
        $order(['a' => $folder('A', [], '^web'), 'b' => $folder('B', [], '^web')], ['web1', 'loose'], ['folder-b', 'loose', 'folder-a']),
        ['web1', 'folder-b', 'loose', 'folder-a']],
    ['folders userprefs.cfg does not name take theirs in JS key order, an index-like id first',
        $order(['x' => $folder('X', [], '^web'), '7' => $folder('Seven', [], '^web')], ['web1', 'loose'], ['loose']), ['folder-x', 'web1', 'folder-7', 'loose']],
    ['no userprefs.cfg: the folder first A-Z takes a container two regexes match',
        $order(['z' => $folder('Zulu', [], '^web'), 'a' => $folder('Alpha', [], '^web')], ['web1'], []), ['web1', 'folder-a', 'folder-z']],
    ['read_membership.php: an explicit entry beats a label (s1), a label places a loose container (mid); with nothing saved the folder first A-Z whose regex matches wins (Dup: r1, y1)',
        $membership(null), [1, '200', ['alpha' => 'Dup', 'mid' => 'Zulu', 'n1' => 'Numbers', 'o1' => 'Old', 'r1' => 'Dup', 'r2' => 'Dup', 's1' => 'Seven', 'y1' => 'Dup', 'y2' => 'Dup', 'z1' => 'Zulu', 'z2' => 'Zulu']]],
    ['read_membership.php: Match Network takes the container on br0 but not one on br0.10; Compose project and the image a container was created from read its entry (an escaped / compiles); Ignore case; a regex that does not compile takes nothing',
        $matched(), ['200', ['Plex' => 'Media', 'immich_server' => 'Stack', 'movies' => 'Radarr', 'tv' => 'Radarr', 'vpn' => 'Net']]],
    ['read.php: a folder without Match reads Name; an unknown or non-string Match reads Name; Ignore case is true only when saved as true',
        $readBack(), ['a' => ['name', false], 'b' => ['image', true], 'c' => ['name', false], 'd' => ['name', false]]],
    ['with a saved order, the folders it names win first, then the rest (Rex, Yankee before Dup); a file cut off mid-save reads as nothing saved, as on the page',
        [$membership($userprefs($fixture['prefs'])), $membership($userprefs(array_reverse($fixture['containers']))), $membership($cutOff)],
        [...array_fill(0, 2, [1, '200', ['alpha' => 'Dup', 'mid' => 'Zulu', 'n1' => 'Numbers', 'o1' => 'Old', 'r1' => 'Rex', 'r2' => 'Rex', 's1' => 'Seven', 'y1' => 'Yankee', 'y2' => 'Yankee', 'z1' => 'Zulu', 'z2' => 'Zulu']]), $membership(null)]],
    ['autostart lines follow the order and keep their wait value',
        fv3_reorder_autostart(['a 5', 'b', 'c 10'], ['c', 'folder-f', 'a', 'a']), ['c 10', 'a 5', 'b']],
    ['a line the order does not name stays after the others, in file order',
        fv3_reorder_autostart(['x', 'a', 'y'], ['a']), ['a', 'x', 'y']],
    ['look-alike names in the file stay apart',
        fv3_reorder_autostart(['10 2', '010'], ['010', '10']), ['010', '10 2']],
    ['an order that names nothing in the file changes nothing',
        fv3_reorder_autostart(['a', 'b'], ['z']), ['a', 'b']],
    ['no userprefs.cfg reads as nothing saved', $prefsOf(null), []],
    ['userprefs.cfg values come back in file order', $prefsOf($userprefs(['b', 'folder-x', '010', 'a'])), ['b', 'folder-x', '010', 'a']],
    ['userprefs.cfg values come back by the number before each =, as Unraid\'s page sorts them, whatever the line order',
        $prefsOf("2=\"c\"\n0=\"a\"\n10=\"d\"\n1=\"b\"\n"), ['a', 'b', 'c', 'd']],
    ['a userprefs.cfg holding a list line (n[]=) is not read as an order', $prefsOf("0=\"a\"\n1[]=\"b\"\n"), null],
    ['a userprefs.cfg cut off mid-line is not "nothing saved"', $prefsOf($cutOff), null],
    ['an empty userprefs.cfg reads as nothing saved', $prefsOf(''), []],
    ['read_unraid_order.php lists the fixture as the page test is fed it',
        $listed($fixture['containers'], $userprefs($fixture['prefs'])), $fixture['listed']],
    ['read_unraid_order.php: no userprefs.cfg lists naturally, case ignored',
        $listed(['web10', 'Web2', 'alpha'], null), ['alpha', 'Web2', 'web10']],
    ['read_unraid_order.php: a cut-off userprefs.cfg lists as an absent one does',
        $listed(['b', 'a'], $cutOff), ['a', 'b']],
    ['read_unraid_order.php: look-alike names keep their own saved places',
        $listed(['10', '010'], $userprefs(['010', '10'])), ['010', '10']],
    ['read_unraid_order.php: a saved look-alike of a live name is not listed',
        $listed(['10'], $userprefs(['010'])), ['10']],
    ['read_unraid_order.php: an unsaved look-alike of a saved name is still listed',
        $listed(['10', '010'], $userprefs(['010'])), ['010', '10']],
    ['syncContainerOrder writes the fixture\'s order to the file, each line once, wait values kept',
        $sync($fixture['folders'], $fixture['containers'], $userprefs($fixture['prefs']), $wait($fixture['containers'])), [null, $wait($containersOf($fixture['autostart']))]],
    ['a container that does not autostart stays out, a removed one\'s line goes',
        $sync($fixture['folders'], $fixture['containers'], $userprefs($fixture['prefs']), ['ghost', 'alpha', 'z2']), [null, ['z2', 'alpha']]],
    ['no userprefs.cfg writes A-Z',
        $sync([], ['b', 'a', 'c'], null, ['c', 'b 5', 'a']), [null, ['a', 'b 5', 'c']]],
    ['a file already in order is not written again',
        $sync([], ['a', 'b'], null, "a\nb"), [null, "a\nb"]],
    ['a cut-off userprefs.cfg leaves the file as it is and is reported',
        $sync([], ['b', 'a', 'c'], $cutOff, ['c', 'ghost', 'b 5', 'a']), ["Unraid's saved Docker order (userprefs.cfg) could not be read", ['c', 'ghost', 'b 5', 'a']]],
    ['an empty userprefs.cfg writes A-Z, as no userprefs.cfg does',
        $sync([], ['b', 'a', 'c'], '', ['c', 'b 5', 'a']), [null, ['a', 'b 5', 'c']]],
    ['userprefs.cfg: a folder member it lacks is saved right after its folder, in the folder\'s order',
        $syncPrefs(['f' => $folder('F', ['x', 'y'])], ['a', 'b', 'x', 'y'], $userprefs(['a', 'folder-f', 'x', 'b'])), [null, $userprefs(['a', 'folder-f', 'x', 'y', 'b'])]],
    ['userprefs.cfg: a member saved away from its folder moves to it',
        $syncPrefs(['f' => $folder('F', ['x', 'y'])], ['a', 'b', 'x', 'y'], $userprefs(['y', 'a', 'folder-f', 'x', 'b'])), [null, $userprefs(['a', 'folder-f', 'x', 'y', 'b'])]],
    ['userprefs.cfg: a member moved to another folder follows it',
        $syncPrefs(['f' => $folder('F', ['x']), 'g' => $folder('G', ['w', 'y'])], ['w', 'x', 'y'], $userprefs(['folder-f', 'x', 'y', 'folder-g', 'w'])), [null, $userprefs(['folder-f', 'x', 'folder-g', 'w', 'y'])]],
    ['userprefs.cfg: members saved before their folder, as FV3\'s own writers save them, stay before it',
        $syncPrefs(['f' => $folder('F', ['x', 'y'])], ['a', 'x', 'y'], $userprefs(['x', 'folder-f', 'a'])), [null, $userprefs(['x', 'y', 'folder-f', 'a'])]],
    ['userprefs.cfg: a regex folder\'s members keep the saved order, on their side of its entry',
        $syncPrefs(['r' => $folder('Rx', [], '^web')], ['web1', 'web2', 'db'], $userprefs(['web2', 'folder-r', 'db', 'web1'])), [null, $userprefs(['web2', 'web1', 'folder-r', 'db'])]],
    ['userprefs.cfg: a folder with none of its members saved yet, as after an install, gets them after its entry',
        $syncPrefs(['f' => $folder('F', ['x'])], ['a', 'x'], $userprefs(['folder-f', 'a'])), [null, $userprefs(['folder-f', 'x', 'a'])]],
    ['userprefs.cfg: a folder it has no entry for leaves its members where they are',
        $syncPrefs(['f' => $folder('F', ['x', 'y'])], ['a', 'x', 'y'], $userprefs(['x', 'a', 'y'])), [null, $userprefs(['x', 'a', 'y'])]],
    ['userprefs.cfg: an entry Docker does not have keeps its place',
        $syncPrefs(['f' => $folder('F', ['x'])], ['a', 'x'], $userprefs(['ghost', 'folder-f', 'a', 'x'])), [null, $userprefs(['ghost', 'folder-f', 'x', 'a'])]],
    ['userprefs.cfg: none is not created, so Unraid keeps its A-Z order',
        $syncPrefs(['f' => $folder('F', ['x'])], ['a', 'x'], null), [null, null]],
    ['userprefs.cfg: an empty one stays empty',
        $syncPrefs(['f' => $folder('F', ['x'])], ['a', 'x'], ''), [null, '']],
    ['userprefs.cfg: one already in place is not written again, its numbering kept',
        $syncPrefs(['f' => $folder('F', ['x', 'y'])], ['x', 'y'], "0=\"folder-f\"\n2=\"x\"\n5=\"y\"\n"), [null, "0=\"folder-f\"\n2=\"x\"\n5=\"y\"\n"]],
    ['userprefs.cfg: the fixture\'s saved order is already in place',
        $syncPrefs($fixture['folders'], $fixture['containers'], $userprefs($fixture['prefs'])), [null, $userprefs($fixture['prefs'])]],
    ['userprefs.cfg: custom and off modes regroup it too, and leave the autostart file to their own rule',
        array_map(fn($mode) => [...$sync(['f' => $folder('F', ['x'])], ['a', 'x'], $userprefs(['x', 'a', 'folder-f']), ['x', 'a'],
            fn() => file_put_contents("$configDir/autostart.json", json_encode(['mode' => $mode, 'sequence' => ['a', 'x']]))), file_get_contents("$fv3DockerManDir/userprefs.cfg")], ['custom', 'off']),
        [[null, ['a', 'x'], $userprefs(['a', 'folder-f', 'x'])], [null, ['x', 'a'], $userprefs(['a', 'folder-f', 'x'])]]],
    ['userprefs.cfg: a name that cannot be written back (a quote another tool saved) leaves it as it is, and is reported',
        $syncPrefs(['f' => $folder('F', ['x'])], ['x'], "0=\"x\"\n1=\"a\\\"b\"\n2=\"folder-f\"\n"),
        ["Unraid's saved Docker order (userprefs.cfg) holds a name that cannot be written back", "0=\"x\"\n1=\"a\\\"b\"\n2=\"folder-f\"\n"]],
    ['userprefs.cfg: an order saved while the sync worked it out is kept as it is',
        (function () use ($setPrefs, $userprefs, $folder, $fv3DockerManDir) {
            $read = ['x', 'b', 'folder-f'];
            $setPrefs($userprefs(['folder-f', 'x', 'b']));
            return [fv3_sync_user_prefs($read, fv3_compute_folder_membership(['f' => $folder('F', ['x'])], ['b', 'x'], [], $read)), file_get_contents("$fv3DockerManDir/userprefs.cfg")];
        })(), [null, $userprefs(['folder-f', 'x', 'b'])]],
    ['userprefs.cfg: FV3\'s order snapshot, which the heal restores from after a reinstall, is saved with it',
        [$syncPrefs(['f' => $folder('F', ['x'])], ['a', 'x'], $userprefs(['x', 'a', 'folder-f']))[1], fv3_export_order_snapshot('docker')['entries'] ?? null],
        [$userprefs(['a', 'folder-f', 'x']), ['a', 'folder-f', 'x']]],
    ['userprefs.cfg: a cut-off one is left as it is, and reported',
        $syncPrefs(['f' => $folder('F', ['x'])], ['a', 'x'], $cutOff), ["Unraid's saved Docker order (userprefs.cfg) could not be read", $cutOff]],
    ['userprefs.cfg: the start order worked out from it is the same before and after the update (the page: docker_saved_places_test.js)',
        $order(['f' => $folder('F', ['x', 'y'])], ['a', 'b', 'x', 'y'], fv3_parse_user_prefs($syncPrefs(['f' => $folder('F', ['x', 'y'])], ['a', 'b', 'x', 'y'], $userprefs(['y', 'a', 'folder-f', 'b']))[1])),
        $order(['f' => $folder('F', ['x', 'y'])], ['a', 'b', 'x', 'y'], ['y', 'a', 'folder-f', 'b'])],
    ['no containers, or Docker not running (Unraid\'s client answers an empty list): nothing is written, nothing is reported',
        $sync([], [], null, ['b', 'a']), [null, ['b', 'a']]],
    ['a container list with an unnamed entry: nothing is written, and it is reported',
        $sync([], ['a', ''], null, ['b', 'a']), ["Docker's container list could not be read", ['b', 'a']]],
    ['a failed label read: nothing is written, and it is reported',
        $sync([], ['a', 'b'], null, ['b', 'a'], function () { $GLOBALS['fv3tLabelsDown'] = true; }), ['the container labels could not be read', ['b', 'a']]],
    ['custom mode still writes its sequence when a damaged folder config stops the userprefs.cfg update, and says so',
        $sync([], ['a', 'b'], null, ['b', 'a'], function () use ($configDir) {
            file_put_contents("$configDir/docker.json", '{');
            file_put_contents("$configDir/autostart.json", '{"mode":"custom","sequence":["a","b"]}');
        }), ['the folder config could not be read', ['a', 'b']]],
    ['a missing plugin config folder (deleted by hand under an open tab) is "no folders", not a failure: the sync runs and reports nothing',
        [$syncWithoutConfigDir(['b', 'a']), $syncWithoutConfigDir([]), is_dir($configDir)], [[null, ['a', 'b']], [null, ['b', 'a']], true]],
    ['a damaged folder config is reported',
        $sync([], ['a', 'b'], null, ['b', 'a'], fn() => file_put_contents("$configDir/docker.json", '{')), ['the folder config could not be read', ['b', 'a']]],
    ['autostart mode off leaves the autostart file as it is, and reports a userprefs.cfg it cannot read',
        $sync([], ['a', 'b'], $cutOff, ['b', 'a'], fn() => file_put_contents("$configDir/autostart.json", '{"mode":"off"}')), ["Unraid's saved Docker order (userprefs.cfg) could not be read", ['b', 'a']]],
    ['custom mode writes its saved sequence, the rest after it in file order',
        $sync([], ['a', 'b', 'c'], null, ['b 5', 'a', 'ghost', 'c'], fn() => file_put_contents("$configDir/autostart.json", '{"mode":"custom","sequence":["c","a"]}')), [null, ['c', 'a', 'b 5']]],
    ['custom mode: a file already in its sequence is not written again',
        $sync([], ['a', 'b'], null, "b\na", fn() => file_put_contents("$configDir/autostart.json", '{"mode":"custom","sequence":["b","a"]}')), [null, "b\na"]],
    ['custom mode: a renamed container starts in its old place with its wait, and the sequence is saved with its new name',
        $renamed(['a', 'old', 'z'], ['a' => $plain, 'new' => $was('old'), 'z' => $plain], ['a', 'new', 'z'], ['a', 'z', 'new 5']), [null, ['a', 'new 5', 'z'], ['a', 'new', 'z']]],
    ['custom mode: so does one renamed twice, one with an all-digit name, and two renamed together',
        [$renamed(['old', 'z'], ['new' => $was('old', 'mid'), 'z' => $plain], ['new', 'z'], ['z', 'new']), $renamed(['10', 'z'], ['11' => $was('10'), 'z' => $plain], ['11', 'z'], ['z', '11']),
            $renamed(['old', 'b', 'z'], ['new' => $was('old'), 'b2' => $was('b'), 'z' => $plain], ['b2', 'new', 'z'], ['z', 'b2', 'new'])],
        [[null, ['new', 'z'], ['new', 'z']], [null, ['11', 'z'], ['11', 'z']], [null, ['new', 'b2', 'z'], ['new', 'b2', 'z']]]],
    ['custom mode: a renamed container that does not autostart keeps its place for when it does',
        $renamed(['a', 'old', 'z'], ['a' => $plain, 'new' => $was('old'), 'z' => $plain], ['a', 'new', 'z'], ['z', 'a']), [null, ['a', 'z'], ['a', 'new', 'z']]],
    ['custom mode: the old name stays in the sequence for the container that has it now',
        $renamed(['old', 'z'], ['new' => $was('old'), 'old' => $plain, 'z' => $plain], ['new', 'old', 'z'], ['z', 'new', 'old']), [null, ['old', 'z', 'new'], ['old', 'z']]],
    ['custom mode: also when that one is gone since',
        $renamed(['old', 'z'], ['new' => $was('old'), 'old' => $plain + ['gone' => 1], 'z' => $plain], ['new', 'z'], ['z', 'new']), [null, ['z', 'new'], ['old', 'z']]],
    ['custom mode: an old name that a removed container had too goes to the one that runs',
        $renamed(['old', 'z'], ['b' => $was('old') + ['gone' => 1], 'new' => $was('old'), 'z' => $plain], ['new', 'z'], ['z', 'new']), [null, ['new', 'z'], ['new', 'z']]],
    ['custom mode: an old name that two running containers had is given to neither',
        $renamed(['old', 'z'], ['b' => $was('old'), 'c' => $was('old'), 'z' => $plain], ['b', 'c', 'z'], ['z', 'b', 'c']), [null, ['z', 'b', 'c'], ['old', 'z']]],
    ['custom mode: a new name that is in the sequence keeps the place it has there',
        $renamed(['old', 'z', 'new'], ['new' => $was('old'), 'z' => $plain], ['new', 'z'], ['new', 'z']), [null, ['z', 'new'], ['old', 'z', 'new']]],
    ['custom mode: a removed container, and one whose new name is not running now, stay in the sequence as they are',
        $renamed(['old', 'gone', 'z'], ['new' => $was('old') + ['gone' => 2], 'gone' => $plain + ['gone' => 1], 'z' => $plain], ['z'], ['z']), [null, ['z'], ['old', 'gone', 'z']]],
    ['custom mode: a list of seen containers that is damaged changes no name',
        $renamed(['old', 'z'], '{"new":', ['new', 'z'], ['z', 'new']), [null, ['z', 'new'], ['old', 'z']]],
    ['custom mode: Docker\'s list with a nameless container changes no name',
        $renamed(['old', 'z'], ['new' => $was('old'), 'z' => $plain], ['new', 'z', ''], ['z', 'new']), ["Docker's container list could not be read", ['z', 'new'], ['old', 'z']]],
    ['folder mode, which does not use the sequence, leaves it as saved',
        $renamed(['z', 'old'], ['new' => $was('old'), 'z' => $plain], ['new', 'z'], ['z', 'new'], null, 'folder'), [null, ['new', 'z'], ['z', 'old']]],
    ['the Autostart tab reads the custom sequence with a renamed container\'s new name, and the file stays as it was',
        $tabReads('custom', ['a', 'new', 'z']), ['200', ['a', 'new', 'z'], ['a', 'old', 'z']]],
    ['and as it is saved when Docker\'s list has a nameless container and when Docker gives none',
        [$tabReads('custom', ['a', 'new', '']), $tabReads('custom', [])], array_fill(0, 2, ['200', ['a', 'old', 'z'], ['a', 'old', 'z']])],
    ['a custom sequence kept in Folder or Off mode is read with the new name too',
        [$tabReads('folder', ['a', 'new', 'z'], ['fv3_autostart_version' => 2]), $tabReads('off', ['a', 'new', 'z'], ['fv3_autostart_version' => 2])],
        array_fill(0, 2, ['200', ['a', 'new', 'z'], ['a', 'old', 'z']])],
    ['a sequence that a version before this one saved in Folder or Off mode may be the autostart file\'s order: the tab reads none',
        [$tabReads('folder', ['a', 'new', 'z']), $tabReads('off', ['a', 'old', 'z'])], array_fill(0, 2, ['200', [], ['a', 'old', 'z']])],
    ['an Apply in Folder or Off mode keeps the custom sequence saved before it and answers with it, whatever it sends',
        [$tabSaves('folder', ['b', 'a'], ['mode' => 'custom', 'sequence' => ['a', 'b']]), $tabSaves('off', ['b', 'a'], ['fv3_autostart_version' => 2, 'mode' => 'folder', 'sequence' => ['a', 'b']])],
        [['200', ['a', 'b'], 'folder', ['a', 'b'], 2], ['200', ['a', 'b'], 'off', ['a', 'b'], 2]]],
    ['an Apply in Custom mode saves the sequence it sends',
        $tabSaves('custom', ['b', 'a'], ['fv3_autostart_version' => 2, 'mode' => 'folder', 'sequence' => ['a', 'b']]), ['200', ['b', 'a'], 'custom', ['b', 'a'], 2]],
    ['an Apply in Folder or Off mode saves no sequence over one from a version before this one, over no file, and over one that cannot be read',
        [$tabSaves('folder', ['b', 'a'], ['mode' => 'folder', 'sequence' => ['a', 'b']]), $tabSaves('off', ['b', 'a'], null), $tabSaves('folder', ['b', 'a'], '{')],
        [['200', [], 'folder', [], 2], ['200', [], 'off', [], 2], ['200', [], 'folder', [], 2]]],
    ['Import Everything with a backup from before a rename: the renamed container starts where the backup has it',
        $restoreSequence(), ['200', null, ['z', 'new 5', 'a'], ['fv3_autostart_version' => 2, 'mode' => 'custom', 'sequence' => ['z', 'new', 'a']]]],
    // New setups: no containers, no VMs, nothing set to autostart, nothing saved yet
    ['a fresh install with no containers: nothing is reported and no file is created',
        [$sync(null, [], null, null), file_exists("$configDir/docker.json"), file_exists("$configDir/order-docker.json"), file_exists("$fv3DockerManDir/userprefs.cfg")], [[null, null], false, false, false]],
    ['containers but nothing set to autostart: the autostart file is not created',
        $sync(null, ['b', 'a'], null, null), [null, null]],
    ['an empty autostart file stays empty',
        $sync([], ['b', 'a'], null, ''), [null, '']],
    ['no containers and a damaged folder config: still nothing to report',
        $sync([], [], null, ['b', 'a'], fn() => file_put_contents("$configDir/docker.json", '{')), [null, ['b', 'a']]],
    ['the Autostart tab\'s save: saved either way, with a warning when the order could not be applied',
        [$autostartSave('folder', '{'), $autostartSave('folder', '{}'), $autostartSave('off', '{')],
        [['success' => true, 'mode' => 'folder', 'sequence' => [], 'warning' => 'the folder config could not be read'],
         ['success' => true, 'mode' => 'folder', 'sequence' => []], ['success' => true, 'mode' => 'off', 'sequence' => []]]],
    ['folders saved but Docker has no containers: the file is left as it is',
        $sync(['f' => $folder('F', ['gone'], '^x')], [], $userprefs(['folder-f', 'gone']), ['gone 5']), [null, ['gone 5']]],
    ['an answer from Docker that is not a list: the file is left as it is, and it is reported',
        $sync([], null, null, ['b', 'a']), ["Docker's container list could not be read", ['b', 'a']]],
    ['custom mode with nothing set to autostart: no file is created',
        $sync([], ['a'], null, null, fn() => file_put_contents("$configDir/autostart.json", '{"mode":"custom","sequence":["a"]}')), [null, null]],
    ['custom mode with an empty autostart file and no saved sequence: the file stays empty',
        $sync([], ['a'], null, '', fn() => file_put_contents("$configDir/autostart.json", '{"mode":"custom"}')), [null, '']],
    ['the page\'s order list is empty with no containers, and with an answer that is not a list',
        [$listed([], null), $listed([], $userprefs(['folder-f', 'gone'])), $listed(null, null)], [[], [], []]],
    ['no folders and no containers work out to an empty order',
        [$order([], [], []), $order([], [], ['ghost']), fv3_reorder_autostart([], ['a']), fv3_reorder_autostart([], [])], [[], [], [], []]],
    ['VMs: no order to sync, and no order list when the VM service is not there',
        [syncContainerOrder('vm'), readUnraidOrder('vm')], [null, []]],
    ['sync_order.php answers 200 and success on a fresh install',
        (function () use ($post, $configDir, $fv3tAutostart) { $r = $post(['type' => 'docker'], [], null, null); return [$r['status'], $r['body'], file_exists("$configDir/docker.json")]; })(), ['200', ['success' => true], false]],
    ['sync_order.php answers 200 and success when the sync went through',
        $post(['type' => 'docker'], ['b', 'a'], null), ['swapped' => 1, 'status' => '200', 'body' => ['success' => true], 'file' => ['a', 'b']]],
    ['Import Everything restores either way, and says so when the start order could not then be updated',
        [$restore(null), $restore($cutOff)],
        [['200', true, ['docker.json'], null, true], ['200', true, ['docker.json'], "Unraid's saved Docker order (userprefs.cfg) could not be read", true]]],
    ['a FolderView Plus import does the same',
        [$foreign(null), $foreign($cutOff)], [['200', true, null, true], ['200', true, "Unraid's saved Docker order (userprefs.cfg) could not be read", true]]],
    ['sync_order.php answers 503 with the reason when a read the sync needs failed',
        [$post(['type' => 'docker'], ['a', 'b'], null, '{'), $post(['type' => 'docker'], ['a', 'b'], $cutOff), $post(['type' => 'docker'], ['a', ''], null)],
        [['swapped' => 1, 'status' => '503', 'body' => ['error' => 'the folder config could not be read'], 'file' => ['b', 'a']],
         ['swapped' => 1, 'status' => '503', 'body' => ['error' => "Unraid's saved Docker order (userprefs.cfg) could not be read"], 'file' => ['b', 'a']],
         ['swapped' => 1, 'status' => '503', 'body' => ['error' => "Docker's container list could not be read"], 'file' => ['b', 'a']]]],
];
if (!function_exists('posix_geteuid') || posix_geteuid() !== 0) {
    $cases[] = ['an autostart file that cannot be written is reported',
        $sync([], ['a', 'b'], null, ['b', 'a'], fn() => chmod($fv3tAutostart, 0444)), ['the autostart file could not be written', ['b', 'a']]];
    $cases[] = ['the Autostart tab\'s save: a wait edit that cannot be written is a warning, in Off mode too, ahead of the sync\'s own reason',
        [$autostartSave('off', '{}', ['a' => 30], true), $autostartSave('folder', '{}', ['a' => 30], true), $autostartSave('off', '{}', ['a' => 30]), file($fv3tAutostart, FILE_IGNORE_NEW_LINES)],
        [['success' => true, 'mode' => 'off', 'sequence' => [], 'warning' => 'the wait edits could not be written to the autostart file'],
         ['success' => true, 'mode' => 'folder', 'sequence' => [], 'warning' => 'the wait edits could not be written to the autostart file; the autostart file could not be written'],
         ['success' => true, 'mode' => 'off', 'sequence' => []], ['b', 'a 30']]];
    $cases[] = ['userprefs.cfg: a failed write is reported, and the autostart file is still put in order',
        (function () use ($sync, $folder, $userprefs, $fv3DockerManDir) {
            try { return $sync(['f' => $folder('F', ['x'])], ['a', 'b', 'x'], $userprefs(['b', 'folder-f', 'a', 'x']), ['a', 'x', 'b'], fn() => chmod($fv3DockerManDir, 0555)); }
            finally { chmod($fv3DockerManDir, 0755); }
        })(), ["Unraid's saved Docker order (userprefs.cfg) could not be updated", ['b', 'x', 'a']]];
    $cases[] = ['userprefs.cfg and the autostart file both not written: both are reported',
        (function () use ($sync, $folder, $userprefs, $fv3DockerManDir, $fv3tAutostart) {
            try { return $sync(['f' => $folder('F', ['x'])], ['a', 'b', 'x'], $userprefs(['b', 'folder-f', 'a', 'x']), ['a', 'x', 'b'], function () use ($fv3DockerManDir, $fv3tAutostart) { chmod($fv3DockerManDir, 0555); chmod($fv3tAutostart, 0444); }); }
            finally { chmod($fv3DockerManDir, 0755); }
        })(), ["Unraid's saved Docker order (userprefs.cfg) could not be updated; the autostart file could not be written", ['a', 'x', 'b']]];
    $broken = function (callable $break) use ($renamed, $was, $plain, $configDir): array {
        try { return $renamed(['old', 'z'], ['new' => $was('old'), 'z' => $plain], ['new', 'z'], ['z', 'new'], $break); }
        finally { chmod($configDir, 0755); @unlink("$configDir/autostart.json"); @unlink("$configDir/known-docker.json"); @unlink("$configDir/autostart.json.lock"); }
    };
    $cases[] = ['custom mode: new names that cannot be saved are reported, and the start order is right all the same',
        [$broken(fn() => chmod($configDir, 0555)), $broken(function () use ($configDir) { touch("$configDir/autostart.json.lock"); chmod($configDir, 0555); }),
            $broken(function () use ($configDir, $fv3tAutostart) { chmod($configDir, 0555); chmod($fv3tAutostart, 0444); })],
        [["the new name of a renamed container could not be saved in autostart.json", ['new', 'z'], ['old', 'z']],
            ["the new name of a renamed container could not be saved in autostart.json", ['new', 'z'], ['old', 'z']],
            ["the new name of a renamed container could not be saved in autostart.json; the autostart file could not be written", ['z', 'new'], ['old', 'z']]]];
    $cases[] = ['custom mode reports it too',
        $sync([], ['a', 'b'], null, ['b', 'a'], function () use ($configDir, $fv3tAutostart) { file_put_contents("$configDir/autostart.json", '{"mode":"custom","sequence":["a","b"]}'); chmod($fv3tAutostart, 0444); }), ['the autostart file could not be written', ['b', 'a']]];
}
// No saved order: names sort as the Docker page sorts them in the browser (fv3_name_cmp, held to the browser by name_order_test.js)
$cases[] = ['no saved order: the page order sorts names as the browser does, punctuation first, then numbers, then letters',
    $order(['p' => $folder('_Pinned'), 'a' => $folder('Apps'), 'b' => $folder('[Box]'), 'n' => $folder('2 Two')], ['zed', '-cli'], []), ['folder-p', '-cli', 'folder-b', 'folder-n', 'folder-a', 'zed']];

// Imports keep the order in the file: with no saved Docker order the import creates one, the new folders first in the file's order,
// the rest as the page draws it (A-Z); a saved order gets the new folders on top, the rest as it was. Each through the shipped endpoint
$savedNow = fn(): ?string => is_file("$fv3DockerManDir/userprefs.cfg") ? file_get_contents("$fv3DockerManDir/userprefs.cfg") : null;
$placeholderNames = function (array $prefs) use ($configDir): array {
    $map = json_decode((string)file_get_contents("$configDir/docker.json"), true);
    return array_map(fn($e) => str_starts_with($e, 'folder-') ? ($map[substr($e, 7)]['name'] ?? $e) : $e, $prefs);
};
$plusBundle = file_get_contents(dirname(__DIR__) . '/fixtures/folderview-plus/backup-docker.json');
$plusOrder = array_column(fv3_convert_foreign_bundle(json_decode($plusBundle, true), 'docker')['folders']['docker'], 'name');
$importPlus = function (?string $cfg) use ($setPrefs, $configDir, $endpoint, $plusBundle, $savedNow): array {
    $setPrefs($cfg);
    file_put_contents("$configDir/docker.json", '{}');
    @unlink("$configDir/order-docker.json");
    $r = $endpoint('import_foreign.php', 'POST', ['bundle' => $plusBundle, 'type' => 'docker', 'action' => 'apply'], ['fv3tNames' => ['zed', 'alpha']]);
    return [$r['status'], $r['body']['success'] ?? null, $r['body']['order_warning'] ?? null, $r['body']['placed'] ?? 'not sent', $savedNow()];
};
[$st, $ok, $warn, $placed, $created] = $importPlus(null);
$createdPrefs = fv3_docker_prefs();
$cases[] = ['FolderView Plus import, no saved order: one is created, its folders first in its order, then the containers A-Z',
    [$st, $ok, $warn, $placed, $placeholderNames($createdPrefs)], ['200', true, null, 'not sent', array_merge($plusOrder, ['alpha', 'zed'])]];
$cases[] = ['FolderView Plus import, no saved order: the page draws its folders from the created order in its order',
    array_values(array_filter($placeholderNames($order(json_decode(file_get_contents("$configDir/docker.json"), true), ['zed', 'alpha'], $createdPrefs)), fn($n) => !in_array($n, ['zed', 'alpha'], true))),
    $plusOrder];
$cases[] = ['FolderView Plus import, no saved order: FV3 keeps its own copy of the created order',
    json_decode((string)@file_get_contents("$configDir/order-docker.json"), true)['entries'] ?? null, $createdPrefs];
$keep = $userprefs(['alpha', 'zed']);
$plusKept = array_slice($importPlus($keep), 1, 3);
$cases[] = ['FolderView Plus import, a saved order: its folders go on top in its order, the saved entries after them as they were, and FV3 keeps a copy',
    [$plusKept, $placeholderNames(fv3_docker_prefs()), json_decode((string)@file_get_contents("$configDir/order-docker.json"), true)['entries'] ?? null],
    [[true, null, 'not sent'], array_merge($plusOrder, ['alpha', 'zed']), fv3_docker_prefs()]];

$restoreOrder = function (?string $cfg, bool $dockerOff = false) use ($setPrefs, $configDir, $endpoint, $folder, $savedNow): array {
    $setPrefs($cfg);
    @unlink("$configDir/order-docker.json");
    $bundle = json_encode(['fv3_export_version' => 1, 'docker' => ['x1' => $folder('One', ['a']), 'x2' => $folder('Two')],
        'order_docker' => ['fv3_order_version' => 1, 'entries' => ['b', 'folder-x2', 'a', 'folder-x1']]]);
    $r = $endpoint('import_all.php', 'POST', ['bundle' => $bundle], ['fv3tNames' => ['a', 'b', 'c'], 'fv3tOff' => $dockerOff]);
    return [$r['status'], $r['body']['success'] ?? null, $r['body']['order_warning'] ?? null, $savedNow()];
};
$cases[] = ['restore with its order copy, no saved order: one is created from the copy, then the rest as the page draws it',
    $restoreOrder(null), ['200', true, null, $userprefs(['b', 'folder-x2', 'a', 'folder-x1', 'c'])]];
$cases[] = ['restore with its order copy, a saved order: it is left exactly as it was', $restoreOrder($keep), ['200', true, null, $keep]];
$cases[] = ['restore with its order copy, a saved order and Docker stopped: left as it was, and no order warning (there was nothing to create)',
    $restoreOrder($keep, true), ['200', true, null, $keep]];
// A regex folder's members as the copy lists them (web10 before web2), not A-Z; a container the copy does not name follows Docker's list
$setPrefs(null);
$r = $endpoint('import_all.php', 'POST', ['bundle' => json_encode(['fv3_export_version' => 1, 'docker' => ['r' => $folder('Web', [], '^web')],
    'order_docker' => ['fv3_order_version' => 1, 'entries' => ['web10', 'web2', 'folder-r']]])], ['fv3tNames' => ['web2', 'web3', 'web10']]);
$cases[] = ['restore with its order copy and a regex folder, no saved order: its members keep the copy\'s order, the one it does not name after them',
    [$r['body']['order_warning'] ?? null, $savedNow()], [null, $userprefs(['web10', 'web2', 'web3', 'folder-r'])]];
// userprefs.cfg changes while Docker is read: cut off (unreadable) is said; an order Unraid saved is kept
foreach (["0=\"a\"\n1=\"b" => "Unraid's saved Docker order (userprefs.cfg) could not be read", "0=\"b\"\n1=\"a\"\n" => null] as $meanwhile => $want) {
    $setPrefs(null);
    $r = $endpoint('import_all.php', 'POST', ['bundle' => json_encode(['fv3_export_version' => 1, 'docker' => ['x1' => $folder('One', ['a'])],
        'order_docker' => ['fv3_order_version' => 1, 'entries' => ['a', 'folder-x1']]])], ['fv3tNames' => ['a', 'b'], 'fv3tWriteDuringRead' => ["$fv3DockerManDir/userprefs.cfg", $meanwhile]]);
    $cases[] = ['restore, no saved order, and userprefs.cfg written while Docker is read (' . ($want ? 'cut off' : 'a whole order') . '): ' . ($want ? 'said' : 'quiet') . ', and the file is left as written',
        [$r['body']['order_warning'] ?? null, $savedNow()], [$want, $meanwhile]];
}

// FV3's own folder import: the new folders (ids, in the file's order) after they are saved
$importOrder = function (?string $cfg, $ids, ?array $names, string $foldersJson = '') use ($setPrefs, $configDir, $endpoint, $folder, $savedNow): array {
    $setPrefs($cfg);
    @unlink("$configDir/order-docker.json");
    @unlink("$configDir/docker.json");
    $json = $foldersJson !== '' ? $foldersJson : json_encode(['old' => $folder('Old', ['a']), 'n1' => $folder('New one', ['b']), 'n2' => $folder('New two')]);
    if ($json !== 'none') file_put_contents("$configDir/docker.json", $json);
    // $names null: Docker stopped
    $r = $endpoint('import_order.php', 'POST', ['ids' => is_string($ids) ? $ids : json_encode($ids)], ['fv3tNames' => $names ?? [], 'fv3tOff' => $names === null]);
    return [$r['status'], $r['body']['success'] ?? $r['body']['error'] ?? null, $r['body']['order_warning'] ?? null, $r['body']['warning'] ?? null, $savedNow()];
};
$cases[] = ['folder import, no saved order: the new folders first in the file\'s order, each after its members, then the rest A-Z',
    $importOrder(null, ['n2', 'n1'], ['a', 'b', 'c']), ['200', true, null, null, $userprefs(['folder-n2', 'b', 'folder-n1', 'c', 'a', 'folder-old'])]];
$cases[] = ['folder import, a saved order: the new folders go on top in the file\'s order with their members, the saved entries after them as they were',
    $importOrder($keep, ['n2', 'n1'], ['a', 'b', 'c']), ['200', true, null, null, $userprefs(['folder-n2', 'folder-n1', 'b', 'alpha', 'zed'])]];
$cases[] = ['folder import, a saved order that already places one of them: that one keeps its place with its member, an id with no folder is not written',
    $importOrder($userprefs(['alpha', 'folder-n1', 'zed']), ['n2', 'n1', 'ghost'], ['a', 'b', 'c']), ['200', true, null, null, $userprefs(['folder-n2', 'alpha', 'folder-n1', 'b', 'zed'])]];
$cases[] = ['folder import, a saved order holding a list line: said, and left as it was',
    $importOrder("0=\"a\"\n1[]=\"b\"\n", ['n1'], ['a', 'b']), ['200', true, "Unraid's saved Docker order (userprefs.cfg) could not be read", "Unraid's saved Docker order (userprefs.cfg) could not be read", "0=\"a\"\n1[]=\"b\"\n"]];
$cases[] = ['folder import, a saved order and a folder config that will not parse: said, and the order left as it was',
    $importOrder($keep, ['n1'], ['a', 'b'], '{'), ['200', true, 'the folder config could not be read', 'the folder config could not be read', $keep]];
$cases[] = ['folder import, a saved order that will not parse: said, and left as it was',
    $importOrder($cutOff, ['n1'], ['a', 'b']), ['200', true, "Unraid's saved Docker order (userprefs.cfg) could not be read", "Unraid's saved Docker order (userprefs.cfg) could not be read", $cutOff]];
$cases[] = ['folder import, a saved order and Docker stopped: placed all the same (Docker is not needed for it), quiet, and the answer is still JSON',
    $importOrder($keep, ['n1'], null), ['200', true, null, null, $userprefs(['folder-n1', 'alpha', 'zed'])]];
$cases[] = ['folder import, no saved order and Docker stopped: said, and nothing written',
    $importOrder(null, ['n1'], null), ['200', true, 'Docker is not running or lists no containers', null, null]];
$cases[] = ['folder import, no saved order and a container with no name in Docker\'s list: said, and nothing written',
    $importOrder(null, ['n1'], ['a', '']), ['200', true, "Docker's container list could not be read", "Docker's container list could not be read", null]];
$cases[] = ['folder import, ids that are not a list of folder ids: refused, nothing written',
    [$importOrder(null, '{"a":"n1"}', ['a'])[0], $importOrder(null, ['../x'], ['a'])[0], $importOrder(null, 'nope', ['a'])[0], $savedNow()], ['400', '400', '400', null]];
// Nothing installed: no containers, no folders, no saved order
$cases[] = ['folder import, Docker running with no containers: said, nothing written', $importOrder(null, ['n1'], []), ['200', true, 'Docker is not running or lists no containers', null, null]];
$cases[] = ['folder import, no folder config and no new folders: quiet, nothing written', $importOrder(null, [], ['a'], 'none'), ['200', true, null, null, null]];
@unlink("$configDir/order-docker.json");
file_put_contents("$configDir/docker.json", '{}');
foreach (['import_order.php', 'import_foreign.php', 'import_all.php'] as $copy) @unlink("$fv3tTmp/$copy");

$failed = 0;
foreach ($cases as [$label, $got, $want]) {
    if ($got !== $want) { $failed++; echo "FAIL $label: got " . json_encode($got) . ', want ' . json_encode($want) . "\n"; }
}
$setPrefs(null);
array_map('unlink', ["$fv3tTmp/docroot/webGui/include/Helpers.php", "$fv3tTmp/docroot/plugins/dynamix.docker.manager/include/DockerClient.php",
    "$configDir/docker.json", "$fv3DockerManDir/dockerMan.cfg", $fv3tAutostart, "$fv3tTmp/sync_order.php", "$fv3tTmp/read_membership.php"]);
echo count($cases) . " cases, $failed failed\n";
exit($failed ? 1 : 0);
