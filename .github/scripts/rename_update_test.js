// node .github/scripts/rename_update_test.js — what a Docker or VMs page posts when it finds a renamed container (customEvents.js), sent on
// to the shipped update_ids.php: the renames, identity and sameImage entries it found, so a save another tab made since the page loaded is kept (needs php)
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { JSDOM, VirtualConsole } = require('jsdom');

const { fakeXhr, check, done, read, scriptHelpers, phpServer } = require('./preview_pages_harness.js');

const { config, server, cleanup } = phpServer('rename-update-test');
const onDisk = () => JSON.parse(fs.readFileSync(path.join(config, 'docker.json'), 'utf8'));

// A page with jQuery and the shipped customEvents.js; every POST it sends is kept
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://tower.local/Docker', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: new VirtualConsole() });
const w = dom.window;
w.eval(fs.readFileSync(require.resolve('jquery/dist/jquery.js'), 'utf8'));
new vm.Script(scriptHelpers(read('langs/script.php')), { filename: 'script.php' }).runInContext(dom.getInternalVMContext());
new vm.Script(read('scripts/include/customEvents.js'), { filename: 'customEvents.js' }).runInContext(dom.getInternalVMContext());
const posted = [];
fakeXhr(w, (method, url, body) => { posted.push({ file: url.split('/').pop(), fields: Object.fromEntries(new URLSearchParams(body)) }); return { status: 200, body: '{"success":true}', type: 'application/json' }; });
const sent = () => posted.map((p) => [p.file, p.fields.type, JSON.parse(p.fields.data)]);
// What Docker runs now, as the page gets it: name => image, or [image, Compose project, service, more labels]
const dockerInfo = (running) => Object.fromEntries(Object.entries(running).map(([name, is]) => {
    const [Image, project, service, more = { 'container-number': '1' }] = [].concat(is);
    const labels = Object.entries({ project, service, ...more }).map(([key, value]) => [`com.docker.compose.${key}`, value]);
    return [name, { info: { Config: { Image, Labels: project ? Object.fromEntries(labels) : null } } }];
}));
// The page's load: its folders from read.php, then the rename pass over what Docker runs now
const pageLoad = (running) => {
    posted.length = 0;
    const folders = JSON.parse(server('read.php', 'GET', { type: 'docker' }));
    w.fv3ResolveRenamedContainers(folders, dockerInfo(running), 'docker');
    return folders;
};

const folder = (name, containers, more = {}) => ({ name, icon: '', regex: '', containers, settings: {}, actions: [], ...more });
// `constructor` is a folder id the server takes, and a member of every plain JavaScript object
fs.writeFileSync(path.join(config, 'docker.json'), JSON.stringify({
    abc: folder('Media', ['app-a', 'app-old'], { containerImages: { 'app-a': 'img/a', 'app-old': 'img/x' }, hidden_preview: ['app-old'] }),
    def: folder('Tools', ['app-t'], { containerImages: { 'app-t': 'img/t' } }),
    leg: folder('From an older version', ['app-l']),
    constructor: folder('An id that is also an Object member', ['app-c']),
}));
const RUNNING = { 'app-a': 'img/a', 'app-new': 'img/x', 'app-t': 'img/t', 'app-l': 'img/l', 'app-c': 'img/c', 'app-b': 'img/b', 'app-u': 'img/u' };

// The page reads its folders. Before its rename pass posts, another tab saves two of them
const before = JSON.parse(server('read.php', 'GET', { type: 'docker' }));
server('update.php', 'POST', { type: 'docker', id: 'abc', content: JSON.stringify({ ...before.abc, containers: ['app-a', 'app-old', 'app-b'] }) });
server('update.php', 'POST', { type: 'docker', id: 'def', content: JSON.stringify({ ...before.def, containers: ['app-t', 'app-u'], name: 'Tools 2' }) });
posted.length = 0;
w.fv3ResolveRenamedContainers(before, dockerInfo(RUNNING), 'docker');

check('the page posts one id update: the rename it found in Media and the images it learned for two folders, and nothing of the folder it did not touch',
    JSON.stringify(sent()) === JSON.stringify([['update_ids.php', 'docker', { abc: { renames: { 'app-old': 'app-new' }, identity: {}, sameImage: {} },
        leg: { renames: {}, identity: { 'app-l': 'img/l' }, sameImage: {} }, constructor: { renames: {}, identity: { 'app-c': 'img/c' }, sameImage: {} } }]]), sent());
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

