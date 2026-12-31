// FV3's pages in Chromium or Firefox on the fake Unraid browser_test.sh started, 4 themes at 3 widths, screenshots kept.
// Usage: node browser_test.js <unraid-version> <screenshot-dir> <the fake's csrf token> <webgui-tree> <chromium|firefox> [unraid-alone]
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium, firefox } = require('playwright-core');
const { HOOKS, tokens, mentions, describe, applies, forView, missingHooks, older } = require('./hooks');
const { widths, layoutState, headerRows, bannerOverlaps, bannerCovered, dockerRowColours, columnOverruns, headerWidths, unraidVmName, vmNameLines, folderNames, entryName, labelGap, rowsOffHeaders, boxOverrun, statsOverruns, vmStripes, switchLines, hiddenLabelFits, scaledColumns, namesOnHover, namesFit, insetOutlinesFit } = require('./layout');

const [version, shots, fakeToken, tree, kind, mode = 'fv3'] = process.argv.slice(2);
// The Unraid-alone pass runs with FV3's page hooks moved away: it checks Unraid's hooks and measures what FV3's pass compares with
const ALONE = mode === 'unraid-alone';
const MEASURED = `${shots}/unraid-alone-${kind}.json`;
const base = 'http://127.0.0.1';
const failures = [];
let checks = 0;
// Each failure prints as it happens, so a run the step's time limit kills still shows what failed; a missing hook prints once the
// views end, as one line for all its views
const check = (ok, what) => { checks++; if (!ok) { failures.push(what); console.log(`- ${what}`); } return ok; };
const same = (got, want) => JSON.stringify(got) === JSON.stringify(want);

const MEDIA = 'MediaAbCdEfGhIjKlMnO';
const LAB = 'LabFoldAbCdEfGhIjKlM';
const SPARE = 'Spare & <b>';
const THEMES = ['black', 'white', 'azure', 'gray'];
const SIZES = [[1440, 900], [768, 1024], [400, 860]];

