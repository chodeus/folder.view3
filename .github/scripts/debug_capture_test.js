// node .github/scripts/debug_capture_test.js — what the shipped debug.js and shared.js put in the debug file, in jsdom. Stubbed: fetch and its
// time limit, the download, blocked storage. Unraid's cookies, settings and drawn rows need a real page: browser_test.js debugTells
'use strict';
const { makePage } = require('./preview_pages_harness');

let failed = 0;
const want = (name, got, expected) => {
    const ok = JSON.stringify(got) === JSON.stringify(expected);
    if (!ok) failed++;
    console.log(`${ok ? 'ok' : 'FAIL'} ${name}${ok ? '' : ` — ${JSON.stringify(got)}, not ${JSON.stringify(expected)}`}`);
};

const UNRAID = { version: '7.3.6', display: { resize: '1' }, docker: null, vm: { USAGE: 'Y' } };
const ANSWERS = {
    'version.php': { status: 200, body: '2026.12.22\n' },
    'read_settings.php': { status: 200, body: '{"default_preview":"2"}' },
    'read_unraid_settings.php': { status: 200, body: JSON.stringify(UNRAID) },
    'read_error_log.php': { status: 200, body: '{"log":"[a line]"}' },
};

// The file fv3CaptureDebug downloads on this page, parsed; answers: what differs from ANSWERS, an Error to refuse the connection, null never to answer
const captured = async (page, source, answers = {}, prepare = () => {}, origin = undefined) => {
    const p = await makePage({ page, origin });
    const all = { ...ANSWERS, ...answers };
    p.w.fetch = async (url, { signal } = {}) => {
        const { status, body } = all[String(url).split('/').pop()] || { status: 404, body: '' };
        if (body === null) return new Promise((_, refuse) => signal?.addEventListener('abort', () => refuse(new Error('timed out'))));
        if (body instanceof Error) throw body;
        return { ok: status < 400, status, text: async () => body, json: async () => JSON.parse(body) };
    };
    let file = null;
    p.w.Blob = class { constructor(parts) { file = parts.join(''); } };
    p.w.URL.createObjectURL = () => 'blob:debug';
    p.w.URL.revokeObjectURL = () => {};
    prepare(p.w);
    await p.w.fv3CaptureDebug(source);
    return JSON.parse(file);
};
const four = ({ version, fv3Settings, unraidSettings, serverErrorLog }) => ({ version, fv3Settings, unraidSettings, serverErrorLog });

