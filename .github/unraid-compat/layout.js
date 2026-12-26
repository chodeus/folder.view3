// The layout rules browser_test.js checks once FV3 has opened a folder, each from a fix FV3 has shipped, read in the page
'use strict';

// Whether the page, and the table wrapper where only the table scrolls (7.2's .TableContainer), fit without scrolling sideways. over: how
// far the two scroll; seen: the width they scroll in; own: the columns FV3 sizes for its own text (names, Docker's Version, CPU & Memory, Autostart)
function widths() {
    const page = document.documentElement, table = document.querySelector('.TableContainer');
    const past = (el) => (el ? el.scrollWidth - el.clientWidth : 0);
    const own = document.querySelectorAll('#docker_containers > thead th:nth-child(-n + 2), #docker_containers > thead th:is(.load, .nine), #kvm_table > thead th:first-child');
    const columns = document.querySelectorAll('#docker_containers > thead th, #kvm_table > thead th').length;
    const fits = (el) => el.scrollWidth <= el.clientWidth + 1;
    const size = (el) => `${el.scrollWidth} of ${el.clientWidth} px`;
    return { page: fits(page), table: table ? fits(table) : null, over: past(page) + past(table), seen: (table || page).clientWidth, own: Array.from(own, (th) => th.offsetWidth), columns, sizes: `page ${size(page)}${table ? `, table ${size(table)}` : ''}` };
}

// Each rule's failure, '' when it holds. A folder against a loose container on its page (Unraid's name element, a link only
// with a template): name and row no taller than 1.5x theirs. A preview item clipped wholly out of sight drops out of the readout
function layoutState(page) {
    const { seen, name, members } = window.fv3Test;
    const box = (el) => el.getBoundingClientRect();
    const tall = (node) => { const r = document.createRange(); r.selectNodeContents(node); return Math.round(r.getBoundingClientRect().height); };
    const shown = (label, nameEl, icon, other, loose) => [
        !nameEl || !seen(nameEl) ? `${label}'s name cannot be seen` : tall(nameEl) > 1.5 * tall(other) ? `${label}'s name is ${tall(nameEl)} px tall, ${loose}'s ${tall(other)} px` : '',
        !icon || !seen(icon) ? `${label}'s icon cannot be seen` : !icon.complete ? `${label}'s icon was still loading after a 10 s wait` : !icon.naturalWidth ? `${label}'s icon did not load` : '',
    ].filter(Boolean);
    // A folder by its name's text, even where that text cannot be seen
    const nameOf = (el) => el?.textContent.trim() || 'a folder';
    const rules = { name: [] };

    if (page === 'Dashboard') {
        const tile = [...document.querySelectorAll('tbody#docker_view span.outer')].find((o) => !o.closest('.folder-showcase-outer') && seen(o) && name(o) === 'app-d');
        const otherName = tile?.querySelector('.inner > *');
        if (!otherName) return { error: "no app-d tile to compare folders' tiles with" };
        rules.card = [];
        for (const folder of document.querySelectorAll('.folder-showcase-outer')) {
            const label = nameOf(folder.querySelector('.fv3-folder-appname'));
            rules.name.push(...shown(label, folder.querySelector('.fv3-folder-appname'), folder.querySelector('img.fv3-folder-icon'), otherName, 'app-d'));
            const card = box(folder.closest('tbody'));
            const own = folder.querySelector(':scope > span.outer');
            const out = [own, ...members(folder)].filter((o) => o && seen(o)).filter((o) => box(o).left < card.left - 1 || box(o).right > card.right + 1);
            if (out.length) rules.card.push(`${label}'s ${out.map((o) => (o === own ? 'tile' : name(o))).join(', ')} outside the card (${Math.round(card.left)} to ${Math.round(card.right)} px)`);
        }
    } else {
        const [list, cell, loose] = page === 'Docker' ? ['docker_list', 'ct-name', 'app-d'] : ['kvm_list', 'vm-name', 'Home Assistant'];
        const rows = [...document.querySelectorAll(`#${list} > tr`)].filter(seen);
        const other = rows.find((r) => !r.classList.contains('folder') && r.querySelector(`td.${cell} span.outer`) && name(r.querySelector(`td.${cell} span.outer`)) === loose);
        const otherName = other?.querySelector(`td.${cell} span.inner > *`);
        if (!otherName) return { error: `no ${loose} row to compare folders with` };
        rules.height = [];
        for (const row of rows.filter((r) => r.classList.contains('folder'))) {
            const label = nameOf(row.querySelector('a.folder-appname'));
            rules.name.push(...shown(label, row.querySelector('a.folder-appname'), row.querySelector('img.folder-img'), otherName, loose));
            if (box(row).height > 1.5 * box(other).height) rules.height.push(`${label}'s row is ${Math.round(box(row).height)} px tall, ${loose}'s ${Math.round(box(other).height)} px`);
        }
    }
    return { rules: Object.fromEntries(Object.entries(rules).map(([rule, problems]) => [rule, problems.join('; ')])) };
}

