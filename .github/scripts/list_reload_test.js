// node .github/scripts/list_reload_test.js — list reloads on the Docker, VMs and Dashboard pages: every list Unraid renders gets its
// folders, once, from the newest folder data, before the browser paints it when that data is in; the API's update marks (npm ci first)
'use strict';
const { makePage, drawDocker, check, done, flush } = require('./preview_pages_harness.js');

const folder = (name, containers) => ({ name, containers, regex: '' });
// The page's draw record; a page from before it has none, and the checks on it then fail
const record = (t) => t.p.w.fv3DrawLog || [];
// The Dashboard keeps one drawer per tile: the Docker tile's outcomes
const dockerRecord = (t) => record(t).filter((d) => d.list.includes('docker_view')).map((d) => d.outcome).join();
const FOLDERS = { f: folder('F', ['m']), g: folder('G', ['x']) };

// The Docker page with Unraid's side of a reload held by the test: land(i) renders list i and calls listview(), as Unraid's
// loadlist callback does. read.php answers are held too when `hold` is set: answer(i, folders) gives request i its answer
const SETUP = { folders: FOLDERS, containers: ['a', 'm', 'x'], prefs: ['folder-f', 'm', 'folder-g', 'x', 'a'] };
const docker = async ({ hold = false, setup = SETUP } = {}) => {
    const page = await drawDocker(setup);
    const { p } = page;
    const lists = [];
    p.w.loadlist_original = () => { lists.push(() => { page.render(); p.g('listview()'); }); };
    const reads = [];
    const get = p.$.get;
    p.$.get = (url) => {
        if (!hold || !url.includes('read.php')) return get(url);
        const d = p.$.Deferred();
        reads.push(d);
        return d;
    };
    const draws = [];
    p.w.folderEvents.addEventListener('docker-post-folders-creation', () => draws.push(1));
    const folders = () => p.$('#docker_list > tr.folder').toArray().map((tr) => tr.className.match(/folder-id-(\S+)/)[1]).sort().join();
    const def = (set) => JSON.stringify(Object.fromEntries(Object.entries(set).map(([id, f]) => [id, { ...f, icon: '', settings: {}, hidden_preview: [], actions: [] }])));
    return {
        p, draws, folders,
        // How many lists Unraid was asked for, the page's own reloads included
        asked: () => lists.length,
        reload: () => p.g('loadlist()'),
        // A list the page never asked for cannot land: the checks after it then fail
        land: async (i) => { if (lists[i]) lists[i](); await p.tick(300); },
        // List i lands and only the work it queues without a timer runs: what the browser does before it paints
        landNow: async (i) => { if (lists[i]) lists[i](); await flush(); },
        // What a folder's update column says
        mark: (id) => p.$(`tr.folder-id-${id} > td.updatecolumn .folder-update-text`).text().trim(),
        // A request the page never sent has no answer to give: the checks after it then fail
        answer: async (i, set) => {
            if (!reads[i]) return;
            if (set instanceof Error) reads[i].reject({ status: 500 }); else reads[i].resolve(JSON.parse(def(set)));
            await p.tick(300);
        },
    };
};

// Unraid's API as timed live: containerUpdateStatuses lands after the list, the containers' fields before it, looking up the image
// Docker lists (no status for an image ID). updates: name => [isUpdateAvailable, isRebuildReady] of its tag; at.p: the page
const apiAnswers = (updates, at, raw = {}) => (query) => {
    const rows = Object.entries(updates);
    if (query.includes('containerUpdateStatuses')) {
        const status = ([up, rebuild]) => (rebuild ? 'REBUILD_READY' : up === null ? 'UNKNOWN' : up ? 'UPDATE_AVAILABLE' : 'UP_TO_DATE');
        const answer = { data: { docker: { containerUpdateStatuses: rows.map(([name, u]) => ({ name: `/${name}`, updateStatus: status(u) })) } } };
        return new Promise((resolve) => at.p.w.setTimeout(() => resolve(answer), 1000));
    }
    if (query.includes('isUpdateAvailable')) {
        const listed = (name) => String(raw[name]?.Image || '');
        const containers = rows.map(([name, [up, rebuild]]) => ({ names: [`/${name}`], isUpdateAvailable: listed(name).startsWith('sha256:') ? null : up, isRebuildReady: rebuild }));
        return { data: { docker: { containers: containers.concat({ names: [], isUpdateAvailable: true, isRebuildReady: false }) } } };
    }
    return undefined;
};

