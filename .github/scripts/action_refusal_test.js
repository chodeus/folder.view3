// node .github/scripts/action_refusal_test.js — a folder action reaches the API or Unraid's own handler, whichever does what Unraid's buttons do, and
// a refusal shows its reason: the real page scripts, answered as Events.php ({success: true|reason}) and VMajax.php ({success: true}|{error: reason}) answer
'use strict';
const { makePage, drawDocker, drawVms, fakeXhr, check, done, FOLDER_SETTINGS } = require('./preview_pages_harness.js');

const folder = (name, containers = [], regex = '') => ({ name, containers, regex });
// A VM folder as vm.json holds one
const vmFolder = (name, vms) => ({ name, icon: '', regex: '', containers: vms, settings: { ...FOLDER_SETTINGS }, hidden_preview: [], actions: [] });

// Each action post answered by `answer(data)` (or failed when it returns an Error); the dialogs as the user reads them
const stub = (p, answer) => {
    const posts = [];
    const dialogs = [];
    p.$.post = (url, data) => {
        posts.push({ url, data });
        const a = answer(data);
        return a instanceof Error ? p.$.Deferred().reject({ status: 500, statusText: a.message }) : p.$.Deferred().resolve(a);
    };
    p.w.swal = (o, onClose) => {
        const box = p.w.document.createElement('div');
        box.innerHTML = String(o.text);
        dialogs.push({ title: o.title, lines: box.innerHTML.split('<br>').map((part) => { box.innerHTML = part; return box.textContent; }), close: () => onClose && onClose(true) });
    };
    p.w.swal.close = () => {};
    return { posts, dialogs };
};

