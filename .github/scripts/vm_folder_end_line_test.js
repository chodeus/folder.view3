// node .github/scripts/vm_folder_end_line_test.js — an open VM folder's bottom line shows under its last row shown (npm ci in this folder first)
'use strict';
const { drawVms, check, done, read } = require('./preview_pages_harness.js');

(async () => {
    const F = (name, containers) => ({ name, icon: '', regex: '', containers, settings: {}, hidden_preview: [], actions: [] });
    const p = await drawVms({ folders: { lab: F('Lab', ['vm-a', 'vm-b']) }, names: ['vm-a', 'vm-b', 'vm-c'], prefs: ['folder-lab', 'vm-c'] });
    const style = p.w.document.createElement('style');
    style.textContent = read('styles/vm.css');
    p.w.document.head.append(style);
    p.g("dropDownButton('lab')");
    // Each row shown with a bottom line: a VM by name, its detail row as "<name> details"
    const lined = () => p.$('#kvm_list > tr').toArray().filter((tr) => {
        const cs = p.w.getComputedStyle(tr);
        return cs.display !== 'none' && cs.borderBottomStyle === 'solid';
    }).map((tr) => {
        const vm = tr.hasAttribute('child-id') ? p.$(tr).prev('[parent-id]') : p.$(tr);
        return `${vm.find('td.vm-name span.inner a').first().text()}${tr.hasAttribute('child-id') ? ' details' : ''}`;
    }).join(' ');
    check('an open VM folder, its last VM\'s details hidden: the line is under that VM', lined() === 'vm-b', lined());
    p.$('#name-1').show();
    check('Unraid shows those details: the line moves under them', lined() === 'vm-b details', lined());
    p.$('#name-1').hide();
    check('Unraid hides them again: the line is back under the VM', lined() === 'vm-b', lined());
    p.$('#name-0').show();
    check('the first VM\'s details shown: no line between the folder\'s VMs', lined() === 'vm-b', lined());
    done();
})();