// The VMs page with Unraid's own list request sent through jQuery's ajax (the page draws from that request): land(i) lands
// list i. The server holds one VM and one folder with that VM in it; `hold` keeps the read.php answers for the test
const VM_LIST = '/plugins/dynamix.vm.manager/include/VMMachines.php';
const VM_FOLDERS = { lab: { name: 'Lab', icon: '', regex: '', containers: ['vm-x'], settings: {}, hidden_preview: [], actions: [] } };
// Unraid's rows for one VM (VMMachines.php), cut to the cells vm.js reads
const vmRows = (n) => '<tr parent-id="0" class="sortable"><td class="vm-name"><span class="outer"><span id="vm-u1" class="hand"><img class="img" src=""></span>' +
    `<span class="inner"><a href="#" onclick='return toggle_id("name-0")'>vm-x</a><br><i class="fa fa-square stopped red-text"></i><span class="state">stopped</span></span></span></td><td class="list">${n}</td>` +
    '<td><input class="autostart" type="checkbox" uuid="u1"></td></tr><tr child-id="0" id="name-0" style="display:none"><td colspan="3"></td></tr>';
const vms = async ({ hold = false, empty = false } = {}) => {
    const p = await makePage({ page: 'vm', api: false, answers: {
        'read.php': () => JSON.stringify(VM_FOLDERS), 'read_order.php': () => '[]', 'read_unraid_order.php': () => JSON.stringify(['vm-x']),
        'read_info.php': () => JSON.stringify({ 'vm-x': { uuid: 'u1', state: 'shutoff', autostart: false } }),
    } });
    const sent = [];
    p.w.XMLHttpRequest = class {
        open(method, url) { this.url = url; }
        setRequestHeader() {}
        getAllResponseHeaders() { return 'Content-Type: text/html\r\n'; }
        send() { sent.push(this); }
        abort() {}
    };
    let rendered = 0;
    p.w.loadlist_original = () => p.realAjax({ url: VM_LIST, data: { show: '' }, success: () => { p.$('#kvm_list').html(empty ? '' : vmRows(++rendered)); } });
    const reads = [];
    const get = p.$.get;
    p.$.get = (url) => {
        if (!hold || !url.includes('read.php')) return get(url);
        const d = p.$.Deferred();
        reads.push(d);
        return d;
    };
    // Each draw, by the list it was made on
    const draws = [];
    p.w.folderEvents.addEventListener('vm-post-folders-creation', () => draws.push(`list ${p.$('#kvm_list td.list').first().text()}`));
    // The folders on the page with the VMs drawn into each, as `id:vm,vm`
    const folders = () => p.$('#kvm_list > tr.folder').toArray().map((tr) => `${tr.className.match(/folder-id-(\S+)/)[1]}:` +
        p.$(tr).find('div.folder-storage > tr td.vm-name span.inner a').toArray().map((a) => a.textContent).join()).join(' ');
    return {
        p, draws, folders, sent,
        reload: () => p.g('loadlist()'),
        land: (i) => { if (sent[i]) { Object.assign(sent[i], { status: 200, statusText: 'OK', responseText: 'rows', readyState: 4 }); sent[i].onload(); } },
        // Request i ends without an answer, as when the browser or the network cuts it off
        cut: (i) => { if (sent[i]) sent[i].onerror(); },
        answer: async (i, set) => {
            if (!reads[i]) return;
            if (set instanceof Error) reads[i].reject({ status: 500 }); else reads[i].resolve(JSON.parse(JSON.stringify(set)));
            await p.tick(300);
        },
    };
};

// The VMs page with the spinner side of Unraid's loadlist too (VMMachines.page): a timer starts it half a second after each request, and
// only a list that lands clears the timer and stops it
const spinning = async () => {
    const t = await vms();
    const { p } = t;
    const $spinner = p.$('<div class="spinner fixed" style="display:none"></div>').appendTo('body');
    p.w.timers = {};
    p.$.ajax = p.realAjax;
    // A fade runs on the real clock, not the page's
    p.$.fx.off = true;
    let rendered = 0;
    p.w.loadlist_original = () => {
        p.w.timers.vm = p.w.setTimeout(() => $spinner.show(), 500);
        p.realAjax({ url: VM_LIST, data: { show: '' }, success: () => {
            p.w.clearTimeout(p.w.timers.vm);
            p.$('#kvm_list').html(vmRows(++rendered));
            $spinner.hide();
        } });
    };
    const banners = () => p.$('.fv3-banner:contains("Could not load the list")').length;
    const spins = () => $spinner[0].style.display !== 'none';
    // Long after every timer: what the user is left with
    const left = async () => { await p.tick(3000); return { spins: spins(), banners: banners(), asked: t.sent.length, folders: t.folders() }; };
    return { ...t, spins, left };
};

