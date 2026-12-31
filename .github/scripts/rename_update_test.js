// node .github/scripts/rename_update_test.js — which renamed containers and VMs a page follows (customEvents.js), and what it posts, sent on to
// the shipped update_ids.php (needs php): the renames, images and containers it saw, so another tab's save is kept. Also what it posts after Unraid's Remove
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');
const { JSDOM, VirtualConsole } = require('jsdom');

const { fakeXhr, check, done, read, scriptHelpers, phpServer, plugin, drawDocker, drawDashboard } = require('./preview_pages_harness.js');

const { config, server, cleanup } = phpServer('rename-update-test');
const saved = (file) => JSON.parse(fs.readFileSync(path.join(config, file), 'utf8'));
const onDisk = () => saved('docker.json');

// A page with jQuery and the shipped customEvents.js; every POST it sends is kept
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://tower.local/Docker', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: new VirtualConsole() });
const w = dom.window;
w.eval(fs.readFileSync(require.resolve('jquery/dist/jquery.js'), 'utf8'));
new vm.Script(scriptHelpers(read('langs/script.php')), { filename: 'script.php' }).runInContext(dom.getInternalVMContext());
new vm.Script(read('scripts/include/customEvents.js'), { filename: 'customEvents.js' }).runInContext(dom.getInternalVMContext());
const posted = [];
const refused = {};
fakeXhr(w, (method, url, body) => {
    const file = url.split('/').pop();
    posted.push({ file, fields: Object.fromEntries(new URLSearchParams(body)) });
    return { status: refused[file] ? 500 : 200, body: JSON.stringify(refused[file] ? { error: refused[file] } : { success: true }), type: 'application/json' };
});
const sent = () => posted.map((p) => [p.file, p.fields.type, JSON.parse(p.fields.data)]);

// What Docker runs now, as read_info.php gives it to the page: name => an image, or { image, data: its host folders, cmd, and for Compose
// project, service, number, dir, files, oneoff }. Its origin comes from the server's own function, on what docker inspect says of such a container
const LABELS = { project: 'project', service: 'service', number: 'container-number', dir: 'project.working_dir', files: 'project.config_files', oneoff: 'oneoff' };
const inspect = (is) => {
    const { image, data = [], cmd = [], ...compose } = typeof is === 'string' ? { image: is } : is;
    const labels = Object.entries({ ...(compose.project ? { number: '1' } : {}), ...compose }).map(([key, value]) => [`com.docker.compose.${LABELS[key]}`, value]);
    return {
        Path: 'docker-entrypoint.sh', Args: cmd, Config: { Image: image, Labels: labels.length ? Object.fromEntries(labels) : null },
        Mounts: [...data.map((Source) => ({ Type: 'bind', Source, Destination: '/data', RW: true })), { Type: 'bind', Source: '/var/run/docker.sock', Destination: '/var/run/docker.sock', RW: true }],
    };
};
const originsOf = (info) => JSON.parse(execFileSync('php', ['-r', 'require $argv[1]; echo json_encode((object)array_map("fv3_container_origin", json_decode($argv[2], true)));',
    path.join(plugin, 'server/lib.known.php'), JSON.stringify(info)], { encoding: 'utf8' }));
const origins = new Map();
const dockerInfo = (running) => {
    const entries = Object.entries(running).map(([name, is]) => [name, JSON.stringify(inspect(is))]);
    const unasked = entries.map(([, details]) => details).filter((details) => !origins.has(details));
    if (unasked.length) Object.entries(originsOf(Object.fromEntries(unasked.map((details) => [details, JSON.parse(details)])))).forEach(([details, origin]) => origins.set(details, origin));
    return Object.fromEntries(entries.map(([name, details]) => [name, { info: JSON.parse(details), origin: origins.get(details) }]));
};
// The page's load: its folders and the containers seen before, then the rename pass over what Docker runs now
const pageLoad = (running, seen = JSON.parse(server('read_known.php', 'GET', {}))) => {
    posted.length = 0;
    const folders = JSON.parse(server('read.php', 'GET', { type: 'docker' }));
    w.fv3ResolveRenamedContainers(folders, dockerInfo(running), 'docker', seen);
    return folders;
};
const send = () => posted.forEach((p) => server('update_ids.php', 'POST', p.fields));