(async () => {
    const whole = { version: '2026.12.22', fv3Settings: { default_preview: '2' }, unraidSettings: UNRAID, serverErrorLog: '[a line]' };
    for (const [page, source] of [['docker', 'DOCKER'], ['vm', 'VM'], ['dashboard', 'DASHBOARD']]) {
        want(`${source}, debug mode off at load: FV3's version and settings, Unraid's and the error log are in the file`, four(await captured(page, source)), whole);
    }

    const refused = await captured('docker', 'DOCKER', { 'read_unraid_settings.php': { status: 200, body: new Error('connection refused') } });
    want("Unraid's settings not reached: the file says so and keeps the rest", four(refused), { ...whole, unraidSettings: '_fetchError: Error: connection refused' });
    const down = await captured('docker', 'DOCKER', { 'version.php': { status: 502, body: '' } });
    want("FV3's version not answered: the status is told", down.version, '_fetchError: HTTP 502');
    const told = await captured('docker', 'DOCKER', { 'read_error_log.php': { status: 500, body: '{"error":"error.log exists but could not be read"}' } });
    want("the error log unreadable: the server's own reason", told.serverErrorLog, '_fetchError: error.log exists but could not be read');
    let limit = null;
    const hung = await Promise.race([
        captured('docker', 'DOCKER', { 'read_settings.php': { status: 200, body: null } }, (w) => {
            w.AbortSignal.timeout = (ms) => { limit = ms; const c = new w.AbortController(); setTimeout(() => c.abort(), 20); return c.signal; };
        }),
        new Promise((done) => setTimeout(() => done({}), 3000)),
    ]);
    want("FV3's settings never answered: the file comes after 10 s, says so and keeps the rest", [limit, four(hung)], [10000, { ...whole, fv3Settings: '_fetchError: Error: timed out' }]);
    const page = { status: 200, body: '<!DOCTYPE html><title>Login</title>' };
    const signedOut = await captured('docker', 'DOCKER', Object.fromEntries(Object.keys(ANSWERS).map((file) => [file, page])));
    want('signed out, each endpoint answering the login page: an error each, never the page', four(signedOut),
        { version: '_fetchError: unexpected answer', fv3Settings: '_fetchError: unexpected answer', unraidSettings: '_fetchError: unexpected answer', serverErrorLog: '_fetchError: unexpected answer' });

    const styled = (css) => (w) => { const el = w.document.createElement('style'); el.textContent = css; w.document.head.append(el); };
    const kept = async (page, source, css) => (await captured(page, source, {}, styled(css))).env.foreignInlineStyles.map((s) => s.snippet);
    const far = `${'.other{color:red}'.repeat(40)} `;
    for (const [page, source, rule] of [['docker', 'DOCKER', '#docker_list td{padding:0}'], ['vm', 'VM', '#kvm_table td{padding:0}'], ['vm', 'VM', '#kvm_list td{padding:0}'],
        ['dashboard', 'DASHBOARD', 'tbody#docker_view td{padding:0}'], ['dashboard', 'DASHBOARD', 'tbody#vm_view td{padding:0}'], ['dashboard', 'DASHBOARD', 'table.dashboard td{padding:0}']]) {
        const got = await kept(page, source, far + rule);
        want(`${source}, another plugin's ${rule.split('{')[0]} rule far into its styles: the file shows it`, [got.length, !!got[0]?.includes(rule)], [1, true]);
    }
    want("another plugin's styles for its own page: left out", await kept('vm', 'VM', far), []);

    const state = async (prepare) => (await captured('vm', 'VM', {}, prepare)).env.pageState;
    want('a plain page: no translation, no dark-mode extension, storage works', (({ translated, darkReader, storage }) => [translated, darkReader, storage])((await state()).browser), [false, false, true]);
    want("Chrome's translated page is told", (await state((w) => w.document.documentElement.classList.add('translated-ltr'))).browser.translated, true);
    want("Edge's translated page is told", (await state((w) => w.document.body.setAttribute('_msttexthash', '1'))).browser.translated, true);
    want('Dark Reader is told', (await state((w) => w.document.documentElement.setAttribute('data-darkreader-mode', 'dynamic'))).browser.darkReader, true);
    want('blocked storage is told', (await state((w) => { w.Storage.prototype.setItem = () => { throw new Error('blocked'); }; })).browser.storage, false);

    // The server's address as each browser has it, and the texts beside it that must stay
    const script = '/plugins/folder.view3/scripts/shared.js?v=1766000000';
    const icon = '/plugins/folder.view3/images/a-long-icon-name-for-a-folder.png';
    for (const [origin, other] of [
        ['http://tower.local', 'http://tower.local.lan/'],
        ['http://tower', 'http://tower-2/'],
        ['http://192.168.1.5', 'http://192.168.1.50/'],
        ['http://[fd00::5]', 'http://[fd00::50]/'],
        [`https://192-168-1-5.${'0a1b2c3d4e'.repeat(4)}.myunraid.net:8443`, 'https://192-168-1-6.example.net/'],
    ]) {
        const { protocol, host, hostname } = new URL(origin);
        const file = await captured('docker', 'DOCKER', {}, (w) => {
            w.performance.getEntriesByType = (type) => (type === 'resource' ? [{ name: origin + script, startTime: 1, responseEnd: 2 }] : []);
            w.FV3_DEBUG = true;
            const row = w.document.createElement('div');
            row.innerHTML = `<img src="${origin}${icon}">`;
            w.fv3RecordIconLoads(row);
            row.firstChild.dispatchEvent(new w.Event('load'));
            w.fv3DebugPayloads.DOCKER = JSON.stringify({ folders: { a: { name: 'Tower', webui: `${protocol}//${hostname}:32400/web`, other, socket: `${origin.replace('http', 'ws')}/graphql`, note: `line\n${origin}` } } });
        }, origin);
        const { webui, socket, note, ...stays } = file.DOCKER.folders.a;
        want(`opened at ${host}: FV3's files and icons are paths in the debug file`, [file.env.perf.resources.map((r) => r.name), [...new Set(file.env.iconLoads.map((r) => r.src))]], [[script], [icon]]);
        want(`opened at ${host}: the address is [server] in other URLs to it`, [webui, note, socket], [`${protocol}//[server]:32400/web`, `line\n${origin.replace(hostname, '[server]')}`, `${origin.replace('http', 'ws').replace(hostname, '[server]')}/graphql`]);
        want(`opened at ${host}: a folder's name and another server's address stay`, stays, { name: 'Tower', other });
    }

    console.log(failed ? `\n${failed} FAILED` : '\nall passed');
    process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
