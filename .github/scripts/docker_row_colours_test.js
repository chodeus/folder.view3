// node .github/scripts/docker_row_colours_test.js — docker.css's rules for the CSS Tool's row colours, a folder shut and open: odd rows
// get --fv3-row-bg, even rows nothing, the table Unraid's stripe variable (the colours drawn: unraid-compat/layout.js dockerRowColours)
'use strict';
const { drawDocker, check, done, read } = require('./preview_pages_harness.js');

const folder = (name, containers) => ({ name, containers, regex: '' });

(async () => {
    const page = await drawDocker({ folders: { f: folder('F', ['m1', 'm2', 'm3']), g: folder('G', ['x']) },
        containers: ['a', 'm1', 'm2', 'm3', 'b', 'x'], prefs: ['a', 'folder-f', 'm1', 'm2', 'm3', 'b', 'folder-g', 'x'] });
    await page.draw();
    const { p } = page;
    const $ = p.$;
    const style = p.w.document.createElement('style');
    style.textContent = read('styles/docker.css');
    p.w.document.head.append(style);
    const rules = [...style.sheet.cssRules].filter((r) => r.style);

    // The list top-down: [id] a folder, a container by name; + when a docker.css rule gives it --fv3-row-bg, ? for any other background
    const list = () => $('#docker_list > tr').toArray().map((tr) => {
        const m = tr.className.match(/folder-id-(\S+)/);
        const bg = rules.filter((r) => r.style.getPropertyValue('background-color') && tr.matches(r.selectorText))
            .map((r) => r.style.getPropertyValue('background-color').trim());
        const mark = !bg.length ? '' : bg.length === 1 && bg[0] === 'var(--fv3-row-bg)' ? '+' : '?';
        return (m ? `[${m[1]}]` : tr.id.replace(/^ct-/, '')) + mark;
    }).join(' ');
    check('both folders shut: the odd rows shown take the odd-row colour, and the even ones get no colour from docker.css',
        list() === 'a+ [f] b+ [g]', list());
    p.g("dropDownButton('f')");
    check('folder F open: its containers count among the rows shown', list() === 'a+ [f] m1+ m2 m3+ b [g]+', list());

    const table = p.w.document.getElementById('docker_containers');
    const alt = rules.filter((r) => table.matches(r.selectorText))
        .map((r) => r.style.getPropertyValue('--dynamix-tablesorter-tbody-row-alt-bg-color').trim());
    check('the Docker table sets Unraid\'s even-row stripe variable to the even-row colour', alt.join() === 'var(--fv3-row-alt-bg)', alt.join());
    check('no page errors', !p.errors.length, p.errors.join('\n'));
    done();
})();