const folder = (name, containers, more = {}) => ({ name, icon: '', regex: '', containers, settings: {}, actions: [], ...more });
const RUNNING = { 'app-a': 'img/a', 'app-old': 'img/x', 'app-t': 'img/t', 'app-l': 'img/l', 'app-c': 'img/c', 'app-b': 'img/b', 'app-u': 'img/u' };
// `constructor` is a folder id the server takes, and a member of every plain JavaScript object
fs.writeFileSync(path.join(config, 'docker.json'), JSON.stringify({
    abc: folder('Media', ['app-a', 'app-old'], { containerImages: { 'app-a': 'img/a', 'app-old': 'img/x' }, hidden_preview: ['app-old'] }),
    def: folder('Tools', ['app-t'], { containerImages: { 'app-t': 'img/t' } }),
    leg: folder('From an older version', ['app-l']),
    constructor: folder('An id that is also an Object member', ['app-c']),
}));
pageLoad(RUNNING);
check('the first load learns the images of the folders that have none, and the containers it saw', JSON.stringify(sent()) === JSON.stringify([['update_ids.php', 'docker',
    { leg: { renames: {}, identity: { 'app-l': 'img/l' } }, constructor: { renames: {}, identity: { 'app-c': 'img/c' } } }]])
    && JSON.stringify(JSON.parse(posted[0].fields.known)['app-old']) === '{"image":"img/x"}', posted);
send();

// The page reads its folders. Before its rename pass posts, another tab saves two of them
const { 'app-old': renamedImage, ...others } = RUNNING;
const NOW = { ...others, 'app-new': renamedImage };
const before = JSON.parse(server('read.php', 'GET', { type: 'docker' }));
server('update.php', 'POST', { type: 'docker', id: 'abc', content: JSON.stringify({ ...before.abc, containers: ['app-a', 'app-old', 'app-b'] }) });
server('update.php', 'POST', { type: 'docker', id: 'def', content: JSON.stringify({ ...before.def, containers: ['app-t', 'app-u'], name: 'Tools 2' }) });
posted.length = 0;
w.fv3ResolveRenamedContainers(before, dockerInfo(NOW), 'docker', JSON.parse(server('read_known.php', 'GET', {})));
check('the page posts one id update: the rename it found in Media, and nothing of the folders it did not touch',
    JSON.stringify(sent()) === JSON.stringify([['update_ids.php', 'docker', { abc: { renames: { 'app-old': 'app-new' }, identity: {} } }]]), sent());
check('its own copy shows the rename at once', before.abc.containers.join() === 'app-a,app-new' && before.abc.containerImages['app-new'] === 'img/x'
    && before.abc.hidden_preview.join() === 'app-new', before.abc);
const answer = server('update_ids.php', 'POST', posted[0].fields);
const after = onDisk();
check('the server applies it to the folders as the other tab left them: Media keeps its new member, Tools its new name and member',
    answer === '{"success":true}' && after.abc.containers.join() === 'app-a,app-new,app-b' && after.def.containers.join() === 'app-t,app-u' && after.def.name === 'Tools 2', after);
check('the renamed container\'s image and hidden-preview entry moved with it, and the two folders without images now know theirs',
    JSON.stringify(after.abc.containerImages) === JSON.stringify({ 'app-a': 'img/a', 'app-new': 'img/x' }) && after.abc.hidden_preview.join() === 'app-new'
    && JSON.stringify(after.leg.containerImages) === JSON.stringify({ 'app-l': 'img/l' })
    && JSON.stringify(after.constructor.containerImages) === JSON.stringify({ 'app-c': 'img/c' }), after);
const next = pageLoad(NOW);
check('the next page load learns the new members\' images once', posted.length === 1
    && JSON.stringify(sent()[0][2]) === JSON.stringify({ abc: { renames: {}, identity: { 'app-b': 'img/b' } }, def: { renames: {}, identity: { 'app-u': 'img/u' } } })
    && next.abc.containers.join() === 'app-a,app-new,app-b', posted);
send();
pageLoad(NOW);
check('and the load after that posts nothing: the page and the files agree', posted.length === 0, posted);

