// node .github/scripts/apply_defaults_test.js — the settings page's Apply Defaults on the page's own form: it saves the settings, then
// sends the defaults alone, once per folder type, through the real $.post. Never a whole folder from the copy the page loaded (needs php)
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { JSDOM, VirtualConsole } = require('jsdom');

const { fakeXhr, scriptHelpers, spokenName, check, done, read, phpServer } = require('./preview_pages_harness.js');

// Part of a shipped file, from one of its own lines up to another
const part = (rel, from, to) => {
    const src = read(rel);
    const start = src.indexOf(from);
    const end = start < 0 ? -1 : src.indexOf(to, start);
    if (end < 0) throw new Error(`${rel}: "${from}" up to "${to}" not found`);
    return src.slice(start, end);
};
// The Dashboard and Defaults panels of the settings page: every control the settings form reads, and the Apply Defaults button
const panels = part('FolderView3.page', '<div class="fv3-page-panel" id="fv3-panel-dashboard"', '<div class="fv3-page-panel" id="fv3-panel-autostart"');
// Unraid's own .orange-text
const ORANGE = '#e68a00';
const dom = new JSDOM(`<!doctype html><html><head><style>.orange-text { color: ${ORANGE}; }</style></head><body>${panels}</body></html>`,
    { url: 'http://tower.local/Settings/FolderView3', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: new VirtualConsole() });
const w = dom.window;
const run = (src, filename) => new vm.Script(src, { filename }).runInContext(dom.getInternalVMContext());
w.eval(fs.readFileSync(require.resolve('jquery/dist/jquery.js'), 'utf8'));
w.$.i18n = (key) => key;
w.Response = Response;
run(scriptHelpers(read('langs/script.php')), 'script.php');
run(read('scripts/debug.js'), 'debug.js');
run(read('scripts/form-fields.js'), 'form-fields.js');

// Unraid's dialog: what the page opened, and a confirm dialog's callback for the test to answer
const dialogs = [];
let confirm = null;
w.swal = (o, answer) => { confirm = answer || null; dialogs.push(`${o.type}: ${String(o.text).replace(/<br>/g, '\n').replace(/<[^>]*>/g, '').replace('Download Debug Info', '').trim()}`); };
w.swal.close = () => {};

// The shipped script's own code for all of it: the settings form (collect, load, save), the folder loader, the batch helpers and
// the Apply Defaults handler. The test adds one line of its own, fv3tLoad, which calls the shipped loaders
const source = read('scripts/folderview3.js');
const lift = (name) => source.match(new RegExp(`^const ${name} = [\\s\\S]*?^};`, 'm'))[0];
run([part('scripts/folderview3.js', 'const escapeHtml = ', '// shared.js is not loaded on this page'),
    source.match(/^let dockers = .*$/m)[0], source.match(/^let vms = .*$/m)[0], lift('fv3PageFolderIds'), lift('populateTable'),
    source.match(/^const swalLoaderOpts = .*$/m)[0], lift('postEach'), lift('showBatchErrors'),
    part('scripts/folderview3.js', 'const fv3ToggleMap = ', 'const fv3ExportAll'),
    'window.fv3tLoad = async () => { await loadDashboardSettings(); return populateTable(); };'].join('\n'), 'folderview3.js');

const SERVER = '/plugins/folder.view3/server/';
const JSON_HEAD = { type: 'application/json', headers: { 'X-FV3-Answer': '1' } };
const OK = { status: 200, body: '{"success":true}', ...JSON_HEAD };
const REFUSED = { status: 500, body: '{"error":"Could not write docker.json — nothing was saved"}', ...JSON_HEAD };
const SAVE_REFUSED = { status: 500, body: '{"error":"Could not write settings.json — the previous settings are unchanged"}', ...JSON_HEAD };
const DROPPED = { status: 200, body: '', type: 'text/html' };
const DOCKERS = { a1: { name: 'Apps', containers: ['old-name'], settings: { lock_colors: true, preview: 0 } }, m1: { name: 'Media', containers: [], settings: {} } };
const VMS = { v1: { name: 'Desktops', containers: [], settings: {} } };
// What the user sets on the Defaults panel before the click
const fillForm = () => {
    w.$('select#default-preview').val('2');
    w.$('select#default-overflow').val('scroll');
    w.$('#default-preview-hover').prop('checked', true);
    w.$('#default-border-color-text').val('#abcdef');
    w.$('#default-vertical-bars-color-text').val('#123456');
    w.$('#default-separator-color-text').val('rgba(0,0,0,0.5)');
    w.$('#default-update-color-text').val('#00aa00');
    w.$('#default-update-folder-color-text').val('#0000ff');
    w.$('#default-preview-text-width').val('30%');
    w.$('#default-context-graph-time').val('120');
};

