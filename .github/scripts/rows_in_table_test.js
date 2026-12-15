// node .github/scripts/rows_in_table_test.js — a Docker folder's rows stay in Unraid's list right under it, hidden while it is shut:
// where they land, opening and shutting, the stripes, a drag, and the preview's status icons (npm ci in this folder first)
'use strict';
const { drawDocker, check, done, read } = require('./preview_pages_harness.js');

const folder = (name, containers, settings = {}) => ({ name, containers, regex: '', settings });

(async () => {
    const page = await drawDocker({ folders: { f: folder('F', ['m1', 'm2', 'm3'], { preview: 1 }), g: folder('G', ['x']) },
        containers: ['a', 'm1', 'm2', 'm3', 'b', 'x'], prefs: ['a', 'folder-f', 'm1', 'm2', 'm3', 'b', 'folder-g', 'x'] });
    await page.draw();
    const { p } = page;
    const $ = p.$;
    // The list top-down: [id] a folder, a container by name, ~ when it is hidden
    const list = () => $('#docker_list > tr').toArray().map((tr) => {
        const m = tr.className.match(/folder-id-(\S+)/);
        return (m ? `[${m[1]}]` : tr.id.replace(/^ct-/, '')) + (tr.classList.contains('folder-child-hidden') ? '~' : '');
    }).join(' ');
    check('a shut folder\'s containers are in the list right under it, hidden', list() === 'a [f] m1~ m2~ m3~ b [g] x~', list());

    p.g("dropDownButton('f')");
    check('opening the folder shows its containers in place', list() === 'a [f] m1 m2 m3 b [g] x~', list());

    // Unraid's tablesorter rule (alt colour on every even row) under folder-common.css's own rules, as the cascade ranks them
    const style = p.w.document.createElement('style');
    style.textContent = read('styles/folder-common.css');
    p.w.document.head.append(style);
    const ours = [...style.sheet.cssRules].filter((r) => (r.selectorText || '').startsWith('#docker_list > tr:nth-child'));
    const stripes = () => $('#docker_list > tr').toArray().filter((tr) => !tr.classList.contains('folder-child-hidden')).map((tr) => {
        const rule = ours.find((r) => tr.matches(r.selectorText));
        if (rule) return rule.style.backgroundColor === 'transparent' ? '-' : '#';
        return [...tr.parentNode.children].indexOf(tr) % 2 ? '#' : '-';
    }).join('');
    check('with the folder open, the rows shown alternate', ours.length === 2 && stripes() === '-#-#-#-', stripes());
    p.g("dropDownButton('f')");
    check('shutting it hides them again', list() === 'a [f] m1~ m2~ m3~ b [g] x~', list());
    check('with the folder shut, the rows shown still alternate', stripes() === '-#-#', stripes());

    // jQuery UI has moved the shut folder's row to the end; sortupdate fires before Unraid's update callback reads the order
    $('#docker_list').append($('tr.folder-id-f'));
    $('#docker_list').trigger('sortupdate');
    check('a dragged shut folder takes its containers with it, before Unraid reads the order', list() === 'a b [g] x~ [f] m1~ m2~ m3~', list());

    // Unraid's status update for a container in a shut folder reaches the folder's preview
    const icon = $('#ct-m2 i[id^="load-"]')[0];
    icon.className = 'fa fa-square stopped red-text';
    await new Promise((r) => setTimeout(r, 0));
    const copy = p.w.document.getElementById(`folder-${icon.id}`);
    check('a shut folder\'s preview icon follows its container\'s status', copy && copy.className === 'fa fa-square stopped red-text', copy && copy.className);
    check('no page errors', p.errors.length === 0, p.errors);

    // The saved order puts G right after F's own row: F's containers stay under F, G's under G
    const next = await drawDocker({ folders: { f: folder('F', ['m1']), g: folder('G', ['x']) }, containers: ['m1', 'x'], prefs: ['folder-f', 'folder-g', 'm1', 'x'] });
    await next.draw();
    const order = next.p.$('#docker_list > tr').toArray().map((tr) => (tr.className.match(/folder-id-(\S+)/) || [])[1] || tr.id.replace(/^ct-/, '')).join(' ');
    check('a folder drawn after a shut one lands below that folder\'s rows', order === 'f m1 g x', order);
    done();
})();