// Each case: one folder, Stack, that holds app-db (or `members`), and what Docker runs on each page load after the first; then who is in Stack.
// `other` is a second folder's one member. Every load sends the server what it found
const D = (data, more) => ({ image: 'mariadb', data: [`/mnt/user/appdata/${data}`], ...more });
const C = (project, service, more) => ({ image: 'redis', project, service, dir: `/boot/config/plugins/compose.manager/projects/${project}`, ...more });
// Service db of project, from the Compose file <file>.yml in one folder for all
const F = (project, file) => C(project, 'db', { dir: '/mnt/user/compose', files: `/mnt/user/compose/${file}.yml` });
const restartFolders = (members, other) => fs.writeFileSync(path.join(config, 'docker.json'), JSON.stringify({ s: folder('Stack', members), ...(other ? { o: folder('Other', [other]) } : {}) }));
const restart = (...stack) => { fs.rmSync(path.join(config, 'known-docker.json'), { force: true }); restartFolders(...stack); };
const visit = (running) => { pageLoad(running); send(); return onDisk().s.containers.join(); };
const run = (loads, { members = ['app-db'], other } = {}) => { restart(members, other); return loads.map(visit).pop(); };
const cases = (title, list) => list.forEach(([label, want, loads, more]) => { const got = run(loads, more); check(`${title}: ${label}`, got === want, { got, want, known: saved('known-docker.json') }); });