// Unraid's services the fake does not run. A failed request, or a console error naming one, passes only on its path here.
const ABSENT = [
    [/^\/sub\//, "Unraid's nchan push channels: the fake runs no nchan, so the page's live updates never connect"],
    [/^\/graphql$/, "the Unraid API: the fake has none, so FV3's fv3DetectApi takes the PHP path"],
];
const pathOf = (url) => { try { return new URL(url).pathname; } catch { return ''; } };
const absent = (url) => ABSENT.some(([re]) => re.test(pathOf(url)));
// Chromium refuses every unload handler: Unraid's dynamix.js adds some, and 7.0's inline page scripts. From dynamix.js or the
// page itself the refusal is Unraid's while FV3's shipped files add none, which fv3Unload checks
const plugin = `${__dirname}/../../src/folder.view3/usr/local/emhttp/plugins/folder.view3`;
const fv3Unload = fs.readdirSync(plugin, { recursive: true }).filter((f) => /\.(js|page|php)$/.test(f))
    .filter((f) => /(?<!before)unload\b/.test(fs.readFileSync(`${plugin}/${f}`, 'utf8')));
const unraidUnload = (m, page) => {
    if (fv3Unload.length || m.text() !== 'Permissions policy violation: unload is not allowed in this document.') return false;
    return ['/webGui/javascript/dynamix.js', `/${page}`].includes(pathOf(m.location()?.url));
};
// A console error from FV3's files is never excused; elsewhere, by its source or a URL in its text (trailing punctuation dropped)
const excused = (m, page) => {
    const from = m.location()?.url || '';
    if (pathOf(from).startsWith('/plugins/folder.view3/')) return false;
    const urls = [from, ...(m.text().match(/\b(?:https?|wss?):\/\/[^\s'"]+/g) || []).map((u) => u.replace(/[.,;:)]+$/, ''))];
    return urls.some(absent) || unraidUnload(m, page);
};

// Each page's own rows, tiles and folders as the user sees them, read in the page: a folder as "name [members it shows]", a
// container or VM by its name
const READ = {
    Docker: () => window.fv3Test.tableRows('docker_list', 'ct-name'),
    VMs: () => {
        // Each VM's detail row stays right after its VM, wherever FV3 moved the pair
        const details = [...document.querySelectorAll('#kvm_list tr[child-id]')];
        const paired = details.filter((d) => d.previousElementSibling?.getAttribute('parent-id') === d.getAttribute('child-id')).length;
        return { rows: window.fv3Test.tableRows('kvm_list', 'vm-name'), details: `${paired} of ${details.length} detail rows after their VM` };
    },
    Dashboard: () => {
        const { seen, name, members } = window.fv3Test;
        const tiles = (view) => [...document.querySelectorAll(`tbody#${view} > tr.updated > td > :not(.fv3-fullwidth-panel)`)].filter(seen).map((tile) => {
            if (!tile.classList.contains('folder-showcase-outer')) return name(tile);
            const mine = members(tile);
            return `${tile.querySelector('.fv3-folder-appname').innerText.trim()} [${mine.map(name).join(', ')}] shows [${mine.filter(seen).map(name).join(', ')}]`;
        });
        return { docker: tiles('docker_view'), vms: tiles('vm_view') };
    },
};

// fake_unraid.sh's setup in Unraid's saved order: Media holds app-a by hand and app-b by its label, Tools takes tool-c by regex,
// app-d is loose, Lab holds Debian 12. The empty folder made below is in no saved order, so FV3 draws it first
const WANT = {
    Docker: {
        shut: [`${SPARE} []`, 'Media [app-a, app-b]', 'Tools [tool-c]', 'app-d'],
        open: [`${SPARE} []`, 'Media [app-a, app-b]', 'app-a', 'app-b', 'Tools [tool-c]', 'app-d'],
    },
    VMs: {
        shut: { rows: ['Lab [Debian 12]', 'Home Assistant', 'Windows 11'], details: '3 of 3 detail rows after their VM' },
        open: { rows: ['Lab [Debian 12]', 'Debian 12', 'Home Assistant', 'Windows 11'], details: '3 of 3 detail rows after their VM' },
    },
    Dashboard: {
        shut: { docker: [`${SPARE} [] shows []`, 'Media [app-a, app-b] shows []', 'Tools [tool-c] shows []', 'app-d'], vms: ['Lab [Debian 12] shows []', 'Home Assistant', 'Windows 11'] },
        open: { docker: [`${SPARE} [] shows []`, 'Media [app-a, app-b] shows [app-a, app-b]', 'Tools [tool-c] shows []', 'app-d'], vms: ['Lab [Debian 12] shows [Debian 12]', 'Home Assistant', 'Windows 11'] },
    },
};
// FV3's events for a finished draw; the folders each page opens, their events once open, and how a user opens them
const DRAWN = { Docker: ['docker-post-folders-creation'], VMs: ['vm-post-folders-creation'], Dashboard: ['docker-post-folders-creation', 'vm-post-folders-creation'] };
const OPEN = {
    Docker: ['Media', ['docker-post-folder-expansion'], (p) => press(p.locator(`button.dropDown-${MEDIA}`), "Media's chevron")],
    VMs: ['Lab', ['vm-post-folder-expansion'], (p) => press(p.locator(`button.dropDown-${LAB}`), "Lab's chevron")],
    // Each by its tile's menu, the item FV3's lang pack labels 'expand'. Unraid fades a used menu out and hides every menu as each
    // fade ends, so a user's next menu waits for the fade (jQuery's :animated): one opened during it closes at once
    Dashboard: ['Media and Lab', ['docker-post-folder-expansion', 'vm-post-folder-expansion'], async (p) => {
        const expand = await p.evaluate(() => $.i18n('expand'));
        for (const [id, folder] of [[MEDIA, 'Media'], [LAB, 'Lab']]) {
            await press(p.locator(`#folder-id-${id}`), `${folder}'s tile`);
            await press(p.locator('ul.dropdown-context:visible li > a', { hasText: expand }), `${folder}'s menu's Expand`);
            await p.waitForFunction(() => !$('ul.dropdown-context:animated').length && [...document.querySelectorAll('ul.dropdown-context')].every((u) => !u.offsetParent), null, { timeout: 5000 })
                .catch(() => { throw new Error(`${folder}'s menu did not close within 5 s`); });
        }
    }],
};
// FV3's Dashboard layouts for the Docker and VM cards in each theme, so every layout is drawn at every width
const LAYOUTS = [['classic', 'embossed'], ['fullwidth', 'classic'], ['accordion', 'fullwidth'], ['inset', 'accordion']];
// Unraid's own list on each page once its rows load: a loading placeholder row is not one
const LISTED = { Docker: '#docker_list > tr.sortable', VMs: '#kvm_list > tr.sortable', Dashboard: 'tbody#docker_view > tr.updated' };
// The first member of Media, and where a click opens its advanced preview once Media is open (fullwidth: in the panel after its row)
const PREVIEWED = 'app-a';
const PREVIEW = { Docker: `tr.folder-id-${MEDIA} .folder-preview span.hand[id^="folder-preview-"]`, Dashboard: `.folder-showcase-${MEDIA} > span.outer > span.hand, .fv3-fullwidth-panel[data-folder-name="Media"] > span.outer > span.hand` };

// Before the page's scripts: records FV3's draw and expansion events as they fire, and the readers' helpers. A display: contents
// element (FV3's Dashboard folders) is seen when a child is; a name is .inner's text before its first line break, drawn or not
function testHelpers() {
    const events = [];
    const dispatch = EventTarget.prototype.dispatchEvent;
    EventTarget.prototype.dispatchEvent = function (event) {
        if (/-post-folders?-(creation|expansion)$/.test(event.type)) events.push(event.type);
        return dispatch.call(this, event);
    };
    // Seen: drawn, not transparent or hidden, and not clipped away by an overflow: hidden/clip ancestor (scrolling ones are reachable)
    const seen = (el) => {
        if (getComputedStyle(el).display === 'contents') return [...el.children].some(seen);
        if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
        let { left, right, top, bottom } = el.getBoundingClientRect();
        for (let a = el.parentElement; a && right > left && bottom > top; a = a.parentElement) {
            const style = getComputedStyle(a), box = a.getBoundingClientRect();
            if (/hidden|clip/.test(style.overflowX)) { left = Math.max(left, box.left); right = Math.min(right, box.right); }
            if (/hidden|clip/.test(style.overflowY)) { top = Math.max(top, box.top); bottom = Math.min(bottom, box.bottom); }
        }
        return right > left && bottom > top;
    };
    // Every FV3 banner shown, kept after the page removes it
    const banners = [];
    new MutationObserver((changes) => changes.forEach((c) => c.addedNodes.forEach((n) => {
        if (n.nodeType === 1 && n.matches('.fv3-banner, :has(.fv3-banner)')) banners.push(n.textContent.trim());
    }))).observe(document, { childList: true, subtree: true });
    const name = (outer) => {
        const before = [];
        for (const node of outer.querySelector('.inner').childNodes) { if (node.nodeName === 'BR') break; before.push(node.textContent); }
        return before.join('').trim();
    };
    // A Dashboard tile's name as a text node: a folder tile's in its name element, a container's or VM's first in .inner
    const nameText = (outer) => {
        const walker = document.createTreeWalker(outer.querySelector(':scope > .inner .fv3-folder-appname') || outer.querySelector(':scope > .inner'), NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) if (node.nodeValue.trim()) return node;
        return null;
    };
    // The Dashboard's container, VM and folder tiles in sight, each as [tile, its name's text node]
    const dashboardNames = () => [...document.querySelectorAll('tbody#docker_view span.outer, tbody#vm_view span.outer')]
        .filter((tile) => tile.querySelector(':scope > .inner') && seen(tile)).map((tile) => [tile, nameText(tile)]).filter(([, text]) => text);
    // A Dashboard folder's member tiles wherever its layout puts them: in the folder, or the fullwidth layout's panel in its row
    const members = (folder) => {
        const named = folder.querySelector('.folder-showcase')?.dataset.folderName;
        const panel = [...folder.parentElement.querySelectorAll(':scope > .fv3-fullwidth-panel')].find((p) => p.dataset.folderName === named);
        return [...folder.querySelectorAll('.folder-storage > span.outer, .folder-showcase > span.outer'), ...(panel?.querySelectorAll(':scope > span.outer') || [])];
    };
    // Neither a VM's open details (child-id) nor an orphan image (Docker's only tr.advanced) is a list entry
    const tableRows = (list, nameCell) => [...document.querySelectorAll(`#${list} > tr:not([child-id], .advanced)`)].filter(seen).map((row) => row.classList.contains('folder')
        ? `${row.querySelector('.folder-appname').innerText.trim()} [${[...row.querySelectorAll('.folder-preview span.outer')].filter(seen).map(name).join(', ')}]`
        : name(row.querySelector(`td.${nameCell} span.outer`)));
    // What scrolls a list: the list itself where it scrolls on its own (7.0-7.1's fixed table header), else the page
    const scroller = (list) => {
        const el = document.querySelector(list);
        return /auto|scroll/.test(getComputedStyle(el).overflowY) ? el : document.scrollingElement;
    };
    // Whether two elements' boxes overlap by more than a rounding pixel
    const over = (a, b) => !!a && !!b && a.top < b.bottom - 1 && a.bottom > b.top + 1 && a.left < b.right && a.right > b.left;
    // The first match's box on the page, null when it is missing or cannot be seen
    const box = (sel) => { const el = document.querySelector(sel); return el && seen(el) ? el.getBoundingClientRect() : null; };
    // The text in `roots` that hardly shows: a contrast (WCAG 2's) below 3 with the background colours under it. Of buttons, only FV3's tabs and the one under the mouse: Unraid colours the rest, and the switches
    const faint = (roots) => {
        const pixel = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
        const rgba = (colour) => { pixel.clearRect(0, 0, 1, 1); pixel.fillStyle = colour; pixel.fillRect(0, 0, 1, 1); return [...pixel.getImageData(0, 0, 1, 1).data]; };
        const onto = (under, [r, g, b, a]) => [r, g, b].map((c, i) => (c * a + under[i] * (255 - a)) / 255);
        // What can lie under an element's text: more than one colour on a button drawn with a gradient, as Unraid's under the mouse
        const backs = (el) => {
            const { backgroundColor, backgroundImage } = getComputedStyle(el);
            const under = (el.parentElement ? backs(el.parentElement) : [[255, 255, 255]]).map((c) => onto(c, rgba(backgroundColor)));
            const stops = el.matches('button') && backgroundImage.match(/rgba?\([^)]*\)/g);
            return stops ? stops.flatMap((stop) => under.map((c) => onto(c, rgba(stop)))) : under;
        };
        const opacity = (el) => (el ? getComputedStyle(el).opacity * opacity(el.parentElement) : 1);
        const light = (c) => c.map((x) => x / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((sum, x, i) => sum + x * [0.2126, 0.7152, 0.0722][i], 0.05);
        const text = (el) => (el.matches('input') ? el.value : el.matches('select') ? el.selectedOptions[0]?.text || '' : [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.data).join('')).trim();
        return [...document.querySelectorAll(roots)].flatMap((root) => [...root.querySelectorAll('*')]).filter((el) => !el.closest('button:not(.fv3-page-tab, .fv3-subtab, :hover), option, :disabled, [type="button"], [type="submit"], [type="checkbox"], [type="color"], [type="range"], .switch-button-label') && text(el) && seen(el)).map((el) => {
            const [red, green, blue, alpha] = rgba(getComputedStyle(el).color), ink = [red, green, blue, alpha * opacity(el)];
            const contrasts = backs(el).map((under) => { const [a, b] = [under, onto(under, ink)].map(light); return Math.max(a, b) / Math.min(a, b); });
            return [Math.min(...contrasts), text(el)];
        }).filter(([contrast]) => contrast < 3).map(([contrast, what]) => `"${what.slice(0, 30)}" ${contrast.toFixed(1)}`);
    };
    window.fv3Test = { events, seen, over, box, name, dashboardNames, members, tableRows, banners, scroller, faint };
}

// The page's reading once two in a row agree: FV3 animates an opening and Unraid may reload a list after the first draw
async function settled(page, read, arg) {
    let last = null;
    for (let i = 0; i < 40; i++) {
        const now = await page.evaluate(read, arg);
        if (last !== null && same(now, last)) return now;
        last = now;
        await page.waitForTimeout(250);
    }
    throw new Error(`still changing after 10 s: ${JSON.stringify(last)}`);
}

// Unraid's own page frame. A click it covers is dispatched to the target; any other cover fails the view
const FRAME = [
    ['#menu', "7.0's azure and gray sidebar: fixed at the left edge, it lies over the page below desktop width"],
];

// A user's click, the target scrolled to the middle until it stays there: a folder opening above it can still move it
async function press(locator, what) {
    const middle = () => locator.evaluate((el) => {
        el.scrollIntoView({ block: 'center', inline: 'center' });
        const r = el.getBoundingClientRect();
        return `${Math.round(r.top)},${Math.round(r.left)}`;
    }, null, { timeout: 10000 }).catch(() => { throw new Error(`${what} is not on the page within 10 s`); });
    for (let at = await middle(), i = 0; i < 20; i++) {
        await locator.page().waitForTimeout(100);
        if (at === (at = await middle())) break;
    }
    try {
        await locator.click({ timeout: 5000 });
    } catch (e) {
        // Playwright's own retries scroll the target elsewhere: what covers it is read back in the middle, beside Playwright's reason
        const why = e.message.split('\n').find((l) => l.includes('intercepts pointer events'))?.trim().replace(/^- /, '') || e.message.split('\n')[0];
        await middle().catch(() => {});
        const cover = await locator.evaluate((el, frame) => {
            if (!window.fv3Test.seen(el)) return null;
            const r = el.getBoundingClientRect();
            const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            if (!top || el.contains(top)) return null;
            if (frame.some((selector) => top.closest(selector))) return '';
            const n = top.closest('[id], [class]') || top;
            return `${n.tagName.toLowerCase()}${n.id ? `#${n.id}` : ''}${[...n.classList].map((c) => `.${c}`).join('')}`;
        }, FRAME.map(([selector]) => selector), { timeout: 5000 }).catch(() => undefined);
        if (cover === undefined) throw new Error(`${what} could not be clicked, then left the page: ${why}`);
        if (cover === null) throw new Error(`${what} could not be clicked: ${why}`);
        if (cover) throw new Error(`${what} is covered by ${cover} (${why})`);
        await locator.dispatchEvent('click');
    }
}

const waitEvents = (page, names) => page.waitForFunction((names) => names.every((n) => window.fv3Test.events.includes(n)), names, { timeout: 20000 });

// The lists a reload must leave nothing behind for, checked in one view: Chromium (its CDP forces a garbage collection), first theme and width
const LIST = { Docker: '#docker_list', VMs: '#kvm_list' };
const memoryView = (v) => LIST[v.page] && v.kind === 'chromium' && v.theme === THEMES[0] && v.width === SIZES[0][0];
// The reader's place through list reloads in each browser at the first theme's second width; the folder editor in the first theme at every width
const placeView = (v) => LIST[v.page] && v.theme === THEMES[0] && v.width === SIZES[1][0];
const editorView = (v) => LIST[v.page] && v.theme === THEMES[0];
// Docker's columns across window widths: Basic view at the second theme's first width, Advanced at the third's
const HEADER_VIEWS = { [THEMES[1]]: 'basic', [THEMES[2]]: 'advanced' };
const headerView = (v) => v.page === 'Docker' && HEADER_VIEWS[v.theme] && v.width === SIZES[0][0];
// The same under "Listing height: fixed", in the second width's view: one view's 90 s is too short for both. The window is the first width's
const fixedView = (v) => v.page === 'Docker' && HEADER_VIEWS[v.theme] && v.width === SIZES[1][0];
// The VM list's columns: the second theme at its first width. Under "Listing height: fixed" the third: the second's page always scrolls there
const vmHeaderView = (v) => v.page === 'VMs' && v.theme === THEMES[1] && v.width === SIZES[0][0];
const vmFixedView = (v) => v.page === 'VMs' && v.theme === THEMES[2] && v.width === SIZES[0][0];
// How far each page scrolls at "Listing height: fixed", beside Unraid alone, with the menu on top and at the side: 7.0 and 7.1 space each its own way
const scrollView = (v) => LIST[v.page] && [THEMES[0], THEMES[3]].includes(v.theme) && v.width === SIZES[0][0];
// The VM list's stripes with each shown VM's details open: every theme but the first, at its first width
const stripesView = (v) => v.page === 'VMs' && v.theme !== THEMES[0] && v.width === SIZES[0][0];
// FV3's own toggle styles, and the part of each one's switch that carries its On colour
const TOGGLES = { flat: 'knob', rounded: 'track', material: 'knob', pill: 'track' };
// As the CSS tool saves them: Docker and VMs in one theme and width
const toggleView = (v) => LIST[v.page] && v.theme === THEMES[3] && v.width === SIZES[0][0];
// Docker's folder previews as a folder opens and shuts, and the settings page's exports: the same theme and width
const previewView = (v) => v.page === 'Docker' && v.theme === THEMES[3] && v.width === SIZES[0][0];
// The Dashboard's folder names, in the two themes whose cards are Classic, Embossed and Inset
const nameRoomView = (v) => v.page === 'Dashboard' && [THEMES[0], THEMES[3]].includes(v.theme) && v.width === SIZES[0][0];
// Unraid's list request failing, and folders dragged to other places: the same theme at its second width. The window is the first width's
const dragView = (v) => LIST[v.page] && v.theme === THEMES[3] && v.width === SIZES[1][0];
// Long names in both lists, at four widths: the same theme (its menu at the side) in its narrowest view
const longNamesView = (v) => LIST[v.page] && v.theme === THEMES[3] && v.width === SIZES[2][0];
// The debug file's Dashboard part: in one theme and one size
const debugTilesView = (v) => v.page === 'Dashboard' && v.theme === THEMES[3] && v.width === SIZES[0][0];
// The advanced preview closed by a click below the page's end: the second theme's narrowest view, which has time left. The window is the first width's
const belowView = (v) => PREVIEW[v.page] && v.theme === THEMES[1] && v.width === SIZES[2][0];
// Text FV3 colours itself, on a light theme: the folder editor with its custom action dialog, and the settings page. The VMs page's second width has time left for them
const lightView = (v) => v.page === 'VMs' && v.theme === THEMES[1] && v.width === SIZES[1][0];
const EDITOR = { Docker: 'Docker/Folder?type=docker', VMs: 'VMs/Folder?type=vm' };
// The switches and fields of the folder editor and, in Docker's view, of the settings page: the third theme's narrowest view. The window is the first width's
const fieldsView = (v) => LIST[v.page] && v.theme === THEMES[2] && v.width === SIZES[2][0];
const FIELDS = { Docker: { spare: 'app-b', caught: 'app-d', folder: MEDIA }, VMs: { spare: 'Windows 11', caught: 'Home Assistant', folder: LAB } };
// Long names on the settings page, at each window size: the VMs page's second width in the third theme has time left for them
const settingsNamesView = (v) => v.page === 'VMs' && v.theme === THEMES[2] && v.width === SIZES[1][0];
// Container rows under a finger: the second theme's narrowest view has time left
const fingersView = (v) => v.page === 'Docker' && v.kind === 'chromium' && v.theme === THEMES[1] && v.width === SIZES[2][0];
// List reloads painted before FV3 draws them: every page in each browser, at the first theme and width
const flashView = (v) => v.theme === THEMES[0] && v.width === SIZES[0][0];
// One click in a folder's menu, one action: every page in each browser, at the first theme and the narrowest width
const menuView = (v) => v.theme === THEMES[0] && v.width === SIZES[2][0];
// Unraid's list request on each page
const LIST_URL = { Docker: '**/DockerContainers.php*', VMs: '**/VMMachines.php*', Dashboard: '**/DashboardApps.php*' };
// Each list's rows that Unraid draws, and FV3's folders in that list
const BARE = {
    Docker: [['#docker_list > tr', '#docker_list > tr.folder']],
    VMs: [['#kvm_list > tr', '#kvm_list > tr.folder']],
    Dashboard: [['tbody#docker_view > tr.updated', 'tbody#docker_view .folder-showcase-outer'], ['tbody#vm_view > tr.updated', 'tbody#vm_view .folder-showcase-outer']],
};

// One reload of Unraid's list, until FV3 has drawn each list on the page (the Dashboard's two tiles draw apart)
async function reloadList(tab, page, i) {
    const count = (names) => names.map((name) => window.fv3Test.events.filter((e) => e === name).length);
    const before = await tab.evaluate(count, DRAWN[page]);
    await tab.evaluate(() => window.loadlist());
    await tab.waitForFunction(([names, was]) => names.every((name, k) => window.fv3Test.events.filter((e) => e === name).length > was[k]), [DRAWN[page], before], { timeout: 20000 })
        .catch(() => { throw new Error(`FV3 did not draw the list Unraid reloaded within 20 s (reload ${i + 1})`); });
}

// 3 list reloads, each held 50 ms in the task its rows land in, so a frame falls due before any timer FV3 could wait for: no frame
// shows Unraid's rows without FV3's folders
async function reloadsPaintFolders(tab, { where, page }) {
    await tab.evaluate((lists) => {
        const bare = () => lists.filter(([rows, folders]) => document.querySelector(rows) && !document.querySelector(folders)).map(([rows]) => rows.split(' ')[0]);
        const t = window.fv3Test;
        t.bareFrames = 0;
        // A failure's timeline: when each list landed bare, each bare frame, and (from fv3DrawLog) each draw outcome
        t.flashLog = [];
        t.flashFrom = Date.now();
        let held = false;
        t.flashWatch = new MutationObserver(() => {
            const at = bare();
            if (!at.length) { held = false; return; }
            if (held) return;
            held = true;
            t.flashLog.push([Date.now(), `landed bare ${at}`]);
            const end = performance.now() + 50;
            while (performance.now() < end);
        });
        t.flashWatch.observe(document.body, { childList: true, subtree: true });
        const frame = () => {
            if (!t.flashWatch) return;
            const at = bare();
            if (at.length) { t.bareFrames++; t.flashLog.push([Date.now(), `frame bare ${at}`]); }
            requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
    }, BARE[page]);
    // Unraid's list answers once every read FV3 sent for the reload has (10 s at most): a list that lands first waits for FV3's data, by design
    const pending = new Set();
    const ours = (r) => /\/plugins\/folder\.view3\/server\/read|\/graphql$/.test(r.url());
    const sent = (r) => { if (ours(r)) pending.add(r); };
    const ended = (r) => pending.delete(r);
    tab.on('request', sent);
    tab.on('requestfinished', ended);
    tab.on('requestfailed', ended);
    await tab.route(LIST_URL[page], async (route) => {
        const held = pending.size;
        for (let i = 0; pending.size && i < 200; i++) await new Promise((r) => setTimeout(r, 50));
        await tab.evaluate(([n, left]) => window.fv3Test.flashLog.push([Date.now(), `list held for ${n} reads, sent with ${left} out`]), [held, pending.size]).catch(() => {});
        await route.continue();
    });
    let bare;
    let timeline;
    try {
        for (let i = 0; i < 3; i++) {
            await tab.evaluate((n) => window.fv3Test.flashLog.push([Date.now(), `reload ${n}`]), i + 1);
            await reloadList(tab, page, i);
            const got = await settled(tab, READ[page]);
            check(same(got, WANT[page].open), `${where}: after list reload ${i + 1} of 3 (held for FV3's reads), drawn as ${JSON.stringify(got)}, not ${JSON.stringify(WANT[page].open)}`);
        }
        await tab.waitForTimeout(200);
    } finally {
        await tab.unroute(LIST_URL[page]);
        tab.off('request', sent);
        tab.off('requestfinished', ended);
        tab.off('requestfailed', ended);
        [bare, timeline] = await tab.evaluate(() => {
            const t = window.fv3Test;
            t.flashWatch.disconnect();
            t.flashWatch = null;
            const draws = (window.fv3DrawLog || []).filter((d) => d.t >= t.flashFrom).map((d) => [d.t, `${d.list.split(' ')[0]} ${d.outcome} ${d.rows}/${d.folders}`]);
            const lines = t.flashLog.concat(draws).sort((a, b) => a[0] - b[0]).map(([at, what]) => `+${at - t.flashFrom} ${what}`);
            return [t.bareFrames, lines.join('; ')];
        });
    }
    check(bare === 0, `${where}: over 3 list reloads, ${bare} frames showed Unraid's rows without FV3's folders (${timeline})`);
}

// FV3 holds a reloaded list's place until a second after it draws the list (fv3HoldPlace): a place is read once it lets go
async function released(tab, page) {
    await tab.waitForFunction((list) => !document.documentElement.style.minHeight && !document.querySelector(list)?.classList.contains('fv3-held-list'), LIST[page], { timeout: 5000 })
        .catch(() => { throw new Error('FV3 still held the page 5 s after it drew the list'); });
}

// 3 list reloads: each drawn as the list was, then no row of the first list in memory and no listener added to document,
// window or the list's table
async function reloadsKeepNothing(tab, { where, page }) {
    const cdp = await tab.context().newCDPSession(tab);
    const listeners = async () => {
        const counts = {};
        for (const [name, expression] of [['document', 'document'], ['window', 'window'], ["the list's table", `document.querySelector('${LIST[page]}').closest('table')`]]) {
            const { result } = await cdp.send('Runtime.evaluate', { expression });
            for (const { type } of (await cdp.send('DOMDebugger.getEventListeners', { objectId: result.objectId })).listeners) counts[`${name} ${type}`] = (counts[`${name} ${type}`] || 0) + 1;
            await cdp.send('Runtime.releaseObject', { objectId: result.objectId });
        }
        return counts;
    };
    const had = await listeners();
    const rows = await tab.evaluate((list) => (window.fv3TestOld = [...document.querySelectorAll(`${list} tr`)].map((r) => new WeakRef(r))).length, LIST[page]);
    for (let i = 0; i < 3; i++) {
        await reloadList(tab, page, i);
        const got = await settled(tab, READ[page]);
        check(same(got, WANT[page].open), `${where}: after Unraid's list reload ${i + 1} of 3, drawn as ${JSON.stringify(got)}, not ${JSON.stringify(WANT[page].open)}`);
    }
    // Tooltipster keeps a tip's element until its own cleanup, every 20 s
    await tab.waitForTimeout(21000);
    for (let i = 0; i < 2; i++) await cdp.send('HeapProfiler.collectGarbage');
    const kept = await tab.evaluate(() => window.fv3TestOld.filter((r) => r.deref()).length);
    // Unraid 7.0 and 7.1's readmore, on by default, keeps every old Docker row through a window resize handler, Unraid alone too
    if (page !== 'Docker' || !older(version, '7.2')) check(!kept, `${where}: ${kept} of the ${rows} rows of the list first drawn are still in memory after Unraid reloaded it 3 times: a reload must free the list it replaces`);
    const added = Object.entries(await listeners()).filter(([k, n]) => n > (had[k] || 0)).map(([k, n]) => `${k} ${had[k] || 0} -> ${n}`);
    check(!added.length, `${where}: Unraid's 3 list reloads added listeners to what a reload keeps: ${added.join(', ')}`);
}

// Unraid's list request cut off once, then twice in a row with the spinner on: FV3 sends it once more, the spinner ends either way, a banner
// tells of the second failure alone until a list loads, and the list on the page stays
async function listRequestsFail(tab, v) {
    const { where, page } = v, before = v.errors.length;
    // Waited for, not read twice: a spinner caught in its 0.6 s fade reads the same both times
    const spinner = (on) => tab.waitForFunction((want) => [...document.querySelectorAll('div.spinner.fixed')].some((el) => el.getClientRects().length > 0) === want,
        on, { timeout: 5000 }).then(() => true, (e) => { if (e.name !== 'TimeoutError') throw e; return false; });
    const banners = () => tab.evaluate(() => window.fv3Test.banners);
    const was = await settled(tab, READ[page]);
    const kept = async (what) => { const got = await settled(tab, READ[page]); check(same(got, was), `${where}: ${what}, the list is ${JSON.stringify(got)}, not ${JSON.stringify(was)}`); };
    let asked = 0, cut = 1, after = 0;
    await tab.route(LIST_URL[page], async (route) => {
        if (asked++ >= cut) return route.continue();
        await new Promise((r) => setTimeout(r, after));
        return route.abort();
    });
    try {
        await reloadList(tab, page, 0);
        // Unraid's timer starts the spinner half a second after its request: a list that lands later finds it on
        await tab.waitForTimeout(600);
        check(await spinner(false), `${where}: the spinner still turns 5 s after the list was loaded at the second try`);
        check(!(await banners()).length, `${where}: a list loaded at the second try showed a banner: ${(await banners()).join(' | ')}`);
        await kept('after a list request that failed once');
        check(asked === 2, `${where}: a list request that failed once was sent ${asked} times, not 2`);
        [asked, cut, after] = [0, 2, 700];
        await tab.evaluate(() => window.loadlist());
        if (!await spinner(true)) throw new Error("Unraid's spinner did not start within 5 s of a slow list request");
        const told = await tab.waitForFunction(() => window.fv3Test.banners.length, null, { timeout: 10000 }).then(() => true, () => false);
        const says = await banners();
        check(told && says.length === 1 && says[0].startsWith('Could not load the list.'), `${where}: two failed list requests showed ${says.join(' | ') || 'no banner within 10 s'}`);
        // Long enough for a third request or a spinner started again to show
        await tab.waitForTimeout(1500);
        check(await spinner(false), `${where}: the spinner still turns 6 s after the list request failed twice`);
        check(asked === 2, `${where}: a list request that failed twice was sent ${asked} times, not 2`);
        await kept('after two failed list requests');
        cut = 0;
        await reloadList(tab, page, 1);
        await kept('after the reload that followed two failed list requests');
        const still = await settled(tab, () => [...document.querySelectorAll('.fv3-banner')].filter((el) => el.getClientRects().length).map((el) => el.textContent.trim()));
        check(!still.length, `${where}: a list that loaded left the banner of the failed ones up: ${still.join(' | ')}`);
    } finally {
        await tab.unroute(LIST_URL[page]);
        // What the cut requests and their banner log is no fault of the page
        const ours = /DockerContainers\.php|VMMachines\.php|Could not load the list/;
        v.errors.push(...v.errors.splice(before).filter((e) => !ours.test(e)));
    }
}

// Where what scrolls the list (fv3Test.scroller) stands, after it is taken to `top` when one is given ('end' for its end)
function listScroll([list, top]) {
    const scroller = window.fv3Test.scroller(list);
    if (top !== undefined) scroller.scrollTop = top === 'end' ? scroller.scrollHeight : top;
    return scroller.scrollTop;
}

// The first row in view at the top of what scrolls the list, named, and how far below that top it sits
function placeState(list) {
    const el = document.querySelector(list);
    const scroller = window.fv3Test.scroller(list);
    const page = scroller === document.scrollingElement;
    const edge = page ? 0 : scroller.getBoundingClientRect().top;
    const bottom = page ? innerHeight : scroller.getBoundingClientRect().bottom;
    const rows = [...el.children].filter((r) => r.getClientRects().length);
    const i = rows.findIndex((r) => r.getBoundingClientRect().top >= edge - 0.5 && r.getBoundingClientRect().top < bottom);
    if (i < 0) return 'no row in view';
    const outer = rows[i].querySelector('span.outer:has(.inner)');
    const named = rows[i].querySelector('.folder-appname')?.innerText.trim() || (outer && window.fv3Test.name(outer)) || rows[i].id || 'a row with no name';
    return `row ${i + 1} of ${rows.length} (${named}), ${Math.round(rows[i].getBoundingClientRect().top - edge)} px below the top`;
}

// 3 list reloads with `what` scrolled to its end: the list Unraid lands before FV3 draws its folders is shorter, and must not move it
async function placeKept(tab, where, page, what) {
    // The page's own first draw holds it too
    await released(tab, page);
    if (!check(await tab.evaluate(listScroll, [LIST[page], 'end']) > 0, `${where}: ${what} does not scroll, so the place a reload keeps was not tested`)) return;
    const was = await settled(tab, placeState, LIST[page]);
    if (!check(was !== 'no row in view', `${where}: with ${what} scrolled to its end no row of the list is in view, so the place a reload keeps was not tested`)) return;
    for (let i = 0; i < 3; i++) {
        await reloadList(tab, page, i);
        await released(tab, page);
        const now = await settled(tab, placeState, LIST[page]);
        check(now === was, `${where}: with ${what} scrolled to its end, Unraid's list reload ${i + 1} of 3 left ${now} in view, not ${was} as before`);
    }
    // A reload whose folder data is slow: the reader scrolls once Unraid's list is in, and the draw leaves them there
    let answer;
    const slow = new Promise((resolve) => { answer = resolve; });
    const info = '**/plugins/folder.view3/server/read_info.php*';
    await tab.route(info, async (route) => { await slow; await route.continue(); });
    try {
        const before = await tab.evaluate((name) => window.fv3Test.events.filter((e) => e === name).length, DRAWN[page][0]);
        await tab.evaluate(() => window.loadlist());
        await tab.waitForFunction((list) => document.querySelector(list).children.length && !document.querySelector(`${list} > tr.folder`), LIST[page], { timeout: 20000 })
            .catch(() => { throw new Error("Unraid's reloaded list did not land within 20 s"); });
        const to = await tab.evaluate(listScroll, [LIST[page], 20]);
        await tab.waitForTimeout(200);
        answer();
        await tab.waitForFunction(([name, n]) => window.fv3Test.events.filter((e) => e === name).length > n, [DRAWN[page][0], before], { timeout: 20000 })
            .catch(() => { throw new Error('FV3 did not draw the reloaded list within 20 s of its folder data'); });
        await released(tab, page);
        const at = await settled(tab, listScroll, [LIST[page]]);
        check(Math.abs(at - to) <= 1, `${where}: the reader scrolled ${what} to ${to} while FV3 waited for its folder data, and the draw moved it to ${at}`);
    } finally {
        answer();
        await tab.unroute(info);
    }
}

// The page freshly drawn, its folder opened as a user opens it
async function openFresh(tab, v) {
    await load(tab, v);
    await waitEvents(tab, DRAWN[v.page]).catch(() => { throw new Error(`FV3 did not finish drawing within 20 s (${DRAWN[v.page].join(', ')})`); });
    const [folder, opened, open] = OPEN[v.page];
    await open(tab);
    await waitEvents(tab, opened).catch(() => { throw new Error(`${folder} did not open within 20 s (${opened.join(', ')})`); });
}

// The reader's place through reloads, in a window short enough to scroll; on 7.0-7.1 also with Display Settings' fixed table
// header, where the list scrolls itself
async function reloadsKeepPlace(tab, v) {
    const { where, page } = v;
    await tab.setViewportSize({ width: v.width, height: 320 });
    await openFresh(tab, v);
    await placeKept(tab, where, page, 'the page');
    if (!older(version, '7.2')) return;
    await display({ resize: '1' }, 'the fixed table header');
    try {
        await openFresh(tab, v);
        // Unraid sizes the list to the window, and the fake's few rows fit: its resize(), run on every reload, gives a box they overflow
        const fits = await tab.evaluate((list) => {
            if (typeof window.resize !== 'function') return false;
            const unraid = window.resize;
            window.resize = () => { unraid(); $(list).height(100); };
            window.resize();
            return true;
        }, LIST[page]);
        if (!fits) throw new Error("Unraid's fixed table header is on, but the page has no resize() to size the list");
        await placeKept(tab, `${where} (fixed table header)`, page, 'the list');
    } finally {
        await display({ resize: '0' }, "Unraid's own table header back");
    }
}

// A click in a folder's menu runs that item's action alone, also when Unraid's context.js draws one random id for every item. On the page as
// drawn: see reloadsPaintFolders' call
const RUNS_ACTION = /\/(Events|VMajax|StartCommand)\.php/;
// Unraid's menu as it is, and as a later Unraid could build it: what the test puts an item before or a label around, and the items it clicks
const MENUS = [
    ['as Unraid builds it, with one id for every item', '', ['one', 'two', 'three', 'four']],
    ['with an item more', '> li:first', ['one', 'three']],
    ['with an item more in the submenu', 'ul > li:first', ['one', 'three']],
    ['with a link inside a label', '> li:first > a', ['one', 'three']],
];
// Unraid's context.js fades each menu out at a click, and hides every menu as that ends, one opened meanwhile too
const menusGone = (tab) => tab.waitForFunction(() => !$('.dropdown-context').is(':animated, :visible'), null, { timeout: 5000 });
async function menuRunsOneAction(tab, v) {
    const { where, page } = v;
    const [id, folder] = page === 'VMs' ? [LAB, 'Lab'] : [MEDIA, 'Media'];
    // The advanced preview, open from the step before, can lie over the icon
    await tab.evaluate(() => $.tooltipster.instances().forEach((tip) => tip.close()));
    await tab.waitForFunction(() => !document.querySelector('.tooltipster-base'), null, { timeout: 5000 }).catch(() => { throw new Error('the advanced preview did not close within 5 s'); });
    // The click on the icon builds the menu: every id the same, or every id its own
    const openMenu = async (oneId) => {
        await menusGone(tab);
        await tab.evaluate((oneId) => { const real = Math.random; let n = 0; Math.random = () => (oneId ? 0 : (n += 0.001) % 1); window.fv3Test.realRandom = () => { Math.random = real; }; }, oneId);
        await press(tab.locator(page === 'Dashboard' ? `#folder-id-${id}` : `[id="${id}"]`), `${folder}'s icon`);
        await tab.evaluate(() => window.fv3Test.realRandom());
    };
    const link = (text) => tab.locator('ul.dropdown-context:visible > li a', { hasText: text });
    const at = tab.url(), sent = [];
    await tab.route(RUNS_ACTION, (route) => { sent.push(route.request().url().split('/').pop()); return route.abort(); });
    try {
        const [remove, asks] = await tab.evaluate(() => [$.i18n('remove'), $.i18n('remove-folder')]);
        // A key held down goes on in what the action opens
        const hold = async (key) => {
            await link(remove).focus({ timeout: 5000 });
            for (let i = 0; i < 6; i++) { await tab.keyboard.down(key); await tab.waitForTimeout(200); }
            await tab.keyboard.up(key);
        };
        for (const [how, act] of [['clicked', () => press(link(remove), `${folder}'s menu's Remove`)], ['with Enter held on it', () => hold('Enter')], ['with Space held on it', () => hold('Space')]]) {
            await openMenu(true);
            await act();
            // Long enough for a second action to send its request, leave the page or put its own dialog up
            await tab.waitForTimeout(1500);
            const dialog = await tab.evaluate(() => { const box = document.querySelector('.sweet-alert.visible'); return box ? box.querySelector('p').innerText.trim() : 'no dialog'; });
            check(tab.url() === at && !sent.length && dialog === `${asks}: ${folder}`,
                `${where}: Remove in ${folder}'s menu, ${how}, showed "${dialog}", ${tab.url() === at ? 'stayed on the page' : `went to ${tab.url()}`} and sent ${sent.join(', ') || 'no action'}`);
            await tab.evaluate(() => swal.close());
            await tab.waitForFunction(() => !document.querySelector('.sweet-alert.visible, .sweet-overlay[style*="display: block"]'), null, { timeout: 5000 });
        }
    } finally {
        await tab.unroute(RUNS_ACTION);
    }
    // An extension puts its own items in the folder's menu
    await tab.evaluate((event) => {
        const item = (text) => ({ text, icon: 'fa-bolt', action: (e) => { e.preventDefault(); window.fv3Test.ran.push(text); } });
        const attach = context.attach;
        folderEvents.addEventListener(event, ({ detail: { opts } }) => opts.splice(0, opts.length,
            item('one'), { divider: true }, item('two'), { text: 'more', icon: 'fa-bars', subMenu: [item('three'), item('four')] }));
        context.attach = (selector, opts) => {
            attach(selector, opts);
            const el = window.fv3Test.menuPart && $(`#dropdown-${selector.slice(1)}`).find(window.fv3Test.menuPart);
            if (el) { if (el.is('a')) el.wrap('<b></b>'); else el.before('<li></li>'); }
        };
    }, page === 'VMs' ? 'vm-folder-context' : 'docker-folder-context');
    for (const [built, part, texts] of MENUS) for (const text of texts) {
        await tab.evaluate((part) => { window.fv3Test.menuPart = part; window.fv3Test.ran = []; }, part);
        await openMenu(!part);
        // The submenu shows while the pointer is on its item
        if (['three', 'four'].includes(text)) await link('more').hover({ timeout: 5000 });
        await link(text).click({ timeout: 5000 });
        const ran = await tab.evaluate(() => window.fv3Test.ran.join(' and ') || 'nothing');
        check(ran === text, `${where}: in ${folder}'s menu ${built}, a click on "${text}" ran ${ran}`);
    }
}

// The same menu, with the extension's items (one, a divider, two, more > three and four) in it, without a pointer
async function menuFromKeyboard(tab, v) {
    const { where, page } = v;
    const [id, folder] = page === 'VMs' ? [LAB, 'Lab'] : [MEDIA, 'Media'];
    const icon = tab.locator(page === 'Dashboard' ? `#folder-id-${id}` : `[id="${id}"]`);
    // The item with the focus, or the folder's name for its icon; then the lists on screen
    const now = () => tab.evaluate(() => {
        const el = document.activeElement, open = [...document.querySelectorAll('ul.dropdown-context, ul.dropdown-context ul')].filter((ul) => ul.getClientRects().length).length;
        return `${el.closest('.dropdown-context') ? el.innerText.trim() : el.getAttribute('aria-label') || el.tagName} ${open}`;
    });
    await tab.evaluate(() => { window.fv3Test.menuPart = ''; window.fv3Test.ran = []; });
    // A pointer on an item opens its submenu
    await tab.mouse.move(0, 0);
    await menusGone(tab);
    await icon.focus({ timeout: 5000 });
    for (const [what, keys, ran] of [
        ['the arrows, Home and End', [['Enter', 'one 1'], ['ArrowDown', 'two 1'], ['ArrowDown', 'more 1'], ['ArrowDown', 'one 1'], ['ArrowUp', 'more 1'], ['Home', 'one 1'], ['End', 'more 1']], ''],
        ['the submenu', [['ArrowRight', 'three 2'], ['ArrowDown', 'four 2'], ['ArrowLeft', 'more 1'], ['Enter', 'three 2'], ['Escape', 'more 1'], ['Escape', `${folder} 0`]], ''],
        ['Enter on an item', [['Space', 'one 1'], ['Enter', `${folder} 0`]], 'one'],
        ['Space on an item of the submenu', [['Enter', 'one 1'], ['End', 'more 1'], ['Space', 'three 2'], ['End', 'four 2'], ['Space', `${folder} 0`]], 'four'],
        ['Ctrl held: no menu opened, no item left', [['Control+Enter', `${folder} 0`], ['Enter', 'one 1'], ['Control+ArrowDown', 'one 1'], ['Escape', `${folder} 0`]], ''],
    ]) {
        const wrong = [];
        for (const [key, want] of keys) {
            await tab.keyboard.press(key);
            // An action closes the menu in 100 ms
            if (want.endsWith(' 0')) await tab.waitForTimeout(300);
            const got = await now();
            if (got !== want) wrong.push(`${key} went to ${got}, not ${want}`);
        }
        const did = await tab.evaluate(() => window.fv3Test.ran.splice(0).join(' and '));
        check(!wrong.length && did === ran, `${where}: ${folder}'s menu from the keyboard, ${what} (the focus, then the lists on screen): ${wrong.join('; ')}; it ran ${did || 'nothing'}, not ${ran || 'nothing'}`);
    }
    // Down twice with no up between is a key held down
    for (let i = 0; i < 3; i++) await tab.keyboard.down('Enter');
    await tab.keyboard.up('Enter');
    const held = [await now(), await tab.evaluate(() => window.fv3Test.ran.join())];
    check(same(held, ['one 1', '']), `${where}: Enter held on ${folder}'s icon left the focus at ${held[0]} and ran ${held[1] || 'nothing'}`);
    await tab.keyboard.press('Tab');
    const [after, inMenu] = [await now(), await icon.evaluate((el) => el === document.activeElement || !!document.activeElement.closest('.dropdown-context'))];
    check(after.endsWith(' 0') && !inMenu, `${where}: Tab in ${folder}'s menu went to ${after}`);
}

async function reads(tab, roots, what) {
    const faint = await settled(tab, (roots) => window.fv3Test.faint(roots), roots);
    check(!faint.length, `${what}: text with a contrast below 3: ${faint.slice(0, 6).join(', ')}${faint.length > 6 ? ` and ${faint.length - 6} more` : ''}`);
}

async function lightReads(tab, v) {
    // With a member that does not exist now, for its tag
    await tab.route('**/server/read.php*', async (route) => {
        const real = await route.fetch(), folders = await real.json();
        folders[MEDIA].containers.push('gone');
        await route.fulfill({ response: real, json: folders });
    });
    await load(tab, { ...v, page: `${EDITOR.Docker}&id=${MEDIA}` });
    const add = tab.locator('a.custom-action');
    await add.waitFor({ state: 'attached', timeout: 20000 });
    await tab.evaluate(() => document.querySelectorAll('details').forEach((d) => { d.open = true; }));
    await tab.locator('.fv3-absent-tag').waitFor({ timeout: 5000 });
    await reads(tab, 'div.canvas', `${v.where}: the folder editor`);
    await tab.unroute('**/server/read.php*');
    await press(add, 'Add a custom action');
    const name = tab.locator('.ui-dialog [name="action_name"]');
    await name.fill('Restart');
    await tab.locator('.ui-dialog-buttonpane button').first().hover();
    await reads(tab, '.ui-dialog', `${v.where}: the custom action dialog, the mouse on Add`);
    await press(tab.locator('.ui-dialog button.ui-multiselect').first(), "the custom action's Containers");
    // Off the list: Unraid colours the row under the mouse
    await tab.mouse.move(5, 5);
    if (!await tab.locator('.ui-multiselect-menu label').count()) throw new Error("the custom action's Containers list is empty");
    await reads(tab, '.ui-dialog, .ui-multiselect-menu', `${v.where}: the custom action dialog`);
    // Two installed themes, one in use and one with an update
    const theme = (name, enabled) => ({ name, entry: name, isDir: true, enabled, files: ['a.css'], source: { repo: `some/${name}` } });
    await tab.route('**/list_themes.php*', (route) => route.fulfill({ headers: { 'X-FV3-Answer': '1' }, json: [theme('demo', true), theme('other', false)] }));
    await tab.evaluate(() => localStorage.setItem('fv3_theme_update_cache', JSON.stringify({ demo: 'current', other: 'update' })));
    await load(tab, { ...v, page: 'Settings/FolderView3' });
    await tab.locator('.fv3-page-tab').first().waitFor({ timeout: 20000 });
    for (const at of await tab.locator('.fv3-page-tab').all()) {
        await press(at, 'a settings tab');
        await tab.evaluate(() => document.querySelectorAll('details').forEach((d) => { d.open = true; }));
        await tab.locator('.fv3-page-tab:not(.fv3-page-tab-active)').first().hover();
        await reads(tab, '.fv3-page-tabs, .fv3-page-panel', `${v.where}: the settings page's ${(await at.innerText()).trim()}, the mouse on another tab`);
    }
    // The CSS tool is the last tab
    await press(tab.locator('.fv3-tier-btn[data-tier="customize"]'), "the CSS tool's Customize");
    await tab.locator('.fv3-subtab').last().hover();
    await reads(tab, '.fv3-page-panel', `${v.where}: the CSS tool's Customize, the mouse on a scope's tab`);
    // A theme import up to its question. No request leaves the page
    await tab.route('https://api.github.com/**', (route) => route.fulfill({ json: [{ type: 'file', name: 'a.css' }] }));
    await tab.route('**/import_theme.php*', (route) => route.fulfill({ headers: { 'X-FV3-Answer': '1' }, json: { name: 'demo', entry: 'demo', files: ['a.css'], warnings: [{ type: 'url(', url: 'https://example.invalid/a.png', file: 'a.css' }] } }));
    await press(tab.locator('.fv3-tier-btn[data-tier="themes"]'), "the CSS tool's Themes");
    await tab.locator('.fv3-update-available').waitFor({ timeout: 5000 });
    await reads(tab, '.fv3-page-panel', `${v.where}: the CSS tool's Themes`);
    await tab.fill('#fv3-theme-repo', 'some/demo');
    await press(tab.locator('#fv3-theme-import-btn'), 'Import from GitHub');
    await tab.locator('.sweet-alert.visible .fv3-log-warning').waitFor({ timeout: 5000 });
    await reads(tab, '.sweet-alert', `${v.where}: a theme import's log`);
}

// The folder editor's regex error, on its own line under the Regex field and lined up with it: beside it, it squeezes the field
async function regexErrorUnderField(tab, v) {
    const { where, page } = v;
    await load(tab, { ...v, page: EDITOR[page] });
    const field = tab.locator('input[name="regex"]');
    await field.waitFor({ timeout: 20000 }).catch(() => { throw new Error("the folder editor's Regex field did not show within 20 s"); });
    await field.fill('([');
    const got = await settled(tab, () => {
        const f = document.querySelector('input[name="regex"]').getBoundingClientRect();
        const warning = document.getElementById('fv3-regex-warning');
        const w = warning.getBoundingClientRect();
        const at = (r) => `${Math.round(r.left)},${Math.round(r.top)} to ${Math.round(r.right)},${Math.round(r.bottom)}`;
        return { seen: window.fv3Test.seen(warning), under: w.top >= f.bottom - 1 && Math.abs(w.left - f.left) <= 1, field: at(f), error: at(w) };
    });
    check(got.seen && got.under, `${where}: the folder editor's regex error is ${got.seen ? `at ${got.error}` : 'not seen'}, not on its own line under the Regex field (${got.field})`);
}

// The popup's markup is indented HTML: with each blank text node set to one space nothing may move, as it does where Unraid's
// tooltip box keeps line breaks (7.4's .tooltipster-content white-space: pre-line) and FV3 does not reset it
function popupState(name) {
    const base = [...document.querySelectorAll('.tooltipster-base')].find((b) => b.getClientRects().length && b.querySelector('.preview-outbox'));
    if (!base) return { error: 'no advanced preview open' };
    const box = base.querySelector('.preview-outbox');
    const elements = [box, ...box.querySelectorAll('*')];
    const boxes = () => elements.map((e) => { const r = e.getBoundingClientRect(); return [r.top, r.left, r.width, r.height].map(Math.round).join(','); });
    const before = boxes();
    const blanks = [];
    const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    for (let node; (node = walker.nextNode());) if (node.data.trim() === '' && node.data !== ' ') blanks.push([node, node.data]);
    blanks.forEach(([node]) => { node.data = ' '; });
    const after = boxes();
    blanks.forEach(([node, data]) => { node.data = data; });
    const moved = elements.filter((e, i) => before[i] !== after[i]);
    // Within the window's width, and nowhere the page cannot scroll to: a clicked popup stays open and in place while the page scrolls
    const r = base.getBoundingClientRect(), top = r.top + scrollY, bottom = r.bottom + scrollY, page = document.documentElement.scrollHeight;
    const fits = r.left >= 0 && r.right <= innerWidth + 1 && top >= 0 && bottom <= page + 1;
    return {
        seen: window.fv3Test.seen(box),
        named: box.innerText.includes(name),
        blanks: blanks.length,
        moved: moved.length ? `${moved.length} elements, first ${moved.slice(0, 3).map((e) => `${e.tagName.toLowerCase()}.${[...e.classList].join('.')}`).join(', ')}` : '',
        inside: fits ? '' : `left ${Math.round(r.left)}, right ${Math.round(r.right)} of the window's ${innerWidth}; top ${Math.round(top)}, bottom ${Math.round(bottom)} of the page's ${page}`,
    };
}

// app-a's icon address (fixtures/docker.json) has no picture: a place that draws it by that address ends on the copy Unraid saved
const SAVED_ICON = '/state/plugins/dynamix.docker.manager/images/app-a-icon.png';
async function showsSavedIcon(tab, selector, where) {
    await tab.waitForFunction(([sel, src]) => { const img = document.querySelector(sel); return img?.getAttribute('src') === src && img.complete && img.naturalWidth > 0; }, [selector, SAVED_ICON], { timeout: 10000 }).catch(() => {});
    const got = await settled(tab, (sel) => { const img = document.querySelector(sel); return img ? [img.getAttribute('src'), img.complete && img.naturalWidth > 0] : ['no picture', false]; }, selector);
    check(got[0] === SAVED_ICON && got[1], `${where}: app-a is drawn with ${got[0]}${got[1] ? '' : ', which does not load'}, not with the copy Unraid saved of its icon`);
}

async function openPreview(tab, page) {
    await press(tab.locator(PREVIEW[page]).first(), `${PREVIEWED}'s preview icon`);
    // A locator, not waitForSelector: its element handle would keep the popup's folder row in memory (reloadsKeepNothing)
    await tab.locator('.tooltipster-base .preview-outbox').first().waitFor({ state: 'visible', timeout: 10000 })
        .catch(() => { throw new Error('the advanced preview did not open within 10 s'); });
}

// In a window taller than the page: a click in the popup, or a drag between its text and the blank space below the page, keeps it open;
// a click in that space closes it. In a tab of its own, as nameRoom's: nothing may leave the Dashboard
async function previewShutsBelowPage(drawn, v) {
    const tab = watched(await drawn.context().newPage(), v);
    await tab.setViewportSize({ width: SIZES[0][0], height: SIZES[0][1] });
    await openFresh(tab, v);
    // Not <body>'s own box: 7.0 and 7.1 place the list outside it
    const end = await settled(tab, () => document.documentElement.scrollHeight);
    // Room for the popup, which can reach below the page's end too
    await tab.setViewportSize({ width: SIZES[0][0], height: end + 700 });
    await openPreview(tab, v.page);
    if (v.page === 'Docker') {
        await press(tab.locator('.tooltipster-base .tabs-env'), "the popup's Variables tab");
        await tab.locator('.tooltipster-base .info-env a').first().waitFor({ timeout: 5000 });
    }
    await reads(tab, '.tooltipster-base .preview-outbox', `${v.where}: the advanced preview`);
    const popups = () => tab.locator('.tooltipster-base .preview-outbox').count();
    await tab.locator('.tooltipster-base .preview-name').first().click({ timeout: 5000 });
    // Tooltipster fades a closed popup out for 350 ms
    await tab.waitForTimeout(1000);
    check(await popups() === 1, `${v.where}: a click in the advanced preview closed it`);
    const [x, y, blank] = await settled(tab, (end) => {
        const at = [innerWidth / 2, Math.max(end, document.querySelector('.tooltipster-base').getBoundingClientRect().bottom) + 60];
        return [...at, document.elementFromPoint(...at) === document.documentElement];
    }, end);
    if (!blank) throw new Error(`no blank space below the page at ${Math.round(x)},${Math.round(y)} to click`);
    const text = await tab.locator('.tooltipster-base .preview-actual-name .appname').first().boundingBox();
    const inside = [text.x + 2, text.y + text.height / 2];
    for (const [from, to, what] of [[inside, [x, y], 'from the advanced preview let go below the page'], [[x, y], inside, 'from below the page let go in the advanced preview']]) {
        // A press on text still selected would drag that text, and send no click
        await tab.evaluate(() => getSelection().removeAllRanges());
        await tab.mouse.move(...from);
        await tab.mouse.down();
        await tab.mouse.move(...to, { steps: 5 });
        await tab.mouse.up();
        await tab.waitForTimeout(1000);
        if (!check(await popups() === 1, `${v.where}: a drag ${what} closed it`)) return;
    }
    await tab.mouse.click(x, y);
    await tab.waitForTimeout(1000);
    check(await popups() === 0, `${v.where}: the advanced preview stays open on a click in the blank space below the page`);
}

// Unraid's own Remove on a container and on a stopped VM, each put in its folder by hand: once it is gone, its folder no longer has it
const REMOVE = {
    Docker: { ids: { 'app-a': 'alpine:3.20' }, name: 'app-a', row: '#docker_list tr', named: '.appname', item: 'Remove', left: [] },
    VMs: { ids: { 'Debian 12': '803bd917-84b0-490f-ba3c-5e21b4cd6f07', 'Windows 11': '9fd1c657-7f2b-41b4-9ff3-5b42706315d5' }, name: 'Windows 11', row: '#kvm_list tr', named: '.inner', item: 'Remove VM', left: ['Debian 12'] },
};
async function removeSteps(tab, v) {
    const { ids, name, row, named, item, left } = REMOVE[v.page];
    const before = await savedFolder(v, v.page);
    if (!before) return;
    await before.save({ ...before.kept, containers: Object.keys(ids), [v.page === 'VMs' ? 'containerIds' : 'containerImages']: ids }, `${name} in its folder`);
    await openFresh(tab, v);
    const own = tab.locator(row, { has: tab.locator(named, { hasText: new RegExp(`^${name}`) }) });
    await press(own.locator('span.outer > span.hand').last(), `${name}'s icon`);
    await press(tab.locator('ul.dropdown-context:visible > li > a', { hasText: new RegExp(`^\\s*${item}\\s*$`) }), `${name}'s menu's ${item}`);
    // The container alone: the stand-in for Docker deletes no images
    if (v.page === 'Docker') await tab.locator('#removeimagechk').uncheck({ timeout: 10000 });
    const told = tab.waitForResponse('**/server/remove_member.php*', { timeout: 10000 }).catch(() => null);
    await press(tab.locator('.sweet-alert.visible button.confirm'), "the button that confirms Unraid's Remove");
    check(await told, `${v.where}: Unraid's ${item} on ${name} ended, and FV3's server was not told within 10 s`);
    check(await own.first().waitFor({ state: 'detached', timeout: 20000 }).then(() => true, () => false), `${v.where}: ${name} is still in the list 20 s after Unraid's ${item}`);
    const has = (await savedFolder(v, v.page))?.kept.containers;
    check(same(has, left), `${v.where}: after Unraid's ${item} on ${name}, its folder has ${JSON.stringify(has)}, not ${JSON.stringify(left)}`);
    v.drew = true;
}

// A folder's autostart switch and its members' as drawn: each knob's centre from its track's in px (Unraid's switch puts it at an end)
function autostartState([id, members]) {
    const { seen } = window.fv3Test;
    const input = document.getElementById(`folder-${id}-auto`);
    const cell = input?.closest('td');
    if (!cell?.querySelector('.switch-button-button')) return { error: 'the folder has no autostart switch' };
    const box = (el) => el.getBoundingClientRect();
    const knob = (td) => {
        const k = box(td.querySelector('.switch-button-button')), t = box(td.querySelector('.switch-button-background'));
        return Math.round((k.left + k.right - t.left - t.right) / 2);
    };
    const track = box(cell.querySelector('.switch-button-background'));
    const labels = [...cell.querySelectorAll('.switch-button-label')].filter(seen);
    return {
        folder: { on: input.checked, mixed: cell.classList.contains('fv3-autostart-mixed'), knob: knob(cell) },
        label: labels.map((l) => l.textContent.trim()).join(' + '),
        beside: labels.every((l) => box(l).top < track.bottom && box(l).bottom > track.top),
        members: Object.fromEntries(members.map((m) => {
            const sw = document.querySelector(`input.autostart[container="${m}"]`);
            return [m, sw ? { on: sw.checked, knob: knob(sw.closest('td')) } : 'no switch'];
        })),
    };
}

// A page whose script never yields stalls page.evaluate, which has no timeout: past this the view fails, not the step's time limit
const VIEW_LIMIT = 90000;

// A page whose errors and failed requests fail its view, but for the excused
function watched(tab, { page, errors }) {
    tab.on('pageerror', (e) => errors.push(`page error: ${e.message}`));
    tab.on('console', (m) => { if (m.type() === 'error' && !excused(m, page)) errors.push(`console error: ${m.text()} (${m.location()?.url || 'no source'})`); });
    tab.on('response', (r) => { if (r.status() >= 400 && !absent(r.url())) errors.push(`${r.status()} for ${r.url()}`); });
    // Requests in flight: a navigation (load) excuses only those it cuts off, the left page's, also when sent while it is being left
    tab.inflight = new Set();
    tab.on('request', (r) => { tab.inflight.add(r); if (tab.leaving) tab.left.add(r); });
    tab.on('framenavigated', (f) => { if (f === tab.mainFrame()) tab.leaving = false; });
    tab.on('requestfinished', (r) => tab.inflight.delete(r));
    tab.on('requestfailed', (r) => {
        tab.inflight.delete(r);
        const cut = tab.left?.has(r) && /^(NS_BINDING_ABORTED|net::ERR_ABORTED)$/.test(r.failure()?.errorText || '');
        if (!absent(r.url()) && !cut) errors.push(`request failed: ${r.url()} ${r.failure()?.errorText}`);
    });
    return tab;
}

// One page in one browser, theme and width, through one pass's steps; false when it ended before the page drew
async function view(browser, kind, theme, [width, height], page, steps) {
    const v = { where: `${kind} ${theme} ${width}px ${page}`, file: `${shots}/${kind}/${theme}-${width}-${page}${ALONE ? '-unraid-alone' : ''}`, kind, theme, width, page, drew: false, errors: [] };
    const { where, file, errors } = v;
    let context, tab, timer;
    try {
        // 12 h from UTC on the side where the date differs, so a UTC date in a file's name shows
        const timezoneId = new Date().getUTCHours() < 12 ? 'Etc/GMT+12' : 'Etc/GMT-12';
        context = await browser.newContext({ viewport: { width, height }, timezoneId });
        await context.addInitScript(testHelpers);
        tab = watched(await context.newPage(), v);
        await Promise.race([steps(tab, v), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`the view took over ${VIEW_LIMIT / 1000} s`)), VIEW_LIMIT); })]);
    } catch (e) {
        check(false, `${where}: ${e.message.split('\n')[0]}`);
        await tab?.screenshot({ path: `${file}-failed.png`, fullPage: true, timeout: 10000 }).catch(() => {});
    } finally {
        clearTimeout(timer);
    }
    // Unraid alone must run clean too: an error there is Unraid's or the fake's, and its readings would not hold
    check(!errors.length, `${where}:\n    ${[...new Set(errors)].join('\n    ')}`);
    await context?.close().catch(() => {});
    return v.drew;
}

// Before the page is left: the browsers report the requests that cuts off as failed (Unraid's 6 s Report.php post, an answer never read)
function leaves(tab) {
    tab.left = new Set(tab.inflight);
    tab.leaving = true;
}

// The page as the theme's stylesheet draws it, or the view fails
async function load(tab, { where, page, theme }) {
    leaves(tab);
    const loaded = await tab.goto(`${base}/${page}`);
    if (loaded?.status() !== 200) throw new Error(`/${page} answered ${loaded?.status()}`);
    check(await tab.evaluate((t) => [...document.querySelectorAll('link[rel=stylesheet]')]
        .some((l) => new RegExp(`/webGui/styles/(?:themes/|default-)${t}\\.css`).test(l.getAttribute('href'))), theme), `${where}: the ${theme} theme's stylesheet is not on the page`);
}

// Unraid alone: its list drawn, the widths FV3's pass compares with, and which of FV3's hooks it lacks
const measured = {}, lacking = new Map();
// The setup's requests, for a setting a view changes: they outlive a view whose time ran out
let admin;
// Unraid's Display Settings, as its page saves them
const display = (settings, what) => post(admin, '/update.php', { '#file': 'dynamix/dynamix.cfg', '#section': 'display', ...settings, csrf_token: fakeToken }, what);
async function aloneSteps(tab, v) {
    await load(tab, v);
    // An FV3 page hook left in place would compare FV3 with itself
    const fv3 = await tab.$('script[src*="/plugins/folder.view3/"], link[href*="/plugins/folder.view3/"]');
    if (!check(!fv3, `${v.where}: FV3 is on the page, so this is not Unraid alone and nothing was read`)) return;
    v.drew = await tab.waitForSelector(LISTED[v.page], { timeout: 20000 }).then(() => true, () => false);
    if (!check(v.drew, `${v.where}: Unraid alone drew no ${LISTED[v.page]} within 20 s, so its hooks and widths were not read`)) return;
    measured[v.where] = await settled(tab, widths);
    if (LIST[v.page]) measured[v.where].switchOff = (await settled(tab, headerRows, LIST[v.page])).off;
    const hooks = forView(v.page, version);
    for (const i of await settled(tab, missingHooks, hooks)) lacking.set(hooks[i], [...(lacking.get(hooks[i]) || []), v.where]);
    if (!scrollView(v)) return;
    measured[v.where].fixedScroll = await fixedScroll(tab, v, () => tab.waitForSelector(LISTED[v.page], { timeout: 20000 }));
    measured[v.where].fixedOver = (await settled(tab, widths)).over;
}

// How far the page scrolls with the listing height fixed, px: Unraid sizes the list so that the rest of the page fits the window
async function fixedScroll(tab, v, drawn) {
    let scroll;
    await underFixedHeight(v, async (fixed) => {
        await tab.setViewportSize({ width: SIZES[0][0], height: SIZES[0][1] });
        await load(tab, fixed);
        await drawn();
        // Unraid slides the buttons under the list in, from the same callback that fills it
        await tab.waitForFunction(() => !$(':animated').length, null, { timeout: 10000 });
        const [boxed, px] = await settled(tab, (list) => [document.querySelector(list).classList.contains('fixed'), document.scrollingElement.scrollHeight - window.innerHeight], LIST[v.page]);
        check(boxed, `${fixed.where}: Unraid did not give the list a fixed height, so the page's scroll says nothing`);
        scroll = px;
    });
    return scroll;
}

// Unraid 7.2+ puts a warning icon after a VM's name on its Dashboard tile when the VM's PCI devices changed: Windows 11 gets one,
// as DashboardApps.php prints it
const WARNED = "<span class='inner'>Windows 11";
const PCI_WARNING = '<i class="fa fa-warning fa-fw orange-text" title="PCI Changed\nStart disabled"></i>';
async function warnVm(tab, where) {
    await tab.route(LIST_URL.Dashboard, async (route) => {
        const answer = await route.fetch();
        const body = await answer.text();
        check(body.includes(`${WARNED}<br>`), `${where}: Unraid's Dashboard list has no ${WARNED}<br> to put a PCI warning in`);
        await route.fulfill({ response: answer, body: body.replace(`${WARNED}<br>`, `${WARNED}${PCI_WARNING}<br>`) });
    });
}
// Longer than any Dashboard tile has room for, short enough for a one-per-row accordion tile at the widest width; spaces and
// hyphens are where a browser would wrap it
const LONG_NAME = 'a name-far longer-than any dashboard-tile has room-to show in-full';

// FV3's pass: drawn in the saved order, folders opened as a user opens them, the layout rules, the advanced preview, no banners
async function fv3Steps(tab, v) {
    const { where, file, page } = v;
    const warned = page === 'Dashboard' && !older(version, '7.2');
    if (warned) await warnVm(tab, where);
    await load(tab, v);
    await waitEvents(tab, DRAWN[page]).catch(() => { throw new Error(`FV3 did not finish drawing within 20 s (${DRAWN[page].join(', ')})`); });
    v.drew = true;
    if (page === 'Dashboard') {
        const want = LAYOUTS[THEMES.indexOf(v.theme)];
        const drawn = await tab.evaluate(() => ['docker_view', 'vm_view'].map((t) => [...(document.querySelector(`tbody#${t} > tr.updated > td`)?.classList || [])]
            .find((c) => c.startsWith('fv3-layout-'))?.slice('fv3-layout-'.length) || 'no layout'));
        check(same(drawn, want), `${where}: the Docker and VM cards are drawn in ${drawn.join(' and ')}, not ${want.join(' and ')}`);
    }
    let got = await settled(tab, READ[page]);
    check(same(got, WANT[page].shut), `${where}: drawn as ${JSON.stringify(got)}, not ${JSON.stringify(WANT[page].shut)}`);
    const [folder, opened, open] = OPEN[page];
    await open(tab);
    await waitEvents(tab, opened).catch(() => { throw new Error(`${folder} did not open within 20 s (${opened.join(', ')})`); });
    got = await settled(tab, READ[page]);
    check(same(got, WANT[page].open), `${where}: with ${folder} open, drawn as ${JSON.stringify(got)}, not ${JSON.stringify(WANT[page].open)}`);
    // An icon still loading would read as broken: each gets 10 s to load or fail, then layoutState tells the two apart
    await tab.waitForFunction(() => [...document.querySelectorAll('img.folder-img, img.fv3-folder-icon')].every((i) => i.complete), null, { timeout: 10000 }).catch(() => {});
    const layout = await settled(tab, layoutState, page);
    if (layout.error) throw new Error(layout.error);
    for (const problem of Object.values(layout.rules)) check(!problem, `${where}: ${problem}`);
    if (page === 'Dashboard') {
        if (warned) check(await tab.locator('tbody#vm_view i.fa-warning').count() === 1, `${where}: Windows 11's PCI warning is not on the page`);
        const hover = await settled(tab, namesOnHover);
        check(!hover, `${where}: ${hover}`);
        const fit = await settled(tab, namesFit, LONG_NAME);
        check(!fit, `${where}: each tile's name made ${LONG_NAME.length} characters long: ${fit}`);
        const outline = await tab.evaluate(insetOutlinesFit, LONG_NAME);
        check(!outline, `${where}: each tile's name made ${LONG_NAME.length} characters long: ${outline}`);
        const covered = await tab.evaluate(bannerCovered);
        check(!covered, `${where}: a banner: ${covered}`);
    }
    if (page === 'Docker') { const rows = await settled(tab, dockerRowColours, !older(version, '7.1')); check(!rows, `${where}: ${rows}`); }
    // Where Unraid alone scrolls too: no further than it, but for the columns FV3 sizes for its own text, each column rounded up to a whole
    // px, and a scrollbar the page gained
    const now = await tab.evaluate(widths), was = measured[where];
    const wider = was?.over > 1 ? now.own.reduce((px, w, i) => px + Math.max(w - was.own[i], 0), now.columns + was.seen - now.seen) : 0;
    if (was) check(now.over <= was.over + 1 + wider, `${where}: FV3 adds sideways scrolling Unraid alone does not have: ${now.sizes} (Unraid alone ${was.sizes})`);
    else if (Object.keys(measured).length) check(false, `${where}: widths not compared, the Unraid-alone pass did not measure this view`);
    if (page === 'Docker') {
        const [gap, pair] = await settled(tab, labelGap);
        check(gap >= LABEL_GAP, `${where}: the headers ${pair} are ${gap} px apart, not ${LABEL_GAP} or more`);
        // Squeezed columns that still scroll gain nothing: a list too wide for the window keeps Unraid's own width
        if (was && now.over > 1) check(now.over >= was.over - 1, `${where}: Docker's columns are squeezed although the list still scrolls: ${now.sizes} (Unraid alone ${was.sizes})`);
    }
    if (LIST[page]) {
        const { crowded, off } = await settled(tab, headerRows, LIST[page]);
        check(!crowded, `${where}: the incognito button ${crowded}`);
        if (was) check(off === null || was.switchOff === null ? off === was.switchOff : Math.abs(off - was.switchOff) <= 1, `${where}: Unraid's view switch is ${off} px below the title bar's middle, with Unraid alone ${was.switchOff} px`);
    }
    if (page === 'Docker') await mixedAutostart(tab, where);
    await tab.screenshot({ path: `${file}.png`, fullPage: true });
    if (PREVIEW[page]) {
        await openPreview(tab, page);
        // The popup fades in and draws its graph after it opens
        const popup = await settled(tab, popupState, PREVIEWED);
        if (popup.error) throw new Error(popup.error);
        // Playwright's visible ignores opacity: a popup tooltipster leaves transparent opens to nothing
        if (!popup.seen) throw new Error('the advanced preview opened but cannot be seen');
        check(popup.named, `${where}: the advanced preview is not ${PREVIEWED}'s`);
        await showsSavedIcon(tab, '.tooltipster-base .preview-img img', `${where}: the advanced preview`);
        check(!popup.moved, `${where}: the advanced preview draws its markup's line breaks: ${popup.moved} moved when ${popup.blanks} blank text nodes became one space`);
        check(!popup.inside, `${where}: the advanced preview is out of reach: ${popup.inside}`);
        await tab.screenshot({ path: `${file}-preview.png` });
    }
    const banners = await tab.evaluate(() => window.fv3Test.banners);
    check(!banners.length, `${where}: FV3 showed a banner: ${banners.join(' | ')}`);
    // On the page as drawn: leaving 7.4.1's Dashboard runs Unraid's beforeunload, which throws without the API (DashStats.page)
    if (flashView(v)) await reloadsPaintFolders(tab, v);
    if (menuView(v)) {
        await menuRunsOneAction(tab, v);
        await menuFromKeyboard(tab, v);
    }
    if (memoryView(v)) await reloadsKeepNothing(tab, v);
    if (placeView(v)) await reloadsKeepPlace(tab, v);
    if (editorView(v)) await regexErrorUnderField(tab, v);
    if (headerView(v)) await columnsHoldText(tab, v);
    if (headerView(v)) await widthsAfterNarrowing(tab, v);
    if (headerView(v)) await widthsHold(tab, v);
    if (headerView(v)) await debugTells(tab, v);
    if (fixedView(v)) await underFixedHeight(v, async (fixed) => { await widthsHold(tab, fixed); await debugTells(tab, fixed); });
    if (headerView(v) && HEADER_VIEWS[v.theme] === 'advanced') await statsTight(tab, v);
    if (stripesView(v)) await vmDetailStripes(tab, v);
    if (vmHeaderView(v)) await vmWidthsHold(tab, v);
    if (vmHeaderView(v)) await debugTells(tab, v);
    if (vmFixedView(v)) await underFixedHeight(v, async (fixed) => { await vmWidthsHold(tab, fixed); await debugTells(tab, fixed); });
    if (scrollView(v) && was) {
        const px = await fixedScroll(tab, v, () => waitEvents(tab, DRAWN[page]).then(() => tab.waitForSelector('#fv3-incognito-btn', { timeout: 20000 })));
        check(px <= was.fixedScroll + 1, `${where} (listing height fixed): the page scrolls ${px} px, with Unraid alone ${was.fixedScroll} px`);
        const { over, seen } = await settled(tab, widths);
        // Unraid's fixed height wraps the values of a list too wide for the window: FV3 keeps them on one line, as at the automatic height,
        // and the list's own scrollbar, and one the page gains, add their width
        const bar = await tab.evaluate((list) => { const el = document.querySelector(list); return el.offsetWidth - el.clientWidth; }, LIST[page]);
        check(over <= Math.max(was.fixedOver, now.over + bar + Math.max(now.seen - seen, 0)) + 1, `${where} (listing height fixed): the page scrolls ${over} px sideways, with Unraid alone ${was.fixedOver} px and at the automatic height ${now.over} px`);
        const overlaps = await tab.evaluate(bannerOverlaps, LIST[page]);
        check(!overlaps, `${where} (listing height fixed): a banner above the list: ${overlaps}`);
    }
    if (longNamesView(v)) await longNames(tab, v);
    if (debugTilesView(v)) await debugTellsTiles(tab, v);
    if (belowView(v)) await previewShutsBelowPage(tab, v);
    if (lightView(v)) await lightReads(tab, v);
    if (previewView(v)) await exportsSave(tab, v);
    if (toggleView(v)) await toggleStyles(tab, v);
    if (toggleView(v)) await arrowColours(tab, v);
    if (nameRoomView(v)) await nameRoom(tab, v);
    if (previewView(v)) await previewsFitAtOnce(tab, v);
    if (fieldsView(v)) {
        await tab.setViewportSize({ width: SIZES[0][0], height: SIZES[0][1] });
        await formFields.editor(tab, v, EDITOR[page], FIELDS[page]);
        if (page === 'Docker') await formFields.settings(tab, v, withCssTool);
    }
    if (settingsNamesView(v)) await formFields.settingsNames(tab, v, SIZES);
    if (fingersView(v)) await formFields.fingers(tab, v, EDITOR[page]);
    if (dragView(v)) await listRequestsFail(tab, v);
    if (dragView(v)) await foldersDrag(tab, v);
}

// Unraid's 26 px between two header labels is one cell's 20 px right padding and the next one's 6 px left: FV3 leaves a quarter of the first
const LABEL_GAP = 11;

// Docker in one list view, Media shut and then open, the window 1000 to 1600 px wide: no label or value runs past its column, and the
// columns keep their widths where the display is scaled
async function columnsHoldText(tab, v) {
    const mode = HEADER_VIEWS[v.theme];
    await tab.context().addCookies([{ name: 'docker_listview_mode', value: mode, url: base }]);
    await load(tab, v);
    await waitEvents(tab, DRAWN.Docker).catch(() => { throw new Error(`FV3 did not finish drawing within 20 s (${DRAWN.Docker.join(', ')})`); });
    const [folder, opened, open] = OPEN.Docker;
    for (const state of ['shut', 'open']) {
        if (state === 'open') {
            await open(tab);
            await waitEvents(tab, opened).catch(() => { throw new Error(`${folder} did not open within 20 s (${opened.join(', ')})`); });
        }
        for (let width = 1000; width <= 1600; width += 40) {
            const runs = await tab.evaluate(() => window.fv3GetWidthState().runs);
            await tab.setViewportSize({ width, height: SIZES[0][1] });
            // A window resize sizes the columns again 150 ms later (fv3ScheduleWidthFix)
            await tab.waitForFunction((n) => window.fv3GetWidthState().runs > n, runs, { timeout: 5000 })
                .catch(() => { throw new Error(`FV3 did not size Docker's columns again within 5 s of the window becoming ${width} px wide`); });
            const past = await settled(tab, columnOverruns);
            check(!past, `${v.where}: in ${mode} view with ${folder} ${state} and the window ${width} px wide, ${past}`);
            const scaled = await tab.evaluate(scaledColumns, '#docker_containers');
            check(!scaled, `${v.where}: in ${mode} view with ${folder} ${state} and the window ${width} px wide, ${scaled}`);
            const [gap, pair] = await settled(tab, labelGap);
            check(gap >= LABEL_GAP, `${v.where}: in ${mode} view with ${folder} ${state} and the window ${width} px wide, the headers ${pair} are ${gap} px apart, not ${LABEL_GAP} or more`);
        }
    }
}

// Containers shown outside a folder on the Docker page
// Every entry saved into one folder (everyEntryInAFolder), the folders shut: the list as each page draws it. A folder lists its
// hand-picked members before its label's (docker.js createFolder)
const FILLED = { Docker: [`${SPARE} []`, 'Media [app-a, app-d, app-b]', 'Tools [tool-c]'], VMs: ['Lab [Debian 12, Home Assistant, Windows 11]'] };
async function allInFolder(tab, page, where) {
    const { folder, loose } = FILL[page];
    const [list, cell] = page === 'Docker' ? ['docker_list', 'ct-name'] : ['kvm_list', 'vm-name'];
    const rows = await settled(tab, ([l, c]) => window.fv3Test.tableRows(l, c), [list, cell]);
    return check(same(rows, FILLED[page]), `${where}: with ${loose.join(' and ')} saved into ${folder}, drawn as ${JSON.stringify(rows)}, not ${JSON.stringify(FILLED[page])}`);
}
const shownLoose = (list = '#docker_list') => [...document.querySelectorAll(`${list} > tr:not(.folder, .advanced)`)].filter((row) => row.getClientRects().length).length;

// Every list entry in a folder for one check: app-d saved into Media, or Home Assistant and Windows 11 into Lab. The folder and Unraid's
// saved order put back after it. The check gets a function that saves other settings into that folder
const FILL = {
    Docker: { type: 'docker', id: MEDIA, folder: 'Media', loose: ['app-d'], prefs: 'dynamix.docker.manager' },
    VMs: { type: 'vm', id: LAB, folder: 'Lab', loose: ['Home Assistant', 'Windows 11'], prefs: 'dynamix.vm.manager' },
};

// Unraid's saved order of a page's list, as a function that saves it back; null, a failed check, where none is saved
async function savedOrder(v, page) {
    const { type, prefs } = FILL[page];
    const ordered = await admin.get(`${base}/plugins/folder.view3/server/read_order.php?type=${type}`);
    const order = ordered.ok() ? Object.values(await ordered.json()) : [];
    if (!check(order.length, `${v.where}: no saved ${page} order to put back after the check: status ${ordered.status()}`)) return null;
    return () => post(admin, `/plugins/${prefs}/include/UserPrefs.php`,
        { names: order.join(';'), index: order.map((_, i) => i).join(';'), csrf_token: fakeToken }, `Unraid's saved ${page} order put back`);
}

// A page's folder as saved, and a function that saves another in its place; null, a failed check, where it cannot be read
async function savedFolder(v, page) {
    const { type, id, folder } = FILL[page];
    const saved = await admin.get(`${base}/plugins/folder.view3/server/read.php?type=${type}`);
    const kept = saved.ok() ? (await saved.json())[id] : undefined;
    if (!check(kept, `${v.where}: no ${folder} folder to save another in place of: status ${saved.status()}`)) return null;
    return { kept, save: (content, what) => post(admin, '/plugins/folder.view3/server/update.php', { type, id, csrf_token: fakeToken, content: JSON.stringify(content) }, what) };
}

async function everyEntryInAFolder(tab, v, page, body) {
    const { folder, loose } = FILL[page];
    const own = await savedFolder(v, page);
    if (!own) return;
    const { kept, save } = own;
    // An entry that joins a folder moves into its block of Unraid's saved order and stays there when it leaves: saved back too
    const reorder = await savedOrder(v, page);
    if (!reorder) return;
    try {
        // Orphan images left out: no folder holds one, and its row keeps the list at an open folder's wider columns
        await tab.route(LIST_URL.Docker, async (route) => {
            const response = await route.fetch();
            await route.fulfill({ response, body: (await response.text()).replace(/<tr class='advanced'>.*?<\/tr>/gs, '') });
        });
        const filled = { ...kept, containers: [...kept.containers, ...loose] };
        await save(filled, `${loose.join(' and ')} saved into ${folder}`);
        await body((settings, what) => save({ ...filled, settings: { ...filled.settings, ...settings } }, what));
    } finally {
        await tab.unroute(LIST_URL.Docker);
        // Each put back on its own, a failure a failed check: the check's own error stays the one thrown
        for (const restore of [() => save(kept, `${folder} saved back`), reorder]) await restore().catch((e) => check(false, `${v.where}: ${e.message}`));
    }
}

// A VM name past the Name column's narrowest in Chromium and Firefox (229 px with the fake's fonts), within Unraid's own width for it
const LONG = 'Home Assistant OS backup server 01';
// Where FV3 counts the times it sized a page's columns, and the page's table
const SIZED = { Docker: ['fv3GetWidthState', "Docker's columns"], VMs: ['fv3GetVmWidthState', "the VM list's columns"] };
// The window made this wide, once FV3 has sized the page's columns again
async function resizeTo(tab, width, page = 'Docker') {
    const [state, what] = SIZED[page];
    const runs = await tab.evaluate((s) => window[s]().runs, state);
    await tab.setViewportSize({ width, height: SIZES[0][1] });
    await tab.waitForFunction(([s, n]) => window[s]().runs > n, [state, runs], { timeout: 5000 })
        .catch(() => { throw new Error(`FV3 did not size ${what} again within 5 s of the window becoming ${width} px wide`); });
}

// A folder's name past its 300 px (--fv3-folder-name-max-width), and a container's or VM's with no space to wrap at
const LONG_FOLDER = 'Media servers, streaming, hardware transcoding and subtitle automation stack';
const LONG_ENTRY = 'averylongcontainerorvmnamewithoutonespacethatiswiderthananyfoldernamemaybedrawn';

// A long folder name ends in an ellipsis, its button in view and its full name on hover, the other folders' names whole. A long container
// or VM name, in the shut folder or in none, runs the list no further past its box; where it shows, all of it does, on one line only with the room
async function longNames(tab, v) {
    const { folder, loose } = FILL[v.page], list = LIST[v.page], table = v.page === 'Docker' ? '#docker_containers' : '#kvm_table';
    const own = await savedFolder(v, v.page);
    if (!own) return;
    try {
        await own.save({ ...own.kept, name: LONG_FOLDER }, `${folder} given a long name`);
        // The second width fits the list's other columns, but not the long name on one line too
        for (const width of [2400, v.page === 'Docker' ? 1700 : SIZES[0][0], 1000, 390]) {
            const where = `${v.where}, ${width} px`;
            await tab.setViewportSize({ width, height: SIZES[0][1] });
            await load(tab, v);
            await waitEvents(tab, DRAWN[v.page]).catch(() => { throw new Error(`FV3 did not finish drawing within 20 s (${DRAWN[v.page].join(', ')})`); });
            const drawn = await settled(tab, folderNames, list);
            check(drawn[LONG_FOLDER], `${where}: no folder named ${LONG_FOLDER} among ${Object.keys(drawn).join(', ')}`);
            const held = (now, after) => Object.entries(now).forEach(([name, n]) => {
                const long = name === LONG_FOLDER;
                check(n.block <= 300, `${where}: ${after}, ${name}'s icon, name and button take ${n.block} px together, not 300 or less`);
                check(n.past <= 0, `${where}: ${after}, ${name}'s button runs ${n.past} px past the list's visible edge`);
                check(n.cut === long && !n.over, `${where}: ${after}, ${name}'s name ${n.over ? 'runs on under its button' : long ? 'does not end in an ellipsis' : 'is cut short'}`);
                check(n.title === name, `${where}: ${after}, ${name} on hover reads ${JSON.stringify(n.title)}`);
            });
            held(drawn, 'as drawn');
            // The page's scrollbar shown from the start: a name on more lines may bring it up, and the list's box then gives way to it
            await tab.addStyleTag({ content: 'html { overflow-y: scroll; }' });
            const over = Math.max(await settled(tab, boxOverrun, table), 0);
            const [state] = SIZED[v.page];
            const rename = async (from, to) => {
                const runs = await tab.evaluate((s) => window[s]().runs, state);
                await tab.evaluate(([rows, from, to, page]) => {
                    // A shut folder's rows are in its own row's .folder-storage
                    [...document.querySelectorAll(`${rows} tr:not(.folder) > td:first-child span.inner > :first-child`)].find((el) => el.textContent.trim() === from).textContent = to;
                    if (page === 'Docker') { fv3ResetWidthSnapshots(); fv3ScheduleWidthFix(); } else fv3ScheduleVmWidths();
                }, [list, from, to, v.page]);
                await tab.waitForFunction(([s, n]) => window[s]().runs > n, [state, runs], { timeout: 5000 });
            };
            const member = own.kept.containers[0];
            for (const [name, shut] of [[member, true], [loose[0], false]]) {
                await rename(name, LONG_ENTRY);
                const after = `with ${name}${shut ? `, in the shut ${LONG_FOLDER},` : ''} named ${LONG_ENTRY}`;
                held(await settled(tab, folderNames, list), after);
                const now = await settled(tab, boxOverrun, table);
                check(now <= over + 1, `${where}: ${after}, the list runs ${now} px past its box, not ${over}`);
                const scaled = await tab.evaluate(scaledColumns, table);
                check(!scaled, `${where}: ${after}, ${scaled}`);
                const entry = await tab.evaluate(entryName, [list, LONG_ENTRY]);
                if (shut) {
                    check(!entry, `${where}: ${after}, the name shows`);
                    await rename(LONG_ENTRY, name);
                    continue;
                }
                check(entry?.past <= 0, `${where}: ${after}, its name ${entry ? `ends ${entry.past} px past its cell` : 'is not in the list'}`);
                // With the room, as on Unraid's own list: one line, below its icon
                const whole = width === 2400;
                check((entry?.lines === 1) === whole && entry?.below === whole, `${where}: ${after}, its name takes ${entry?.lines} lines ${entry?.below ? 'below' : 'beside'} its icon`);
            }
            await tab.screenshot({ path: `${v.file}-long-names-${width}.png` });
        }
    } finally {
        await own.save(own.kept, `${folder} saved back`).catch((e) => check(false, `${v.where}: ${e.message}`));
    }
}

// Every container in a folder: Media opened in a 1600 px window and shut, the window narrowed to 1000 px with every folder shut,
// Media opened again: the table is as wide as Docker's columns measure with Media open
async function widthsAfterNarrowing(tab, v) {
    const mode = HEADER_VIEWS[v.theme];
    const table = () => Math.round(document.querySelector('#docker_containers').getBoundingClientRect().width);
    const [, opened, open] = OPEN.Docker;
    const resize = (width) => resizeTo(tab, width);
    await everyEntryInAFolder(tab, v, 'Docker', async () => {
        await tab.context().addCookies([{ name: 'docker_listview_mode', value: mode, url: base }]);
        await tab.setViewportSize({ width: 1600, height: SIZES[0][1] });
        await load(tab, v);
        await waitEvents(tab, DRAWN.Docker).catch(() => { throw new Error(`FV3 did not finish drawing within 20 s (${DRAWN.Docker.join(', ')})`); });
        if (!(await allInFolder(tab, 'Docker', v.where))) return;
        await open(tab);
        await waitEvents(tab, opened).catch(() => { throw new Error(`Media did not open within 20 s (${opened.join(', ')})`); });
        await settled(tab, table);
        await open(tab);
        if (!check(await settled(tab, shownLoose) === 0, `${v.where}: Media's chevron pressed again left its containers showing`)) return;
        await resize(1000);
        await open(tab);
        const reopened = await settled(tab, table);
        await resize(1001);
        await resize(1000);
        const measured = await settled(tab, table);
        check(reopened === measured, `${v.where}: in ${mode} view, Media opened after the window narrowed from 1600 to 1000 px with every folder shut is ${reopened} px wide, not the ${measured} px Docker's columns measure with it open`);
    });
}

// Each folder's first container takes the most memory a unit shows (1023.99 MiB) and more CPU than all threads, shown as 100%;
// false when Media and Tools are not the two folders sent
async function widestStats(tab, v) {
    const sent = await tab.evaluate(() => {
        const ids = [...document.querySelectorAll('#docker_list td.advanced > span[class^="cpu-"]')].map((span) => span.className.slice(4))
            .filter((id) => !id.startsWith('folder-'));
        const first = new Set([...document.querySelectorAll('#docker_list > tr.folder .folder-storage > tr:first-child td.advanced > span[class^="cpu-"]')]
            .map((span) => span.className.slice(4)));
        // With the meta nchan sends each message with: the subscriber's own listener reads its id
        window.dockerload.emit('message', ids.map((id) => `${id};${first.has(id) ? '100000.00%' : '0.00%'};${first.has(id) ? '1023.99MiB' : '0B'} / 1023.99MiB`).join('\n'), {});
        return first.size;
    });
    return check(sent === 2, `${v.where}: stats sent for ${sent} folders' first containers, not Media's and Tools'`);
}

// Every container in a folder, every folder shut, in the narrowest window the list fits, where every column is at its narrowest: the
// widest stats fit CPU & Memory and move no column
async function statsTight(tab, v) {
    await everyEntryInAFolder(tab, v, 'Docker', async () => {
        await tab.context().addCookies([{ name: 'docker_listview_mode', value: 'advanced', url: base }]);
        await tab.setViewportSize({ width: SIZES[0][0], height: SIZES[0][1] });
        await load(tab, v);
        await waitEvents(tab, DRAWN.Docker).catch(() => { throw new Error(`FV3 did not finish drawing within 20 s (${DRAWN.Docker.join(', ')})`); });
        if (!(await allInFolder(tab, 'Docker', v.where))) return;
        const fitsIn = async (width) => {
            await resizeTo(tab, width);
            return tab.evaluate(() => { const s = window.fv3GetWidthState().snapshots; return s.collapsed.reduce((a, w) => a + w, 0) <= s.targetW; });
        };
        let [no, width] = [1000, 1600];
        if (!check(await fitsIn(width) && !await fitsIn(no), `${v.where}: with every folder shut, Docker's list does not go from fitting to scrolling between ${width} and ${no} px`)) return;
        while (width - no > 1) {
            const mid = Math.floor((no + width) / 2);
            if (await fitsIn(mid)) width = mid; else no = mid;
        }
        if (await tab.evaluate(() => window.innerWidth) !== width) await resizeTo(tab, width);
        const fit = await settled(tab, widths);
        check(fit.page && fit.table !== false, `${v.where}: in a ${width} px window with every folder shut, Docker's list scrolls sideways (${fit.sizes})`);
        const drawn = await settled(tab, headerWidths);
        const runs = await tab.evaluate(() => window.fv3GetWidthState().runs);
        if (!await widestStats(tab, v)) return;
        await tab.waitForTimeout(1000);
        const overrun = await settled(tab, statsOverruns);
        check(!overrun, `${v.where}: in a ${width} px window, with the widest stats, ${overrun}`);
        const [now, again] = [await settled(tab, headerWidths), await tab.evaluate((n) => window.fv3GetWidthState().runs - n, runs)];
        check(same(now, drawn) && !again, `${v.where}: in a ${width} px window, Docker's columns drawn as ${drawn.join(', ')} px are ${now.join(', ')} px with the widest stats, measured ${again} times more`);
    });
}

// Display Settings' "Listing height" set to Fixed for one check, which gets the view named so. Unraid's own back after it
async function underFixedHeight(v, body) {
    await display({ resize: '1' }, 'the fixed listing height');
    try {
        await body({ ...v, where: `${v.kind} ${v.theme} ${SIZES[0][0]}px ${v.page} (listing height fixed)`, fixed: true });
    } finally {
        await display({ resize: '0' }, "Unraid's own listing height back");
    }
}

// The debug file as the user downloads it
const debugFile = async (tab, source) => (await savedFile(tab, 'the debug file', () => tab.evaluate((s) => window.fv3CaptureDebug(s), source)))[1];

// The file a click saves: its name and its JSON
async function savedFile(tab, what, act) {
    const [download] = await Promise.all([tab.waitForEvent('download', { timeout: 10000 }).catch(() => { throw new Error(`${what} was not saved within 10 s`); }), act()]);
    return [download.suggestedFilename(), JSON.parse(fs.readFileSync(await download.path(), 'utf8'))];
}

// The settings page's export buttons, each clicked as a user does: a folder's own, all of a list's, everything, and the CSS tool's
async function exportsSave(tab, v) {
    await load(tab, { ...v, page: 'Settings/FolderView3' });
    const saves = async (button, file, read, expected) => {
        const [name, content] = await savedFile(tab, `${button} on the settings page: a file`, () => tab.click(button));
        check(file.test(name) && same(read(content), expected), `${v.where}: ${button} on the settings page saved ${name} with ${JSON.stringify(read(content))}`);
    };
    const names = (map) => Object.values(map).map((folder) => folder.name).sort();
    const today = await tab.evaluate(() => new Date().toLocaleDateString('sv'));
    for (const [button, file, read, expected] of [
        ['tr:has-text("Media") button[onclick^="downloadDocker("]', /^Media\.json$/, (f) => [f.name], ['Media']],
        ['button[onclick="downloadDocker()"]', /^Docker\.json$/, names, ['Media', SPARE, 'Tools']],
        ['tr:has-text("Lab") button[onclick^="downloadVm("]', /^Lab\.json$/, (f) => [f.name], ['Lab']],
        ['button[onclick="downloadVm()"]', /^VM\.json$/, names, ['Lab']],
        ['button[onclick="fv3ExportAll()"]', new RegExp(`^fv3-backup-${today}\\.json$`), (f) => names(f.docker), ['Media', SPARE, 'Tools']],
    ]) await saves(button, file, read, expected);
    await withCssTool(v, async (saveStyle) => {
        await saveStyle({ toggle_style: 'pill' }, 'the pill toggle style');
        await load(tab, { ...v, page: 'Settings/FolderView3' });
        await tab.click('button[data-tab="css"]');
        await tab.click('button[data-tier="customize"]');
        // The tool's own picker shows the saved style once its config is read
        await tab.waitForSelector('.fv3-toggle-option.active .fv3-toggle-preview-pill', { timeout: 20000 });
        await saves('#fv3-css-export', /^fv3-css-config\.json$/, (f) => [f.toggle_style], ['pill']);
    });
}

// The debug file on a list whose settings Unraid's own controls change: it tells each one, finds every row under its headers, and names
// a header moved off its column and one hidden
async function debugTells(tab, v) {
    const source = v.page === 'Docker' ? 'DOCKER' : 'VM', table = v.page === 'Docker' ? 'docker_containers' : 'kvm_table';
    await load(tab, v);
    await waitEvents(tab, DRAWN[v.page]).catch(() => { throw new Error(`FV3 did not finish drawing within 20 s (${DRAWN[v.page].join(', ')})`); });
    await settled(tab, rowsOffHeaders, [`#${table}`, LIST[v.page]]);
    const file = await debugFile(tab, source);
    const { env } = file;
    check(file.version === '2099.01.01', `${v.where}: the debug file gives FV3's version as ${JSON.stringify(file.version)}`);
    check(file.unraidSettings?.display?.resize === (v.fixed ? '1' : '0') && env.pageState.listingHeightFixed === !!v.fixed,
        `${v.where}: the debug file tells the listing height as ${JSON.stringify(file.unraidSettings?.display?.resize)}, on the page as ${env.pageState.listingHeightFixed}`);
    const address = JSON.stringify(file).includes(new URL(base).hostname), script = '/plugins/folder.view3/scripts/shared.js';
    check(!address && env.perf.resources.some((r) => r.name.startsWith(script)), `${v.where}: the debug file ${address ? "holds the server's address" : `does not list ${script} by its path`}`);
    check(same(env.misaligned, { [table]: [] }), `${v.where}: with every row under its headers, the debug file says ${JSON.stringify(env.misaligned)}`);
    check(env.tableGeom?.overflow, `${v.where}: the debug file has no width measurements of the list`);
    const own = env.foreignInlineStyles.filter((style) => style.snippet.includes('fv3-'));
    check(!own.length, `${v.where}: the debug file lists FV3's own styles as another plugin's: ${JSON.stringify(own)}`);
    const locks = [];
    for (const n of [0, 1, 2]) {
        if (n) await press(tab.locator('.nav-item.LockButton a'), "Unraid's lock button");
        locks.push(await tab.evaluate(() => window.fv3CollectEnv().pageState.unlocked));
    }
    check(same(locks, [false, true, false]), `${v.where}: with the list locked, unlocked and locked again, the debug file says unlocked ${locks.join(', ')}`);
    if (v.page === 'Docker') {
        // Unraid's own view switch, there and back: the file must follow the column it shows
        for (const n of [0, 1, 2]) {
            if (n) await press(tab.locator('.advancedview ~ .switch-button-background'), "Unraid's view switch");
            const [told, shown] = await settled(tab, () => [window.fv3CollectEnv().advancedViewDocker, !!document.querySelector('#docker_containers th.advanced').getClientRects().length]);
            check(told === shown && shown === ((HEADER_VIEWS[v.theme] === 'advanced') !== (n === 1)), `${v.where}: the CPU & Memory column is ${shown ? 'shown' : 'hidden'} after ${n} presses of the view switch, and the debug file says advanced view is ${told}`);
        }
    }
    const moved = await tab.evaluate((t) => {
        const head = document.querySelector(`#${t} > thead > tr > th:nth-child(2)`);
        const was = head.style.cssText;
        head.style.cssText += '; position: relative; left: 40px';
        const told = [head.textContent.trim(), window.fv3CollectEnv().misaligned[t]];
        head.style.cssText = was;
        return told;
    }, table);
    check(moved[1].length === 1 && moved[1][0].startsWith(`${moved[0]}: header `), `${v.where}: with ${moved[0]}'s header 40 px off its column, the debug file says ${JSON.stringify(moved[1])}`);
    // As custom CSS hides a column: the last header a folder row's wide cell spans, over a cell of its own in a loose row
    const [spanning, gone, lines] = await tab.evaluate((t) => {
        const cells = [...document.querySelector(`#${t} tr.folder`).cells], wide = cells.findIndex((td) => td.colSpan > 1);
        const heads = [...document.querySelectorAll(`#${t} > thead > tr > th`)], last = heads[wide + cells[wide].colSpan - 1];
        last.style.display = 'none';
        return [heads[wide].textContent.trim(), last.textContent.trim(), window.fv3CollectEnv().misaligned[t]];
    }, table);
    for (const start of [`${spanning}: header `, `${gone}: no header shown, row `]) {
        check(lines.some((line) => line.startsWith(start)), `${v.where}: with the ${gone} header hidden, the debug file has no line "${start}...": ${JSON.stringify(lines)}`);
    }
}

// The debug file follows the Dashboard: "Started only" and a tile closed and opened by their own controls, a tile hidden as Unraid's
// tile settings hide it, and a tile moved to the top of another column
async function debugTellsTiles(tab, v) {
    const read = () => settled(tab, () => { const s = window.fv3CollectEnv().pageState; return [s.startedOnly.apps, s.startedOnly.vms, s.tiles.docker.shown, s.tiles.docker.open, s.tiles.vm.shown, s.tiles.vm.open]; });
    const acts = { started: () => press(tab.locator('#apps ~ .switch-button-background'), 'the Started only switch'), tile: () => press(tab.locator('#docker_view .openclose'), "the Docker tile's chevron"),
        hide: () => tab.evaluate(() => $('#vm_view').hide()), show: () => tab.evaluate(() => $('#vm_view').show()) };
    for (const [what, act, expected] of [['as drawn', null, [false, false, true, true, true, true]], ['with Started only on', 'started', [true, false, true, true, true, true]],
        ['with Started only off again', 'started', [false, false, true, true, true, true]], ['with the Docker tile closed', 'tile', [false, false, true, false, true, true]],
        ['with the Docker tile open again', 'tile', [false, false, true, true, true, true]], ['with the VM tile hidden', 'hide', [false, false, true, true, false, false]],
        ['with the VM tile shown again', 'show', [false, false, true, true, true, true]]]) {
        if (act) await acts[act]();
        const got = await read();
        check(same(got, expected), `${v.where}: ${what}, the debug file has Started only for apps and VMs, the Docker tile shown and open, the VM tile shown and open as ${got.join(', ')}, not ${expected.join(', ')}`);
    }
    for (const n of [0, 1]) {
        const [column, { docker, vm }] = await tab.evaluate((at) => { const table = $('table.dashboard').eq(at).prepend($('#vm_view')); return [table.attr('id'), window.fv3CollectEnv().pageState.tiles]; }, n);
        check(column && vm.column === column && vm.place === 1 && !(docker.column === column && docker.place === 1), `${v.where}: with the VM tile moved to the top of ${column}, the debug file puts it at ${vm.column} ${vm.place}, the Docker tile at ${docker.column} ${docker.place}`);
    }
}

// act (run in the page), then what read gives for each of the next frames drawn. Read in a task queued from requestAnimationFrame: it
// runs once that frame's layout, resize observers and paint are done
const framesAfter = (tab, frames, act, read, arg) => tab.evaluate(async ([n, a, r, x]) => {
    const [run, look] = [a, r].map((src) => (0, eval)(`(${src})`));
    run(x);
    const out = [];
    for (let i = 0; i < n; i++) out.push(await new Promise((done) => requestAnimationFrame(() => setTimeout(() => done(look(x))))));
    return out;
}, [frames, act.toString(), read.toString(), arg]);

// 40 more rows: drawn as one table, as FV3 measures a fixed-height list, it is taller than the window and brings up the page's scrollbar
function longerList(list) {
    const body = document.querySelector(list), row = body.querySelector(':scope > tr:not(.folder)');
    body.append(...Array.from({ length: 40 }, () => row.cloneNode(true)));
}

// A row dragged by its handle until the pointer is at the height `to` gives, then let go; held runs before that. With no `to` it moves
// 6 px and is let go in its own place, so no new order is saved
async function draggedRow(tab, row, held, to) {
    await tab.evaluate(() => window.LockButton());
    const grip = tab.locator(`${row} .mover`).first();
    await grip.hover();
    const at = await grip.boundingBox(), x = at.x + at.width / 2, y = at.y + at.height / 2;
    const end = to ? await to() : y + 6;
    await tab.mouse.down();
    // Unraid's drag starts 100 ms after the press
    await tab.waitForTimeout(150);
    // In steps, as a hand moves it: the sortable measures its rows again after each place the row passes
    for (let i = 1, steps = Math.ceil(Math.abs(end - y) / 6) + 1; i <= steps; i++) {
        await tab.mouse.move(x, y + (end - y) * i / steps);
        await tab.waitForTimeout(10);
    }
    await tab.waitForSelector('tr.ui-sortable-placeholder', { state: 'attached', timeout: 5000 });
    await held();
    await tab.mouse.up();
    await tab.waitForSelector('tr.ui-sortable-placeholder', { state: 'detached', timeout: 5000 });
    await tab.evaluate(() => window.LockButton());
}

// The window made 200 px shorter, then put back: a fixed-height list gets 200 px shorter with it, down to Unraid's shortest, 330 px
async function followsWindow(tab, v, list) {
    const height = () => tab.evaluate((l) => Math.round(document.querySelector(l).getBoundingClientRect().height), list);
    // 7.2 and later resize the list on a timer: read once it stops
    await tab.waitForTimeout(500);
    const tall = await height(), want = Math.max(tall - 200, 330);
    await tab.setViewportSize({ width: SIZES[0][0], height: SIZES[0][1] - 200 });
    await tab.waitForFunction(([l, h]) => Math.round(document.querySelector(l).getBoundingClientRect().height) === h, [list, want], { timeout: 3000 }).catch(() => {});
    const short = await height();
    check(short === want, `${v.where}: in a window 200 px shorter the ${tall} px list is ${short} px tall, not ${want}`);
    await tab.setViewportSize({ width: SIZES[0][0], height: SIZES[0][1] });
}

// The table's box 17 px narrower with no window resize, as when the page's scrollbar shows: how far each of the first 3 frames drawn
// runs past it. The box is put back after
async function narrowedBox(tab, table) {
    const frames = await framesAfter(tab, 3, (t) => { document.querySelector(t).parentElement.style.marginRight = '17px'; }, boxOverrun, table);
    await tab.evaluate((t) => { document.querySelector(t).parentElement.style.marginRight = ''; }, table);
    return frames;
}

// Every container in a folder: the columns drawn with every folder shut hold through the widest stats, Media opened and shut, a resize
// with it open and a list reload, each row under its headers. "Listing height: fixed" (v.fixed) adds tight windows and view switches
async function widthsHold(tab, v) {
    const mode = HEADER_VIEWS[v.theme];
    const [, opened, open] = OPEN.Docker;
    const rows = ['#docker_containers', '#docker_list'];
    const lined = async (after) => {
        const off = await settled(tab, rowsOffHeaders, rows);
        check(!off, `${v.where}: in ${mode} view, ${after}, ${off}`);
    };
    await everyEntryInAFolder(tab, v, 'Docker', async () => {
        await tab.context().addCookies([{ name: 'docker_listview_mode', value: mode, url: base }]);
        await tab.setViewportSize({ width: SIZES[0][0], height: SIZES[0][1] });
        await load(tab, v);
        await waitEvents(tab, DRAWN.Docker).catch(() => { throw new Error(`FV3 did not finish drawing within 20 s (${DRAWN.Docker.join(', ')})`); });
        if (!(await allInFolder(tab, 'Docker', v.where))) return;
        const drawn = await settled(tab, headerWidths);
        const held = async (after) => {
            const now = await settled(tab, headerWidths);
            check(same(now, drawn), `${v.where}: in ${mode} view, Docker's columns drawn as ${drawn.join(', ')} px with every folder shut are ${now.join(', ')} px after ${after}`);
            await lined(`after ${after}`);
        };
        await lined('with every folder shut');
        if (v.fixed) await draggedRow(tab, `${rows[1]} > tr.folder`, () => lined('with a folder dragged'));
        if (mode === 'advanced') {
            if (!await widestStats(tab, v)) return;
            // Wait 3.5 s: a re-measure timed after the first draw that moves a column shows in the widths read next
            await tab.waitForTimeout(3500);
            await held('the first stats');
            const overrun = await settled(tab, statsOverruns);
            check(!overrun, `${v.where}: with every folder shut and the widest stats shown, ${overrun}`);
        }
        await open(tab);
        await waitEvents(tab, opened).catch(() => { throw new Error(`Media did not open within 20 s (${opened.join(', ')})`); });
        // Open, where FV3 sized the open columns to fit the list (docker-widths.js: expanded within targetW): only Uptime (th.five) and Volume
        // Mappings (6, its volMappingsIdx) differ from the shut widths, Uptime taking what Volume gives. Else the list scrolls
        const openNow = await settled(tab, headerWidths);
        await lined('with Media open');
        const fitsList = await tab.evaluate(() => { const s = window.fv3GetWidthState().snapshots; return s.expanded.reduce((a, w) => a + w, 0) <= s.targetW + 1; });
        if (fitsList) {
            const uptime = await tab.evaluate(() => [...document.querySelectorAll('#docker_containers > thead > tr > th')].findIndex((th) => th.classList.contains('five')));
            const moved = openNow.flatMap((w, i) => (w !== drawn[i] && i !== uptime && i !== 6 ? [i] : []));
            const total = (ws) => ws.reduce((a, w) => a + w, 0);
            check(!moved.length && Math.abs(total(openNow) - total(drawn)) <= 1, `${v.where}: in ${mode} view, Docker's columns drawn as ${drawn.join(', ')} px with every folder shut are ${openNow.join(', ')} px with Media open: only Uptime may take Volume Mappings' width`);
        }
        if (mode === 'advanced') {
            const overrun = await settled(tab, statsOverruns);
            check(!overrun, `${v.where}: with Media open and the widest stats shown, ${overrun}`);
        }
        await open(tab);
        if (!check(await settled(tab, shownLoose) === 0, `${v.where}: Media's chevron pressed again left its containers showing`)) return;
        await held('Media opened and shut');
        await open(tab);
        await waitEvents(tab, opened).catch(() => { throw new Error(`Media did not open again within 20 s (${opened.join(', ')})`); });
        await resizeTo(tab, SIZES[0][0] + 1);
        await resizeTo(tab, SIZES[0][0]);
        const measuredOpen = await settled(tab, headerWidths);
        check(same(measuredOpen, openNow), `${v.where}: in ${mode} view, Docker's columns with Media open are ${openNow.join(', ')} px, not the ${measuredOpen.join(', ')} px they measure with it open`);
        await open(tab);
        if (!check(await settled(tab, shownLoose) === 0, `${v.where}: Media's chevron pressed again left its containers showing`)) return;
        await held('the window resized with Media open and Media shut');
        await reloadList(tab, 'Docker', 0);
        await held('a list reload');
        // Drawn with every container stopped (no network, address or ports), then the list reloaded with them running
        await tab.evaluate((list) => document.querySelectorAll(`${list} tr:not(.folder)`).forEach((tr) => [2, 3, 4, 5].forEach((i) => { tr.cells[i].textContent = ''; })), rows[1]);
        await resizeTo(tab, SIZES[0][0] + 1);
        await resizeTo(tab, SIZES[0][0]);
        await reloadList(tab, 'Docker', 0);
        await open(tab);
        await waitEvents(tab, opened).catch(() => { throw new Error(`Media did not open after the reload within 20 s (${opened.join(', ')})`); });
        const started = await settled(tab, headerWidths);
        check(same(started, openNow), `${v.where}: in ${mode} view, Docker's columns with Media open are ${openNow.join(', ')} px, not the ${started.join(', ')} px they are once its stopped containers have started`);
        await open(tab);
        if (!check(await settled(tab, shownLoose) === 0, `${v.where}: Media's chevron pressed again left its containers showing`)) return;
        await held('its containers started');
        const frames = await narrowedBox(tab, rows[0]);
        check(!fitsList || frames.every((o) => o <= 0), `${v.where}: in ${mode} view, the first 3 frames drawn after the list's box narrows 17 px run Docker's list ${frames.join(', ')} px past it, not 0`);
        await held("the list's box narrowed 17 px and put back");
        if (!v.fixed) return;
        await open(tab);
        // Unraid's Basic/Advanced switch and back, with Media open: each frame drawn for about 0.5 s, past the 0.25 s glide of an unfixed list
        for (const to of ['the other view', `${mode} view again`]) {
            const off = (await framesAfter(tab, 30, () => { document.querySelector('.advancedview').parentElement.querySelector('.switch-button-background').click(); }, rowsOffHeaders, rows)).filter(Boolean);
            check(!off.length, `${v.where}: switched from ${mode} view, ${off.length} of 30 frames of ${to} are out of line: ${off[0]}`);
        }
        // 1310 px: Basic view's labels need more than their columns there
        for (const width of [1310, 1000]) {
            await resizeTo(tab, width);
            await lined(`in a ${width} px window with Media open`);
        }
        await tab.evaluate(longerList, rows[1]);
        await resizeTo(tab, SIZES[0][0]);
        await lined('with 40 more rows');
        await followsWindow(tab, v, rows[1]);
        if (mode === 'advanced') {
            // An orphan image listed again, and Uptime wider than CPU & Memory: its last cell sits under Uptime from Unraid 7.4, under the other before
            await tab.unroute(LIST_URL.Docker);
            await reloadList(tab, 'Docker', 0);
            const orphans = await tab.evaluate((list) => {
                document.querySelector(`${list} > tr:not(.folder, .advanced) > td:last-child > div`).firstChild.data = 'Uptime: About a minute (health: starting)';
                return [...document.querySelectorAll(`${list} > tr.advanced`)].filter((tr) => tr.getClientRects().length).length;
            }, rows[1]);
            check(orphans === 1, `${v.where}: ${orphans} orphan images are listed, not 1`);
            await resizeTo(tab, SIZES[0][0] + 1);
            await lined('with an orphan image and a container in its health check');
        }
    });
}

const formFields = require('./form_fields')({ check, leaves, load, press, settled, showsSavedIcon, SAVED_ICON });

// The CSS tool's config for one check, which gets a function that saves other keys over it. Put back after it
async function withCssTool(v, body) {
    const saved = await admin.get(`${base}/plugins/folder.view3/server/read_css_config.php`);
    const config = saved.ok() ? await saved.json() : null;
    if (!check(config && typeof config === 'object' && !Array.isArray(config), `${v.where}: the CSS tool's config could not be read to put back: status ${saved.status()}`)) return;
    const save = (wanted, what) => post(admin, '/plugins/folder.view3/server/update_css_config.php', { config: JSON.stringify(wanted), csrf_token: fakeToken }, what);
    try {
        await body((keys, what) => save({ ...config, ...keys }, what));
    } finally {
        await save(config, "the CSS tool's config saved back");
    }
}

// A preset saved for Docker as the CSS tool saves one, with a border round each folder's name
const PRESET = { page_presets: { docker: 'Bordered' }, page_values: { docker: { 'fv3-folder-row-border-width': '1px 4px', 'fv3-folder-row-padding': '8px 6px' } } };
// Each preview overflow mode's settings, and Media's preview when its three containers fit only the wider of its shut and open widths:
// the containers on each line, the lines drawn between them, and whether it scrolls
const PREVIEW_MODES = {
    'cut to one line': { settings: {}, wide: '3 on a line, 0 separators', narrow: '2 on a line, 0 separators' },
    'growing, with row separators': { settings: { preview_overflow: 1, preview_row_separator: true }, wide: '3 on a line, 0 separators', narrow: '2+1 on a line, 1 separators' },
    scrolling: { settings: { preview_overflow: 2 }, wide: '3 on a line, 0 separators', narrow: '3 on a line, 0 separators, scrolls sideways' },
    'growing, in a preset': { settings: { preview_overflow: 1 }, style: PRESET, wide: '3 on a line, 0 separators', narrow: '2+1 on a line, 0 separators' },
};

// The folder's chevron pressed, then each frame painted for 0.7 s, past FV3's own 50 and 300 ms timers: its row, name and preview as drawn
function pressedFrames(id) {
    const row = document.querySelector(`#docker_list > tr.folder-id-${id}`), preview = row.querySelector('.folder-preview');
    const read = () => {
        const top = row.getBoundingClientRect().top, lines = {};
        for (const w of preview.querySelectorAll('.folder-preview-wrapper')) {
            if (!w.getClientRects().length) continue;
            const at = Math.round(w.getBoundingClientRect().top - top);
            lines[at] = (lines[at] || 0) + 1;
        }
        return { holds: `${Object.values(lines).join('+')} on a line, ${preview.querySelectorAll('.fv3-row-separator').length} separators${getComputedStyle(preview).overflowX === 'auto' ? ', scrolls sideways' : ''}`,
            place: `a ${Math.round(row.getBoundingClientRect().height)} px row, its name ${Math.round(row.querySelector('.folder-name-sub').getBoundingClientRect().height)} px, its lines ${Object.keys(lines).join(' and ')} px down` };
    };
    return new Promise((done) => {
        const frames = [], from = performance.now();
        // Pressed inside a frame and read in a task queued from it: that frame's layout, resize observers and paint come between
        const frame = (press) => requestAnimationFrame(() => {
            if (press) document.querySelector(`.dropDown-${id}`).click();
            setTimeout(() => {
                frames.push(read());
                if (performance.now() - from < 700) frame(); else done(frames);
            });
        });
        frame(true);
    });
}

// With every container in a folder, opening one changes the previews' width: the first frame painted already holds what the last one does.
// In a window with room for every column: there an open folder's preview is narrower by the whole Uptime column
async function previewsFitAtOnce(tab, v) {
    await tab.setViewportSize({ width: 1920, height: SIZES[0][1] });
    await withCssTool(v, (saveStyle) => everyEntryInAFolder(tab, v, 'Docker', async (saveSettings) => {
        await tab.context().addCookies([{ name: 'docker_listview_mode', value: 'advanced', url: base }]);
        for (const [mode, { settings, style = {}, ...want }] of Object.entries(PREVIEW_MODES)) {
            const where = `${v.where}: Media's preview ${mode}`;
            await saveSettings(settings, `Media's preview ${mode}`);
            await saveStyle(style, `the page's style with Media's preview ${mode}`);
            await load(tab, v);
            await waitEvents(tab, DRAWN.Docker).catch(() => { throw new Error(`FV3 did not finish drawing within 20 s (${DRAWN.Docker.join(', ')})`); });
            if (!(await allInFolder(tab, 'Docker', v.where))) return;
            const preset = await settled(tab, () => document.body.getAttribute('data-fv3-preset') || '');
            if (!check(preset === (style.page_presets?.docker || ''), `${where} is drawn in ${preset ? `the preset ${preset}` : 'no preset'}`)) return;
            const width = () => settled(tab, (id) => document.querySelector(`tr.folder-id-${id} .folder-preview`).clientWidth, MEDIA);
            const shut = await width();
            await tab.evaluate(pressedFrames, MEDIA);
            const open = await width();
            await tab.evaluate(pressedFrames, MEDIA);
            if (!check(Math.abs(open - shut) > 60, `${where} is ${shut} px wide shut and ${open} px open: too close for a container to fit only one of them`)) return;
            const [opened, closed] = open < shut ? [want.narrow, want.wide] : [want.wide, want.narrow];
            // FV3's own spacing variable, set so the three containers take a width halfway between the two
            await tab.evaluate(([id, total]) => {
                const wrappers = [...document.querySelectorAll(`tr.folder-id-${id} .folder-preview-wrapper`)];
                const bare = wrappers.reduce((sum, w) => sum + w.getBoundingClientRect().width, 0);
                document.documentElement.style.setProperty('--fv3-folder-preview-wrapper-margin', `${(total - bare) / (2 * wrappers.length)}px`);
            }, [MEDIA, (shut + open) / 2]);
            for (const [state, holds] of [['open', opened], ['shut', closed], ['open', opened]]) {
                const frames = await tab.evaluate(pressedFrames, MEDIA), last = frames.at(-1);
                check(last.holds === holds, `${where}, Media ${state}, holds ${last.holds}, not ${holds}`);
                const late = frames.filter((f) => !same(f, last));
                check(!late.length, `${where}, Media ${state}: ${late.length} of ${frames.length} frames painted before it settled, the first with ${late[0]?.holds} in ${late[0]?.place}, not ${last.holds} in ${last.place}`);
            }
        }
    }));
}

// Lab holds Debian 12, the widest IP Address. At the first width and 1000 px, also under "Listing height: fixed" (v.fixed): Name is its
// longest line, no wider than Unraid's, the columns hold as Lab and each VM's details open and shut, and each row sits under them
async function vmWidthsHold(tab, v) {
    const [folder, opened, open] = OPEN.VMs;
    const table = '#kvm_table';
    await tab.setViewportSize({ width: SIZES[0][0], height: SIZES[0][1] });
    await load(tab, v);
    await waitEvents(tab, DRAWN.VMs).catch(() => { throw new Error(`FV3 did not finish drawing within 20 s (${DRAWN.VMs.join(', ')})`); });
    // The page's scrollbar shown from the start: Lab opening may bring it up, and the columns then give way to it
    if (!v.fixed) await tab.addStyleTag({ content: 'html { overflow-y: scroll; }' });
    const ip = await tab.evaluate(() => {
        const col = [...document.querySelectorAll('#kvm_table > thead > tr > th')].findIndex((th) => th.textContent.trim() === 'IP Address');
        const row = [...document.querySelectorAll('#kvm_list tr')].find((tr) => tr.querySelector(':scope > td.vm-name span.inner a')?.textContent.trim() === 'Debian 12');
        return row?.cells[col]?.textContent ?? null;
    });
    check(ip?.includes('192.168.1.52'), `${v.where}: Debian 12's IP Address reads ${JSON.stringify(ip)}, not 192.168.1.52, so the widest IP is not in the list`);
    let drawn, where;
    const lined = async (after) => {
        const off = await settled(tab, rowsOffHeaders, [table, LIST.VMs]);
        check(!off, `${where}: ${after}, ${off}`);
    };
    const held = async (after) => {
        const now = await settled(tab, headerWidths, table);
        check(same(now, drawn), `${where}: the VM list's columns drawn as ${drawn.join(', ')} px with ${folder} shut are ${now.join(', ')} px ${after}`);
        await lined(after);
    };
    for (const width of [SIZES[0][0], 1000]) {
        if (width !== SIZES[0][0]) await resizeTo(tab, width, 'VMs');
        where = `${v.where}, ${width} px`;
        drawn = await settled(tab, headerWidths, table);
        await lined(`with ${folder} shut`);
        if (v.fixed) await draggedRow(tab, `${LIST.VMs} > tr.folder`, () => lined(`with ${folder} dragged`));
        await open(tab);
        await waitEvents(tab, opened).catch(() => { throw new Error(`${folder} did not open within 20 s (${opened.join(', ')})`); });
        const rows = (await settled(tab, READ.VMs)).rows;
        if (!check(same(rows, WANT.VMs.open.rows), `${where}: with ${folder} open, drawn as ${JSON.stringify(rows)}, not ${JSON.stringify(WANT.VMs.open.rows)}`)) return;
        await held(`with ${folder} open`);
        if (!(await openEachDetails(tab, where))) return;
        await held(`with ${folder} and each shown VM's details open`);
        const unraid = await tab.evaluate(unraidVmName);
        check(drawn[0] <= unraid + 1, `${where}: Name is ${drawn[0]} px wide, wider than the ${unraid} px Unraid's own styles give it`);
        const names = await settled(tab, vmNameLines, LIST.VMs);
        check(!names.runs.length || drawn[0] >= unraid - 1, `${where}: Name is ${drawn[0]} px, short of the ${unraid} px Unraid's own styles give it, and ${names.runs.join(', ')} wraps or runs past it`);
        const floor = await tab.evaluate(unraidVmName, true);
        check(names.spare === null || names.spare <= 12 || drawn[0] <= floor + 1,
            `${where}: Name is ${drawn[0]} px, above its narrowest ${floor} px, and leaves ${names.spare} px after its longest line, not the 10 px it keeps`);
        const wrong = await settled(tab, switchLines, [LIST.VMs, null]);
        check(!wrong, `${where}: with ${folder} open, ${wrong}`);
        await open(tab);
        await held(`with ${folder} opened and shut`);
        const scaled = await tab.evaluate(scaledColumns, table);
        check(!scaled, `${where}: ${scaled}`);
        if (width !== SIZES[0][0]) continue;
        const frames = await narrowedBox(tab, table);
        check(frames.every((o) => o <= 0), `${where}: the first 3 frames drawn after the list's box narrows 17 px run the VM list ${frames.join(', ')} px past it`);
        // A VM named past Name's narrowest: Name grows to its line and its 10 px, no further, then back with the name
        const rename = async (from, to) => {
            const runs = await tab.evaluate(() => window.fv3GetVmWidthState().runs);
            await tab.evaluate(([a, b]) => {
                [...document.querySelectorAll('#kvm_list td.vm-name span.inner > a')].find((x) => x.textContent.trim() === a).textContent = b;
                fv3ScheduleVmWidths();
            }, [from, to]);
            await tab.waitForFunction((n) => window.fv3GetVmWidthState().runs > n, runs, { timeout: 5000 });
        };
        await rename('Home Assistant', LONG);
        const long = await settled(tab, vmNameLines, LIST.VMs);
        const named = await settled(tab, headerWidths, table);
        check(!long.runs.length && named[0] > floor + 1 && long.spare <= 12, `${where}: with a VM named ${LONG}, Name is ${named[0]} px, `
            + `its lines ${long.runs.length ? `${long.runs.join(', ')} wrapping or running past it` : `${long.spare} px short of its edge`}`);
        const longScaled = await tab.evaluate(scaledColumns, table);
        check(!longScaled, `${where}: with a VM named ${LONG}, ${longScaled}`);
        await rename(LONG, 'Home Assistant');
        await held('with the VM named back');
    }
    if (v.fixed) {
        await tab.evaluate(longerList, LIST.VMs);
        // Scrolled past Lab, whose VM is shown while the columns are measured: the list keeps its place. Before the reload below, which
        // holds the place itself (fv3HoldPlace)
        const place = await tab.evaluate(async (list) => {
            const body = document.querySelector(list), runs = window.fv3GetVmWidthState().runs;
            body.scrollTop = 100;
            fv3ScheduleVmWidths();
            while (window.fv3GetVmWidthState().runs === runs) await new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
            return body.scrollTop;
        }, LIST.VMs);
        check(place === 100, `${where}: the VM list scrolled down 100 px in its box is ${place} px down after its columns are measured`);
        await lined('with 40 more rows');
        await tab.setViewportSize({ width: SIZES[0][0], height: SIZES[0][1] });
        await followsWindow(tab, v, LIST.VMs);
        await tab.setViewportSize({ width: 1000, height: SIZES[0][1] });
    }
    await reloadList(tab, 'VMs', 0);
    await held('after a list reload');
    // Unraid reloads the list with the details its vmshow cookie names open: with none, the same columns
    await tab.context().clearCookies({ name: 'vmshow' });
    await reloadList(tab, 'VMs', 0);
    await held("after a list reload with each VM's details shut");
    // Lab's row alone: its middle cell spans the columns no VM's row sizes
    await everyEntryInAFolder(tab, v, 'VMs', async () => {
        await reloadList(tab, 'VMs', 0);
        if (!(await allInFolder(tab, 'VMs', where))) return;
        await lined(`with every VM in ${folder} and ${folder} shut`);
    });
}

// A folder taller than the row it passes, dragged by its handle: Lab a place down, to the end and back to the top; Media, its preview on
// more lines, to the top and back. After each the page draws that order, no row missing, and again once loaded anew
async function foldersDrag(tab, v) {
    const { page } = v, list = LIST[page], id = FILL[page].id, row = `${list} > tr.folder-id-${id}`;
    const entries = tab.locator(`${list} > tr.sortable:visible`);
    const names = () => tab.evaluate(([l, c]) => window.fv3Test.tableRows(l, c), page === 'Docker' ? ['docker_list', 'ct-name'] : ['kvm_list', 'vm-name']);
    const drawn = async () => {
        await load(tab, v);
        await waitEvents(tab, DRAWN[page]).catch(() => { throw new Error(`FV3 did not finish drawing within 20 s (${DRAWN[page].join(', ')})`); });
        return settled(tab, READ[page]);
    };
    // Past the second entry's middle, or 15 px past the list's first or last
    const second = async () => { const b = await entries.nth(1).boundingBox(); return b.y + b.height * 0.75; };
    const top = async () => (await entries.first().boundingBox()).y - 15;
    const end = async () => { const b = await entries.last().boundingBox(); return b.y + b.height + 15; };
    const order = (rows) => (page === 'VMs' ? { rows, details: WANT.VMs.shut.details } : rows);
    const move = async (what, to, rows) => {
        // Unraid saves the order, then FV3 its copy of it
        const saved = tab.waitForResponse((r) => r.url().includes('/update_order.php'), { timeout: 10000 }).catch(() => null);
        let held;
        await draggedRow(tab, row, async () => { held = await names(); }, to);
        check(held.length === rows.length, `${v.where}: ${what}, held there, the list shows ${JSON.stringify(held)}, not all ${rows.length} of its entries`);
        const got = await settled(tab, READ[page]);
        if (!check(same(got, order(rows)), `${v.where}: ${what}, the list is ${JSON.stringify(got)}, not ${JSON.stringify(order(rows))}`)) return false;
        if (!check(await saved, `${v.where}: ${what}, no new order was saved within 10 s`)) return false;
        const again = await drawn();
        return check(same(again, order(rows)), `${v.where}: ${what}, the page loaded anew lists ${JSON.stringify(again)}, not ${JSON.stringify(order(rows))}`);
    };
    await tab.setViewportSize({ width: SIZES[0][0], height: SIZES[0][1] });
    if (page === 'VMs') {
        const [lab, ha, win] = WANT.VMs.shut.rows;
        const reorder = await savedOrder(v, page);
        if (!reorder) return;
        try {
            await drawn();
            if (!await move('Lab dragged a place down', second, [ha, lab, win])) return;
            if (!await move('Lab dragged past the last VM', end, [ha, win, lab])) return;
            if (!await move('Lab dragged past the first VM', top, [lab, ha, win])) return;
            const open = (l) => [...document.querySelectorAll(`${l} > tr[child-id] table`)].filter((t) => t.getClientRects().length).length;
            await press(entries.nth(1).locator('a[onclick*="toggle_id"]').first(), `${ha}'s name`);
            if (!check(await settled(tab, open, list) === 1, `${v.where}: ${ha}'s name did not open its details`)) return;
            // Unraid hides a dragged VM's own details while it is held
            await draggedRow(tab, `${list} > tr.sortable:not(.folder)`, async () => check(await tab.evaluate(open, list) === 0, `${v.where}: ${ha}'s open details stay behind while it is dragged`));
            check(await settled(tab, open, list) === 1, `${v.where}: ${ha} let go in its own place lost its open details`);
        } finally {
            await reorder().catch((e) => check(false, `${v.where}: ${e.message}`));
        }
        return;
    }
    await everyEntryInAFolder(tab, v, page, async (saveSettings) => {
        await saveSettings({ preview_overflow: 1, preview_text_width: '400px' }, "Media's preview on more lines");
        const [spare, media, tools] = FILLED.Docker;
        await drawn();
        const [first, tall] = [await entries.first().boundingBox(), await tab.locator(row).boundingBox()];
        if (!check(tall.height > first.height * 1.5, `${v.where}: Media's row is ${tall.height} px tall, not well over the first row's ${first.height} px`)) return;
        if (!await move('Media dragged past the first folder', top, [media, spare, tools])) return;
        await move('Media dragged a place down', second, [spare, media, tools]);
    });
}

// Each shown VM's details opened by its name link, one link a VM (a folder's preview repeats its members' links), pressed only where shut:
// Unraid reopens them on each load (its vmshow cookie). Gives each one's row id and link; null, a failed check, where one stays shut
async function openEachDetails(tab, where) {
    const names = tab.locator('#kvm_list a[onclick*="toggle_id"]');
    const count = await names.count();
    const rows = [], links = [];
    for (let i = 0; i < count; i++) {
        if (!(await names.nth(i).isVisible())) continue;
        const row = /toggle_id\("([^"]+)"\)/.exec(await names.nth(i).getAttribute('onclick'))?.[1] ?? `VM name ${i + 1}'s row`;
        if (rows.includes(row)) continue;
        rows.push(row);
        links.push(names.nth(i));
        if (!(await tab.evaluate((id) => !!document.getElementById(id)?.getClientRects().length, row))) await press(names.nth(i), `VM name ${i + 1}'s details link`);
    }
    // Every shown VM, not only those whose name link was found: its details row (child-id) follows its row
    const missed = await tab.evaluate((ids) => [...document.querySelectorAll('#kvm_list > tr:not(.folder):not([child-id])')]
        .filter((tr) => tr.getClientRects().length && tr.querySelector(':scope > td.vm-name'))
        .filter((tr) => !(tr.nextElementSibling?.hasAttribute('child-id') && ids.includes(tr.nextElementSibling.id)))
        .map((tr) => tr.querySelector(':scope > td.vm-name span.inner a')?.textContent.trim() || 'a VM'), rows);
    if (!check(!missed.length, `${where}: ${missed.join(', ')} had no name link that opens its details`)) return null;
    const shut = await settled(tab, (ids) => ids.filter((id) => !document.getElementById(id)?.querySelector('table')?.getClientRects().length), rows);
    return check(!shut.length, `${where}: ${shut.join(', ')} of ${rows.length} VM details did not open from their name links`) ? { rows, links } : null;
}