const next = pageLoad(RUNNING);
check('the next page load has what it needs and learns the new members\' images once', posted.length === 1
    && JSON.stringify(JSON.parse(posted[0].fields.data)) === JSON.stringify({ abc: { renames: {}, identity: { 'app-b': 'img/b' }, sameImage: {} }, def: { renames: {}, identity: { 'app-u': 'img/u' }, sameImage: {} } })
    && next.abc.containers.join() === 'app-a,app-new,app-b', posted);
server('update_ids.php', 'POST', posted[0].fields);
pageLoad(RUNNING);
check('and the load after that posts nothing: the page and the file agree', posted.length === 0, posted);

// One folder that holds app-db; its members after a page load that also sent the server what it found
const disk = (folders) => fs.writeFileSync(path.join(config, 'docker.json'), JSON.stringify(folders));
const visit = (running) => { const folders = pageLoad(running); posted.forEach((p) => server('update_ids.php', 'POST', p.fields)); return folders.s.containers.join(); };
const known = () => { const { containers, containerImages, sameImage } = onDisk().s; return JSON.stringify([containers.join(), containerImages, sameImage]); };
const saved = (image, more) => disk({ s: folder('Stack', ['app-db'], { containerImages: { 'app-db': image }, ...more }) });

// Containers known by their image: the ones on it at the last load are not the member renamed
saved('redis');
visit({ 'app-db': 'redis', cache: 'redis', other: 'img/o' });
check('the page tells the server once which other containers have a member\'s image', known() === '["app-db",{"app-db":"redis"},{"app-db":["cache"]}]'
    && visit({ other: 'img/o', cache: 'redis', 'app-db': 'redis' }) === 'app-db' && posted.length === 0, onDisk().s);
check('a member that is gone keeps its place on every load: a container that was there beside it is not it renamed',
    visit({ cache: 'redis' }) === 'app-db' && visit({ cache: 'redis' }) === 'app-db' && onDisk().s.containers.join() === 'app-db', onDisk().s);
visit({ other: 'img/o' });
visit({});
check('also after a load on which neither was there, or Docker gave no containers', visit({ cache: 'redis' }) === 'app-db' && onDisk().s.containers.join() === 'app-db', onDisk().s);
check('a new name on that image is it renamed', visit({ 'app-db2': 'redis', cache: 'redis' }) === 'app-db2'
    && known() === '["app-db2",{"app-db2":"redis"},{"app-db2":["cache"]}]', onDisk().s);

saved('redis');
visit({ 'app-db': 'redis', 'app-db2': 'redis' });
visit({ 'app-db': 'redis' });
check('a container that was deleted is forgotten', known() === '["app-db",{"app-db":"redis"},null]', onDisk().s);
check('so a member that then gets its name is followed', visit({ 'app-db2': 'redis' }) === 'app-db2' && onDisk().s.containers.join() === 'app-db2', onDisk().s);

saved('redis');
check('of two new names on the image neither is taken, not even once the other is gone', visit({ one: 'redis', two: 'redis' }) === 'app-db' && visit({ two: 'redis' }) === 'app-db', onDisk().s);

disk({ s: folder('Stack', ['app-db'], { containerImages: { 'app-db': 'redis' } }), b: folder('Other', ['cache'], { containerImages: { cache: 'redis' } }) });
visit({ cache: 'redis' });
disk({ s: onDisk().s, b: folder('Other', []) });
check('nor is one that another folder held while the member was gone, once it is taken out of there', visit({ cache: 'redis' }) === 'app-db', onDisk().s);

// A folder can still list a container that was uninstalled. Its neighbours get new names and are made again too
disk({ s: folder('Stack', ['app-db'], { containerImages: { 'app-db': 'redis' } }), b: folder('Blog', ['blog-db'], { containerImages: { 'blog-db': 'redis' } }) });
visit({ 'app-db': 'redis', 'blog-db': 'redis' });
visit({ 'blog-db': 'redis' });
check('a container that is renamed stays in its own folder, not in one that lists an uninstalled one on its image', visit({ 'blog-db2': 'redis' }) === 'app-db'
    && onDisk().s.containers.join() === 'app-db' && onDisk().b.containers.join() === 'blog-db2', onDisk());