cases('followed', [
    ['a new name, with another container on its image', 'app-db2', [{ 'app-db': 'redis', cache: 'redis' }, { 'app-db2': 'redis', cache: 'redis' }]],
    ['a new name after a load on which it was gone', 'app-db2', [{ 'app-db': D('a'), cache: 'redis' }, { cache: 'redis' }, { 'app-db2': D('a'), cache: 'redis' }]],
    ['a new name after a load on which Docker gave no containers', 'app-db2', [{ 'app-db': 'redis' }, {}, { 'app-db2': 'redis' }]],
    ['a new name and new data folders at once', 'new', [{ 'app-db': D('a'), b: D('b') }, { new: D('c'), b: D('b') }]],
    ['a new name after its image got another tag', 'app-db2', [{ 'app-db': 'redis:6' }, { 'app-db': 'redis:7', old: 'redis:6' }, { 'app-db2': 'redis:7', old: 'redis:6' }]],
    ['a new name and another tag at once, by its data folders', 'app-db2', [{ 'app-db': D('a', { image: 'mariadb:10' }) }, { 'app-db2': D('a', { image: 'mariadb:11' }) }]],
    ['a new name and a version with a command of its own, by its data folders', 'new', [{ 'app-db': D('a', { image: 'nextcloud:28' }) }, { new: D('a', { image: 'nextcloud:29', cmd: ['start'] }) }]],
    ['two on one image renamed at once, each by its data folders', 'one2', [{ 'app-db': D('a'), two: D('b') }, { two2: D('b'), one2: D('a') }]],
    ['back under a new name, a neighbour gone meanwhile', 'app-db2', [{ 'app-db': D('a'), cache: D('b') }, { cache: D('b') }, {}, { x: 'img/x' }, { x: 'img/x', 'app-db2': D('a') }]],
    ['the name of a container that was there, on its image', 'cache', [{ 'app-db': D('a'), cache: D('b') }, { cache: D('a') }]],
    ['the name of a container that was deleted', 'cache', [{ 'app-db': 'redis', cache: 'redis' }, { 'app-db': 'redis' }, { cache: 'redis' }]],
    ['made again by Compose', 'app-db-1', [{ 'app-db': D('a') }, { x: 'img/x' }, { x: 'img/x', 'app-db-1': D('a', { project: 'app', service: 'db' }) }]],
    ['made again without Compose', 'plain', [{ 'app-db': D('a', { project: 'app', service: 'db' }) }, { plain: D('a') }]],
    ['a Compose service with another container_name and image', 'my-db', [{ 'app-db': C('app', 'db'), cache: 'redis' }, { 'my-db': C('app', 'db', { image: 'redis:8' }), 'app-db-2': C('app', 'db', { number: '2' }), cache: 'redis' }]],
    ['a Compose project with another name', 'new-db-1', [{ 'app-db': C('app', 'db'), 'app-q': C('app', 'q') }, { x: 'img/x' }, { x: 'img/x', 'new-q-1': C('new', 'q', { dir: C('app').dir }), 'new-db-1': C('new', 'db', { dir: C('app').dir }) }]],
    ['its project renamed, its file in one folder with another', 'b-db-1', [{ 'app-db': F('a', 'a') }, { x: 'img/x' }, { x: 'img/x', 'b-db-1': F('b', 'a'), 'c-db-1': F('c', 'c') }]],
    ['its service renamed, another added on its image', 'app-store-1', [{ 'app-db': C('app', 'db', D('a')) }, { 'app-store-1': C('app', 'store', D('a')), 'app-stats-1': C('app', 'stats', D('b')) }]],
    ['its service renamed with another that has its data and image, by its command', 'app-api-1', [{ 'app-db': C('app', 'db', D('a')), worker: C('app', 'worker', D('a', { cmd: ['worker'] })) },
        { 'app-api-1': C('app', 'api', D('a')), 'app-jobs-1': C('app', 'jobs', D('a', { cmd: ['worker'] })) }]],
    ['a Compose service with another name', 'app-store-1', [{ 'app-db': C('app', 'db'), 'app-q': C('app', 'q', { image: 'img/q' }) }, { 'app-store-1': C('app', 'store'), 'app-q': C('app', 'q', { image: 'img/q' }) }]],
]);
cases('keeps its place', [
    ['gone for one load, with one on its image and data folders that was there beside it', 'app-db', [{ 'app-db': D('a'), node: D('a') }, { node: D('a') }, { 'app-db': D('a'), node: D('a') }]],
    ['gone as one with other data folders comes back', 'app-db', [{ 'app-db': D('a'), cache: D('b') }, { 'app-db': D('a') }, { cache: D('b') }]],
    ['gone as another service of its project comes back', 'app-db', [{ 'app-db': C('app', 'db'), cache: C('app', 'cache') }, { 'app-db': C('app', 'db') }, { cache: C('app', 'cache') }]],
    ['its stack down, then another of its services on the image it had', 'app-db', [{ 'app-db': C('app', 'db'), cache: C('app', 'cache', { image: 'redis:6' }) }, { x: 'img/x' }, { x: 'img/x', cache: C('app', 'cache') }]],
    ['gone while Compose makes another of its services again, first under a name of its own', 'app-db', [{ 'app-db': C('app', 'db'), cache: C('app', 'cache') }, { cache: C('app', 'cache') },
        { cache: C('app', 'cache'), '0123ab_cache': C('app', 'cache') }, { cache: C('app', 'cache') }]],
    ['its stack down, then another from a second Compose file in the same folder', 'app-db', [{ 'app-db': F('a', 'a') }, { x: 'img/x' }, { x: 'img/x', 'b-db-1': F('b', 'b') }]],
    ['one that docker compose run made for its service, on its data folders', 'app-db', [{ 'app-db': C('app', 'db', D('a')) }, { 'app-db-run-a1': C('app', 'db', D('a', { oneoff: 'True' })) }]],
    ['gone, with one on its image that was there beside it', 'app-db', [{ 'app-db': 'redis', cache: 'redis' }, { cache: 'redis' }, { cache: 'redis' }]],
    ['also after a load on which neither was there', 'app-db', [{ 'app-db': 'redis', cache: 'redis' }, { x: 'img/x' }, { cache: 'redis' }]],
    ['gone after one on its image, which then comes back', 'app-db', [{ 'app-db': 'redis', cache: 'redis' }, { 'app-db': 'redis' }, { x: 'img/x' }, { x: 'img/x', cache: 'redis' }]],
    ['of two new names neither is taken, not even once the other is gone', 'app-db', [{ 'app-db': 'redis' }, { one: 'redis', two: 'redis' }, { two: 'redis' }]],
    ['gone, then a new container on its image with other data folders', 'app-db', [{ 'app-db': D('a') }, { x: 'img/x' }, { x: 'img/x', new: D('c') }]],
    ['gone, then a new container on its image, neither with data folders', 'app-db', [{ 'app-db': 'redis' }, { x: 'img/x' }, { x: 'img/x', new: 'redis' }]],
    ['renamed to the name of a neighbour in another folder, which got a new one', 'app-db', [{ 'app-db': D('a'), cache: D('b') }, { cache: D('a'), new: D('b') }], { other: 'cache' }],
    ['one with its data folders and another command', 'app-db', [{ 'app-db': D('a'), cron: D('a', { cmd: ['cron.sh'] }) }, { cron: D('a', { cmd: ['cron.sh'] }) }]],
    ['its stack down, others up on its image, by Compose or not', 'app-db', [{ 'app-db': C('app', 'db'), cache: C('shop', 'cache') }, { cache: C('shop', 'cache') }, { 'shop-db': C('shop', 'db'), plain: 'redis' }]],
    ['uninstalled, then a stack with its image', 'app-db', [{ 'app-db': 'redis' }, { 'shop-db': C('shop', 'db') }]],
    ['a second project of the same Compose file, there beside it', 'app-db', [{ 'app-db': C('app', 'db'), green: C('green', 'db', { dir: C('app').dir }) }, { green: C('green', 'db', { dir: C('app').dir }) }]],
    ['a service with its name in another project, neither with a folder label', 'app-db', [{ 'app-db': C('app', 'db', { dir: undefined }) }, { 'shop-db': C('shop', 'db', { dir: undefined }) }]],
    ['one that docker compose run made for its service', 'app-db', [{ 'app-db': C('app', 'db') }, { 'app-db-run-a1': C('app', 'db', { oneoff: 'True' }) }]],
    ['scaled down, its other replica on the same data', 'app-db', [{ 'app-db': C('app', 'db', { number: '2', data: ['/mnt/user/a'] }), 'app-db-1': C('app', 'db', { data: ['/mnt/user/a'] }) }, { 'app-db-1': C('app', 'db', { data: ['/mnt/user/a'] }) }]],
    ['a service that shares its image, data and command with another in its project', 'app-db', [{ 'app-db': C('app', 'db', { data: ['/mnt/user/a'] }), web: C('app', 'web', { data: ['/mnt/user/a'] }) }, { web: C('app', 'web', { data: ['/mnt/user/a'] }) }]],
    ['uninstalled, then one that was there gets its image', 'app-db', [{ 'app-db': 'redis:6', cache: 'redis:7' }, { cache: 'redis:7' }, { cache: 'redis:6' }]],
    ['down on the first load after the update', 'app-db', [{ 'shop-db': C('shop', 'db'), cache: 'redis' }, { cache: 'redis' }]],
    ['one in no folder that is renamed stays in none', 'app-db', [{ 'app-db': 'redis', cache: 'redis' }, { cache: 'redis' }, { cache2: 'redis' }, { cache2: 'redis' }]],
    ['two that went together, and one new name', 'app-db', [{ 'app-db': 'redis', cache: 'redis' }, { new: 'redis' }, { new: 'redis' }]],
]);

