<?php
// FV3 through the Unraid webGUI fake_unraid.sh serves: Unraid's lists, FV3's reads, its folder/settings/order writes through
// Unraid's CSRF check, its pages in 4 themes. A warning from FV3's files fails; 7.0/7.1 log .page inline PHP without its name.
if (!is_file('/.dockerenv') || !is_file('/var/run/fv3-fake-unraid')) { fwrite(STDERR, "Run pages_test.sh: this needs the container fake_unraid.sh set up\n"); exit(2); }
$version = $argv[1] ?? '?';
$failures = [];
$checks = 0;
function check(bool $ok, string $what): void { global $failures, $checks; $checks++; if (!$ok) $failures[] = $what; }

// One request to the fake Unraid: [status, body, lower-cased response headers]; a POST carries Unraid's token unless told not to
function req(string $method, string $path, array $fields = [], ?string $token = 'compat-test-token'): array {
    $headers = [];
    $ch = curl_init("http://127.0.0.1$path");
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 60, CURLOPT_CUSTOMREQUEST => $method,
        CURLOPT_HEADERFUNCTION => function ($ch, $line) use (&$headers) {
            if (str_contains($line, ':')) { [$k, $v] = explode(':', $line, 2); $headers[strtolower(trim($k))] = trim($v); }
            return strlen($line);
        }]);
    if ($method === 'POST') curl_setopt($ch, CURLOPT_POSTFIELDS, http_build_query($fields + ($token === null ? [] : ['csrf_token' => $token])));
    $body = curl_exec($ch);
    $status = curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    return [$status, (string)$body, $headers];
}

// What one .page file put on the page: Unraid opens each file's part, in the head and again in the body, with a comment naming
// it; a part ends at the next one, at </head> or at the footer
function fv3t_page_part(string $html, string $file): string {
    preg_match_all('/<!--\s*#+\s*(\S+\.page)\s*#+\s*-->/', $html, $marks, PREG_OFFSET_CAPTURE);
    preg_match_all('#</head>|id="footer"#', $html, $ends, PREG_OFFSET_CAPTURE);
    $bounds = array_merge(array_column($marks[0], 1), array_column($ends[0], 1), [strlen($html)]);
    sort($bounds);
    $part = '';
    foreach ($marks[0] as $i => [$mark, $at]) {
        if ($marks[1][$i][0] !== $file) continue;
        $from = $at + strlen($mark);
        $to = current(array_filter($bounds, fn($b) => $b >= $from));
        $part .= substr($html, $from, $to - $from);
    }
    return $part;
}

function get_json(string $path, ?int &$status = null) {
    [$status, $body] = req('GET', "/plugins/folder.view3/server/$path");
    return json_decode($body, true);
}

require __DIR__ . '/fake_logs.php';
$flash = FV3T_FLASH;
$media = 'MediaAbCdEfGhIjKlMnO';
$tools = 'ToolsPqRsTuVwXyZaBcD';
$lab = 'LabFoldAbCdEfGhIjKlM';
$containers = ['app-a', 'app-b', 'app-d', 'tool-c'];
$vms = ['Debian 12', 'Home Assistant', 'Windows 11'];
$fixture = json_decode(file_get_contents(__DIR__ . '/fixtures/docker.json'), true);
$shortId = fn(string $name) => substr($fixture['inspect'][$name]['Id'], 0, 12);
$sorted = function (array $a): array { sort($a); return $a; };
// The saved setup fake_unraid.sh writes, as FV3 stores a folder
$folder = fn(string $name, array $members, string $regex = '') => ['name' => $name, 'icon' => '', 'regex' => $regex, 'containers' => $members, 'settings' => ['preview' => 1], 'actions' => []];
$mediaFolder = $folder('Media', ['app-a']);
$toolsFolder = $folder('Tools', [], '^tool-');
$labFolder = $folder('Lab', ['Debian 12']);
// read.php adds the fields every reader dereferences (fv3_normalize_folders), without writing them
$read = fn(array $f) => $f + ['regexMatch' => 'name', 'regexIgnoreCase' => false, 'hidden_preview' => []];