// The API's side of each action: records its mutation as 'action id' and answers with `refusal` as its error, or accepts it
const stubApi = (p, refusal) => {
    const realFetch = p.w.fetch;
    const mutations = [];
    p.w.fetch = async (url, init) => {
        const { query, variables } = String(url).includes('/graphql') ? JSON.parse(init.body) : {};
        const m = /^mutation.*\{ (?:docker|vm) \{ (\w+)\(/.exec(query || '');
        if (!m) return realFetch(url, init);
        mutations.push(`${m[1]} ${variables.id}`);
        return { ok: true, json: async () => (refusal ? { errors: [{ message: refusal }] } : { data: {} }) };
    };
    return mutations;
};

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sentTo = (posts) => posts.map(({ url, data }) => `${url.split('/').pop()} ${data.action} ${data.container || data.uuid}`);
// A folder's custom action as the folder editor saves it: action 0 Cycle, 1 Set, 2 Restart; modes 0 Start, 1 Stop, 2 Pause, 3 Resume
const custom = (members, action, modes) => ({ name: 'Mine', type: 0, action, modes, conatiners: members });

// The Dashboard with one Docker folder (web, db) and one VM folder (vm-a, vm-b), drawn by the real createFolders
const drawDashboard = async ({ states = {}, raw = {}, api = false } = {}) => {
    const docker = {}, vms = { 'vm-a': { uuid: 'u0', state: states['vm-a'] || 'shutoff' }, 'vm-b': { uuid: 'u1', state: states['vm-b'] || 'shutoff' } };
    const folders = (id, containers) => JSON.stringify({ [id]: { ...vmFolder(id, containers) } });
    const p = await makePage({ page: 'dashboard', api, answers: {
        'read.php?type=docker': () => folders('d', ['web', 'db']), 'read.php?type=vm': () => folders('v', ['vm-a', 'vm-b']),
        'read_info.php?type=docker': () => JSON.stringify(docker), 'read_info.php?type=vm': () => JSON.stringify(vms),
        'read_unraid_order.php?type=docker': () => '["web","db"]', 'read_unraid_order.php?type=vm': () => '["vm-a","vm-b"]', 'read_order.php': () => '[]',
    } });
    ['web', 'db'].forEach((n, i) => { docker[n] = p.ct(String(i).padStart(12, 'a'), n); Object.assign(docker[n].info.State, raw[n]); });
    const tile = (type, n, i) => `<tr class="updated"><td><span class="outer solid ${type} started"><span id="${type}-${i}" class="hand"><img class="img" src=""></span>`
        + `<span class="inner"><span>${n}</span><br><i class="fa fa-play started"></i><span class="state">started</span></span></span></td></tr>`;
    p.$('#docker_view').append(['web', 'db'].map((n, i) => tile('apps', n, i)).join(''));
    p.$('div.Dashboard table').append(`<tbody id="vm_view">${['vm-a', 'vm-b'].map((n, i) => tile('vms', n, i)).join('')}</tbody>`);
    p.w.loadlist_original = () => {};
    p.g('loadlist()');
    p.g('createFolders()').catch((e) => p.errors.push(`createFolders: ${e && e.stack || e}`));
    for (let i = 0; i < 50 && !p.g("!!(globalFolders.docker?.d?.containers?.web && globalFolders.vms?.v?.containers?.['vm-a'])"); i++) await p.tick(100);
    return p;
};

// Runs a folder action to the end on the page's manual clock
const act = async (p, call) => {
    let finished = false;
    p.g(call).then(() => { finished = true; }, (e) => { p.errors.push(`${call}: ${e && e.stack || e}`); finished = true; });
    for (let i = 0; i < 50 && !finished; i++) await p.tick(100);
    return finished;
};

(async () => {
    const REFUSED = 'Error response from daemon: cannot stop container: web: permission denied';
    {
        const page = await drawDocker({ folders: { f: folder('Apps', ['web', 'db']) }, containers: ['web', 'db'], prefs: ['folder-f', 'web', 'db'] });
        await page.draw();
        const { posts, dialogs } = stub(page.p, (data) => (data.container === page.p.g("globalFolders['f'].containers['web'].id") ? { success: REFUSED } : { success: true }));
        const finished = await act(page.p, "actionFolder('f', 'stop')");
        check("a container Unraid refuses to stop: the dialog shows Unraid's reason, not its JSON answer",
            finished && posts.length === 2 && dialogs.length === 1 && dialogs[0].title === 'exec-error' && JSON.stringify(dialogs[0].lines) === JSON.stringify([REFUSED]),
            { finished, posts: posts.length, dialogs, errors: page.p.errors });
    }
    {
        const page = await drawDocker({ folders: { f: folder('Apps', ['web', 'db']) }, containers: ['web', 'db'], prefs: ['folder-f', 'web', 'db'] });
        await page.draw();
        const { posts, dialogs } = stub(page.p, () => ({ success: true }));
        const finished = await act(page.p, "actionFolder('f', 'stop')");
        check('every container accepted: no dialog', finished && posts.length === 2 && dialogs.length === 0, { finished, posts: posts.length, dialogs });
    }
    {
        const page = await drawDocker({ folders: { f: folder('Apps', ['web']) }, containers: ['web'], prefs: ['folder-f', 'web'] });
        await page.draw();
        const { dialogs } = stub(page.p, () => new Error('Internal Server Error'));
        const finished = await act(page.p, "actionFolder('f', 'stop')");
        check('a request that fails outright is still in the dialog, named by its failure',
            finished && dialogs.length === 1 && JSON.stringify(dialogs[0].lines) === JSON.stringify(['Internal Server Error']), { finished, dialogs });
    }
    {
        const NO_NETWORK = "Requested operation is not valid: network 'br0' is not active";
        const p = await drawVms({ folders: { v: vmFolder('VMs', ['vm-a', 'vm-b']) }, names: ['vm-a', 'vm-b'], prefs: ['folder-v', 'vm-a', 'vm-b'] });
        const { posts, dialogs } = stub(p, (data) => (data.uuid === 'u0' ? { error: NO_NETWORK } : { success: true, state: 'running' }));
        const finished = await act(p, "actionFolder('v', 'domain-start')");
        check("a VM Unraid refuses to start: the dialog shows libvirt's reason, not the JSON answer",
            finished && posts.length === 2 && dialogs.length === 1 && JSON.stringify(dialogs[0].lines) === JSON.stringify([NO_NETWORK]),
            { finished, posts: posts.length, dialogs, errors: p.errors });
    }
    {
        // A success that also carries an `error` field (a warning) is still a success
        const p = await drawVms({ folders: { v: vmFolder('VMs', ['vm-a']) }, names: ['vm-a'], prefs: ['folder-v', 'vm-a'] });
        const { dialogs } = stub(p, () => ({ success: true, state: 'running', error: 'Waiting for the guest agent' }));
        const finished = await act(p, "actionFolder('v', 'domain-start')");
        check('an answer that says success and also carries an error field is a success: no dialog', finished && dialogs.length === 0, { finished, dialogs });
    }
    {
        // json_encode of nothing: the action still ends with a dialog instead of throwing with the spinner up
        const page = await drawDocker({ folders: { f: folder('Apps', ['web']) }, containers: ['web'], prefs: ['folder-f', 'web'] });
        await page.draw();
        const { dialogs } = stub(page.p, () => null);
        const finished = await act(page.p, "actionFolder('f', 'stop')");
        check('a null answer ends the action with a dialog that says the request failed',
            finished && !page.p.errors.length && dialogs.length === 1 && JSON.stringify(dialogs[0].lines) === JSON.stringify(['Request failed']), { finished, dialogs, errors: page.p.errors });
    }
    {
        // Events.php gives up after 60 s on a container with a longer stop timeout: Docker sent no status, so it answers null
        const page = await drawDocker({ folders: { f: folder('Apps', ['web']) }, containers: ['web'], prefs: ['folder-f', 'web'] });
        await page.draw();
        const { dialogs } = stub(page.p, () => ({ success: null }));
        const finished = await act(page.p, "actionFolder('f', 'stop')");
        check('a stop that outlives the request says it may still complete',
            finished && dialogs.length === 1 && dialogs[0].lines.length === 1 && /^Docker has not finished this action after 60 seconds, but it may still complete/.test(dialogs[0].lines[0]), { finished, dialogs });
    }
    // An expired login answers with the login page, status 200 "OK": through jQuery's own ajax, which fails it as no JSON
    for (const [label, call] of [['folder Stop', "actionFolder('f', 'stop')"], ['custom action Set: Stop', "folderCustomAction('f', 0)"]]) {
        const page = await drawDocker({ folders: { f: folder('Apps', ['web']) }, containers: ['web'], prefs: ['folder-f', 'web'] });
        await page.draw();
        const { dialogs } = stub(page.p, () => null);
        page.p.g(`globalFolders['f'].actions = [${JSON.stringify(custom(['web'], 1, 1))}]`);
        fakeXhr(page.p.w, () => ({ status: 200, statusText: 'OK', type: 'text/html', body: '<!DOCTYPE html><title>Login</title>' }));
        page.p.$.post = (url, data, success, dataType) => page.p.realAjax({ url, type: 'POST', data, success, dataType });
        await act(page.p, call);
        check(`${label}: the login page as an answer says the request failed, not "OK"`, same(dialogs.map((d) => d.lines), [['Request failed']]), { dialogs, errors: page.p.errors });
    }
    {
        // With the Unraid API (7.2 and later) the action goes to GraphQL first; when that errors, the PHP endpoint's refusal is shown
        const page = await drawDocker({ folders: { f: folder('Apps', ['web']) }, containers: ['web'], prefs: ['folder-f', 'web'], api: true });
        await page.draw();
        const mutations = stubApi(page.p, 'container web: permission denied');
        const { posts, dialogs } = stub(page.p, () => ({ success: REFUSED }));
        const finished = await act(page.p, "actionFolder('f', 'stop')");
        check("with the API, an action GraphQL refuses goes to Unraid's PHP endpoint once, and its reason is shown",
            finished && mutations.length === 1 && posts.length === 1 && dialogs.length === 1 && JSON.stringify(dialogs[0].lines) === JSON.stringify([REFUSED]),
            { finished, mutations, posts: posts.length, dialogs, errors: page.p.errors });
    }
    {
        // An answer with no reason in it is still a failure, shown as Unraid sent it
        const page = await drawDocker({ folders: { f: folder('Apps', ['web']) }, containers: ['web'], prefs: ['folder-f', 'web'] });
        await page.draw();
        const { dialogs } = stub(page.p, () => ({ success: '' }));
        const finished = await act(page.p, "actionFolder('f', 'stop')");
        check('an Events.php answer with an empty reason is a failure, not a success',
            finished && dialogs.length === 1 && JSON.stringify(dialogs[0].lines) === JSON.stringify(['{"success":""}']), { finished, dialogs });
    }
    // [page, draw it, its folder action, its custom action, where it keeps the folder]
    const RAW = { web: { UnraidActions: ['stop'] } };
    const dockerPages = [
        ['Docker page', async (raw = RAW) => {
            const page = await drawDocker({ folders: { d: folder('Apps', ['web', 'db']) }, containers: ['web', 'db'], prefs: ['folder-d', 'web', 'db'], api: true,
                raw: Object.fromEntries(Object.entries(raw).map(([n, State]) => [n, { info: { State } }])) });
            await page.draw();
            return page.p;
        }, 'actionFolder', 'folderCustomAction', "globalFolders['d']"],
        ['Dashboard', (raw = RAW) => drawDashboard({ raw, api: true }), 'actionFolderDocker', 'folderDockerCustomAction', "globalFolders.docker['d']"],
    ];
    for (const [name, draw, action, customAction, at] of dockerPages) {
        {
            const p = await draw();
            const { posts, dialogs } = stub(p, () => ({ success: true }));
            const mutations = stubApi(p);
            const [web, db] = ['web', 'db'].map((n) => p.g(`${at}.containers['${n}']`));
            await act(p, `${action}('d', 'stop')`);
            check(`${name}: a stop the API does differently goes to Unraid's handler, the other container's to the API`,
                same(sentTo(posts), [`Events.php stop ${web.id}`]) && same(mutations, [`stop ${db.fullId}`]) && !dialogs.length, { posts: sentTo(posts), mutations, dialogs, errors: p.errors });
            posts.length = mutations.length = 0;
            await act(p, `${action}('d', 'restart')`);
            check(`${name}: the same container's restart, which the API does as Unraid does, stays on the API`,
                !posts.length && same(mutations, [`restart ${web.fullId}`, `restart ${db.fullId}`]), { posts: sentTo(posts), mutations });
        }
        {
            const p = await draw({});
            const { dialogs } = stub(p, () => new Error('Internal Server Error'));
            stubApi(p, 'container web: permission denied');
            p.g(`${at}.actions = [${JSON.stringify(custom(['web'], 1, 1))}]`);
            let reloads = 0;
            const list = p.w.loadlist;
            p.w.loadlist = (...a) => { reloads++; return list(...a); };
            await act(p, `${customAction}('d', 0)`);
            check(`${name}: a custom action that the API and Unraid's handler both fail shows the API's reason, and the list reloads`,
                dialogs.length === 1 && dialogs[0].title === 'exec-error' && same(dialogs[0].lines, ['container web: permission denied']) && reloads === 1, { dialogs, reloads, errors: p.errors });
            dialogs[0]?.close();
            check(`${name}: closing that dialog reloads the list again`, reloads === 2, { reloads });
        }
    }
    const STATES = { 'vm-a': 'running', 'vm-b': 'paused' };
    const vmPages = [
        ['VMs page', () => drawVms({ folders: { v: vmFolder('VMs', ['vm-a', 'vm-b']) }, names: ['vm-a', 'vm-b'], prefs: ['folder-v', 'vm-a', 'vm-b'], states: STATES, api: true }),
            'actionFolder', 'folderCustomAction', "globalFolders['v']"],
        ['Dashboard', () => drawDashboard({ states: STATES, api: true }), 'actionFolderVM', 'folderVMCustomAction', "globalFolders.vms['v']"],
    ];
    for (const [name, draw, action, customAction, at] of vmPages) {
        const p = await draw();
        const { posts, dialogs } = stub(p, () => ({ success: true, state: 'running' }));
        const mutations = stubApi(p);
        const run = async (call) => { posts.length = mutations.length = 0; await act(p, call); return [sentTo(posts), [...mutations]]; };
        for (const [does, want] of [['stop', [['VMajax.php domain-stop u0'], []]], ['restart', [['VMajax.php domain-restart u0'], []]], ['pause', [[], ['pause u0']]], ['resume', [[], ['resume u1']]]]) {
            const got = await run(`${action}('v', 'domain-${does}')`);
            check(`${name}, API on: ${does} runs through ${want[0].length ? "Unraid's handler, never the API" : 'the API'}`, same(got, want), { got, want, errors: p.errors });
        }
        for (const [label, how, want] of [['Set: Resume resumes the paused VM and leaves the running one', [1, 3], [[], ['resume u1']]],
            ['Restart restarts the running VM', [2, 0], [['VMajax.php domain-restart u0'], []]]]) {
            p.g(`${at}.actions = [${JSON.stringify(custom(['vm-a', 'vm-b'], ...how))}]`);
            const got = await run(`${customAction}('v', 0)`);
            check(`${name}, custom action ${label}`, same(got, want) && !dialogs.length, { got, want, dialogs, errors: p.errors });
        }
        p.g(`${at}.containers['vm-b'].state = 'pmsuspended'`);
        const woken = await run(`${action}('v', 'domain-resume')`);
        check(`${name}: Resume wakes a hibernated VM`, same(woken, [['VMajax.php domain-pmwakeup u1'], []]), { woken, errors: p.errors });
        for (const [label, how, want] of [['Set: Resume', [1, 3], [['VMajax.php domain-pmwakeup u1'], []]], ['Cycle: Pause - Resume', [0, 1], [['VMajax.php domain-pmwakeup u1'], ['pause u0']]]]) {
            p.g(`${at}.actions = [${JSON.stringify(custom(['vm-a', 'vm-b'], ...how))}]`);
            const got = await run(`${customAction}('v', 0)`);
            check(`${name}, custom action ${label} wakes a hibernated VM`, same(got, want) && !dialogs.length, { got, want, dialogs, errors: p.errors });
        }
        p.g(`${at}.actions = [${JSON.stringify(custom(['vm-a', 'vm-b'], 2, 0))}]`);
        const refused = stub(p, () => ({ error: 'Domain is locked' }));
        await act(p, `${customAction}('v', 0)`);
        check(`${name}: a custom action Unraid refuses shows Unraid's reason`, refused.dialogs.length === 1 && same(refused.dialogs[0].lines, ['Domain is locked']), { dialogs: refused.dialogs });
        const failed = stub(p, () => new Error('Internal Server Error'));
        stubApi(p, 'VM is locked by a backup');
        await act(p, `${action}('v', 'domain-pause')`);
        check(`${name}: an action that the API and Unraid's handler both fail shows the API's reason`, same(failed.dialogs.map((d) => d.lines), [['VM is locked by a backup']]), { dialogs: failed.dialogs });
    }
    // A user script's answer is a log page: started, it is no failure; a request that fails is one
    for (const [label, answer, want] of [['that starts shows no dialog', () => '<html>log</html>', []], ['whose request fails says so', () => new Error('error'), [['error']]]]) {
        const page = await drawDocker({ folders: { d: folder('Apps', ['web']) }, containers: ['web'], prefs: ['folder-d', 'web'] });
        await page.draw();
        const { dialogs } = stub(page.p, () => '/tmp/user.scripts/tmpScripts/mine/script');
        const get = page.p.$.get;
        const asked = [];
        page.p.$.get = (url) => {
            if (!url.startsWith('/logging.htm')) return get(url);
            asked.push(url);
            const a = answer();
            return a instanceof Error ? page.p.$.Deferred().reject({ status: 500, statusText: a.message }) : page.p.$.Deferred().resolve(a);
        };
        page.p.g(`globalFolders['d'].actions = [${JSON.stringify({ name: 'Mine', type: 1, script: 'mine', script_sync: false, script_args: '' })}]`);
        await act(page.p, "folderCustomAction('d', 0)");
        check(`a custom user script ${label}`, asked.length === 1 && same(dialogs.map((d) => d.lines), want), { asked, dialogs, errors: page.p.errors });
    }
    done();
})().catch((e) => { console.error(e); process.exit(1); });
