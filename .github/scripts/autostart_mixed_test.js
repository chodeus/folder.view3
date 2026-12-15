// node .github/scripts/autostart_mixed_test.js — the folder autostart switch's three states (on, off, mixed) on the Docker
// and VMs pages, through the real folderAutostart and member-change handlers in jsdom (npm ci in this folder first)
'use strict';
const vm = require('vm');
const fs = require('fs');
const { JSDOM, VirtualConsole } = require('jsdom');

const { check, done, read, scriptHelpers } = require('./preview_pages_harness.js');

const JQUERY = fs.readFileSync(require.resolve('jquery/dist/jquery.js'), 'utf8');
const part = (rel, from, to) => {
    const src = read(rel);
    const start = src.indexOf(from);
    const end = start < 0 ? -1 : (to === null ? src.length : src.indexOf(to, start));
    if (end < 0) throw new Error(`${rel}: "${from}" up to "${to}" not found`);
    return src.slice(start, end);
};

// A folder id with '-' in it: the handlers strip the ends of folder-<id>-auto and folder-<id>-element rather than split
const ID = 'my-apps-1';

// Unraid's switchButton as far as these handlers see it: a .switch-button-background after the input that toggles it on click,
// and the 'checked' option, which (like the real one) fires the input's change when it changes the state
const fakeSwitchButton = ($) => function (opts, key, value) {
    return this.each(function () {
        const $input = $(this);
        const set = (checked) => { $input.prop('checked', checked); $input.trigger('change'); };
        if (opts === 'option' && key === 'checked') {
            if ($input.prop('checked') !== value) set(value);
            return;
        }
        $input.prop('checked', !!opts.checked);
        const $bg = $('<div class="switch-button-background"><div class="switch-button-button"></div></div>').insertAfter($input);
        $('<span class="switch-button-label off">').insertAfter($bg);
        $('<span class="switch-button-label on">').insertAfter($bg.next());
        $bg.on('click', () => set(!$input.prop('checked')));
    });
};

