<?php
// php .github/scripts/foreign_import_test.php [corpus-dir] — FolderView Plus backup import, against backups its own code wrote
$fv3tRepo = dirname(__DIR__, 2);
$fv3tCorpus = $argv[1] ?? dirname(__DIR__) . '/fixtures/folderview-plus';
$fv3tTmp = realpath(sys_get_temp_dir()) . '/fv3-foreign-test-' . bin2hex(random_bytes(4));

// lib.php requires these two Unraid host files at load time
foreach (['webGui/include/Helpers.php' => '<?php', 'plugins/dynamix.docker.manager/include/DockerClient.php' => '<?php class DockerUpdate {} class DockerClient { public function getDockerContainers() { if (!empty($GLOBALS["fv3tDockerOff"])) { $this->getDockerJSON("/containers/json?all=1"); return []; } return $GLOBALS["fv3tDockerContainers"]; } public function getDockerJSON($path) { if (!empty($GLOBALS["fv3tDockerOff"])) { echo "Couldn\\x27t create socket: [2] No such file or directory"; return []; } return $GLOBALS["fv3tDockerJSON"]; } }'] as $rel => $src) {
    @mkdir(dirname("$fv3tTmp/docroot/$rel"), 0777, true);
    file_put_contents("$fv3tTmp/docroot/$rel", $src);
}
$_SERVER['DOCUMENT_ROOT'] = "$fv3tTmp/docroot";
// libvirt stub: lib.php loads libvirt_helpers.php if present, and vmUp()/vmDown() drive its answers
@mkdir("$fv3tTmp/docroot/plugins/dynamix.vm.manager/include", 0777, true);
// get_domains() mirrors Unraid's `return $tmp ?: $this->_set_last_error();`, so an empty list comes back false
file_put_contents("$fv3tTmp/docroot/plugins/dynamix.vm.manager/include/libvirt_helpers.php", '<?php class Libvirt { public function connect() { return $GLOBALS["fv3tVmUp"]; } public function get_domains() { $t = $GLOBALS["fv3tVmUp"] ? $GLOBALS["fv3tVmNames"] : false; return $t ?: false; } public function get_domain_count() { return $GLOBALS["fv3tVmUp"] ? ["total" => count($GLOBALS["fv3tVmNames"]), "active" => 0, "inactive" => count($GLOBALS["fv3tVmNames"])] : false; } }');
function vmUp(array $names = []): void { $GLOBALS['fv3tVmUp'] = true; $GLOBALS['fv3tVmNames'] = $names; unset($GLOBALS['lv']); }
function vmDown(): void { $GLOBALS['fv3tVmUp'] = false; unset($GLOBALS['lv']); }
vmUp(['vm-one', 'vm-two', 'vm-lab']);
// Drives the DockerClient stub above: dockerUp() for a healthy read, dockerDown() for an outage
function dockerUp(array $names = [], array $labels = []): void {
    $GLOBALS['fv3tDockerOff'] = false;
    $GLOBALS['fv3tDockerContainers'] = array_map(static fn($n) => ['Name' => $n], $names);
    $GLOBALS['fv3tDockerJSON'] = array_map(static fn($n) => ['Names' => ['/' . $n], 'Labels' => isset($labels[$n]) ? ['folder.view3' => $labels[$n]] : []], $names);
}
// Unraid's getDockerJSON() returns [] when it cannot open the socket, so an outage looks like no containers
function dockerDown(): void { $GLOBALS['fv3tDockerContainers'] = []; $GLOBALS['fv3tDockerJSON'] = []; $GLOBALS['fv3tDockerOff'] = true; }
dockerUp(['app-alpha', 'app-beta', 'app-gamma', 'app-delta', 'dup', 'x']);
require "$fv3tRepo/src/folder.view3/usr/local/emhttp/plugins/folder.view3/server/lib.php";
$configDir = "$fv3tTmp/config";
mkdir($configDir);
$fv3DockerManDir = "$fv3tTmp/dockerMan";
mkdir($fv3DockerManDir);
// lib.php's own handlers answer JSON and exit 0 — a crash here must fail the run instead
set_error_handler(function (int $severity, string $message, string $file, int $line): bool {
    if (!(error_reporting() & $severity) || ($severity & (E_DEPRECATED | E_USER_DEPRECATED))) return false;
    throw new ErrorException($message, 0, $severity, $file, $line);
});
set_exception_handler(function (Throwable $e): void {
    echo 'FAIL uncaught ' . get_class($e) . ': ' . $e->getMessage() . ' at ' . basename($e->getFile()) . ':' . $e->getLine() . "\n";
    exit(1);
});

$fv3tFailed = 0;
function check(string $label, bool $ok, $detail = null): void {
    global $fv3tFailed;
    if ($ok) { echo "ok   $label\n"; return; }
    $fv3tFailed++;
    echo "FAIL $label" . ($detail === null ? '' : ' — ' . json_encode($detail, JSON_UNESCAPED_SLASHES)) . "\n";
}
function corpus(string $name): array {
    global $fv3tCorpus;
    return json_decode(file_get_contents("$fv3tCorpus/$name"), true, 512, JSON_THROW_ON_ERROR);
}
function byName(array $folders): array {
    $out = [];
    foreach ($folders as $f) $out[$f['name']] = $f;
    return $out;
}
function settingsOf(array $folder): array { return (array)$folder['settings']; }
function resetConfig(array $files = []): void {
    global $configDir;
    array_map('unlink', glob("$configDir/*.json"));
    foreach ($files as $name => $content) file_put_contents("$configDir/$name", $content);
}

$names = array_map('basename', glob("$fv3tCorpus/*.json"));
check('corpus has all five shapes', count(array_intersect($names, ['export-full-docker.json', 'export-single-docker.json', 'backup-docker.json', 'environment.json', 'rollback.json'])) === 5, $names);
$allowedKeys = ['name', 'icon', 'regex', 'containers', 'hidden_preview', 'actions', 'settings', 'containerImages', 'containerIds'];
$rules = fv3_foreign_setting_rules();
foreach ($names as $name) {
    $r = fv3_convert_foreign_bundle(corpus($name), null);
    check("$name converts", !isset($r['error']), $r['error'] ?? null);
    foreach ($r['folders'] ?? [] as $type => $folders) {
        foreach ($folders as $f) {
            check("$name $type '{$f['name']}' has only folder.view3 keys", !array_diff(array_keys($f), $allowedKeys), array_keys($f));
            check("$name $type '{$f['name']}' has only folder.view3 settings", !array_diff_key(settingsOf($f), $rules), array_keys(settingsOf($f)));
        }
    }
}

