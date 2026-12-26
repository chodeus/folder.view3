// node .github/scripts/css_tool_saves_test.js — the CSS tool saves nothing before it has read the config, and a preset saved again reaches its pages (npm ci in this folder first)
'use strict';
const vm = require('vm');
const { JSDOM } = require('jsdom');
const { check, done, read, scriptHelpers } = require('./preview_pages_harness.js');

const ids = ['save', 'reset', 'save-preset', 'export', 'import-btn'].map((id) => `<button id="fv3-css-${id}"></button>`).join('');
const tabs = ['global', 'docker'].map((scope) => `<button class="fv3-subtab" data-scope="${scope}"></button>`).join('');
const json = (v, status = 200) => () => new Response(JSON.stringify(v), { status, headers: { 'X-FV3-Answer': '1' } });
const loginPage = () => new Response('<!DOCTYPE html><html><body>Login</body></html>', { status: 200 });
const offline = () => { throw new TypeError('Failed to fetch'); };
const mine = (accent) => ({ name: 'Mine', values: { 'fv3-accent-color': accent } });
const config = () => ({ global: { 'fv3-accent-color': 'red' }, user_notes: 'my notes', custom_presets: [mine('blue'), { name: 'Other', values: {} }],
    page_presets: { docker: 'Mine', vm: 'Muted', settings: 'Mine' }, page_values: { docker: mine('blue').values, vm: { 'fv3-accent-color': 'grey' }, settings: mine('blue').values } });

// The settings page's CSS tab; `answers` are read_css_config.php's and read_css_defaults.php's
async function open(answers) {
    const dom = new JSDOM(`<!doctype html><html><body>${ids}${tabs}<textarea id="fv3-custom-css"></textarea><input type="file" id="fv3-css-import"><textarea id="fv3-user-notes"></textarea><div id="fv3-preset-grid"></div></body></html>`,
        { url: 'http://tower.local/Settings/FolderView3', runScripts: 'outside-only', pretendToBeVisual: true });
    const w = dom.window, page = { w, answers, dialogs: [], posts: [], files: [], errors: [], inputErrors: [], chosen: 0 };
    w.eval(require('fs').readFileSync(require.resolve('jquery/dist/jquery.js'), 'utf8'));
    w.$.i18n = (key) => key;
    w.Response = Response;
    w.console.error = () => {};
    w.addEventListener('error', (e) => page.errors.push(e.message));
    w.swal = (o, answered) => { page.dialogs.push(o); page.answered = answered; };
    w.swal.close = () => {};
    w.swal.showInputError = (text) => page.inputErrors.push(text);
    w.fetch = async (url, init) => {
        const file = String(url).split('/').pop();
        if (file === 'update_css_config.php') { page.posts.push([file, JSON.parse(new URLSearchParams(init.body).get('config'))]); return json({ success: true })(); }
        return (page.answers[file] || json([]))();
    };
    const run = (src, filename) => new vm.Script(src, { filename }).runInContext(dom.getInternalVMContext());
    const settingsJs = read('scripts/folderview3.js');
    run(scriptHelpers(read('langs/script.php')), 'script.php');
    run(settingsJs.slice(settingsJs.indexOf('const escapeHtml = '), settingsJs.indexOf('const rgbToHex = ')) + settingsJs.match(/^const fv3SettingsLoadFailed = .*$/m)[0], 'folderview3.js');
    for (const file of ['debug.js', 'form-fields.js', 'csstool.js']) run(read(`scripts/${file}`), file);
    w.fv3SaveFile = (name) => page.files.push(name);
    w.document.getElementById('fv3-css-import').click = () => { page.chosen++; };
    page.settle = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 5)); };
    page.click = async (id) => { w.document.getElementById(`fv3-css-${id}`).click(); await page.settle(); };
    // Save Preset, answered with a name
    page.savePreset = async (name) => { await page.click('save-preset'); page.asked = page.dialogs.at(-1); page.answered(name); await page.settle(); };
    // Import Config, with a file of this content
    page.importFile = async (content) => {
        const input = w.document.getElementById('fv3-css-import');
        Object.defineProperty(input, 'files', { configurable: true, value: [new w.File([JSON.stringify(content)], 'config.json')] });
        input.dispatchEvent(new w.Event('change'));
        await page.settle();
        return page.dialogs.at(-1);
    };
    await page.settle();
    return page;
}