// FV3's saved folders and settings and Unraid's orders, as fake_unraid.sh wrote them: FV3's reads, its pages and each write below
// leave them exactly so, bar what the write is meant to change; $leaves checks all six after the reads, the pages and each write
$dockerPrefs = '/boot/config/plugins/dockerMan/userprefs.cfg';
$vmPrefs = '/boot/config/plugins/dynamix.vm.manager/userprefs.cfg';
$autostartFile = '/var/lib/docker/unraid-autostart';
$saved = fn(string $type) => is_file("$flash/$type.json") ? json_decode(file_get_contents("$flash/$type.json"), true) ?? 'not JSON' : 'absent';
$state = fn() => ['docker' => $saved('docker'), 'vm' => $saved('vm'), 'settings' => $saved('settings'), 'Docker order' => (string)@file_get_contents($dockerPrefs),
    'VM order' => (string)@file_get_contents($vmPrefs), 'autostart' => (string)@file_get_contents($autostartFile)];
$seeded = ['docker' => [$media => $mediaFolder, $tools => $toolsFolder], 'vm' => [$lab => $labFolder], 'settings' => 'absent',
    'Docker order' => "0=\"folder-$media\"\n1=\"app-a\"\n2=\"app-b\"\n3=\"folder-$tools\"\n4=\"tool-c\"\n5=\"app-d\"\n",
    'VM order' => "0=\"folder-$lab\"\n1=\"Debian 12\"\n2=\"Home Assistant\"\n3=\"Windows 11\"\n", 'autostart' => "app-a\napp-d 10\n"];
$leaves = function (string $step, array $changed = []) use ($seeded, $state): void {
    static $want = null;
    $want = array_replace($want ?? $seeded, $changed);
    foreach ($state() as $what => $now) check($now === $want[$what], "$step left $what as " . json_encode($now));
};

// Unraid's own lists, which FV3's pages fold into folders
[$status, $body] = req('GET', '/plugins/dynamix.docker.manager/include/DockerContainers.php');
check($status === 200 && substr_count($body, "<tr class='sortable'>") === 4, "Docker list: status $status, " . substr_count($body, "<tr class='sortable'>") . ' container rows, not 4');
foreach ($containers as $ct) check(str_contains($body, $ct), "Docker list has no row for $ct");
$savedIcon = '/state/plugins/dynamix.docker.manager/images/app-a-icon.png';
check(str_contains($body, "<img src='$savedIcon?"), "Docker list does not show app-a with the copy Unraid saved of its icon");
[$status, $body] = req('GET', '/plugins/dynamix.vm.manager/include/VMMachines.php');
check($status === 200 && preg_match_all("/<tr parent-id='\d+' class='sortable'>/", $body) === 3, "VM list: status $status, not 3 VM rows");
foreach ($vms as $vm) check(str_contains($body, $vm), "VM list has no row for $vm");
[$status, $body] = req('POST', '/webGui/include/DashboardApps.php', ['docker' => 1, 'vms' => 1, 'vmusage' => 'N']);
foreach (array_merge($containers, $vms) as $name) check($status === 200 && str_contains($body, $name), "Dashboard tiles: status $status, no tile for $name");