// A folder can still list a container that was uninstalled. Its neighbours get new names and are made again too
const neighbour = run([{ 'app-db': 'redis', 'blog-db': 'redis' }, { 'blog-db': 'redis' }, { 'blog-db2': 'redis' }, { 'blog-db2': 'redis' }], { other: 'blog-db' });
check('a container that is renamed stays in its own folder, not in one that lists an uninstalled one on its image', neighbour === 'app-db' && onDisk().o.containers.join() === 'blog-db2', onDisk());
for (const [on, is] of [['its image', 'redis'], ['its image and data', D('a')]]) {
    run([{ 'app-db': is }, { cache: is }], { other: 'cache' });
    fs.writeFileSync(path.join(config, 'docker.json'), JSON.stringify({ s: onDisk().s, o: folder('Other', []) }));
    check(`one on ${on} that another folder held while the member was gone does not take its place once it is out of there`, visit({ cache: is }) === 'app-db', onDisk());
}

// Settings restored from a backup made before the rename
run([{ 'app-db': 'redis', cache: 'redis' }, { 'app-db2': 'redis', cache: 'redis' }, { 'app-db3': 'redis', cache: 'redis' }]);
restartFolders(['app-db']);
check('a folder restored with a name from two renames back finds its container', visit({ 'app-db3': 'redis', cache: 'redis' }) === 'app-db3', saved('known-docker.json'));
restartFolders(['app-db']);
visit({ 'app-db': 'redis', 'app-db3': 'redis', cache: 'redis' });
check('but not once another container has had that name', visit({ 'app-db3': 'redis', cache: 'redis' }) === 'app-db', saved('known-docker.json'));

run([{ 'app-db': 'redis' }, { 'app-db2': 'redis' }, { x: 'img/x' }]);
restartFolders(['app-db']);
check('also one that was gone for a while', visit({ 'app-db2': 'redis', x: 'img/x' }) === 'app-db2', saved('known-docker.json'));
run([{ 'app-db': C('app', 'db') }, { 'app-db2': C('app', 'db') }, { x: 'img/x' }]);
restartFolders(['app-db']);
check('also a Compose service that was down and came back with another image', visit({ 'app-db2': C('app', 'db', { image: 'redis:8' }), x: 'img/x' }) === 'app-db2', saved('known-docker.json'));
run([{ 'app-db': 'redis' }, { 'app-db2': 'redis' }, { x: 'img/x' }]);
restartFolders(['app-db']);
check('nor one that took the new name later on', visit({ 'app-db2': 'nginx', x: 'img/x' }) === 'app-db', saved('known-docker.json'));