// Each shown VM's details opened as a user opens them, by its name, then the first shut again, so the rest move one row: the list
// keeps its stripes, the gap under each opened details their table's colour, the details' rows Unraid's own
async function vmDetailStripes(tab, v) {
    const listColours = () => [...document.querySelectorAll('#kvm_list > tr:not([child-id])')].filter((r) => r.getClientRects().length).map((r) => getComputedStyle(r).backgroundColor);
    const before = await settled(tab, listColours);
    const opened = await openEachDetails(tab, v.where);
    if (!opened) return;
    const { rows, links } = opened;
    let stripes = await settled(tab, vmStripes);
    check(!stripes, `${v.where}: with each shown VM's details open, ${stripes}`);
    let colours = await settled(tab, listColours);
    check(same(colours, before), `${v.where}: opening each shown VM's details restriped the list from ${JSON.stringify(before)} to ${JSON.stringify(colours)}`);
    await press(links[0], `${rows[0]}'s details link again`);
    if (!check(await settled(tab, (id) => !document.getElementById(id)?.getClientRects().length, rows[0]), `${v.where}: ${rows[0]}'s details did not shut from its name link`)) return;
    stripes = await settled(tab, vmStripes);
    check(!stripes, `${v.where}: with ${rows[0]}'s details shut again and the rest open, ${stripes}`);
    colours = await settled(tab, listColours);
    check(same(colours, before), `${v.where}: ${rows[0]}'s details shut again restriped the list from ${JSON.stringify(before)} to ${JSON.stringify(colours)}`);
}

