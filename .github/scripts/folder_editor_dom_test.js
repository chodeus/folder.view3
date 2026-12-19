// node .github/scripts/folder_editor_dom_test.js [plugin-dir] — the folder editor's regex-held rows, its regex warning and its Save, run through the real Folder.page and folder.js in jsdom (npm ci in this folder first)
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { JSDOM, VirtualConsole } = require('jsdom');
const { fakeXhr, scriptHelpers } = require('./preview_pages_harness.js');

const plugin = process.argv[2] || path.join(__dirname, '..', '..', 'src/folder.view3/usr/local/emhttp/plugins/folder.view3');
const read = (rel) => fs.readFileSync(path.join(plugin, rel), 'utf8');
const JQUERY = fs.readFileSync(require.resolve('jquery/dist/jquery.js'), 'utf8');

// The editor's markup, without the PHP and the page's own script tags
const pageHtml = () => {
    const page = read('Folder.page');
    const start = page.indexOf('<div class="canvas">');
    const end = page.indexOf('<script src="<?php autov(\'/plugins/folder.view3/scripts/debug.js\')');
    if (start < 0 || end < 0) throw new Error('Folder.page: editor markup not found');
    return page.slice(start, end).replace(/<\?(php|=)?[\s\S]*?\?>/g, '');
};

// Only Unraid's side is stubbed: read.php gives `folders`, read_info.php the containers (raw: name => more fields of a Docker entry; with
// type vm, VMs), and `answers` (file name => { status, body }) what a save gets back through jQuery's own $.post; any other gets {"success":true}
const openEditor = async ({ id, folders, containers, answers = {}, raw = {}, type = 'docker' }) => {
    const errors = [];
    // jsdom cannot leave the page: each try to (the editor going back to its tab) is counted instead
    let left = 0;
    const vc = new VirtualConsole();
    vc.on('error', (...a) => errors.push(a.map(String).join(' ')));
    vc.on('jsdomError', (e) => { if (/navigation/i.test(String(e.message))) left++; else errors.push(`jsdom: ${e.message}`); });
    const dom = new JSDOM(`<!doctype html><html><head></head><body>${pageHtml()}</body></html>`, {
        url: `http://tower.local/Docker/Folder?type=${type}&id=${id}`, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc,
    });
    const w = dom.window;
    // Run as a classic script, so folder.js's top-level let/const are reachable as on the page
    const run = (src) => new vm.Script(src).runInContext(dom.getInternalVMContext());
    // jsdom has no form.<name> lookup, which folder.js uses
    const form = w.document.querySelector('div.canvas > form');
    for (const n of new Set([...form.querySelectorAll('[name]')].map((x) => x.getAttribute('name')))) {
        Object.defineProperty(form, n, { configurable: true, get: () => form.elements.namedItem(n) });
    }
    w.eval(JQUERY);
    const $ = w.$;
    const info = Object.fromEntries(containers.map((Name) => [Name, type === 'vm' ? { name: Name, icon: '', uuid: `u-${Name}` }
        : { ...raw[Name], info: { Name, Config: { Image: raw[Name]?.info?.Config?.Image || `img/${Name}`, Labels: {} } } }]));
    $.get = (url) => {
        const d = $.Deferred();
        if (url.includes('/server/read.php')) d.resolve(JSON.stringify(folders));
        else if (url.includes('/server/read_info.php')) d.resolve(JSON.stringify(info));
        else d.reject({ status: 404 });
        return d;
    };
    const posts = [];
    const bodies = [];
    fakeXhr(w, (method, url, body) => {
        const name = url.split('/').pop();
        posts.push(name);
        bodies.push([name, body]);
        return answers[name] || { status: 200, body: '{"success":true}', type: 'application/json' };
    });
    w.fetch = async () => ({ json: async () => ({}) });
    $.i18n = (key) => key;
    run(scriptHelpers(read('langs/script.php')));
    // Unraid's dialog: what it was given, and the callback its OK button runs
    w.swal = (o, closed) => { w.swal.closed = closed || null; errors.push(`swal: ${JSON.stringify(o)}`); };
    $.fn.switchButton = function () { return this; };
    // page order: debug.js (fv3SwalError), then folder.js
    run(read('scripts/debug.js'));
    run(read('scripts/folder.js'));
    for (let i = 0; i < 200 && !run('fv3FolderLoaded') && !errors.length; i++) await new Promise((r) => setTimeout(r, 5));

    const doc = w.document;
    const row = (name) => {
        const cb = doc.querySelector(`table.sortable input.container-switch[value="${name}"]`);
        const tr = cb.closest('tr');
        const tag = tr.querySelector('.fv3-regex-held-tag, .fv3-regex-overlap-tag');
        return { held: tr.classList.contains('fv3-regex-held'), visible: tr.style.display !== 'none', checked: cb.checked, disabled: cb.disabled, tag: tag ? tag.title : '' };
    };
    const change = (input, on) => { input.checked = on; input.dispatchEvent(new w.Event('change', { bubbles: true })); };
    const toggle = doc.querySelector('.fv3-regex-held-toggle');
    return {
        errors, row, toggle, loaded: run('fv3FolderLoaded'),
        show: (on) => change(toggle.querySelector('input'), on),
        tick: (name, on = true) => change(doc.querySelector(`table.sortable input.container-switch[value="${name}"]`), on),
        // The warning under the regex field as shown; '' while it is hidden
        regexWarning: () => { const el = doc.getElementById('fv3-regex-warning'); return el.style.display === 'none' ? '' : el.textContent; },
        // Typing in the regex field calls updateRegex, which rebuilds the list
        typeRegex: (value) => { const input = doc.querySelector('input[name="regex"]'); input.value = value; run('updateRegex')(input); },
        // The Match select and Ignore case box, and a change to either as their onchange runs it (jsdom runs no inline handler)
        match: doc.querySelector('select[name="regex_match"]'),
        ignoreCase: doc.querySelector('input[name="regex_ignore_case"]'),
        setMatch: (value) => { doc.querySelector('select[name="regex_match"]').value = value; run('updateRegex')(form.regex); },
        setIgnoreCase: (on) => { doc.querySelector('input[name="regex_ignore_case"]').checked = on; run('updateRegex')(form.regex); },
        matchShown: () => doc.querySelector('select[name="regex_match"]').closest('div.basic').style.display !== 'none',
        // The folder the last Save sent to update.php
        savedFolder: () => JSON.parse(new w.URLSearchParams(bodies.filter(([n]) => n === 'update.php').pop()?.[1] || '').get('content') || 'null'),
        // Submits the form as Save does: the requests it sent, the dialogs it showed, whether it went back to the tab, and
        // whether it had once the dialog left up was closed
        save: async () => {
            const [sent, shown, before] = [posts.length, errors.length, left];
            w.swal.closed = null;
            await run('submitForm')(form);
            await new Promise((r) => setTimeout(r, 20));
            const result = { posts: posts.slice(sent), dialogs: errors.splice(shown), back: left > before };
            if (w.swal.closed) w.swal.closed();
            await new Promise((r) => setTimeout(r, 20));
            return { ...result, backOnceClosed: left > before };
        },
    };
};