// The rows between the title bar and the column headers. crowded: what the incognito button covers, '' when nothing; off: how far Unraid's
// view switch is below the title bar's middle, px, where it is on the title bar (7.0 and 7.1's Docker page), else null
function headerRows(list) {
    const { over, box } = window.fv3Test;
    const title = box('div.title'), head = document.querySelector(list).closest('table').tHead.getBoundingClientRect();
    const button = box('#fv3-incognito-btn'), knob = box('.advancedview ~ .switch-button-background');
    const crowded = [!button && 'cannot be seen', over(button, title) && 'covers the title bar', over(button, head) && 'covers the column headers'].filter(Boolean).join(' and ');
    return { crowded, off: over(knob, title) ? Math.round((knob.top + knob.bottom - title.top - title.bottom) / 2) : null };
}

// What overlaps an FV3 banner above the list, '' when nothing: shown with the incognito button in place, then before the button is added
async function bannerOverlaps(list) {
    const { over, box, banners } = window.fv3Test, shown = banners.length, log = console.error, problems = [], text = 'A banner of the test';
    // FV3 logs each banner as an error, which would fail the view
    console.error = (...args) => { if (!args.includes(text)) log.apply(console, args); };
    try {
        for (const early of [false, true]) {
            const bar = document.querySelector('.fv3-incognito-bar') || document.querySelector('#fv3-incognito-btn');
            if (early) bar.remove();
            window.fv3ShowBanner(text, 'error');
            if (early) window.fv3IncognitoRefresh();
            const banner = box('.fv3-banner'), button = box('#fv3-incognito-btn');
            const on = Object.entries({ 'title bar': box('div.title'), 'incognito button': button, 'column headers': document.querySelector(list).closest('table').tHead.getBoundingClientRect() })
                .filter(([, part]) => over(banner, part)).map(([part]) => part);
            const wrong = [!banner && 'it cannot be seen', !button && 'the button cannot be seen', on.length && `it overlaps the ${on.join(' and the ')}`].filter(Boolean);
            if (wrong.length) problems.push(`shown ${early ? 'before' : 'after'} the incognito button, ${wrong.join(' and ')}`);
            window.fv3HideBanner(text);
            // The list of banners shown is filled after this script yields
            await new Promise((done) => setTimeout(done));
        }
    } finally {
        console.error = log;
    }
    banners.splice(shown);
    return problems.join('; ');
}

// What covers an FV3 banner above the Dashboard's tiles, '' when its words and its button are on top
async function bannerCovered() {
    const { banners } = window.fv3Test, shown = banners.length, log = console.error, text = 'A banner of the test';
    // As in bannerOverlaps
    console.error = (...args) => { if (!args.includes(text)) log.apply(console, args); };
    try {
        scrollTo(0, 0);
        window.fv3ShowBanner(text, 'error');
        return [...document.querySelector('.fv3-banner').children].map((part) => {
            // Sideways only: Unraid's own Dashboard can be wider than a phone
            part.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            const { left, right, top, bottom } = part.getBoundingClientRect(), on = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
            return part.contains(on) ? '' : `"${part.textContent.trim()}" is under ${on ? `${on.tagName.toLowerCase()}#${on.id}.${on.className}` : 'the edge of the window'}`;
        }).filter(Boolean).join('; ');
    } finally {
        window.fv3HideBanner(text);
        await new Promise((done) => setTimeout(done));
        console.error = log;
        banners.splice(shown);
    }
}