// Each toggle style saved, its folder opened: each shown autostart label beside its switch and in its cell, Docker's Media (mixed)
// in the style's off track with a knob in its On colour, app-b's hidden On in Autostart's width
async function toggleStyles(tab, v) {
    const [folder, opened, open] = OPEN[v.page];
    await withCssTool(v, async (saveStyle) => {
        for (const [toggle, onPart] of Object.entries(TOGGLES)) {
            await saveStyle({ toggle_style: toggle }, `the ${toggle} toggle style`);
            await load(tab, v);
            await waitEvents(tab, DRAWN[v.page]).catch(() => { throw new Error(`FV3 did not finish drawing within 20 s (${DRAWN[v.page].join(', ')})`); });
            await open(tab);
            await waitEvents(tab, opened).catch(() => { throw new Error(`${folder} did not open within 20 s (${opened.join(', ')})`); });
            const drawn = await settled(tab, () => document.body.getAttribute('data-fv3-toggle') || '');
            if (!check(drawn === toggle, `${v.where}: the ${toggle} toggle style is saved, but the page draws ${drawn || "Unraid's own"}`)) continue;
            const wrong = await settled(tab, switchLines, [LIST[v.page], v.page === 'Docker' ? MEDIA : null, onPart]);
            check(!wrong, `${v.where}, the ${toggle} toggle style, ${folder} open: ${wrong}`);
            if (v.page !== 'Docker') continue;
            const unfit = await tab.evaluate(hiddenLabelFits, 'app-b');
            check(!unfit, `${v.where}, the ${toggle} toggle style, ${folder} open: ${unfit}`);
        }
    });
}