// FV3's reads; the Docker and VM ones answer from what Unraid's own code got from the fakes
$info = get_json('read_info.php?type=docker', $status);
check($status === 200 && is_array($info) && $sorted(array_keys($info)) === $containers, "read_info docker: status $status, containers " . json_encode(is_array($info) ? array_keys($info) : $info));
if (is_array($info) && $sorted(array_keys($info)) === $containers) {
    $seen = array_map(fn($c) => [$c['info']['State']['Autostart'], $c['info']['State']['Running'], $c['info']['State']['WebUi'], $c['info']['template']['path'] ?? null, $c['shortId']], $info);
    ksort($seen);
    // [IP] is ipaddr() on 7.0 (network.ini's address); from 7.1 DockerUtil::host() needs a LAN port, which a container with no network lacks
    $webui = version_compare($version, '7.1', '<') ? 'http://192.0.2.10:18080/' : 'http://:18080/';
    check($seen === [
        'app-a' => [true, true, $webui, '/boot/config/plugins/dockerMan/templates-user/my-app-a.xml', $shortId('app-a')],
        'app-b' => [false, true, '', null, $shortId('app-b')],
        'app-d' => [true, true, '', null, $shortId('app-d')],
        'tool-c' => [false, false, '', null, $shortId('tool-c')],
    ], 'read_info docker: autostart, running, WebUI, template or short id wrong: ' . json_encode($seen));
    $origins = array_map(fn($c) => $c['origin'] ?? null, $info);
    ksort($origins);
    // As Unraid writes an image out in full: `app` and `app:latest` are one
    check($origins === ['app-a' => ['image' => 'library/alpine:3.20'], 'app-b' => ['image' => 'library/alpine:3.20-release-candidate'], 'app-d' => ['image' => 'library/alpine:3.20'],
        'tool-c' => ['image' => 'library/alpine:3.20']], 'read_info docker: what each container is known by after a rename: ' . json_encode($origins));
    // The copy Unraid saved of an icon: app-a's alone, also with no row for it in Unraid's cache, as after an update, and with
    // only the kept copy, as after a restart
    $savedIcons = function (string $step, string $appA): void {
        $got = array_map(fn($c) => $c['info']['SavedIcon'] ?? null, get_json('read_info.php?type=docker'));
        ksort($got);
        check($got === ['app-a' => $appA, 'app-b' => '', 'app-d' => '', 'tool-c' => ''], "read_info docker, $step: saved icons " . json_encode($got));
    };
    $savedIcons('as Unraid saved them', $savedIcon);
    [$shown, $kept, $cache] = ["/usr/local/emhttp$savedIcon", '/var/lib/docker/unraid/images/app-a-icon.png', '/usr/local/emhttp/state/plugins/dynamix.docker.manager/docker.json'];
    $row = file_get_contents($cache);
    file_put_contents($cache, json_encode(array_diff_key(json_decode($row, true), ['app-a' => 1])));
    $savedIcons("no row for app-a in Unraid's cache", $savedIcon);
    file_put_contents($cache, $row);
    rename($shown, '/tmp/shown.png');
    $savedIcons("only app-a's kept copy", $savedIcon);
    rename($kept, '/tmp/kept.png');
    $savedIcons("both of app-a's copies gone", '');
    rename('/tmp/shown.png', $shown);
    $savedIcons("only app-a's shown copy", $savedIcon);
    rename('/tmp/kept.png', $kept);
    // The actions FV3 leaves to Unraid's handler. tool-c is on br0 with its own --stop-timeout; the others are plain
    $dockerCfg = (string)file_get_contents('/boot/config/docker.cfg');
    $unraidOnly = function (string $step, array $plain, array $toolC): void {
        $got = array_map(fn($c) => $c['info']['State']['UnraidActions'] ?? null, get_json('read_info.php?type=docker'));
        ksort($got);
        check($got === ['app-a' => $plain, 'app-b' => $plain, 'app-d' => $plain, 'tool-c' => $toolC], "read_info docker, $step: actions left to Unraid " . json_encode($got));
    };
    $unraidOnly("Unraid's own Docker settings", [], ['restart']);
    file_put_contents('/boot/config/docker.cfg', preg_replace('/^DOCKER_TIMEOUT=.*\n/m', '', $dockerCfg) . "DOCKER_TIMEOUT=\"30\"\n");
    @mkdir('/etc/wireguard');
    file_put_contents('/etc/wireguard/wg0.cfg', "Network:0=\"10.253.0.0/24\"\n");
    $unraidOnly('Docker Stop Timeout 30 and a WireGuard network', ['stop'], ['start', 'stop', 'restart']);
    file_put_contents('/boot/config/docker.cfg', $dockerCfg);
    unlink('/etc/wireguard/wg0.cfg');
}
$info = get_json('read_info.php?type=vm', $status);
check($status === 200 && is_array($info) && $sorted(array_keys($info)) === $vms, "read_info vm: status $status, VMs " . json_encode(is_array($info) ? array_keys($info) : $info));
if (is_array($info) && $sorted(array_keys($info)) === $vms) {
    $seen = array_map(fn($v) => [$v['state'], $v['autostart'], $v['icon'], $v['vnc_port']], $info);
    check($seen === [
        'Debian 12' => ['running', 1, '/plugins/dynamix.vm.manager/templates/images/debian.png', '5700'],
        'Windows 11' => ['shutoff', false, '/plugins/dynamix.vm.manager/templates/images/windows11.png', ''],
        'Home Assistant' => ['paused', 1, '/plugins/dynamix.vm.manager/templates/images/linux.png', '5701'],
    ], 'read_info vm: state, autostart, icon or VNC port wrong: ' . json_encode($seen));
    check($info['Debian 12']['description'] === 'Debian 12 lab server', 'read_info vm: description lost');
}
check(get_json('read_unraid_order.php?type=docker', $status) === ['app-a', 'app-b', 'tool-c', 'app-d'] && $status === 200, 'read_unraid_order docker: not the saved order');
check(get_json('read_unraid_order.php?type=vm', $status) === ['Debian 12', 'Home Assistant', 'Windows 11'] && $status === 200, 'read_unraid_order vm: not the saved order');
$membership = get_json('read_membership.php?type=docker', $status);
check($status === 200 && ($membership['membership'] ?? null) === ['app-a' => 'Media', 'app-b' => 'Media', 'tool-c' => 'Tools'],
    "read_membership: status $status, " . json_encode($membership));