// The Docker rows' colours, '' when they hold: Unraid's stripes (a probe table beside the list) until the CSS Tool's two are set.
// stripeVariable: Unraid's even-row stripe must read its variable (7.1+); 7.0 hardcodes it, so even rows keep Unraid's colour there
function dockerRowColours(stripeVariable) {
    const bg = (el) => getComputedStyle(el).backgroundColor;
    const list = document.getElementById('docker_containers');
    const probe = document.createElement('table');
    probe.className = list.className;
    probe.innerHTML = '<tbody><tr><td></td></tr><tr><td></td></tr></tbody>';
    list.after(probe);
    const unraid = [...probe.rows].map(bg);
    probe.style.setProperty('--dynamix-tablesorter-tbody-row-alt-bg-color', 'rgb(4, 5, 6)');
    const readsVariable = bg(probe.rows[1]) === 'rgb(4, 5, 6)';
    probe.remove();
    const wrong = (state, want) => [...document.querySelectorAll('#docker_list > tr')].map((row, i) => [row, i])
        .filter(([row, i]) => row.getClientRects().length && bg(row) !== want[i % 2])
        .map(([row, i]) => `${state}, row ${i + 1} is ${bg(row)}, not ${want[i % 2]}`);
    const problems = wrong('with no CSS Tool colours', unraid);
    if (stripeVariable && !readsVariable) problems.push("Unraid's even-row stripe no longer reads --dynamix-tablesorter-tbody-row-alt-bg-color, so the CSS Tool's even-row colour cannot reach the Docker rows");
    const html = document.documentElement.style;
    const names = ['--fv3-row-bg', '--fv3-row-alt-bg'];
    const was = names.map((n) => html.getPropertyValue(n));
    html.setProperty(names[0], 'rgb(1, 2, 3)');
    html.setProperty(names[1], 'rgb(7, 8, 9)');
    problems.push(...wrong("with the CSS Tool's row colours", ['rgb(1, 2, 3)', stripeVariable ? 'rgb(7, 8, 9)' : unraid[1]]));
    names.forEach((n, i) => (was[i] ? html.setProperty(n, was[i]) : html.removeProperty(n)));
    return problems.slice(0, 3).join('; ');
}

// Docker's header labels, and shown containers' values in the columns FV3 shares the window between (Network to Volume
// Mappings), that run past their own column; '' when none does
function columnOverruns() {
    const rows = [...document.querySelectorAll('#docker_list > tr:not(.folder)')].filter((row) => row.getClientRects().length);
    const cells = [...document.querySelectorAll('#docker_containers > thead > tr > th'), ...rows.flatMap((row) => [...row.cells].slice(2, 7))];
    return cells.filter((cell) => cell.offsetWidth).map((cell) => {
        const text = document.createRange();
        text.selectNodeContents(cell);
        return [cell.innerText.trim().replace(/\s+/g, ' '), text.getBoundingClientRect().right - cell.getBoundingClientRect().right];
    }).filter(([label, past]) => label && past > 0.5).map(([label, past]) => `"${label}" runs ${Math.round(past)} px past its column`).join(', ');
}

// The least blank room between two of Docker's header labels side by side, px, and the two
function labelGap() {
    const labels = [...document.querySelectorAll('#docker_containers > thead > tr > th')].filter((th) => th.offsetWidth).map((th) => {
        const text = document.createRange();
        text.selectNodeContents(th);
        return [th.innerText.trim().replace(/\s+/g, ' '), text.getBoundingClientRect()];
    });
    const gaps = labels.slice(1).map(([label, box], i) => [Math.round(box.left - labels[i][1].right), `${labels[i][0]} and ${label}`]);
    return gaps.reduce((a, b) => (b[0] < a[0] ? b : a));
}

// A table's columns as drawn, each <th>'s width in px: Docker's unless another table is named
function headerWidths(table = '#docker_containers') {
    return [...document.querySelectorAll(`${table} > thead > tr > th`)].map((th) => Math.round(th.getBoundingClientRect().width));
}

// The VM list's Name column under Unraid's own styles, px (narrowest: at the table's width 0): FV3's widths off for one read, read as
// one table, as Unraid reads it before "Listing height: fixed" splits off the header
function unraidVmName(narrowest = false) {
    const tbl = document.querySelector('#kvm_table');
    const els = [tbl, ...tbl.querySelectorAll(':scope > thead > tr > th')];
    const styles = els.map((el) => el.getAttribute('style'));
    const parts = [tbl.tHead, ...tbl.tBodies];
    const classes = parts.map((el) => el.className);
    const unpinned = document.createElement('style');
    // Unraid's fixed height pins each body cell at its last drawn width: read without those pins, as vm.js measures.
    // !important: over Unraid's inline pins
    if (tbl.tHead.classList.contains('fixed')) unpinned.textContent = '#kvm_table > tbody td, #kvm_table > tbody th { width: auto !important; }';
    try {
        document.head.appendChild(unpinned);
        els.forEach((el) => ['width', 'box-sizing', 'table-layout', 'min-width'].forEach((p) => el.style.removeProperty(p)));
        parts.forEach((el) => el.classList.remove('fixed'));
        if (narrowest) tbl.style.setProperty('width', '0px', 'important');
        return Math.round(els[1].getBoundingClientRect().width);
    } finally {
        unpinned.remove();
        els.forEach((el, i) => (styles[i] === null ? el.removeAttribute('style') : el.setAttribute('style', styles[i])));
        parts.forEach((el, i) => { el.className = classes[i]; });
    }
}

