// node .github/scripts/update_highlight_test.js — the names highlighted for an update on the Docker page and the Dashboard, and the
// colour picked for them, drawn by the real page scripts in jsdom (npm ci in this folder first)
'use strict';
const { drawDashboard, drawDocker, check, done } = require('./preview_pages_harness.js');

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const NAMES = ['c1', 'c2', 'c3', 'c4', 'c5'];
const GREEN = 'rgb(0, 170, 0)';
const BLUE = 'rgb(0, 0, 255)';

// The Docker page with one folder of c1-c5. outdated: the containers with an update; settings: the folder's own; defaults: settings.json
const docker = async ({ outdated, settings, defaults = {} }) => {
    const page = await drawDocker({
        folders: { f1: { name: 'Apps', containers: NAMES, regex: '', settings } }, containers: NAMES, prefs: ['folder-f1', ...NAMES],
        raw: Object.fromEntries(outdated.map((n) => [n, { info: { State: { Updated: false } } }])),
    });
    const { fetch } = page.p.w;
    page.p.w.fetch = async (url, init) => (String(url).includes('read_settings.php') ? { ok: true, json: async () => defaults } : fetch(url, init));
    page.p.w.fv3FolderDefaults = null;
    await page.draw();
    const { $ } = page.p;
    const names = $('tr.folder-id-f1 div.folder-preview span.appname').toArray();
    const text = (el) => el.textContent.trim();
    const marked = names.filter((el) => el.classList.contains('orange-text'));
    const folderName = $('tr.folder-id-f1 a.folder-appname')[0];
    return {
        errors: page.p.errors, drawn: names.map(text), marked: marked.map(text),
        // Every highlighted name with the colour set on it and on its link ('' = Unraid's or the theme's orange)
        colours: marked.map((el) => [text(el), el.style.color, el.querySelector('a.exec').style.color]),
        elsewhere: names.filter((el) => !marked.includes(el) && (el.style.color || el.querySelector('a.exec').style.color)).map(text),
        folder: [folderName.classList.contains('orange-text'), folderName.style.color],
        popups: page.p.tips.map((tip) => tip.o.trigger),
    };
};

