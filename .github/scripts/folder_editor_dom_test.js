// node .github/scripts/folder_editor_dom_test.js [plugin-dir] — the folder editor's regex-held rows, its regex warning, its highlight colours and its Save, run through the real Folder.page and folder.js in jsdom (npm ci in this folder first)
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { JSDOM, VirtualConsole } = require('jsdom');
const { fakeXhr, scriptHelpers, spokenName } = require('./preview_pages_harness.js');

const plugin = process.argv[2] || path.join(__dirname, '..', '..', 'src/folder.view3/usr/local/emhttp/plugins/folder.view3');
const read = (rel) => fs.readFileSync(path.join(plugin, rel), 'utf8');
const JQUERY = fs.readFileSync(require.resolve('jquery/dist/jquery.js'), 'utf8');

// Unraid's own .orange-text
const ORANGE = '#e68a00';

// The editor's markup and its custom action dialog, without the PHP and the page's own script tags
const pageHtml = () => {
    const page = read('Folder.page');
    const start = page.indexOf('<div class="canvas">');
    if (start < 0 || !page.includes('<div class="templateDialogCustomAction"')) throw new Error('Folder.page: editor markup not found');
    return page.slice(start).replace(/<script[\s\S]*?<\/script>/g, '').replace(/<\?(php|=)?[\s\S]*?\?>/g, '');
};