run([{ 'app-db': 'redis' }, { 'app-db2': 'redis' }, { 'app-db': 'redis', 'app-db2': 'redis' }, { 'app-db2': 'redis', 'app-db3': 'redis' }]);
restartFolders(['app-db']);
check('nor either of two that have had that name', visit({ 'app-db2': 'redis', 'app-db3': 'redis' }) === 'app-db'
    && ['app-db2', 'app-db3'].every((name) => saved('known-docker.json')[name].was.includes('app-db')), saved('known-docker.json'));

// The list of what was seen does not grow without end, and never loses a folder's member
restart(['app-db']);
visit({ 'app-db': 'redis' });
const runs = (i) => ({ x: 'img/x', ...Object.fromEntries(Array.from({ length: 40 }, (_, n) => [`run-${i}-${n}`, 'alpine'])) });
for (let i = 0; i < 4; i++) visit(runs(i));
const names = Object.keys(saved('known-docker.json'));
check('it keeps the running ones, the folder\'s member and the last 100 others that went', names.includes('app-db')
    && [0, 1, 2, 3].map((i) => names.filter((name) => name.startsWith(`run-${i}-`)).length).join() === '20,40,40,40', names);
pageLoad(runs(3));
check('and is posted once for that', posted.length === 0, posted);
pageLoad({});
check('a load on which Docker gave no containers posts nothing', posted.length === 0, posted);

// No answer for the containers seen before: nothing is followed, and nothing is written over what the server has
restart(['app-db']);
visit({ 'app-db': 'redis' });
check('without the containers seen before, a rename waits for the next load', pageLoad({ 'app-db2': 'redis' }, null).s.containers.join() === 'app-db' && posted.length === 0
    && visit({ 'app-db2': 'redis' }) === 'app-db2', posted);
for (const bad of ['{"app-db":5}', '{"app-db":{"image":["redis"],"gone":"x","was":"y"}}', '[]', '"x"', 'not json', '']) {
    restart(['app-db']);
    fs.writeFileSync(path.join(config, 'known-docker.json'), bad);
    const kept = visit({ cache: 'redis' });
    check(`a file in a shape it does not take does not stop the page, and the next load is as usual: ${bad}`, kept === 'app-db' && visit({ 'app-db': 'redis', cache: 'redis' }) === 'app-db'
        && visit({ 'app-db2': 'redis', cache: 'redis' }) === 'app-db2', saved('known-docker.json'));
}

// The server's side of it
restart(['app-db']);
visit({ 'app-db': 'redis' });
const seenBefore = fs.readFileSync(path.join(config, 'known-docker.json'), 'utf8');
pageLoad({ 'app-db2': 'redis' });
fs.writeFileSync(path.join(config, 'docker.json'), '{"s":');
send();
const unsaved = fs.readFileSync(path.join(config, 'known-docker.json'), 'utf8');
restartFolders(['app-db']);
check('a rename that could not be saved is found again on the next load', unsaved === seenBefore && visit({ 'app-db2': 'redis' }) === 'app-db2', unsaved);
const kept = fs.readFileSync(path.join(config, 'known-docker.json'), 'utf8');
const file = () => fs.statSync(path.join(config, 'known-docker.json')).ino;
const inode = file();
server('update_ids.php', 'POST', { type: 'docker', data: '{}', known: kept });
check('what the file has already is not written to the flash again', file() === inode);
for (const known of ['[]', '{}', '[{"image":"x"}]', 'not json', '{"app-db2":5}']) server('update_ids.php', 'POST', { type: 'docker', data: '{}', known });
server('update_ids.php', 'POST', { type: 'vm', data: '{}', known: '{"vm":{}}' });
check('a list of containers in a shape it does not take, or from a VMs page, is not saved', fs.readFileSync(path.join(config, 'known-docker.json'), 'utf8') === kept, kept);
if (process.getuid && process.getuid() !== 0) {
    fs.chmodSync(path.join(config, 'known-docker.json'), 0);
    check('one that cannot be read is an error, not an empty list', JSON.parse(server('read_known.php', 'GET', {})).error === 'known-docker.json is unreadable');
    fs.chmodSync(path.join(config, 'known-docker.json'), 0o600);
}

