// The Docker list's column widths: measured, saved for each view, and set again as the list redraws (Docker page only, after shared.js)

// Per-view (basic|advanced) width snapshot cache: { collapsed, expanded, genuine flags, ... }.
let _fv3ViewCache = {};

// Docker table column-width lock
window.fv3InstallDockerTableWidthFix = () => {
    const tbl = document.querySelector('#docker_containers');
    if (!tbl) return;
    fv3FitToBox(tbl.parentElement, () => fv3AsOneTable(tbl, (gutter) => fv3MeasureDockerWidths(tbl, gutter)));
    // A window resize's own timer measures once it ends: with 100 containers one measure takes 0.2 s or more, too long for each frame
    fv3WatchListBox(tbl.parentElement, () => { if (!_fv3WidthFixTimer) fv3TryWidths(fv3ReplayOrMeasureWidths); });
};

const fv3TryWidths = (run) => {
    try { run(); } catch (e) { fv3DebugWarn('WidthFix', e.message); }
};

// The narrowest column that holds a cell's text, border-box as fv3ApplyCachedWidths sets it: the text may take its own
// right padding and still end inside its column, but a narrower column runs it into the next one
const fv3FitWidth = (cell) => {
    const text = document.createRange();
    text.selectNodeContents(cell);
    const cs = getComputedStyle(cell);
    return Math.ceil(text.getBoundingClientRect().width + (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.borderLeftWidth) || 0));
};

// A container's cells that stay on one line: Unraid's nowrap ones in the middle (Volume Mappings wraps), and Uptime, the tenth
const fv3OneLineCells = (row) => Array.from(row.cells).filter((td, i) => i === 9 || (i > 1 && i < 7 && getComputedStyle(td).whiteSpace === 'nowrap'));