// Only Unraid's side is stubbed: read.php gives `folders`, read_info.php the containers (raw: name => more fields of a Docker entry; with
// type vm, VMs), `settings` settings.json, and `answers` (file name => { status, body }) what a save gets back through jQuery's own $.post, {"success":true} if not named. No id: a new folder
const openEditor = async ({ id, folders, containers, answers = {}, raw = {}, type = 'docker', settings = {} }) => {
    const errors = [];
    // jsdom cannot leave the page: each try to (the editor going back to its tab) is counted instead
    let left = 0, returned = 0;
    const vc = new VirtualConsole();
    vc.on('error', (...a) => errors.push(a.map(String).join(' ')));
    vc.on('jsdomError', (e) => { if (/navigation/i.test(String(e.message))) left++; else errors.push(`jsdom: ${e.message}`); });
    const dom = new JSDOM(`<!doctype html><html><head><style>.orange-text { color: ${ORANGE}; }</style></head><body>${pageHtml()}</body></html>`, {
        url: `http://tower.local/Docker/Folder?type=${type}${id === undefined ? '' : `&id=${id}`}`, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc,
    });
    const w = dom.window;
    Object.assign(w, { visualViewport: { offsetTop: 0, height: 900, scale: 1 }, scrollBy: () => {} });
    // Run as a classic script, so folder.js's top-level let/const are reachable as on the page
    const run = (src) => new vm.Script(src).runInContext(dom.getInternalVMContext());
    // jsdom has no form.<name> lookup, which folder.js uses (use_global_defaults is a box folder.js itself adds)
    const form = w.document.querySelector('div.canvas > form');
    for (const n of new Set(['use_global_defaults', ...[...form.querySelectorAll('[name]')].map((x) => x.getAttribute('name'))])) {
        Object.defineProperty(form, n, { configurable: true, get: () => form.elements.namedItem(n) });
    }
    w.eval(JQUERY);
    const $ = w.$;
    const info = Object.fromEntries(containers.map((Name) => [Name, type === 'vm' ? { name: Name, icon: '', uuid: `u-${Name}` }
        : { ...raw[Name], info: { Name, SavedIcon: raw[Name]?.info?.SavedIcon, Config: { Image: raw[Name]?.info?.Config?.Image || `img/${Name}`, Labels: raw[Name]?.info?.Config?.Labels || {} } } }]));
    $.get = (url) => {
        const d = $.Deferred();
        if (url.includes('/server/read.php')) d.resolve(JSON.stringify(folders));
        else if (url.includes('/server/read_info.php')) d.resolve(JSON.stringify(info));
        else if (url.includes('/server/read_settings.php') && w.fv3tSettings) d.resolve(JSON.stringify(w.fv3tSettings));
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
    // null: the server cannot read them
    w.fv3tSettings = settings;
    w.fetch = async (url) => (String(url).includes('read_settings.php') ? new Response(w.fv3tSettings ? JSON.stringify(w.fv3tSettings) : '', { status: w.fv3tSettings ? 200 : 500 }) : new Response('{}'));
    $.i18n = (key) => key;
    run(scriptHelpers(read('langs/script.php')));
    // Unraid's dialog: what it was given, and `close`, which tells the callback of OK, and of Escape as SweetAlert's handleCancel does
    w.swal = (o, closed) => {
        errors.push(`swal: ${JSON.stringify(o)}`);
        w.swal.close = (ok) => { if (closed && (ok || (o.allowEscapeKey !== false && /^function\([^)]/.test(String(closed).replace(/\s/g, ''))))) closed(ok); };
    };
    $.fn.switchButton = function () { return this; };
    $.fn.multiselect = function () { return this; };
    // jQuery UI's dialog: its buttons alone
    $.fn.dialog = function (o) { if (o.buttons) w.dialogButtons = { on: this, ...o.buttons }; return this; };
    $.fx.off = true;
    // page order: debug.js (fv3SwalError), form-fields.js, then folder.js
    run(read('scripts/debug.js'));
    run(read('scripts/form-fields.js'));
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
    // Runs an element's own on*= attribute, as the browser would (jsdom runs none here)
    const inline = (el, attr) => run(`(function (event) { ${el.getAttribute(attr)} })`).call(el, { preventDefault() {} });
    const shown = (el) => { for (let x = el; x; x = x.parentElement) if (x.style.display === 'none') return false; return true; };
    return {
        doc, errors, row, toggle, inline, loaded: run('fv3FolderLoaded'),
        show: (on) => change(toggle.querySelector('input'), on),
        tick: (name, on = true) => change(doc.querySelector(`table.sortable input.container-switch[value="${name}"]`), on),
        // The warning under the regex field as shown; '' while it is hidden
        regexWarning: () => { const el = doc.getElementById('fv3-regex-warning'); return el.style.display === 'none' ? '' : el.textContent; },
        // Typing in the regex field calls updateRegex, which rebuilds the list
        typeRegex: (value) => { const input = doc.querySelector('input[name="regex"]'); input.value = value; run('updateRegex')(input); },
        // One dragover with <name>'s row held: how often the row was put in a place
        dragStep: (name) => {
            const row = [...doc.querySelectorAll('.item[draggable="true"]')].find((r) => r.querySelector('.container-switch').value === name);
            const seen = new w.MutationObserver(() => {});
            seen.observe(row.parentElement, { childList: true });
            row.classList.add('dragging');
            row.dispatchEvent(new w.MouseEvent('dragover', { bubbles: true, cancelable: true, clientY: 0 }));
            row.classList.remove('dragging');
            return seen.takeRecords().filter((r) => [...r.addedNodes].includes(row)).length;
        },
        // The Match select and Ignore case box, and a change to either as their onchange runs it (jsdom runs no inline handler)
        match: doc.querySelector('select[name="regex_match"]'),
        ignoreCase: doc.querySelector('input[name="regex_ignore_case"]'),
        setMatch: (value) => { doc.querySelector('select[name="regex_match"]').value = value; run('updateRegex')(form.regex); },
        setIgnoreCase: (on) => { doc.querySelector('input[name="regex_ignore_case"]').checked = on; run('updateRegex')(form.regex); },
        matchShown: () => doc.querySelector('select[name="regex_match"]').closest('div.basic').style.display !== 'none',
        // A click on a switch: its own onchange, then the page's listener
        flip: (name, on = true) => { form[name].checked = on; inline(form[name], 'onchange'); form[name].dispatchEvent(new w.Event('change', { bubbles: true })); },
        // A highlight colour's row: the colour its picker shows, or null while the row is hidden; pick and reset as a user does them
        picker: (name) => { const el = form[`${name}_picker`]; return shown(el) ? el.value : null; },
        pick: (name, color) => { const el = form[`${name}_picker`]; el.value = color; inline(el, 'oninput'); el.dispatchEvent(new w.Event('input', { bubbles: true })); },
        reset: (name) => inline(form[`${name}_picker`].nextElementSibling, 'onclick'),
        shows: (name) => shown(form[name]),
        setName: (value) => { form.name.value = value; },
        useDefaults: async () => { form.use_global_defaults.checked = true; await run('fv3ToggleGlobalDefaults')(true); },
        usesDefaults: () => form.use_global_defaults.checked,
        // The button a browser clicks when Enter is pressed in a text field: the form's first submit button, shown or not
        enter: () => [...form.elements].find((el) => el.type === 'submit').value,
        settingsRead: (on) => { w.fv3tSettings = on ? settings : null; },
        // The rows as drawn, with what they are switched to: "name", "name hidden", "(name)" for one not in the folder
        rows: () => [...doc.querySelectorAll('table.sortable input.container-switch')].map((el) => (el.checked ? `${el.value}${el.closest('tr').querySelector('.preview-switch').checked ? ' hidden' : ''}` : `(${el.value})`)).join(', '),
        hide: (name, on = true) => change(doc.querySelector(`table.sortable input.preview-switch[value="${name}"]`), on),
        // A drag of <name>'s row to the top of the list
        toTop: (name) => { const tr = doc.querySelector(`table.sortable input.container-switch[value="${name}"]`).closest('tr'); tr.parentElement.prepend(tr); },
        // The control of <name>'s row that a selector finds; a key event where the focus is
        at: (name, selector) => doc.querySelector(`table.sortable input.container-switch[value="${name}"]`).closest('tr').querySelector(selector),
        key: (key, type = 'keydown', init = {}) => doc.activeElement.dispatchEvent(new w.KeyboardEvent(type, { key, ...init, bubbles: true, cancelable: true })),
        // <name>'s row dragged as a browser tells it; 'hold' is a finger resting, 'tap' one too short for that. The rows have no height in jsdom: 0 is the first one, over 0 below the last
        drag: async (name, events, clientY) => {
            for (const type of events) {
                const rest = { hold: 320, tap: 100 }[type];
                if (rest) { await new Promise((held) => { setTimeout(held, rest); }); continue; }
                const e = Object.assign(new w.Event(type, { bubbles: true, cancelable: true }), { clientY, touches: [{ clientX: 0, clientY }] });
                doc.querySelector(`table.sortable input.container-switch[value="${name}"]`).closest('tr').dispatchEvent(e);
            }
        },
        // Apply clicked twice, as fast as a double click does, and once more while the tab's page is still loading
        saveTwice: async () => { const before = posts.length; await Promise.all([run('submitForm')(form), run('submitForm')(form)]); await run('submitForm')(form); return posts.slice(before); },
        // The members the folder the last Save sent has once a VMs page has loaded: the page's own rename detection
        afterPageLoad() {
            if (!w.fv3ResolveRenamedContainers) run(read('scripts/include/customEvents.js'));
            const all = { ...JSON.parse(JSON.stringify(folders)), [id]: this.savedFolder() };
            w.fv3ResolveRenamedContainers(all, info, type);
            return all[id].containers.join();
        },
        // A custom action's dialog: the containers it offers, a chosen one marked with *, and what its Save makes of the action
        action: (n) => {
            run('customAction')(n);
            return [...doc.querySelectorAll('.dialogCustomAction [name="action_elements"] option')].map((o) => (o.selected ? '*' : '') + o.textContent).join(', ');
        },
        saveAction: () => { w.dialogButtons.Save.call(w.dialogButtons.on); },
        // The folder the last Save sent
        savedFolder: () => JSON.parse(new w.URLSearchParams(bodies.filter(([n]) => ['update.php', 'create.php'].includes(n)).pop()?.[1] || '').get('content') || 'null'),
        // Submits the form as Save does: the requests it sent, the dialogs it showed, whether it went back to the tab, and
        // whether it had once the dialog left up was closed
        save: async (close = 'OK') => {
            // jsdom never leaves the page: a Save after one that did starts as the browser's Back does
            if (left > returned) w.dispatchEvent(new w.Event('pageshow'));
            returned = left;
            const [sent, shown, before] = [posts.length, errors.length, left];
            w.swal.close = null;
            await run('submitForm')(form);
            await new Promise((r) => setTimeout(r, 20));
            const result = { posts: posts.slice(sent), dialogs: errors.splice(shown), back: left > before };
            if (w.swal.close) w.swal.close(close === 'OK');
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
    // Each key typed in the regex field builds the rows again
    for (const value of ['s', 'so', 'son', '']) e.typeRegex(value);
    check('one step of a drag moves the row once, after more typing in the regex field too', e.dragStep('sonarr') === 1, e.dragStep('sonarr'));
    check('the tick box shows, with the held count', !e.toggle.hidden && e.toggle.querySelector('.fv3-regex-held-count').textContent === '(2)', e.toggle.textContent);
    e.show(true);
    check('the tick box shows the held rows', e.row('immich_server').visible && e.row('immich_postgres').visible);

    e.tick('immich_server');
    e.show(false);
    check('a held row ticked here stays shown with the box off', e.row('immich_server').visible && !e.row('immich_postgres').visible);

    e.typeRegex('^plex');
    const ticked = e.row('immich_server');
    check('a held row ticked before a regex edit stays ticked and shown', ticked.checked && !ticked.disabled && ticked.visible, ticked);
    check('a held row never ticked stays hidden after the regex edit', !e.row('immich_postgres').visible);
    check("the edited regex captures its match", e.row('plex').checked && e.row('plex').disabled, e.row('plex'));
    check('no errors after the edits', e.errors.length === 0, e.errors);

    // What the user switched and dragged, through each key typed in the regex field
    {
        const own = { A: { name: 'Apps', regex: '', containers: ['web', 'db', 'cache'], hidden_preview: ['db'] } };
        const ed = await openEditor({ id: 'A', folders: own, containers: ['cache', 'db', 'plex', 'sonarr', 'web'] });
        check('a folder opens on its members in their order, then the rest by name', ed.rows() === 'web, db hidden, cache, (plex), (sonarr)', ed.rows());
        ed.tick('web', false); ed.tick('sonarr'); ed.hide('cache'); ed.toTop('cache');
        for (const value of ['p', 'pl', 'plex']) ed.typeRegex(value);
        const typed = ed.rows();
        check('switches and order set before typing a regex are still set after it', typed === 'plex, cache hidden, db hidden, sonarr, (web)', typed);
        ed.hide('plex');
        ed.typeRegex('ple('); ed.typeRegex('ple');
        check('a row the regex picks keeps its Hide preview while the regex does not compile', ed.rows() === 'plex hidden, cache hidden, db hidden, sonarr, (web)', ed.rows());
        ed.tick('cache', false); ed.tick('cache');
        ed.typeRegex('');
        check('a row switched off and on again starts without Hide preview, after a regex edit too', ed.rows() === 'cache, db hidden, sonarr, (plex), (web)', ed.rows());
        await ed.save();
        const s = ed.savedFolder();
        check('Save sends what the table shows', JSON.stringify([s.containers, s.hidden_preview]) === '[["cache","db","sonarr"],["db"]]', s);
    }
    // The order and the folder's icon without a pointer
    {
        const folders = { A: { name: 'Apps', regex: '', containers: ['web', 'db'] }, B: { name: 'B', regex: '^held', containers: [] } };
        const address = 'https://icons.example/db"1".png';
        const ed = await openEditor({ id: 'A', folders, containers: ['cache', 'db', 'held', 'web'], raw: { db: { info: { SavedIcon: '/state/db-icon.png', Config: { Labels: { 'net.unraid.docker.icon': address } } } } } });
        const place = (name) => ['role', 'tabindex', 'aria-label', 'aria-valuetext', 'aria-valuenow', 'aria-valuemax'].map((at) => ed.at(name, '.fv3-row-handle').getAttribute(at)).join(' ');
        const opened = ['web', 'db', 'cache'].map(place).join(', ');
        check('each row on screen has a handle the keyboard reaches, which says whose place it sets and which place that is',
            opened === 'spinbutton 0 Order: web 1 / 3 3 3, spinbutton 0 Order: db 2 / 3 2 3, spinbutton 0 Order: cache 3 / 3 1 3', [opened, ed.rows()]);
        const handle = ed.at('cache', '.fv3-row-handle');
        const steps = [];
        handle.focus();
        for (const key of ['ArrowDown', 'ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowDown']) { ed.key(key); steps.push(`${ed.rows().replace(', (held)', '')} ${handle.getAttribute('aria-valuetext')} ${ed.doc.activeElement === handle}`); }
        check('the arrows move the row one place, not past the ends nor to a hidden row, and it keeps the focus', steps.join('; ')
            === 'web, db, (cache) 3 / 3 true; web, (cache), db 2 / 3 true; (cache), web, db 1 / 3 true; (cache), web, db 1 / 3 true; web, (cache), db 2 / 3 true', steps);
        for (const held of ['altKey', 'ctrlKey', 'metaKey']) ed.key('ArrowUp', 'keydown', { [held]: true });
        check('with Alt, Ctrl or Meta held they leave the row', ed.rows() === 'web, (cache), db, (held)', ed.rows());
        const [mouse, finger] = [['dragstart', 'dragover', 'dragend'], ['touchstart', 'hold', 'touchmove', 'touchend']];
        for (const [how, name, events, to, want] of [['mouse', 'db', mouse, 0, 'db 1 / 3, web 2 / 3, cache 3 / 3'], ['touch', 'web', finger, 0, 'web 1 / 3, db 2 / 3, cache 3 / 3'],
            ['mouse to the end', 'web', mouse, 1, 'db 1 / 3, cache 2 / 3, web 3 / 3'], ['touch without a hold', 'cache', finger.map((type) => (type === 'hold' ? 'tap' : type)), 0, 'db 1 / 3, cache 2 / 3, web 3 / 3'],
            ['touch to the end', 'cache', finger, 1, 'db 1 / 3, web 2 / 3, cache 3 / 3'], ['mouse back to the top', 'web', mouse, 0, 'web 1 / 3, db 2 / 3, cache 3 / 3']]) {
            await ed.drag(name, events, to);
            const places = want.split(', ').map((row) => row.split(' ')[0]).map((row) => `${row} ${ed.at(row, '.fv3-row-handle').getAttribute('aria-valuetext')}`).join(', ');
            check(`after a drag by ${how} each handle says the new place`, places === want, [places, ed.rows()]);
        }
        ed.toTop('held');
        await ed.drag('db', mouse, 0);
        check('a row dragged to the top goes in front of the first one on screen, not of a hidden one', ed.rows() === '(held), db, web, (cache)', ed.rows());
        await ed.drag('web', mouse, 0);
        ed.at('cache', '.fv3-row-handle').focus();
        ed.key('ArrowUp');
        ed.tick('cache');
        await ed.save();
        check('Save sends the order set by keyboard', ed.savedFolder().containers.join() === 'web,cache,db', ed.savedFolder().containers);

        const icon = ed.at('db', 'span[role="button"]');
        const field = ed.doc.querySelector('div.canvas > form').icon;
        let set = 0;
        icon.addEventListener('click', () => ed.inline(icon, 'onclick'));
        ed.doc.defaultView.jQuery(field).on('input', () => { if (field.value === address) set++; field.value = ''; });
        icon.focus();
        const pressed = ['Enter', ' ', 'a'].map((key) => { ed.key(key); ed.key(key, 'keydown', { repeat: true }); ed.key(key, 'keyup'); return set; });
        check("a row's picture is a button that says what it does, and Enter and Space each set its own address as the folder's icon, once", icon.getAttribute('aria-label') === "Use as the folder's icon: db"
            && ed.doc.activeElement === icon && `${icon.tabIndex} ${pressed}` === '0 1,2,2', [icon.outerHTML.slice(0, 200), pressed]);
    }
    // A Compose stack that is down has no containers: they are still the folder's
    for (const [type, known, raw] of [['docker', 'containerImages', 'img/web'], ['vm', 'containerIds', 'u-web']]) {
        const own = { A: { name: 'Apps', regex: '', containers: ['web', 'gone <1>', 'db'], hidden_preview: ['gone <1>'], [known]: { web: raw, 'gone <1>': 'its-own' } } };
        const ed = await openEditor({ id: 'A', type, folders: own, containers: ['db', 'web', 'plex'] });
        const tag = ed.doc.querySelectorAll('.fv3-absent-tag');
        check(`${type}: a member that does not exist now is shown in its place, and only it is marked`, ed.rows() === 'web, gone <1> hidden, db, (plex)' && tag.length === 1
            && tag[0].closest('tr').textContent.includes('gone <1>') && tag[0].textContent.trim() === 'Does not exist now', [ed.rows(), ed.errors]);
        ed.typeRegex('x'); ed.typeRegex('');
        await ed.save();
        const s = ed.savedFolder();
        check(`${type}: a Save keeps it, its place, its Hide preview and what it is known by`, JSON.stringify([s.containers, s.hidden_preview, s[known]['gone <1>'], s[known].web]) === JSON.stringify([['web', 'gone <1>', 'db'], ['gone <1>'], 'its-own', raw]), s);
        ed.tick('gone <1>', false);
        await ed.save();
        check(`${type}: switched off, it leaves the folder`, ed.savedFolder().containers.join() === 'web,db' && !ed.savedFolder().hidden_preview.length && !('gone <1>' in ed.savedFolder()[known]), ed.savedFolder());
        ed.typeRegex('gone');
        check(`${type}: and a regex does not pick it up again`, ed.rows() === 'web, db, (plex)', ed.rows());
    }
    // What is saved of each member: its image, or a VM's UUID, by which the VMs page finds a renamed one
    {
        const redis = { info: { Config: { Image: 'redis' } } };
        const ed = await openEditor({ id: 'A', containers: ['app', 'cache', 'spare'], raw: { cache: redis, spare: redis },
            folders: { A: { name: 'Apps', regex: '', containers: ['gone', 'cache'], containerImages: { gone: 'redis', cache: 'redis:6' } } } });
        ed.tick('cache', false);
        ed.tick('app');
        await ed.save();
        check('Save keeps the image of a member that is missing, adds the one of a new member and drops the one of a member switched off',
            JSON.stringify(ed.savedFolder().containerImages) === '{"app":"img/app","gone":"redis"}' || JSON.stringify(ed.savedFolder().containerImages) === '{"gone":"redis","app":"img/app"}', ed.savedFolder());
        const vm = await openEditor({ id: 'A', type: 'vm', containers: ['new'], folders: { A: { name: 'Apps', regex: '', containers: ['old'], containerIds: { old: 'u-new' } } } });
        await vm.save();
        check('a missing VM keeps its UUID: its rename is found', vm.afterPageLoad() === 'new', vm.savedFolder());
    }
    // Members a regex or a label takes in have no row while they do not exist
    {
        const actions = [{ name: 'Restart', type: 0, conatiners: ['app-1', 'app-<2>', 'own'], action: 0, modes: 0, script_icon: 'fa-cogs' }];
        const ed = await openEditor({ id: 'A', containers: ['app-1', 'app-3', 'plex'], folders: { A: { name: 'Apps', regex: '^app-', containers: ['own'], hidden_preview: ['app-<2>', 'app-1', 'plex'], actions } } });
        ed.doc.querySelector('table.sortable input.preview-switch[value="app-1"]').checked = false;
        const offered = ed.action(0);
        check('a custom action offers those it has, marked as missing', offered === '*own (Does not exist now), *app-1, app-3, *app-<2> (Does not exist now)', [offered, ed.errors]);
        ed.saveAction();
        await ed.save();
        const s = ed.savedFolder();
        check('a Save keeps their Hide preview and their place in the custom action', JSON.stringify([s.hidden_preview, s.actions[0].conatiners.sort()]) === '[["app-<2>"],["app-1","app-<2>","own"]]', s);
        check('and does not make them members of their own', s.containers.join() === 'own', s.containers);
        ed.typeRegex('^app-1');
        ed.tick('own', false);
        ed.typeRegex('^app-');
        check('a member switched off is not offered to it, after a regex edit too', ed.action(0) === '*app-1, app-3, *app-<2> (Does not exist now)', ed.action(0));
        const lent = await openEditor({ id: 'A', containers: ['app-1', 'app-<2>', 'own'], folders: { A: { name: 'Apps', regex: '^app-', containers: ['own'], hidden_preview: ['app-<2>'], actions }, B: { name: 'B', regex: '', containers: ['app-<2>'] } } });
        check('nor is a container that is in another folder now, or it would be marked as missing', lent.action(0) === '*own, *app-1', [lent.action(0), lent.errors]);
    }
    {
        const fresh = await openEditor({ containers: ['plex'], folders: {} });
        fresh.setName('New');
        const twice = await fresh.saveTwice();
        check('a double click on Apply creates the folder once', twice.join() === 'create.php,sync_order.php', twice);
        const refusedOnce = await openEditor({ containers: ['plex'], folders: {}, answers: { 'create.php': { status: 500, body: '{"error":"no"}', type: 'application/json' } } });
        refusedOnce.setName('New');
        await refusedOnce.save();
        const again = await refusedOnce.save();
        check('after a refused Save, Apply works again', again.posts.join() === 'create.php', again);
    }
    // The Defaults tab's settings cannot be read
    {
        const blind = await openEditor({ containers: ['plex'], folders: {}, settings: null });
        const kept = await blind.save();
        check('without them the editor says that it could not load, and does not save', !blind.loaded && kept.posts.length === 0 && kept.dialogs.length === 1 && kept.dialogs[0].includes('could not be loaded'), [blind.loaded, blind.errors, kept]);
        const ed = await openEditor({ id: 'A', folders, containers: ['plex'] });
        ed.settingsRead(false);
        await ed.useDefaults();
        const said = ed.errors.filter((x) => x.startsWith('swal')).join();
        check('Use Global Defaults without them says so and is off again', !ed.usesDefaults() && said.includes('Could not load the settings.'), [ed.usesDefaults(), ed.errors]);
    }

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

    const escaped = await editor({ 'sync_order.php': { status: 503, body: '{"error":"no"}', type: 'application/json' } });
    check('closed with Escape it goes back too', (await escaped.save('Escape')).backOnceClosed);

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

    // The colour rows under the two highlight switches
    const NAME = 'preview_update_color', FOLDER = 'preview_update_folder_color';
    const colours = async (ed) => { await ed.save(); const s = ed.savedFolder().settings; return [s[FOLDER], s[NAME]].join('|'); };
    const pickers = (ed) => [ed.picker(FOLDER), ed.picker(NAME)].join('|');
    const edit = (own, settings, type) => openEditor({ id: 'A', type, settings, containers: ['plex'], folders: { A: { name: 'Apps', regex: '', containers: [], settings: { preview: 1, ...own } } } });
    const ON = { preview_update: true, preview_update_folder: true };
    {
        const ed = await edit({});
        check('with both switches off, neither colour row shows', pickers(ed) === '|' && ed.errors.length === 0, [pickers(ed), ed.errors]);
        ed.flip('preview_update_folder');
        check('switching on the folder name shows its colour row alone, on the orange it would be drawn in', pickers(ed) === `${ORANGE}|`, pickers(ed));
        ed.flip('preview_update');
        check('switching on the container names shows theirs too', pickers(ed) === `${ORANGE}|${ORANGE}`, pickers(ed));
        ed.flip('preview_update_folder', false);
        check('switching the folder name off hides its row', pickers(ed) === `|${ORANGE}`, pickers(ed));
        check('a Save with nothing picked saves no colour, not the orange shown', await colours(ed) === '|', await colours(ed));
    }
    {
        const ed = await edit(ON);
        ed.pick(NAME, '#00aa00');
        check('a picked colour is saved, for its own names only', await colours(ed) === '|#00aa00', await colours(ed));
        const again = await edit({ ...ON, [NAME]: '#00aa00', [FOLDER]: 'red' });
        check('the editor opens on the saved colours', pickers(again) === '#ff0000|#00aa00', pickers(again));
        check('and saves them as they were', await colours(again) === 'red|#00aa00', await colours(again));
        again.reset(NAME);
        check('the reset button goes back to orange and saves no colour', pickers(again) === `#ff0000|${ORANGE}` && await colours(again) === 'red|', [pickers(again), await colours(again)]);
    }
    {
        const defaults = { default_preview_update: 'yes', default_preview_update_folder: 'yes', default_update_color: '#123456' };
        const ed = await edit({ ...ON, [NAME]: '#00aa00', [FOLDER]: '#0000ff' }, defaults);
        ed.reset(NAME);
        check("with a colour on the Defaults tab, the reset button shows that one", pickers(ed) === '#0000ff|#123456', pickers(ed));
        ed.flip('lock_colors');
        check('locking the colours shows the orange instead: a locked folder takes no default', pickers(ed) === `#0000ff|${ORANGE}`, pickers(ed));
        await ed.useDefaults();
        check('Use Global Defaults leaves the colours of a folder that locks them', await colours(ed) === '#0000ff|', await colours(ed));
        ed.flip('lock_colors', false);
        await ed.useDefaults();
        check('else it drops them, so the Defaults tab decides', pickers(ed) === `${ORANGE}|#123456` && await colours(ed) === '|', [pickers(ed), await colours(ed)]);
        ed.reset(NAME);
        for (const name of ['preview_status', 'preview_update_color', 'context', 'preview_text_width', 'update_column']) {
            await ed.useDefaults();
            const el = ed.doc.querySelector(`div.canvas > form [name="${name}"]`);
            el.dispatchEvent(new el.ownerDocument.defaultView.Event('change', { bubbles: true }));
            check(`a change to ${name} unticks Use Global Defaults`, !ed.usesDefaults());
        }
        await ed.useDefaults();
        check('the box stays ticked until a colour is picked, a reset with none picked included', ed.usesDefaults() && (ed.pick(FOLDER, '#0000ff'), !ed.usesDefaults()), ed.usesDefaults());
        const fresh = await openEditor({ settings: defaults, containers: ['plex'], folders: {} });
        check("a new folder opens with the Defaults tab's switches and colour", fresh.loaded && pickers(fresh) === `${ORANGE}|#123456`, [pickers(fresh), fresh.errors]);
        const actions = [{ name: 'Restart', type: 0, conatiners: [], action: 0, modes: 0 }];
        const withAction = await openEditor({ id: 'A', containers: ['plex'], folders: { A: { name: 'Apps', regex: '', containers: [], settings: {}, actions } } });
        check('Enter in a text field presses Apply, not a reset button or a custom action\'s', withAction.loaded && withAction.enter() === 'Apply', [withAction.enter(), withAction.errors]);
        const vmFolder = await edit(ON, defaults, 'vm');
        check('a VM folder has no colour rows: VMs have no updates', vmFolder.loaded && pickers(vmFolder) === '|', [pickers(vmFolder), vmFolder.errors]);
    }

    // Lock colors keeps the folder name's colour too, which a folder without a preview can have as well
    {
        const none = await edit({ preview: 0 });
        check('with Preview at None and no highlight there is no colour to lock', !none.shows('lock_colors') && none.errors.length === 0, none.errors);
        none.flip('preview_update_folder');
        check('highlighting the folder name shows Lock colors at Preview None', none.shows('lock_colors'));
        none.flip('lock_colors');
        await none.save();
        check('and it is saved', none.savedFolder()?.settings.lock_colors === true, none.savedFolder());
        for (const preview of [1, 2, 3, 4]) {
            const ed = await edit({ preview, preview_update_folder: true });
            ed.flip('preview_update_folder', false);
            check(`Preview ${preview} shows Lock colors with no folder name highlight: it has other colours to lock`, ed.shows('lock_colors'));
        }
        const vmNone = await edit({ preview: 0, preview_update_folder: true }, {}, 'vm');
        check('a VM folder at Preview None has none: its name is never highlighted', vmNone.loaded && !vmNone.shows('lock_colors'), vmNone.errors);
        const vmPreview = await edit({ preview: 1 }, {}, 'vm');
        check('a VM folder with a preview has it', vmPreview.loaded && vmPreview.shows('lock_colors'), vmPreview.errors);
    }

    // What the pages draw for a setting the folder was saved without is what the editor shows and saves
    {
        const defaults = { default_preview: '4', default_preview_update_folder: 'yes', default_context: '2', default_context_trigger: '1', default_context_graph: '2', default_context_graph_time: '120',
            default_border_color: '#abcdef', default_update_folder_color: '#123456' };
        const KEYS = ['preview', 'preview_update_folder', 'context', 'context_trigger', 'context_graph', 'context_graph_time', 'preview_border_color', FOLDER];
        const saved = async (ed) => { await ed.save(); const s = ed.savedFolder().settings; return KEYS.map((k) => s[k]).join('|'); };
        const all = '4|true|2|1|2|120|#abcdef|';
        const old = await openEditor({ id: 'A', settings: defaults, containers: ['plex'], folders: { A: { name: 'Apps', regex: '', containers: [] } } });
        check('a folder saved without them opens on the Defaults tab\'s settings, and a Save keeps them', old.picker(FOLDER) === '#123456' && await saved(old) === all, [old.picker(FOLDER), await saved(old), old.errors]);
        const fresh = await openEditor({ settings: defaults, containers: ['plex'], folders: {} });
        fresh.setName('New');
        check('so does a new folder', await saved(fresh) === all, [await saved(fresh), fresh.errors]);
        const own = await edit({ preview: 0, preview_update_folder: false, context: 0, context_trigger: 0, context_graph: 0, context_graph_time: 60, preview_border_color: '#000000', [FOLDER]: '#0000ff' }, defaults);
        check('a folder\'s own settings win, off and 0 included', await saved(own) === '0|false|0|0|0|60|#000000|#0000ff', await saved(own));
        await own.useDefaults();
        check('Use Global Defaults takes them all; the highlight colour stays unset, so it follows the Defaults tab', await saved(own) === all, await saved(own));
        const plain = await openEditor({ containers: ['plex'], folders: {} });
        plain.setName('Plain');
        check('with nothing on the Defaults tab a new folder starts plain', (await saved(plain)).startsWith('1|false|1|0|1|60|#'), [await saved(plain), plain.errors]);
    }

    {
        const action = { name: 'Say "hi" <b>', type: 1, script: 'hi.sh', script_args: '--to="all"', script_sync: false };
        const e = await openEditor({ id: 'A', containers: ['plex'], folders: { A: { name: 'Media', containers: ['plex'], settings: {}, actions: [action] } } });
        const row = e.doc.querySelector('.custom-action-n-0');
        const named = row && [...row.querySelectorAll('button')].map((b) => [b.type, b.title, b.dataset.i18n]);
        check('a custom action has its name and an Edit and a Delete button that say so', row && row.querySelector('span').textContent.trim() === action.name
            && JSON.stringify(named) === '[["button","Edit action","[title]action-edit"],["button","Delete","[title]delete"]]', [row && row.outerHTML, e.errors]);
        await e.save();
        check('and a Save keeps it as it was', JSON.stringify(e.savedFolder()?.actions) === JSON.stringify([action]), e.savedFolder());
    }
    {
        const names = [...(await edit(ON)).doc.querySelectorAll('input[type="color"]')].map((el) => `${el.name}: ${spokenName(el)}`);
        check('a screen reader tells the colour pickers apart', JSON.stringify(names) === JSON.stringify([
            'preview_update_folder_color_picker: Highlight folder name on update: Highlight color:',
            'preview_update_color_picker: Highlight container names on update: Highlight color:',
            'preview_vertical_bars_color: Vertical bars color:', 'preview_border_color: Border color:', 'preview_row_separator_color: Separator color:',
        ]), names);
    }
    for (const file of ['Folder.page', 'FolderView3.page']) {
        const buttons = [...new JSDOM(read(file)).window.document.querySelectorAll('.fv3-color-reset')];
        const nameless = buttons.filter((b) => !b.title || b.dataset.i18n !== '[title]reset-color').map((b) => b.outerHTML);
        check(`${file}: its colour reset buttons, icons only, have a translated name`, buttons.length && !nameless.length, nameless);
    }

    console.log(failed ? `\n${failed} FAILED` : '\nall passed');
    process.exit(failed ? 1 : 0);
})();