check('and on the load after that', visit({ 'blog-db2': 'redis' }) === 'app-db' && onDisk().b.containers.join() === 'blog-db2', onDisk());
saved('redis');
visit({ 'app-db': 'redis', cache: 'redis' });
visit({ cache: 'redis' });
check('one in no folder that is renamed stays in none', visit({ cache2: 'redis' }) === 'app-db' && visit({ cache2: 'redis' }) === 'app-db', onDisk().s);
saved('redis');
visit({ 'app-db': 'redis', cache: 'redis', queue: 'redis' });
visit({ cache: 'redis', queue: 'redis' });
visit({ queue: 'redis' });
check('nor does one take its place that was away for one load', visit({ cache: 'redis', queue: 'redis' }) === 'app-db', onDisk().s);

// The image a member is known by follows its container, or the pages would look for the old one
saved('redis:6');
visit({ 'app-db': 'redis:7', cache: 'redis:7', old: 'redis:6' });
check('a member that got another tag is known by the new image and the containers on that', known() === '["app-db",{"app-db":"redis:7"},{"app-db":["cache"]}]'
    && visit({ old: 'redis:6', cache: 'redis:7' }) === 'app-db' && visit({ old: 'redis:6', cache: 'redis:7', renamed: 'redis:7' }) === 'renamed', onDisk().s);

for (const bad of [{ 'app-db': 5 }, { 'app-db': 'cache' }, [], 'x']) {
    saved('redis', { sameImage: bad });
    check(`an entry in a shape it does not take does not stop the page: ${JSON.stringify(bad)}`, visit({ 'app-db': 'redis', cache: 'redis' }) === 'app-db' && known().endsWith('{"app-db":["cache"]}]'), onDisk().s);
}

// Containers known by their Compose service: a stack that is down gives its place to no other container
saved('redis');
visit({ 'app-db': ['redis', 'app', 'db'], cache: ['redis', 'shop', 'cache'] });
check('a Compose container is known by its service, whatever else has its image', known() === '["app-db",{"app-db":"compose:app/db/1"},null]', onDisk().s);
check('while its stack is down, no container that comes up on its image takes its place, by Compose or not',
    visit({ cache: ['redis', 'shop', 'cache'] }) === 'app-db' && visit({ 'shop-db': ['redis', 'shop', 'db'], plain: 'redis' }) === 'app-db' && posted.length === 0, onDisk().s);
const ONE_OFF = { oneoff: 'True', slug: 'a1b2c3' };
check('nor does one that docker compose run made for the same service', visit({ 'app-db-run-a1b2c3': ['redis', 'app', 'db', ONE_OFF] }) === 'app-db' && posted.length === 0, onDisk().s);
check('it is followed when its container_name changes, also on another image', visit({ 'my-db': ['redis:8', 'app', 'db'], 'app-db-2': ['redis', 'app', 'db', { 'container-number': '2' }] }) === 'my-db'
    && known() === '["my-db",{"my-db":"compose:app/db/1"},null]', onDisk().s);
saved('redis');
check('a stack that is down on the first load after the update: no Compose container takes its place', visit({ cache: ['redis', 'shop', 'cache'] }) === 'app-db', onDisk().s);

// The VMs page finds a rename by UUID. It leaves a name that some folder lists already where it is, as the Docker pass and the server do
const vmPass = (folders, vms) => {
    posted.length = 0;
    w.fv3ResolveRenamedContainers(folders, Object.fromEntries(Object.entries(vms).map(([name, uuid]) => [name, { uuid }])), 'vm');
    return sent().map((s) => s[2]);
};
const renamedVm = { a: folder('Desktops', ['win10'], { containerIds: { win10: 'uuid-1' } }) };
check('a renamed VM is reported by its UUID', JSON.stringify(vmPass(renamedVm, { win11: 'uuid-1' })) === JSON.stringify([{ a: { renames: { win10: 'win11' }, identity: {}, sameImage: {} } }])
    && renamedVm.a.containers.join() === 'win11', renamedVm);
const listedElsewhere = { a: folder('Desktops', ['win10'], { containerIds: { win10: 'uuid-1' } }), b: folder('Lab', ['win11'], { containerIds: {} }) };
const reported = vmPass(listedElsewhere, { win11: 'uuid-1' });
check('a VM renamed to a name another folder lists is not taken from that folder: no rename is reported, on this load or the next',
    JSON.stringify(reported) === JSON.stringify([{ b: { renames: {}, identity: { win11: 'uuid-1' }, sameImage: {} } }]) && listedElsewhere.a.containers.join() === 'win10'
    && vmPass(listedElsewhere, { win11: 'uuid-1' }).length === 0, { reported, a: listedElsewhere.a });

cleanup();
done();
