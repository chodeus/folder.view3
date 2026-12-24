// node .github/scripts/autostart_mixed_test.js — folder autostart switches on, off or mixed (real createFolders, Docker and VMs), and
// Docker's columns: Autostart fits each switch's widest line, a folder opened or shut sets them with its rows (npm ci first)
'use strict';
const { drawDocker, drawVms, fakeSwitchButton, check, done, read, FOLDER_SETTINGS } = require('./preview_pages_harness.js');

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Three folders by default: some, all and none of their members autostart (app-g, Docker only, runs under Compose: no switch). before(p)
// runs before the Docker page is drawn. labels: the members' On and Off. loose: containers in no folder. settings: each Docker folder's
const open = async (kind, { members, autostart, before, labels = { on: 'On', off: 'Off' }, loose = [], settings } = {}) => {
    const docker = kind === 'docker';
    members = members || { 'my-some': ['app-a', 'app-b', 'app-c'], all: ['app-d', 'app-e', ...(docker ? ['app-g'] : [])], none: ['app-f'] };
    autostart = autostart || ['app-a', 'app-c', 'app-d', 'app-e'];
    const names = [...Object.values(members).flat(), ...loose];
    const prefs = [...Object.keys(members).map((id) => `folder-${id}`), ...names];
    let p;
    const box = (n) => p.$(docker ? `input.autostart[container="${n}"]` : `input.autostart[uuid="u${names.indexOf(n)}"]`);
    // Unraid's side, the boundary: each member's switch drawn (on Docker before listview() draws the folders, as loadlist does),
    // then its change handler that POSTs the save folderAutostart waits for; each save counted
    const posted = [];
    const drawSwitches = (page) => {
        p = page;
        const switches = p.$(names.filter((n) => box(n).length).map((n) => box(n)[0]));
        switches.switchButton({ labels_placement: 'right', on_label: labels.on, off_label: labels.off });
        switches.on('change', function () {
            const n = names.find((m) => box(m)[0] === this);
            posted.push(n);
            p.realAjax({ url: docker ? '/plugins/dynamix.docker.manager/include/UpdateConfig.php' : '/plugins/dynamix.vm.manager/include/VMajax.php', type: 'POST', data: { name: n } });
        });
    };
    if (docker) {
        const folders = Object.fromEntries(Object.entries(members).map(([id, containers]) => [id, { name: id, regex: '', containers, settings }]));
        const d = await drawDocker({ folders, containers: names, prefs, autostart, compose: names.includes('app-g') ? ['app-g'] : [], switchButton: fakeSwitchButton,
            listDrawn: drawSwitches });
        if (before) before(d.p);
        if (!await d.draw()) throw new Error(`Docker page not drawn: ${d.p.errors.join('; ')}`);
        p = d.p;
    } else {
        const folders = Object.fromEntries(Object.entries(members).map(([id, containers]) => [id,
            { name: id, icon: '', regex: '', containers, settings: { ...FOLDER_SETTINGS }, hidden_preview: [], actions: [] }]));
        drawSwitches(await drawVms({ folders, names, prefs, autostart, switchButton: fakeSwitchButton }));
    }
    const settle = async () => { for (let i = 0; i < 40; i++) await p.tick(100); };
    const td = (id) => p.$(`#folder-${id}-auto`).closest('td');
    return {
        p, posted, box, settle,
        // What the reader sees of a folder's switch: on or off, drawn mixed (knob centred), and its label with the key script.php translates
        folder: (id) => ({
            on: p.$(`#folder-${id}-auto`).prop('checked'),
            mixed: td(id).hasClass('fv3-autostart-mixed'),
            label: td(id).children('.fv3-autostart-mixed-label').map((i, e) => `${p.$(e).text()}|${p.$(e).attr('data-i18n')}`).get(),
        }),
        switches: () => names.filter((n) => box(n).length).map((n) => `${n}:${box(n).prop('checked') ? 'on' : 'off'}`).join(' '),
        clickMember: async (n) => { box(n).siblings('.switch-button-background').trigger('click'); await settle(); },
        // during(): runs right after the click, before the saves it starts are answered; its result is returned
        clickFolder: async (id, during) => { td(id).children('.switch-button-background').trigger('click'); const seen = during && during(); await settle(); return seen; },
        clickMixLabel: async (id) => { td(id).children('.fv3-autostart-mixed-label').trigger('click'); await settle(); },
    };
};

const MIXED = { on: false, mixed: true, label: ['Mix|mixed'] };
const ON = { on: true, mixed: false, label: [] };
const OFF = { on: false, mixed: false, label: [] };

// Docker in German with Unraid's header classes, FV3's folder-common.css and view.toggle as the saved toggle style. Stubbed widths (no
// layout in jsdom): a track 25 px, a shown label or header label 7 px a character, a header its set width, else 200 px
// Unraid's basic/advanced toggle: it sets the cookie, then the checkbox's change runs. docker.js puts the old widths back and
// sets the new ones on the next animation frame, which jsdom runs on the real clock
const switchView = async (t, view, mode) => {
    view.mode = mode;
    t.p.$('.advancedview').prop('checked', mode === 'advanced').trigger('change');
    await new Promise((resolve) => t.p.w.requestAnimationFrame(() => resolve()));
    await t.settle();
};
const german = (view) => (p) => {
    const th = p.$('#docker_containers > thead > tr > th');
    th.eq(7).addClass('load advanced');
    th.eq(8).addClass('nine');
    th.eq(9).addClass('five');
    // Unraid's jquery.switchbutton.css floats the track and its labels, and default-dynamix.css pads the cells; FV3's sheet loads after
    p.$('<style>').text('.switch-button-label{float:left}.switch-button-background{float:left;margin:1px 10px}'
        + '#docker_containers tbody tr td{padding:4px 20px 4px 6px}').appendTo('head');
    const fetch = p.w.fetch;
    p.w.fetch = (url, init) => (String(url).includes('/read_css_config.php') && view.toggle
        ? Promise.resolve({ ok: true, json: async () => ({ toggle_style: view.toggle }) }) : fetch(url, init));
    p.$('<style>').text(read('styles/folder-common.css')).appendTo('head');
    p.$('<input type="checkbox" class="advancedview">').appendTo('body');
    p.$.i18n = (key) => ({ on: 'Ein', off: 'Aus', mixed: 'Gemischt' }[key] || key);
    p.$.cookie = (name) => (name === 'docker_listview_mode' ? view.mode : undefined);
    const width = (el) => {
        if (p.w.getComputedStyle(el).display === 'none') return 0;
        if (el.matches('th')) return parseFloat(el.style.width) || 200;
        if (el.matches('.switch-button-background')) return 25;
        return el.matches('.switch-button-label') ? 7 * el.textContent.length : 0;
    };
    p.w.HTMLElement.prototype.getBoundingClientRect = function () {
        const w = width(this);
        return { width: w, height: 20, left: 0, right: w, top: 0, bottom: 20, x: 0, y: 0 };
    };
    // A list with room for every column (jsdom gives it no width)
    Object.defineProperty(p.w.HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return this.querySelector(':scope > #docker_containers') ? 2400 : 0; } });
    // A drawn element's box; none under display: none (a shut folder's members)
    p.w.Element.prototype.getClientRects = function () {
        for (let el = this; el; el = el.parentElement) if (p.w.getComputedStyle(el).display === 'none') return [];
        return [this.getBoundingClientRect()];
    };
    // A header's label, as the width lock measures it
    p.w.Range.prototype.getBoundingClientRect = function () {
        const w = 7 * this.toString().trim().length;
        return { width: w, height: 20, left: 0, right: w, top: 0, bottom: 20, x: 0, y: 0 };
    };
};
// From the 200 px header: Autostart capped at its widest line, or at 100 px when that is shorter. A line: the cell's padding (6 + 20),
// the track (25) with its margins (10 + 10) and its widest label (a 6 px left margin under FV3's toggle styles)
const FITS_EIN = '100px';                                        // 71 + 3 × 7 = 92, so the 100 px cap
const FITS_GEMISCHT = `${6 + 20 + 10 + 25 + 10 + 8 * 7}px`;      // 127 px
const FITS_GEMISCHT_STYLED = `${6 + 20 + 10 + 25 + 10 + 6 + 8 * 7}px`;  // 133 px
const FITS_MEMBER = `${6 + 20 + 10 + 25 + 10 + 13 * 7}px`;       // 162 px: "Ausgeschaltet"