[$status, $body] = req('GET', '/plugins/folder.view3/server/docker_load.php');
$load = explode("\n", trim($body));
sort($load);
$want = array_map(fn($n) => $shortId($n) . ';0.50%;12.5MiB / 7.7GiB', ['app-a', 'app-b', 'app-d']);
sort($want);
check($status === 200 && $load === $want, "docker_load: status $status, " . json_encode($load));
$image = array_key_first($fixture['image_inspect']);
$env = get_json('read_image_env.php?image=' . urlencode($image), $status);
check($status === 200 && $env === ['env' => ['PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin']], "read_image_env: status $status, " . json_encode($env));
$folders = get_json('read.php?type=docker', $status);
check($status === 200 && $folders === [$media => $read($mediaFolder), $tools => $read($toolsFolder)], 'read docker: ' . json_encode($folders));
$folders = get_json('read.php?type=vm', $status);
check($status === 200 && $folders === [$lab => $read($labFolder)], 'read vm: ' . json_encode($folders));
$autostart = get_json('read_autostart.php', $status);
check($status === 200 && ($autostart['autostart'] ?? null) === [['name' => 'app-a', 'wait' => 0], ['name' => 'app-d', 'wait' => 10]], 'read_autostart: ' . json_encode($autostart));
// Unraid's saved orders, and no FV3 settings, themes, styles or organizer folders yet; re-encoded, so {} and [] stay apart
$exact = [
    'read_order.php?type=docker' => json_encode(["folder-$media", 'app-a', 'app-b', "folder-$tools", 'tool-c', 'app-d']),
    'read_order.php?type=vm' => json_encode(["folder-$lab", 'Debian 12', 'Home Assistant', 'Windows 11']),
    'read_settings.php' => '{}', 'list_themes.php' => '[]', 'read_css_config.php' => '{}', 'read_organizer_registry.php' => '{"folders":[]}',
];
foreach ($exact as $path => $want) {
    [$status, $body] = req('GET', "/plugins/folder.view3/server/$path");
    check($status === 200 && json_encode(json_decode($body)) === $want, "$path: status $status, " . substr($body, 0, 200));
}
// All 48 of the CSS tool's defaults, two of them by value
$defaults = get_json('read_css_defaults.php', $status);
check($status === 200 && is_array($defaults) && count($defaults) === 48 && ($defaults['folder-view3-graph-cpu'] ?? null) === '#2b8da3'
    && ($defaults['fv3-folder-name-min-width'] ?? null) === '220px', "read_css_defaults: status $status, " . substr(json_encode($defaults), 0, 200));