let failed = 0;
const check = (label, ok, detail) => {
    if (ok) { console.log(`ok   ${label}`); return; }
    failed++;
    console.log(`FAIL ${label}${detail === undefined ? '' : ' — ' + JSON.stringify(detail)}`);
};

(async () => {
    const folders = {
        A: { name: 'Apps', regex: '', containers: [] },
        B: { name: 'Photos', regex: '^immich', containers: [] },
        C: { name: 'Everything', regex: '^', containers: [] },
    };
    const e = await openEditor({ id: 'A', folders, containers: ['immich_server', 'immich_postgres', 'plex', 'sonarr'] });
    check('the editor loads without errors', e.loaded && e.errors.length === 0, e.errors);

    check('rows held by a specific regex are hidden', e.row('immich_server').held && !e.row('immich_server').visible && !e.row('immich_postgres').visible);
    check('rows only a catch-all matches stay shown', !e.row('plex').held && e.row('plex').visible && e.row('sonarr').visible);
    check('a held row\'s tag names the folder and its regex, with nothing more for a Name match', e.row('immich_server').tag.endsWith('\nPhotos: ^immich'), e.row('immich_server').tag);
    check('the tick box shows, with the held count', !e.toggle.hidden && e.toggle.querySelector('.fv3-regex-held-count').textContent === '(2)', e.toggle.textContent);
    e.show(true);
    check('the tick box shows the held rows', e.row('immich_server').visible && e.row('immich_postgres').visible);

    e.tick('immich_server');
    e.show(false);
    check('a held row ticked here stays shown with the box off', e.row('immich_server').visible && !e.row('immich_postgres').visible);

    e.typeRegex('^plex');
    const ticked = e.row('immich_server');
    check('a regex edit rebuilds the list and resets the tick', ticked.held && !ticked.checked, ticked);
    check('the held row ticked before the regex edit stays shown', ticked.visible, ticked);
    check('a held row never ticked stays hidden after the regex edit', !e.row('immich_postgres').visible);
    check("the edited regex captures its match", e.row('plex').checked && e.row('plex').disabled, e.row('plex'));
    check('no errors after the edits', e.errors.length === 0, e.errors);

    const editor = (answers) => openEditor({ id: 'A', folders, containers: ['plex', 'sonarr'], answers });
    const saved = await (await editor({})).save();
    check('Save sends the folder, then the start-order sync, and goes back to the tab',
        saved.posts.join() === 'update.php,sync_order.php' && saved.dialogs.length === 0 && saved.back, saved);
    // Unraid before 7.4 answers a POST with a stale csrf_token with an empty 200
    const dropped = await (await editor({ 'update.php': { status: 200, body: '' } })).save();
    check('a Save that Unraid dropped says so, sends no sync, and stays in the editor',
        dropped.posts.join() === 'update.php' && dropped.dialogs.length === 1 && !dropped.backOnceClosed && dropped.dialogs[0].includes('"type":"error"')
        && dropped.dialogs[0].includes('Could not save the folder: Unraid did not accept the request. Reload the page and try again.'), dropped);
    // a signed-out page: Unraid redirects the POST to its login page, which comes back as a 200
    const signedOut = await (await editor({ 'update.php': { status: 200, body: '<!DOCTYPE html><html><body>Login</body></html>', type: 'text/html' } })).save();
    check('a Save that got the login page back says so, sends no sync, and stays in the editor',
        signedOut.posts.join() === 'update.php' && signedOut.dialogs.length === 1 && !signedOut.backOnceClosed && signedOut.dialogs[0].includes('"type":"error"')
        && signedOut.dialogs[0].includes('Could not save the folder: Unraid did not accept the request. Reload the page and try again.'), signedOut);
    // Unraid 7.4 answers the stale csrf_token itself
    const stale74 = await (await editor({ 'update.php': { status: 403, body: '{"error":"wrong csrf_token"}', type: 'application/json' } })).save();
    check('a Save that Unraid 7.4 refused for its csrf_token says to reload, not "wrong csrf_token"',
        stale74.posts.join() === 'update.php' && stale74.dialogs.length === 1 && !stale74.backOnceClosed && stale74.dialogs[0].includes('"type":"error"')
        && stale74.dialogs[0].includes('Could not save the folder: Unraid did not accept the request. Reload the page and try again.'), stale74);
    const refused = await (await editor({ 'update.php': { status: 500, body: '{"error":"docker.json is unreadable"}', type: 'application/json' } })).save();
    check('a refused Save shows the server\'s reason and stays in the editor',
        refused.posts.join() === 'update.php' && refused.dialogs.length === 1 && !refused.backOnceClosed && refused.dialogs[0].includes('"type":"error"')
        && refused.dialogs[0].includes('Could not save the folder: docker.json is unreadable'), refused);
    const unsynced = await (await editor({ 'sync_order.php': { status: 503, body: '{"error":"the autostart file could not be written"}', type: 'application/json' } })).save();
    check('a Save whose start-order sync was refused warns with the reason, and goes back to the tab only once that warning is closed',
        unsynced.posts.join() === 'update.php,sync_order.php' && unsynced.dialogs.length === 1 && !unsynced.back && unsynced.backOnceClosed
        && unsynced.dialogs[0].includes('"type":"warning"') && unsynced.dialogs[0].includes('Saved, but the Docker start order could not be updated: the autostart file could not be written'), unsynced);

    const bad = await openEditor({ id: 'A', folders: { ...folders, A: { name: 'Apps', regex: '(plex', containers: [] } }, containers: ['plex', 'sonarr'] });
    const badSaved = "The folder can't be saved until the regex is fixed: Invalid regular expression: /(plex/: Unterminated group";
    check('a saved regex that does not compile shows its error under the field when the editor opens, and takes nothing',
        bad.errors.length === 0 && bad.regexWarning() === badSaved && !bad.row('plex').checked, { warning: bad.regexWarning(), errors: bad.errors });
    const badSave = await bad.save();
    check('Apply with that regex shows the same error, sends nothing and stays in the editor',
        badSave.posts.length === 0 && badSave.dialogs.length === 1 && badSave.dialogs[0].includes('"type":"error"')
        && badSave.dialogs[0].includes(badSaved) && !badSave.backOnceClosed, badSave);
    bad.typeRegex('');
    check('clearing the field hides the warning', bad.regexWarning() === '', bad.regexWarning());
    bad.typeRegex('[');
    check('typing a regex that does not compile shows its error',
        bad.regexWarning() === "The folder can't be saved until the regex is fixed: Invalid regular expression: /[/: Unterminated character class", bad.regexWarning());
    bad.typeRegex('^plex');
    check('fixing the regex hides the warning and the regex captures its match', bad.regexWarning() === '' && bad.row('plex').checked, bad.regexWarning());
    const fixedSave = await bad.save();
    check('Apply then saves and goes back to the tab',
        fixedSave.posts.join() === 'update.php,sync_order.php' && fixedSave.dialogs.length === 0 && fixedSave.back, fixedSave);

    // Match and Ignore case: shown as saved, each change re-picks the rows, and Save sends both
    const net = (mode) => ({ HostConfig: { NetworkMode: mode }, NetworkSettings: { Networks: { [mode]: {} } } });
    const m = await openEditor({ id: 'A', folders: { A: { name: 'Apps', regex: '^proxynet$', regexMatch: 'network', regexIgnoreCase: true, containers: [] },
        P: { name: 'Proxy', regex: '^BR0$', regexMatch: 'network', regexIgnoreCase: true, containers: [] } }, containers: ['swag', 'sonarr', 'vpn'], raw: { swag: net('proxynet'), vpn: net('br0') } });
    check('the editor shows the saved Match and Ignore case', m.loaded && m.match.value === 'network' && m.ignoreCase.checked && m.matchShown(), [m.match.value, m.ignoreCase.checked, m.errors]);
    check('the saved Match picks its container (swag, on proxynet)', m.row('swag').checked && m.row('swag').disabled && !m.row('sonarr').checked, [m.row('swag'), m.row('sonarr')]);
    check('a container another folder\'s Match holds is hidden as held (vpn, on br0)', m.row('vpn').held && !m.row('vpn').visible, m.row('vpn'));
    check('its tag says how that folder matched it', m.row('vpn').tag.endsWith('\nProxy: ^BR0$ (Network, Ignore case)'), m.row('vpn').tag);
    check('the page runs updateRegex when Match or Ignore case changes',
        m.match.getAttribute('onchange') === 'updateRegex(this.form.regex)' && m.ignoreCase.getAttribute('onchange') === 'updateRegex(this.form.regex)');
    m.setMatch('name');
    check('Match Name: ^proxynet$ picks no container', !m.row('swag').checked && !m.row('sonarr').checked, [m.row('swag'), m.row('sonarr')]);
    m.typeRegex('^SONARR$');
    check('with Ignore case ^SONARR$ picks sonarr', m.row('sonarr').checked && m.row('sonarr').disabled, m.row('sonarr'));
    m.setIgnoreCase(false);
    check('without it, ^SONARR$ picks nothing', !m.row('sonarr').checked, m.row('sonarr'));
    m.setIgnoreCase(true);
    const mSaved = (await m.save(), m.savedFolder());
    check('Save sends the regex with its Match and Ignore case', mSaved?.regex === '^SONARR$' && mSaved?.regexMatch === 'name' && mSaved?.regexIgnoreCase === true, mSaved);

    const old = await openEditor({ id: 'A', folders: { A: { name: 'Apps', regex: '^sonarr$', containers: [] } }, containers: ['sonarr'] });
    check('a folder saved without them opens on Name with Ignore case off', old.match.value === 'name' && !old.ignoreCase.checked && old.row('sonarr').checked, [old.match.value, old.ignoreCase.checked]);
    const oldSaved = (await old.save(), old.savedFolder());
    check('and saves Name, case-sensitive', oldSaved?.regexMatch === 'name' && oldSaved?.regexIgnoreCase === false, oldSaved);

    const v = await openEditor({ type: 'vm', id: 'L', folders: { L: { name: 'Lab', regex: '^LAB', regexMatch: 'network', regexIgnoreCase: true, containers: [] },
        W: { name: 'Web', regex: '^web$', regexMatch: 'network', containers: [] } }, containers: ['lab-1', 'web'] });
    check('a VM folder: no Match select, Ignore case applies to the name', v.loaded && !v.matchShown() && v.row('lab-1').checked && !v.row('web').checked && v.errors.length === 0,
        [v.matchShown(), v.row('lab-1'), v.errors]);
    const vSaved = (await v.save(), v.savedFolder());
    check('a VM folder saves Match as Name', vSaved?.regexMatch === 'name' && vSaved?.regexIgnoreCase === true, vSaved);
    check('another VM folder\'s tag shows no Match: its regex read the name', v.row('web').held && v.row('web').tag.endsWith('\nWeb: ^web$'), v.row('web'));

    console.log(failed ? `\n${failed} FAILED` : '\nall passed');
    process.exit(failed ? 1 : 0);
})();
