// The folder editor's and the settings page's fields as the keyboard and a screen reader get them, on Unraid's own switchButton.
// browser_test.js runs these and hands over its check, load, press and settled
'use strict';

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

module.exports = ({ check, load, press, settled }) => {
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
        const nameless = (await tab.locator(root).ariaSnapshot()).split('\n').filter((line) => /^\s*- (checkbox|combobox|textbox|spinbutton|button)(?! ")/.test(line));
        check(!nameless.length, `${where}: a screen reader gets fields without a name: ${nameless.map((line) => line.trim()).join(', ')}`);
        return seen;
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
    // One answer of FV3's server with other values in it, until the page is left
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
        await named(tab, form, where, [['textbox', 'Name:'], ['textbox', 'Icon:'], ['textbox', 'Regex:'], ['checkbox', 'Ignore case:'], ['combobox', 'Preview:'], ['checkbox', `${spare} Included`]]);
        await keyed(tab, 'input[name="override_default_actions"]', 'default_action', where);

        // Included on, from the keyboard: the row gets its Hide Preview box
        await tab.getByRole('checkbox', { name: `${spare} Included`, exact: true }).press('Space');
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

        await press(tab.locator('a.custom-action'), 'Add a custom action');
        const dialog = tab.getByRole('dialog');
        await named(tab, '.ui-dialog', `${where}'s custom action`, [['textbox', 'Name:'], ['combobox', 'Action:'], ['button', 'Containers: Select options']]);
        await dialog.getByRole('combobox', { name: 'Type:' }).selectOption('1');
        await named(tab, '.ui-dialog', `${where}'s custom action, of a script`, [['textbox', 'Script:'], ['textbox', 'Arguments:'], ['checkbox', 'Sync:'], ['textbox', 'Icon:']]);

        await answer(tab, 'read.php', (all) => ({ ...all, [folder]: { ...all[folder], settings: { ...all[folder].settings, use_global_defaults: true } } }));
        await open(`${url}&id=${folder}`);
        check(await tab.isChecked('input[name="use_global_defaults"]'), `${where}: a folder saved with Use Global Defaults opens without it`);
        await tab.unroute('**/read.php*');
        await tab.unroute('**/read_settings.php*');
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

    async function settings(tab, v, withCssTool) {
        const where = `${v.where}: the settings page`;
        const show = (name) => {
            const open = () => press(tab.locator(`.fv3-page-tab[data-tab="${name}"]`), `the ${name} tab`);
            return name === 'autostart' ? rowsRead(tab, open, 'opening it') : open();
        };
        // The page draws its switches before these settings arrive
        await answer(tab, 'read_settings.php', (s) => ({ ...s, dashboard_docker_greyscale: 'yes' }), 1500);
        const arrived = tab.waitForResponse((r) => r.url().includes('/read_settings.php'), { timeout: 20000 });
        await load(tab, { ...v, page: 'Settings/FolderView3' });
        await tab.waitForSelector('.switch-button-background', { state: 'attached', timeout: 20000 });
        await arrived;
        await show('dashboard');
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

        await show('defaults');
        await reached(tab, '#fv3-panel-defaults', `${where}'s Defaults tab`);
        await show('autostart');
        const autostart = `${where}'s Autostart tab`;
        await reached(tab, '#fv3-panel-autostart', autostart);
        const appB = tab.getByRole('checkbox', { name: 'app-b Autostart', exact: true });
        check(await appB.isDisabled(), `${autostart}: app-b's switch is not locked while Start order mode is Folder-based`);
        await tab.selectOption('#fv3-autostart-mode', 'custom');
        await appB.press('Space');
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
            for (const [n, style, unraids] of [[1, 'Flat', false], [0, 'Unraid Default', true]]) {
                await show('css');
                await press(tab.locator('button[data-tier="customize"]'), 'Customize');
                const saved = tab.waitForResponse((r) => r.url().includes('/update_css_config.php'), { timeout: 10000 });
                await press(tab.locator('#fv3-toggle-picker .fv3-toggle-option').nth(n), `the ${style} toggle style`);
                await saved;
                for (const name of ['dashboard', 'autostart']) {
                    await show(name);
                    const now = await reached(tab, `#fv3-panel-${name}`, `${where}'s ${name} tab in ${style}`);
                    const other = now.filter((s) => s.unraids !== unraids).map((s) => s.field);
                    check(!other.length && (name !== 'dashboard' || now.length === start.length), `${where}'s ${name} tab in ${style}: ${now.length} switches, not in that style: ${other.join(', ')}`);
                    if (name === 'autostart') await clickedRowLeaves(tab, `${where}'s autostart tab in ${style}`);
                }
            }
        });
        await tab.unroute('**/read_settings.php*');
    }
    return { editor, settings };
};
