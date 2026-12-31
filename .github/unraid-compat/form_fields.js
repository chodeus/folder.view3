// The folder editor's and the settings page's fields as the keyboard and a screen reader get them, on Unraid's own switchButton.
// browser_test.js runs these and hands over its own helpers
'use strict';
const fs = require('fs');

const LANGS = `${__dirname}/../../src/folder.view3/usr/local/emhttp/plugins/folder.view3/langs`;
const LANGUAGES = fs.readdirSync(LANGS).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(`${LANGS}/${f}`, 'utf8')));

// Each switch on screen: its field, what a save would send, and what its knob (and Unraid's word beside it) shows
const readSwitches = () => [...document.querySelectorAll('.switch-button-background, input.fv3-toggle')].filter((el) => el.getClientRects().length).map((el) => {
    const box = el.matches('input') ? el : el.parentElement.querySelector('input[type="checkbox"]');
    // The table rows' switches share one name: their place among the page's checkboxes tells them apart
    const state = { field: box.name || box.id, at: [...document.querySelectorAll('input[type="checkbox"]')].indexOf(box), saved: box.checked, unraids: el !== box };
    // FV3's own styles have a knob and no word
    if (el === box) return { ...state, shown: new DOMMatrix(getComputedStyle(el, '::before').transform).m41 > 0 };
    const track = el.getBoundingClientRect(), knob = el.firstElementChild.getBoundingClientRect(), real = box.getBoundingClientRect();
    state.away = Math.round(Math.max(Math.abs(real.left - track.left), Math.abs(real.top - track.top)));
    const right = knob.left + knob.width / 2 > track.left + track.width / 2;
    const words = [...el.parentElement.querySelectorAll('.switch-button-label')].filter((w) => w.getClientRects().length).map((w) => w.textContent).join();
    return { ...state, shown: words === (right ? 'ON' : 'OFF') ? right : `a knob ${right ? 'on' : 'off'} beside "${words}"` };
});

// A settings tab's lists as text, and what on screen runs past its cell or button, or past the tab's panel, with the headings, tabs and buttons in each
// language; the names that start below their icon
const readFit = ([root, languages]) => {
    const panel = document.querySelector(root), box = (el) => el.getBoundingClientRect();
    const labels = [...document.querySelectorAll(`.fv3-page-tabs [data-i18n], ${root} th[data-i18n], ${root} button[data-i18n], ${root} button [data-i18n]`)]
        // "[title]key" sets no text: such a button holds an icon
        .filter((el) => !el.dataset.i18n.startsWith('['));
    const shown = labels.map((el) => el.textContent);
    const boxes = [...document.querySelectorAll(`.fv3-page-tab, ${root} button, ${root} .fv3-folder-table :is(th, td)`)].filter((el) => el.getClientRects().length && el.hasChildNodes());
    const over = (els) => els.map((el) => {
        const text = document.createRange();
        text.selectNodeContents(el);
        const [inner, outer] = [box(text), box(el)];
        return [el.title || el.innerText.trim() || el.className, Math.round(Math.max(inner.right - outer.right, inner.bottom - outer.bottom, outer.right - box(panel).right))];
    });
    const past = over(boxes).concat(languages.flatMap((words) => {
        labels.forEach((el) => { el.textContent = words[el.dataset.i18n]; });
        return over(boxes.filter((el) => el.matches('th, button')));
    }));
    labels.forEach((el, i) => { el.textContent = shown[i]; });
    const below = [...panel.querySelectorAll('td img.img')].filter((img) => {
        const text = document.createRange();
        text.selectNodeContents(img.nextSibling);
        return text.getClientRects()[0]?.top >= box(img).bottom;
    }).map((img) => img.nextSibling.textContent.trim());
    const texts = [...panel.querySelectorAll('tbody')].map((body) => [`#${body.id}`, [...body.rows].map((row) => row.innerText.replace(/\s+/g, ' ')).join(' | ')]);
    return { past: past.filter(([, px]) => px > 0).map(([label, px]) => `"${label}" by ${px} px`), below, texts: Object.fromEntries(texts) };
};