// The CSS tool's Chevron color, saved for one page and then in a preset: the folder button's arrow takes it. Under the pointer the
// arrow is the button's own text colour, and so it is at the default
async function arrowColours(tab, v) {
    const page = v.page === 'Docker' ? 'docker' : 'vm', id = v.page === 'Docker' ? MEDIA : LAB, picked = 'rgb(1, 200, 3)';
    const button = tab.locator(`button.dropDown-${id}`);
    const colours = () => settled(tab, (sel) => {
        const b = document.querySelector(sel);
        return { arrow: getComputedStyle(b.querySelector('i')).color, text: getComputedStyle(b).color, hovered: b.matches(':hover') };
    }, `button.dropDown-${id}`);
    await withCssTool(v, async (saveStyle) => {
        for (const [what, style, want] of [
            ['at the default', {}, null],
            ['set for this page', { [page]: { 'fv3-chevron-color': picked } }, picked],
            ['in a preset', { page_presets: { [page]: 'Mine' }, page_values: { [page]: { 'fv3-chevron-color': picked, 'fv3-toggle-color': 'rgb(9, 9, 99)' } } }, picked],
        ]) {
            const where = `${v.where}, Chevron color ${what}`;
            await saveStyle(style, `Chevron color ${what}`);
            await tab.mouse.move(0, 0);
            await load(tab, v);
            await waitEvents(tab, DRAWN[v.page]).catch(() => { throw new Error(`FV3 did not finish drawing within 20 s (${DRAWN[v.page].join(', ')})`); });
            const still = await colours();
            check(!still.hovered && still.arrow === (want || still.text), `${where}: the arrow is ${still.arrow}, the button's text ${still.text}`);
            check(want === null || still.text !== want, `${where}: the button's text is the arrow's colour too, so this view proves nothing`);
            await button.hover();
            const under = await colours();
            check(under.hovered && under.arrow === under.text, `${where}, under the pointer: the arrow is ${under.arrow}, the button's text ${under.text}`);
        }
    });
    await tab.mouse.move(0, 0);
}