// jsdom has no layout: what keeps a line whole is no float and no wrapping, read from the cascade. td: an autostart cell
const lineFlow = (t, td) => {
    const style = (el) => (el ? `${t.p.w.getComputedStyle(el).float}/${t.p.w.getComputedStyle(el).display}` : 'missing');
    const label = [...td.children].find((el) => el.matches('.switch-button-label') && t.p.w.getComputedStyle(el).display !== 'none');
    return { wrap: t.p.w.getComputedStyle(td).whiteSpace, track: style(td.querySelector(':scope > .switch-button-background')), label: style(label) };
};
const ONE_LINE = { wrap: 'nowrap', track: 'none/inline-block', label: 'none/inline-block' };

(async () => {
    for (const kind of ['docker', 'vm']) {
        const t = await open(kind);
        const s = (id) => t.folder(id);
        check(`${kind}: some members autostart: the folder is drawn off and mixed, with one "Mix" label`, same(s('my-some'), MIXED), s('my-some'));
        check(`${kind}: every member autostarts: the folder is on${kind === 'docker' ? ', a Compose member without a switch left out' : ''}`, same(s('all'), ON), s('all'));
        check(`${kind}: no member autostarts: the folder is off`, same(s('none'), OFF), s('none'));

        await t.clickMember('app-b');
        check(`${kind}: the last member switched on: the folder turns on, and no other member is switched`,
            same(s('my-some'), ON) && same(t.posted, ['app-b']), { folder: s('my-some'), posted: t.posted });

        t.posted.length = 0;
        await t.clickMember('app-a');
        check(`${kind}: one member switched off: the folder is mixed again, and the others stay on`,
            same(s('my-some'), MIXED) && same(t.posted, ['app-a']) && t.switches().startsWith('app-a:off app-b:on app-c:on'), { folder: s('my-some'), posted: t.posted, switches: t.switches() });

        t.posted.length = 0;
        await t.clickMixLabel('my-some');
        check(`${kind}: a click on the "Mix" label switches on only the member that was off`,
            same(s('my-some'), ON) && same(t.posted, ['app-a']) && t.switches().startsWith('app-a:on app-b:on app-c:on'), { folder: s('my-some'), posted: t.posted, switches: t.switches() });

        t.posted.length = 0;
        const midway = await t.clickFolder('my-some', () => ({ folder: s('my-some'), switches: t.switches() }));
        // The Docker page waits for each container's save before the next: the folder must not flip to mixed meanwhile
        if (kind === 'docker') {
            check('docker: while the folder switches its members one by one, its switch stays off, not mixed',
                same(midway.folder, OFF) && midway.switches.startsWith('app-a:off app-b:on app-c:on'), midway);
        }
        check(`${kind}: a click on an on folder switches each of its members off`,
            same(s('my-some'), OFF) && same([...t.posted].sort(), ['app-a', 'app-b', 'app-c']) && t.switches().startsWith('app-a:off app-b:off app-c:off'), { folder: s('my-some'), posted: t.posted, switches: t.switches() });

        if (kind === 'docker') {
            // The folder turns app-a on and waits for its save; the reader switches app-a back off meanwhile, and the folder goes on
            // with app-b and app-c
            t.posted.length = 0;
            await t.clickFolder('my-some', () => t.box('app-a').siblings('.switch-button-background').trigger('click'));
            check('docker: a member the reader switches back while the folder saves leaves the folder mixed, not on',
                same(s('my-some'), MIXED) && same([...t.posted].sort(), ['app-a', 'app-a', 'app-b', 'app-c']) && t.switches().startsWith('app-a:off app-b:on app-c:on'), { folder: s('my-some'), posted: t.posted, switches: t.switches() });
        }

        check(`${kind}: the other folders and their members are untouched`,
            same(s('all'), ON) && same(s('none'), OFF) && t.switches().endsWith('app-d:on app-e:on app-f:off'), { all: s('all'), none: s('none'), switches: t.switches() });
        check(`${kind}: no page errors`, t.p.errors.length === 0, t.p.errors);
    }

    {
        // A mixed folder below one that is on: the column fits the longer label, not only the first folder's
        const t = await open('docker', { members: { all: ['app-d', 'app-e'], 'my-some': ['app-a', 'app-b', 'app-c'] }, autostart: ['app-a', 'app-d', 'app-e'], before: german({ mode: 'basic' }) });
        await t.settle();
        const col = t.p.$('#docker_containers th.nine')[0].style.width;
        check('docker widths: a later folder drawn mixed: the autostart column fits its "Gemischt" label', same(t.folder('my-some').mixed, true) && col === FITS_GEMISCHT, { col, folder: t.folder('my-some') });
        const flow = (id) => lineFlow(t, t.p.$(`#folder-${id}-auto`).closest('td')[0]);
        check('docker widths: the mixed folder\'s switch and "Gemischt" sit on one line: not floated, not wrapped',
            same(flow('my-some'), ONE_LINE), flow('my-some'));
        check('docker widths: a folder that is on keeps Unraid\'s floated switch', same(flow('all').track, 'left/block'), flow('all'));
        // Each measurement can move the other columns (docker.js replays the last one for that reason)
        const runs = t.p.w.fv3GetWidthState().runs;
        await t.clickMember('app-b');
        check('docker widths: a member switched while its folder stays mixed: the table is not measured again',
            same(t.folder('my-some').mixed, true) && t.p.w.fv3GetWidthState().runs === runs, { runs: [runs, t.p.w.fv3GetWidthState().runs], folder: t.folder('my-some') });
        check('docker widths: no page errors on the laid-out page', t.p.errors.length === 0, t.p.errors);
    }

    {
        // Switched by the reader: the column grows when a folder turns mixed and shrinks back once it is not, in both list views
        const view = { mode: 'basic' };
        const t = await open('docker', { members: { all: ['app-d', 'app-e'], two: ['app-a', 'app-b'] }, autostart: ['app-d', 'app-e'], before: german(view) });
        const col = () => t.p.$('#docker_containers th.nine')[0].style.width;
        const toggle = (mode) => switchView(t, view, mode);
        await t.settle();
        check('docker widths: no folder mixed: the autostart column fits "Ein"', col() === FITS_EIN, col());
        await toggle('advanced');
        await toggle('basic');
        await t.clickMember('app-a');
        check('docker widths: a member switched on turns its folder mixed: the column grows to fit "Gemischt"',
            same(t.folder('two').mixed, true) && col() === FITS_GEMISCHT, { col: col(), folder: t.folder('two') });
        await toggle('advanced');
        check('docker widths: the advanced view, measured before the folder turned mixed, fits "Gemischt" too', col() === FITS_GEMISCHT, col());
        await t.clickFolder('two');
        check('docker widths: a click on the mixed folder turns it on: the column is back to fit "Ein"',
            same(t.folder('two'), { on: true, mixed: false, label: [] }) && col() === FITS_EIN, { col: col(), folder: t.folder('two') });
        check('docker widths: no page errors while switching', t.p.errors.length === 0, t.p.errors);
    }
    {
        // The flat toggle style, saved in the CSS tool: the page loads it after the draw, as Unraid's does. Folders' and members' lines
        const t = await open('docker', { members: { all: ['app-d', 'app-e'], 'my-some': ['app-a', 'app-b', 'app-c'] }, autostart: ['app-a', 'app-d', 'app-e'], before: german({ mode: 'basic', toggle: 'flat' }) });
        await t.settle();
        const col = t.p.$('#docker_containers th.nine')[0].style.width;
        const style = t.p.w.document.body.getAttribute('data-fv3-toggle');
        check('docker widths, flat toggle style: the autostart column fits "Gemischt" and its label margin', style === 'flat' && col === FITS_GEMISCHT_STYLED, { col, style });
        const cells = { 'the mixed folder': t.p.$('#folder-my-some-auto').closest('td')[0], 'the folder that is on': t.p.$('#folder-all-auto').closest('td')[0],
            'a member that is on': t.box('app-a').closest('td')[0], 'a member that is off': t.box('app-b').closest('td')[0] };
        for (const [what, td] of Object.entries(cells)) {
            check(`docker widths, flat toggle style: ${what}'s switch and label sit on one line: not floated, not wrapped`, same(lineFlow(t, td), ONE_LINE), lineFlow(t, td));
        }
        check('docker widths, flat toggle style: no page errors', t.p.errors.length === 0, t.p.errors);
    }

    {
        // Members' own words longer than their folders': the column fits a member's line too, though its folder is shut
        const t = await open('docker', { members: { all: ['app-d', 'app-e'], two: ['app-a', 'app-b'] }, autostart: ['app-d', 'app-e'], before: german({ mode: 'basic' }),
            labels: { on: 'Eingeschaltet', off: 'Ausgeschaltet' } });
        await t.settle();
        const col = t.p.$('#docker_containers th.nine')[0].style.width;
        check('docker widths: a member\'s "Ausgeschaltet" is longer than its folder\'s "Aus": the column fits the member\'s line', col === FITS_MEMBER, col);
        check('docker widths, longer member labels: no page errors', t.p.errors.length === 0, t.p.errors);
    }

    {
        // Every member on ("Ein"), Off longer ("Ausgeschaltet"): a member switched off later fits, though nothing measures again.
        // Autostart's header 110 px, as in a browser: as wide as what shows, not the hidden label
        const t = await open('docker', { members: { one: ['app-a'], all: ['app-d', 'app-e'] }, autostart: ['app-a', 'app-d', 'app-e'], before: (p) => {
            german({ mode: 'basic' })(p);
            const box = p.w.HTMLElement.prototype.getBoundingClientRect;
            p.w.HTMLElement.prototype.getBoundingClientRect = function () {
                return this.matches('th.nine') && !this.style.width ? { width: 110, height: 20, left: 0, right: 110, top: 0, bottom: 20, x: 0, y: 0 } : box.call(this);
            };
        }, labels: { on: 'Ein', off: 'Ausgeschaltet' } });
        await t.settle();
        const col = () => t.p.$('#docker_containers th.nine')[0].style.width;
        const drawn = col();
        t.p.run('dropDownButton("one")', 'chevron');
        await t.settle();
        await t.clickMember('app-a');
        const shown = t.box('app-a').siblings('.switch-button-label').filter((i, e) => t.p.w.getComputedStyle(e).display !== 'none').text();
        check('docker widths: every member on, its Off label longer: the column fits "Ausgeschaltet" before and after a member is switched off',
            drawn === FITS_MEMBER && shown === 'Ausgeschaltet' && col() === FITS_MEMBER, { drawn, shown, after: col() });
        check('docker widths, a member switched off: no page errors', t.p.errors.length === 0, t.p.errors);
    }

    {
        // Every container in a folder: the shut list drops Uptime. After the first open (measured), a folder opened or shut sets its
        // columns in the same step as its rows, read before the clock moves: a moment later moves the page a second time
        const t = await open('docker', { members: { all: ['app-d', 'app-e'], two: ['app-a', 'app-b'] }, autostart: ['app-d', 'app-e'], before: german({ mode: 'basic' }) });
        await t.settle();
        const uptime = () => t.p.$('#docker_containers th.five')[0].style.width;
        const chevron = (id) => { t.p.run(`dropDownButton(${JSON.stringify(id)})`, 'chevron'); return uptime(); };
        const shut = uptime();
        chevron('two');
        await t.settle();
        const opened = uptime();
        check('docker widths: every folder shut drops Uptime, one open shows it', shut === '0px' && parseFloat(opened) > 0, { shut, opened });
        const atShut = chevron('two');
        await t.settle();
        check('docker widths: a folder shut again drops Uptime in the same step as its rows', atShut === '0px' && uptime() === '0px', { atShut, after: uptime() });
        const atOpen = chevron('two');
        await t.settle();
        check('docker widths: a folder opened again shows Uptime in the same step as its rows', atOpen === opened && uptime() === opened, { atOpen, opened, after: uptime() });
        check('docker widths: no page errors while folders open and shut', t.p.errors.length === 0, t.p.errors);
    }
    {
        // Every container in a folder. The window made 2400 px wide (measured), a folder opened and shut, the window narrowed to 1200 px
        // with every folder shut, the folder opened again: the columns fill the 1200 px window (1198 px), as a fresh measurement does
        const t = await open('docker', { members: { all: ['app-d', 'app-e'], two: ['app-a', 'app-b'] }, autostart: ['app-d', 'app-e'], before: german({ mode: 'basic' }) });
        await t.settle();
        const win = { W: 2400 };
        Object.defineProperty(t.p.w.HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return this.querySelector(':scope > #docker_containers') ? win.W : 0; } });
        const table = () => t.p.$('#docker_containers')[0].style.minWidth;
        const chevron = () => t.p.run('dropDownButton("two")', 'chevron');
        t.p.w.dispatchEvent(new t.p.w.Event('resize'));
        await t.settle();
        chevron();
        await t.settle();
        const wide = table();
        chevron();
        await t.settle();
        win.W = 1200;
        t.p.w.dispatchEvent(new t.p.w.Event('resize'));
        await t.settle();
        chevron();
        const opened = table();
        await t.settle();
        t.p.w.fv3ResetWidthSnapshots();
        t.p.w.fv3InstallDockerTableWidthFix();
        const fresh = table();
        check('docker widths: a folder opened after the window narrowed with every folder shut fills the narrower window, as a fresh measurement does',
            wide === '2398px' && opened === '1198px' && fresh === '1198px', { wide, opened, fresh });
        check('docker widths: no page errors while the window narrows', t.p.errors.length === 0, t.p.errors);
    }
    {
        // Both views measured in a 2400 px window, the window narrowed to 1200 px in basic, then advanced switched to: it fills the
        // 1200 px window (1198 px), as a fresh measurement does, not the 2400 px one it was measured in
        const view = { mode: 'basic' };
        const t = await open('docker', { members: { all: ['app-d', 'app-e'], two: ['app-a', 'app-b'] }, autostart: ['app-d', 'app-e'], before: german(view) });
        await t.settle();
        const win = { W: 2400 };
        Object.defineProperty(t.p.w.HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return this.querySelector(':scope > #docker_containers') ? win.W : 0; } });
        const table = () => t.p.$('#docker_containers')[0].style.minWidth;
        const toggle = (mode) => switchView(t, view, mode);
        t.p.w.dispatchEvent(new t.p.w.Event('resize'));
        await t.settle();
        await toggle('advanced');
        const wide = table();
        await toggle('basic');
        win.W = 1200;
        t.p.w.dispatchEvent(new t.p.w.Event('resize'));
        await t.settle();
        await toggle('advanced');
        const switched = table();
        t.p.w.fv3ResetWidthSnapshots();
        t.p.w.fv3InstallDockerTableWidthFix();
        const fresh = table();
        check('docker widths: a view switched to after the window narrowed fills the narrower window, as a fresh measurement does',
            wide === '2398px' && switched === '1198px' && fresh === '1198px', { wide, switched, fresh });
        // The page's scrollbar (17 px) shows in advanced view only, so basic view's own columns come back. Then it shows in basic view too
        await toggle('basic');
        win.W = 1183;
        await toggle('advanced');
        win.W = 1200;
        await toggle('basic');
        const back = table();
        win.W = 1183;
        t.p.resized(t.p.$('#docker_containers')[0].parentElement);
        check('docker widths: a view switched back to fits its list again once the page\'s scrollbar shows', back === '1198px' && table() === '1181px', { back, now: table() });
        check('docker widths: no page errors while the window narrows and the view switches', t.p.errors.length === 0, t.p.errors);
    }
    {
        // Every folder shut fits a 1200 px list; a folder opened makes the page scroll, and the browser's scrollbar takes 15 px of the
        // list with no resize event. Open: the table fills the narrower list (1183 px), as a fresh measurement does; shut: 1198 px again
        const t = await open('docker', { members: { all: ['app-d', 'app-e'], two: ['app-a', 'app-b'] }, autostart: ['app-d', 'app-e'], before: (p) => {
            german({ mode: 'basic' })(p);
            const shown = () => [...p.w.document.querySelectorAll('#docker_list > tr:not(.folder)')]
                .some((r) => r.style.visibility !== 'hidden' && p.w.getComputedStyle(r).display !== 'none');
            Object.defineProperty(p.w.HTMLElement.prototype, 'clientWidth', { configurable: true,
                get() { return this.querySelector(':scope > #docker_containers') ? 1200 - (shown() ? 15 : 0) : 0; } });
        } });
        await t.settle();
        const table = () => t.p.$('#docker_containers')[0].style.minWidth;
        const shut = table();
        t.p.run('dropDownButton("two")', 'chevron');
        const opened = table();
        await t.settle();
        t.p.w.fv3ResetWidthSnapshots();
        t.p.w.fv3InstallDockerTableWidthFix();
        const fresh = table();
        t.p.run('dropDownButton("two")', 'chevron');
        const shutAgain = table();
        check('docker widths: a folder opened that brings in the page scrollbar fills the narrower list, and its shutting the wider one again',
            shut === '1198px' && opened === '1183px' && fresh === '1183px' && shutAgain === '1198px', { shut, opened, fresh, shutAgain });
        check('docker widths, the page scrollbar: no page errors', t.p.errors.length === 0, t.p.errors);
    }
    {
        // A web font still loading at the draw (the browser's document.fonts, the boundary): once it has loaded, each view is
        // measured again in it. Application's header reads 200 px in the fallback font, 260 px in the loaded one
        const fonts = { status: 'loading' };
        const view = { mode: 'basic' };
        fonts.ready = new Promise((resolve) => { fonts.load = () => { fonts.status = 'loaded'; resolve(fonts); }; });
        const t = await open('docker', { members: { all: ['app-d', 'app-e'], two: ['app-a', 'app-b'] }, autostart: ['app-d', 'app-e'], before: (p) => {
            german(view)(p);
            Object.defineProperty(p.w.document, 'fonts', { configurable: true, value: fonts });
            const box = p.w.HTMLElement.prototype.getBoundingClientRect;
            p.w.HTMLElement.prototype.getBoundingClientRect = function () {
                const w = fonts.status === 'loaded' ? 260 : 200;
                return this.matches('#docker_containers > thead > tr > th:first-child') && !this.style.width
                    ? { width: w, height: 20, left: 0, right: w, top: 0, bottom: 20, x: 0, y: 0 } : box.call(this);
            };
        } });
        await t.settle();
        const app = () => t.p.$('#docker_containers > thead > tr > th')[0].style.width;
        const drawn = app();
        // Basic measured in the fallback font, and Advanced too: switched to while the font loads
        await switchView(t, view, 'advanced');
        fonts.load();
        // fv3ScheduleWidthFix waits 150 ms
        await new Promise((resolve) => setTimeout(resolve, 300));
        await t.settle();
        const loaded = app();
        await switchView(t, view, 'basic');
        const back = app();
        check('docker widths: a font that loads after the draw: the view on screen is measured again in it, and the other once switched to',
            drawn === '200px' && loaded === '260px' && back === '260px', { drawn, loaded, back });
        check('docker widths, a font loaded late: no page errors', t.p.errors.length === 0, t.p.errors);
    }
    // Headers (nat) almost fill the 1224 px list: rounding up the columns outside the middle overshoots it by 1 px. label: its text,
    // the header's 1 px left padding and a quarter of its 1 px right one; value: app-a's nowrap cells. A hidden column has no width drawn, only saved
    const rounding = async (nat, label, value = {}, listW = 1224) => {
        const view = german({ mode: 'advanced' });
        const t = await open('docker', { members: { all: ['app-d', 'app-e'], two: ['app-a', 'app-b'] }, autostart: ['app-d', 'app-e'], before: (p) => {
            view(p);
            p.$('<style>').text(Object.keys(value).map((i) => `#ct-app-a > td:nth-child(${+i + 1}){white-space:nowrap}`).join('')).appendTo('head');
            const index = (el) => [...el.parentElement.children].indexOf(el);
            const rect = (w) => ({ width: w, height: 20, left: 0, right: w, top: 0, bottom: 20, x: 0, y: 0 });
            const box = p.w.HTMLElement.prototype.getBoundingClientRect;
            p.w.HTMLElement.prototype.getBoundingClientRect = function () {
                // A container's cells are drawn as wide as their headers
                if (this.matches('#docker_list > tr:not(.folder) > td')) return this.closest('table').tHead.rows[0].cells[index(this)].getBoundingClientRect();
                return this.matches('#docker_containers > thead > tr > th') && !this.style.width ? rect(nat[index(this)]) : box.call(this);
            };
            const text = p.w.Range.prototype.getBoundingClientRect;
            p.w.Range.prototype.getBoundingClientRect = function () {
                const el = this.startContainer.nodeType === 1 ? this.startContainer : this.startContainer.parentElement;
                if (el.matches('#docker_containers > thead > tr > th')) return rect(label[index(el)] - 1.25);
                return el.matches('#ct-app-a > td') && value[index(el)] ? rect(value[index(el)]) : text.call(this);
            };
            Object.defineProperty(p.w.HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return this.querySelector(':scope > #docker_containers') ? listW : 0; } });
            // jsdom lays nothing out: a shown row of the list has a box, as in a browser
            const rects = p.w.Element.prototype.getClientRects;
            p.w.Element.prototype.getClientRects = function () {
                if (!this.matches('#docker_containers > tbody > tr')) return rects.call(this);
                return p.w.getComputedStyle(this).display === 'none' ? [] : [rect(1)];
            };
        } });
        await t.settle();
        t.p.run('dropDownButton("two")', 'chevron');
        await t.settle();
        // The list drawn from its saved widths, as on a refresh: how many times that measured it again
        const redrawn = () => { const { runs } = t.p.w.fv3GetWidthState(); t.p.w.fv3ReplayOrMeasureWidths(); return t.p.w.fv3GetWidthState().runs - runs; };
        // The same after app-a's Uptime grew by 60 px: Uptime's width
        const grow = () => { value[9] += 60; nat[9] += 60; redrawn(); return parseFloat(t.p.$('#docker_containers > thead > tr > th')[9].style.width); };
        // The list at a display scale: the widths app-a's cells and the headers are capped at
        const scaled = (ratio) => {
            t.p.w.devicePixelRatio = ratio;
            t.p.w.fv3ApplyCachedWidths();
            return { cells: [...new Set([...t.p.$('#ct-app-a')[0].cells].map((td) => t.p.w.getComputedStyle(td).maxWidth))],
                headers: t.p.$('#docker_containers > thead > tr > th').toArray().map((th) => parseFloat(th.style.maxWidth)) };
        };
        return { redrawn, grow, scaled, cols: t.p.$('#docker_containers > thead > tr > th').toArray().map((th) => parseFloat(th.style.width)),
            saved: t.p.w.fv3GetWidthState().snapshots.expanded, min: t.p.$('#docker_containers')[0].style.minWidth, errors: t.p.errors };
    };
    const sum = (cols) => cols.reduce((a, b) => a + b, 0);

    {
        // The px comes off a middle column with room above its label, never Volume Mappings at its 120 px label, and the row fills 1222 px
        const LABEL = [70, 70, 84, 84, 84, 84, 120, 70, 70, 70];
        const { cols, errors } = await rounding([300.5, 100, 100, 100, 100, 100, 120, 100.5, 100, 100.5], LABEL);
        check('docker widths: rounding never takes Volume Mappings below its label, and the row fills the list',
            cols[6] >= 120 && cols.every((w, i) => w >= LABEL[i]) && sum(cols) === 1222, { cols });
        check('docker widths, rounding: no page errors', errors.length === 0, errors);
    }

    {
        // Volume Mappings at its label, LAN IP:Port at its 130 px one-line value, Container Port hidden by the user's CSS: the px
        // comes off Container IP, the one with room
        const LABEL = [70, 70, 84, 84, 84, 84, 120, 70, 70, 70];
        const { cols, saved, min, errors } = await rounding([370.5, 100, 100, 100, 0, 130, 120, 100.5, 100, 100.5], LABEL, { 5: 130 });
        check('docker widths: rounding keeps a one-line value whole and a hidden column hidden, and takes the px where there is room',
            cols[3] === 99 && Number.isNaN(cols[4]) && saved[4] === 0 && cols[5] === 130 && cols[6] === 120 && sum(saved) === 1222 && min === '1222px',
            { cols, saved, min });
        check('docker widths, rounding past a value and a hidden column: no page errors', errors.length === 0, errors);
    }
    {
        // Too narrow for every column's full width. The narrowest, 1279 px: Autostart its 92 px switch line, Uptime its text (162 px, the
        // cell's 6 px left padding and a quarter of its 20 px right one), the middle ones their labels
        const LABEL = [70, 70, 84, 84, 84, 84, 120, 70, 70, 70], full = () => [320, 138, 104, 104, 104, 104, 140, 100, 100, 188];
        const fits = await rounding(full(), LABEL, { 9: 162 }, 1294);
        check('docker widths: in a list too narrow for the full widths, each column gives its share of its blank room, and the row fills the list',
            same(fits.cols, [320, 138, 86, 86, 86, 86, 124, 100, 92, 174]) && fits.min === '1292px', fits);
        const least = await rounding(full(), LABEL, { 9: 162 }, 1281);
        check('docker widths: a list just wide enough for the narrowest columns takes them, and does not scroll',
            same(least.cols, [320, 138, 84, 84, 84, 84, 120, 100, 92, 173]) && least.min === '1279px', least);
        const over = await rounding(full(), LABEL, { 9: 162 }, 1280);
        check('docker widths: a list 1 px too narrow for the narrowest columns scrolls at its full widths, not with its labels run together',
            same(over.cols, full()) && over.min === '1402px', over);
        const again = [fits.redrawn(), over.redrawn()];
        check('docker widths, a list too narrow: a refresh draws it from its saved widths, not measured again', same(again, [0, 0]), { again });
        const [plain, scaled] = [over.scaled(1), over.scaled(1.25)];
        check('docker widths, a list too narrow: at a 125 % display scale no label and no cell of a container widens its column',
            same(scaled, { cells: ['0px'], headers: over.cols }) && same(plain.cells, ['none']), { plain, scaled });
        const grown = least.grow();
        check("docker widths: an Uptime grown past its narrowed column is measured again and stays whole", grown === 248, { grown });
        const errors = [fits, least, over].flatMap((list) => list.errors);
        check('docker widths, a list too narrow: no page errors', errors.length === 0, errors);
    }
    // "Listing height: fixed", in a 1420 px list whose own scrollbar takes 8 px: each row's cells as wide as the headers they span, over
    // Unraid's inline pins, and the last one 8 px short. Returns the rows checked, and each cell that is not
    const fixedRows = async (opts) => {
        const box = { W: 1420 };
        const t = await open('docker', { autostart: ['app-d'], ...opts, before: (p) => {
            german({ mode: 'advanced' })(p);
            p.$('#docker_containers > thead, #docker_list').addClass('fixed');
            const wide = (list, other) => ({ configurable: true, get() { return this.id === 'docker_list' ? box.W - list : this.querySelector(':scope > #docker_containers') ? other() : 0; } });
            Object.defineProperty(p.w.HTMLElement.prototype, 'offsetWidth', wide(0, () => box.W));
            Object.defineProperty(p.w.HTMLElement.prototype, 'clientWidth', wide(8, () => box.W));
        } });
        await t.settle();
        const p = t.p;
        // An orphan image's row, as DockerContainers.php writes it up to Unraid 7.3 and from 7.4, and the empty list's line; then Unraid's
        // pin on each cell
        const orphan = (columns) => `<tr class="advanced"><td>(orphan image)</td><td colspan="${columns}">Image ID</td><td>Created</td></tr>`;
        p.$('#docker_list').append(orphan(6), orphan(8), '<tr><td colspan="10">No Docker containers installed</td></tr>');
        p.$('#docker_list td').css('width', '50px');
        const px = (el) => p.w.getComputedStyle(el).width;
        const rows = () => {
            const heads = p.$('#docker_containers > thead > tr > th').toArray().map((th) => parseFloat(th.style.width));
            const shown = p.$('#docker_list > tr').toArray();
            const wrong = shown.flatMap((tr) => {
                let col = 0;
                return [...tr.cells].flatMap((td) => {
                    const from = col;
                    col += td.colSpan;
                    const spans = td.colSpan > 1 && tr.cells.length > 1 && !tr.classList.contains('folder');
                    const want = spans ? 'auto' : `${heads.slice(from, col).reduce((a, b) => a + b, 0) - (col === heads.length ? 8 : 0)}px`;
                    return px(td) === want ? [] : [`${tr.className} cell ${from}: ${px(td)}, not ${want}`];
                });
            });
            return { rows: shown.length, total: heads.reduce((a, b) => a + b, 0), wrong };
        };
        return { t, box, rows };
    };
    {
        const two = { members: { all: ['app-d', 'app-e'], two: ['app-a', 'app-b'] }, loose: ['app-c'] };
        for (const [what, opts, count] of [['folders', two, 6], ['folders whose Version cell is merged into the preview', { ...two, settings: { update_column: true } }, 6],
            ['no folders', { members: {}, loose: ['app-c', 'app-d'] }, 5]]) {
            const { t, rows } = await fixedRows(opts);
            const at = rows();
            const merged = t.p.$('#docker_list > tr.folder > td.updatecolumn').length;
            check(`docker widths, listing height fixed, ${what}: every row's cells take their headers' widths`,
                same(at.wrong, []) && at.rows === count && at.total >= 1420 && merged === (what === 'folders' ? 2 : 0), { ...at, merged });
            check(`docker widths, listing height fixed, ${what}: no page errors`, t.p.errors.length === 0, t.p.errors);
        }
    }
    {
        // The list's box narrows with no window resize (the page's scrollbar): sized again in the observer's callback. With a window resize:
        // once, by its timer. Hidden in a tab: not at all
        const { t, box, rows } = await fixedRows({ members: { all: ['app-d', 'app-e'] }, loose: ['app-c'] });
        const runs = () => t.p.w.fv3GetWidthState().runs;
        const list = t.p.$('#docker_containers')[0].parentElement;
        const counts = [];
        const step = async (W, before = () => {}) => {
            const from = runs();
            box.W = W;
            before();
            t.p.resized(list);
            const now = runs() - from;
            await t.settle();
            counts.push([now, runs() - from]);
        };
        await step(1403);
        await step(1300, () => t.p.w.dispatchEvent(new t.p.w.Event('resize')));
        await step(1290);
        await step(0);
        await step(1290);
        check('docker widths: a list box narrowed by the page\'s scrollbar is measured at once, by a window resize once after it, hidden or shown again never',
            same(counts, [[1, 1], [0, 1], [1, 1], [0, 0], [0, 0]]) && same(rows().wrong, []), { counts, ...rows() });
        // Wider than 1273 px the columns bring up the page's scrollbar, and the box is 1273 px; no wider, it goes, and the box is 1290 px
        const table = t.p.$('#docker_containers')[0];
        let W = 1290;
        Object.defineProperty(box, 'W', { get: () => {
            const min = parseFloat(table.style.minWidth);
            if (min) W = min > 1273 ? 1273 : 1290;
            return W;
        } });
        const turns = [0, 0].map(() => { const from = runs(); t.p.resized(list); return [runs() - from, table.style.minWidth]; });
        check('docker widths: a list whose own columns show and hide the page\'s scrollbar keeps the narrower fit', same(turns, [[3, '1273px'], [2, '1273px']]), { turns });
        check('docker widths, the box watched: no page errors', t.p.errors.length === 0, t.p.errors);
    }
    // The VM list's three columns stubbed (no layout in jsdom): drawn under Unraid's styles, least at width 0, broken: Name's with FV3's
    // name breaks on. fonts: a web font loading at the draw, 9 px a character, not 7. folderLine: the folder's line. box: the list box's width
    const vmWidths = async (drawn, least, { autostart = ['vm-b'], i18n, name = 'a-very-long-vm-name', fonts, folderLine = 0, broken = least[0], members = { two: [name, 'vm-b'] },
        box = drawn.reduce((a, b) => a + b) } = {}) => {
        const t = await open('vm', { members, autostart, loose: members.two ? [] : [name] });
        const p = t.p;
        if (i18n) p.$.i18n = (key) => i18n[key] || key;
        if (fonts) Object.defineProperty(p.w.document, 'fonts', { configurable: true, value: fonts });
        p.$('<style>').text('.switch-button-label{float:left}.switch-button-background{float:left;margin:1px 10px}#kvm_list td{padding:4px 20px 4px 6px}').appendTo('head');
        // The VMs page's own sheets: folder-common.css shows a mixed folder's Mix in place of its On and Off
        ['styles/folder-common.css', 'styles/vm.css'].forEach((f) => p.$('<style>').text(read(f)).appendTo('head'));
        const tbl = p.$('#kvm_table')[0];
        const ths = p.$('#kvm_table > thead > tr > th').toArray();
        Object.defineProperty(tbl.parentElement, 'clientWidth', { configurable: true, value: box });
        const breaks = () => !!p.w.document.getElementById('fv3-name-breaks');
        p.w.HTMLElement.prototype.getBoundingClientRect = function () {
            let w = 0;
            if (p.w.getComputedStyle(this).display === 'none') w = 0;
            else if (this.matches('th')) {
                // Name pinned below Unraid's width: Description, the one middle column, takes the rest
                const base = tbl.style.width === '0px' ? [breaks() ? broken : least[0], ...least.slice(1)] : drawn;
                const i = ths.indexOf(this);
                const pinned = parseFloat(ths[0].style.width);
                w = parseFloat(this.style.width) || (i === 1 && pinned ? Math.max(least[1], base[1] + base[0] - pinned) : base[i]);
            } else if (this.matches('.folder-name-sub')) w = this.style.width === 'max-content' ? folderLine : 0;
            else if (this.matches('.outer')) w = text(this.querySelector('.inner')) + 40;
            else if (this.matches('.switch-button-background')) w = 25;
            else if (this.matches('.switch-button-label')) w = 7 * this.textContent.length;
            return { width: w, height: 20, left: 0, right: w, top: 0, bottom: 20, x: 0, y: 0 };
        };
        p.w.Element.prototype.getClientRects = function () {
            for (let el = this; el; el = el.parentElement) if (p.w.getComputedStyle(el).display === 'none') return [];
            return [this.getBoundingClientRect()];
        };
        // A name wraps at its spaces, as in a narrow column, unless its cell keeps it on one line
        const text = (el) => {
            const name = el.querySelector('a').textContent;
            const line = p.w.getComputedStyle(el.closest('td')).whiteSpace === 'nowrap' ? name : name.split(' ').reduce((a, b) => (b.length > a.length ? b : a));
            return (fonts && fonts.status === 'loaded' ? 9 : 7) * line.length;
        };
        p.run('fv3LockVmWidths()', 'the VM width lock');
        const state = () => ({ cols: ths.map((th) => th.style.width), min: tbl.style.minWidth, layout: tbl.style.tableLayout, runs: p.w.fv3GetVmWidthState().runs });
        const locked = state();
        const cut = breaks();
        if (!members.two) return { locked, cut, errors: p.errors };
        let loaded;
        if (fonts) {
            fonts.load();
            await t.settle();
            loaded = state();
        }
        p.run('dropDownButton("two")', 'chevron');
        await t.settle();
        const opened = state();
        p.run('dropDownButton("two")', 'chevron');
        await t.settle();
        const shut = state();
        // Under "Listing height: fixed", two open: each cell's width as the rows' own table takes it, Unraid's empty-list line too
        // (VMMachines.php), which Unraid's fixed height pins as it pins every cell
        p.$('#kvm_table > thead, #kvm_list').addClass('fixed');
        p.$('#kvm_list').append('<tr><td colspan="3" style="text-align:center;padding-top:12px;width:1420px">No Virtual Machines installed</td></tr>');
        p.run('dropDownButton("two")', 'chevron');
        await t.settle();
        const cells = (sel) => p.$(sel).first().children('td').toArray().map((td) => p.w.getComputedStyle(td).width);
        const fixed = { vm: cells('#kvm_list > tr.folder-element:not([child-id])'), folder: cells('#kvm_list > tr.folder'), empty: cells('#kvm_list > tr:last') };
        // vm-b's switch pressed, then a-very-long-vm-name's: with both off at the start (autostart []), the folder turns mixed and back
        const flips = [];
        for (const n of ['vm-b', 'a-very-long-vm-name']) {
            await t.clickMember(n);
            flips.push({ mixed: t.folder('two').mixed, autostart: ths[2].style.width });
        }
        return { locked, cut, loaded, opened, shut, fixed, flips, errors: p.errors };
    };
    {
        const { locked, opened, shut, fixed, errors } = await vmWidths([300, 150, 60], [120, 100, 60]);
        check('vm widths: Name is its longest line (19 × 7, its icon 40, the folder\'s indented padding 40, and 10: 223), under Unraid\'s 300; '
            + 'Autostart its widest switch (track 25, margins 20, Off 21, padding 26: 92); Description takes the rest (150 + 77 − 32: 195), in fixed layout',
            same(locked, { cols: ['223px', '195px', '92px'], min: '510px', layout: 'fixed', runs: locked.runs }), locked);
        check('vm widths: a folder opened and shut measures nothing and moves no column', same(opened, locked) && same(shut, locked), { opened, shut });
        check("vm widths, listing height fixed: a VM's cells and a folder's take their headers' widths, the empty list's line the whole list's, not Unraid's pin",
            same(fixed, { vm: ['223px', '195px', '92px'], folder: ['223px', '195px', '92px'], empty: ['510px'] }), fixed);
        check('vm widths: no page errors', errors.length === 0, errors);
    }
    {
        // Description has 10 px above its narrowest: it gives those, and the list grows past the window rather than squeeze it
        const { locked, errors } = await vmWidths([223, 80, 60], [120, 70, 60]);
        check('vm widths: a column with too little room gives only that, and the table grows (223 + 70 + 92: 385)',
            same(locked, { cols: ['223px', '70px', '92px'], min: '385px', layout: 'fixed', runs: locked.runs }), locked);
        check('vm widths, too little room: no page errors', errors.length === 0, errors);
    }
    {
        // German, no folder mixed when drawn: Autostart fits Aus (92), then the folder's Gemischt line once a member's switch turns it
        // mixed, the track 25 and its margins 20, Gemischt 56 and the cell's padding 26 (127), and Ein (92, as Aus) once it is all on
        const { locked, flips, errors } = await vmWidths([150, 300, 60], [120, 100, 60], { autostart: [], i18n: { on: 'Ein', off: 'Aus', mixed: 'Gemischt' } });
        check('vm widths: Autostart fits a folder that is off, then its mixed label, then its on label',
            locked.cols[2] === '92px' && same(flips, [{ mixed: true, autostart: '127px' }, { mixed: false, autostart: '92px' }]), { locked, flips });
        check('vm widths, German: no page errors', errors.length === 0, errors);
    }
    {
        // 60 characters that cannot wrap, in a 540 px list: whole they take 380, with Description's narrowest 100 and Autostart's 92 a 572 px list
        const long = { name: 'x'.repeat(60), broken: 120 };
        const { locked, cut, opened, shut, errors } = await vmWidths([380, 100, 60], [380, 100, 60], long);
        check('vm widths: a name that would widen the list past its box breaks onto another line, and the list fits (540 − 100 − 92: 348)',
            cut && same(locked, { cols: ['348px', '100px', '92px'], min: '540px', layout: 'fixed', runs: locked.runs }), { locked, cut });
        check('vm widths, a broken name: a folder opened and shut moves no column', same(opened, locked) && same(shut, locked), { opened, shut });
        check('vm widths, a broken name: no page errors', errors.length === 0, errors);
        const narrow = await vmWidths([380, 40, 60], [380, 100, 60], long);
        check("vm widths: a broken name keeps the room a folder's name may take (300 and the cell's padding 26: 326), and the list grows",
            narrow.cut && same(narrow.locked.cols, ['326px', '100px', '92px']), narrow.locked);
        const spare = await vmWidths([223, 100, 120], [120, 100, 60], { box: 430 });
        check('vm widths: a list still too wide takes what Autostart has past its switch, and breaks no name (430 − 223 − 100: 107)',
            !spare.cut && same(spare.locked.cols, ['223px', '100px', '107px']), spare);
        const none = await vmWidths([380, 100, 60], [380, 100, 60], { ...long, members: {} });
        check("vm widths: with no folders a long name stays whole, as on Unraid's own list", !none.cut && none.locked.cols[0] === '380px', none);
    }
    {
        const { locked, errors } = await vmWidths([400, 150, 60], [120, 100, 60], { name: 'x'.repeat(60) });
        check('vm widths: a name whose line is past Unraid\'s 400 px (60 × 7 + 40 + 40 + 10: 510) gives Name those 400 '
            + '(Description 150 − 32: 118)', same(locked, { cols: ['400px', '118px', '92px'], min: '610px', layout: 'fixed', runs: locked.runs }), locked);
        check('vm widths, a long name: no page errors', errors.length === 0, errors);
    }
    {
        const { locked, errors } = await vmWidths([150, 300, 60], [120, 100, 60]);
        check("vm widths: a name wider than Unraid's Name (223, Unraid's 150) leaves Name at Unraid's 150 (Description 300 − 32: 268)",
            same(locked, { cols: ['150px', '268px', '92px'], min: '510px', layout: 'fixed', runs: locked.runs }), locked);
        check("vm widths, a name past Unraid's Name: no page errors", errors.length === 0, errors);
    }
    {
        const { locked, errors } = await vmWidths([300, 150, 60], [120, 100, 60], { name: 'vm', folderLine: 200 });
        check("vm widths: a folder's line with its chevron (200, the cell's padding 26, and 10: 236), past its VMs' names (vm-b, 4 × 7 + 90: 118), "
            + 'sizes Name (Description 150 + 64 − 32: 182)', same(locked, { cols: ['236px', '182px', '92px'], min: '510px', layout: 'fixed', runs: locked.runs }), locked);
        check("vm widths, a folder's line: no page errors", errors.length === 0, errors);
    }
    {
        const { locked, errors } = await vmWidths([300, 150, 60], [120, 100, 60], { name: 'my windows eleven vm' });
        check('vm widths: a name with spaces is fitted on one line (20 × 7 + 90: 230), not at its longest word (Description 150 + 70 − 32: 188)',
            same(locked, { cols: ['230px', '188px', '92px'], min: '510px', layout: 'fixed', runs: locked.runs }), locked);
        check('vm widths, a name with spaces: no page errors', errors.length === 0, errors);
    }
    {
        const fonts = { status: 'loading' };
        fonts.ready = new Promise((resolve) => { fonts.load = () => { fonts.status = 'loaded'; resolve(fonts); }; });
        const { locked, loaded, errors } = await vmWidths([300, 150, 60], [120, 100, 60], { fonts });
        check('vm widths: a font that loads after the draw: the list is measured again in it (Name 19 × 9 + 90: 261, Description 150 + 39 − 32: 157)',
            locked.cols[0] === '223px' && same(loaded, { cols: ['261px', '157px', '92px'], min: '510px', layout: 'fixed', runs: locked.runs + 1 }), { locked, loaded });
        check('vm widths, a font loaded late: no page errors', errors.length === 0, errors);
    }
    {
        // Unraid draws the list again as a VM starts or stops; FV3 measures it again on each draw
        const t = await open('vm', { members: { two: ['a-very-long-vm-name', 'vm-b'] }, autostart: ['vm-b'] });
        const p = t.p;
        const box = p.$('#kvm_table')[0].parentElement;
        let made = 0;
        const Observer = p.w.ResizeObserver;
        p.w.ResizeObserver = class extends Observer { observe(el) { if (el === box) made++; super.observe(el); } };
        const runs = p.w.fv3GetVmWidthState().runs;
        p.g('loadlist()');
        p.g('fv3DrawList()');
        await t.settle();
        const again = p.w.fv3GetVmWidthState().runs - runs;
        check("vm widths: the list drawn and measured again watches its box with the one observer it has", again >= 1 && made === 0, { again, made });
        check('vm widths, drawn again: no page errors', p.errors.length === 0, p.errors);
    }
    done();
})();
