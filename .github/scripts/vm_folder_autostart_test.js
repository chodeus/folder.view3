// node .github/scripts/vm_folder_autostart_test.js — a VM folder's autostart switch sets the switch of every VM in it (npm ci in this folder first)
'use strict';
const { drawVms, check, done } = require('./preview_pages_harness.js');

(async () => {
    const lab = { name: 'Lab', icon: '', regex: '', containers: ['vm-a', 'vm-b', 'vm-c'], settings: {}, hidden_preview: [], actions: [] };
    const p = await drawVms({ folders: { lab }, names: ['vm-a', 'vm-b', 'vm-c', 'vm-d'], prefs: ['folder-lab', 'vm-d'] });
    // Unraid's switchButton plugin, the boundary: the switch drawn beside each VM's autostart box ticks it when clicked
    p.$('input.autostart[uuid]').each(function () {
        const box = this;
        p.$('<div class="switch-button-background"></div>').insertAfter(box).on('click', () => { box.checked = !box.checked; });
    });
    const ticked = () => p.$('input.autostart[uuid]').toArray()
        .map((box) => `${p.$(box).closest('tr').find('td.vm-name span.inner a').first().text()}:${box.checked ? 'on' : 'off'}`).sort().join(' ');
    const flip = (on) => {
        p.w.document.getElementById('folder-lab-auto').checked = on;
        try { p.g("folderAutostart({ target: document.getElementById('folder-lab-auto') })"); return null; } catch (e) { return e.message; }
    };
    let thrown = flip(true);
    check('turning a VM folder\'s autostart on turns on each VM in it, and no other', ticked() === 'vm-a:on vm-b:on vm-c:on vm-d:off' && !thrown, { ticked: ticked(), thrown });
    thrown = flip(false);
    check('turning it off turns each of them off again', ticked() === 'vm-a:off vm-b:off vm-c:off vm-d:off' && !thrown, { ticked: ticked(), thrown });
    done();
})();