// The CSS tool's Folder name max width: a closed folder's name on the Dashboard gets no more, in each layout that cuts names short.
// In a tab of its own, so nothing leaves the Dashboard: Unraid's beforeunload throws there without the API
async function nameRoom(drawn, v) {
    const tab = watched(await drawn.context().newPage(), v);
    await withCssTool(v, async (saveStyle) => {
        await saveStyle({ dashboard: { 'fv3-appname-max-width': '60px' } }, 'Folder name max width');
        await load(tab, v);
        await waitEvents(tab, DRAWN[v.page]).catch(() => { throw new Error(`FV3 did not finish drawing within 20 s (${DRAWN[v.page].join(', ')})`); });
        const layouts = LAYOUTS[THEMES.indexOf(v.theme)];
        for (const [i, id] of [MEDIA, LAB].entries()) {
            if (!['classic', 'embossed', 'inset'].includes(layouts[i])) continue;
            const room = await settled(tab, (f) => getComputedStyle(document.querySelector(`#folder-id-${f}`).closest('.folder-showcase-outer').querySelector('.fv3-folder-appname')).maxWidth, id);
            check(room === '60px', `${v.where}, ${layouts[i]} layout, Folder name max width 60px: the name may be ${room} wide`);
        }
    });
}

// Media is mixed as fake_unraid.sh saves it (app-a autostarts, app-b not). A click on its switch turns both on, app-b's own switch
// turns Media back to mixed. Its knob must sit where Unraid draws an On member's, and in the middle of the track when mixed
async function mixedAutostart(tab, where) {
    const read = () => settled(tab, autostartState, [MEDIA, ['app-a', 'app-b']]);
    const start = await read();
    if (start.error) throw new Error(`Media: ${start.error}`);
    const onKnob = start.members['app-a']?.knob, offKnob = start.members['app-b']?.knob;
    const want = (folder, label, appB) => ({ folder, label, beside: true, members: { 'app-a': { on: true, knob: onKnob }, 'app-b': appB ? { on: true, knob: onKnob } : { on: false, knob: offKnob } } });
    const mixed = want({ on: false, mixed: true, knob: 0 }, 'Mix', false);
    if (!check(same(start, mixed) && onKnob !== offKnob, `${where}: Media's autostart switch is drawn as ${JSON.stringify(start)}, not mixed: ${JSON.stringify(mixed)}`)) return;
    // Media's own switch is redrawn once its members' saves end, not while one runs
    await Promise.all([tab.waitForResponse((r) => r.url().includes('/UpdateConfig.php'), { timeout: 10000 }),
        press(tab.locator(`#folder-${MEDIA}-auto ~ .switch-button-background`), "Media's autostart switch")]);
    const all = await read(), allOn = want({ on: true, mixed: false, knob: onKnob }, 'On', true);
    if (!check(same(all, allOn), `${where}: a click on Media's mixed autostart switch drew ${JSON.stringify(all)}, not ${JSON.stringify(allOn)}`)) return;
    await press(tab.locator('input.autostart[container="app-b"] ~ .switch-button-background'), "app-b's autostart switch");
    const back = await read();
    check(same(back, mixed), `${where}: app-b's autostart switched back off drew Media's as ${JSON.stringify(back)}, not mixed: ${JSON.stringify(mixed)}`);
}

