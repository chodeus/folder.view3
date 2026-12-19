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

    // A reload holds the page at its height until its list is drawn. jsdom lays nothing out, so the page's height is given
    const folders = { lab: vm('vm-a') };
    const vmPage = async (settled = true) => {
        const p = await drawVms({ folders, names: ['vm-a', 'vm-b'], prefs: ['folder-lab', 'vm-a', 'vm-b'] });
        // The page's first draw lets go of its own hold once its rows have settled
        if (settled) await p.tick(1000);
        Object.defineProperty(p.w.document.documentElement, 'scrollHeight', { configurable: true, get: () => 2000 });
        // Unraid's VM list request: the list lands when the test says
        const land = p.w.loadlist_original;
        p.w.loadlist_original = () => {};
        const outcomes = (o) => (p.w.fv3DrawLog || []).filter((d) => d.outcome === o).length;
        return { p, land, outcomes, held: () => p.w.document.documentElement.style.minHeight };
    };
    // read.php as the test answers it: refused, or held until the test answers it with the folders
    const folderData = (p, refuse) => {
        const get = p.$.get;
        const waiting = [];
        p.$.get = (url) => {
            if (!url.includes('/read.php?')) return get(url);
            const d = p.$.Deferred();
            if (refuse) d.reject({ status: 500 }); else waiting.push(() => d.resolve(JSON.parse(JSON.stringify(folders))));
            return d;
        };
        return waiting;
    };

    {
        const { p, land, outcomes, held } = await vmPage();
        folderData(p, true);
        p.g('loadlist()');
        const during = held();
        land();
        p.g('fv3DrawList()');
        for (let i = 0; i < 20 && !outcomes('failed'); i++) await p.tick(100);
        await p.tick(1000);
        // The user is told twice: the banner for the failed read, the console for the draw it stopped
        const errors = p.errors.filter((e) => !/Could not load folder data|VM: folder rendering failed/.test(e));
        check('VMs: a draw that fails lets go of the height its reload held', during === '2000px' && outcomes('failed') === 1 && held() === '' && !errors.length,
            `during=${during} failed=${outcomes('failed')} after=${held()} errors=${errors.join('; ')}`);
    }

    {
        // Within a second of the page's first draw, its hold is still on at the height the page had before its list
        const { p, held } = await vmPage(false);
        const first = held();
        p.g('loadlist()');
        check("VMs: a reload while an earlier reload's hold is still on holds the page at its height now", first === '0px' && held() === '2000px' && !p.errors.length,
            `the first hold ${first}, after the reload ${held()} errors=${p.errors.join('; ')}`);
    }

    {
        const { p, held } = await vmPage();
        p.g('loadlist()');
        await p.tick(29000);
        const still = held();
        await p.tick(1000);
        check('VMs: a reload whose list never lands lets go of the height after 30 s', still === '2000px' && held() === '' && !p.errors.length,
            `at 29 s ${still}, at 30 s ${held()} errors=${p.errors.join('; ')}`);
    }

    {
        const { p, land, outcomes, held } = await vmPage();
        const answer = folderData(p, false);
        p.g('loadlist()');
        land();
        p.g('fv3DrawList()');
        await p.tick(100);
        // A second reload while the first list's draw waits for its folder data
        p.g('loadlist()');
        answer[0]();
        for (let i = 0; i < 20 && outcomes('drawn') < 2; i++) await p.tick(100);
        const between = held();
        land();
        p.g('fv3DrawList()');
        answer[1]();
        for (let i = 0; i < 20 && outcomes('drawn') < 3; i++) await p.tick(100);
        const settling = held();
        await p.tick(1000);
        check("VMs: a reload during a draw holds the height until that reload's own list is drawn and its rows have settled", between === '2000px' && settling === '2000px' && outcomes('drawn') === 3 && held() === '' && !p.errors.length,
            `after the first draw ${between}, right after the second ${settling}, a second later ${held()} draws=${outcomes('drawn')} errors=${p.errors.join('; ')}`);
    }

    {
        const { p, land, outcomes, held } = await vmPage();
        const answer = folderData(p, false);
        p.g('loadlist()');
        land();
        p.g('fv3DrawList()');
        await p.tick(100);
        // While that draw waits for its folder data: a reload whose list lands, then one whose list is still to come
        p.g('loadlist()');
        land();
        p.g('fv3DrawList()');
        p.g('loadlist()');
        answer[0]();
        for (let i = 0; i < 20 && outcomes('drawn') < 2; i++) await p.tick(100);
        await p.tick(1000);
        const waiting = held();
        land();
        p.g('fv3DrawList()');
        answer[1]();
        answer[2]();
        for (let i = 0; i < 20 && outcomes('drawn') < 3; i++) await p.tick(100);
        await p.tick(1000);
        check("VMs: a reload begun after another reload's list landed holds the height until its own list is drawn", waiting === '2000px' && outcomes('drawn') === 3 && held() === '' && !p.errors.length,
            `while its list was to come ${waiting}, after its draw ${held()} draws=${outcomes('drawn')} errors=${p.errors.join('; ')}`);
    }

    done();
})();