// Docker: nested folders collapse into their top-level ancestor
$r = fv3_convert_foreign_bundle(corpus('backup-docker.json'), 'docker');
$d = byName($r['folders']['docker']);
$rep = $r['report']['types']['docker'];
check('three top-level docker folders', array_keys($d) === ['Media', 'Tools', '<img src=x onerror=alert(1)>'], array_keys($d));
check('children and grandchildren merge into the root', $d['Media']['containers'] === ['app-alpha', 'app-beta', 'app-gamma', 'app-delta'], $d['Media']['containers']);
check('merged child count', $rep['merged_children'] === 2, $rep['merged_children']);
check('the report names the folders merged into each top-level folder', array_column($r['report']['types']['docker']['folders'], 'merged', 'name') === ['Media' => ['Media Extras', 'Media Deep'], 'Tools' => [], '<img src=x onerror=alert(1)>' => []], array_column($r['report']['types']['docker']['folders'], 'merged', 'name'));
check('hidden previews union across the group', $d['Media']['hidden_preview'] === ['app-beta', 'app-gamma'], $d['Media']['hidden_preview']);
check('a hidden regex member that is not an explicit member is kept', $d['Tools']['hidden_preview'] === ['tool-one', 'tool-three'], $d['Tools']['hidden_preview']);
check('member identities become containerImages', (array)$d['Media']['containerImages'] === ['app-alpha' => 'example/alpha:latest', 'app-beta' => 'example/beta:1.2'], $d['Media']['containerImages']);
check('a member in two imported folders stays with the first', $d['Tools']['containers'] === ['tool-one'] && $rep['members_kept_elsewhere'] === 1, [$d['Tools']['containers'], $rep['members_kept_elsewhere']]);
check('root actions survive', array_column($d['Media']['actions'], 'name') === ['Restart all', 'Notify'], $d['Media']['actions']);
check('child actions are counted, not merged', $rep['child_actions'] === 1, $rep['child_actions']);
check('overflow string maps to the folder.view3 int', settingsOf($d['Media'])['preview_overflow'] === 2 && settingsOf($d['Tools'])['preview_overflow'] === 1);
check('valid settings carry over', settingsOf($d['Media'])['preview_border_color'] === '#ff8800' && settingsOf($d['Media'])['folder_webui_url'] === 'http://app-alpha.local:8080/');
check('http icon kept', $d['Tools']['icon'] === 'https://example.invalid/icon.png');
check('regex kept', $d['Tools']['regex'] === '^tool-');

// Hostile folder: every unsafe value is dropped
$h = $d['<img src=x onerror=alert(1)>'];
check('javascript: icon dropped', $h['icon'] === '' && $rep['dropped_icons'] === 1);
check('javascript: webui url dropped', !isset(settingsOf($h)['folder_webui_url']), settingsOf($h));
check('non-int preview and out-of-range graph time dropped', !isset(settingsOf($h)['preview']) && !isset(settingsOf($h)['context_graph_time']), settingsOf($h));
check('__proto__ setting dropped', !array_key_exists('__proto__', settingsOf($h)));
check('traversal script and foreign-member action dropped', $h['actions'] === [] && $rep['dropped_actions'] === 2, $h['actions']);

// VM
$v = byName(fv3_convert_foreign_bundle(corpus('export-full-vm.json'), 'vm')['folders']['vm']);
check('vm child merges into parent', array_keys($v) === ['Virtual Machines'] && $v['Virtual Machines']['containers'] === ['vm-one', 'vm-two', 'vm-lab'], $v);
check('vm uuids become containerIds', (array)$v['Virtual Machines']['containerIds'] === ['vm-one' => '11111111-2222-3333-4444-555555555555', 'vm-lab' => '66666666-7777-8888-9999-000000000000']);

// Whole-environment shapes
foreach (['environment.json', 'rollback.json'] as $name) {
    $r = fv3_convert_foreign_bundle(corpus($name), null);
    check("$name yields both types", isset($r['folders']['docker'], $r['folders']['vm']));
    check("$name reports prefs and themes skipped", !array_diff(['prefs', 'themes'], $r['report']['skipped_sections']), $r['report']['skipped_sections']);
    $only = fv3_convert_foreign_bundle(corpus($name), 'docker');
    check("$name via the Docker button takes docker only", array_keys($only['folders']) === ['docker'] && in_array('vm', $only['report']['skipped_sections'], true));
}
check('single export yields one folder', count(fv3_convert_foreign_bundle(corpus('export-single-docker.json'), 'docker')['folders']['docker']) === 1);

// Folder order: FolderView Plus's display order, from its sort prefs when the file carries them (#178)
$plus = [
    'f1' => ['name' => 'Delta', 'containers' => ['d1'], 'createdAt' => '2026-01-03T00:00:00Z', 'updatedAt' => '2026-02-01T00:00:00Z'],
    'f2' => ['name' => 'alpha', 'containers' => ['a1'], 'createdAt' => '2026-01-01T00:00:00Z', 'updatedAt' => '2026-02-04T00:00:00Z'],
    'f3' => ['name' => 'Charlie', 'containers' => ['c1'], 'createdAt' => '2026-01-04T00:00:00Z', 'updatedAt' => '2026-02-02T00:00:00Z'],
    'kid' => ['name' => 'Kid', 'containers' => ['k1'], 'parentId' => 'f3', 'createdAt' => '2026-01-05T00:00:00Z'],
    'f4' => ['name' => 'Bravo', 'containers' => ['b1'], 'createdAt' => '2026-01-02T00:00:00Z', 'updatedAt' => '2026-02-03T00:00:00Z'],
];
$backupOf = static fn($prefs) => ['schemaVersion' => 1, 'type' => 'docker', 'mode' => 'full', 'reason' => 'manual', 'folders' => $plus, 'prefs' => $prefs];
$namesOf = static fn(array $raw) => array_column(fv3_convert_foreign_bundle($raw, 'docker')['folders']['docker'] ?? [], 'name');
$fileOrder = ['Delta', 'alpha', 'Charlie', 'Bravo'];
check('an export with no prefs keeps the file order', $namesOf(['schemaVersion' => 1, 'type' => 'docker', 'mode' => 'full', 'folders' => $plus]) === $fileOrder);
$sameSecond = static fn(string $mode) => $namesOf(['schemaVersion' => 1, 'type' => 'docker', 'mode' => 'full', 'prefs' => ['sortMode' => $mode], 'folders' => [
    'e' => ['name' => 'Early', 'containers' => [], 'createdAt' => '2026-01-01T00:00:00.100Z', 'updatedAt' => '2026-01-01T00:00:00.100Z'],
    'l' => ['name' => 'Late', 'containers' => [], 'createdAt' => '2026-01-01T00:00:00.900Z', 'updatedAt' => '2026-01-01T00:00:00.900Z']]]);
check('two folders made in the same second sort by their milliseconds, as Date.parse gives them to FolderView Plus',
    [$sameSecond('created_newest'), $sameSecond('updated_newest'), $sameSecond('created_oldest')] === [['Late', 'Early'], ['Late', 'Early'], ['Early', 'Late']],
    [$sameSecond('created_newest'), $sameSecond('updated_newest'), $sameSecond('created_oldest')]);