// The VM list's name lines against their Name cells. runs: the names that wrap or run past their cell; spare: the least room after a
// line, px, a VM's to its cell's content edge, a folder's to its chevron (null: none read)
function vmNameLines(list) {
    const out = { runs: [], spare: null };
    const right = (el) => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect().right; };
    for (const row of document.querySelectorAll(`${list} > tr:not([child-id])`)) {
        const td = row.querySelector(':scope > td.vm-name');
        const outer = td && td.querySelector('.outer, .folder-outer');
        if (!outer || !row.getClientRects().length) continue;
        const cs = getComputedStyle(td);
        const edge = td.getBoundingClientRect().right - parseFloat(cs.paddingRight) - parseFloat(cs.borderRightWidth);
        const chevron = td.querySelector('.folder-dropdown');
        const name = td.querySelector('.folder-appname, .inner > a');
        if ((chevron ? chevron.getBoundingClientRect().right : right(outer)) > edge + 1 || (name && name.getClientRects().length > 1)) {
            out.runs.push(name ? name.textContent.trim() : 'a row');
            continue;
        }
        const room = chevron ? chevron.getBoundingClientRect().left - parseFloat(getComputedStyle(chevron.parentElement).columnGap || 0) : edge;
        out.spare = Math.min(out.spare ?? Infinity, Math.round(room - right(outer)));
    }
    return out;
}

// Each folder's name line in a list, by the folder's name. block: its icon, name and button together, px; past: how far the button runs
// past the list's visible edge, px (0 or less: in view); cut: the name ends in an ellipsis; over: its text runs on under the button; title: its hover text
function folderNames(list) {
    const holder = document.querySelector(list).closest('table').parentElement;
    const edge = Math.min(holder.getBoundingClientRect().left + holder.clientLeft + holder.clientWidth, document.documentElement.clientWidth);
    return Object.fromEntries([...document.querySelectorAll(`${list} > tr.folder`)].map((row) => {
        const sub = row.querySelector('.folder-name-sub'), name = row.querySelector('.folder-appname');
        const button = row.querySelector('.folder-dropdown').getBoundingClientRect();
        const text = document.createRange();
        text.selectNodeContents(name);
        const right = text.getBoundingClientRect().right;
        let clip = name;
        while (clip !== row && getComputedStyle(clip).overflowX === 'visible') clip = clip.parentElement;
        const clipped = clip !== row && right > clip.getBoundingClientRect().right + 0.5;
        const drawn = clipped ? clip.getBoundingClientRect().right : right;
        return [name.textContent.trim(), {
            block: Math.round(button.right - sub.getBoundingClientRect().left),
            past: Math.round(button.right - edge),
            cut: clipped && getComputedStyle(clip).textOverflow === 'ellipsis',
            over: drawn > button.left + 0.5,
            title: name.getAttribute('title'),
        }];
    }));
}

// A container's or VM's name in a list as drawn: its lines, how far its text runs past its cell, px (0 or less: all of it shows), and
// whether it sits below its icon, not beside it
function entryName([list, entry]) {
    const name = [...document.querySelectorAll(`${list} > tr:not(.folder) > td:first-child span.inner > :first-child`)].find((el) => el.textContent.trim() === entry);
    if (!name) return null;
    const text = document.createRange();
    text.selectNodeContents(name);
    const icon = name.closest('.outer').querySelector('.img').getBoundingClientRect();
    return {
        lines: name.getClientRects().length,
        past: Math.round(text.getBoundingClientRect().right - name.closest('td').getBoundingClientRect().right),
        below: text.getBoundingClientRect().left < icon.right,
    };
}

