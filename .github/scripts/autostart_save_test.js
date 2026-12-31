// node .github/scripts/autostart_save_test.js — the Autostart tab's Apply, through the real fv3LoadAutostart and fv3SubmitAutostart in jsdom (npm ci in this folder first)
'use strict';
const fs = require('fs');
const vm = require('vm');
const { JSDOM, VirtualConsole } = require('jsdom');

const path = require('path');
const { check, done, read, fakeXhr, scriptHelpers, phpServer } = require('./preview_pages_harness.js');

const JQUERY = fs.readFileSync(require.resolve('jquery/dist/jquery.js'), 'utf8');
// Part of a shipped file, from one of its own lines up to another: the rest of FolderView3.page and folderview3.js needs the whole settings page
const part = (rel, from, to) => {
    const src = read(rel);
    const start = src.indexOf(from);
    const end = start < 0 ? -1 : src.indexOf(to, start);
    if (end < 0) throw new Error(`${rel}: "${from}" up to "${to}" not found`);
    return src.slice(start, end);
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

(async () => {
    const errors = [];
    const vc = new VirtualConsole();
    vc.on('jsdomError', (e) => errors.push(`jsdom: ${e.message}`));
    const panel = part('FolderView3.page', '<div class="fv3-page-panel" id="fv3-panel-autostart"', '<div class="fv3-page-panel" id="fv3-panel-css"');
    const dom = new JSDOM(`<!doctype html><html><body>${panel}</body></html>`,
        { url: 'http://tower.local/Settings/FolderView3', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
    const w = dom.window;
    const run = (src, filename) => new vm.Script(src, { filename }).runInContext(dom.getInternalVMContext());
    w.eval(JQUERY);
    const $ = w.$;

    // Unraid's side: no language pack loaded, its switch button, its sweetalert
    $.i18n = (key) => key;
    $.fn.switchButton = function () { return this; };
    const dialogs = [];
    w.swal = (o) => dialogs.push(o);

    // HTTP: the three reads answer a tab with two autostarted containers; `reply` is what update_autostart.php answers
    const file = { mode: 'folder', sequence: [], autostart: [{ name: 'app-a', wait: 0 }, { name: 'app-b', wait: 30 }], apiFile: false };
    const info = Object.fromEntries(['app-a', 'app-b', 'app-c'].map((n) => [n, { info: { State: { manager: 'dockerman' }, Config: { Labels: {} } } }]));
    const answers = { 'read_autostart.php': file, 'read_info.php': info, 'read_membership.php': { membership: { 'app-a': 'Media' } } };
    const calls = [];
    $.get = (url) => {
        const name = url.split('/').pop().split('?')[0];
        calls.push(`GET ${name}`);
        return name in answers ? $.Deferred().resolve(JSON.stringify(answers[name])) : $.Deferred().reject({ status: 404 });
    };
    $.post = (url) => { calls.push(`POST ${url.split('/').pop()}`); return $.Deferred().resolve(''); };
    let reply;
    const posted = [];
    const realAjax = $.ajax;
    $.ajax = (o) => {
        posted.push({ url: o.url.split('/').pop(), method: o.method, data: o.data });
        return reply && reply.reject ? $.Deferred().reject(reply.reject) : $.Deferred().resolve(reply);
    };

    // The settings page's scripts in page order: script.php's inline helpers, debug.js, form-fields.js, folderview3.js
    run(scriptHelpers(read('langs/script.php')), 'script.php');
    run(read('scripts/debug.js'), 'debug.js');
    run(read('scripts/form-fields.js'), 'form-fields.js');
    run(part('scripts/folderview3.js', 'const escapeHtml = ', 'const rgbToHex = '), 'folderview3.js');
    run(part('scripts/folderview3.js', 'const fv3SafeParse = ', 'if (typeof $ !== \'undefined\' && typeof csrf_token'), 'folderview3.js');
    run(part('scripts/folderview3.js', '// ---- Autostart tab ----', '// Page-level tab switching'), 'folderview3.js');

    const drawn = (sel) => $(sel).toArray().map((tr) => tr.getAttribute('data-name'));
    await run('fv3LoadAutostart()');
    check('the tab loads the file: two rows in the sequence, one not autostarted, Folder mode',
        same([drawn('#fv3-as-rows .fv3-as-item'), drawn('#fv3-as-off-rows .fv3-as-item'), $('#fv3-autostart-mode').val()], [['app-a', 'app-b'], ['app-c'], 'folder']));

    // One Apply with the mode set to `mode`: the dialog shown, how often the file was read, and what was posted
    const save = async (answer, mode = 'folder') => {
        dialogs.length = 0;
        posted.length = 0;
        const reads = () => calls.filter((c) => c === 'GET read_autostart.php').length;
        const before = reads();
        reply = answer;
        $('#fv3-autostart-mode').val(mode);
        await run('fv3SubmitAutostart()');
        return { dialog: dialogs[0], dialogs: dialogs.length, reads: reads() - before, posted: [...posted], mode: $('#fv3-autostart-mode').val() };
    };

    // update_autostart.php answers { success, warning? }: saved either way, `warning` says the order was not applied
    const warning = { success: true, mode: 'folder', sequence: [], warning: 'the autostart file could not be written' };
    for (const [how, answer] of [['parsed by jQuery', warning], ['as text', JSON.stringify(warning)]]) {
        const r = await save(answer);
        check(`a save whose sync stopped, answered ${how}: a warning with the reason, no timer, and the tab is read again`,
            r.dialogs === 1 && r.dialog.type === 'warning' && r.dialog.text === 'Saved, but not everything could be applied: the autostart file could not be written'
            && !('timer' in r.dialog) && r.reads === 2, r);
    }
    const clean = await save({ success: true, mode: 'folder', sequence: [] });
    check('a clean save shows saved-and-applied, and the tab is read again',
        clean.dialogs === 1 && clean.dialog.type === 'success' && clean.dialog.text === 'Start order saved and applied.' && clean.dialog.timer === 1800 && clean.reads === 2, clean);
    check('and posts the mode, the sequence as drawn and no unedited waits',
        same(clean.posted, [{ url: 'update_autostart.php', method: 'POST', data: { mode: 'folder', sequence: '["app-a","app-b"]', waits: '{}' } }]), clean.posted);

    // Unraid before 7.4 answers a POST with a stale csrf_token with an empty 200; a signed-out session answers the login page
    for (const [how, answer] of [['an empty 200', ''], ['a page of HTML', '<html>login</html>'], ['JSON that is not an object', 'true'], ['a JSON null', 'null']]) {
        const r = await save(answer, 'custom');
        check(`${how} is a failed save: the error dialog only, and the tab keeps the unsaved mode`,
            r.dialogs === 1 && r.dialog.type === 'error' && r.dialog.text.startsWith('Failed to save start order: update_autostart.php returned no JSON answer')
            && r.reads === 1 && r.mode === 'custom' && r.posted.length === 1 && r.posted[0].data.mode === 'custom', r);
    }
    const refused = await save({ reject: { status: 400, responseJSON: { error: 'Invalid payload' } } }, 'custom');
    check('a refused save shows the server\'s reason', refused.dialogs === 1 && refused.dialog.type === 'error' && refused.dialog.text.startsWith('Failed to save start order: Invalid payload') && refused.reads === 1, refused);

    // app-b switched off, and Apply clicked twice as fast as a double click does
    await run('fv3LoadAutostart()');
    $('.fv3-as-item[data-name="app-b"] .fv3-as-toggle').prop('checked', false);
    reply = { success: true, mode: 'folder', sequence: [] };
    calls.length = 0;
    await Promise.all([run('fv3SubmitAutostart()'), run('fv3SubmitAutostart()')]);
    const removals = calls.filter((c) => c === 'POST UpdateConfig.php').length;
    check("a double click on Apply sends Unraid's own handler each change once", removals === 1, removals);

    // Coming back to the tab reads the file again: a switch flipped meanwhile stays flipped, an untouched tab is drawn anew
    for (const flip of [true, false]) {
        await run('fv3LoadAutostart()');
        file.autostart.push({ name: 'app-c', wait: 0 });
        const read = run('fv3LoadAutostart(true)');
        if (flip) $('.fv3-as-item[data-name="app-a"] .fv3-as-toggle').prop('checked', false);
        await read;
        const got = [$('.fv3-as-item[data-name="app-a"] .fv3-as-toggle').prop('checked'), drawn('#fv3-as-rows .fv3-as-item').join()];
        check(flip ? 'a switch flipped while the tab is read again stays flipped' : 'with nothing changed the tab shows the file as it is now', same(got, flip ? [false, 'app-a,app-b'] : [true, 'app-a,app-b,app-c']), got);
        file.autostart.pop();
    }
    await run('fv3LoadAutostart()');

    // A place in a custom sequence, through the real read_autostart.php and update_autostart.php. Unraid's UpdateConfig.php adds a line at
    // the end or takes one out. `steps` gets the tab's controls; `apply` notes the dialog, the sequence saved and the autostart file
    w.CSS = { supports: () => false };
    Object.assign(w, { visualViewport: { offsetTop: 0, height: 900, scale: 1 }, scrollBy: () => {} });
    run('fv3AsBindOnce()', 'folderview3.js');
    const stubs = [$.get, $.post, $.ajax];
    const inTab = async (names, sequence, enabled, known, steps, mode = 'custom') => {
        const host = phpServer('autostart-tab-test', { containers: names });
        const file = (name) => path.join(host.config, name);
        const autostart = file('../unraid-autostart');
        const lines = () => fs.readFileSync(autostart, 'utf8').split('\n').filter(Boolean);
        const write = (list) => fs.writeFileSync(autostart, list.map((line) => `${line}\n`).join(''));
        fs.writeFileSync(file('../dockerMan/dockerMan.cfg'), `autostart-file="${autostart}"\n`);
        fs.writeFileSync(file('autostart.json'), JSON.stringify({ mode, sequence }));
        fs.writeFileSync(file('known-docker.json'), JSON.stringify(known));
        write(enabled);
        const containers = Object.fromEntries(names.map((n) => [n, info['app-a']]));
        const reads = { 'read_autostart.php': () => host.server('read_autostart.php', 'GET', {}), 'read_info.php': () => JSON.stringify(containers), 'read_membership.php': () => '{"membership":{}}' };
        $.get = (url) => $.Deferred().resolve(reads[url.split('/').pop().split('?')[0]]());
        $.post = (url, { container, wait, auto }) => {
            write(auto === 'true' ? [...lines(), `${container} ${wait}`.trim()] : lines().filter((line) => line !== `${container} ${wait}`.trim()));
            return $.Deferred().resolve('');
        };
        $.ajax = (o) => $.Deferred().resolve(host.server(o.url.split('/').pop(), 'POST', o.data));
        const row = (name) => $(`.fv3-as-item[data-name="${name}"]`);
        const saved = () => [JSON.parse(fs.readFileSync(file('autostart.json'), 'utf8')).sequence.join(' '), lines().join(' ')];
        const log = [];
        const tab = {
            flip: (...which) => which.forEach((n) => { const box = row(n).find('.fv3-as-toggle')[0]; box.checked = !box.checked; $(box).trigger('change'); }),
            place: (name, pos) => row(name).find('.fv3-as-pos-input').val(pos).trigger('change'),
            // The rows have no height in jsdom: over 0 is above the first row, over 1 below the last
            drag: (name, ...over) => {
                row(name).trigger('dragstart');
                over.forEach((clientY) => $('.fv3-as-seq-table').trigger($.Event('dragover', { clientY })));
                row(name).trigger('dragend');
            },
            // The touch events a browser sends, 'hold' the time a finger rests; `fingers` on the glass, on the row or `on` something in it
            touch: async (name, clientY, types, fingers = 1, on = null) => {
                for (const type of types.split(' ')) {
                    if (type === 'hold') await new Promise((held) => { setTimeout(held, 320); });
                    else (on ? row(name).find(on) : row(name))[0].dispatchEvent(Object.assign(new w.Event(type, { bubbles: true, cancelable: true }), { clientY, touches: Array(fingers).fill({ clientX: 0, clientY: type === 'touchstart' ? 0 : clientY }) }));
                }
            },
            note: (value) => log.push(value),
            wait: (name) => log.push(row(name).find('.fv3-as-wait').val()),
            mode: (value) => $('#fv3-autostart-mode').val(value).trigger('change'),
            see: () => log.push(drawn('#fv3-as-rows .fv3-as-item').join(' ')),
            dirty: () => log.push(run('fv3IsAutostartDirty()')),
            apply: async () => { dialogs.length = 0; await run('fv3SubmitAutostart()'); log.push(dialogs.map((d) => d.type).join(), ...saved()); }
        };
        try {
            await run('fv3LoadAutostart()');
            await steps(tab);
            return log;
        } finally { host.cleanup(); }
    };
    const four = ['a', 'b', 'c', 'd'];
    const cases = [
        ['a container switched off and applied keeps its place, and gets it back when it is switched on',
            [four, four, four, {}, async (tab) => { tab.flip('b'); await tab.apply(); tab.see(); tab.flip('b'); tab.see(); await tab.apply(); }],
            ['success', 'a b c d', 'a c d', 'a c d', 'a b c d', 'success', 'a b c d', 'a b c d']],
        ['one switched off and on again before Apply is back in its place with its wait, and the tab has nothing to save',
            [four, four, ['a', 'b 30', 'c', 'd'], {}, async (tab) => { tab.flip('b'); tab.wait('b'); tab.flip('b'); tab.see(); tab.wait('b'); tab.dirty(); }], ['0', 'a b c d', '30', false]],
        ['the first and the last one go back to their places too',
            [four, four, ['b', 'c'], {}, async (tab) => { tab.flip('d', 'a'); tab.see(); await tab.apply(); }], ['a b c d', 'success', 'a b c d', 'a b c d']],
        ['two that stood side by side go back in their order, whichever is switched on first',
            [four, four, ['a', 'd'], {}, async (tab) => { tab.flip('c'); tab.see(); tab.flip('b'); tab.see(); await tab.apply(); }], ['a c d', 'a b c d', 'success', 'a b c d', 'a b c d']],
        ['a moved container takes no switched-off one with it: up',
            [['db', 'cache', 'app'], ['db', 'cache', 'app'], ['db', 'cache'], {}, async (tab) => { tab.place('cache', 1); await tab.apply(); }], ['success', 'cache db app', 'cache db']],
        ['down by one, which stays in front of the switched-off one after it',
            [['db', 'cache', 'app'], ['db', 'cache', 'app'], ['db', 'cache'], {}, async (tab) => { tab.place('db', 2); await tab.apply(); }], ['success', 'cache db app', 'cache db']],
        ['dragged to the end it passes the switched-off one, and dragged to the top it goes in front of the first row only',
            [four, four, ['a', 'c', 'd'], {}, async (tab) => { tab.drag('a', 1); await tab.apply(); tab.drag('a', 0); await tab.apply(); }],
            ['success', 'b c d a', 'c d a', 'success', 'b a c d', 'a c d']],
        ['dragged by touch, also when the browser ends the touch itself',
            [four, four, ['a', 'c', 'd'], {}, async (tab) => { await tab.touch('a', 1, 'touchstart hold touchmove touchend'); await tab.apply(); await tab.touch('c', 1, 'touchstart hold touchmove touchcancel'); await tab.apply(); }],
            ['success', 'b c d a', 'c d a', 'success', 'b d a c', 'd a c']],
        ['a swipe moves no row, also with a rest in it, nor does a touch let go at once',
            [four, four, four, {}, async (tab) => { await tab.touch('a', 50, 'touchstart touchmove hold touchmove touchend'); await tab.touch('a', 50, 'touchstart touchend hold touchmove'); tab.see(); tab.dirty(); }], ['a b c d', false]],
        ['a long press that the browser turns into a drag of its own, which ends the touch, still moves the row',
            [four, four, four, {}, async (tab) => { await tab.touch('a', 1, 'touchstart hold dragstart touchcancel dragover dragend'); tab.see(); await tab.apply(); }], ['b c d a', 'success', 'b c d a', 'b c d a']],
        ['a second finger drops the row of the first one where it is, and moves none',
            [four, four, four, {}, async (tab) => {
                await tab.touch('a', 1, 'touchstart hold touchmove'); await tab.touch('b', 1, 'touchstart hold touchmove', 2); tab.see(); await tab.touch('a', 0, 'touchmove touchend', 2);
                tab.see(); await tab.apply();
            }], ['b c d a', 'b c d a', 'success', 'b c d a', 'b c d a']],
        ['a hold on a number field moves no row',
            [four, four, four, {}, async (tab) => { for (const on of ['.fv3-as-pos-input', '.fv3-as-wait']) await tab.touch('a', 1, 'touchstart hold touchmove touchend', 1, on); tab.see(); tab.dirty(); }], ['a b c d', false]],
        ['a list read again under a row held at the edge ends the scrolling',
            [four, four, four, {}, async (tab) => {
                await tab.touch('a', 1, 'touchstart hold touchmove');
                await run('fv3LoadAutostart(true)');
                let scrolled = 0;
                w.scrollBy = () => { scrolled++; };
                await new Promise((done) => { setTimeout(done, 100); });
                w.scrollBy = () => {};
                tab.see();
                tab.note(scrolled);
            }], ['a b c d', 0]],
        ['on a page shown zoomed out, a finger that trembles still holds the row',
            [four, four, four, {}, async (tab) => { w.visualViewport.scale = 0.3; await tab.touch('a', 20, 'touchstart touchmove hold touchmove touchend'); w.visualViewport.scale = 1; tab.see(); }], ['b c d a']],
        ['a new place for one that is off is something to save',
            [four, four, ['a', 'c', 'd'], {}, async (tab) => { tab.flip('b'); tab.place('b', 4); tab.flip('b'); tab.dirty(); await tab.apply(); tab.dirty(); }], [true, 'success', 'a c d b', 'a c d', false]],
        ['one that never had a place has none again when it is switched on and off',
            [[...four, 'e'], four, four, {}, async (tab) => { tab.flip('e', 'e'); tab.dirty(); await tab.apply(); }], [false, 'success', 'a b c d', 'a b c d']],
        ['a moved row that is then picked up and dropped where it is stays there',
            [four, four, ['a', 'c', 'd'], {}, async (tab) => { tab.place('a', 3); tab.drag('a'); await tab.apply(); }], ['success', 'b c d a', 'c d a']],
        ['a container moved, and moved back later, leaves the switched-off one where it was',
            [four, four, ['a', 'c', 'd'], {}, async (tab) => { tab.place('a', 3); tab.drag('a', 0); tab.flip('b'); tab.see(); tab.dirty(); }], ['a b c d', true]],
        ['also when that one had been moved itself',
            [four, four, four, {}, async (tab) => { tab.place('b', 3); tab.flip('b'); tab.place('a', 3); tab.place('a', 1); tab.flip('b'); tab.see(); }], ['a c b d']],
        ['a container dragged away and back leaves the order as it was',
            [four, four, ['a', 'c', 'd'], {}, async (tab) => { tab.drag('a', 1, 0); await tab.apply(); }], ['success', 'a b c d', 'a c d']],
        ['one moved and then switched off keeps the place it was moved to',
            [four, four, four, {}, async (tab) => { tab.place('b', 3); tab.flip('b'); await tab.apply(); tab.flip('b'); tab.see(); }], ['success', 'a c b d', 'a c d', 'a c b d']],
        ['one that never had a place goes to the end',
            [[...four, 'e'], four, four, {}, async (tab) => { tab.flip('e'); tab.see(); await tab.apply(); }], ['a b c d e', 'success', 'a b c d e', 'a b c d e']],
        ['a sequence that a version before this one saved in Folder mode is not used: Custom starts from the autostart file\'s order, and a container switched on then goes to its end',
            [four, four, ['a', 'd', 'c'], {}, async (tab) => { tab.see(); tab.mode('custom'); tab.flip('b'); tab.see(); await tab.apply(); }, 'folder'], ['a d c', 'a d c b', 'success', 'a d c b', 'a d c b']],
        ['and an Apply in Folder mode saves no sequence from it',
            [four, four, ['a', 'd', 'c'], {}, async (tab) => { await tab.apply(); }, 'folder'], ['success', '', 'a c d']],
        ['Custom mode shows its saved sequence also when the autostart file is in another order',
            [four, ['d', 'c', 'b', 'a'], four, {}, async (tab) => { tab.see(); tab.dirty(); }], ['d c b a', false]],
        ['a custom order comes back with Custom mode after an Apply in Folder mode, which shows the autostart file meanwhile',
            [four, ['c', 'a', 'b', 'd'], ['c', 'a', 'b', 'd'], {}, async (tab) => {
                tab.mode('folder'); await tab.apply(); tab.see(); tab.mode('custom'); tab.see(); tab.dirty(); tab.mode('folder'); tab.see(); tab.dirty();
                tab.mode('custom'); await tab.apply(); tab.see();
            }], ['success', 'c a b d', 'a b c d', 'a b c d', 'c a b d', true, 'a b c d', false, 'success', 'c a b d', 'c a b d', 'c a b d']],
        ['and after Off and then Folder mode: what is saved does not gain the container that had no place in it, which is shown at the end',
            [['a', 'b', 'c'], ['c', 'a'], ['c', 'a', 'b'], {}, async (tab) => { tab.mode('off'); await tab.apply(); tab.mode('folder'); await tab.apply(); tab.mode('custom'); tab.see(); }],
            ['success', 'c a', 'c a b', 'success', 'c a', 'a b c', 'c a b']],
        ['rows moved in Custom mode are nothing to save once Folder mode is chosen again, and are back when Custom is',
            [four, [], ['a', 'd', 'c'], {}, async (tab) => { tab.mode('custom'); tab.place('c', 1); tab.see(); tab.mode('folder'); tab.see(); tab.dirty(); tab.mode('custom'); tab.see(); }, 'folder'],
            ['c a d', 'a d c', false, 'c a d']],
        ['rows moved in Custom mode and then applied in Folder mode leave the saved order as it was',
            [four, four, four, {}, async (tab) => { tab.place('d', 1); tab.mode('folder'); await tab.apply(); tab.mode('custom'); tab.see(); }], ['success', 'a b c d', 'a b c d', 'a b c d']],
        ['a container switched on in Custom mode is after the autostart file\'s own while Folder mode is chosen',
            [four, four, ['a', 'c', 'd'], {}, async (tab) => { tab.flip('b'); tab.see(); tab.mode('folder'); tab.see(); tab.mode('custom'); tab.see(); }], ['a b c d', 'a c d b', 'a b c d']],
        ['a removed container keeps its place in what is saved',
            [['a', 'c'], ['a', 'gone', 'c'], ['a', 'c'], {}, async (tab) => { tab.place('c', 1); await tab.apply(); }], ['success', 'c a gone', 'c a']],
        ['a renamed container gets its old name\'s place when it is switched on here',
            [['a', 'new', 'z'], ['a', 'old', 'z'], ['a', 'z'], { a: { image: 'x' }, new: { image: 'x', was: ['old'] }, z: { image: 'x' } },
                async (tab) => { tab.flip('new'); tab.see(); await tab.apply(); }], ['a new z', 'success', 'a new z', 'a new z']]
    ];
    for (const [name, args, want] of cases) {
        const got = await inTab(...args);
        check(name, same(got, want), got);
    }
    [$.get, $.post, $.ajax] = stubs;
    await run('fv3LoadAutostart()');

    // The same Apply through jQuery's own ajax: script.php's rule turns the empty 200 into the failure the tab shows
    $.ajax = realAjax;
    fakeXhr(w, () => ({ status: 200, body: '' }));
    const stale = await save(undefined, 'custom');
    check('an Apply that Unraid dropped tells the user to reload, and the tab keeps the unsaved mode',
        stale.dialogs === 1 && stale.dialog.type === 'error' && stale.dialog.text.startsWith('Failed to save start order: Unraid did not accept the request. Reload the page and try again.')
        && stale.reads === 1 && stale.mode === 'custom', stale);

    check('no script errors', errors.length === 0, errors);
    done();
})();