module.exports = ({ check, leaves, load, press, settled, showsSavedIcon, SAVED_ICON }) => {
    const state = (tab, field) => settled(tab, readSwitches).then((all) => all.find((s) => s.field === field));
    const is = (s, on) => !!s && s.saved === on && s.shown === on;
    const drawn = (field) => `input:is([name="${field}"], #${field}) ~ .switch-button-background`;
    const told = (s) => (s ? `saved as ${s.saved} and shown as ${s.shown}` : 'not on screen');

    // Every switch on screen is a checkbox to a screen reader and shows what it saves, and no field is without a name
    async function reached(tab, root, where) {
        const seen = await settled(tab, readSwitches);
        const boxes = await tab.getByRole('checkbox').evaluateAll((all) => all.map((el) => [...document.querySelectorAll('input[type="checkbox"]')].indexOf(el)));
        const lost = seen.filter((s) => !boxes.includes(s.at)).map((s) => `${s.field} (checkbox ${s.at + 1} of the page)`);
        check(seen.length && !lost.length, `${where}: of ${seen.length} switches on screen a screen reader misses ${lost.join(', ')}`);
        const wrong = seen.filter((s) => s.shown !== s.saved).map((s) => `${s.field} is ${told(s)}`);
        check(!wrong.length, `${where}: ${wrong.join('; ')}`);
        const away = seen.filter((s) => s.away > 2).map((s) => `${s.field} by ${s.away} px`);
        check(!away.length, `${where}: a checkbox is not over its drawn switch: ${away.join(', ')}`);
        await allNamed(tab, root, where);
        return seen;
    }
    async function allNamed(tab, root, where) {
        const nameless = (await tab.locator(root).ariaSnapshot()).split('\n').filter((line) => /^\s*- (checkbox|combobox|textbox|spinbutton|slider|button)(?! ")/.test(line));
        check(!nameless.length, `${where}: a screen reader gets fields without a name: ${nameless.map((line) => line.trim()).join(', ')}`);
    }
    async function named(tab, root, where, fields) {
        for (const [role, name] of fields) {
            const n = await tab.locator(root).getByRole(role, { name, exact: true }).count();
            check(n === 1, `${where}: a screen reader gets ${n} ${role} fields named "${name}", not 1`);
        }
    }
    // Tab from the field before: the switch has the focus ring, and Space turns it on
    async function keyed(tab, before, field, where) {
        await tab.focus(before);
        await tab.keyboard.press('Tab');
        const got = await tab.evaluate((track) => [document.activeElement.name || document.activeElement.id, getComputedStyle(document.querySelector(track)).outlineStyle], drawn(field));
        if (!check(got[0] === field && got[1] === 'solid', `${where}: Tab goes from ${before} to ${got[0]}, ${field}'s focus ring: ${got[1]}`)) return;
        const was = await state(tab, field);
        await tab.keyboard.press('Space');
        const now = await state(tab, field);
        check(is(was, false) && is(now, true), `${where}: Space on ${field}, ${told(was)}, left it ${told(now)}`);
    }
    // A key on what a screen reader knows as a button or a field
    const key = (locator, name, what) => locator.press(name, { timeout: 5000 })
        .catch(() => { throw new Error(`${what} could not be pressed with ${name}: ${locator} is not on the page within 5 s`); });
    // Enter held down on it for as long as Unraid's dialog takes to open and listen
    async function held(tab, locator, what) {
        await key(locator, 'Shift', what);
        for (let i = 0; i < 5; i++) { await tab.keyboard.down('Enter'); await tab.waitForTimeout(200); }
        await tab.keyboard.up('Enter');
    }
    // Unraid's dialog answered from the keyboard
    async function answered(tab, button) {
        await key(tab.locator('.sweet-alert.visible').getByRole('button', { name: button, exact: true }), 'Enter', `the dialog's ${button}`);
        await tab.locator('.sweet-alert').waitFor({ state: 'hidden', timeout: 5000 });
    }
    // A message that closes itself, after a dialog answered with `button`
    async function answeredThenTold(tab, button, text, where) {
        await key(tab.locator('.sweet-alert.visible').getByRole('button', { name: button, exact: true }), 'Enter', `the dialog's ${button}`);
        const message = tab.locator('.sweet-alert.showSweetAlert', { hasText: text });
        const shown = await message.waitFor({ timeout: 5000 }).then(() => true, () => false);
        check(shown, `${where}: ${button} is not followed by the message "${text}"`);
        await tab.locator('.sweet-alert').waitFor({ state: 'hidden', timeout: 5000 });
    }
    // Every answer of one of FV3's server files with other values in it, until it is unrouted
    const answer = async (tab, file, change, wait = 0) => {
        const url = `**/${file}*`;
        await tab.unroute(url);
        await tab.route(url, async (route) => {
            const real = await route.fetch();
            const json = change(await real.json());
            await new Promise((done) => setTimeout(done, wait));
            await route.fulfill({ response: real, json });
        });
    };

    // `spare` is an entry in no folder, `caught` one that ^`caught` matches, `folder` one of the list's own
    async function editor(tab, v, url, { spare, caught, folder }) {
        const form = 'div.canvas > form', where = `${v.where}: the folder editor`;
        const open = async (address) => {
            await load(tab, { ...v, page: address });
            await tab.waitForSelector(drawn('regex_ignore_case'), { timeout: 20000 }).catch(() => { throw new Error('the folder editor drew no switches within 20 s'); });
        };
        let logs = 'no';
        await answer(tab, 'read_settings.php', (s) => ({ ...s, default_preview: '1', default_preview_logs: logs }));
        await open(url);
        await tab.evaluate(() => document.querySelectorAll('details.fv3-section').forEach((d) => { d.open = true; }));
        await reached(tab, form, where);
        await named(tab, form, where, [['textbox', 'Name:'], ['textbox', 'Icon:'], ['textbox', 'Regex:'], ['checkbox', 'Ignore case:'], ['combobox', 'Preview:'], ['checkbox', `${spare} Included`],
            ['spinbutton', `Order: ${spare}`], ['button', `Use as the folder's icon: ${spare}`]]);
        await keyed(tab, 'input[name="override_default_actions"]', 'default_action', where);

        // Included on, from the keyboard: the row gets its Hide Preview box
        await key(tab.getByRole('checkbox', { name: `${spare} Included`, exact: true }), 'Space', `${spare}'s Included`);
        await named(tab, form, `${where}, ${spare} included`, [['checkbox', `${spare} Hide Preview`]]);
        await reached(tab, form, `${where}, ${spare} included`);

        await tab.fill('input[name="regex"]', `^${caught}`);
        const row = tab.locator('table.sortable tr', { has: tab.locator('input.container-switch:disabled') });
        await row.locator('.switch-button-background').first().scrollIntoViewIfNeeded({ timeout: 5000 });
        const at = await row.locator('.switch-button-background').first().boundingBox();
        await tab.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
        await reached(tab, form, `${where}, the switch of ${caught}'s row clicked while the regex holds it`);
        const held = await row.evaluate((tr) => [tr.querySelector('.container-switch').checked, tr.querySelectorAll('.preview-switch').length]);
        check(held[0] && held[1] === 1, `${where}: a click on the switch of a row the regex holds left it ${held[0] ? 'included' : 'not included'} with ${held[1]} Hide Preview switches`);

        logs = 'yes';
        await press(tab.locator('label.fv3-global-defaults-toggle'), 'Use Global Defaults');
        await tab.waitForFunction(() => document.querySelector('input[name="preview_logs"]').checked, null, { timeout: 5000 }).catch(() => {});
        const filled = await state(tab, 'preview_logs');
        await press(tab.locator(drawn('preview_logs')), "the preview logs' switch");
        const clicked = await state(tab, 'preview_logs');
        check(is(filled, true) && is(clicked, false), `${where}: Use Global Defaults left the preview logs, on in the defaults, ${told(filled)}, and the first click after it ${told(clicked)}`);
        check(!await tab.isChecked('input[name="use_global_defaults"]'), `${where}: Use Global Defaults stays ticked after a setting is changed by hand`);

        await key(tab.getByRole('button', { name: 'Add a custom action' }), 'Enter', 'Add a custom action');
        const dialog = tab.getByRole('dialog');
        await named(tab, '.ui-dialog', `${where}'s custom action`, [['textbox', 'Name:'], ['combobox', 'Action:'], ['button', 'Containers: Select options']]);
        await dialog.getByRole('combobox', { name: 'Type:' }).selectOption('1');
        await named(tab, '.ui-dialog', `${where}'s custom action, of a script`, [['textbox', 'Script:'], ['textbox', 'Arguments:'], ['checkbox', 'Sync:'], ['textbox', 'Icon:']]);
        const sync = (await reached(tab, '.ui-dialog', `${where}'s custom action, of a script`)).find((s) => s.field === 'action_script_sync');
        check(sync?.unraids, `${where}'s custom action: Sync is ${sync ? "not drawn as Unraid's switch, the style of the page's others" : 'not on screen'}`);
        const below = await dialog.locator('.fv3-switch-cell').evaluate((cell) => cell.querySelector('.switch-button-label.off').getBoundingClientRect().top >= cell.querySelector('.switch-button-background').getBoundingClientRect().bottom);
        check(!below, `${where}'s custom action: Sync's OFF is under its switch, not beside it`);
        await key(dialog.getByRole('textbox', { name: 'Icon:' }), 'Tab', "the custom action's Icon");
        const ringed = await tab.evaluate(() => `${document.activeElement.textContent.trim()}, ${getComputedStyle(document.activeElement).outlineStyle}`);
        check(ringed === 'Add, solid', `${where}'s custom action: the button with the focus and its ring: ${ringed}`);

        const action = (name) => ({ name, type: 1, script: `${name}.sh`, script_args: '', script_sync: true, script_icon: 'fa-bolt' });
        await answer(tab, 'read.php', (all) => ({ ...all, [folder]: { ...all[folder], actions: ['one', 'two', 'three'].map(action), settings: { ...all[folder].settings, use_global_defaults: true, preview_border: true } } }));
        await open(`${url}&id=${folder}`);
        check(await tab.isChecked('input[name="use_global_defaults"]'), `${where}: a folder saved with Use Global Defaults opens without it`);
        await actionsEdited(tab, where);
        if (v.page === 'Docker') await iconPicked(tab, where);
        await appliesAfterOne(tab, () => open(`${url}&id=${folder}`), where);
        await tab.unroute('**/read.php*');
        await tab.unroute('**/read_settings.php*');
    }

    // A row's picture set as the folder's icon: the address of what the row shows, a path without the server's own address
    async function iconPicked(tab, where) {
        const row = (name) => `table.sortable tr:has(.container-switch[value="${name}"])`;
        await showsSavedIcon(tab, `${row('app-a')} td img`, where);
        for (const [name, want] of [['app-a', SAVED_ICON], ['app-d', '/plugins/dynamix.docker.manager/images/question.png']]) {
            await press(tab.locator(`${row(name)} td img`), `${name}'s picture`);
            const got = await tab.inputValue('div.canvas > form input[name="icon"]');
            check(got === want, `${where}: a click on ${name}'s picture set the folder's icon to ${got}, not ${want}`);
            const loads = await tab.waitForFunction((src) => { const img = document.querySelector('input[name="icon"]').previousElementSibling; return img.getAttribute('src') === src && img.complete && img.naturalWidth > 0; }, want, { timeout: 10000 }).then(() => true, () => false);
            check(loads, `${where}: ${name}'s picture, set as the folder's icon, does not load beside the Icon field`);
        }
    }

    // One thing changed in a saved folder, each on a fresh page: Unraid greys Apply out as the page loads
    async function appliesAfterOne(tab, open, where) {
        const drawnIn = (box) => tab.locator(`table.sortable ${box}:enabled ~ .switch-button-background`).first();
        const changes = [
            ['Included switched off', () => press(drawnIn('.container-switch:checked'), 'Included')],
            ['Hide Preview switched on', () => press(drawnIn('.preview-switch'), 'Hide Preview')],
            ['a row moved', () => key(tab.locator('.fv3-row-handle').first(), 'ArrowDown', "a row's handle")],
            ['the border color picked', () => tab.locator('input[name="preview_border_color"]').fill('#123456', { timeout: 5000 })],
        ];
        for (const [what, change] of changes) {
            await open();
            await tab.evaluate(() => document.querySelectorAll('details.fv3-section').forEach((d) => { d.open = true; }));
            await change();
            check(await tab.getByRole('button', { name: 'Apply', exact: true }).isEnabled(), `${where}: with only ${what}, Apply is greyed out`);
        }
    }

    // The Autostart tab reads the saved order again when it is opened with nothing changed, and on Reset: `act` does one of them, and the old rows go
    async function rowsRead(tab, act, what) {
        await tab.evaluate(() => document.querySelectorAll('.fv3-as-item').forEach((row) => { row.dataset.before = ''; }));
        await act();
        await tab.waitForFunction(() => document.querySelector('.fv3-as-item') && !document.querySelector('.fv3-as-item[data-before]'), null, { timeout: 20000 })
            .catch(() => { throw new Error(`${what} drew no new rows on the Autostart tab within 20 s`); });
    }
    const resetRows = (tab) => rowsRead(tab, () => press(tab.locator('#fv3-panel-autostart button[data-i18n="reset"]'), "the Autostart tab's Reset"), "the Autostart tab's Reset");

    // A mouse click switches app-a off and its row leaves for the list below the window; the page stays where the user left it
    async function clickedRowLeaves(tab, where) {
        const size = tab.viewportSize();
        await tab.setViewportSize({ width: size.width, height: 300 });
        await tab.selectOption('#fv3-autostart-mode', 'custom');
        const row = tab.locator('.fv3-as-item[data-name="app-a"]');
        const track = row.locator('.switch-button-background, input.fv3-toggle');
        await track.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        const seen = () => settled(tab, () => [Math.round(document.querySelector('.fv3-as-seq-table').getBoundingClientRect().top), !!document.querySelector('#fv3-as-off-rows [data-name="app-a"]')]);
        const [was] = await seen();
        const at = await track.boundingBox();
        await tab.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
        const [now, left] = await seen();
        const below = await row.evaluate((el) => el.getBoundingClientRect().top >= window.innerHeight);
        check(left && below && now === was, `${where}: a click on app-a's switch ${left ? 'moved its row' : 'left its row in place'}, ${below ? 'below' : 'inside'} the window, and the page went from ${was} to ${now} px`);
        await resetRows(tab);
        await tab.setViewportSize(size);
    }

    // The first of three custom actions deleted, one added, and the first left edited: that one changes and no other does
    async function actionsEdited(tab, where) {
        await tab.evaluate(() => document.querySelectorAll('details.fv3-section').forEach((d) => { d.open = true; }));
        const rows = tab.locator('.custom-action-wrapper > div'), dialog = tab.getByRole('dialog');
        const name = dialog.getByRole('textbox', { name: 'Name:' });
        const shut = async (button) => { await dialog.getByRole('button', { name: button, exact: true }).click(); await dialog.waitFor({ state: 'hidden', timeout: 5000 }); };
        const deletes = async (n, next) => {
            const had = await rows.count();
            await held(tab, rows.nth(n).getByRole('button', { name: 'Delete' }), `custom action ${n + 1}'s Delete`);
            check(await rows.count() === had - 1, `${where}: Enter held down on custom action ${n + 1}'s Delete left ${await rows.count()} of ${had}`);
            const [at, ring] = await tab.evaluate(() => { const el = document.activeElement; return [`${el.parentElement.querySelector('span')?.innerText.trim()}, ${el.title || el.innerText.trim()}`, getComputedStyle(el).outlineStyle]; });
            check(at.includes(next) && ring !== 'none', `${where}: Delete on custom action ${n + 1} left the focus on ${at}, not ${next}, its ring: ${ring}`);
        };
        await deletes(0, 'two, Delete');
        await key(tab.getByRole('button', { name: 'Add a custom action' }), 'Space', 'Add a custom action');
        await name.fill('four');
        await shut('Add');
        await key(rows.nth(0).getByRole('button', { name: 'Edit action' }), 'Enter', "the first custom action's Edit");
        const opened = await name.inputValue();
        check(opened === 'two', `${where}: with the first of three custom actions deleted, Edit on "two" opens "${opened}"`);
        await name.fill('two, edited');
        await shut('Save');
        const kept = await rows.locator('input[type="hidden"]').evaluateAll((all) => all.map((el) => JSON.parse(el.value)).map((a) => `${a.name}: ${a.script}`));
        const want = ['two, edited: two.sh', 'three: three.sh', 'four: undefined'];
        check(kept.join() === want.join(), `${where}: "two" edited after a delete and an add left the custom actions ${kept.join(', ')}, not ${want.join(', ')}`);
        for (const [n, next] of [[2, 'three, Delete'], [0, 'three, Delete'], [0, 'Add a custom action']]) await deletes(n, next);
    }

    // The CSS tab's Customize page: a theme preset picked and a variable put back from the keyboard, which keeps its place
    async function cssTab(tab, where) {
        await allNamed(tab, '#fv3-panel-css', where);
        const focused = () => tab.evaluate(() => { const el = document.activeElement; return el === document.body ? 'nothing' : `${el.dataset.fv3Focus}, ${el.getAttribute('aria-pressed') === 'true' ? '' : 'not '}pressed`; });
        const preset = tab.locator('#fv3-preset-grid').getByRole('button').nth(1), name = await preset.innerText({ timeout: 5000 }).catch(() => { throw new Error('the theme presets are no buttons to a screen reader'); });
        await key(preset, 'Space', `the ${name} preset`);
        const picked = await focused();
        check(picked === `${name}, pressed`, `${where}: Space on the ${name} preset left the focus on ${picked}`);
        await presetDialogs(tab, where, focused);
        const row = tab.locator('.fv3-var-row', { has: tab.locator('input[type="color"]') }).first();
        await row.locator('input[type="color"]').press('Shift');
        const ring = await row.locator('.fv3-var-swatch').evaluate((el) => getComputedStyle(el).outlineStyle);
        check(ring === 'solid', `${where}: a colour field with the focus shows the ring: ${ring}`);
        const caption = await row.locator('.fv3-var-label span').innerText();
        const reset = row.getByRole('button', { name: `Reset ${caption}`, exact: true }), variable = await reset.getAttribute('data-fv3-focus');
        await reset.press('Enter');
        const after = await focused();
        check(after === `${variable}, not pressed`, `${where}: Enter on ${variable}'s Reset left the focus on ${after}`);
    }

    // The presets' own dialogs, answered from the keyboard: each does what it says and gives the focus back
    async function presetDialogs(tab, where, focused) {
        const grid = tab.locator('#fv3-preset-grid');
        const now = async () => `${await tab.evaluate(() => document.body.dataset.fv3Preset || 'no preset')} on the page, the focus on ${await focused()}`;
        const is = async (what, want) => { const got = await now(); check(got === want, `${where}: ${what} left ${got}, not ${want}`); };
        const page = grid.getByRole('checkbox', { name: 'Settings' });
        const words = grid.locator('.fv3-preset-scope-label', { hasText: 'Settings' });
        await words.click({ position: { x: (await words.boundingBox()).width - 4, y: 6 } });
        await is("a click on the words of Orange Accent's Settings box", 'Orange Accent on the page, the focus on Orange Accent settings, not pressed');
        await key(grid.getByRole('button', { name: 'Blue Accent' }), 'Enter', 'the Blue Accent preset');
        await key(page, 'Space', "Blue Accent's Settings box");
        await answered(tab, 'Cancel');
        check(!await page.isChecked(), `${where}: Cancel left Blue Accent's Settings box ticked, with Orange Accent on that page`);
        await key(page, 'Space', "Blue Accent's Settings box");
        await answered(tab, 'Switch');
        await is('Blue Accent put on the Settings page in place of Orange Accent', 'Blue Accent on the page, the focus on Blue Accent settings, not pressed');

        await press(tab.locator('#fv3-css-save-preset'), 'Save Preset');
        const dialog = tab.locator('.sweet-alert.visible'), save = dialog.getByRole('button', { name: 'Save', exact: true });
        await dialog.locator('input').fill('Muted');
        await dialog.locator('input').press('Tab');
        await tab.keyboard.press('Shift+Tab');
        check(await dialog.locator('input').evaluate((el) => el === document.activeElement), `${where}: Shift+Tab does not go back to the preset's name`);
        await key(save, 'Enter', "the dialog's Save");
        const refused = await settled(tab, () => document.querySelector('.sa-error-container.show')?.innerText || 'nothing');
        check(refused.includes('A built-in preset has this name'), `${where}: a preset saved under the built-in name Muted is told ${refused}`);
        await dialog.locator('input').fill('Mine');
        await answeredThenTold(tab, 'Save', 'Preset "Mine" saved. Click Save to persist.', where);
        const opener = await tab.evaluate(() => document.activeElement.id);
        check(opener === 'fv3-css-save-preset', `${where}: a preset saved leaves the focus on ${opener || 'nothing'}, not Save Preset`);
        const mine = grid.getByRole('button', { name: 'Delete preset', exact: true }), of = await mine.evaluate((el) => document.getElementById(el.getAttribute('aria-describedby'))?.textContent);
        check(of === 'Mine', `${where}: a screen reader hears "Delete preset, ${of}" on the Mine preset's delete`);
        await held(tab, mine, "the Mine preset's delete");
        check(await mine.count() === 1, `${where}: Enter held down on the Mine preset's delete answered its question too`);
        await answered(tab, 'Delete');
        await is('the Mine preset deleted', 'Blue Accent on the page, the focus on Muted, not pressed');

        await grid.getByRole('button', { name: 'Default' }).focus();
        for (let i = 0; i < 3; i++) await tab.keyboard.down('Enter');
        await is('Enter held down on Default', 'Blue Accent on the page, the focus on Default, not pressed');
        await tab.keyboard.up('Enter');
        await answered(tab, 'Reset');
        await is('Default confirmed', 'no preset on the page, the focus on Default, not pressed');
    }

    // A theme import's progress dialog and an error after it, from the keyboard: Unraid's swal shows every dialog in the same elements
    async function themeDialogs(tab, where, errors) {
        const before = errors.length;
        const ours = (json, status = 200) => ({ status, json, headers: { 'X-FV3-Answer': '1' } });
        const routes = {
            'https://api.github.com/**': { json: [{ type: 'file', name: 'a.css' }] },
            '**/list_themes.php*': ours([{ name: 'demo', entry: 'demo', isDir: true, enabled: false, files: ['a.css'], source: { repo: 'some/demo' } }]),
            '**/import_theme.php*': ours({ success: true, name: 'demo', entry: 'demo', files: ['a.css'], is_update: false, warnings: [{ type: 'url(', url: 'https://example.invalid/bg.png', file: 'a.css' }] }),
            '**/delete_theme.php*': ours({ error: 'the folder is in use' }, 500),
        };
        for (const [url, reply] of Object.entries(routes)) await tab.route(url, (route) => route.fulfill(reply));
        const dialog = tab.locator('.sweet-alert.visible');
        const at = () => settled(tab, () => { const el = document.activeElement; return el.dataset.fv3Focus || el.id.replace(/fv3-dbg-swal-.*/, '') || el.innerText.trim(); });
        const walk = async (keys) => { const seen = [await at()]; for (const k of keys) { await tab.keyboard.press(k); seen.push(await at()); } return seen.join(', '); };
        const goes = (what, got, want) => check(got === want, `${where}: ${what} the focus goes ${got}, not ${want}`);

        await press(tab.locator('button[data-tier="themes"]'), 'Themes');
        await tab.fill('#fv3-theme-repo', 'some/demo');
        await key(tab.locator('#fv3-theme-import-btn'), 'Enter', 'Import from GitHub');
        await dialog.getByRole('button', { name: 'Keep', exact: true }).waitFor({ timeout: 5000 });
        goes('at a theme import that asks Keep or Delete, with Escape and Tab three times,', await walk(['Escape', 'Tab', 'Tab', 'Tab']), 'Keep, Keep, fv3ProgressLog, Delete, Keep');
        await tab.keyboard.press('Enter');
        goes('after Keep', await at(), 'Done');
        await answered(tab, 'Done');
        goes('after Done', await at(), 'fv3-theme-import-btn');

        await key(tab.locator('.fv3-theme-card[data-entry="demo"] .fv3-theme-delete'), 'Enter', "the theme's Delete");
        await key(dialog.getByRole('button', { name: 'Delete', exact: true }), 'Enter', "the dialog's Delete");
        const told = await settled(tab, () => document.querySelector('.sweet-alert.showSweetAlert > p')?.innerText || 'nothing');
        check(told.includes('Could not delete the theme. the folder is in use'), `${where}: a theme the server could not delete tells ${told}`);
        goes('in an error dialog, with Tab, Tab and Shift+Tab,', await walk(['Tab', 'Tab', 'Shift+Tab']), 'OK, Download Debug Info, OK, Download Debug Info');
        await answered(tab, 'OK');
        goes("after the error's OK", await at(), 'demo fv3-theme-delete');
        await tab.keyboard.press('Tab');
        check(await at() !== 'demo fv3-theme-delete', `${where}: Tab does nothing once an error that took another dialog's place is closed`);
        errors.push(...errors.splice(before).filter((e) => !e.includes('/delete_theme.php')));

        await tab.unroute('**/delete_theme.php*');
        await tab.route('**/delete_theme.php*', (route) => route.fulfill(ours({ success: true })));
        const bin = tab.locator('.fv3-theme-card[data-entry="demo"] .fv3-theme-delete');
        await key(bin, 'Enter', "the theme's Delete");
        await answered(tab, 'Delete');
        await key(bin, 'Enter', "the theme's Delete, after a theme is deleted,");
        await dialog.waitFor({ timeout: 5000 });
        goes('in the dialog after a theme is deleted, with Escape,', await walk(['Escape']), 'Delete, demo fv3-theme-delete');
        await tab.locator('.sweet-alert').waitFor({ state: 'hidden', timeout: 5000 });
        await tab.keyboard.press('Tab');
        check(await at() !== 'demo fv3-theme-delete', `${where}: Tab does nothing once a theme is deleted`);
        for (const url of Object.keys(routes)) await tab.unroute(url);
    }

    // A config imported, then everything reset: the page shows each at once
    async function imported(tab, where) {
        const shows = () => tab.evaluate(() => [document.querySelector('#fv3-toggle-picker [aria-pressed="true"]')?.innerText.trim(), document.querySelectorAll('input.fv3-toggle-pill').length ? 'Pill switches' : 'no Pill switches', document.body.dataset.fv3Preset || 'no preset'].join(', '));
        await show(tab, 'css');
        const unsaved = () => tab.evaluate(() => fv3IsCssDirty()), before = await unsaved();
        await tab.fill('#fv3-user-notes', 'other notes');
        check(!before && await unsaved(), `${where}: notes typed do not count as a change to save, or something else did before: ${before}`);
        await show(tab, 'dashboard');
        await answered(tab, 'Discard');
        await show(tab, 'css');
        const discarded = await settled(tab, () => document.getElementById('fv3-user-notes').value);
        check(discarded === '', `${where}: Discard kept the typed notes: ${discarded}`);
        const config = { toggle_style: 'pill', user_notes: 'my notes', custom_css: '.none { background: url(x.png) }', page_presets: { settings: 'Muted' }, page_values: { settings: {} } };
        await tab.setInputFiles('#fv3-css-import', { name: 'config.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(config)) });
        check(await tab.locator('.sweet-alert.visible', { hasText: 'url() references are kept as-is' }).waitFor({ timeout: 5000 }).then(() => true, () => false), `${where}: an import of CSS with url() in it does not stay up with its note`);
        await answered(tab, 'OK');
        const got = `${await shows()}, notes: ${await tab.inputValue('#fv3-user-notes')}`;
        check(got.startsWith('Pill') && got.endsWith(', Pill switches, Muted, notes: my notes'), `${where}: an imported config with the Pill style, the Muted preset and notes shows ${got}`);
        await press(tab.locator('#fv3-css-reset'), 'Reset to Defaults');
        await answeredThenTold(tab, 'Reset', 'CSS configuration saved.', where);
        const reset = `${await shows()}, notes: ${await tab.inputValue('#fv3-user-notes')}`;
        check(reset.startsWith('Unraid Default') && reset.endsWith(', no Pill switches, no preset, notes: my notes'), `${where}: Reset to Defaults shows ${reset}`);
    }
    // A restore that ends in a warning, left with Escape: the page still shows what was restored
    async function restored(tab, where) {
        await show(tab, 'backup');
        await tab.route('**/import_all.php*', (route) => route.fulfill({ status: 200, json: { success: true, restored: ['css-config.json'], warning: 'Docker is not running' } }));
        await tab.setInputFiles('#fv3-import-all', { name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ fv3_export_version: 1, css_config: { user_notes: 'restored' } })) });
        await key(tab.locator('.sweet-alert.visible').getByRole('button', { name: 'Import', exact: true }), 'Enter', "the dialog's Import");
        await tab.locator('.sweet-alert.visible', { hasText: 'Docker is not running' }).waitFor({ timeout: 5000 });
        leaves(tab);
        const [again] = await Promise.all([tab.waitForEvent('load', { timeout: 5000 }).then(() => true, () => false), tab.keyboard.press('Escape')]);
        check(again, `${where}: Escape on a restore's warning leaves the page as it was before the restore`);
        await tab.unroute('**/import_all.php*');
        await tab.waitForSelector('.switch-button-background', { state: 'attached', timeout: 20000 });
    }

    const show = (tab, name) => {
        const open = () => press(tab.locator(`.fv3-page-tab[data-tab="${name}"]`), `the ${name} tab`);
        return name === 'autostart' ? rowsRead(tab, open, 'opening it') : open();
    };

    async function settings(tab, v, withCssTool) {
        const where = `${v.where}: the settings page`;
        // The page draws its switches before these settings arrive
        await answer(tab, 'read_settings.php', (s) => ({ ...s, dashboard_docker_greyscale: 'yes' }), 1500);
        const arrived = tab.waitForResponse((r) => r.url().includes('/read_settings.php'), { timeout: 20000 });
        await load(tab, { ...v, page: 'Settings/FolderView3' });
        await tab.waitForSelector('.switch-button-background', { state: 'attached', timeout: 20000 });
        await arrived;
        await show(tab, 'dashboard');
        const start = await reached(tab, '#fv3-panel-dashboard', `${where}'s Dashboard tab`);
        const grey = start.find((s) => s.field === 'dashboard-docker-greyscale');
        check(is(grey, true), `${where}: greyscale, saved as on, is ${told(grey)} once the settings arrive late`);

        const field = 'dashboard-update-folder', help = tab.locator('.basic', { has: tab.locator(`#${field}`) }).locator('blockquote.inline_help');
        await press(tab.locator(`label[for="${field}"]`), `${field}'s caption`);
        const captioned = await state(tab, field);
        check(is(captioned, false) && await help.isVisible(), `${where}: a click on ${field}'s caption left it ${told(captioned)}, its help ${await help.isVisible() ? 'open' : 'shut'}`);
        await keyed(tab, '#dashboard-docker-greyscale', field, where);
        await press(tab.locator('#fv3-panel-dashboard button[data-i18n="reset"]'), 'Reset');
        const reset = await state(tab, field);
        check(is(reset, false), `${where}: Reset left ${field} ${told(reset)}`);

        await show(tab, 'defaults');
        await reached(tab, '#fv3-panel-defaults', `${where}'s Defaults tab`);
        await show(tab, 'autostart');
        const autostart = `${where}'s Autostart tab`;
        await reached(tab, '#fv3-panel-autostart', autostart);
        await showsSavedIcon(tab, '.fv3-as-item[data-name="app-a"] img', autostart);
        const appB = tab.getByRole('checkbox', { name: 'app-b Autostart', exact: true });
        check(await appB.isDisabled(), `${autostart}: app-b's switch is not locked while Start order mode is Folder-based`);
        await tab.selectOption('#fv3-autostart-mode', 'custom');
        await key(appB, 'Space', "app-b's switch");
        const moved = await tab.evaluate(() => [document.activeElement.name, document.querySelector('#fv3-as-rows .fv3-as-item:last-child').dataset.name]);
        check(moved[0] === 'fv3-as-autostart-app-b' && moved[1] === 'app-b', `${autostart}: Space on app-b's switch left ${moved[1]} last in the sequence and the focus on ${moved[0] || 'nothing'}`);
        await named(tab, '#fv3-panel-autostart', autostart, [['spinbutton', 'app-b Startup sequence'], ['checkbox', 'app-b Autostart'], ['spinbutton', 'app-b Wait (s)']]);
        await reached(tab, '#fv3-panel-autostart', `${autostart}, app-b switched on`);
        await resetRows(tab);
        const back = await tab.locator('#fv3-as-off-rows [data-name="app-b"]').count();
        check(back === 1, `${autostart}: Reset did not put app-b back among the containers that are off`);
        await reached(tab, '#fv3-panel-autostart', `${autostart}, reset`);

        // The CSS Tool's toggle style changed and changed back, with the page open
        await withCssTool(v, async () => {
            for (const [style, unraids] of [['Flat', false], ['Unraid Default', true]]) {
                await show(tab, 'css');
                await press(tab.locator('button[data-tier="customize"]'), 'Customize');
                if (unraids) await cssTab(tab, `${where}'s CSS tab`);
                const card = tab.locator('#fv3-toggle-picker').getByRole('button', { name: style, exact: true });
                await Promise.all([
                    tab.waitForResponse((r) => r.url().includes('/update_css_config.php'), { timeout: 10000 }),
                    key(card, unraids ? 'Enter' : 'Space', `the ${style} toggle style`),
                ]);
                const on = await card.evaluate((el) => [document.activeElement === el, el.getAttribute('aria-pressed')]);
                check(on[0] && on[1] === 'true', `${where}'s CSS tab: the ${style} toggle style picked from the keyboard ${on[0] ? 'keeps' : 'loses'} the focus, pressed: ${on[1]}`);
                for (const name of ['dashboard', 'autostart']) {
                    await show(tab, name);
                    const now = await reached(tab, `#fv3-panel-${name}`, `${where}'s ${name} tab in ${style}`);
                    const other = now.filter((s) => s.unraids !== unraids).map((s) => s.field);
                    check(!other.length && (name !== 'dashboard' || now.length === start.length), `${where}'s ${name} tab in ${style}: ${now.length} switches, not in that style: ${other.join(', ')}`);
                    if (name === 'autostart') await clickedRowLeaves(tab, `${where}'s autostart tab in ${style}`);
                }
            }
            await imported(tab, `${where}'s CSS tab`);
            await themeDialogs(tab, `${where}'s CSS tab`, v.errors);
        });
        await restored(tab, `${where}'s Backup tab`);
        await tab.unroute('**/read_settings.php*');
    }

    // Names longer than their columns at each window size: listed in full, and no cell's or button's text runs past it, nor it past the page's panel;
    // a row of the sequence dragged with the mouse goes where it is let go
    async function settingsNames(tab, v, sizes) {
        const on = 'my-very-long-container-name-for-photos-and-videos-backup', off = `${on}-2`, folder = 'Household photos, videos and documents';
        const solid = 'LongContainerNameWithoutAnyBreakInItAnywhere', solidFolder = 'Household_photos_videos_and_documents_folder';
        await answer(tab, 'read_info.php?type=docker', (all) => ({ ...all, [on]: all['app-b'], [off]: all['app-b'], [solid]: all['app-b'] }), 1500);
        await answer(tab, 'read_autostart.php', (a) => ({ ...a, mode: 'custom', autostart: [...a.autostart, { name: on, wait: 0 }, { name: solid, wait: 0 }] }));
        await answer(tab, 'read_membership.php', (m) => ({ ...m, membership: { ...m.membership, [on]: folder } }));
        const folders = Object.fromEntries([folder, solidFolder].map((name, i) => [`LongFoldAbCdEfGhIjK${i}`, { name, icon: '', regex: '', containers: [], settings: {}, actions: [] }]));
        await answer(tab, 'server/read.php', (all) => ({ ...all, ...folders }));
        const wanted = { backup: { '#docker': folder, '#vms': folder }, autostart: { '#fv3-as-rows': `${on} ${folder}`, '#fv3-as-off-rows': off }, dashboard: {}, defaults: {}, css: {} };
        // The tabs at their widest are just above the phone layout
        for (const [width, height] of [...sizes, [800, 900], [320, 640]]) {
            await tab.setViewportSize({ width, height });
            await load(tab, { ...v, page: 'Settings/FolderView3' });
            for (const [name, lists] of Object.entries(wanted)) {
                const where = `${v.where}: the ${name} tab at ${width} px with long names`;
                await press(tab.locator(`.fv3-page-tab[data-tab="${name}"]`), `the ${name} tab`);
                if (name === 'autostart') {
                    const turning = await tab.locator('.fv3-as-loading .spinner > *').first().waitFor({ timeout: 5000 }).then(() => true, () => false);
                    check(turning, `${where}: no spinner turns while the containers are read`);
                    await tab.locator('#fv3-as-off-rows .fv3-as-item').first().waitFor({ timeout: 20000 });
                    const place = await tab.locator(`#fv3-as-rows [data-name="${on}"] .fv3-as-pos-input`).isVisible();
                    check(place, `${where}: the position number to type is not on screen`);
                }
                const seen = await settled(tab, readFit, [`#fv3-panel-${name}`, LANGUAGES]);
                check(!seen.past.length, `${where}: past their cell, their button or the panel: ${seen.past.join(', ')}`);
                check(!seen.below.length, `${where}: below their icon, not beside it: ${seen.below.join(', ')}`);
                for (const [list, text] of Object.entries(lists)) check(seen.texts[list]?.includes(text), `${where}: ${list} does not list ${text}: ${seen.texts[list]}`);
                if (name !== 'autostart') continue;
                const rows = tab.locator('#fv3-as-rows .fv3-as-item'), names = () => rows.evaluateAll((all) => all.map((row) => row.dataset.name));
                const was = await names();
                await rows.first().evaluate((row) => row.scrollIntoView({ block: 'center' }));
                const [start, next] = [await rows.nth(0).boundingBox(), await rows.nth(1).boundingBox()], x = Math.max(start.x, 0) + 90;
                await tab.mouse.move(x, start.y + start.height / 2);
                await tab.mouse.down();
                await tab.mouse.move(x, next.y + next.height - 4, { steps: 8 });
                await tab.mouse.up();
                const now = await names();
                check(now.join() === [was[1], was[0], ...was.slice(2)].join(), `${where}: the first row dragged below the second leaves ${now.join(' ')} after ${was.join(' ')}`);
                await resetRows(tab);
            }
        }
        await tab.unrouteAll({ behavior: 'wait' });
    }
    // Real touches on the container rows of the folder editor (at `url`) and of the Autostart tab. Chromium only: Playwright has none for Firefox
    async function fingers(tab, v, url) {
        const glass = await tab.context().newCDPSession(tab);
        await glass.send('Emulation.setTouchEmulationEnabled', { enabled: true });
        await tab.setViewportSize({ width: 400, height: 600 });
        await answer(tab, 'read_autostart.php', (a) => ({ ...a, mode: 'custom', autostart: ['app-a', 'app-b', 'app-d'].map((name) => ({ name, wait: 0 })) }));
        const shown = (rows) => tab.locator(rows).filter({ visible: true });
        const names = (rows) => shown(rows).evaluateAll((all) => all.map((row) => row.dataset.name || row.querySelector('.container-switch').value).join(' '));
        const finger = (type, x, y) => glass.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
        // The first row pressed for `rest` ms, then dragged past the last one, to the window's lower edge for a while or, as a swipe, 150 px to
        // where the page has room; how far that has scrolled
        const drag = async (rows, rest, to) => {
            const first = shown(rows).first(), last = shown(rows).last();
            // A swipe leaves the page gliding on
            const still = () => settled(tab, (row) => document.querySelector(row).closest('table').getBoundingClientRect().y, rows);
            await first.evaluate((row) => row.scrollIntoView({ block: 'center' }));
            const before = await still(), [start, end] = [await first.boundingBox(), await last.boundingBox()];
            // On the name, inside the window: 7.0's page is wider than it
            const x = Math.max(start.x, 0) + 90, y = start.y + start.height / 2;
            const by = { end: end.y + end.height - 2 - y, edge: 580 - y }[to] ?? await tab.evaluate(() => (scrollY > 150 ? 150 : -150));
            await finger('touchStart', x, y);
            await tab.waitForTimeout(rest);
            for (let i = 1; i <= 10; i++) await finger('touchMove', x, y + by * i / 10);
            if (to === 'edge') await tab.waitForTimeout(500);
            await finger('touchEnd');
            return Math.abs(Math.round(before - await still()));
        };
        const lists = { 'the folder editor': [url, '.sortable .item[draggable="true"]'], 'the Autostart tab': ['Settings/FolderView3', '#fv3-as-rows .fv3-as-item'] };
        for (const [name, [page, rows]] of Object.entries(lists)) {
            const where = `${v.where}: ${name} under a finger`;
            await load(tab, { ...v, page });
            if (name === 'the Autostart tab') await press(tab.locator('.fv3-page-tab[data-tab="autostart"]'), 'the Autostart tab');
            await shown(rows).first().waitFor({ timeout: 20000 });
            await tab.waitForTimeout(500);
            const was = await names(rows), [first, ...rest] = was.split(' ');
            const swiped = await drag(rows, 0, 'swipe'), after = await names(rows);
            check(swiped > 50 && after === was, `${where}: a swipe scrolls the page by ${swiped} px, and the rows are ${after} after ${was}`);
            const moved = await drag(rows, 500, 'end'), now = await names(rows);
            check(!moved && now === [...rest, first].join(' '), `${where}: the first row held and dragged to the end leaves ${now} after ${was}, and scrolls the page by ${moved} px`);
            const on = shown(rows).first().locator('.fv3-switch-cell').first(), at = await on.boundingBox();
            await finger('touchStart', at.x + 20, at.y + at.height / 2);
            await tab.waitForTimeout(500);
            const held = await tab.locator('.dragging, .fv3-as-dragging').count();
            await finger('touchEnd');
            check(!held, `${where}: a slow press on a row's switch picks up the row`);
        }
        const carried = await drag(lists['the Autostart tab'][1], 500, 'edge');
        check(carried > 50, `${v.where}: the Autostart tab under a finger: a row held at the window's lower edge scrolls the page by ${carried} px`);
        await tab.unrouteAll({ behavior: 'wait' });
        await glass.detach();
    }
    return { editor, settings, settingsNames, fingers };
};
