// node .github/scripts/folder_rules_test.js — Docker folder rules (tag:, net:, compose:) and plain regexes, through the page's matcher
// (langs/script.php) and the server's (server/lib.rules.php) on the same raw container entries, then on the Docker and VMs pages (npm ci here first)
'use strict';
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');
const { ruleHelpers } = require('./page_source.js');
const { drawDocker, drawVms, check, done, plugin } = require('./preview_pages_harness.js');

const ctx = {};
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(ruleHelpers(plugin), ctx);

// Entries as Docker's /containers/json gives them (read_info.php and the server's label read pass them on as they are)
const net = (mode, ...more) => ({ HostConfig: { NetworkMode: mode }, NetworkSettings: { Networks: Object.fromEntries([mode, ...more].map((n) => [n, {}])) } });
const cts = {
    sonarr: { Image: 'lscr.io/linuxserver/sonarr:latest', Labels: {}, ...net('bridge') },
    tv: { Image: 'linuxserver/radarr', Labels: { 'folder.view3': 'Other' }, ...net('proxynet') },
    Plex: { Image: 'plexinc/pms-docker', Labels: null, ...net('host') },
    immich_server: { Image: 'ghcr.io/immich-app/immich-server', Labels: { 'com.docker.compose.project': 'immich' }, ...net('immich_default', 'proxynet') },
    vpn: { Image: 'wireguard', ...net('br0') },
    vlan: { Image: 'nginx', ...net('br0.10') },
    child: { Image: 'qbittorrent', HostConfig: { NetworkMode: 'container:abc123' }, NetworkSettings: { Networks: {} } },
    bare: {},
    // A radarr container not yet updated after another one was: Docker lists it by image ID, inspect keeps the image it was created from
    movies: { Image: `sha256:${'b'.repeat(64)}`, info: { Config: { Image: 'lscr.io/linuxserver/radarr:latest' } }, ...net('bridge') },
};
const names = Object.keys(cts);
const js = (field) => {
    let matches;
    try { matches = ctx.fv3FolderMatcher(field); } catch (e) { return []; }
    return names.filter((n) => matches(n, ctx.fv3RuleFacts(cts[n])));
};
const php = (fields) => JSON.parse(execFileSync('php', ['-r', `require $argv[1]; $in = json_decode(stream_get_contents(STDIN), true); $out = [];
    foreach ($in['fields'] as $f) { $m = fv3_folder_matcher($f); $out[] = array_values(array_filter(array_keys($in['cts']), fn($n) => $m && $m((string)$n, fv3_rule_facts($in['cts'][$n])))); }
    echo json_encode($out);`, path.join(plugin, 'server/lib.rules.php')], { input: JSON.stringify({ fields, cts }), encoding: 'utf8' }));

const cases = [
    ['tag:arr matches by name or by the image a container was created from', 'tag:arr', ['sonarr', 'tv', 'movies']],
    ['a tag is case-insensitive, in the field and against names', 'TAG:Media', ['Plex']],
    ['tags listed with commas match any of them', 'tag:arr, tag:downloaders', ['sonarr', 'tv', 'child', 'movies']],
    ['an unknown tag matches nothing', 'tag:nosuch', []],
    ['net: matches a container on that network, also as its second network', 'net:proxynet', ['tv', 'immich_server']],
    ['net:br0 is the whole network name: br0.10 is another network', 'net:br0', ['vpn']],
    ['net: is case-insensitive', 'net:BR0', ['vpn']],
    ['net:host matches a container in host mode', 'net:host', ['Plex']],
    ['compose: matches the Compose project label, case-insensitive', 'compose:Immich', ['immich_server']],
    ['a field that only starts like a rule is a regex', 'tag:arr,plex', []],
    ['compose: with no project is a regex, matching no name', 'compose:', []],
    ['a regex is still case-sensitive and reads only the name', 'plex', []],
    ['a regex as before', '^(sonarr|tv)$', ['sonarr', 'tv']],
    ['an invalid regex matches nothing', '[', []],
    // Rule words are split by ASCII spaces and tabs only, on both sides: a field with any other space is a regex
    ['a no-break space after a rule makes it a regex', 'net:br0\u00a0', []],
    ['a full-width space after a rule makes it a regex', 'compose:immich\u3000', []],
    ['a no-break space between tags makes it a regex', 'tag:arr,\u00a0tag:media', []],
    ['a byte-order mark before a rule makes it a regex', '\ufefftag:arr', []],
    ['a newline after a rule makes it a regex', 'net:br0\n', []],
    // A rule's value takes the characters of a Docker name: anything else keeps the field the regex it was
    ['a regex that starts like a net: rule keeps its meaning', 'net:x|vpn', ['vpn']],
    ['a regex that starts like a compose: rule keeps its meaning', 'compose:none|^sonarr$', ['sonarr']],
];
const server = php(cases.map(([, field]) => field));
cases.forEach(([label, field, want], i) => {
    check(`${label} (${field})`, JSON.stringify(js(field)) === JSON.stringify(want), js(field));
    check(`  the server picks the same for ${field}`, JSON.stringify(server[i]) === JSON.stringify(want), server[i]);
});
check('a container with no network, image or labels gives empty facts', JSON.stringify(ctx.fv3RuleFacts(cts.bare)) === '{"image":"","compose":"","networks":[]}', ctx.fv3RuleFacts(cts.bare));
check('the page has every preset the server has', JSON.stringify(Object.keys(ctx.fv3RulePresets)) === '["arr","media","downloaders","networking","automation","database","monitoring"]', Object.keys(ctx.fv3RulePresets));

(async () => {
    // The real createFolders(), with read_info.php's entries carrying the raw fields; an explicit member elsewhere still wins over a rule
    const folder = (name, regex, containers = []) => ({ name, containers, regex });
    const page = await drawDocker({ folders: { n: folder('Net', 'net:br0'), c: folder('Stack', 'compose:immich'), t: folder('Arr', 'tag:arr'), x: folder('Mine', '', ['tv']) },
        containers: names, prefs: [], raw: cts });
    await page.draw();
    const drawn = Object.fromEntries(['n', 'c', 't', 'x'].map((id) => [id, page.members(id)]));
    check('the Docker page puts each rule\'s containers in its folder', JSON.stringify(drawn) === JSON.stringify({ n: ['vpn'], c: ['immich_server'], t: ['movies', 'sonarr'], x: ['tv'] }), drawn);
    check('no page errors', page.p.errors.length === 0, page.p.errors);

    // The real VMs page: a VM folder's field is a regex only, case-sensitive, so tag:arr matches no VM name
    const vmFolder = (name, regex) => ({ name, icon: '', regex, containers: [], settings: {}, hidden_preview: [], actions: [] });
    const vms = await drawVms({ folders: { r: vmFolder('Lab', '^lab'), t: vmFolder('Arr', 'tag:arr') }, names: ['lab-1', 'Lab-2', 'sonarr'], prefs: [] });
    const vmMembers = (id) => vms.$(`#kvm_list tr.folder-${id}-element:not([child-id]) td.vm-name a`).toArray().map((a) => a.textContent);
    const vmDrawn = { r: vmMembers('r'), t: vmMembers('t') };
    check('the VMs page: ^lab takes lab-1 and not Lab-2; tag:arr takes no VM', JSON.stringify(vmDrawn) === '{"r":["lab-1"],"t":[]}' && !vms.errors.length, { vmDrawn, errors: vms.errors });
    done();
})();