// The first shown row, a VM's open details too, whose cells sit more than 1 px off the headers they span, as a sentence; '' when every
// row lines up
function rowsOffHeaders([table, list]) {
    const th = [...document.querySelectorAll(`${table} > thead > tr > th`)];
    const box = th.map((x) => x.getBoundingClientRect());
    // A list scrolling in its own box ("Listing height: fixed") ends its rows at its scrollbar, under a header that runs on over it
    const body = document.querySelector(list);
    const edge = getComputedStyle(body).overflowY === 'visible' ? Infinity : body.getBoundingClientRect().left + body.clientLeft + body.clientWidth;
    for (const row of document.querySelectorAll(`${list} > tr`)) {
        // The unseen stand-in that keeps a dragged row's place
        if (!row.getClientRects().length || row.matches('.ui-sortable-placeholder')) continue;
        const name = row.hasAttribute('child-id') ? `${row.id}'s details` : row.querySelector(':scope > td:first-child a')?.textContent.trim() || 'a row';
        let col = 0;
        for (const td of row.cells) {
            const first = box[col], end = box[col + td.colSpan - 1], label = th[col]?.textContent.trim();
            col += td.colSpan;
            if (!end) return `${name}'s row has more cells than the ${th.length} headers`;
            const cell = td.getBoundingClientRect();
            const off = Math.max(Math.abs(cell.left - first.left), Math.abs(cell.right - Math.min(end.right, edge)));
            if (off > 1) return `${name}'s ${label || `column ${col}`} cell sits ${Math.round(off)} px off its header`;
        }
    }
    return '';
}

// How far a table runs past its box's inner width, in px (0 or less: it fits)
function boxOverrun(table) {
    const t = document.querySelector(table), box = t.parentElement, cs = getComputedStyle(box);
    return Math.round(t.getBoundingClientRect().width - (box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)));
}

// Shown CPU & Memory text, folders' and containers', that wraps or runs past its column; '' when each line fits in its cell
function statsOverruns() {
    const spans = [...document.querySelectorAll('#docker_list td.advanced > span[class^="cpu-"], #docker_list td.advanced > span[class^="mem-"]')]
        .filter((span) => span.getClientRects().length);
    if (!spans.length) return 'no CPU & Memory text is shown';
    return spans.map((span) => {
        const past = span.getBoundingClientRect().right - span.closest('td').getBoundingClientRect().right;
        return span.getClientRects().length > 1 ? `"${span.textContent}" wraps` : past > 0.5 ? `"${span.textContent}" runs ${Math.round(past)} px past its column` : '';
    }).filter(Boolean).join(', ');
}

// The VM list's stripes, '' when they hold: each shown row of the list, a VM's details aside, differs in colour from the one above
// it; the gap under each VM's opened details shows their table's colour; and the details' rows keep the colour Unraid's styles give them
function vmStripes() {
    const bg = (el) => getComputedStyle(el).backgroundColor;
    // What is drawn at an element: its own colour, else the nearest ancestor's
    const drawn = (el) => { for (; el; el = el.parentElement) if (bg(el) !== 'rgba(0, 0, 0, 0)') return bg(el); return 'nothing'; };
    const shown = (el) => el.getClientRects().length > 0;
    const rows = [...document.querySelectorAll('#kvm_list > tr:not([child-id])')].filter(shown);
    const problems = rows.slice(1).flatMap((row, i) => (bg(row) === bg(rows[i]) ? [`shown rows ${i + 1} and ${i + 2} of the list are both ${bg(row)}`] : []));
    for (const row of [...document.querySelectorAll('#kvm_list > tr[child-id]')].filter(shown)) {
        const gap = drawn(row.querySelector(':scope > td')), table = drawn(row.querySelector(':scope > td > table'));
        if (gap !== table) problems.push(`the gap under ${row.id}'s details is ${gap}, not their table's ${table}`);
    }
    const details = [...document.querySelectorAll('#kvm_list tr[id^="name-"] table tr')].filter(shown);
    if (!details.length) problems.push("no VM's details are open, so their rows were not checked");
    for (const row of details) {
        const own = bg(row);
        const inline = [row.style.getPropertyValue('background-color'), row.style.getPropertyPriority('background-color')];
        row.style.removeProperty('background-color');
        const unraid = bg(row);
        if (inline[0]) row.style.setProperty('background-color', ...inline);
        if (own !== unraid) problems.push(`"${row.innerText.trim().replace(/\s+/g, ' ').slice(0, 40)}" in a VM's details is ${own}, not ${unraid} as Unraid's styles paint it`);
    }
    return problems.slice(0, 3).join('; ');
}