// A save as the page posts it; anything but a 200, or an FV3 answer without FV3's header, stops the run
async function post(request, route, form, what) {
    const r = await request.post(`${base}${route}`, { form });
    if (r.status() !== 200 || (route.includes('folder.view3') && !r.headers()['x-fv3-answer'])) throw new Error(`${what}: status ${r.status()}, ${(await r.text()).slice(0, 200)}`);
}

// FV3's pass starts from: Media and the Dashboard with the advanced preview on, an empty folder, and the Docker card's collapse buttons
async function fv3Setup(request, token) {
    // Media as fake_unraid.sh saved it
    const saved = await request.get(`${base}/plugins/folder.view3/server/read.php?type=docker`);
    const media = saved.ok() ? (await saved.json())[MEDIA] : undefined;
    if (!media) throw new Error(`no Media folder to turn the advanced preview on: status ${saved.status()}`);
    await post(request, '/plugins/folder.view3/server/update.php', { type: 'docker', id: MEDIA, csrf_token: token,
        content: JSON.stringify({ ...media, settings: { ...media.settings, context: 2 } }) }, "Media's advanced preview");
    await post(request, '/plugins/folder.view3/server/update_settings.php', { key: 'dashboard_context', value: '2', csrf_token: token }, "the Dashboard's advanced preview");
    await post(request, '/plugins/folder.view3/server/update_settings.php', { key: 'dashboard_docker_expand_toggle', value: 'yes', csrf_token: token }, "the Docker card's collapse buttons");
    // Named in characters a page must escape
    await post(request, '/plugins/folder.view3/server/create.php', { type: 'docker', csrf_token: token,
        content: JSON.stringify({ name: SPARE, icon: '', regex: '', containers: [], settings: { preview: 1 }, actions: [] }) }, 'the empty folder');
}

