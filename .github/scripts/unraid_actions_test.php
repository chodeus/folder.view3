<?php
// php .github/scripts/unraid_actions_test.php [plugin-dir] — fv3_unraid_only_actions() and fv3_wireguard_route(): the container actions
// Unraid's own buttons run differently from its API.
$fv3tPlugin = $argv[1] ?? dirname(__DIR__, 2) . '/src/folder.view3/usr/local/emhttp/plugins/folder.view3';
$fv3tTmp = realpath(sys_get_temp_dir()) . '/fv3-unraid-actions-test-' . bin2hex(random_bytes(4));

// lib.php requires these two Unraid host files at load time
$fv3tStubs = ['webGui/include/Helpers.php' => '<?php', 'plugins/dynamix.docker.manager/include/DockerClient.php' => '<?php class DockerClient {} class DockerUpdate {}'];
foreach ($fv3tStubs as $rel => $src) {
    @mkdir(dirname("$fv3tTmp/docroot/$rel"), 0777, true);
    file_put_contents("$fv3tTmp/docroot/$rel", $src);
}
$_SERVER['DOCUMENT_ROOT'] = "$fv3tTmp/docroot";
require "$fv3tPlugin/server/lib.php";
set_exception_handler(function (Throwable $e): void {
    fwrite(STDERR, $e . "\n");
    exit(1);
});

$ct = fn(string $mode, array $networks, ?int $ownTimeout = null, string $command = '/init') => ['Command' => $command, 'HostConfig' => ['NetworkMode' => $mode],
    'NetworkSettings' => ['Networks' => array_fill_keys($networks, [])], 'info' => ['Config' => $ownTimeout === null ? [] : ['StopTimeout' => $ownTimeout]]];
$bridge = $ct('bridge', ['bridge']);
$cases = [
    ['a plain container', $bridge, '10', true, []],
    ['Docker Stop Timeout changed', $bridge, '30', false, ['stop']],
    ['Docker Stop Timeout left empty', $bridge, '', false, ['stop']],
    ['its own --stop-timeout', $ct('bridge', ['bridge'], 120), '10', false, ['restart']],
    ['its own --stop-timeout of 0', $ct('bridge', ['bridge'], 0), '10', false, ['restart']],
    ['its own --stop-timeout, the same 10 s', $ct('bridge', ['bridge'], 10), '10', false, []],
    ['on br0 with a WireGuard network', $ct('br0', ['br0']), '10', true, ['start', 'restart']],
    ['on br0 without one', $ct('br0', ['br0']), '10', false, []],
    ['br0 is not its first network: addRoute() skips it', $ct('br0', ['backend', 'br0']), '10', true, []],
    ['no network at all', $ct('none', []), '10', true, []],
    ['Tailscale on the host network', $ct('host', ['host'], null, '/opt/unraid/tailscale'), '10', false, ['start']],
    ['Tailscale on its own network', $ct('bridge', ['bridge'], null, '/opt/unraid/tailscale'), '10', false, []],
    ['everything at once', $ct('br0', ['br0'], 120), '30', true, ['start', 'stop', 'restart']],
];
$failed = 0;
$check = function (string $label, $got, $want) use (&$failed): void {
    if ($got === $want) return;
    $failed++;
    echo "FAIL $label: got " . json_encode($got) . ', want ' . json_encode($want) . "\n";
};
foreach ($cases as [$label, $container, $timeout, $route, $want]) $check($label, fv3_unraid_only_actions($container, $timeout, $route), $want);

$configs = "$fv3tTmp/wg*.cfg";
$check('no WireGuard config', fv3_wireguard_route($configs), false);
file_put_contents("$fv3tTmp/wg0.cfg", "PublicKey:0=\"x\"\nNetwork:0=\"\"\n#Network:0=\"10.0.0.0/24\"\n");
$check('a config with no network', fv3_wireguard_route($configs), false);
file_put_contents("$fv3tTmp/wg1.cfg", "PublicKey:0=\"x\"\nNetwork:0=\"10.253.0.0/24\"\n");
$check('a second config with one', fv3_wireguard_route($configs), true);

array_map('unlink', [...glob($configs), ...array_map(fn($rel) => "$fv3tTmp/docroot/$rel", array_keys($fv3tStubs))]);
echo count($cases) + 3 . " cases, $failed failed\n";
exit($failed ? 1 : 0);