// The list's shown autostart switches, '' when they hold: each shown label beside its track and inside its cell. A folder drawn mixed
// (its id) has a member's off track, its knob in the colour of a member's On knob or track (onPart), and "Mix" in the On label's colour
function switchLines([list, mixed, onPart]) {
    const { seen, name } = window.fv3Test;
    const box = (el) => el.getBoundingClientRect();
    const problems = [];
    for (const track of [...document.querySelectorAll(`${list} td > .switch-button-background`)].filter(seen)) {
        const cell = track.parentElement, row = cell.closest('tr');
        const who = row.classList.contains('folder') ? row.querySelector('.folder-appname')?.textContent.trim() : name(row.querySelector('td.ct-name span.outer, td.vm-name span.outer'));
        const end = box(cell).right - parseFloat(getComputedStyle(cell).paddingRight);
        for (const label of [...cell.querySelectorAll(':scope > .switch-button-label')].filter(seen)) {
            const l = box(label), t = box(track), text = label.textContent.trim();
            if (l.top >= t.bottom || l.bottom <= t.top) problems.push(`${who}'s "${text}" is below its switch`);
            else if (l.right > end + 0.5) problems.push(`${who}'s "${text}" runs ${Math.round(l.right - end)} px past its cell`);
        }
    }
    if (mixed) {
        const cell = document.getElementById(`folder-${mixed}-auto`)?.closest('td.fv3-autostart-mixed');
        const member = (state) => [...document.querySelectorAll(`${list} > tr:not(.folder) td > .switch-button-background${state}`)].find(seen);
        const off = member(':not(.checked)'), on = member('.checked');
        const paint = (el) => `${getComputedStyle(el).backgroundColor} ${getComputedStyle(el).backgroundImage}`;
        if (!cell || !off || !on) problems.push('no folder drawn mixed, or no member switch that is off or on, to compare its look with');
        else {
            const track = cell.querySelector(':scope > .switch-button-background'), knob = track.querySelector('.switch-button-button');
            const label = getComputedStyle(cell.querySelector('.fv3-autostart-mixed-label')).color;
            const onLabel = getComputedStyle(on.parentElement.querySelector(':scope > .switch-button-label.on')).color;
            const onColour = getComputedStyle(onPart === 'track' ? on : on.querySelector('.switch-button-button')).backgroundColor;
            if (paint(track) !== paint(off)) problems.push(`the mixed folder's track is ${paint(track)}, not the style's off track ${paint(off)}`);
            if (getComputedStyle(knob).backgroundColor !== onColour) problems.push(`the mixed folder's knob is ${getComputedStyle(knob).backgroundColor}, not the style's On colour ${onColour}`);
            if (label !== onLabel) problems.push(`the mixed folder's "Mix" label is ${label}, not the On label's ${onLabel}`);
        }
    }
    return problems.slice(0, 3).join('; ');
}

// '' when a list's columns are as wide at a devicePixelRatio of 1.25 (browser zoom, display scaling), where FV3 leaves the table in auto
// layout, as at the page's own; else the first that is not. Fixed layout's 2 px of rounding room may go to any column
function scaledColumns(table) {
    const own = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
    const headers = [...document.querySelectorAll(`${table} > thead > tr > th`)];
    const draw = () => (table === '#kvm_table' ? fv3TryLockVmWidths() : window.fv3ApplyCachedWidths());
    const read = () => { draw(); return headers.map((th) => th.getBoundingClientRect().width); };
    const plain = read();
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 1.25 });
    try {
        const scaled = read(), layout = getComputedStyle(document.querySelector(table)).tableLayout;
        if (layout !== 'auto') return `the table's layout is ${layout} at a scale of 1.25, so nothing was compared`;
        const i = scaled.findIndex((w, n) => Math.abs(w - plain[n]) > 2.5);
        return i < 0 ? '' : `the ${headers[i].textContent.trim()} column is ${Math.round(scaled[i])} px wide at a scale of 1.25, ${Math.round(plain[i])} px at 1`;
    } finally {
        Object.defineProperty(window, 'devicePixelRatio', own);
        draw();
    }
}