foreach ([
    'created (the default)' => [['sortMode' => 'created'], $fileOrder],
    'A-Z, case-insensitive' => [['sortMode' => 'alpha'], ['alpha', 'Bravo', 'Charlie', 'Delta']],
    'Z-A' => [['sortMode' => 'name_desc'], ['Delta', 'Charlie', 'Bravo', 'alpha']],
    'created newest first' => [['sortMode' => 'created_newest'], ['Charlie', 'Delta', 'Bravo', 'alpha']],
    'created oldest first' => [['sortMode' => 'created_oldest'], ['alpha', 'Bravo', 'Delta', 'Charlie']],
    'updated newest first' => [['sortMode' => 'updated_newest'], ['alpha', 'Bravo', 'Charlie', 'Delta']],
    'manual, unknown ids skipped, the rest after in file order' => [['sortMode' => 'manual', 'manualOrder' => ['f4', 'gone', 'f2']], ['Bravo', 'alpha', 'Delta', 'Charlie']],
    'pinned first in pin order, a pinned nested folder lifting its top-level folder' => [['sortMode' => 'alpha', 'pinnedFolderIds' => ['f1', 'kid']], ['Delta', 'Charlie', 'alpha', 'Bravo']],
    'an unknown sort mode' => [['sortMode' => 'random'], $fileOrder],
    'prefs that are not a map' => ['alpha', $fileOrder],
] as $label => [$prefs, $want]) {
    check("backup order, $label", $namesOf($backupOf($prefs)) === $want, $namesOf($backupOf($prefs)));
}
$undated = $backupOf(['sortMode' => 'created_newest']);
unset($undated['folders']['f1']['createdAt'], $undated['folders']['f4']['createdAt']);
check('a date sort puts undated folders last, in file order', $namesOf($undated) === ['Charlie', 'alpha', 'Delta', 'Bravo'], $namesOf($undated));
$envOrdered =['kind' => 'environment_snapshot', 'schemaVersion' => 1, 'types' => ['docker' => ['folders' => $plus, 'prefs' => ['sortMode' => 'alpha']], 'vm' => ['folders' => $plus, 'prefs' => ['sortMode' => 'name_desc']]]];
$envR = fv3_convert_foreign_bundle($envOrdered, null)['folders'];
check('an environment snapshot sorts each type by its own prefs', array_column($envR['docker'], 'name') === ['alpha', 'Bravo', 'Charlie', 'Delta'] && array_column($envR['vm'], 'name') === ['Delta', 'Charlie', 'Bravo', 'alpha'], array_map(static fn($f) => array_column($f, 'name'), $envR));
$noPrefs = $envOrdered;
unset($noPrefs['types']['docker']['prefs']);
$noPrefs['types']['vm']['prefs'] = 'alpha';
check('a snapshot without prefs keeps the file order and does not mention prefs', array_column(fv3_convert_foreign_bundle($noPrefs, 'docker')['folders']['docker'], 'name') === $fileOrder
    && !in_array('prefs', fv3_convert_foreign_bundle($noPrefs, null)['report']['skipped_sections'], true));
$digits = ['schemaVersion' => 1, 'type' => 'docker', 'mode' => 'full', 'reason' => 'manual', 'prefs' => ['sortMode' => 'manual', 'manualOrder' => ['20', '0', '10'], 'pinnedFolderIds' => ['0']], 'folders' => [
    '10' => ['name' => 'Ten', 'containers' => []], '0' => ['name' => 'Zero', 'containers' => []], '20' => ['name' => 'Twenty', 'containers' => []],
]];
// FolderView Plus shows its result through Object.keys too: all-digit ids first, ascending, whatever the sort or the pins
check('all-digit ids, id 0 among them: ascending whatever the manual order and pins, as FolderView Plus shows them', $namesOf($digits) === ['Zero', 'Ten', 'Twenty'], $namesOf($digits));
$named = static fn(array $names, string $mode) => $namesOf(['schemaVersion' => 1, 'type' => 'docker', 'mode' => 'full', 'reason' => 'manual', 'prefs' => ['sortMode' => $mode],
    'folders' => array_combine(array_map(static fn($i) => "k$i", array_keys($names)), array_map(static fn($n) => ['name' => $n, 'containers' => []], $names))]);
check('A-Z: names starting with punctuation come before letters, in the browser\'s order', $named(['Apps', '_Downloads', 'zebra', '[Media]', '~Misc', '-Tools', 'Alpha 10', 'alpha 9'], 'alpha')
    === ['_Downloads', '-Tools', '[Media]', '~Misc', 'alpha 9', 'Alpha 10', 'Apps', 'zebra'], $named(['Apps', '_Downloads', 'zebra', '[Media]', '~Misc', '-Tools', 'Alpha 10', 'alpha 9'], 'alpha'));
check('Z-A: a name starting with _ comes last', $named(['Apps', '_Downloads', 'Media'], 'name_desc') === ['Media', 'Apps', '_Downloads'], $named(['Apps', '_Downloads', 'Media'], 'name_desc'));
$mixedIds = $namesOf(['schemaVersion' => 1, 'type' => 'docker', 'mode' => 'full', 'reason' => 'manual', 'prefs' => ['sortMode' => 'alpha'], 'folders' => ['a' => ['name' => 'Alpha', 'containers' => []], '5' => ['name' => 'Zulu', 'containers' => []]]]);
check('an all-digit id comes before other ids even under A-Z, as FolderView Plus shows it', $mixedIds === ['Zulu', 'Alpha'], $mixedIds);
$envVmPrefs = ['kind' => 'environment_snapshot', 'schemaVersion' => 1, 'types' => ['docker' => ['folders' => ['a' => ['name' => 'A', 'containers' => []]]],
    'vm' => ['folders' => ['v' => ['name' => 'V', 'containers' => []]], 'prefs' => ['sortMode' => 'alpha']]]];
check('Docker folders from a snapshot whose Docker part has no prefs: the preview does not say their folder order is used',
    !in_array('prefs', fv3_convert_foreign_bundle($envVmPrefs, 'docker')['report']['skipped_sections'], true), fv3_convert_foreign_bundle($envVmPrefs, 'docker')['report']['skipped_sections']);
check('VM folders from the same snapshot, whose VM part has prefs: it does', in_array('prefs', fv3_convert_foreign_bundle($envVmPrefs, 'vm')['report']['skipped_sections'], true));
// FolderView Plus starts from the browser's Object.keys: all-digit ids first, ascending, then the rest in file order
$keyOrder = ['schemaVersion' => 1, 'type' => 'docker', 'mode' => 'full', 'reason' => 'manual', 'prefs' => ['sortMode' => 'created'], 'folders' => [
    'b' => ['name' => 'Bee', 'containers' => []], '10' => ['name' => 'Ten', 'containers' => []], '0' => ['name' => 'Zero', 'containers' => []], 'a' => ['name' => 'Ay', 'containers' => []],
]];
check('no dates: the browser key order, all-digit ids first and ascending', $namesOf($keyOrder) === ['Zero', 'Ten', 'Bee', 'Ay'], $namesOf($keyOrder));
check('a backup whose prefs are not a map does not say their folder order is used, from either import button',
    !in_array('prefs', fv3_convert_foreign_bundle($backupOf('alpha'), 'docker')['report']['skipped_sections'], true)
    && !in_array('prefs', fv3_convert_foreign_bundle($backupOf('alpha'), null)['report']['skipped_sections'], true));