// The backup: the seeded folders and nothing else of FV3's yet, stamped with this Unraid, this FV3 and the time
$export = get_json('export_all.php', $status);
$stamp = strtotime((string)($export['exported'] ?? ''));
unset($export['exported']);
check($status === 200 && $export === ['fv3_export_version' => 1, 'plugin_version' => '2099.01.01', 'unraid_version' => $version,
    'docker' => [$media => $mediaFolder, $tools => $toolsFolder], 'vm' => [$lab => $labFolder], 'settings' => [], 'autostart' => [],
    'css_config' => [], 'custom_styles' => [], 'order_docker' => [], 'order_vm' => []], "export_all: status $status, " . json_encode($export));
check($stamp !== false && abs($stamp - time()) < 300, 'export_all: not stamped with the time');
// FV3's debug panel shows the error log's last 200 lines; what those lines may hold is checked with the logs below
$raw = trim((string)@file_get_contents("$flash/error.log"));
$log = get_json('read_error_log.php', $status);
check($status === 200 && $log === ['log' => implode("\n", array_slice($raw === '' ? [] : explode("\n", $raw), -200))], "read_error_log: status $status, not the log's tail");
// Unraid's settings for the debug file: the asked keys as this fake has them, nothing else of dynamix.cfg, docker.cfg or domain.cfg
$unraid = get_json('read_unraid_settings.php', $status);
$keys = array_keys($unraid['display'] ?? []);
sort($keys);
check($status === 200 && ($unraid['version'] ?? null) === $version && $keys === ['font', 'locale', 'resize', 'rtl', 'tabs', 'theme', 'width']
    && $unraid['display']['resize'] === '0' && $unraid['docker'] === ['DOCKER_ENABLED' => 'yes', 'DOCKER_READMORE' => 'yes'] && $unraid['vm'] === ['SERVICE' => 'enable'],
    "read_unraid_settings: status $status, " . json_encode($unraid));
rename('/boot/config/domain.cfg', '/boot/config/domain.cfg.away');
$unraid = get_json('read_unraid_settings.php', $status);
rename('/boot/config/domain.cfg.away', '/boot/config/domain.cfg');
check($status === 200 && $unraid['version'] === $version && $unraid['docker']['DOCKER_ENABLED'] === 'yes' && array_key_exists('vm', $unraid) && $unraid['vm'] === null,
    "read_unraid_settings with no domain.cfg: status $status, " . json_encode($unraid));
[$status, $body] = req('GET', '/plugins/folder.view3/server/version.php');
check($status === 200 && $body === '2099.01.01', "version: status $status, $body");
// Logical CPUs, as this container's /proc/cpuinfo lists them
$cpus = count(preg_grep('/^processor\s*:/', file('/proc/cpuinfo')));
[$status, $body] = req('GET', '/plugins/folder.view3/server/cpu.php');
check($status === 200 && trim($body) === (string)$cpus, "cpu: status $status, $body, not $cpus");
$leaves("FV3's reads");