// The Dashboard with Unraid's own list request sent through jQuery's ajax (the page draws from that request): land(i) lands
// list i. The server holds one container in one folder; `hold` keeps the read.php answers for the test
const DASH_LIST = '/webGui/include/DashboardApps.php';
const DASH_FOLDERS = { apps: { name: 'Apps', icon: '', regex: '', containers: ['web'], settings: {}, hidden_preview: [], actions: [] } };
// Unraid's Docker tile row (DashboardApps.php), cut to what dashboard.js reads
const dashRow = (n) => `<tr class="updated" data-list="${n}"><td><span class="outer solid apps started"><span id="aaaaaaaaaaaa" class="hand"><img class="img" src=""></span>` +
    '<span class="inner"><span>web</span><br><i class="fa fa-play started green-text"></i><span class="state">started</span></span></span></td></tr>';
const dashboard = async ({ hold = false, empty = false, holdSettings = false } = {}) => {
    const info = {};
    const p = await makePage({ page: 'dashboard', api: false, answers: {
        'read.php': () => JSON.stringify(DASH_FOLDERS), 'read_order.php': () => '[]', 'read_unraid_order.php': () => JSON.stringify(['web']),
        'read_info.php': () => JSON.stringify(info), 'docker_load.php': () => '', ...(holdSettings ? { 'read_settings.php': 'manual' } : {}),
    } });
    info.web = p.ct('aaaaaaaaaaaa', 'web');
    const sent = [];
    p.w.XMLHttpRequest = class {
        open(method, url) { this.url = url; }
        setRequestHeader() {}
        getAllResponseHeaders() { return 'Content-Type: text/html\r\n'; }
        send() { sent.push(this); }
        abort() {}
    };
    let rendered = 0;
    p.w.loadlist_original = () => p.realAjax({ url: DASH_LIST, type: 'POST', data: { docker: 'yes' }, success: () => {
        p.$('#docker_view tr.updated').remove();
        if (!empty) p.$('#docker_view').append(dashRow(++rendered));
    } });
    const reads = [];
    const get = p.$.get;
    p.$.get = (url) => {
        if (!hold || !url.includes('read.php')) return get(url);
        const d = p.$.Deferred();
        reads.push(d);
        return d;
    };
    // Each draw, by the list it was made on
    const draws = [];
    p.w.folderEvents.addEventListener('docker-post-folders-creation', () => draws.push(`list ${p.$('#docker_view tr.updated').attr('data-list') || '-'}`));
    // The folder tiles on the page with the containers drawn into each, as `id:name,name`
    const folders = () => p.$('#docker_view .folder-showcase-outer').toArray().map((el) => `${el.className.match(/folder-showcase-outer-(\S+)/)[1]}:` +
        p.$(el).find('div.folder-storage span.inner').toArray().map((inner) => p.$(inner).contents().first().text().trim()).join()).join(' ');
    return {
        p, draws, folders, sent,
        reload: () => p.g('loadlist()'),
        // Answers the Dashboard settings read the page sent as it loaded (holdSettings)
        settings: (json) => p.gets.find((r) => r.url.includes('read_settings.php'))?.d.resolve(json),
        land: (i) => { if (sent[i]) { Object.assign(sent[i], { status: 200, statusText: 'OK', responseText: 'rows', readyState: 4 }); sent[i].onload(); } },
        answer: async (i, set) => {
            if (!reads[i]) return;
            if (set instanceof Error) reads[i].reject({ status: 500 }); else reads[i].resolve(JSON.parse(JSON.stringify(set)));
            await p.tick(300);
        },
    };
};