async function page(kind) {
    const errors = [];
    const vc = new VirtualConsole();
    vc.on('jsdomError', (e) => errors.push(`jsdom: ${e.message}`));
    // A member's autostart cell: Docker has it right after td.advanced, a VM has it as the row's last cell
    const memberRow = (name) => kind === 'docker'
        ? `<tr class="sortable folder-${ID}-element" data-name="${name}"><td class="ct-name"><span class="appname"><a>${name}</a></span></td><td class="advanced"></td><td><input type="checkbox" class="autostart"></td></tr>`
        : `<tr class="sortable folder-${ID}-element" data-name="${name}"><td class="vm-name">${name}</td><td><input type="checkbox" class="autostart"></td></tr>`;
    const dom = new JSDOM(`<!doctype html><html><body><table><tbody>
        <tr class="sortable folder-id-${ID} folder"><td class="folder-autostart"><input type="checkbox" id="folder-${ID}-auto" class="autostart" style="display:none"></td></tr>
        ${['app-a', 'app-b', 'app-c'].map(memberRow).join('')}
        </tbody></table></body></html>`,
    { url: `http://tower.local/${kind === 'docker' ? 'Docker' : 'VMs'}`, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
    const w = dom.window;
    const run = (src, filename) => new vm.Script(src, { filename }).runInContext(dom.getInternalVMContext());
    w.eval(JQUERY);
    const $ = w.$;
    $.i18n = (key) => key;
    $.fn.switchButton = fakeSwitchButton($);

    // Every member switch click is one UpdateConfig.php call: count them, and answer it so the Docker loop does not wait 3 s
    const clicks = [];
    $(w.document).on('change', `tr.folder-${ID}-element input.autostart`, function () {
        clicks.push($(this).closest('tr').attr('data-name'));
        setTimeout(() => $(w.document).trigger('ajaxComplete'), 0);
    });

    run(scriptHelpers(read('langs/script.php')), 'script.php');
    run(read('scripts/debug.js'), 'debug.js');
    run(part('scripts/shared.js', '// ---- Folder autostart switch: on, off or mixed ----', null), 'shared.js');
    if (kind === 'docker') run(part('scripts/docker.js', '// Folder autostart toggle', '// Folder controls'), 'docker.js');
    else run(part('scripts/vm.js', 'const folderAutostart = (el) =>', 'const dropDownButton'), 'vm.js');

    const members = () => $(`tr.folder-${ID}-element`).toArray();
    const box = (row) => $(row).find('input.autostart');
    const memberStates = () => members().map((row) => box(row).prop('checked'));
    // Members start as a, c on and b off, and the folder is drawn the way createFolder draws it: unchecked and mixed
    for (const [i, row] of members().entries()) $(box(row)).switchButton({ checked: i !== 1 });
    clicks.length = 0;
    const $folder = $(`#folder-${ID}-auto`);
    $folder.switchButton({ checked: false });
    run(`fv3MarkAutostartMixed(${JSON.stringify(ID)}, true)`, 'init');
    $folder.off('change', w.eval('folderAutostart')).on('change', w.eval('folderAutostart'));

    const $td = $folder.closest('td');
    const state = () => ({
        folder: $folder.prop('checked'),
        mixed: $td.hasClass('fv3-autostart-mixed'),
        // The label's text and its data-i18n key, which script.php's later translation pass needs
        label: $td.children('.fv3-autostart-mixed-label').map((i, e) => `${$(e).text()}|${$(e).attr('data-i18n')}`).get(),
        members: memberStates()
    });
    const settle = () => new Promise((r) => setTimeout(r, 50));
    const clickMember = async (i) => { $(members()[i]).find('.switch-button-background').trigger('click'); await settle(); };
    const clickFolder = async () => { $td.children('.switch-button-background').trigger('click'); await settle(); };
    const clickMixLabel = async () => { $td.children('.fv3-autostart-mixed-label').trigger('click'); await settle(); };
    return { state, clicks, clickMember, clickFolder, clickMixLabel, errors };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

(async () => {
    for (const kind of ['docker', 'vm']) {
        const p = await page(kind);
        let s = p.state();
        check(`${kind}: some members autostart: the folder is unchecked, mixed, with one "Mix" label`,
            same(s, { folder: false, mixed: true, label: ['Mix|mixed'], members: [true, false, true] }), s);

        await p.clickMember(1);
        s = p.state();
        check(`${kind}: the last member switched on: the folder turns on and is no longer mixed, no other member is switched`,
            same(s, { folder: true, mixed: false, label: [], members: [true, true, true] }) && same(p.clicks, ['app-b']), { s, clicks: p.clicks });

        p.clicks.length = 0;
        await p.clickMember(0);
        s = p.state();
        check(`${kind}: one member switched off: the folder is mixed again and does not switch the others off`,
            same(s, { folder: false, mixed: true, label: ['Mix|mixed'], members: [false, true, true] }) && same(p.clicks, ['app-a']), { s, clicks: p.clicks });

        p.clicks.length = 0;
        await p.clickMixLabel();
        s = p.state();
        check(`${kind}: a click on a mixed folder's MIX label switches on only the members that were off`,
            same(s, { folder: true, mixed: false, label: [], members: [true, true, true] }) && same(p.clicks, ['app-a']), { s, clicks: p.clicks });

        p.clicks.length = 0;
        await p.clickFolder();
        s = p.state();
        check(`${kind}: a click on an on folder switches every member off`,
            same(s, { folder: false, mixed: false, label: [], members: [false, false, false] }) && same(p.clicks, ['app-a', 'app-b', 'app-c']), { s, clicks: p.clicks });

        check(`${kind}: no page errors`, p.errors.length === 0, p.errors);
    }
    done();
})();
