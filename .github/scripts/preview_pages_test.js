// node .github/scripts/preview_pages_test.js — the advanced preview's CPU/MEM on the Docker page and the Dashboard, through the real page scripts in jsdom (npm ci in this folder first)
'use strict';
const { makePage, drawVms, fakeSwitchButton, check, done, read } = require('./preview_pages_harness.js');

const A = 'a0a0a0a0a0a0';
const B = 'b0b0b0b0b0b0';
const HOST = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const LOAD = `${B};0.09%;223.2MiB / 125.6GiB\n${A};121.48%;9.776GiB / 125.6GiB\n`;
const loads = (p) => p.gets.filter((g) => g.url.includes('docker_load.php'));
const near = (a, b) => Math.abs(a - b) < 1e-6;
const next = (ws, rawId, cpu) => ws.onmessage({ data: JSON.stringify({ type: 'next', id: 'fv3-stats', payload: { data: { dockerContainerStats: { id: rawId, cpuPercent: cpu, memUsage: '9.776GiB / 125.6GiB' } } } }) });
// The container's own row, earlier in the page than the popup, as on Unraid's Docker tab
const addRow = (p, id) => p.$(`<table><tr><td><span class="cpu-${id}">0%</span><div class="usage-disk mm"><span id="cpu-${id}" style="width:0"></span><span></span></div><span class="mem-${id}">0 / 0</span></td></tr></table>`).prependTo(p.w.document.body);