// A container's hidden autostart label made longer than any shown, '' when Autostart measures as wide while it is hidden as once it
// shows (a switch flipped later shows it, nothing measures again) and, shown, it ends in its cell beside its switch. The page is put back
function hiddenLabelFits(name) {
    const td = document.querySelector(`input.autostart[container="${name}"]`)?.closest('td');
    const labels = td ? [...td.querySelectorAll(':scope > .switch-button-label')] : [];
    const hidden = labels.find((l) => getComputedStyle(l).display === 'none');
    if (!hidden) return `${name} has no hidden autostart label`;
    const measure = () => { window.fv3ResetWidthSnapshots(); window.fv3InstallDockerTableWidthFix(); return document.querySelector('#docker_containers th.nine').style.width; };
    const styles = labels.map((l) => l.getAttribute('style')), text = hidden.textContent;
    hidden.textContent = 'AusgeschaltetAusgeschaltet';
    try {
        const before = measure();
        labels.forEach((l) => l.style.setProperty('display', l === hidden ? 'inline-block' : 'none', 'important'));
        const shown = measure();
        const cell = td.getBoundingClientRect(), label = hidden.getBoundingClientRect();
        const track = td.querySelector(':scope > .switch-button-background').getBoundingClientRect();
        const end = cell.right - parseFloat(getComputedStyle(td).paddingRight);
        if (label.top >= track.bottom) return `${name}'s long label, shown, drops below its switch in a ${shown} Autostart column`;
        if (label.right > end + 0.5) return `${name}'s long label, shown, runs ${Math.round(label.right - end)} px past its cell in a ${shown} Autostart column`;
        return before === shown ? '' : `${name}'s hidden label longer than any shown: Autostart measures ${before} while it is hidden, ${shown} once it shows`;
    } finally {
        hidden.textContent = text;
        labels.forEach((l, i) => (styles[i] === null ? l.removeAttribute('style') : l.setAttribute('style', styles[i])));
        measure();
    }
}

// '' when hovering each Dashboard tile's name shows it whole: a tooltip is the title of the innermost titled element under the pointer.
// Read over each name's first letter at the view's centre: 7.0/7.1's fixed sidebar covers a sideways-scrolled page's left edge
function namesOnHover() {
    const wrong = [];
    const [x, y] = [window.scrollX, window.scrollY];
    for (const [tile, text] of window.fv3Test.dashboardNames()) {
        tile.scrollIntoView({ block: 'center', inline: 'center' });
        const range = document.createRange();
        range.setStart(text, text.nodeValue.search(/\S/));
        range.setEnd(text, text.nodeValue.search(/\S/) + 1);
        const first = range.getBoundingClientRect();
        window.scrollBy(first.left + first.width / 2 - innerWidth / 2, first.top + first.height / 2 - innerHeight / 2);
        const r = range.getBoundingClientRect();
        const under = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        const shows = under?.closest('[title]')?.getAttribute('title') ?? '';
        if (shows !== text.nodeValue.trim()) wrong.push(`${text.nodeValue.trim()} shows ${JSON.stringify(shows)} (under the pointer: ${under ? `${under.tagName.toLowerCase()}.${[...under.classList].join('.')}` : 'nothing'})`);
    }
    window.scrollTo(x, y);
    return wrong.length ? `hovering a tile's name does not show it whole: ${wrong.join('; ')}` : '';
}