// gutter: fv3AsOneTable's
const fv3MeasureDockerWidths = (tbl, gutter) => {
    _fv3WidthFixRuns++;
    window.fv3Mark('widthfix');
    fv3Debug('WidthFix', 'run #' + _fv3WidthFixRuns);
    const STYLE_ID = 'fv3-width-style';
    const headers = Array.from(tbl.querySelectorAll('thead > tr > th'));
    if (!headers.length) return;

    document.getElementById(STYLE_ID)?.remove();
    // A width-0 column's label and cells are shrunk away too (fv3ApplyCachedWidths): they are measured at their own size
    document.getElementById('fv3-zerocol-style')?.remove();
    headers.forEach(th => { th.style.width = ''; th.style.maxWidth = ''; th.style.boxSizing = ''; th.style.padding = ''; th.style.fontSize = ''; th.style.overflow = ''; });
    tbl.style.tableLayout = '';
    tbl.style.minWidth = '';
    void tbl.offsetHeight;
    void document.body.offsetHeight;

    const firstFolder = tbl.querySelector('tr.folder');
    // A fixed-height list is sized without folders too: its header, cleared above, no longer matches Unraid's pins on the rows
    if (!firstFolder && gutter === null) return;

    const targetW = fv3DockerListWidth(tbl, gutter);

    const labelW = headers.map(fv3FitWidth);
    // Each column's widest one-line value (fv3OneLineCells), for when containers show
    const valueW = headers.map(() => 0);
    // The widest switch line, a folder's or a container's (fv3WidestSwitchLine)
    let autostartW = 0;
    const measureValues = (rows) => rows.forEach(row => {
        fv3OneLineCells(row).forEach(td => { valueW[td.cellIndex] = Math.max(valueW[td.cellIndex], fv3FitWidth(td)); });
    });
    // CPU & Memory holds its widest text while measured (advanced-preview.js fv3CpuText, fv3MemText): stats arriving later fit,
    // unless a tight window narrows it (distributeSlack, fv3RefitStatsWidths)
    const stats = Array.from(fv3StatsSpans()).map(span => ({ span, text: span.textContent, style: span.getAttribute('style') }));
    const widestStats = { cpu: fv3CpuText(100), mem: fv3MemText(1023.99 * 2 ** 20, 1023.99 * 2 ** 20) };
    const loadIdx = headers.findIndex(h => h.classList.contains('load'));
    let maxCols;
    let statsNow = 0;
    let verContentMax = 0;
    const measure = () => {
        // !important: a theme's or custom CSS's wrap would read the stats text narrower than one line
        stats.forEach(({ span }) => { span.style.cssText += ';white-space:nowrap !important;'; });
        // CPU & Memory's width with the text it shows now: in a tight window its reserve gives way down to this (distributeSlack)
        if (loadIdx >= 0) statsNow = Math.ceil(headers[loadIdx].getBoundingClientRect().width);
        stats.forEach(({ span }) => { span.textContent = span.className.startsWith('cpu-') ? widestStats.cpu : widestStats.mem; });
        void tbl.offsetHeight;
        const rows = Array.from(tbl.querySelectorAll(':scope > tbody > tr')).filter(r => r.getClientRects().length);
        const members = rows.filter(r => !r.classList.contains('folder'));
        maxCols = headers.map(h => h.getBoundingClientRect().width);
        measureValues(members);
        autostartW = fv3WidestSwitchLine(rows);
        members.forEach(row => {
            const verTd = row.querySelector('td:nth-child(2)');
            if (!verTd) return;
            Array.from(verTd.children).forEach(el => {
                // Force inline-block to read intrinsic width, so verCap covers the advanced
                // "force update" content and stays deterministic.
                const disp = getComputedStyle(el).display;
                const shrink = disp !== 'inline' && disp !== 'inline-block';
                const prevDisplay = el.style.display;
                if (shrink) el.style.display = 'inline-block';
                const w = el.getBoundingClientRect().width;
                if (shrink) el.style.display = prevDisplay;
                if (w > verContentMax) verContentMax = w;
            });
        });
    };
    // Every folder's members in at once, for one layout (fv3WithMembersIn)
    try {
        fv3WithMembersIn(tbl, measure);
    } finally {
        stats.forEach(({ span, text, style }) => { span.textContent = text; fv3PutStyle(span, style); });
    }
    void tbl.offsetHeight;

    let verCap = 0;
    if (verContentMax > 0) {
        verCap = Math.ceil(verContentMax + 2);
        const verCell = firstFolder?.querySelector('td.folder-update');
        if (verCell) {
            const verCs = getComputedStyle(verCell);
            const verPad = parseFloat(verCs.paddingLeft || '0') + parseFloat(verCs.paddingRight || '0');
            const verHint = Math.ceil(verCap + verPad + 2);
            maxCols[1] = verHint;
        }
    }

    // Advanced-only columns (.advanced) are hidden in basic — detect from the cookie, not computed
    // display (which lags mid-toggle).
    const advancedView = fv3CurrentDockerView() === 'advanced';
    const displayHidden = headers.map(h =>
        (!advancedView && h.classList.contains('advanced'))
        || (h.offsetParent === null && h.getBoundingClientRect().width === 0));
    displayHidden.forEach((hidden, i) => { if (hidden) maxCols[i] = 0; });

    const autostartIdx = headers.findIndex(h => h.classList && h.classList.contains('nine'));
    const uptimeIdx = headers.findIndex(h => h.classList && h.classList.contains('five'));
    if (autostartIdx >= 0 && !displayHidden[autostartIdx]) {
        const need = Math.ceil(autostartW);
        // Capped at the widest switch line or 100 px, whichever is wider, and raised to the line: a hidden label is not in the header's width
        maxCols[autostartIdx] = Math.min(Math.max(maxCols[autostartIdx], need), Math.max(need, 100));
    }
    // Before distributeSlack: no shown column below its label, so the room it shares already counts Version's and Autostart's
    maxCols.forEach((w, i) => { if (w > 0) maxCols[i] = Math.max(w, labelW[i]); });

    // Size the columns: the middle ones (2-6) grow to fill the window if the content fits. Else they, Autostart and Uptime give blank room,
    // down to their label, switch line and (mode 'natural', containers shown) one-line values; still too wide, the list scrolls
    const distributeSlack = (cols, mode) => {
        const floor = i => Math.max(labelW[i], mode === 'natural' ? valueW[i] : 0, i === autostartIdx ? Math.ceil(autostartW) : 0);
        const sum = cols.reduce((a, b) => a + b, 0);
        const widths = cols.map(Math.ceil);
        if (sum < targetW) {
            // content fits: grow the flexible middle columns (2-6) to fill the window
            const extra = targetW - sum;
            let flex = 0;
            for (let i = 2; i <= 6; i++) if (cols[i] > 0) flex += cols[i];
            if (flex > 0) {
                for (let i = 2; i <= 6; i++) {
                    if (cols[i] > 0) widths[i] = Math.floor(cols[i] + extra * (cols[i] / flex));
                }
            }
            let diff = targetW - widths.reduce((a, b) => a + b, 0);
            if (diff > 0 && widths[6] + diff >= 60) widths[6] += diff;
            // The other columns rounded up can overshoot the window by a few px: taken back only above a middle column's floor
            for (let i = 6; diff < 0 && i >= 2; i--) {
                const take = Math.min(Math.max(widths[i] - floor(i), 0), -diff);
                widths[i] -= take;
                diff += take;
            }
            return widths;
        }
        const mid = [2, 3, 4, 5, 6].filter(i => cols[i] > 0);
        // None shown: a hidden table
        if (!mid.length) return widths;
        const least = widths.slice();
        [...mid, uptimeIdx, autostartIdx].filter(i => widths[i] > 0).forEach(i => { least[i] = Math.min(floor(i), widths[i]); });
        const total = (list) => list.reduce((a, b) => a + b, 0);
        // CPU & Memory's reserve for its widest text gives way too, down to the text it shows now, when that lets the row fit
        const over = total(least) - targetW;
        if (over > 0 && loadIdx >= 0 && widths[loadIdx] - over >= statsNow) widths[loadIdx] = least[loadIdx] -= over;
        const fit = fv3TakeWidth(widths, least, total(widths) - targetW).map((w, i) => Math.max(Math.floor(w), least[i]));
        // The rounding's few px go to the last middle column, so the row fills the window exactly
        fit[mid[mid.length - 1]] += Math.max(targetW - total(fit), 0);
        return fit;
    };

    const volMappingsIdx = 6;
    const widthsExpanded = distributeSlack(maxCols, 'natural');
    // Standalone collapsed fit, for when expanded overflows: without Uptime the folders-only view may still fit.
    const collapsedColsFit = maxCols.slice();
    if (uptimeIdx >= 0) collapsedColsFit[uptimeIdx] = 0;
    const widthsCollapsedFit = distributeSlack(collapsedColsFit, 'fit');

    // COLLAPSED is EXPANDED with Uptime's width given to Volume, so opening a folder moves only Volume (#31); its own fit only
    // when EXPANDED overflows the list
    const view = fv3CurrentDockerView();
    const expanded = widthsExpanded.slice();
    let collapsed;
    if (expanded.reduce((a, b) => a + b, 0) <= targetW + 1) {
        collapsed = expanded.slice();
        if (uptimeIdx >= 0 && !displayHidden[uptimeIdx] && collapsed[uptimeIdx] > 0
            && volMappingsIdx < collapsed.length) {
            collapsed[volMappingsIdx] += collapsed[uptimeIdx];
            collapsed[uptimeIdx] = 0;
        }
    } else {
        collapsed = widthsCollapsedFit.slice();
    }
    const entry = {
        expanded,
        collapsed,
        displayHidden,
        verCap,
        targetW,
        gutter,
        // CPU & Memory narrower than its widest text in either snapshot: stats that outgrow it measure again (fv3RefitStatsWidths)
        statsEased: loadIdx >= 0 && Math.min(expanded[loadIdx], collapsed[loadIdx]) < Math.ceil(maxCols[loadIdx]),
        headerCount: headers.length,
    };
    // Pin anchor columns (App, Version) to one width across both snapshots so the preview's left edge
    // can't shift between collapsed/expanded.
    for (let i = 0; i <= 1; i++) {
        const m = Math.max(entry.collapsed[i] || 0, entry.expanded[i] || 0);
        entry.collapsed[i] = m;
        entry.expanded[i] = m;
    }
    _fv3ViewCache[view] = entry;
    _fv3WidthSnapshots = entry;

    fv3ApplyCachedWidths();

    if (verCap > 0) {
        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = `
            #docker_containers td.folder-update *,
            #docker_containers tr:not(.folder) > td:nth-child(2) * {
                max-width: ${verCap}px;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }
        `;
        document.head.appendChild(style);
    }
    fv3Debug('WidthFix', `targetW=${targetW} verCap=${verCap} expanded=`, widthsExpanded, 'collapsed=', collapsed);
    // Widths measured in a fallback font: once the page's fonts load, every view's are dropped and the view on screen measured again
    if (document.fonts && document.fonts.status === 'loading') document.fonts.ready.then(() => { fv3ResetWidthSnapshots(); fv3ScheduleWidthFix(); });
};