check('a backup with prefs says only their folder order is used', in_array('prefs', fv3_convert_foreign_bundle($backupOf(['sortMode' => 'alpha']), 'docker')['report']['skipped_sections'], true));
$branch = ['schemaVersion' => 1, 'type' => 'docker', 'mode' => 'branch', 'branchRootId' => 'kid', 'folders' => [
    'kid' => $plus['kid'], 'grandkid' => ['name' => 'Grandkid', 'containers' => ['g1'], 'parentId' => 'kid'],
]];
$br = fv3_convert_foreign_bundle($branch, 'docker');
check('a branch export of a nested folder imports as one folder with its own nested folders merged, its parent outside the file not reported broken',
    ($br['report']['source'] ?? null) === 'branch' && array_column($br['folders']['docker'] ?? [], 'containers', 'name') === ['Kid' => ['k1', 'g1']] && $br['report']['types']['docker']['broken_parents'] === 0, $br);
$branch['folders']['grandkid']['parentId'] = 'elsewhere';
check('a branch export still reports a nested folder whose parent is missing', fv3_convert_foreign_bundle($branch, 'docker')['report']['types']['docker']['broken_parents'] === 1);

// What the Docker page shows after the import: real write, the real placement import_foreign.php runs, real page order
$names = ['k-ct', 'd1', 'a1', 'c1', 'k1', 'b1', 'loose'];
$pageFolders = static function (array $prefs) use (&$configDir, $names): array {
    $map = json_decode(file_get_contents("$configDir/docker.json"), true);
    $rows = fv3_page_order(fv3_compute_folder_membership($map, $names, [], $prefs), $names, $prefs);
    return array_values(array_map(static fn($p) => $map[substr($p, 7)]['name'], array_filter($rows, static fn($p) => str_starts_with($p, 'folder-'))));
};
foreach ([['sortMode' => 'created'], ['sortMode' => 'alpha']] as $prefs) {
    resetConfig(['docker.json' => json_encode(['keep' => ['name' => 'Existing', 'containers' => ['k-ct']]])]);
    file_put_contents("$fv3DockerManDir/userprefs.cfg", "0=\"folder-keep\"\n1=\"k-ct\"\n2=\"loose\"\n");
    $r = importForeignBundle(json_encode($backupOf($prefs)), 'docker', true);
    check("import with sort {$prefs['sortMode']} applies and its folders are placed", !empty($r['success']) && fv3_place_imported_docker_folders($r['placed']['docker'] ?? []) === null);
    $want = $namesOf($backupOf($prefs));
    $saved = fv3_docker_prefs();
    check("the page shows the imported folders on top in FolderView Plus's order ({$prefs['sortMode']}), the saved folder in its place",
        $pageFolders($saved) === array_merge($want, ['Existing']) && array_slice($saved, -3) === ['folder-keep', 'k-ct', 'loose'], [$pageFolders($saved), $saved]);
}
check('with no userprefs.cfg the page shows every folder A-Z', $pageFolders([]) === ['alpha', 'Bravo', 'Charlie', 'Delta', 'Existing'], $pageFolders([]));

// FolderView Plus's own icon files go when it is uninstalled, so they are left out and counted on their own
foreach (['/plugins/folderview.plus/images/icons/folder-cloud.svg', '/plugins/folderview.plus/images/custom/my%20icon.png?v=1730000000',
          '/plugins/folderview.plus/images/third-party-icons/Icons/plex.svg', 'http://tower.local/plugins/folderview.plus/images/folder-icon.png',
          '/plugins/FolderView.Plus/images/icons/folder-media.svg', '/plugins//folderview.plus/images/custom/a.png', '/plugins/./folderview.plus/images/icons/x.svg',
          '/plugins/other/../folderview.plus/images/icons/x.svg', '/plugins/folderview%2Eplus/images/icons/x.svg', '/plugins\\folderview.plus\\images\\x.svg'] as $plusIcon) {
    $ir = fv3_convert_foreign_bundle(['schemaVersion' => 1, 'type' => 'docker', 'mode' => 'full', 'folders' => ['a' => ['name' => 'A', 'containers' => [], 'icon' => $plusIcon]]], 'docker');
    check("FolderView Plus icon left out: $plusIcon", $ir['folders']['docker'][0]['icon'] === '' && $ir['report']['types']['docker']['plus_icons'] === 1 && $ir['report']['types']['docker']['dropped_icons'] === 0, $ir['report']['types']['docker']);
}
foreach (['/plugins/dynamix.docker.manager/images/question.png', '/mnt/user/appdata/icons/folderview.plus.png', '/mnt/plugins/folderview.plus/x.png',
          'https://raw.githubusercontent.com/x/repo/main/src/folderview.plus/usr/local/emhttp/plugins/folderview.plus/images/icons/media.svg'] as $okIcon) {
    $ir = fv3_convert_foreign_bundle(['schemaVersion' => 1, 'type' => 'docker', 'mode' => 'full', 'folders' => ['a' => ['name' => 'A', 'containers' => [], 'icon' => $okIcon]]], 'docker');
    check("other local icon kept: $okIcon", $ir['folders']['docker'][0]['icon'] === $okIcon && $ir['report']['types']['docker']['plus_icons'] === 0);
}

// An empty colour is FolderView Plus's "not set": not stored and not reported as left out
$colours = fv3_convert_foreign_bundle(['schemaVersion' => 1, 'type' => 'docker', 'mode' => 'full', 'folders' => ['a' => ['name' => 'A', 'containers' => [],
    'settings' => ['preview_vertical_bars_color' => '', 'preview_border_color' => '#112233', 'preview_row_separator_color' => 'red', 'preview_update_color' => '#445566', 'preview_update_folder_color' => '']]]], 'docker');
check('an empty colour is left out without a count; a bad one is still counted', settingsOf($colours['folders']['docker'][0]) === ['preview_border_color' => '#112233', 'preview_update_color' => '#445566'] && $colours['report']['types']['docker']['dropped_settings'] === 1, [settingsOf($colours['folders']['docker'][0]), $colours['report']['types']['docker']['dropped_settings']]);

// Fails closed on anything it does not know
$full = corpus('export-full-docker.json');
$cases = [
    'newer schema' => [array_merge($full, ['schemaVersion' => 2]), null, 'newer-version'],
    'string schema' => [array_merge($full, ['schemaVersion' => '1']), null, 'no-version'],
    'newer rollback schema' => [array_merge(corpus('rollback.json'), ['rollbackSchemaVersion' => 2]), null, 'newer-version'],
    'unknown kind' => [array_merge(corpus('environment.json'), ['kind' => 'something_else']), null, 'unsupported'],
    'rules export' => [array_merge($full, ['mode' => 'rules']), null, 'unsupported'],
    'missing type' => [array_diff_key($full, ['type' => 1]), null, 'no-type'],
    'docker file on the VM button' => [$full, 'vm', 'no-vm-folders'],
    'native folder.view3 export' => [['abc' => ['name' => 'x', 'containers' => []]], null, 'not-foreign'],
    'folder.view3 bundle' => [['fv3_export_version' => 1, 'docker' => []], null, 'not-foreign'],
];
foreach ($cases as $label => [$raw, $type, $want]) {
    $got = fv3_convert_foreign_bundle($raw, $type)['error'] ?? null;
    check("rejects: $label", $got === $want, $got);
}