// Each Dashboard tile's name drawn as `long`: '' when each keeps to one line, its card's width and its own space, a cut one in an
// ellipsis. A container's or VM's ends at its tile's edge or warning icon, both in sight, as is a folder's collapse button
function namesFit(long) {
    const box = (el) => el.getBoundingClientRect();
    const tiles = window.fv3Test.dashboardNames();
    const was = tiles.map(([, text]) => text.nodeValue);
    const cards = [...new Set(tiles.map(([tile]) => tile.closest('tbody')))].map((card) => [card, box(card)]);
    // Where the name ends: where its nearest ancestor that clips sideways ends, if that comes before its text does
    const ending = (text) => {
        const range = document.createRange();
        range.selectNodeContents(text);
        const drawn = range.getBoundingClientRect();
        let end = drawn.right, cutter = null;
        for (let a = text.parentElement; a && a !== document.body; a = a.parentElement) {
            if (/hidden|clip/.test(getComputedStyle(a).overflowX) && box(a).right < end) { end = box(a).right; cutter = a; }
        }
        const letter = document.createRange();
        letter.setStart(text, 0);
        letter.setEnd(text, 1);
        return { drawn, end, cutter, cut: drawn.right > end + 1, wraps: drawn.height > letter.getBoundingClientRect().height * 1.5 };
    };
    // An ellipsis is drawn only by the box that cuts the text, and only for its own inline text
    const ellipsis = (text, cutter) => {
        for (let a = text.parentElement; a !== cutter; a = a.parentElement) if (getComputedStyle(a).display !== 'inline') return false;
        return getComputedStyle(cutter).textOverflow === 'ellipsis';
    };
    // A container's or VM's name: ends at its tile's edge, or at its warning icons, which stay in the tile
    const inTile = (tile, label, { end, cut }) => {
        const inside = box(tile).right - parseFloat(getComputedStyle(tile).paddingRight) - parseFloat(getComputedStyle(tile).borderRightWidth);
        const icons = [...tile.querySelectorAll(':scope > .inner i.fa-warning')];
        const stop = icons.length ? Math.min(...icons.map((icon) => box(icon).left)) : inside;
        const at = icons.length ? 'its warning icon' : "its tile's edge";
        const problems = icons.filter((icon) => !window.fv3Test.seen(icon) || box(icon).right > inside + 1).map(() => `${label}'s warning icon is out of sight`);
        if (end > stop + 1) problems.push(`${label} runs ${Math.round(end - stop)} px past ${at}`);
        if (cut && end < stop - 1) problems.push(`${label} is cut ${Math.round(stop - end)} px before ${at}`);
        return problems;
    };
    const named = (tile, text, label) => {
        const card = cards.find(([c]) => c === tile.closest('tbody'))[1];
        const name = ending(text);
        const problems = tile.matches('.folder-docker, .folder-vm') ? [] : inTile(tile, label, name);
        if (name.wraps) problems.push(`${label} wraps onto more than one line`);
        if (name.cut && !ellipsis(text, name.cutter)) problems.push(`${label} is cut with no ellipsis`);
        for (const toggle of tile.querySelectorAll(':scope > .fv3-collapse-toggle')) {
            // A closed folder's shows for the keyboard only
            const closed = toggle.getAttribute('aria-expanded') === 'false';
            if (closed) toggle.focus({ focusVisible: true, preventScroll: true });
            if (!window.fv3Test.seen(toggle) || box(toggle).right > card.right + 1) problems.push(`${label}'s collapse button is out of sight`);
            if (closed) toggle.blur();
        }
        if (name.end > card.right + 1) problems.push(`${label} runs ${Math.round(name.end - card.right)} px past its card`);
        const t = box(tile);
        const next = tiles.map(([o]) => box(o)).filter((o) => o.left > t.left + 1 && o.top < name.drawn.bottom && o.bottom > name.drawn.top).sort((a, b) => a.left - b.left)[0];
        if (next && name.end > next.left + 1) problems.push(`${label} runs ${Math.round(name.end - next.left)} px over the next tile`);
        return problems;
    };
    try {
        tiles.forEach(([, text]) => { text.nodeValue = long; });
        const problems = cards.filter(([card, before]) => box(card).width > before.width + 1)
            .map(([card, before]) => `the ${card.id} card grows ${Math.round(box(card).width - before.width)} px wider`);
        tiles.forEach(([tile, text], i) => problems.push(...named(tile, text, `${tile.matches('.folder-docker, .folder-vm') ? 'folder ' : ''}${was[i].trim()}`)));
        return problems.join('; ');
    } finally {
        tiles.forEach(([, text], i) => { text.nodeValue = was[i]; });
    }
}

// Each Dashboard tile's name drawn as `long` and FV3's inset outlines redrawn: '' when each open inset folder's outline ends at its tab
async function insetOutlinesFit(long) {
    const tiles = window.fv3Test.dashboardNames();
    const was = tiles.map(([, text]) => text.nodeValue);
    const redrawn = () => { fv3UpdateInsetBorders(); return new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))); };
    const problems = [];
    try {
        tiles.forEach(([, text]) => { text.nodeValue = long; });
        await redrawn();
        for (const outer of document.querySelectorAll('.fv3-layout-inset .folder-showcase-outer[expanded="true"]')) {
            const label = outer.querySelector('.fv3-folder-appname')?.getAttribute('title');
            const d = outer.querySelector('.fv3-inset-lshape')?.getAttribute('d') || '';
            // The outline's top edge: M <corner> 0 H <end - corner>, then its corner
            const top = d.match(/^M ([\d.]+) 0 H ([\d.-]+)/);
            if (!top) { problems.push(`folder ${label}'s inset outline has no top edge to read: "${d.slice(0, 40)}"`); continue; }
            const end = Number(top[1]) + Number(top[2]);
            const tab = outer.querySelector(':scope > span.outer').getBoundingClientRect().right - outer.getBoundingClientRect().left;
            if (end > tab + 1) problems.push(`folder ${label}'s inset outline runs ${Math.round(end - tab)} px past its tab`);
        }
    } finally {
        tiles.forEach(([, text], i) => { text.nodeValue = was[i]; });
        await redrawn();
    }
    return problems.join('; ');
}

module.exports = { widths, layoutState, headerRows, bannerOverlaps, bannerCovered, dockerRowColours, columnOverruns, headerWidths, unraidVmName, vmNameLines, folderNames, entryName, labelGap, rowsOffHeaders, boxOverrun, statsOverruns, vmStripes, switchLines, hiddenLabelFits, scaledColumns, namesOnHover, namesFit, insetOutlinesFit };
