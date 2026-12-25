// node .github/scripts/button_names_test.js — what a screen reader calls the folders' icons and arrows, the previews' icons and the banner's buttons on the Docker,
// VMs and Dashboard pages, drawn by the real page scripts in jsdom (npm ci in this folder first)
'use strict';
const { drawDocker, drawVms, drawDashboard, vmFolder, check, done } = require('./preview_pages_harness.js');

const NAME = 'Media "4K" <1>';
const spoken = (el) => el && `${el.tagName} ${el.getAttribute('aria-label')} ${el.getAttribute('aria-expanded')}`;
const icons = (p) => [...p.w.document.querySelectorAll('.folder-element-custom-btn a')].map((a) => a.getAttribute('aria-label')).join();
// The arrow as drawn, after a click and after another. jsdom runs no onclick attribute here, so its text is run
const arrow = (p) => {
    const button = p.w.document.querySelector('.folder-dropdown');
    return [spoken(button), ...[1, 2].map(() => { p.g(button.getAttribute('onclick')); return spoken(button); })].join(', ');
};
const icon = (p, id) => [...p.w.document.querySelectorAll('.folder-hand, .fv3-folder-hand')].filter((el) => el.id.endsWith(id)).map((el) => ['role', 'tabindex', 'aria-haspopup', 'aria-label'].map((at) => el.getAttribute(at)).join(' ')).join();
const MENU = (name) => `button 0 menu ${name}`;
const OPENS = ['false', 'true', 'false'].map((open) => `BUTTON ${NAME} ${open}`).join(', ');

(async () => {
    const docker = await drawDocker({
        folders: { m: { name: NAME, regex: '', containers: ['web'], settings: { preview: 1 } } },
        containers: ['web'], prefs: ['folder-m', 'web'], raw: { web: { info: { State: { WebUi: 'http://tower.local:80' } } } },
    });
    await docker.draw();
    check('Docker: a preview\'s icons say what they open, and of which container', icons(docker.p) === 'WebUI: web,Console: web,Logs: web', icons(docker.p));
    const dockerArrow = arrow(docker.p);
    check('Docker: a folder\'s arrow has the folder\'s name and says whether it is open', dockerArrow === OPENS, dockerArrow);

    check('Docker: a folder\'s icon is a button with its name, which the keyboard reaches and which opens a menu', icon(docker.p, 'm') === MENU(NAME), icon(docker.p, 'm'));

    const vms = await drawVms({ folders: { v: { ...vmFolder(NAME, ['win']), settings: { ...vmFolder('', []).settings, preview: 1 } } }, names: ['win'], prefs: ['folder-v', 'win'], states: { win: 'running' }, raw: { win: { logs: 'win.log', vnc_port: '5700' } } });
    check('VMs: the same for the preview\'s icons', icons(vms) === 'Console: win,Logs: win', icons(vms));
    const vmArrow = arrow(vms);
    check('VMs: and for the arrow', vmArrow === OPENS, vmArrow);

    check('VMs: and for the folder\'s icon', icon(vms, 'v') === MENU(NAME), icon(vms, 'v'));

    const dash = await drawDashboard({ settings: { dashboard_docker_layout: 'inset', dashboard_vm_layout: 'inset', dashboard_docker_expand_toggle: 'yes', dashboard_vm_expand_toggle: 'yes' } });
    dash.g("expandFolderDocker('d')");
    dash.g("expandFolderVM('v')");
    await dash.tick(1000);
    check('Dashboard: a folder\'s icon too, of either kind', ['d', 'v'].every((id) => icon(dash, id) === MENU(id)), ['d', 'v'].map((id) => icon(dash, id)));
    const toggles = () => ['d', 'v'].map((id) => spoken(dash.w.document.querySelector(`.folder-showcase-outer-${id} .fv3-collapse-toggle`))).join(', ');
    check('Dashboard: an open folder\'s arrow too', toggles() === 'BUTTON d true, BUTTON v true', toggles());
    for (const id of ['d', 'v']) {
        const button = dash.w.document.querySelector(`.folder-showcase-outer-${id} .fv3-collapse-toggle`);
        button.focus();
        const steps = [];
        for (let i = 0; i < 2; i++) {
            dash.w.document.activeElement.click();
            await dash.tick(1000);
            steps.push(`${dash.w.document.activeElement === button} ${spoken(dash.w.document.activeElement)}`);
        }
        check(`Dashboard: closed at its arrow, folder ${id} opens again there: the arrow stays, with the focus on it`, steps.join(', ') === `true BUTTON ${id} false, true BUTTON ${id} true`, steps.join(', '));
    }

    const { document } = docker.p.w;
    docker.p.w.fv3ShowBanner('Could not load the order.');
    const warning = document.querySelector('.fv3-banner');
    const close = warning.querySelector('.fv3-banner-close');
    check('A banner\'s × is a button called Close', spoken(close) === 'BUTTON Close null', warning.outerHTML);
    close.click();
    check('that closes it', !document.querySelector('.fv3-banner'));
    const shown = () => document.querySelectorAll('.fv3-banner').length;
    await docker.p.tick(10000);
    docker.p.w.fv3ShowBanner('Could not load the order.');
    await docker.p.tick(6000);
    check('closed and shown again, it has 15 seconds of its own', shown() === 1, shown());
    docker.p.w.fv3ShowBanner('Could not load the order.');
    check('and is on the page once', shown() === 1, shown());
    await docker.p.tick(9000);
    check('then it goes', shown() === 0, shown());
    // The real export runs: only the server's answers and the browser's download are the test's
    const files = [];
    docker.p.w.fetch = async (url) => ({ ok: true, status: 200, text: async () => (String(url).endsWith('/version.php') ? '2026.12.25' : '{"log":""}') });
    docker.p.w.Blob = class { constructor(parts) { files.push(JSON.parse(parts.join(''))); } };
    docker.p.w.URL.createObjectURL = () => 'blob:debug';
    docker.p.w.URL.revokeObjectURL = () => {};
    docker.p.w.fv3ShowBanner('Could not load the list.', 'error');
    const link = document.querySelector('.fv3-banner-debug-link');
    const alerts = [...document.querySelectorAll('[role="alert"]')].map((el) => el.textContent).join();
    check('A banner\'s message is read out when it comes up, without its button, whose words change', alerts === 'Could not load the list.', alerts);
    const words = [link.textContent];
    link.click();
    words.push(link.textContent);
    await docker.p.tick();
    words.push(link.textContent);
    check('An error\'s Download Debug Info is a button that downloads the debug file once, and says so while it works', link.tagName === 'BUTTON' && files.length === 1 && files[0].version === '2026.12.25'
        && words.join() === 'Download Debug Info,...,Download Debug Info', [link.outerHTML, words, files]);
    const errors = [docker.p, vms, dash].flatMap((p) => p.errors).filter((e) => !e.startsWith('[FV3 ERROR] Banner: '));
    check('no page errors', errors.length === 0, errors);
    done();
})().catch((e) => { console.error(e); process.exit(1); });