let _fv3WidthSnapshots = null;
let _fv3WidthFixRuns = 0;

// Diagnostic accessor: the locked column-width snapshot is otherwise a module-local.
window.fv3GetWidthState = () => ({ snapshots: _fv3WidthSnapshots, runs: _fv3WidthFixRuns });

// Recompute-and-diff: re-run the width-fix now (icons/fonts have since loaded) and diff the
// freshly computed widths against what is currently locked. A non-zero delta proves the
// applied layout was stale — the smoking gun for a measure-before-load race. Re-running is
// safe: it is idempotent and already fires on window resize.
window.fv3WidthFixDiff = () => {
    const tbl = document.querySelector('#docker_containers');
    if (!tbl || !_fv3WidthSnapshots) return { available: false };
    const before = { expanded: [..._fv3WidthSnapshots.expanded], collapsed: [..._fv3WidthSnapshots.collapsed] };
    try { fv3InstallDockerTableWidthFix(); } catch (e) { return { available: false, error: String(e) }; }
    const after = { expanded: [..._fv3WidthSnapshots.expanded], collapsed: [..._fv3WidthSnapshots.collapsed] };
    const delta = before.expanded.map((w, i) => (after.expanded[i] ?? 0) - w);
    const changed = delta.some(d => Math.abs(d) > 1);
    return { available: true, changed, delta, before, after };
};