(async () => {
    const reads = (over = {}) => ({ 'read_css_config.php': json(config()), 'read_css_defaults.php': json({ 'fv3-accent-color': 'orange' }), ...over });
    const why = 'Could not load the settings.';
    const summary = ({ dialogs, posts, files, chosen }) => ({ dialogs, posts, files, chosen });
    const refused = (page) => page.dialogs.every((o) => o.type === 'error' && o.text.startsWith(why));
    for (const [what, over] of Object.entries({
        'the config answered 500': { 'read_css_config.php': json({ error: 'x' }, 500) },
        'the config answered the login page': { 'read_css_config.php': loginPage },
        'the server away for the defaults': { 'read_css_defaults.php': offline },
    })) {
        const page = await open(reads(over));
        check(`${what}: the page says so and draws no presets`, page.dialogs.length === 1 && refused(page) && !page.w.document.querySelector('.fv3-preset-card'), page.dialogs);
        for (const id of ['save', 'reset', 'save-preset', 'export', 'import-btn']) await page.click(id);
        check(`${what}: Save, Reset, Save Preset, Export and Import each say so again and do nothing`, page.dialogs.length === 6 && refused(page) && !page.posts.length && !page.files.length && !page.chosen, summary(page));
    }

    const again = await open(reads());
    check('a config that is read opens no dialog, and its notes show', !again.dialogs.length && again.w.document.getElementById('fv3-user-notes').value === 'my notes', again.dialogs);
    again.answers['read_css_config.php'] = json({}, 500);
    again.w.fv3ResetCssDirty();
    await again.settle();
    again.w.document.querySelector('[data-fv3-focus="Mine settings"]')?.click();
    await again.settle();
    check('changes discarded while the server cannot be read are not saved after all', !again.posts.length && again.dialogs.length === 2 && refused(again), summary(again));

    const quiet = await open(reads({ graphql: () => new Promise(() => {}) }));
    check("Unraid's API that never answers does not hold up the tab", quiet.w.document.querySelector('.fv3-preset-card') && !quiet.dialogs.length, quiet.dialogs);

    let arrive;
    const slow = await open(reads({ 'read_css_config.php': () => new Promise((r) => { arrive = () => r(json(config())()); }) }));
    for (const id of ['save', 'import-btn']) await slow.click(id);
    const early = JSON.stringify(summary(slow));
    arrive();
    await slow.settle();
    check('Save and Import pressed before the config is read wait for it', early === '{"dialogs":[],"posts":[],"files":[],"chosen":0}'
        && slow.posts.length === 1 && slow.posts[0][1].user_notes === 'my notes' && slow.chosen === 1 && slow.dialogs.every((o) => o.type === 'success'), [early, summary(slow)]);

    const away = await open(reads());
    away.answers['read_css_config.php'] = json({}, 500);
    away.w.fv3ResetCssDirty();
    await away.settle();
    away.w.document.querySelector('[data-fv3-focus="Mine vm"]').click();
    const asking = away.dialogs.length;
    away.answered(true);
    const within = away.dialogs.length;
    await away.settle();
    check("Switch's error opens after swal has closed the question, not before, which would close the error too", away.dialogs[asking - 1].type === 'warning' && within === asking && away.dialogs.length === asking + 1 && away.dialogs[asking].type === 'error', away.dialogs);

    const damaged = await open(reads({ 'read_css_config.php': json(null) }));
    for (const id of ['save', 'save-preset', 'export']) await damaged.click(id);
    check('a damaged css-config.json: the page says so, and Save, Save Preset and Export do nothing', damaged.dialogs.length === 4 && damaged.dialogs.every((o) => o.type === 'error' && o.text.startsWith('css-config.json is damaged')) && !damaged.posts.length && !damaged.files.length, summary(damaged));
    const told = damaged.dialogs.length;
    damaged.w.document.querySelector('[data-scope="docker"]').click();
    check('a damaged css-config.json: another page of the Custom CSS opens', damaged.w.document.querySelector('.fv3-subtab-active')?.dataset.scope === 'docker' && !damaged.errors.length && damaged.dialogs.length === told, damaged.errors);
    await damaged.click('import-btn');
    await damaged.click('reset');
    damaged.answered(true);
    await damaged.settle();
    check('Import Config and Reset still replace it', damaged.chosen === 1 && damaged.posts.length === 1 && damaged.w.document.querySelector('.fv3-preset-card') && damaged.dialogs.at(-1).type === 'success', summary(damaged));

    const page = await open(reads());
    for (const [name, error] of [['', 'Enter a name'], ['   ', 'Enter a name'], ['Muted', 'A built-in preset'], [' Default ', 'A built-in preset']]) {
        page.inputErrors.length = 0;
        const before = page.dialogs.length;
        await page.savePreset(name);
        check(`Save Preset as "${name}" is refused in the dialog, which stays up`, page.inputErrors.length === 1 && page.inputErrors[0].startsWith(error) && page.asked.closeOnConfirm === false && page.dialogs.length === before + 1, page.inputErrors);
    }
    page.inputErrors.length = 0;
    await page.savePreset(false);
    check('Cancel saves no preset and says nothing', !page.inputErrors.length && page.dialogs.at(-1) === page.asked && page.w.document.querySelectorAll('.fv3-preset-delete').length === 2);
    await page.savePreset(' Mine ');
    check('a preset saved again says so', page.dialogs.at(-1).text === 'Preset "Mine" saved. Click Save to persist.', page.dialogs.at(-1));
    await page.click('save');
    const saved = page.posts.at(-1)?.[1] || {};
    check('the pages of a preset saved again get its new values, the other pages keep theirs', ['docker', 'settings', 'vm'].map((p) => saved.page_values?.[p]['fv3-accent-color']).join() === 'red,red,grey', saved.page_values);
    check('there is still one preset of that name', saved.custom_presets?.map((p) => `${p.name}: ${p.values['fv3-accent-color']}`).join() === 'Mine: red,Other: undefined', saved.custom_presets);
    await page.savePreset("R&B's");
    check("a name with & and ' shows as it was typed", page.dialogs.at(-1).text.includes("R&B's") && !page.dialogs.at(-1).html, page.dialogs.at(-1));

    const imports = await open(reads());
    const url = await imports.importFile({ custom_css: 'a { background: url(https://example.invalid/x.png) }' });
    // Unraid's swal closes a dialog with the timer 0 at once
    check('a config whose CSS holds url() waits for its note to be read', url.type === 'warning' && url.text.includes('url() references are kept as-is') && url.timer === null, url);
    const other = await imports.importFile({ custom_css_docker: 'a { background: url(x.png) }' });
    check('and so does one with url() in the CSS of one page', other.type === 'warning' && other.timer === null, other);
    const plain = await imports.importFile({ user_notes: 'imported' });
    check('one without says it is loaded, and closes by itself', plain.text === 'Config loaded. Click Save to persist.' && plain.timer === 2000, plain);

    const folder = { name: 'Media', icon: '', settings: {}, containers: ['web'], regex: '' };
    for (const [what, content] of Object.entries({
        'a full backup': { fv3_export_version: 1, docker: { abc: folder }, vm: {}, settings: { mode: 'x' }, css_config: { user_notes: 'x' } },
        'a full backup without folders': { fv3_export_version: 1, docker: {}, vm: {}, css_config: { user_notes: 'x' } },
        'an export of every folder': { abc: folder }, 'an export of one folder': folder, 'a list': [], 'a number': 3, 'nothing': null,
        'a config with a preset without values': { user_notes: 'imported', custom_presets: [{ name: 'X' }] },
        'a config whose presets are no list': { custom_presets: { a: 1 } }, 'a config whose notes are no text': { user_notes: {} }, 'a config whose colours are no map': { global: 'red' },
    })) {
        const picked = await open(reads());
        const said = await picked.importFile(content);
        await picked.click('save');
        check(`${what}, picked for Import Config: refused, and Save keeps what was there`, said?.type === 'error' && said.text === 'Invalid config file' && JSON.stringify(picked.posts[0]?.[1].custom_presets) === JSON.stringify(config().custom_presets)
            && picked.posts[0][1].user_notes === 'my notes', [said, picked.posts]);
    }
    // Every key the server stores, empty ones as PHP writes them, and one that an old export can hold
    const keys = [...read('server/lib.php').match(/\$allowedKeys = \[(.*?)\]/)[1].matchAll(/'(\w+)'/g)].map((m) => m[1]);
    const whole = Object.fromEntries([...keys, 'preset_pages'].map((k) => [k, /^(preset|custom_css.*|toggle_style|user_notes)$/.test(k) ? 'x' : []]));
    const all = await imports.importFile({ ...whole, custom_presets: [mine('blue')] });
    check(`a config with each of the ${keys.length} keys that update_css_config.php stores is loaded`, keys.length > 10 && all.type === 'info', all);
    check('no page errors', !imports.errors.length, imports.errors);
    done();
})();