// Loads the page with these folders on the server, fills the form, clicks the button, confirms. `save`: what the settings save is
// answered; `reloads`: whether the folder reads after the POSTs go through
// `stored`: settings.json, null when it cannot be read; `fill`: what the user sets
const apply = async (dockers, vms, answers, { save = OK, reloads = true, stored = {}, fill = fillForm } = {}) => {
    const posted = [];
    let reads = 0;
    fakeXhr(w, (method, url, body) => {
        const file = url.replace(SERVER, '').split('?')[0];
        if (method === 'POST') {
            posted.push({ file, fields: Object.fromEntries(new URLSearchParams(body)) });
            return file === 'update_settings_batch.php' ? save : answers.shift();
        }
        if (file === 'read_settings.php') return stored ? { status: 200, body: JSON.stringify(stored), ...JSON_HEAD } : { status: 500, body: '' };
        reads++;
        if (posted.length && !reloads) return { status: 500, body: '{"error":"docker.json is unreadable"}', ...JSON_HEAD };
        const data = file === 'read_order.php' ? [] : url.includes('type=docker') ? dockers : vms;
        return { status: 200, body: JSON.stringify(data), ...JSON_HEAD };
    });
    run('fv3LoadedSettings = null');
    await w.fv3tLoad();
    const atLoad = dialogs.splice(0).pop();
    const shown = run('fv3CollectSettings()');
    fill();
    w.$('#fv3-apply-defaults').trigger('click');
    await confirm(true);
    return { posted, defaults: posted.filter((p) => p.file === 'apply_defaults.php'), dialog: dialogs[dialogs.length - 1], reads, atLoad, shown };
};