// Broken nesting
$loop = ['schemaVersion' => 1, 'type' => 'docker', 'mode' => 'full', 'folders' => [
    'a' => ['name' => 'A', 'containers' => ['x'], 'parentId' => 'b'],
    'b' => ['name' => 'B', 'containers' => ['y'], 'parentId' => 'a'],
    'c' => ['name' => 'C', 'containers' => ['z'], 'parentId' => 'd'],
    'd' => ['name' => 'D', 'containers' => ['w'], 'parentId' => 'gone'],
]];
$r = fv3_convert_foreign_bundle($loop, 'docker');
$l = byName($r['folders']['docker']);
check('a parent loop leaves each folder standalone', isset($l['A'], $l['B']));
check('a chain to a missing parent collapses into its last valid folder', !isset($l['C']) && $l['D']['containers'] === ['w', 'z'], array_keys($l));
check('broken parents counted', $r['report']['types']['docker']['broken_parents'] === 3, $r['report']['types']['docker']['broken_parents']);

$numeric = ['schemaVersion' => 1, 'type' => 'docker', 'mode' => 'full', 'folders' => [
    '100' => ['name' => 'Top', 'containers' => ['p'], 'parentId' => ''],
    '200' => ['name' => 'Kid', 'containers' => ['q'], 'parentId' => '100'],
]];
$n = byName(fv3_convert_foreign_bundle($numeric, 'docker')['folders']['docker']);
check('all-digit folder ids nest like any other', array_keys($n) === ['Top'] && $n['Top']['containers'] === ['p', 'q'], $n);

// Actions
$act = static fn(array $a) => fv3_foreign_action(array_merge(['name' => 'n', 'type' => 1, 'script_icon' => 'bolt', 'script' => 'ok', 'script_args' => ''], $a), ['m']);
check('plain script accepted', $act([]) !== null);
foreach (['..' => ['script' => '..'], 'slash' => ['script' => 'a/b'], 'newline args' => ['script_args' => "a\nb"], 'quote icon' => ['script_icon' => 'x" onclick="y'], 'string type' => ['type' => '1']] as $label => $bad) {
    check("action rejected: $label", $act($bad) === null);
}
check('script args with & # % ? are kept as they are', ($act(['script_args' => 'a&b=c +%41#frag?q'])['script_args'] ?? null) === 'a&b=c +%41#frag?q');

check('action text above U+00FF kept', ($act(['name' => '重启'])['name'] ?? null) === '重启' && $act(['name' => 'Restart — all']) !== null && $act(['script_args' => 'é']) !== null);
$vmAct = fv3_foreign_action(['name' => 'n', 'type' => 0, 'script_icon' => '', 'conatiners' => ['Windows 11 家庭版'], 'action' => 2], ['Windows 11 家庭版']);
check('action targeting a non-Latin-1 VM name kept', ($vmAct['conatiners'] ?? null) === ['Windows 11 家庭版']);

$rx = ['schemaVersion' => 1, 'type' => 'docker', 'mode' => 'full', 'folders' => ['r' => ['name' => 'R', 'containers' => [], 'regex' => 'a\\/b(']]];
$rr = fv3_convert_foreign_bundle($rx, 'docker');
check('an uncompilable regex is dropped and counted', $rr['folders']['docker'][0]['regex'] === '' && $rr['report']['types']['docker']['dropped_regex'] === 1, $rr['report']['types']['docker']);
$mk = static fn(array $folder) => ['schemaVersion' => 1, 'type' => 'docker', 'mode' => 'full', 'folders' => ['r' => $folder + ['name' => 'R', 'containers' => []]]];
$long = fv3_convert_foreign_bundle($mk(['regex' => str_repeat('a', 1025)]), 'docker');
check('an over-long regex is left out and counted', $long['folders']['docker'][0]['regex'] === '' && $long['report']['types']['docker']['dropped_regex'] === 1, $long['report']['types']['docker']);
$nonStr = fv3_convert_foreign_bundle($mk(['regex' => 42]), 'docker');
check('a non-string regex is left out and counted', $nonStr['report']['types']['docker']['dropped_regex'] === 1, $nonStr['report']['types']['docker']);
$noRx = fv3_convert_foreign_bundle($mk([]), 'docker');
check('a folder with no regex counts none', $noRx['report']['types']['docker']['dropped_regex'] === 0, $noRx['report']['types']['docker']);
$manyActs = array_fill(0, FV3_FOREIGN_MAX_ACTIONS + 3, ['name' => 'n', 'type' => 1, 'script_icon' => '', 'script' => 'ok', 'script_args' => '']);
$capA = fv3_convert_foreign_bundle($mk(['actions' => $manyActs]), 'docker');
check('actions past the cap are counted as left out', $capA['report']['types']['docker']['dropped_actions'] === 3, $capA['report']['types']['docker']['dropped_actions']);
$manyMembers = array_map(static fn($i) => "ct-$i", range(1, FV3_FOREIGN_MAX_MEMBERS + 7));
$capM = fv3_convert_foreign_bundle(['schemaVersion' => 1, 'type' => 'docker', 'mode' => 'full', 'folders' => ['r' => ['name' => 'R', 'containers' => $manyMembers]]], 'docker');
check('members past the cap are counted as left out', $capM['report']['types']['docker']['dropped_members'] === 7, $capM['report']['types']['docker']['dropped_members']);
$hid = fv3_convert_foreign_bundle($mk(['regex' => '^app-', 'containers' => ['tool'], 'hiddenPreviewMembers' => ['app-x', 'tool', 'app-x', '']]), 'docker')['folders']['docker'][0];
check('hidden names outside the explicit members are kept once each', $hid['hidden_preview'] === ['app-x', 'tool'], $hid['hidden_preview']);
$manyHidden = array_map(static fn($i) => "app-$i", range(1, FV3_FOREIGN_MAX_MEMBERS + 7));
$hidCap = fv3_convert_foreign_bundle(['schemaVersion' => 1, 'type' => 'docker', 'mode' => 'full', 'folders' => [
    'p' => ['name' => 'P', 'containers' => [], 'hiddenPreviewMembers' => array_slice($manyHidden, 0, 4000)],
    'c' => ['name' => 'C', 'containers' => [], 'parentId' => 'p', 'hiddenPreviewMembers' => array_slice($manyHidden, 4000)],
]], 'docker')['folders']['docker'][0]['hidden_preview'];
check('hidden names merged past the cap stop at the cap', count($hidCap) === FV3_FOREIGN_MAX_MEMBERS && end($hidCap) === 'app-' . FV3_FOREIGN_MAX_MEMBERS, [count($hidCap), end($hidCap)]);

// A merged child keeps only its members; what it loses must reach the preview
$nest = ['schemaVersion' => 1, 'type' => 'docker', 'mode' => 'full', 'folders' => [
    'p' => ['name' => 'P', 'containers' => []],
    'c' => ['name' => 'C', 'containers' => ['x'], 'parentId' => 'p', 'regex' => '^app', 'weird' => 1],
]];
$nr = fv3_convert_foreign_bundle($nest, 'docker')['report']['types']['docker'];
check('a merged child\'s regex is counted as left out', $nr['merged_children'] === 1 && $nr['dropped_regex'] === 1, $nr);
check('a merged child\'s unknown fields are counted as left out', $nr['dropped_keys'] === 1, $nr);
$nest['folders']['c']['regex'] = '';
check('a merged child with no regex counts none', fv3_convert_foreign_bundle($nest, 'docker')['report']['types']['docker']['dropped_regex'] === 0);