(async () => {
    {
        const want = (what, got, wanted) => check(`VMs, ${what}`, JSON.stringify(got) === JSON.stringify(wanted), got);
        const drawn = { spins: false, banners: 0, asked: 2, folders: 'lab:vm-x' };
        let t = await spinning();
        t.reload();
        t.cut(0);
        t.land(1);
        want('a list request cut off once: sent again and drawn, no spinner, no banner', await t.left(), drawn);
        t.reload();
        t.cut(2);
        t.land(3);
        want('a later request cut off once: sent again too', await t.left(), { ...drawn, asked: 4 });

        t = await spinning();
        t.reload();
        t.cut(0);
        await t.p.tick(600);
        check('VMs, a slow second try: the spinner is on while it is out', t.spins(), t.sent.length);
        t.land(1);
        want('a slow second try: drawn, and the spinner stops', await t.left(), drawn);

        t = await spinning();
        t.reload();
        t.cut(0);
        t.cut(1);
        want('a list request cut off twice at once: the spinner never starts, one banner, not sent a third time', await t.left(), { spins: false, banners: 1, asked: 2, folders: '' });
        t.reload();
        t.cut(2);
        t.land(3);
        want('the next reload after that gets its own second try, and its list takes the banner away', await t.left(), { ...drawn, asked: 4 });
        t.reload();
        t.cut(4);
        t.cut(5);
        want('failed twice again after a list landed: the banner is back', await t.left(), { spins: false, banners: 1, asked: 6, folders: 'lab:vm-x' });

        t = await spinning();
        t.reload();
        await t.p.tick(600);
        t.cut(0);
        await t.p.tick(600);
        t.cut(1);
        want('a list request cut off twice with the spinner on: it stops, with a banner', await t.left(), { spins: false, banners: 1, asked: 2, folders: '' });

        t = await spinning();
        t.reload();
        t.reload();
        t.land(0);
        t.land(1);
        want('two lists that land within half a second: the first one\'s timer does not start the spinner', await t.left(), drawn);

        t = await spinning();
        t.reload();
        t.reload();
        t.cut(0);
        t.land(1);
        want('a request cut off with a newer one out: not sent again', await t.left(), drawn);

        t = await spinning();
        t.reload();
        t.cut(0);
        t.reload();
        t.cut(1);
        t.cut(2);
        t.land(3);
        want('a request started while an older one\'s second try is out: it gets its own second try', await t.left(), { ...drawn, asked: 4 });
    }
    {
        const t = await dashboard();
        t.reload();
        t.land(0);
        await t.p.tick(300);
        check('Dashboard, one reload: the folder tile is drawn with its container', t.folders() === 'apps:web' && t.draws.join() === 'list 1', { folders: t.folders(), draws: t.draws });
        check('Dashboard, one reload: no page errors', t.p.errors.length === 0, t.p.errors);
    }
    {
        // The case seen on a live server: the second list lands after the first draw, and its draw gets the same answers
        const t = await dashboard();
        t.reload();
        t.reload();
        t.land(0);
        await t.p.tick(300);
        const first = t.folders();
        t.land(1);
        await t.p.tick(300);
        check('Dashboard, two reloads at once: the first list is drawn', first === 'apps:web', first);
        check('Dashboard, two reloads at once: the second list has the folder tile too', t.folders() === 'apps:web' && t.draws.join() === 'list 1,list 2', { folders: t.folders(), draws: t.draws });
    }
    {
        const t = await dashboard();
        t.reload();
        t.reload();
        t.land(0);
        t.land(1);
        await t.p.tick(300);
        check('Dashboard, both lists land together: drawn once, one tile', t.folders() === 'apps:web' && t.draws.join() === 'list 2', { folders: t.folders(), draws: t.draws });
    }
    {
        const t = await dashboard({ hold: true });
        t.reload();
        t.land(0);
        await t.p.tick(300);
        t.reload();
        t.land(1);
        await t.p.tick(300);
        await t.answer(0, {});
        const bare = t.folders();
        await t.answer(1, DASH_FOLDERS);
        const asked = t.sent.length;
        t.land(2);
        await t.p.tick(300);
        await t.answer(2, DASH_FOLDERS);
        check('Dashboard, a list drawn from older folder data: loaded again, then it has its tile', bare === '' && asked === 3 && t.folders() === 'apps:web'
            && dockerRecord(t) === 'running,drawn,refresh,drawn', { bare, asked, folders: t.folders(), log: dockerRecord(t) });
    }
    {
        const t = await dashboard({ empty: true });
        t.reload();
        t.land(0);
        await t.p.tick(300);
        t.reload();
        t.land(1);
        await t.p.tick(300);
        check('Dashboard, an empty Docker tile: each reload is drawn', t.draws.length === 2 && dockerRecord(t) === 'drawn,drawn', { draws: t.draws.length, log: dockerRecord(t) });
    }
    {
        const t = await docker();
        t.reload();
        await t.land(0);
        check('Docker, one reload: both folders drawn, in one draw', t.folders() === 'f,g' && t.draws.length === 1, { folders: t.folders(), draws: t.draws.length });
    }
    {
        const t = await docker();
        t.reload();
        t.reload();
        await t.land(0);
        const first = t.folders();
        await t.land(1);
        check('Docker, two reloads at once: the first list is drawn', first === 'f,g', first);
        check('Docker, two reloads at once: the second list is drawn too', t.folders() === 'f,g' && t.draws.length === 2, { folders: t.folders(), draws: t.draws.length });
        check('Docker, two reloads at once: no page errors', t.p.errors.length === 0, t.p.errors);
    }
    {
        // Both lists land while the folder data is still on its way: one draw, on the list that is on the page
        const t = await docker({ hold: true });
        t.reload();
        t.reload();
        await t.land(0);
        await t.land(1);
        await t.answer(0, FOLDERS);
        await t.answer(1, FOLDERS);
        check('Docker, lists land before the folder data: drawn once, each folder once', t.folders() === 'f,g' && t.draws.length === 1, { folders: t.folders(), draws: t.draws.length });
        const log = record(t).map((d) => `${d.outcome} ${d.rows}/${d.folders}`).join();
        check('Docker, lists land before the folder data: the draw record names the list that waited and the draw', log === 'running 3/0,drawn 3/2', log);
        check('Docker, lists land before the folder data: the record is in the debug download', (t.p.w.fv3CollectEnv().listDraws || []).length === 2, t.p.w.fv3CollectEnv().listDraws);
    }
    {
        // Unraid's Advanced View switch calls listview() with no new list: a reload in flight must not make that a draw
        const t = await docker();
        t.reload();
        await t.land(0);
        t.reload();
        t.p.g('listview()');
        await t.p.tick(300);
        check('Docker, view switch during a reload: the drawn list is not drawn again', t.folders() === 'f,g' && t.draws.length === 1, { folders: t.folders(), draws: t.draws.length });
        check('Docker, view switch during a reload: the record says the list was kept', record(t).map((d) => d.outcome).join() === 'drawn,kept', t.p.w.fv3DrawLog);
        await t.land(1);
        check('Docker, view switch during a reload: the reloaded list is drawn', t.folders() === 'f,g' && t.draws.length === 2, { folders: t.folders(), draws: t.draws.length });
    }
    {
        // A folder is deleted between two reloads: the draw that was waiting takes the newest answer that is in
        const t = await docker({ hold: true });
        t.reload();
        await t.land(0);
        t.reload();
        await t.answer(1, { f: FOLDERS.f });
        const early = t.draws.length;
        await t.answer(0, FOLDERS);
        check('Docker, a newer answer is in first: the draw takes it at once, without waiting for the older batch', early === 1, { early, draws: t.draws.length });
        check('Docker, a newer answer is in first: the draw uses it, so the deleted folder is not drawn', t.folders() === 'f', t.folders());
        await t.land(1);
        check('Docker, a newer answer is in first: the second list shows the same', t.folders() === 'f' && t.draws.length === 2, { folders: t.folders(), draws: t.draws.length });
    }
    {
        // Reloads keep coming while the answers are slow: a draw never waits for a batch asked after it started
        const t = await docker({ hold: true });
        t.reload();
        await t.land(0);
        t.reload();
        t.reload();
        await t.answer(0, FOLDERS);
        check('Docker, reloads keep coming: the draw does not wait for their answers', t.folders() === 'f,g' && t.draws.length === 1, { folders: t.folders(), draws: t.draws.length });
        await t.answer(1, { f: FOLDERS.f });
        await t.answer(2, { f: FOLDERS.f });
        await t.land(2);
        check('Docker, reloads keep coming: the last list is drawn from the last answer', t.folders() === 'f' && t.draws.length === 2, { folders: t.folders(), draws: t.draws.length });
        check('Docker, reloads keep coming: no list landed during a draw, so the page asks for no extra reload', t.asked() === 3 && !record(t).some((d) => d.outcome === 'refresh'), { asked: t.asked(), log: record(t).map((d) => d.outcome) });
    }
    {
        const banners = (t) => t.p.errors.filter((e) => /Banner: Could not load folder data/.test(e)).length;
        const t = await docker({ hold: true });
        t.reload();
        await t.land(0);
        await t.answer(0, new Error('500'));
        check('Docker, folder data fails: Unraid\'s own list is shown, with the banner', t.folders() === '' && banners(t) === 1
            && t.p.w.document.documentElement.classList.contains('fv3-docker-ready'), { folders: t.folders(), errors: t.p.errors });
        check('Docker, folder data fails: the record says the draw failed', record(t).map((d) => `${d.outcome} ${d.folders}`).join() === 'failed 0', t.p.w.fv3DrawLog);
        t.reload();
        await t.land(1);
        await t.answer(1, FOLDERS);
        check('Docker, folder data fails: the next reload draws the folders', t.folders() === 'f,g', t.folders());

        // The same failure after a newer reload asked again: no banner, the newer batch decides what is shown
        const r = await docker({ hold: true });
        r.reload();
        await r.land(0);
        r.reload();
        await r.answer(0, new Error('500'));
        await r.land(1);
        await r.answer(1, FOLDERS);
        check('Docker, a replaced folder request fails: no banner, and the next list is drawn', banners(r) === 0 && r.folders() === 'f,g', { folders: r.folders(), errors: r.p.errors });
    }
    {
        const t = await vms({ hold: true });
        t.reload();
        t.land(0);
        await t.p.tick(300);
        t.reload();
        await t.answer(1, {});
        const early = t.draws.length;
        await t.answer(0, VM_FOLDERS);
        check('VMs, a newer answer is in first: the draw takes it at once', early === 1 && t.draws.join() === 'list 1' && t.folders() === '', { early, draws: t.draws, folders: t.folders() });
    }
    {
        // A list lands while a draw waits for folder data that then fails: that list is drawn from its own answer, not left bare
        const t = await docker({ hold: true });
        t.reload();
        await t.land(0);
        t.reload();
        await t.land(1);
        await t.answer(0, new Error('500'));
        await t.answer(1, FOLDERS);
        const log = record(t).map((d) => d.outcome).join();
        check('Docker, the first request fails after a newer reload: the list is drawn from the newer data', t.folders() === 'f,g' && log === 'running,drawn', { folders: t.folders(), log });
        t.p.g('listview()');
        await t.p.tick(300);
        check('Docker, the first request fails after a newer reload: a view switch then keeps the list', record(t).map((d) => d.outcome).join() === 'running,drawn,kept', record(t));

        // The same when its own answer fails too: Unraid's list with the banner, and the record does not call it kept
        const b = await docker({ hold: true });
        b.reload();
        await b.land(0);
        b.reload();
        await b.land(1);
        await b.answer(0, new Error('500'));
        await b.answer(1, new Error('500'));
        b.p.g('listview()');
        await b.p.tick(300);
        const outcomes = record(b).map((d) => d.outcome);
        check('Docker, both answers fail: one banner, and no line of the record says kept', b.folders() === '' && !outcomes.includes('kept')
            && b.p.errors.filter((e) => /Banner: Could not load folder data/.test(e)).length === 1, { outcomes, errors: b.p.errors });
    }
    {
        const t = await vms({ hold: true });
        t.reload();
        t.land(0);
        await t.p.tick(300);
        t.reload();
        t.land(1);
        await t.p.tick(300);
        await t.answer(0, new Error('500'));
        await t.answer(1, VM_FOLDERS);
        check('VMs, the first request fails after a newer reload: the list gets its folder, with the VM in it', t.draws.join() === 'list 2' && t.folders() === 'lab:vm-x'
            && record(t).map((d) => d.outcome).join() === 'running,drawn', { draws: t.draws, folders: t.folders(), log: record(t) });
    }
    {
        // The first folder request never answers; the next reload's does: its list is drawn, not stuck behind the hung one
        const t = await docker({ hold: true });
        t.reload();
        await t.land(0);
        t.reload();
        await t.land(1);
        await t.answer(1, FOLDERS);
        check('Docker, a folder request that never answers: the next reload\'s list is drawn', t.folders() === 'f,g' && record(t).map((d) => d.outcome).join() === 'running,drawn',
            { folders: t.folders(), log: record(t).map((d) => d.outcome) });
        const v = await vms({ hold: true });
        v.reload();
        v.land(0);
        await v.p.tick(300);
        v.reload();
        v.land(1);
        await v.p.tick(300);
        await v.answer(1, VM_FOLDERS);
        check('VMs, a folder request that never answers: the next reload\'s list is drawn', v.folders() === 'lab:vm-x' && v.draws.join() === 'list 2', { folders: v.folders(), draws: v.draws });
    }
    {
        // No containers and no folders: the list has no rows at all, and a view switch must not draw it again
        const t = await docker({ setup: { folders: {}, containers: [], prefs: [] } });
        t.reload();
        await t.land(0);
        t.p.g('listview()');
        await t.p.tick(300);
        check('Docker, an empty list: drawn once, kept on a view switch', t.draws.length === 1 && record(t).map((d) => d.outcome).join() === 'drawn,kept', { draws: t.draws.length, log: record(t) });
        t.reload();
        await t.land(1);
        check('Docker, an empty list: a reload draws again', t.draws.length === 2, t.draws.length);
    }
    {
        // No containers, but folders: Unraid's list has no rows, and the page draws folders into it
        const empty = { f: folder('F', []), g: folder('G', []) };
        const newer = { h: folder('H', []), i: folder('I', []) };
        const setup = { folders: empty, containers: [], prefs: [] };
        const t = await docker({ hold: true, setup });
        t.reload();
        await t.land(0);
        t.reload();
        await t.land(1);
        await t.answer(0, empty);
        const stale = t.folders();
        await t.answer(1, newer);
        const asked = t.asked();
        await t.land(2);
        await t.answer(2, newer);
        const shown = t.folders();
        const last = record(t).map((d) => d.outcome).pop();
        check('Docker, an empty list lands during a draw from older data: loaded again, then it shows only the newer folders', stale !== '' && asked === 3
            && shown !== '' && shown.split(',').every((id) => newer[id]) && last === 'drawn', { stale, asked, shown, log: record(t).map((d) => d.outcome) });

        // A reload begins during a draw and its empty list lands after the draw: that list is drawn, not kept bare
        const k = await docker({ hold: true, setup });
        k.reload();
        await k.land(0);
        k.reload();
        await k.answer(0, empty);
        const first = k.folders();
        await k.land(1);
        await k.answer(1, empty);
        check('Docker, an empty list after a draw that a reload overtook: it is drawn, with the same folders', first !== '' && k.folders() === first
            && record(k).map((d) => d.outcome).join() === 'drawn,drawn', { first, folders: k.folders(), log: record(k).map((d) => d.outcome) });
    }
    {
        const t = await docker();
        const add = t.p.w.fv3RecordDraw || (() => {});
        for (let i = 0; i < 35; i++) add('#docker_list > tr', 'drawn', i, 0);
        check('the draw record keeps the newest 30 lines', record(t).length === 30 && record(t)[29].rows === 34 && record(t)[0].rows === 5, record(t).length);
    }
    {
        // The second reload's list lands while the first draw waits, and that draw finishes on it with the first reload's data
        const t = await docker({ hold: true });
        t.reload();
        await t.land(0);
        t.reload();
        await t.land(1);
        await t.answer(0, {});
        const bare = t.folders();
        await t.answer(1, FOLDERS);
        const asked = t.asked();
        await t.land(2);
        await t.answer(2, FOLDERS);
        const log = record(t).map((d) => d.outcome).join();
        check('Docker, a list drawn from older folder data: the page loads it again once its own data is in', bare === '' && asked === 3, { bare, asked });
        check('Docker, a list drawn from older folder data: it then has its folders', t.folders() === 'f,g' && log === 'running,drawn,refresh,drawn', { folders: t.folders(), log });

        // A newer list lands before that data is in: its own draw covers it, so no extra reload
        const n = await docker({ hold: true });
        n.reload();
        await n.land(0);
        n.reload();
        await n.land(1);
        await n.answer(0, {});
        n.reload();
        await n.land(2);
        await n.answer(2, FOLDERS);
        const before = n.asked();
        await n.answer(1, FOLDERS);
        check('Docker, a list drawn from older folder data: a newer list makes the extra reload needless', before === 3 && n.asked() === 3 && n.folders() === 'f,g'
            && !record(n).some((d) => d.outcome === 'refresh'), { before, asked: n.asked(), folders: n.folders(), log: record(n).map((d) => d.outcome) });

        // That data fails: nothing newer to show, so no extra reload
        const f = await docker({ hold: true });
        f.reload();
        await f.land(0);
        f.reload();
        await f.land(1);
        await f.answer(0, {});
        await f.answer(1, new Error('500'));
        check('Docker, a list drawn from older folder data: no reload when the newer data fails', f.asked() === 2 && !record(f).some((d) => d.outcome === 'refresh'), { asked: f.asked(), log: record(f).map((d) => d.outcome) });

        // A view switch during the draw is not a new list: no extra reload though a newer batch was asked
        const v = await docker({ hold: true });
        v.reload();
        await v.land(0);
        v.reload();
        v.p.g('listview()');
        await v.answer(0, {});
        await v.answer(1, FOLDERS);
        check('Docker, a view switch during a draw: the newer data does not cause an extra reload', v.asked() === 2 && !record(v).some((d) => d.outcome === 'refresh'), { asked: v.asked(), log: record(v).map((d) => d.outcome) });
    }
    {
        // No VMs: the list has no rows, and each reload is still drawn once
        const t = await vms({ empty: true });
        t.reload();
        t.land(0);
        await t.p.tick(300);
        t.reload();
        t.land(1);
        await t.p.tick(300);
        check('VMs, an empty list: each reload is drawn', t.draws.length === 2 && record(t).map((d) => d.outcome).join() === 'drawn,drawn', { draws: t.draws.length, log: record(t).map((d) => d.outcome) });
    }
    {
        // The VMs page: a list drawn from older folder data is loaded again once its own data is in
        const t = await vms({ hold: true });
        t.reload();
        t.land(0);
        await t.p.tick(300);
        t.reload();
        t.land(1);
        await t.p.tick(300);
        await t.answer(0, {});
        const bare = t.folders();
        await t.answer(1, VM_FOLDERS);
        const asked = t.sent.length;
        t.land(2);
        await t.p.tick(300);
        await t.answer(2, VM_FOLDERS);
        check('VMs, a list drawn from older folder data: loaded again, then it has its folder', bare === '' && asked === 3 && t.folders() === 'lab:vm-x'
            && record(t).map((d) => d.outcome).join() === 'running,drawn,refresh,drawn', { bare, asked, folders: t.folders(), log: record(t).map((d) => d.outcome) });
    }
    {
        const t = await vms();
        t.reload();
        t.reload();
        t.land(0);
        await t.p.tick(300);
        t.land(1);
        await t.p.tick(300);
        check('VMs, two reloads at once: each list is drawn', t.draws.join() === 'list 1,list 2', t.draws);
        check('VMs, two reloads at once: the list on the page has the folder, with the VM in it', t.folders() === 'lab:vm-x', t.folders());
        check('VMs, two reloads at once: no page errors', t.p.errors.length === 0, t.p.errors);
    }
    {
        const t = await vms();
        t.reload();
        t.reload();
        t.land(0);
        t.land(1);
        await t.p.tick(300);
        check('VMs, both lists land together: the list on the page is drawn once, with its folder', t.draws.join() === 'list 2' && t.folders() === 'lab:vm-x', { draws: t.draws, folders: t.folders() });
    }
    {
        // Each list is drawn in the task it lands in once this reload's folder data is in: a timer in between lets the browser
        // paint Unraid's list without its folders
        const t = await docker();
        t.reload();
        await t.landNow(0);
        check('Docker, folder data answered just before the list: drawn before the next paint', t.folders() === 'f,g', t.folders());
        const v = await vms();
        v.reload();
        await v.p.tick(300);
        v.land(0);
        await flush();
        check('VMs, a reload whose folder data is in: drawn before the next paint', v.folders() === 'lab:vm-x', v.folders());
        const b = await dashboard();
        b.reload();
        await b.p.tick(300);
        b.land(0);
        await flush();
        check('Dashboard, a reload whose folder data is in: the tile is drawn before the next paint', b.folders() === 'apps:web', b.folders());
        const f = await dashboard({ holdSettings: true });
        f.reload();
        await f.p.tick(300);
        f.settings('{}');
        f.land(0);
        await flush();
        check('Dashboard, its settings answered just before the first list: the tile is drawn before the next paint', f.folders() === 'apps:web', f.folders());
        check('Docker, VMs, Dashboard drawn before the next paint: no page errors', ![t, v, b, f].some((x) => x.p.errors.length), [t, v, b, f].map((x) => x.p.errors));
    }
    {
        // The Dashboard settings read fails: the tile is still drawn, and the banner says so
        const f = await dashboard({ holdSettings: true });
        f.p.gets.find((r) => r.url.includes('read_settings.php')).d.reject({ status: 500 });
        f.reload();
        await f.p.tick(300);
        f.land(0);
        await f.p.tick(300);
        const banner = f.p.errors.filter((e) => /Banner: Could not load Dashboard settings/.test(e)).length;
        check('Dashboard, its settings read fails: the tile is drawn, with the banner', f.folders() === 'apps:web' && banner === 1, { folders: f.folders(), errors: f.p.errors });
    }
    {
        // The draw waits for the API's update check, which answers before Unraid's list: the old query answers after it, and fails here
        const at = {};
        const t = await docker({ setup: { ...SETUP, api: true, graphql: apiAnswers({ m: [true, false], x: [false, false] }, at) } });
        at.p = t.p;
        t.reload();
        await t.p.tick(300);
        await t.landNow(0);
        check("Docker with the API: the update check is in when the list lands, so a reload is drawn before the next paint", t.folders() === 'f,g', t.folders());
        await t.p.tick(2000);
        check("Docker with the API: the API's update marks its folder", t.mark('f') === 'update-ready' && t.mark('g') === 'up-to-date', { f: t.mark('f'), g: t.mark('g') });
    }
    {
        // Each answer the API gives for a container, over FV3's own status (PHP: an update for each of them)
        const one = (name) => folder(name.toUpperCase(), [name]);
        const names = ['u', 'r', 'k', 'n', 's'];
        const raw = Object.fromEntries(names.map((n) => [n, { info: { State: { Updated: false } } }]));
        // Docker lists a container by its image ID once its tag has moved to a newer image: lib.php shows the tag's up to date as an update
        raw.s.Image = 'sha256:' + 'b'.repeat(64);
        const at = {};
        const updates = { u: [true, false], r: [false, true], k: [null, false], n: [false, false], s: [false, false] };
        const t = await docker({ setup: { folders: Object.fromEntries(names.map((n) => [n, one(n)])), containers: names, prefs: names.map((n) => `folder-${n}`),
            api: true, graphql: apiAnswers(updates, at, raw), raw } });
        at.p = t.p;
        t.reload();
        await t.land(0);
        await t.p.tick(2000);
        const marks = Object.fromEntries(names.map((n) => [n, t.mark(n)]));
        check('Docker with the API: an update available or a rebuild ready marks the folder', marks.u === 'update-ready' && marks.r === 'update-ready', marks);
        check("Docker with the API: no answer for a container leaves FV3's own status", marks.k === 'update-ready', marks);
        check("Docker with the API: up to date wins over FV3's own status", marks.n === 'up-to-date', marks);
        check('Docker with the API: up to date for a tag that has moved to a newer image still shows the update', marks.s === 'update-ready', marks);
        check('Docker with the API: no page errors', t.p.errors.length === 0, t.p.errors);
    }
    done();
})();
