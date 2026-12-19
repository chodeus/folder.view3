// node .github/scripts/folder_match_test.js — a folder's regex with its Match and Ignore case, through the page's matcher (langs/script.php)
// and the server's (server/lib.match.php) on the same read_info.php entries, then on the Docker and VMs pages (npm ci here first)
'use strict';
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');
const { matchHelpers } = require('./page_source.js');
const { drawDocker, drawVms, check, done, plugin } = require('./preview_pages_harness.js');

const ctx = {};
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(matchHelpers(plugin), ctx);

// read_info.php's entries: Docker's list fields, and info.Config.Image as Unraid lists it (the server's label read builds the same)
const net = (mode, ...more) => ({ HostConfig: { NetworkMode: mode }, NetworkSettings: { Networks: Object.fromEntries([mode, ...more].map((n) => [n, {}])) } });
const created = (Image) => ({ info: { Config: { Image } } });
const cts = {
    sonarr: { ...created('lscr.io/linuxserver/sonarr:latest'), Labels: {}, ...net('bridge') },
    tv: { ...created('linuxserver/radarr:latest'), Labels: { 'folder.view3': 'Other' }, ...net('proxynet') },
    Plex: { ...created('plexinc/pms-docker:latest'), Labels: null, ...net('host') },
    immich_server: { ...created('ghcr.io/immich-app/immich-server:release'), Labels: { 'com.docker.compose.project': 'immich' }, ...net('immich_default', 'proxynet') },
    vpn: { ...created('library/wireguard:latest'), ...net('br0') },
    vlan: { ...created('library/nginx:latest'), ...net('br0.10') },
    child: { ...created('lscr.io/linuxserver/qbittorrent:latest'), HostConfig: { NetworkMode: 'container:abc123' }, NetworkSettings: { Networks: {} } },
    bare: {},
    // A radarr container not yet updated after another one was: Docker lists it by image ID, Unraid by the image it was created from
    movies: { Image: `sha256:${'b'.repeat(64)}`, ...created('lscr.io/linuxserver/radarr:latest'), ...net('bridge') },
    // Compose projects outside ASCII (a label set by hand)
    cafe: { Labels: { 'com.docker.compose.project': 'café' } },
    medias: { Labels: { 'com.docker.compose.project': 'Médias' } },
};
const names = Object.keys(cts);
const js = (folder) => {
    let matches;
    try { matches = ctx.fv3FolderMatcher(folder); } catch (e) { return []; }
    return matches ? names.filter((n) => matches(n, ctx.fv3MatchFacts(cts[n]))) : [];
};
const php = (folders) => JSON.parse(execFileSync('php', ['-r', `require $argv[1]; $in = json_decode(stream_get_contents(STDIN), true); $out = ['facts' => [], 'picked' => []];
    foreach ($in['cts'] as $n => $ct) { $out['facts'][$n] = fv3_match_facts($ct); }
    foreach ($in['folders'] as $f) { $m = fv3_folder_matcher($f); $out['picked'][] = array_values(array_filter(array_keys($in['cts']), fn($n) => $m && $m((string)$n, $out['facts'][$n]))); }
    echo json_encode($out);`, path.join(plugin, 'server/lib.match.php')], { input: JSON.stringify({ folders, cts }), encoding: 'utf8' }));