// What counts as a container's own data: [label, two containers, whether they have the same]
const V = (Name, Destination = '/data') => ({ Type: 'volume', Name, Source: `/var/lib/docker/volumes/${Name}/_data`, Destination });
const B = (Source, Destination = '/data') => ({ Type: 'bind', Source, Destination });
const M = (Image, ...Mounts) => ({ Path: 'sh', Args: ['-c', 'x'], Config: { Image }, Mounts });
const HASH = 'a1'.repeat(32);
for (const [label, a, b, equal] of [
    ['another tag, or a digest', M('redis:6', B('/mnt/user/a')), M(`redis@sha256:${HASH}`, B('/mnt/user/a')), true],
    ['no tag, on a registry with a port', M('nas:5000/redis', B('/mnt/user/a')), M('nas:5000/redis:7', B('/mnt/user/a')), true],
    ['another image on that registry', M('nas:5000/redis', B('/mnt/user/a')), M('nas:5000/valkey', B('/mnt/user/a')), false],
    ['the same folders in another order, one with the Docker socket', M('redis', B('/mnt/user/a'), B('/boot/b', '/b')), M('redis', B('/boot/b', '/b'), B('/var/run/docker.sock', '/s'), B('/mnt/user/a')), true],
    ['another folder in the container', M('redis', B('/mnt/user/a')), M('redis', B('/mnt/user/a', '/other')), false],
    ['another command', M('redis', B('/mnt/user/a')), { ...M('redis', B('/mnt/user/a')), Args: ['-c', 'y'] }, true],
    ['the same named volume', M('redis', V('db')), M('redis', V('db')), true],
    ['another named volume', M('redis', V('db')), M('redis', V('db2')), false],
]) {
    const { x, y } = originsOf({ x: a, y: b });
    check(`the same data: ${label}: ${equal}`, !!x.data && !!y.data && (x.data === y.data) === equal, { x, y });
}
const bare = originsOf({ x: M('redis', B('/var/run/docker.sock', '/s'), B('/etc/localtime', '/etc/localtime'), V(HASH)), y: { Config: null }, z: {} });
check('the Docker socket, the time zone and a volume with a made-up name are no data of its own, and a container without details has none', JSON.stringify(bare) === '{"x":{"image":"redis"},"y":[],"z":[]}', bare);
check('a password in a command is not in the file', !JSON.stringify(originsOf({ x: { ...M('redis', B('/mnt/user/a')), Args: ['--requirepass', 'hunter2'] } })).includes('hunter2'));

// The VMs page finds a rename by UUID. It leaves a name that some folder lists already where it is, as the Docker pass and the server do
const vmPass = (folders, vms) => {
    posted.length = 0;
    w.fv3ResolveRenamedContainers(folders, Object.fromEntries(Object.entries(vms).map(([name, uuid]) => [name, { uuid }])), 'vm');
    return sent().map((s) => s[2]);
};
const renamedVm = { a: folder('Desktops', ['win10'], { containerIds: { win10: 'uuid-1' } }) };
check('a renamed VM is reported by its UUID', JSON.stringify(vmPass(renamedVm, { win11: 'uuid-1' })) === JSON.stringify([{ a: { renames: { win10: 'win11' }, identity: {} } }])
    && renamedVm.a.containers.join() === 'win11' && !('known' in posted[0].fields), renamedVm);
const listedElsewhere = { a: folder('Desktops', ['win10'], { containerIds: { win10: 'uuid-1' } }), b: folder('Lab', ['win11'], { containerIds: {} }) };
const reported = vmPass(listedElsewhere, { win11: 'uuid-1' });
check('a VM renamed to a name another folder lists is not taken from that folder: no rename is reported, on this load or the next',
    JSON.stringify(reported) === JSON.stringify([{ b: { renames: {}, identity: { win11: 'uuid-1' } } }]) && listedElsewhere.a.containers.join() === 'win10'
    && vmPass(listedElsewhere, { win11: 'uuid-1' }).length === 0, { reported, a: listedElsewhere.a });

// Unraid's request for an action, as its docker.js and vmmanager.js send it, then what FV3 posts once it has ended
const afterAction = async (url, fields) => {
    posted.length = 0;
    await w.$.post(`/plugins/${url}`, fields, null, 'json');
    return JSON.stringify(posted.slice(1));
};
const onContainer = (action) => afterAction('dynamix.docker.manager/include/Events.php', { action, container: 'c0ffee', name: 'app-db', image: 'sha' });
const onVm = (action) => afterAction('dynamix.vm.manager/include/VMajax.php', { action, uuid: 'uuid-1' });