// FV3's pages in every theme: rendered whole, Unraid's lists that FV3's scripts fold present, FV3's own part present, and every
// file that part links served by this Unraid
$pages = [
    'Docker' => ['folder.view3.Docker.page', ['/plugins/folder.view3/scripts/docker.js', '/plugins/folder.view3/styles/docker.css'], ['docker_list', 'loadlist()']],
    'VMs' => ['folder.view3.VMs.page', ['/plugins/folder.view3/scripts/vm.js', '/plugins/folder.view3/styles/vm.css'], ['kvm_table', 'kvm_list', 'loadlist()']],
    'Dashboard' => ['folder.view3.Dashboard.page', ['/plugins/folder.view3/scripts/dashboard.js', '/plugins/folder.view3/styles/dashboard.css'], ['docker_view', 'vm_view', 'loadlist()']],
    'Settings/FolderView3' => ['FolderView3.page', ['/plugins/folder.view3/scripts/folderview3.js', '/plugins/folder.view3/styles/folderview3.css'], []],
    "Folder?type=docker&id=$media" => ['Folder.page', ['/plugins/folder.view3/scripts/folder.js', '/plugins/folder.view3/styles/folder.css'], []],
];
$served = [];
@mkdir('/boot/config/plugins/dynamix', 0777, true);
foreach (['black', 'white', 'azure', 'gray'] as $theme) {
    file_put_contents('/boot/config/plugins/dynamix/dynamix.cfg', "[display]\ntheme=\"$theme\"\n");
    foreach ($pages as $page => [$file, $needs, $unraid]) {
        [$status, $html] = req('GET', "/$page");
        $where = "$page ($theme)";
        check($status === 200 && str_contains($html, '</html>'), "$where: status $status, page cut short");
        // An element id, or a function FV3's script wraps when written as name()
        foreach ($unraid as $hook) {
            $found = str_ends_with($hook, '()') ? preg_match('/function\s+' . substr($hook, 0, -2) . '\s*\(/', $html) : preg_match("/id=[\"']{$hook}[\"']/", $html);
            check($found === 1, "$where: Unraid's page has no $hook for FV3's script");
        }
        check(!preg_match('#Error evaluating content in plugins\\\\?/folder\.view3#', $html), "$where: Unraid caught an error in FV3's page");
        $part = fv3t_page_part($html, "plugins/folder.view3/$file");
        if ($part === '') {
            check(false, "$where: no part from $file");
            continue;
        }
        check(!str_contains($part, '{"error":"Internal error"}'), "$where: FV3's error answer inside the page");
        check(preg_match("#/webGui/styles/(?:themes/|default-)$theme\.css#", $html) === 1, "$where: Unraid's $theme stylesheet missing, so the theme was not applied");
        preg_match_all('#(?:src|href)="(/[^"?]+\.(?:js|css))(?:\?[^"]*)?"#', $part, $links);
        foreach ($needs as $need) check(in_array($need, $links[1], true), "$where: does not load $need");
        foreach (array_unique($links[1]) as $link) {
            $served[$link] ??= req('GET', $link)[0];
            check($served[$link] === 200, "$where: links $link, which this Unraid answers {$served[$link]}");
        }
    }
}
@unlink('/boot/config/plugins/dynamix/dynamix.cfg');
$leaves("FV3's pages");

// Unraid shows its own generic icon when it finds no file for the one the .page or the .plg names. Its page titles look in icons/ alone
$pluginIcon = '/plugins/folder.view3/icons/folder.view3.png';
@mkdir('/var/log/plugins', 0777, true);
symlink(getcwd() . '/folder.view3.plg', '/var/log/plugins/folder.view3.plg');
foreach (['Settings page' => '/Settings', "FV3's page title" => '/Settings/FolderView3', 'plugins list' => '/plugins/dynamix.plugin.manager/include/ShowPlugins.php?init=1'] as $where => $page)
    check(preg_match("#<img src=['\"]" . preg_quote($pluginIcon) . "['\"]#", req('GET', $page)[1]) === 1, "$where: FV3 is not shown with its own icon");
unlink('/var/log/plugins/folder.view3.plg');
[$status, $body] = req('GET', $pluginIcon);
check($status === 200 && str_starts_with($body, "\x89PNG"), "FV3's icon: status $status, not a PNG");

