// node .github/scripts/list_scroll_test.js — the Docker and VMs pages keep the reader's place when the list redraws (npm ci in this folder first)
'use strict';
const { drawDocker, drawVms, check, done } = require('./preview_pages_harness.js');

// The browser's scrolling, the boundary jsdom does not lay out: the page offset, scrollTo and the next paint
const scroller = (p, start) => {
    const s = { at: start, moves: [] };
    Object.defineProperty(p.w, 'scrollY', { configurable: true, get: () => s.at });
    p.w.scrollTo = (o) => { s.moves.push(o.top); s.at = o.top; };
    p.w.requestAnimationFrame = (fn) => p.w.setTimeout(fn, 16);
    return s;
};

(async () => {
    const setup = { folders: { f: { name: 'F', containers: ['m'], regex: '' } }, containers: ['a', 'm'], prefs: ['folder-f', 'm', 'a'] };

    for (const [label, start, userTo, jumpTo, want, moves] of [
        ['Docker: a redraw that moves the page puts it back', 600, 600, 40, 600, 1],
        ['Docker: a redraw that leaves the page alone scrolls nothing', 600, 600, 600, 600, 0],
        ['Docker: a page at the top is left at the top', 0, 0, 0, 0, 0],
        ['Docker: the reader scrolls while the folder data loads: the page stays where they went', 600, 900, 900, 900, 0],
        ['Docker: the reader scrolls while the folder data loads, then the redraw moves the page: it goes back where they went', 600, 900, 40, 900, 1],
    ]) {
        const page = await drawDocker(setup);
        const s = scroller(page.p, start);
        // The reader scrolls while the page waits for the folder data
        const load = page.p.w.fv3LoadFolderDefaults;
        page.p.w.fv3LoadFolderDefaults = async () => { s.at = userTo; return load(); };
        // The browser moves the page while the list is rebuilt, before FV3 draws its folders
        page.p.w.folderEvents.addEventListener('docker-pre-folders-creation', () => { s.at = jumpTo; });
        const built = await page.draw();
        await page.p.tick(100);
        check(label, built && s.at === want && s.moves.length === moves && !page.p.errors.length,
            `built=${built} at=${s.at} moves=${JSON.stringify(s.moves)} errors=${page.p.errors.join('; ')}`);
    }

    const vm = (n) => ({ name: 'Lab', icon: '', regex: '', containers: [n], settings: {}, hidden_preview: [], actions: [] });
    for (const [label, userTo, want] of [
        ['VMs: a redraw that moves the page puts it back', 450, 450],
        ['VMs: the reader scrolls while the folder data loads, then the redraw moves the page: it goes back where they went', 700, 700],
    ]) {
        const p = await drawVms({ folders: { lab: vm('vm-a') }, names: ['vm-a', 'vm-b'], prefs: ['folder-lab', 'vm-a', 'vm-b'] });
        const s = scroller(p, 450);
        const load = p.w.fv3LoadFolderDefaults;
        p.w.fv3LoadFolderDefaults = async () => { s.at = userTo; return load(); };
        p.w.folderEvents.addEventListener('vm-pre-folders-creation', () => { s.at = 15; });
        const drawn = () => (p.w.fv3DrawLog || []).filter((d) => d.outcome === 'drawn').length;
        const before = drawn();
        p.g('loadlist()');
        p.g('fv3DrawList()');
        for (let i = 0; i < 50 && drawn() === before && !p.errors.length; i++) await p.tick(100);
        await p.tick(100);
        check(label, drawn() > before && s.at === want && s.moves.length === 1 && !p.errors.length,
            `draws=${drawn() - before} at=${s.at} moves=${JSON.stringify(s.moves)} errors=${p.errors.join('; ')}`);
    }

    done();
})();