const cases = [
    ['no Match saved reads the name, case-sensitive', { regex: '^(sonarr|tv)$|plex' }, ['sonarr', 'tv']],
    ['Ignore case: plex matches Plex', { regex: 'plex', regexIgnoreCase: true }, ['Plex']],
    ['Ignore case is on only when saved as true', { regex: 'plex', regexIgnoreCase: 'yes' }, []],
    ['Match Image reads the image a container was created from, not the image ID Docker lists', { regex: 'linuxserver/radarr', regexMatch: 'image' }, ['tv', 'movies']],
    ['Match Image with Ignore case', { regex: 'PLEXINC', regexMatch: 'image', regexIgnoreCase: true }, ['Plex']],
    ['an escaped slash compiles on both sides', { regex: 'linuxserver\\/radarr', regexMatch: 'image' }, ['tv', 'movies']],
    ['a slash in a class compiles on both sides', { regex: '^ghcr\\.io[/]immich', regexMatch: 'image' }, ['immich_server']],
    ['an escaped backslash before a slash compiles on both sides', { regex: 'x\\\\/|^vpn$' }, ['vpn']],
    ['Match Network: a container joins by any one of its networks', { regex: '^proxynet$', regexMatch: 'network' }, ['tv', 'immich_server']],
    ['Match Network: ^br0$ is not br0.10', { regex: '^br0$', regexMatch: 'network' }, ['vpn']],
    ['Match Network reads host mode', { regex: '^host$', regexMatch: 'network' }, ['Plex']],
    ['Match Network reads container: mode', { regex: '^container:', regexMatch: 'network' }, ['child']],
    ['Match Compose project', { regex: '^immich$', regexMatch: 'compose' }, ['immich_server']],
    ['a container with no Compose project is never matched, even by ^', { regex: '^', regexMatch: 'compose' }, ['immich_server', 'cafe', 'medias']],
    ['é is one character on both sides', { regex: '^caf.$', regexMatch: 'compose' }, ['cafe']],
    ['Ignore case folds É to é on both sides', { regex: '^MÉDIAS$', regexMatch: 'compose', regexIgnoreCase: true }, ['medias']],
    ['an unknown Match reads the name', { regex: '^vpn$', regexMatch: 'constructor' }, ['vpn']],
    ['a non-string Match reads the name', { regex: '^vpn$', regexMatch: true }, ['vpn']],
    ['a regex that does not compile matches nothing', { regex: '[', regexMatch: 'image' }, []],
    ['a trailing backslash does not compile on either side', { regex: 'vpn\\' }, []],
    ['a blank regex matches nothing', { regex: '  ', regexMatch: 'network' }, []],
];
const server = php(cases.map(([, folder]) => folder));
cases.forEach(([label, folder, want], i) => {
    check(`${label} (${JSON.stringify(folder)})`, JSON.stringify(js(folder)) === JSON.stringify(want), js(folder));
    check('  the server picks the same', JSON.stringify(server.picked[i]) === JSON.stringify(want), server.picked[i]);
});
const pageFacts = Object.fromEntries(names.map((n) => [n, ctx.fv3MatchFacts(cts[n])]));
check('the page and the server read the same facts of every container', JSON.stringify(pageFacts) === JSON.stringify(server.facts), { page: pageFacts, server: server.facts });
check('a container with no network, image or labels gives empty facts', JSON.stringify(pageFacts.bare) === '{"image":"","compose":"","networks":[]}', pageFacts.bare);

(async () => {
    // The real createFolders(), with read_info.php's entries carrying the raw fields; an explicit member elsewhere still wins over a Match
    const folder = (name, regex, more = {}, containers = []) => ({ name, containers, regex, ...more });
    const page = await drawDocker({ folders: { n: folder('Net', '^br0$', { regexMatch: 'network' }), c: folder('Stack', '^immich$', { regexMatch: 'compose' }),
        i: folder('Radarr', 'radarr', { regexMatch: 'image' }), p: folder('Media', 'PLEX', { regexIgnoreCase: true }), x: folder('Mine', '', {}, ['tv']) },
    containers: names, prefs: [], raw: cts });
    await page.draw();
    const drawn = Object.fromEntries(['n', 'c', 'i', 'p', 'x'].map((id) => [id, page.members(id)]));
    check('the Docker page puts each folder\'s matches in it', JSON.stringify(drawn) === JSON.stringify({ n: ['vpn'], c: ['immich_server'], i: ['movies'], p: ['Plex'], x: ['tv'] }), drawn);
    check('no page errors', page.p.errors.length === 0, page.p.errors);

    // The real VMs page: Ignore case applies; a saved Match does not, a VM folder's regex reads the name
    const vmFolder = (name, regex, more = {}) => ({ name, icon: '', regex, containers: [], settings: {}, hidden_preview: [], actions: [], ...more });
    const vms = await drawVms({ folders: { r: vmFolder('Lab', '^lab'), i: vmFolder('Any', '^LAB-2', { regexIgnoreCase: true }), n: vmFolder('Net', '^net', { regexMatch: 'network' }) },
        names: ['lab-1', 'Lab-2', 'net-1'], prefs: [] });
    const vmMembers = (id) => vms.$(`#kvm_list tr.folder-${id}-element:not([child-id]) td.vm-name a`).toArray().map((a) => a.textContent);
    const vmDrawn = { r: vmMembers('r'), i: vmMembers('i'), n: vmMembers('n') };
    check('the VMs page: ^lab takes lab-1 and not Lab-2; Ignore case takes Lab-2; Match is ignored', JSON.stringify(vmDrawn) === '{"r":["lab-1"],"i":["Lab-2"],"n":["net-1"]}' && !vms.errors.length,
        { vmDrawn, errors: vms.errors });
    done();
})();