$jsOnly = ['schemaVersion' => 1, 'type' => 'docker', 'mode' => 'full', 'folders' => ['r' => ['name' => 'R', 'containers' => [], 'regex' => '(?i)tool']]];
$jr = fv3_convert_foreign_bundle($jsOnly, 'docker');
check('a regex only PHP can run is dropped and counted', $jr['folders']['docker'][0]['regex'] === '' && $jr['report']['types']['docker']['dropped_regex'] === 1, $jr['report']['types']['docker']);
// Every construct raised in review or found by differential fuzzing against JS new RegExp()
foreach (['(?P<n>a)', '(?P<n>a)(?P=n)', '(?|(a)|(b))', '(?<n>a)(?&n)', '(*UTF8)a', '\x{41}', '\e', '\o{101}', '\N', '\X', '\v',
          '[[:digit:]]', '(?<=a)*', '(?=a)+', 'a{2}{3}', '(a)\1', '\A', '(?i)a', 'a*+', '\p{L}'] as $bad) {
    check("regex refused: $bad", !fv3_foreign_regex_js_safe($bad));
}
foreach (['tool', '^app-(alpha|beta)$', '[0-9]+', 'app-\w+', '(?:ab)+', 'a{2,3}', '.*plex.*', '^(?!test).*', '(?<=app-)x',
          'home[- ]?assistant', '[^/]+$', '\bplex\b', '\x41', 'a+?', '^vm-[A-Za-z0-9_-]+'] as $good) {
    check("regex kept: $good", fv3_foreign_regex_js_safe($good));
}
$bothOk = $jsOnly; $bothOk['folders']['r']['regex'] = '^app-(alpha|beta)$';
$br = fv3_convert_foreign_bundle($bothOk, 'docker');
check('a regex both engines run is kept', $br['folders']['docker'][0]['regex'] === '^app-(alpha|beta)$' && $br['report']['types']['docker']['dropped_regex'] === 0, $br['report']['types']['docker']);
check('an unnamed folder counts as renamed', fv3_convert_foreign_bundle(['schemaVersion' => 1, 'type' => 'docker', 'mode' => 'full', 'folders' => ['u' => ['name' => '', 'containers' => []]]], 'docker')['report']['types']['docker']['renamed'] === 1);

// Clashes with what is already on disk
$existing = ['docker' => ['keep' => ['name' => 'media', 'containers' => ['app-alpha']]]];
$r = fv3_convert_foreign_bundle(corpus('backup-docker.json'), 'docker', $existing);
$c = byName($r['folders']['docker']);
check('a name clash gets a suffix, case-insensitive', isset($c['Media (imported)']) && $r['report']['types']['docker']['renamed'] === 1, array_keys($c));
check('a member already in a folder stays there', !in_array('app-alpha', $c['Media (imported)']['containers'], true));
check('an action whose target stayed behind is dropped', !in_array('Restart all', array_column($c['Media (imported)']['actions'], 'name'), true));

// Write path
$keep = ['keep' => ['name' => 'Existing', 'icon' => '', 'regex' => '', 'containers' => ['app-alpha'], 'settings' => ['preview' => 3]]];
resetConfig(['docker.json' => json_encode($keep)]);
$json = file_get_contents("$fv3tCorpus/backup-docker.json");
$r = importForeignBundle($json, 'docker', false);
check('preview reports without writing', isset($r['report']) && file_get_contents("$configDir/docker.json") === json_encode($keep) && !file_exists("$configDir/vm.json"));
$r = importForeignBundle($json, 'docker', true);
$after = json_decode(file_get_contents("$configDir/docker.json"), true);
check('apply succeeds', !empty($r['success']), $r);
check('existing folder is untouched', $after['keep'] === $keep['keep'], $after['keep'] ?? null);
check('imported folders added with valid ids', count($after) === 4 && count(array_filter(array_keys($after), 'fv3_is_folder_id')) === 4, array_keys($after));
check('no container ends up in two folders', count(array_merge(...array_column($after, 'containers'))) === count(array_unique(array_merge(...array_column($after, 'containers')))));
$shared = ['one' => ['name' => 'One', 'containers' => ['dup']], 'two' => ['name' => 'Two', 'containers' => ['dup']]];
resetConfig(['docker.json' => json_encode($shared)]);
importForeignBundle($json, 'docker', true);
$after2 = json_decode(file_get_contents("$configDir/docker.json"), true);
check('existing folders that already share a member are left as they were', $after2['one'] === $shared['one'] && $after2['two'] === $shared['two'], [$after2['one'], $after2['two']]);
resetConfig(['docker.json' => json_encode($keep)]);
importForeignBundle($json, 'docker', true);
resetConfig(['docker.json' => '{"keep":{"name":"Keep","containers":["x"],"settings":{},"containerImages":{}}}']);
importForeignBundle($json, 'docker', true);
$raw = json_decode(file_get_contents("$configDir/docker.json"));
check('existing empty objects stay {} on disk', $raw->keep->settings instanceof stdClass && $raw->keep->containerImages instanceof stdClass, $raw->keep);
resetConfig(['docker.json' => json_encode($keep)]);
importForeignBundle($json, 'docker', true);
check('Docker import leaves vm.json alone', !file_exists("$configDir/vm.json"));
check('no staging folder left behind', !glob("$configDir/.fv3-import-*"));

$r = importForeignBundle(file_get_contents("$fv3tCorpus/environment.json"), null, true);
check('environment import writes both files', !empty($r['success']) && count(json_decode(file_get_contents("$configDir/vm.json"), true)) === 1);

resetConfig(['docker.json' => '{corrupt']);
$r = importForeignBundle($json, 'docker', true);
check('corrupt config fails closed and is left as is', ($r['error'] ?? null) === 'config-unreadable' && file_get_contents("$configDir/docker.json") === '{corrupt');
resetConfig(['docker.json' => '[{"name":"x"}]']);
$r = importForeignBundle($json, 'docker', true);
check('a list-shaped config is refused and left as is', ($r['error'] ?? null) === 'config-unreadable' && file_get_contents("$configDir/docker.json") === '[{"name":"x"}]', $r);
foreach (['docker.json', 'vm.json'] as $emptied) {
    // What deleteFolder() leaves after the last folder goes
    resetConfig([$emptied => '[]']);
    $isVm = $emptied === 'vm.json';
    $r = importForeignBundle(file_get_contents("$fv3tCorpus/" . ($isVm ? 'backup-vm.json' : 'backup-docker.json')), $isVm ? 'vm' : 'docker', true);
    $written = file_get_contents("$configDir/$emptied");
    check("an emptied $emptied ([]) imports into a fresh map", !empty($r['success']) && str_starts_with($written, '{') && count(json_decode($written, true)) > 0, $r);
}
// VM folders are saved last-first after the ones already there (settings_order_test.js draws the result with vm.js); no VM order is written
resetConfig(['vm.json' => json_encode(['keep' => ['name' => 'Existing', 'containers' => []]])]);
$vmFile = ['schemaVersion' => 1, 'type' => 'vm', 'mode' => 'full', 'reason' => 'manual', 'prefs' => ['sortMode' => 'alpha'],
    'folders' => ['z' => ['name' => 'Zulu VMs', 'containers' => []], 'a' => ['name' => 'Alpha VMs', 'containers' => []], 'm' => ['name' => 'Mike VMs', 'containers' => []]]];