// Writes go through Unraid's CSRF check: a create without the right token saves nothing and FV3 never answers
$create = ['type' => 'docker', 'content' => json_encode($folder('New', ['app-d']))];
foreach (['missing' => null, 'wrong' => 'not-the-token'] as $case => $token) {
    [$status, $body, $headers] = req('POST', '/plugins/folder.view3/server/create.php', $create, $token);
    check(!isset($headers['x-fv3-answer']), "create with the token $case: answered by FV3 (status $status)");
    $leaves("create with the token $case");
}
[$status, $body, $headers] = req('POST', '/plugins/folder.view3/server/create.php', $create);
$new = (string)(json_decode($body, true)['id'] ?? '');
check($status === 200 && isset($headers['x-fv3-answer']) && $new !== '', "create: status $status, $body");
$leaves('create', ['docker' => [$media => $mediaFolder, $tools => $toolsFolder, $new => $folder('New', ['app-d'])]]);
[$status] = req('POST', '/plugins/folder.view3/server/update.php', ['type' => 'docker', 'id' => $media, 'content' => json_encode($folder('Media 2', ['app-a']))]);
check($status === 200, "update: status $status");
$leaves('update', ['docker' => [$media => $folder('Media 2', ['app-a']), $tools => $toolsFolder, $new => $folder('New', ['app-d'])]]);
[$status] = req('POST', '/plugins/folder.view3/server/update.php', ['type' => 'vm', 'id' => $lab, 'content' => json_encode($folder('Lab 2', ['Debian 12']))]);
check($status === 200, "update vm: status $status");
$leaves('update vm', ['vm' => [$lab => $folder('Lab 2', ['Debian 12'])]]);
[$status] = req('POST', '/plugins/folder.view3/server/delete.php', ['type' => 'docker', 'id' => $new]);
check($status === 200, "delete: status $status");
$leaves('delete', ['docker' => [$media => $folder('Media 2', ['app-a']), $tools => $toolsFolder]]);
// After Unraid's Remove, FV3 asks this Unraid's Docker and libvirt clients. The first of each is still there, the second is gone:
// a container with a name that starts app-a's id, and a VM by its UUID
$held = fn(string $name, string $identity, array $ids): array => $folder($name, array_keys($ids)) + ['hidden_preview' => array_keys($ids), $identity => $ids];
$debian = '803bd917-84b0-490f-ba3c-5e21b4cd6f07';
$wasVm = '11111111-2222-4333-8444-555555555555';
foreach ([['docker', $media, 'containerImages', [$shortId('app-a') => 'img/gone', 'app-a' => 'img/a'], 'app-a', $shortId('app-a'), [$tools => $toolsFolder]],
          ['vm', $lab, 'containerIds', ['Gone VM' => $wasVm, 'Debian 12' => $debian], $debian, $wasVm, []]] as [$type, $id, $identity, $ids, $there, $gone, $rest]) {
    [$status] = req('POST', '/plugins/folder.view3/server/update.php', ['type' => $type, 'id' => $id, 'content' => json_encode($held('Held', $identity, $ids))]);
    check($status === 200, "update $type with a member that is gone: status $status");
    $leaves("update $type with a member that is gone", [$type => [$id => $held('Held', $identity, $ids)] + $rest]);
    $asks = function (string $removed, array $left, string $what) use ($type, $id, $held, $identity, $rest, $leaves) {
        [$status, $body, $headers] = req('POST', '/plugins/folder.view3/server/remove_member.php', ['type' => $type, 'removed' => $removed]);
        check($status === 200 && isset($headers['x-fv3-answer']), "remove_member for $what: status $status, $body");
        $leaves("remove_member for $what", [$type => [$id => $held('Held', $identity, $left)] + $rest]);
    };
    $asks($there, $ids, "a $type member that is still there");
    if ($type === 'vm') {
        touch('/var/run/fv3-libvirt-lost');
        $asks($gone, $ids, 'a VM while libvirt cannot be asked');
        unlink('/var/run/fv3-libvirt-lost');
    }
    $asks($gone, array_slice($ids, 1, null, true), "a $type member that is gone");
}
[$status] = req('POST', '/plugins/folder.view3/server/update_settings.php', ['key' => 'dashboard_docker_layout', 'value' => 'classic']);
check($status === 200, "update_settings: status $status");
$leaves('update_settings', ['settings' => ['dashboard_docker_layout' => 'classic']]);
// Autostart out of the saved order: the sync puts it back in folder order with app-d's wait kept, and changes nothing else
file_put_contents($autostartFile, "app-d 10\napp-a\n");
[$status, $body] = req('POST', '/plugins/folder.view3/server/sync_order.php', ['type' => 'docker']);
check($status === 200 && json_decode($body) !== null, "sync_order: status $status, $body");
$leaves('sync_order', ['autostart' => "app-a\napp-d 10\n"]);

// What the runs left in the logs
foreach (fv3_fake_log_checks() as [$ok, $what]) check($ok, $what);

if ($failures) {
    echo "FAILED [Unraid $version]: " . count($failures) . " of $checks checks\n- " . implode("\n- ", $failures) . "\n";
    exit(1);
}
echo "Unraid $version: Unraid's lists, FV3's reads and writes, and its pages in 4 themes passed ($checks checks)\n";