(async () => {
    const both = await apply(DOCKERS, VMS, [OK, OK]);
    const saved = JSON.parse(both.posted[0].fields.settings);
    check('the settings are saved first, as the form holds them', both.posted[0].file === 'update_settings_batch.php' && saved.default_preview === '2'
        && saved.default_preview_hover === 'yes' && saved.default_overflow === 'scroll' && saved.default_context_graph_time === '120', both.posted[0]);
    const sent = both.defaults.map((p) => JSON.parse(p.fields.settings));
    check('then one POST to apply_defaults.php per folder type, carrying the type and the defaults and nothing of a folder',
        JSON.stringify(both.posted.slice(1).map((p) => [p.file, Object.keys(p.fields).sort().join(), p.fields.type]))
        === JSON.stringify([['apply_defaults.php', 'settings,type', 'docker'], ['apply_defaults.php', 'settings,type', 'vm']]), both.posted);
    check('the defaults are the form\'s values in the folder settings\' own shape, the same for both types',
        JSON.stringify(sent[0]) === JSON.stringify(sent[1]) && sent[0].preview === 2 && sent[0].preview_hover === true && sent[0].preview_overflow === 2
        && sent[0].context_graph_time === 120 && sent[0].preview_text_width === '30%' && sent[0].use_global_defaults === true, sent[0]);
    check('the colours are sent even though this page\'s copy of a folder locks them: the server decides, from the folder on disk',
        [sent[0].preview_border_color, sent[0].preview_vertical_bars_color, sent[0].preview_row_separator_color, sent[0].preview_update_color, sent[0].preview_update_folder_color].join('|')
        === '#abcdef|#123456|rgba(0,0,0,0.5)|#00aa00|#0000ff', sent[0]);
    check('then the page loads its folders again (four reads at load, four after) and says the defaults were applied',
        both.reads === 8 && both.dialog === 'success: Defaults applied to all folders.', both);

    // That request sent on to the shipped endpoint: every key and value the page posts is one the server takes
    const { config, server, cleanup } = phpServer('apply-defaults-test');
    fs.writeFileSync(path.join(config, 'docker.json'), JSON.stringify({ a1: { name: 'Apps', containers: [], settings: { lock_colors: true, preview_border_color: '#000000', preview_update_color: '#111111' } }, b1: { name: 'Media', containers: [], settings: {} } }));
    const answer = server('apply_defaults.php', 'POST', both.defaults[0].fields);
    const { a1: { settings: landed }, b1: { settings: unlocked } } = JSON.parse(fs.readFileSync(path.join(config, 'docker.json'), 'utf8'));
    cleanup();
    check('the server takes the request as the page sent it: the defaults land, and the folder that locks its colours keeps its own',
        answer === '{"success":true}' && landed.preview === 2 && landed.use_global_defaults === true && landed.preview_text_width === '30%'
        && landed.preview_border_color === '#000000' && landed.preview_update_color === '#111111' && !('preview_update_folder_color' in landed)
        && unlocked.preview_update_color === '#00aa00' && unlocked.preview_update_folder_color === '#0000ff', { answer, landed, unlocked });

    // Nothing saved yet: the form shows what a new folder gets, and one change saves that one alone
    const one = await apply(DOCKERS, VMS, [OK, OK], { fill: () => w.$('select#dashboard-docker-layout').val('inset') });
    const gets = run('fv3DefaultFolderSettings({})');
    check('with nothing saved the Defaults tab shows what a new folder gets', one.shown.default_preview === String(gets.preview) && one.shown.default_context === String(gets.context)
        && one.shown.default_context_graph === String(gets.context_graph) && one.shown.default_preview_status === gets.preview_status, [one.shown, gets]);
    check('one changed setting is saved alone', one.posted[0].fields.settings === '{"dashboard_docker_layout":"inset"}', one.posted[0]);
    const untouched = await apply(DOCKERS, VMS, [OK, OK], { stored: { default_preview: '0' }, fill: () => {} });
    check('with no change the settings save changes none, and a saved None stays None', untouched.posted.map((p) => p.file).join() === 'update_settings_batch.php,apply_defaults.php,apply_defaults.php'
        && untouched.posted[0].fields.settings === '{}' && JSON.parse(untouched.defaults[0].fields.settings).preview === 0, untouched.posted);
    fillForm();
    run('fv3CancelSettings()');
    const reset = run('fv3CollectSettings()');
    check('Reset takes back each change, also to a setting that was never saved', JSON.stringify(reset) === JSON.stringify(untouched.shown), [reset, untouched.shown]);
    // A settings.json cut off by a full or failing flash is read as an empty one: only a save finds out
    const broken = phpServer('broken-settings-test');
    fs.writeFileSync(path.join(broken.config, 'settings.json'), '{"default_preview":"4"');
    const shownThen = broken.server('read_settings.php', 'GET', {}), refusal = broken.server('update_settings_batch.php', 'POST', untouched.posted[0].fields);
    broken.cleanup();
    const cutOff = await apply(DOCKERS, VMS, [OK, OK], { stored: JSON.parse(shownThen), save: { status: 500, body: refusal, ...JSON_HEAD }, fill: () => {} });
    check('and where settings.json cannot be read, the folders keep their settings and the reason is shown', shownThen === '{}' && cutOff.defaults.length === 0
        && cutOff.dialog === 'error: Failed to save settings: settings.json is unreadable — refusing to save so other settings are not reset', [shownThen, refusal, cutOff]);
    const unread = await apply(DOCKERS, VMS, [OK, OK], { stored: null });
    check('settings that cannot be read are said at load, and neither saved over nor put on the folders', unread.posted.length === 0
        && [unread.atLoad, unread.dialog].every((d) => d === 'error: Could not load the settings. Try refreshing the page.'), unread);

    const none = await apply({}, {}, [OK, OK]);
    check('a page that shows no folders still asks for both types: another tab may have made some since it loaded',
        none.defaults.map((p) => p.fields.type).join() === 'docker,vm' && none.dialog === 'success: Defaults applied to all folders.', none);

    const refused = await apply(DOCKERS, VMS, [REFUSED, OK]);
    check('a refused request names its folder type, not this page\'s copy of the folders, and the server\'s reason; the other type is still sent',
        refused.defaults.map((p) => p.fields.type).join() === 'docker,vm' && refused.reads === 8
        && refused.dialog === 'error: Defaults were not applied to these folders: Docker folders\nCould not write docker.json — nothing was saved', refused);

    const dropped = await apply({}, VMS, [DROPPED, DROPPED]);
    check('requests Unraid dropped say to reload, each named by its folder type',
        dropped.dialog === 'error: Defaults were not applied to these folders: Docker folders, VM folders\nUnraid did not accept the request. Reload the page and try again.', dropped);

    const stale = await apply(DOCKERS, VMS, [OK, OK], { reloads: false });
    check('when the reload after it fails, that error stays up instead of "applied": the page still holds the old copy',
        stale.defaults.length === 2 && stale.dialog === 'error: Could not load folder data. Try refreshing the page.', stale);

    const neither = await apply(DOCKERS, VMS, [REFUSED, OK], { reloads: false });
    check('a refused request and a failed reload are both named in the one dialog',
        neither.dialog === 'error: Defaults were not applied to these folders: Docker folders\nCould not write docker.json — nothing was saved\nCould not load folder data. Try refreshing the page.', neither);

    const unsaved = await apply(DOCKERS, VMS, [], { save: SAVE_REFUSED });
    check('when the settings save before it is refused, its reason is shown and no defaults are sent',
        unsaved.posted.map((p) => p.file).join() === 'update_settings_batch.php' && unsaved.reads === 4
        && unsaved.dialog === 'error: Failed to save settings: Could not write settings.json — the previous settings are unchanged', unsaved);

    const names = [...w.document.querySelectorAll('.fv3-color-row')].map((el) =>
        [el.closest('.fv3-page-panel').id, ...[...el.querySelectorAll('input')].map((input) => `${input.type}: ${spokenName(input)}`)].join(' | '));
    const row = (tab, name) => `fv3-panel-${tab} | color: ${name} | text: ${name}`;
    check('a screen reader tells the colour rows of a tab apart, by the picker and by the text field', JSON.stringify(names) === JSON.stringify([
        row('dashboard', 'Highlight folder name on update Highlight color:'), row('dashboard', 'Highlight container names on update Highlight color:'),
        row('defaults', 'Highlight folder name on update Highlight color:'), row('defaults', 'Highlight container names on update Highlight color:'),
        row('defaults', 'Preview vertical bars Color:'), row('defaults', 'Show preview border Color:'), row('defaults', 'Row separator (expand mode) Color:'),
    ]), names);

    // Unraid makes the last label of the list before a help text open it
    const layout = run('fv3ColorFields').map((cf) => {
        const colour = w.document.getElementById(cf.rowId), toggle = w.document.getElementById(cf.toggleId).closest('dl');
        return [cf.key, colour.matches('dl') && colour.parentElement === toggle.parentElement && !!(toggle.compareDocumentPosition(colour) & w.Node.DOCUMENT_POSITION_FOLLOWING),
            toggle.parentElement.querySelector('blockquote.inline_help').previousElementSibling === toggle].join(' ');
    });
    check("each colour is a row of its own under its switch's, and the help stays with the switch", layout.length === 7 && layout.every((l) => l.endsWith(' true true')), layout);

    // The colour row under each highlight switch, on the Defaults and the Dashboard tab
    for (const [toggle, color, key] of [['default-preview-update-folder', 'default-update-folder-color', 'default_update_folder_color'], ['default-preview-update', 'default-update-color', 'default_update_color'],
        ['dashboard-update-folder', 'dashboard-update-folder-color', 'dashboard_update_folder_color'], ['dashboard-update-container', 'dashboard-update-container-color', 'dashboard_update_container_color']]) {
        const row = w.document.getElementById(`${color}-text`).closest('.fv3-color-row');
        const form = () => [row.style.display !== 'none', w.$(`#${color}`).val(), w.$(`#${color}-text`).val(), run('fv3CollectSettings()')[key]].join('|');
        const type = (value) => w.$(`#${color}-text`).val(value).trigger('change');
        run('fv3ApplyFormState({})');
        const off = form();
        w.$(`#${toggle}`).prop('checked', true).trigger('change');
        const hint = w.$(`#${color}-text`).attr('placeholder');
        check(`${toggle}: its colour row shows once it is on, unset and on Unraid's orange`, off === `false|${ORANGE}||` && form() === `true|${ORANGE}||` && hint === ORANGE, [off, form(), hint]);
        w.$(`#${color}`).val('#00aa00').trigger('input');
        const picked = form();
        type('red');
        const typed = form();
        type('');
        check(`${toggle}: a colour picked or typed is saved as it is shown, and an emptied field is unset again`,
            picked === 'true|#00aa00|#00aa00|#00aa00' && typed === 'true|#ff0000|red|red' && form() === `true|${ORANGE}||`, [picked, typed, form()]);
        run(`fv3ApplyFormState(${JSON.stringify({ [toggle.replace(/-/g, '_')]: 'yes', [key]: '#0000ff' })})`);
        const loaded = form();
        run(row.querySelector('button').getAttribute('onclick').replace('event.preventDefault();', ''));
        check(`${toggle}: a saved colour is shown, and the reset button unsets it`, loaded === 'true|#0000ff|#0000ff|#0000ff' && form() === `true|${ORANGE}||`, [loaded, form()]);
        // Sent on to the shipped endpoint and read back
        const php = phpServer('highlight-colour-test');
        const store = (value) => { const a = php.server('update_settings_batch.php', 'POST', { settings: JSON.stringify({ [key]: value }) }); return [a, JSON.parse(php.server('read_settings.php', 'GET', {}) || '{}')[key]]; };
        const [kept, cleared] = [store('#0000ff'), store('')];
        php.cleanup();
        check(`${toggle}: the server keeps the colour, and drops it when it is emptied`, kept[1] === '#0000ff' && cleared[1] === undefined, [kept, cleared]);
    }
    done();
})();