$r = importForeignBundle(json_encode($vmFile), 'vm', true);
$vmMap = json_decode(file_get_contents("$configDir/vm.json"), true);
$vmWant = ['Alpha VMs', 'Mike VMs', 'Zulu VMs'];
$vmSavedReversed = array_reverse(array_column(array_slice($vmMap, 1), 'name'));
check('a VM import: its folders are saved last-first after the folder already there, and placed lists them in FolderView Plus\'s order',
    count($vmWant) > 1 && array_key_first($vmMap) === 'keep' && $vmSavedReversed === $vmWant
    && array_map(static fn($p) => $vmMap[substr($p, 7)]['name'], $r['placed']['vm'] ?? []) === $vmWant, [$vmSavedReversed, $vmWant, $r['placed'] ?? null]);
resetConfig(['docker.json' => '']);
$r = importForeignBundle($json, 'docker', true);
check('an empty config file imports into a fresh map', !empty($r['success']) && count(json_decode(file_get_contents("$configDir/docker.json"), true)) === 3, $r);
resetConfig();
$emptyEnv = corpus('environment.json');
$emptyEnv['types']['docker']['folders'] = [];
check('a file with no folders for the chosen type is refused at preview', (importForeignBundle(json_encode($emptyEnv), 'docker', false)['error'] ?? null) === 'no-folders');
check('oversized bundle refused', (importForeignBundle(str_repeat(' ', FV3_FOREIGN_MAX_BYTES + 1), null, false)['error'] ?? null) === 'too-large');
check('JSON list refused', (importForeignBundle('[1,2]', null, false)['error'] ?? null) === 'unsupported');

// ---- Independent audit, 2026-09-24: one case per defect ----
$one = static fn(array $folder, string $t = 'docker') => fv3_convert_foreign_bundle(['schemaVersion' => 1, 'type' => $t, 'mode' => 'full', 'folders' => ['a' => $folder + ['name' => 'A', 'containers' => []]]], $t)['report']['types'][$t];
// Real backups must not look malformed
foreach (['backup-docker.json', 'backup-vm.json', 'environment.json', 'export-full-docker.json', 'export-full-vm.json', 'export-single-docker.json', 'export-single-vm.json', 'rollback.json'] as $fx) {
    foreach (fv3_convert_foreign_bundle(corpus($fx), null)['report']['types'] ?? [] as $t => $rep) {
        check("$fx $t reports no malformed entries", $rep['dropped_invalid'] === 0, $rep['dropped_invalid']);
    }
}
// The import itself never reads Docker, whatever state it is in
resetConfig(['docker.json' => json_encode(['keep' => ['name' => 'Existing', 'containers' => ['gone']]])]);
dockerDown();
check('a Docker import does not depend on Docker running', !empty(importForeignBundle($json, 'docker', true)['success']));
dockerUp(['app-alpha', 'app-beta', 'app-gamma', 'app-delta']);
// 6: a class escape at a range end is a compile error in PCRE, so the converter drops it; at the class edge it is fine
foreach (['[\s-z]', '[a-\s]', '[\d-z]', '[a-\w]', '[^\s-z]'] as $bad) check("regex dropped: $bad", $one(['regex' => $bad])['dropped_regex'] === 1);
foreach (['[\s-]', '[-\s]', '[\w-]', '[^\s-]', '[a\-\s]'] as $good) check("regex kept: $good", fv3_foreign_regex_js_safe($good));
// 8: an icon that is too big or not a string is left out and counted
check('an oversize icon is counted', $one(['icon' => 'data:image/png;base64,' . str_repeat('A', 9000)])['dropped_icons'] === 1);
check('a non-string icon is counted', $one(['icon' => 42])['dropped_icons'] === 1);
check('a blank icon counts none', $one(['icon' => '  '])['dropped_icons'] === 0);
// 9: the member cap counts only names that would have been kept
$full = array_map(static fn($i) => "c$i", range(1, FV3_FOREIGN_MAX_MEMBERS));
check('duplicates past the cap are not counted as dropped', $one(['containers' => array_merge($full, ['c1', 'c2'])])['dropped_members'] === 0);
check('distinct names past the cap are counted once each', $one(['containers' => array_merge($full, ['x1', 'x2', 'x1', "bad\tname"])])['dropped_members'] === 2);
// 10: every silent drop reaches a count
check('unusable member entries are counted as malformed', $one(['containers' => ['ok', 42, "bad\tname", str_repeat('x', 300), null]])['dropped_invalid'] === 4);
check('settings that are not a map are counted', $one(['settings' => 'x'])['dropped_settings'] === 1);
$nonArray = fv3_convert_foreign_bundle(['schemaVersion' => 1, 'type' => 'docker', 'mode' => 'full', 'folders' => ['a' => ['name' => 'A', 'containers' => []], 'b' => 'junk']], 'docker')['report']['types']['docker'];
check('a folder entry that is not an object is counted as malformed', $nonArray['dropped_invalid'] === 1, $nonArray);
$badParent = fv3_convert_foreign_bundle(['schemaVersion' => 1, 'type' => 'docker', 'mode' => 'full', 'folders' => ['a' => ['name' => 'A', 'containers' => []], 'b' => ['name' => 'B', 'containers' => [], 'parentId' => ['x']]]], 'docker')['report']['types']['docker'];
check('a non-scalar parent counts as a broken parent', $badParent['broken_parents'] === 1, $badParent);
check('an action with an unusable target is left out, not trimmed', $one(['containers' => ['m'], 'actions' => [['name' => 'n', 'type' => 0, 'script_icon' => '', 'conatiners' => ['m', 42], 'action' => 2]]])['dropped_actions'] === 1);
check('an action whose sync flag is not a boolean is left out', $one(['actions' => [['name' => 'n', 'type' => 1, 'script_icon' => '', 'script' => 'ok', 'script_args' => '', 'script_sync' => 'true']]])['dropped_actions'] === 1);
check('an unusable identity is counted as malformed', $one(['containers' => ['m'], 'memberIdentities' => ['m' => ['image' => str_repeat('i', 600)]]])['dropped_invalid'] === 1);
// 11: \/ can never survive the server-side build, so the allowlist no longer claims it
check('regex refused: a\/b', !fv3_foreign_regex_js_safe('a\/b'));
check('regex kept: a/b', fv3_foreign_regex_js_safe('a/b'));
// minor: a damaged config for the other type does not block an import
resetConfig(['vm.json' => '{corrupt', 'docker.json' => json_encode($keep)]);
$r = importForeignBundle($json, 'docker', true);
check('a corrupt vm.json does not block a Docker import', !empty($r['success']) && file_get_contents("$configDir/vm.json") === '{corrupt', $r);
resetConfig(['docker.json' => '{corrupt']);
check('a corrupt docker.json still blocks a Docker import', (importForeignBundle($json, 'docker', true)['error'] ?? null) === 'config-unreadable');