window.fv3AnyNonFolderRowVisible = () => {
    const tbl = document.querySelector('#docker_containers');
    if (!tbl) return false;
    const rows = tbl.querySelectorAll('tbody > tr:not(.folder)');
    for (const r of rows) {
        if (getComputedStyle(r).display === 'none') continue;
        return true;
    }
    return false;
};

// The width Docker's columns fill: the list's, less 2 px, or less its own scrollbar's room (fv3ListGutter), up to which a fixed-height
// list's header runs. A page scrollbar that comes or goes changes it with no resize event
const fv3DockerListWidth = (tbl, gutter = fv3ListGutter(tbl)) => ((tbl.parentElement && tbl.parentElement.clientWidth) || tbl.clientWidth) - (gutter ?? 2);

// Containers' and folders' CPU & Memory text
const fv3StatsSpans = () => document.querySelectorAll('#docker_list td.advanced > span[class^="cpu-"], #docker_list td.advanced > span[class^="mem-"]');

// True when the current view has a cached snapshot for the live column count and list width — lets a loadlist
// rebuild REPLAY it instead of re-measuring (re-measuring on every rebuild makes Volume snap around).
window.fv3HasWidthSnapshot = () => {
    const snap = _fv3ViewCache[fv3CurrentDockerView()];
    if (!snap) return false;
    const tbl = document.querySelector('#docker_containers');
    if (!tbl) return false;
    return tbl.querySelectorAll('thead > tr > th').length === snap.headerCount && snap.targetW === fv3DockerListWidth(tbl);
};

// A container on screen has a value too long for its column: started since they were sized, or its uptime reads longer now
const fv3ValuesOutgrown = () => Array.from(document.querySelectorAll('#docker_list > tr:not(.folder)')).filter(row => row.getClientRects().length)
    .some(row => fv3OneLineCells(row).some(td => td.getClientRects().length && fv3FitWidth(td) > Math.ceil(td.getBoundingClientRect().width)));

// The view's cached snapshot replayed, else the table measured. Replayed before the list's width is read: the other view's columns can
// wrap a label, and the page's scrollbar shows
window.fv3ReplayOrMeasureWidths = () => {
    fv3ApplyCachedWidths();
    if (!fv3HasWidthSnapshot() || fv3ValuesOutgrown()) return fv3InstallDockerTableWidthFix();
    _fv3FittedWidth = document.querySelector('#docker_containers').parentElement.clientWidth;
};

// Stats that outgrow a CPU & Memory column narrowed for a tight window measure the table again
window.fv3RefitStatsWidths = () => {
    if (!_fv3ViewCache[fv3CurrentDockerView()]?.statsEased) return;
    const overruns = Array.from(fv3StatsSpans()).some(span => {
        const lines = span.getClientRects();
        return lines.length > 1 || (lines.length === 1 && lines[0].right > span.parentElement.getBoundingClientRect().right + 0.5);
    });
    if (overruns) fv3ScheduleWidthFix();
};

