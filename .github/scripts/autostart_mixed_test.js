// node .github/scripts/autostart_mixed_test.js — a folder's autostart switch shows on, off or mixed from its members' switches, on the
// Docker and VMs pages drawn by the real createFolders (npm ci in this folder first)
'use strict';
const { drawDocker, drawVms, fakeSwitchButton, check, done, FOLDER_SETTINGS } = require('./preview_pages_harness.js');

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Three folders: some, all and none of their members autostart. The folder id has a '-': the handlers strip the ends of
// folder-<id>-auto and folder-<id>-element rather than split. On Docker, app-g runs under Compose and has no autostart switch
const open = async (kind) => {
    const docker = kind === 'docker';
    const names = ['app-a', 'app-b', 'app-c', 'app-d', 'app-e', 'app-f', ...(docker ? ['app-g'] : [])];
    const members = { 'my-some': ['app-a', 'app-b', 'app-c'], all: ['app-d', 'app-e', ...(docker ? ['app-g'] : [])], none: ['app-f'] };
    const autostart = ['app-a', 'app-c', 'app-d', 'app-e'];
    const prefs = [...Object.keys(members).map((id) => `folder-${id}`), ...names];
    let p;
    if (docker) {
        const folders = Object.fromEntries(Object.entries(members).map(([id, containers]) => [id, { name: id, regex: '', containers }]));
        const d = await drawDocker({ folders, containers: names, prefs, autostart, compose: ['app-g'], switchButton: fakeSwitchButton });
        if (!await d.draw()) throw new Error(`Docker page not drawn: ${d.p.errors.join('; ')}`);
        p = d.p;
    } else {
        const folders = Object.fromEntries(Object.entries(members).map(([id, containers]) => [id,
            { name: id, icon: '', regex: '', containers, settings: { ...FOLDER_SETTINGS }, hidden_preview: [], actions: [] }]));
        p = await drawVms({ folders, names, prefs, autostart, switchButton: fakeSwitchButton });
    }
    const box = (n) => p.$(docker ? `input.autostart[container="${n}"]` : `input.autostart[uuid="u${names.indexOf(n)}"]`);
    // Unraid's side, the boundary: it draws each member's switch once the list is in, and saves a switch's change with a POST,
    // whose ajaxComplete folderAutostart waits for on the Docker page. Each save is counted
    const posted = [];
    p.$(names.filter((n) => box(n).length).map((n) => box(n)[0])).each(function () { p.$(this).switchButton({ checked: this.checked }); })
        .on('change', function () {
            const n = names.find((m) => box(m)[0] === this);
            posted.push(n);
            p.realAjax({ url: docker ? '/plugins/dynamix.docker.manager/include/UpdateConfig.php' : '/plugins/dynamix.vm.manager/include/VMajax.php', type: 'POST', data: { name: n } });
        });
    const settle = async () => { for (let i = 0; i < 40; i++) await p.tick(100); };
    const td = (id) => p.$(`#folder-${id}-auto`).closest('td');
    return {
        p, posted, box,
        // What the reader sees of a folder's switch: on or off, drawn mixed (knob centred), and its label with the key script.php translates
        folder: (id) => ({
            on: p.$(`#folder-${id}-auto`).prop('checked'),
            mixed: td(id).hasClass('fv3-autostart-mixed'),
            label: td(id).children('.fv3-autostart-mixed-label').map((i, e) => `${p.$(e).text()}|${p.$(e).attr('data-i18n')}`).get(),
        }),
        switches: () => names.filter((n) => box(n).length).map((n) => `${n}:${box(n).prop('checked') ? 'on' : 'off'}`).join(' '),
        clickMember: async (n) => { box(n).siblings('.switch-button-background').trigger('click'); await settle(); },
        // during(): what the page shows right after the click, before the saves it starts are answered
        clickFolder: async (id, during) => { td(id).children('.switch-button-background').trigger('click'); const seen = during && during(); await settle(); return seen; },
        clickMixLabel: async (id) => { td(id).children('.fv3-autostart-mixed-label').trigger('click'); await settle(); },
    };
};

const MIXED = { on: false, mixed: true, label: ['Mix|mixed'] };
const ON = { on: true, mixed: false, label: [] };
const OFF = { on: false, mixed: false, label: [] };

(async () => {
    for (const kind of ['docker', 'vm']) {
        const t = await open(kind);
        const s = (id) => t.folder(id);
        check(`${kind}: some members autostart: the folder is drawn off and mixed, with one "Mix" label`, same(s('my-some'), MIXED), s('my-some'));
        check(`${kind}: every member autostarts: the folder is on${kind === 'docker' ? ', a Compose member without a switch left out' : ''}`, same(s('all'), ON), s('all'));
        check(`${kind}: no member autostarts: the folder is off`, same(s('none'), OFF), s('none'));

        await t.clickMember('app-b');
        check(`${kind}: the last member switched on: the folder turns on, and no other member is switched`,
            same(s('my-some'), ON) && same(t.posted, ['app-b']), { folder: s('my-some'), posted: t.posted });

        t.posted.length = 0;
        await t.clickMember('app-a');
        check(`${kind}: one member switched off: the folder is mixed again, and the others stay on`,
            same(s('my-some'), MIXED) && same(t.posted, ['app-a']) && t.switches().startsWith('app-a:off app-b:on app-c:on'), { folder: s('my-some'), posted: t.posted, switches: t.switches() });

        t.posted.length = 0;
        await t.clickMixLabel('my-some');
        check(`${kind}: a click on the "Mix" label switches on only the member that was off`,
            same(s('my-some'), ON) && same(t.posted, ['app-a']) && t.switches().startsWith('app-a:on app-b:on app-c:on'), { folder: s('my-some'), posted: t.posted, switches: t.switches() });

        t.posted.length = 0;
        const midway = await t.clickFolder('my-some', () => ({ folder: s('my-some'), switches: t.switches() }));
        // The Docker page waits for each container's save before the next: the folder must not flip to mixed meanwhile
        if (kind === 'docker') {
            check('docker: while the folder switches its members one by one, its switch stays off, not mixed',
                same(midway.folder, OFF) && midway.switches.startsWith('app-a:off app-b:on app-c:on'), midway);
        }
        check(`${kind}: a click on an on folder switches each of its members off`,
            same(s('my-some'), OFF) && same([...t.posted].sort(), ['app-a', 'app-b', 'app-c']) && t.switches().startsWith('app-a:off app-b:off app-c:off'), { folder: s('my-some'), posted: t.posted, switches: t.switches() });

        // Unraid's switch on app-c ignores the click, as it does while that container's save is still under way
        t.box('app-c').siblings('.switch-button-background').off('click');
        t.posted.length = 0;
        await t.clickFolder('my-some');
        check(`${kind}: a member whose switch did not change leaves the folder mixed, not on`,
            same(s('my-some'), MIXED) && same([...t.posted].sort(), ['app-a', 'app-b']) && t.switches().startsWith('app-a:on app-b:on app-c:off'), { folder: s('my-some'), posted: t.posted, switches: t.switches() });

        check(`${kind}: the other folders and their members are untouched`,
            same(s('all'), ON) && same(s('none'), OFF) && t.switches().endsWith('app-d:on app-e:on app-f:off'), { all: s('all'), none: s('none'), switches: t.switches() });
        check(`${kind}: no page errors`, t.p.errors.length === 0, t.p.errors);
    }
    done();
})();