// Before the views: each hook's FV3 file still mentions it, and each endpoint is a webGUI file, called from Unraid's pages
// where FV3 intercepts it
function hookFiles(webgui) {
    for (const h of HOOKS) {
        const text = fs.existsSync(`${plugin}/${h.file}`) ? fs.readFileSync(`${plugin}/${h.file}`, 'utf8') : null;
        const gone = text === null ? [h.file] : tokens(h).filter((t) => !mentions(text, t));
        check(!gone.length, `hooks.js names ${h.file} for ${describe(h)}, but FV3 no longer has ${gone.join(', ')} there`);
    }
    const plugins = `${webgui}/emhttp/plugins`;
    const pages = fs.readdirSync(plugins, { recursive: true }).filter((f) => /\.(page|php|js)$/.test(f)).map((f) => [`/plugins/${f}`, fs.readFileSync(`${plugins}/${f}`, 'utf8')]);
    for (const h of HOOKS.filter((x) => x.url)) {
        const file = h.url.replace(/^\/webGui\//, '/plugins/dynamix/');
        if (!check(fs.existsSync(`${webgui}/emhttp${file}`), `Unraid ${version} lacks ${h.url}, which ${h.file} needs: ${h.loses}`) || !h.intercepts) continue;
        check(pages.some(([f, text]) => f !== file && text.includes(h.url)), `Unraid ${version}'s pages no longer call ${h.url}, which ${h.file} intercepts: ${h.loses}`);
    }
}

(async () => {
    const webgui = path.resolve(__dirname, '../..', tree || '');
    if (!fs.existsSync('/.dockerenv') || !fakeToken || !fs.existsSync(`${webgui}/emhttp`)) { console.error('Run browser_test.sh: this needs the fake Unraid it starts and its webGUI tree'); process.exit(2); }
    if (!ALONE) check(!fv3Unload.length, `FV3 adds an unload handler, which Chromium never runs: ${fv3Unload.join(', ')}`);
    // Chromium with its scrollbars, which Playwright hides: a list's own takes room from its rows
    const browser = await (kind === 'firefox' ? firefox.launch() : chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] }));
    const setup = await browser.newContext();
    const tab = await setup.newPage();
    admin = setup.request;
    const loaded = await tab.goto(`${base}/Docker`);
    if (loaded?.status() !== 200) throw new Error(`/Docker answered ${loaded?.status()}, so the setup could not read Unraid's token`);
    // lib.sh gives every fake this token and a real Unraid never has it, so no real server on this loopback is written to
    const token = await tab.evaluate(() => typeof csrf_token === 'string' ? csrf_token : '');
    if (token !== fakeToken) { console.error(`127.0.0.1 is not the fake Unraid browser_test.sh started (token "${token}")`); process.exit(2); }
    if (!ALONE) {
        // Without them only the width comparison is lost; FV3's pass still runs
        try { Object.assign(measured, JSON.parse(fs.readFileSync(MEASURED, 'utf8'))); } catch (e) { check(false, `the Unraid-alone pass left no measurements, so no widths are compared: ${e.message}`); }
        await fv3Setup(setup.request, token);
    }
    if (ALONE) hookFiles(webgui);
    let undrawn = 0;
    try {
        for (const [i, theme] of THEMES.entries()) {
            await display({ theme }, `the ${theme} theme`);
            if (!ALONE) for (const [card, layout] of [['docker', LAYOUTS[i][0]], ['vm', LAYOUTS[i][1]]]) {
                await post(setup.request, '/plugins/folder.view3/server/update_settings.php', { key: `dashboard_${card}_layout`, value: layout, csrf_token: token }, `the Dashboard's ${layout} ${card} card`);
            }
            fs.mkdirSync(`${shots}/${kind}`, { recursive: true });
            for (const size of SIZES) for (const page of ['Docker', 'VMs', 'Dashboard']) {
                undrawn = (await view(browser, kind, theme, size, page, ALONE ? aloneSteps : fv3Steps)) ? 0 : undrawn + 1;
                if (undrawn === 3) throw new Error(`3 views in a row ended before ${ALONE ? 'Unraid' : 'FV3'} drew, so the rest were not run`);
            }
        }
        // Last: what it removes is gone from this fake for good
        if (!ALONE) {
            await display({ theme: THEMES[0] }, `the ${THEMES[0]} theme`);
            for (const page of Object.keys(REMOVE)) await view(browser, kind, THEMES[0], SIZES[0], page, removeSteps);
        }
    } finally {
        // Each missing hook once, with the views it was missing from, also when the run stops early
        for (const [h, where] of lacking) check(false, `Unraid ${version} lacks ${describe(h)} on ${h.page} (${where.length} views, first ${where[0]}), which ${h.file} needs: ${h.loses}`);
    }
    await setup.close();
    await browser.close();
    if (ALONE) fs.writeFileSync(MEASURED, JSON.stringify(measured));
    const what = ALONE ? `Unraid alone has the ${HOOKS.filter((h) => applies(h, version)).length} hooks FV3 relies on, ${THEMES.length} themes at ${SIZES.length} widths in ${kind}`
        : `FV3's pages in ${kind}, ${THEMES.length} themes at ${SIZES.length} widths`;
    if (failures.length) {
        console.log(`FAILED [Unraid ${version}, ${kind}]: ${failures.length} of ${checks} checks (${ALONE ? 'Unraid alone' : "FV3's pages"}), each listed above`);
        process.exit(1);
    }
    console.log(`Unraid ${version}: ${what}, passed (${checks} checks)`);
})().catch((e) => {
    console.log(`FAILED [Unraid ${version}, ${kind}]: ${e.message.split('\n')[0]}${failures.length ? ` (after ${failures.length} failed checks, listed above)` : ''}`);
    process.exit(1);
});