(async () => {
    // Dashboard, no API: polling docker_load.php feeds the popup's text, bar and graph, only while it is open
    {
        const p = await makePage({ page: 'dashboard', api: false, answers: { 'docker_load.php': 'manual' } });
        p.g('fv3InitDashboardStats()');
        await p.tick(0);
        check('Dashboard, no API: threads read from cpu.php', p.g('fv3CpuThreads') === 20, p.g('fv3CpuThreads'));
        check('Dashboard, no API: nothing polled while no preview is open', loads(p).length === 0, loads(p).length);
        const tip = p.attach(p.ct(A));
        tip.open();
        await p.tick(0);
        check('Dashboard, no API: opening a preview polls once', loads(p).length === 1, loads(p).length);
        loads(p)[0].d.resolve(LOAD);
        await p.tick(0);
        const c = p.cell(tip, A);
        check('Dashboard, no API: CPU text is the share of all threads', c.cpu === '6.07%', c);
        check('Dashboard, no API: MEM text at two decimals', c.mem === '9.78 GiB / 125.60 GiB', c);
        check('Dashboard, no API: the bar follows the text', c.bar === '6.07%', c);
        const cpu = p.samples[A].CPU;
        check('Dashboard, no API: one graph sample, the same share', cpu.length === 1 && near(cpu[0].y, 121.48 / 20), cpu);
        await p.tick(1000);
        check('Dashboard, no API: the next poll a second after the answer', loads(p).length === 2, loads(p).length);
        tip.close();
        loads(p)[1].d.resolve(LOAD);
        await p.tick(5000);
        check('Dashboard, no API: polling stops once the preview closes', loads(p).length === 2, loads(p).length);
        check('Dashboard, no API: no page errors', p.errors.length === 0, p.errors);
    }

    // Overlapping opens and closes never run two polling chains
    {
        const p = await makePage({ page: 'dashboard', api: false, answers: { 'docker_load.php': () => LOAD } });
        p.g('fv3InitDashboardStats()');
        await p.tick(0);
        const ta = p.attach(p.ct(A));
        const tb = p.attach(p.ct(B));
        ta.open(); tb.open();
        await p.tick(0);
        ta.close();
        await p.tick(300);
        ta.open();
        await p.tick(0);
        tb.ready();
        await p.tick(0);
        const before = loads(p).length;
        await p.tick(10000);
        const per = loads(p).length - before;
        check('one chain: about one request a second over 10 s', per >= 9 && per <= 11, per);
        ta.close(); tb.close();
        const after = loads(p).length;
        await p.tick(5000);
        check('one chain: closing both stops polling', loads(p).length - after <= 1, loads(p).length - after);
    }

    // A preview opened before the API check settles still gets polled once it does
    {
        const p = await makePage({ page: 'dashboard', api: false, answers: { 'docker_load.php': () => LOAD } });
        p.g('fv3InitDashboardStats()');
        const tip = p.attach(p.ct(A));
        tip.open();
        await p.tick(0);
        check('early open: polling starts once the check says no API', loads(p).length >= 1, loads(p).length);
        tip.close();
    }

    // Dashboard with the API: the stream feeds the popup, the clear-screen id still matches, an error falls back to polling
    {
        const p = await makePage({ page: 'dashboard', api: true, answers: { 'docker_load.php': () => LOAD } });
        p.g('fv3InitDashboardStats()');
        await p.tick(0);
        check('Dashboard, API: one WebSocket opened', p.sockets.length === 1, p.sockets.length);
        const ws = p.sockets[0];
        ws.readyState = 1; ws.onopen();
        const tip = p.attach(p.ct(A));
        tip.open();
        await p.tick(0);
        check('Dashboard, API: no polling while the stream is up', loads(p).length === 0, loads(p).length);
        next(ws, `${HOST}:\u001b[J\u001b[H${A}1111111111111111111111111111111111111111111111111111`, 121.48);
        await p.tick(0);
        const c = p.cell(tip, A);
        check('Dashboard, API: the clear-screen id reaches its popup', c.cpu === '6.07%' && c.bar === '6.07%', c);
        ws.onerror();
        await p.tick(0);
        check('Dashboard, API: a stream error falls back to polling the open preview', loads(p).length === 1, loads(p).length);
        next(ws, `${HOST}:${A}`, 50);
        await p.tick(0);
        check('Dashboard, API: the dead stream adds no samples after the fallback', p.samples[A].CPU.every((s) => s.y !== 2.5), p.samples[A].CPU);
        tip.close();
    }

    // The subscription ending, by error or quietly, falls back to polling
    for (const [kind, msg] of [['error', { type: 'error', id: 'fv3-stats', payload: [{ message: 'Cannot query field dockerContainerStats' }] }], ['complete', { type: 'complete', id: 'fv3-stats' }]]) {
        const p = await makePage({ page: 'dashboard', api: true, answers: { 'docker_load.php': () => LOAD } });
        p.g('fv3InitDashboardStats()');
        await p.tick(0);
        const ws = p.sockets[0];
        ws.readyState = 1; ws.onopen();
        const tip = p.attach(p.ct(A));
        tip.open();
        await p.tick(0);
        ws.onmessage({ data: JSON.stringify(msg) });
        await p.tick(3000);
        check(`subscription ${kind}: the open preview falls back to polling`, loads(p).length >= 1, loads(p).length);
        tip.close();
    }

    // A hung /graphql times out instead of holding up stats
    {
        const p = await makePage({ page: 'dashboard', graphqlHangs: true, answers: { 'docker_load.php': () => LOAD } });
        p.g('fv3ApiAvailable = null');
        p.g('fv3InitDashboardStats()');
        await p.tick(0);
        const tip = p.attach(p.ct(A));
        tip.open();
        await p.tick(3000);
        check('/graphql hung: nothing yet before the timeout', loads(p).length === 0, loads(p).length);
        await p.tick(2000);
        check('/graphql hung: the open preview is polled after the timeout', loads(p).length >= 1, loads(p).length);
        tip.close();
    }

    // cpu.php failing once is asked again, so the share is not divided by 1 for the page's life
    {
        let fails = 1;
        const p = await makePage({ page: 'dashboard', api: false, answers: { 'cpu.php': () => (fails-- > 0 ? new Error('boom') : '20'), 'docker_load.php': () => LOAD } });
        p.g('fv3InitDashboardStats()');
        await p.tick(0);
        check('cpu.php down: stats still start (divisor 1 for now)', p.g('fv3CpuThreads') === 1, p.g('fv3CpuThreads'));
        await p.tick(10000);
        check('cpu.php down: asked again 10 s later', p.gets.filter((g) => g.url.includes('cpu.php')).length === 2);
        const tip = p.attach(p.ct(A));
        tip.open();
        await p.tick(0);
        check('cpu.php down: once answered, the popup shows the real share', p.cell(tip, A).cpu === '6.07%', p.cell(tip, A));
        tip.close();
    }

    // cpu.php answering 200 with no usable count is retried, not cached as a divisor of 1
    for (const bad of ['0', 'oops', '']) {
        let first = true;
        const p = await makePage({ page: 'dashboard', api: false, answers: { 'cpu.php': () => (first ? (first = false, bad) : '20'), 'docker_load.php': () => LOAD } });
        p.g('fv3InitDashboardStats()');
        await p.tick(10000);
        const asked = p.gets.filter((g) => g.url.includes('cpu.php')).length;
        check(`cpu.php answers ${JSON.stringify(bad)}: asked again, then the real count is used`, asked === 2 && p.g('fv3CpuThreads') === 20, { asked, threads: p.g('fv3CpuThreads') });
    }

    // A failed reading (docker_load.php 503) draws nothing rather than a 0 for a running container
    {
        let fail = false;
        const p = await makePage({ page: 'dashboard', api: false, answers: { 'docker_load.php': () => (fail ? new Error('503') : LOAD) } });
        p.g('fv3InitDashboardStats()');
        await p.tick(0);
        const tip = p.attach(p.ct(A));
        tip.open();
        await p.tick(0);
        fail = true;
        await p.tick(3000);
        const ys = p.samples[A].CPU.map((s) => s.y);
        check('failed reading: no 0 drawn for a running container', ys.length >= 1 && !ys.includes(0), ys);
        tip.close();
    }

    // Docker page, no API: FV3 writes the popup from Unraid's feed, in the user's number format; Unraid's handler keeps to its own row
    {
        const p = await makePage({ page: 'docker', api: false, unraidDivisor: 20, decimal: ',' });
        addRow(p, A);
        await p.tick(0);
        const tip = p.attach(p.ct(A));
        tip.open();
        await p.tick(0);
        p.nchan[0].emit('message', LOAD);
        await p.tick(0);
        const c = p.cell(tip, A);
        check('Docker, no API: popup text in the user\'s number format', c.cpu === '6,07%', c);
        check('Docker, no API: the popup bar reads the comma text', c.bar === '6.07%', c);
        check('Docker, no API: graph sample from the same feed', p.samples[A].CPU.length === 1 && near(p.samples[A].CPU[0].y, 121.48 / 20), p.samples[A].CPU);
        check('Docker, no API: Unraid\'s handler still writes its own row', p.$(`.cpu-${A}`).text() === '6,07%' && p.$(`#cpu-${A}`)[0].style.width === '6.07%');
        check('Docker, no API: no page errors', p.errors.length === 0, p.errors);
        tip.close();
    }

    // Docker page with the API: the stream alone feeds the popup
    {
        const p = await makePage({ page: 'docker', api: true, unraidDivisor: 20 });
        addRow(p, A);
        await p.tick(0);
        const ws = p.sockets[0];
        ws.readyState = 1; ws.onopen();
        const tip = p.attach(p.ct(A));
        tip.open();
        await p.tick(0);
        next(ws, `${HOST}:\u001b[J\u001b[H${A}11111111`, 121.48);
        p.nchan[0].emit('message', LOAD);
        await p.tick(0);
        check('Docker, API: one graph sample per stream message (Unraid\'s feed adds none)', p.samples[A].CPU.length === 1, p.samples[A].CPU);
        check('Docker, API: text and bar from the stream', p.cell(tip, A).cpu === '6.07%' && p.cell(tip, A).bar === '6.07%', p.cell(tip, A));
        const kept = p.g("[typeof fv3CpuCores === 'undefined' ? null : fv3CpuCores, typeof cpus === 'undefined' ? null : cpus]");
        check('Docker, API: fv3CpuCores and cpus are still there for extensions', kept[0] === 14 && kept[1] === 20, kept);
        tip.close();
    }

    // The start-up check: one small request, shared, and the slow CPU details hold nothing up
    {
        const asked = [];
        const p = await makePage({ page: 'docker', api: true, graphql: (query) => { asked.push(query); return /cpu/.test(query) ? new Promise(() => {}) : undefined; } });
        p.g('fv3DetectApi(); fv3DetectApi()');
        await p.tick(0);
        const probes = asked.filter((q) => /versions|release/.test(q));
        check('Docker, API: one start-up check for the page and all its callers', probes.length === 1, asked);
        check('Docker, API: the start-up check does not ask for the CPU', probes.every((q) => !/cpu/.test(q)), probes);
        check('Docker, API: live stats start while the CPU details are still out', p.sockets.length === 1 && p.g('fv3CpuCores') === null, p.sockets.length);
        const about = p.g('[window.fv3UnraidRelease, window.fv3UnraidTheme, fv3IsDarkTheme()]');
        check('Docker, API: release and theme come with the start-up check', about.join() === '7.3.4,black,true', about);
        check('Docker, API: no page errors', p.errors.length === 0, p.errors);
    }

    // An answer later than the 4 s limit: nothing waits for it, and it still counts
    {
        let answer;
        const p = await makePage({ page: 'docker', api: true, graphql: () => new Promise((resolve) => { answer = resolve; }) });
        const feeds = () => p.nchan[0].h.message.length;
        const own = feeds();
        await p.tick(3900);
        check('/graphql slow: before the limit the Docker page waits', feeds() === own, feeds());
        await p.tick(200);
        check("/graphql slow: past the limit the Docker page listens to Unraid's own stats feed", feeds() === own + 1, feeds());
        let told;
        p.w.fv3DetectApi().then((v) => { told = v; });
        await p.tick(0);
        check('/graphql slow: a caller past the limit is told at once, without a second wait', told === null, told);
        answer();
        await p.tick(0);
        check('/graphql slow: the late answer counts', p.g('fv3ApiAvailable') === true, p.g('fv3ApiAvailable'));
        check('/graphql slow: no page errors', p.errors.length === 0, p.errors);
    }

    // The VMs page asks only once, so a late answer is its only way to the API's Reset
    {
        let answer;
        const folder = { name: 'Lab', icon: '', regex: '', containers: ['vm-a'], settings: { preview: 1 }, actions: [] };
        const p = await drawVms({ folders: { lab: folder }, names: ['vm-a'], prefs: ['folder-lab', 'vm-a'], states: { 'vm-a': 'running' }, api: true, graphql: () => new Promise((resolve) => { answer = resolve; }) });
        const menu = () => { let texts = []; p.w.context = { settings() {}, destroy() {}, attach: (_, items) => { texts = items.map((i) => i.text); } }; p.g("addVMFolderContext('lab')"); return texts; };
        await p.tick(6000);
        const before = menu();
        check('VMs page, /graphql slow: no Reset in the folder menu while the API has not answered', before.includes('stop') && !before.includes('reset'), before);
        answer();
        await p.tick(0);
        const after = menu();
        check('VMs page, /graphql slow: an answer after 6 s brings Reset to the folder menu', after.includes('reset'), after);
        check('VMs page, /graphql slow: no page errors', p.errors.length === 0, p.errors);
    }

    // Hybrid CPU (6P+8E: Unraid divides by 28, the CPU has 20 threads): the popup's text agrees with its graph, not with Unraid's row
    {
        const p = await makePage({ page: 'docker', api: false, unraidDivisor: 28, cpuPhp: '20' });
        addRow(p, A);
        await p.tick(0);
        const tip = p.attach(p.ct(A));
        tip.open();
        await p.tick(0);
        p.nchan[0].emit('message', LOAD);
        await p.tick(0);
        const c = p.cell(tip, A);
        const graph = p.samples[A].CPU[0].y;
        check('hybrid CPU: popup text agrees with its own graph', Math.abs(parseFloat(c.cpu) - graph) < 0.01, { text: c.cpu, graph });
        check('hybrid CPU: Unraid\'s row keeps Unraid\'s figure', p.$(`.cpu-${A}`).text() === '4.34%', p.$(`.cpu-${A}`).text());
        tip.close();
    }

    // Stats wait for cpu.php: a stream sample is never divided by 1
    {
        const p = await makePage({ page: 'docker', api: true, answers: { 'cpu.php': 'manual' } });
        addRow(p, A);
        await p.tick(0);
        check('cpu.php pending: the stream waits for the thread count', p.sockets.length === 0, p.sockets.length);
        p.gets.find((g) => g.url.includes('cpu.php')).d.resolve('20');
        await p.tick(0);
        const ws = p.sockets[0];
        ws.readyState = 1; ws.onopen();
        const tip = p.attach(p.ct(A));
        tip.open();
        await p.tick(0);
        next(ws, `${HOST}:${A}`, 121.48);
        await p.tick(0);
        check('cpu.php answered: the first sample is the thread share', near(p.samples[A].CPU[0].y, 121.48 / 20), p.samples[A].CPU);
        tip.close();
    }

    // A hung cpu.php times out instead of holding up stats, and is asked again
    {
        const p = await makePage({ page: 'docker', api: true, answers: { 'cpu.php': 'manual' } });
        await p.tick(9000);
        check('cpu.php hung: stats still wait before the timeout', p.sockets.length === 0, p.sockets.length);
        await p.tick(1000);
        check('cpu.php hung: stats start once it times out', p.sockets.length === 1, p.sockets.length);
        await p.tick(10000);
        check('cpu.php hung: asked again 10 s after the timeout', p.gets.filter((g) => g.url.includes('cpu.php')).length === 2);
    }

    // A stream that goes quiet without an error (the API's collector stopping) falls back after 15 s; a live one never does
    {
        const p = await makePage({ page: 'docker', api: true });
        addRow(p, A);
        await p.tick(0);
        const ws = p.sockets[0];
        ws.readyState = 1; ws.onopen();
        const tip = p.attach(p.ct(A));
        tip.open();
        await p.tick(14000);
        check('Docker, silent stream: still on the stream before 15 s', p.g('fv3StatsState.transport') === 'websocket', p.g('fv3StatsState.transport'));
        await p.tick(1000);
        check('Docker, silent stream: falls back after 15 s of silence', p.g('fv3StatsState.transport') === 'sse', p.g('fv3StatsState.transport'));
        p.nchan[0].emit('message', LOAD);
        await p.tick(0);
        check('Docker, silent stream: Unraid\'s feed fills the graph after the fallback', p.samples[A].CPU.length === 1, p.samples[A].CPU);
        tip.close();
    }
    {
        const p = await makePage({ page: 'docker', api: true });
        await p.tick(0);
        const ws = p.sockets[0];
        ws.readyState = 1; ws.onopen();
        for (let i = 0; i < 15; i++) { next(ws, `${HOST}:${A}`, 10); await p.tick(2000); }
        check('Docker, live stream: no fallback while stats keep arriving', p.g('fv3StatsState.transport') === 'websocket' && p.g('fv3StatsState.fallbacks') === 0, [p.g('fv3StatsState.transport'), p.g('fv3StatsState.fallbacks')]);
    }
    {
        const p = await makePage({ page: 'dashboard', api: true, answers: { 'docker_load.php': () => LOAD } });
        p.g('fv3InitDashboardStats()');
        await p.tick(0);
        const ws = p.sockets[0];
        ws.readyState = 1; ws.onopen();
        const tip = p.attach(p.ct(A));
        tip.open();
        await p.tick(16000);
        check('Dashboard, silent stream: the open preview is polled after 15 s', loads(p).length >= 1, loads(p).length);
        tip.close();
    }

    // The stream dropping on the Docker page: Unraid's feed takes over the graph
    {
        const p = await makePage({ page: 'docker', api: true });
        addRow(p, A);
        await p.tick(0);
        const ws = p.sockets[0];
        ws.readyState = 1; ws.onopen();
        const tip = p.attach(p.ct(A));
        tip.open();
        await p.tick(0);
        ws.onerror();
        p.nchan[0].emit('message', LOAD);
        await p.tick(0);
        check('Docker, stream drop: the feed fills the graph after the fallback', p.samples[A].CPU.length === 1, p.samples[A].CPU);
        tip.close();
    }

    // Tooltipster closes the popup on a click in <body>; FV3 on one pressed and let go on <html>, the blank space below the page
    {
        const p = await makePage({ page: 'docker', api: true });
        const tip = p.attach(p.ct(A));
        const close = tip.close;
        let closes = 0;
        tip.close = () => { closes++; close(); };
        const html = p.w.document.documentElement;
        const send = (el, ...types) => types.forEach((type) => el.dispatchEvent(new p.w.MouseEvent(type, { bubbles: true })));
        const click = (el) => send(el, 'mousedown', 'mouseup', 'click');
        // As a browser can send it: a press let go elsewhere clicks what holds both elements
        const drag = (from, to) => { send(from, 'mousedown'); send(to, 'mouseup'); send(html, 'click'); };
        tip.open();
        click(tip.el);
        check('A click in the popup: FV3 leaves it open', closes === 0 && tip.el, closes);
        send(html, 'mousedown', 'mouseup');
        send(tip.el, 'click');
        check('A press on the scrollbar, which sends no click, then a key press on a link in the popup: it stays open', closes === 0 && tip.el, closes);
        drag(tip.el, html);
        check('Text dragged over in the popup and let go below the page: it stays open', closes === 0 && tip.el, closes);
        drag(html, tip.el);
        check('A drag from below the page let go in the popup: it stays open', closes === 0 && tip.el, closes);
        click(html);
        check('A click below the page: the popup closes', closes === 1 && !tip.el, closes);
        click(html);
        check('A click below the page once it is closed: FV3 no longer listens', closes === 1, closes);
        check('Clicks below the page: no page errors', p.errors.length === 0, p.errors);
    }

    // The popup's Autostart is the container's own row's, which Unraid saves on its change
    {
        const p = await makePage({ page: 'docker', switchButton: fakeSwitchButton });
        const row = p.$(`<table><tr class="folder-element"><td><span id="${A}"></span></td><td><input type="checkbox" id="${A}-auto" class="autostart"></td></tr></table>`).appendTo(p.w.document.body).find('.autostart');
        row.switchButton({ labels_placement: 'right', off_label: 'off', on_label: 'on' });
        const saves = [];
        row.on('change', (e) => saves.push(e.target.checked));
        const flip = (box) => p.$(box).siblings('.switch-button-background').click();
        // Autostart was on when the page read it, and has been switched off in the row since
        const tip = p.attach(p.ct(A));
        const open = () => { tip.open(); return tip.el.querySelector('.status-autostart input'); };
        check('The preview opens with the row\'s Autostart, and that saves nothing', open().checked === false && saves.length === 0, [tip.el.querySelector('.status-autostart').innerHTML, saves]);
        flip(open());
        check('Its switch turns the row\'s on, once', saves.join() === 'true', saves);
        tip.close();
        flip(row);
        check('Opened again after the row\'s was turned off, it is off too', open().checked === false && saves.join() === 'true,false', saves);
        flip(open());
        check('and a click on it turns the row\'s on', saves.join() === 'true,false,true' && row.prop('checked'), saves);
        const compose = p.ct(B);
        Object.assign(compose.info.State, { manager: 'composeman', Autostart: false });
        const other = p.attach(compose);
        other.open();
        check('A Compose container has no Autostart to switch', other.el.querySelector('.status-autostart').innerHTML === '\u2013', other.el.querySelector('.status-autostart').innerHTML);
        check('Autostart in the preview: no page errors', p.errors.length === 0, p.errors);
        // The Dashboard has no rows to save it through
        const dash = await makePage({ page: 'dashboard', switchButton: fakeSwitchButton });
        const shown = [true, false].map((Autostart, i) => {
            const c = dash.ct([A, B][i]);
            c.info.State.Autostart = Autostart;
            const t = dash.attach(c);
            t.open(); t.close(); t.open();
            return t.el.querySelector('.status-autostart').innerHTML;
        });
        check('The Dashboard\'s preview says whether it autostarts, with no switch that would save nothing', shown.join() === 'on,off', shown);
    }

    // Unraid 7.4 makes .tooltipster-content white-space: pre-line; the popup's markup is written over many lines
    for (const sheet of ['docker.css', 'dashboard.css']) {
        check(`${sheet}: the popup resets the tooltip's white-space`, /(^|\n)\.preview-outbox \{[^}]*white-space: normal;/.test(read(`styles/${sheet}`)));
    }

    done();
})().catch((e) => { console.error(e); process.exit(1); });