// The pages hand it what the server gave them: a member of the folder that is there under another name
(async () => {
    const asks = (type, removed) => JSON.stringify([{ file: 'remove_member.php', fields: { type, removed } }]);
    const removals = [await onContainer('remove_all'), await onContainer('remove_container'), await onVm('domain-undefine'), await onVm('domain-delete')];
    const container = asks('docker', 'app-db'), machine = asks('vm', 'uuid-1');
    check("Unraid's Remove on a container or a VM, with its image or disks or without, has the server look at it once", JSON.stringify(removals) === JSON.stringify([container, container, machine, machine]), removals);
    const others = [await onContainer('stop'), await onContainer('remove_image'), await onVm('domain-stop')];
    w.$.i18n = (key) => key;
    refused['remove_member.php'] = 'Could not lock docker.json';
    const banner = new Promise((shown) => { w.fv3ShowBanner = shown; });
    await onContainer('remove_all');
    const says = await Promise.race([banner, new Promise((late) => setTimeout(late, 2000, 'nothing within 2 s'))]);
    check('a folder that could not be saved is told with the reason', says === 'Could not save the folder: Could not lock docker.json', says);
    delete refused['remove_member.php'];
    check('no other action does', others.every((got) => got === '[]'), others);

    // Renamed while a custom start order is saved: two page loads, their posts sent on, then autostart switched on again, which puts the
    // new name last, and the sync the page asks for then
    const startAfterRename = (members) => {
        const host = phpServer('rename-start-test', { containers: ['app-a', 'app-new', 'app-z'] });
        const autostart = path.join(host.config, '../unraid-autostart');
        const file = (name) => path.join(host.config, name);
        fs.writeFileSync(path.join(host.config, '../dockerMan/dockerMan.cfg'), `autostart-file="${autostart}"\n`);
        fs.writeFileSync(file('docker.json'), JSON.stringify({ s: folder('Stack', members) }));
        fs.writeFileSync(file('autostart.json'), JSON.stringify({ mode: 'custom', sequence: ['app-a', 'app-old', 'app-z'] }));
        for (const name of ['app-old', 'app-new']) {
            posted.length = 0;
            const [folders, seen] = [host.server('read.php', 'GET', { type: 'docker' }), host.server('read_known.php', 'GET', {})].map((text) => JSON.parse(text));
            w.fv3ResolveRenamedContainers(folders, dockerInfo({ 'app-a': 'img/a', [name]: 'img/x', 'app-z': 'img/z' }), 'docker', seen);
            posted.forEach((p) => host.server(p.file, 'POST', p.fields));
        }
        fs.writeFileSync(autostart, 'app-a\napp-z\napp-new\n');
        const answer = host.server('sync_order.php', 'POST', { type: 'docker' });
        const got = [answer, fs.readFileSync(autostart, 'utf8'), JSON.parse(fs.readFileSync(file('autostart.json'), 'utf8')).sequence.join()];
        host.cleanup();
        return got.join('|');
    };
    const inPlace = '{"success":true}|app-a\napp-new\napp-z\n|app-a,app-new,app-z';
    const starts = { 'in a folder': startAfterRename(['app-old']), 'in no folder': startAfterRename([]) };
    check('a renamed container, in a folder or in none, starts in its old place in a custom start order once its autostart is on again',
        Object.values(starts).every((got) => got === inPlace), starts);

    const known = { old: { image: 'img/db', project: 'app', service: 'db', number: '1' } }, origin = { ...known.old, image: 'img/db:2' };
    const docker = await drawDocker({ folders: { d: { name: 'D', regex: '', containers: ['web', 'old'] } }, containers: ['web', 'db'], prefs: ['folder-d', 'web', 'db'], raw: { db: { origin } }, known });
    await docker.draw();
    check('the Docker page follows a renamed member', docker.members('d').join() === 'web,db', docker.members('d'));
    const dash = await drawDashboard({ members: ['web', 'old'], origins: { db: origin }, known });
    const onDash = dash.g('Object.keys(globalFolders.docker.d.containers).join()');
    check('and so does the Dashboard', onDash === 'web,db', onDash);
    cleanup();
    done();
})();