(async () => {
    for (const [preview, label] of [[1, 'Icon and label'], [3, 'Only label'], [4, 'List']]) {
        for (const outdated of [['c2'], ['c1'], ['c2', 'c5'], []]) {
            const d = await docker({ outdated, settings: { preview, preview_update: true, preview_update_color: '#00aa00' } });
            const which = outdated.join(', ') || 'none';
            check(`${label}: only the names with an update are highlighted (${which})`, same(d.drawn, NAMES) && same(d.marked, outdated) && !d.errors.length, d);
            check(`${label}: they carry the picked colour, and no other name does (${which})`, same(d.colours, outdated.map((n) => [n, GREEN, GREEN])) && !d.elsewhere.length, d);
        }
        const none = await docker({ outdated: ['c2'], settings: { preview, preview_update: true, preview_update_folder: true } });
        check(`${label}: with no colour picked, only the class is set, so Unraid's or the theme's orange shows`, same(none.colours, [['c2', '', '']]) && same(none.folder, [true, '']), none);
    }
    {
        const off = await docker({ outdated: ['c2'], settings: { preview: 1, preview_update: false, preview_update_folder: false, preview_update_color: '#00aa00', preview_update_folder_color: '#0000ff' } });
        check('both switches off: nothing is highlighted or coloured, whatever colours are saved', !off.marked.length && same(off.folder, [false, '']) && !off.elsewhere.length, off);
        const own = await docker({ outdated: ['c2'], settings: { preview: 1, preview_update: true, preview_update_folder: true, preview_update_color: '#00aa00', preview_update_folder_color: '#0000ff' } });
        check('the folder name and the container names each take their own colour', same(own.folder, [true, BLUE]) && same(own.colours, [['c2', GREEN, GREEN]]), own);
        const junk = await docker({ outdated: ['c2'], settings: { preview: 1, preview_update: true, preview_update_color: 'not a colour' } });
        check('a saved text that is no colour leaves the orange', same(junk.colours, [['c2', '', '']]), junk);
    }

    // What the Defaults tab fills in for a folder saved without the setting
    const YES = { default_preview_update: 'yes', default_preview_update_folder: 'yes', default_update_color: '#00aa00', default_update_folder_color: '#0000ff' };
    const unsaved = { preview: 1, preview_update: undefined, preview_update_folder: undefined, lock_colors: false };
    {
        const d = await docker({ outdated: ['c2'], settings: unsaved, defaults: YES });
        check("a folder saved without the two switches follows the Defaults tab's, the folder name's too", d.folder[0] && same(d.marked, ['c2']), d);
        check("and takes the Defaults tab's colours", same(d.folder, [true, BLUE]) && same(d.colours, [['c2', GREEN, GREEN]]), d);
        const off = await docker({ outdated: ['c2'], settings: unsaved, defaults: { default_preview_update: 'no', default_preview_update_folder: 'no' } });
        check('with both off on the Defaults tab, nothing is highlighted', !off.folder[0] && !off.marked.length, off);
        const own = await docker({ outdated: ['c2'], settings: { ...unsaved, preview_update_color: '#0000ff', preview_update_folder_color: '' }, defaults: YES });
        check("a folder's own colour wins over the Defaults tab's; an empty one takes it", same(own.colours, [['c2', BLUE, BLUE]]) && same(own.folder, [true, BLUE]), own);
        const locked = await docker({ outdated: ['c2'], settings: { ...unsaved, lock_colors: true, preview_update_color: '', preview_update_folder_color: '#00aa00' }, defaults: YES });
        check('a folder that locks its colours keeps them, the unpicked orange too, whatever the Defaults tab holds', same(locked.colours, [['c2', '', '']]) && same(locked.folder, [true, GREEN]), locked);
    }
    {
        const advanced = { preview: 1, context: 2, context_trigger: undefined };
        const popups = async (defaults) => [...new Set((await docker({ outdated: [], settings: advanced, defaults })).popups)].join();
        const [hover, click] = [await popups({ default_context_trigger: '1' }), await popups({ default_context_trigger: '0' })];
        check("a folder saved without an activation mode opens its advanced popup as the Defaults tab says: on hover, or on a click", hover === 'hover' && click === 'click', [hover, click]);
    }

    // The Dashboard's folder d holds web and db; web has an update
    const dashboard = async (settings) => {
        const p = await drawDashboard({ raw: { web: { Updated: false } }, settings });
        const read = (el) => [el.classList.contains('orange-text'), el.classList.contains('blue-text'), el.style.color];
        const inner = (id) => read(p.$(id).next('span.inner').children().first()[0]);
        return { errors: p.errors, folder: inner('span#folder-id-d'), web: inner('span#apps-0'), db: inner('span#apps-1') };
    };
    {
        const off = await dashboard({ dashboard_update_folder_color: '#0000ff', dashboard_update_container_color: '#00aa00' });
        check("Dashboard, both switches off: Unraid's blue on the names with an update, and no picked colour",
            same([off.folder, off.web, off.db], [[false, true, ''], [false, true, ''], [false, false, '']]) && !off.errors.length, off);
        const on = await dashboard({ dashboard_update_folder: 'yes', dashboard_update_container: 'yes' });
        check('Dashboard, both on with no colour picked: the orange class alone', same([on.folder, on.web, on.db], [[true, false, ''], [true, true, ''], [false, false, '']]), on);
        const picked = await dashboard({ dashboard_update_folder: 'yes', dashboard_update_container: 'yes', dashboard_update_folder_color: '#0000ff', dashboard_update_container_color: '#00aa00' });
        check('Dashboard: the folder name and the container name each take their own colour, a name with no update none',
            same([picked.folder, picked.web, picked.db], [[true, false, BLUE], [true, true, GREEN], [false, false, '']]), picked);
    }
    done();
})().catch((e) => { console.error(e); process.exit(1); });