// A fresh Unraid: FolderView3 just installed (no docker.json, vm.json or settings), Docker and VMs not running.
// Every real migration looks like this, so the import must work and must not touch either service.
resetConfig();
dockerDown();
vmDown();
foreach ([['backup-docker.json', 'docker'], ['backup-vm.json', 'vm'], ['environment.json', null]] as [$fx, $t]) {
    resetConfig();
    ob_start();
    $preview = importForeignBundle(file_get_contents("$fv3tCorpus/$fx"), $t, false);
    $applied = importForeignBundle(file_get_contents("$fv3tCorpus/$fx"), $t, true);
    $printed = ob_get_clean();
    $written = array_filter(['docker.json', 'vm.json'], static fn($f) => file_exists("$configDir/$f"));
    $objects = array_filter($written, static fn($f) => str_starts_with(file_get_contents("$configDir/$f"), '{'));
    check("fresh install: $fx previews and imports with Docker and VMs off", isset($preview['report']) && !empty($applied['success']), [$preview['error'] ?? null, $applied['error'] ?? null]);
    check("fresh install: $fx prints nothing into the response", $printed === '', $printed);
    check("fresh install: $fx writes its folders as JSON objects", $written && count($objects) === count($written), array_values($written));
}
dockerUp(['app-alpha', 'app-beta', 'app-gamma', 'app-delta']);
vmUp(['vm-one', 'vm-two', 'vm-lab']);

// import_foreign.php runs syncContainerOrder('docker') after a Docker import. With no autostart.json (a fresh
// FolderView3) that is folder mode, so it reads Docker; whatever Docker's state, nothing may reach the response.
$endpoint = static function (string $bundle, ?string $type): array {
    ob_start();
    $r = importForeignBundle($bundle, $type, true);
    if (!empty($r['success']) && isset($r['report']['types']['docker'])) syncContainerOrder('docker');
    return [$r, ob_get_clean()];
};
foreach ([['Docker not running', static fn() => dockerDown()],
          ['Docker running with no containers', static fn() => dockerUp([])],
          ['containers present, none set to autostart', static fn() => dockerUp(['app-alpha', 'app-beta'])]] as [$state, $set]) {
    resetConfig();
    $set();
    [$r, $printed] = $endpoint(file_get_contents("$fv3tCorpus/environment.json"), null);
    check("endpoint, $state: imports", !empty($r['success']), $r['error'] ?? null);
    check("endpoint, $state: prints nothing into the response", $printed === '', $printed);
}
foreach ([['VM service not running', static fn() => vmDown()], ['VM service running with no VMs', static fn() => vmUp([])]] as [$state, $set]) {
    resetConfig();
    $set();
    dockerDown();
    [$r, $printed] = $endpoint(file_get_contents("$fv3tCorpus/backup-vm.json"), 'vm');
    check("endpoint, $state: a VM import works and prints nothing", !empty($r['success']) && $printed === '', [$r['error'] ?? null, $printed]);
}
vmUp(['vm-one', 'vm-two', 'vm-lab']);
dockerUp(['app-alpha', 'app-beta', 'app-gamma', 'app-delta']);

// Every counter the report carries must have a preview line, or the user is never told about it
$previewJs = file_get_contents("$fv3tRepo/src/folder.view3/usr/local/emhttp/plugins/folder.view3/scripts/folderview3.js");
preg_match_all('/\\[r\\.([a-z_]+),/', $previewJs, $shown);
$reportKeys = array_keys(array_diff_key(fv3_convert_foreign_bundle(corpus('backup-docker.json'), 'docker')['report']['types']['docker'], ['folders' => 1]));
check('every report counter has a preview line', !array_diff($reportKeys, $shown[1]), array_values(array_diff($reportKeys, $shown[1])));

// The settings page posts its graph times without form validation, so the server keeps them to the 5–600 s the graph draws
$graphTime = static fn($v) => fv3_sanitize_setting('dashboard_context_graph_time', $v);
check('settings graph time over 600 s is stored as 600', $graphTime('1200') === ['store' => '600'], $graphTime('1200'));
check('settings graph time under 5 s is stored as 5', $graphTime('2') === ['store' => '5'], $graphTime('2'));
check('settings graph time in range is kept', $graphTime('120') === ['store' => '120'] && fv3_sanitize_setting('default_context_graph_time', '600') === ['store' => '600']);
check('settings graph time of 0 or empty falls back to the default', $graphTime('0') === ['clear' => true] && $graphTime('') === ['clear' => true]);
check('a stored graph time over 600 s reads back as 600', fv3_normalize_settings(['default_context_graph_time' => '7200'])['default_context_graph_time'] === '600');
check('a graph time that is not whole seconds is refused', array_map($graphTime, ['5x00', 'abc', '62.5', '-5', ' 60']) === [null, null, null, null, null], array_map($graphTime, ['5x00', 'abc', '62.5', '-5', ' 60']));
check('a stored graph time that is not whole seconds is dropped on read', !isset(fv3_normalize_settings(['dashboard_context_graph_time' => '5x00'])['dashboard_context_graph_time']));

// Folders imported before FolderView Plus icons were left out: once it is uninstalled those icons read as no icon (issue #178)
$plusSaved = ['p1' => ['name' => 'Bundled', 'icon' => '/plugins/folderview.plus/images/icons/folder-default.svg', 'containers' => []],
    'p2' => ['name' => 'Uploaded', 'icon' => ' /plugins/folderview.plus/images/custom/my%20icon.png?v=1 ', 'containers' => []],
    'p3' => ['name' => 'Encoded', 'icon' => '/plugins/folderview%2Eplus/images/icons/plex.svg', 'containers' => []],
    'k0' => ['name' => 'Other host', 'icon' => 'http://other.local/plugins/folderview.plus/images/icons/plex.svg', 'containers' => []],
    'k1' => ['name' => 'Unraid icon', 'icon' => '/plugins/dynamix.docker.manager/images/question.png', 'containers' => []],
    'k2' => ['name' => 'Embedded', 'icon' => 'data:image/png;base64,AAAA', 'containers' => []],
    'k3' => ['name' => 'No icon', 'icon' => '', 'containers' => []]];
$plusRaw = json_encode($plusSaved);
file_put_contents("$configDir/docker.json", $plusRaw);
$fv3PlusPluginDir = "$fv3tTmp/folderview.plus";
$icons = static fn(): array => array_column(json_decode(readFolder('docker'), true), 'icon', 'name');
$gone = $icons();
check('FolderView Plus not installed: its icons on this server read as no icon, a link to another host and every other icon are kept',
    $gone === ['Bundled' => '', 'Uploaded' => '', 'Encoded' => '', 'Other host' => 'http://other.local/plugins/folderview.plus/images/icons/plex.svg',
        'Unraid icon' => '/plugins/dynamix.docker.manager/images/question.png', 'Embedded' => 'data:image/png;base64,AAAA', 'No icon' => ''], $gone);
mkdir($fv3PlusPluginDir);
$kept = $icons();
check('FolderView Plus installed: its icons are kept', $kept === array_column($plusSaved, 'icon', 'name'), $kept);
check('reading the folders leaves docker.json as it was', file_get_contents("$configDir/docker.json") === $plusRaw);

exec('rm -rf ' . escapeshellarg($fv3tTmp));
echo $fv3tFailed ? "\n$fv3tFailed FAILED\n" : "\nall passed\n";
exit($fv3tFailed ? 1 : 0);