// Forget every view's snapshot so the next build re-measures — for content changes a replay can't see.
window.fv3ResetWidthSnapshots = () => {
    _fv3ViewCache = {};
    _fv3WidthSnapshots = null;
};

// A folder row's cells, for fv3PinRows, and an orphan image's last one up to Unraid 7.3 (later under Uptime, as other rows' last cells).
// "Update column" merged: no Version cell, and the preview takes its column (docker.js)
const FV3_DOCKER_OWN_CELLS = [
    ['.folder > td.folder-update', 1, 1],
    ['.folder > td.folder-update + td', 2, 6],
    ['.folder > td:first-child + td:not(.folder-update)', 1, 6],
    ['.folder > td.folder-advanced', 7, 7],
    ['.folder > td.folder-autostart', 8, 8],
    [':not(.folder) > td[colspan="6"] + td', 7, 7],
];

window.fv3ApplyCachedWidths = () => {
    // Current view's cached snapshot; fall back to the last-measured one until this view is measured.
    const snap = _fv3ViewCache[fv3CurrentDockerView()] || _fv3WidthSnapshots;
    if (!snap) return;
    const tbl = document.querySelector('#docker_containers');
    if (!tbl) return;
    const headers = Array.from(tbl.querySelectorAll('thead > tr > th'));
    if (headers.length !== snap.headerCount) return;
    const widths = fv3AnyNonFolderRowVisible() ? snap.expanded : snap.collapsed;
    // A fixed-height list's header runs on over the room its rows leave for the scrollbar
    const gutter = snap.gutter || 0;
    const lastShown = snap.displayHidden.lastIndexOf(false);
    headers.forEach((th, i) => {
        if (snap.displayHidden[i]) return;
        th.style.boxSizing = 'border-box';
        // max-width: in auto layout (fv3LockedLayout) a label wider than its column would widen it
        th.style.width = th.style.maxWidth = widths[i] + (i === lastShown ? gutter : 0) + 'px';
        if (widths[i] === 0) {
            th.style.padding = '0';
            th.style.fontSize = '0';
            // clip the sort-arrow sliver so a width-0 column can't extend the table (Firefox #177)
            th.style.overflow = 'hidden';
        } else {
            th.style.padding = '';
            th.style.fontSize = '';
            th.style.overflow = '';
        }
    });
    // Zero the body-cell padding of any width-0 column too, else it overflows and Firefox shows a
    // phantom scrollbar (#177). Trailing columns, so nth-last-child is colspan-safe.
    const rules = widths.map((w, i) => (w === 0 && !snap.displayHidden[i]
        ? `#docker_containers > tbody > tr > td:nth-last-child(${snap.headerCount - i}) { padding-left: 0; padding-right: 0; }` : ''));
    // In auto layout a cell's text would widen its column: it runs into the padding instead, as in fixed layout
    if (fv3LockedLayout() === 'auto') rules.push('#docker_containers > tbody > tr > td { max-width: 0; }');
    let cellStyle = document.getElementById('fv3-zerocol-style');
    if (!cellStyle) {
        cellStyle = document.createElement('style');
        cellStyle.id = 'fv3-zerocol-style';
        document.head.appendChild(cellStyle);
    }
    cellStyle.textContent = rules.join('');
    // Pin min-width to the snapshot total so the table reaches full width and the container can scroll
    tbl.style.minWidth = widths.reduce((a, b) => a + b, gutter) + 'px';
    tbl.style.tableLayout = fv3LockedLayout();
    if (snap.gutter !== null) fv3PinRows(tbl, widths, FV3_DOCKER_OWN_CELLS);
    if (window.fv3SchedulePillSize) window.fv3SchedulePillSize();
};

let _fv3WidthFixTimer;
window.fv3ScheduleWidthFix = () => {
    clearTimeout(_fv3WidthFixTimer);
    _fv3WidthFixTimer = setTimeout(() => {
        _fv3WidthFixTimer = 0;
        fv3TryWidths(fv3InstallDockerTableWidthFix);
    }, 150);
};

// A folder opened or shut replays the view's snapshot, measuring when none fits or a value outgrew its column (measuring jitters the
// preview pills), at once, with the rows: a moment later moves the page a second time
folderEvents.addEventListener('docker-post-folder-expansion', () => fv3TryWidths(fv3ReplayOrMeasureWidths));
