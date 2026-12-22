// FolderView3 shared utilities for Docker, VM, and Dashboard pages

// The debug system (FV3_DEBUG, fv3Trace, the capture pill, fv3CaptureDebug) lives in debug.js, loaded before this file.

if (window.fv3UnraidLegacy) fv3Debug('Init', 'Unraid legacy mode (pre-7.2)');

window.fv3SafeParseWithRecovery = (raw, storageKey, fallback) => {
    if (raw !== null && typeof raw === 'object') {
        try { localStorage.setItem('fv3-' + storageKey, JSON.stringify(raw)); } catch(e) {}
        return raw;
    }
    try {
        const parsed = JSON.parse(raw);
        try { localStorage.setItem('fv3-' + storageKey, raw); } catch(e) {}
        return parsed;
    } catch (e) {
        fv3Error('JSON', 'Parse failed for ' + storageKey);
        try {
            const backup = localStorage.getItem('fv3-' + storageKey);
            if (backup) {
                fv3DebugWarn('JSON', 'Using last-good backup for ' + storageKey);
                return JSON.parse(backup);
            }
        } catch(e2) {}
        return fallback;
    }
};

// Global folder defaults
window.fv3FolderDefaults = null;
window.fv3LoadFolderDefaults = async () => {
    if (fv3FolderDefaults !== null) return fv3FolderDefaults;
    try {
        const resp = await fetch('/plugins/folder.view3/server/read_settings.php', { credentials: 'same-origin' });
        const settings = await resp.json();
        fv3FolderDefaults = {
            preview: parseInt(settings.default_preview !== undefined ? settings.default_preview : '1', 10),
            preview_hover: settings.default_preview_hover === 'yes',
            preview_status: settings.default_preview_status || 'none',
            preview_grayscale: settings.default_preview_grayscale === 'yes',
            preview_webui: settings.default_preview_webui === 'yes',
            preview_logs: settings.default_preview_logs === 'yes',
            preview_console: settings.default_preview_console === 'yes',
            preview_update: settings.default_preview_update === 'yes',
            preview_vertical_bars: settings.default_preview_vertical_bars === 'yes',
            preview_vertical_bars_color: settings.default_vertical_bars_color || '',
            preview_border: settings.default_preview_border === 'yes',
            preview_border_color: settings.default_border_color || '',
            preview_row_separator: settings.default_row_separator === 'yes',
            preview_row_separator_color: settings.default_separator_color || '',
            preview_text_width: settings.default_preview_text_width || '',
            preview_overflow: settings.default_overflow === 'scroll' ? 2 : settings.default_overflow === 'expand' ? 1 : 0,
            context: parseInt(settings.default_context !== undefined ? settings.default_context : '1', 10),
            update_column: settings.default_update_column === 'yes',
            dashboard_context: parseInt(settings.dashboard_context !== undefined ? settings.dashboard_context : '0', 10),
            dashboard_context_trigger: parseInt(settings.dashboard_context_trigger !== undefined ? settings.dashboard_context_trigger : '0', 10),
            dashboard_context_graph: parseInt(settings.dashboard_context_graph !== undefined ? settings.dashboard_context_graph : '1', 10),
            dashboard_context_graph_time: parseInt(settings.dashboard_context_graph_time !== undefined ? settings.dashboard_context_graph_time : '60', 10)
        };
    } catch (e) {
        fv3FolderDefaults = {};
    }
    return fv3FolderDefaults;
};

window.fv3ApplyDefaults = (folder) => {
    if (!fv3FolderDefaults || !folder.settings) return;
    var keys = Object.keys(fv3FolderDefaults);
    for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        if (folder.settings[k] === undefined || folder.settings[k] === null || folder.settings[k] === '') {
            folder.settings[k] = fv3FolderDefaults[k];
        }
    }
};

// Call after the folder data is in, just before the folders are drawn: the function it returns scrolls back there before the next paint
window.fv3KeepScroll = () => {
    const at = () => window.scrollY;
    const was = at();
    return () => {
        if (was <= 0) return;
        requestAnimationFrame(() => {
            if (Math.abs(at() - was) > 5) window.scrollTo({ top: was, behavior: 'instant' });
        });
    };
};

// From a list reload until its folders are drawn and settled: the page keeps its height, so the shorter folderless list Unraid lands first
// cannot scroll the reader up. A list that scrolls itself (7.0-7.1's fixed table header) keeps its own through .fv3-held-list
window.fv3HoldPlace = (() => {
    const root = document.documentElement;
    // Sets inline style properties; the function it returns puts back the element's own
    const pin = (el, styles) => {
        const was = Object.keys(styles).map((k) => [k, el.style.getPropertyValue(k)]);
        Object.entries(styles).forEach(([k, v]) => el.style.setProperty(k, v));
        return () => was.forEach(([k, v]) => (v ? el.style.setProperty(k, v) : el.style.removeProperty(k)));
    };
    let undo = [];
    let list = null;
    let timer = 0;
    const release = () => {
        clearTimeout(timer);
        undo.forEach((fn) => fn());
        undo = [];
        list = null;
    };
    // A hold already on (a reload during a draw, or while its rows settle) rises to what the page and the list show now
    const holdPage = () => {
        if (undo.length) return root.style.setProperty('min-height', `${root.scrollHeight}px`);
        // Scroll anchoring is off too: as FV3 regroups the rows, the browser would move the reader with them
        undo.push(pin(root, { 'min-height': `${root.scrollHeight}px`, 'overflow-anchor': 'none' }));
    };
    const holdList = (selector) => {
        if (list) {
            const spacer = parseFloat(list.style.getPropertyValue('--fv3-held-list')) || 0;
            return list.style.setProperty('--fv3-held-list', `${Math.max(spacer, list.scrollHeight - spacer)}px`);
        }
        const el = document.querySelector(selector);
        if (!el || !/auto|scroll/.test(getComputedStyle(el).overflowY)) return;
        list = el;
        undo.push(pin(el, { '--fv3-held-list': `${el.scrollHeight}px`, 'overflow-anchor': 'none' }), () => el.classList.remove('fv3-held-list'));
        el.classList.add('fv3-held-list');
    };
    const hold = (selector) => {
        clearTimeout(timer);
        // A list Unraid never answers is never drawn: the page lets go after this long
        timer = setTimeout(release, 30000);
        holdPage();
        holdList(selector);
    };
    // A draw has ended: its rows still settle to their height (preview heights, stats), so the page lets go a second later
    const settle = () => { clearTimeout(timer); timer = setTimeout(release, 1000); };
    return { hold, settle };
})();

// Puts each saved folder into the row order at its place among the userprefs.cfg entries that still exist, so a deleted
// folder or removed container left in that file cannot push later folders down. Returns the rows not saved yet.
window.fv3PlaceSavedFolders = (order, savedOrder, folders, folderRegex) => {
    if (!Array.isArray(savedOrder)) savedOrder = [];
    const rows = new Set(order);
    const newOnes = order.filter(x => !savedOrder.includes(x));
    let live = 0;
    for (const element of savedOrder) {
        const isFolder = folderRegex.test(element) && !!folders[element.slice(7)];
        if (isFolder) order.splice(live + newOnes.length, 0, element);
        if (isFolder || rows.has(element)) live++;
    }
    return newOnes;
};

// Inserts a folder at `position` among the list's entries (`items`); `end` gives an entry's last row. Past the last entry
// it goes after that entry, into an empty list at its end; a place past the end or a missing list logs a debug warning
window.fv3PlaceFolder = ($list, $items, position, el, end = ($item) => $item) => {
    if (position > $items.length || !$list.length) fv3DebugWarn('fv3PlaceFolder', `place ${position} of ${$items.length} entries${$list.length ? '' : ', and the list is not on the page'}`);
    if (position <= 0 && $items.length) $items.eq(0).before(el);
    else if ($items.length) end($items.eq(Math.min(position, $items.length) - 1)).after(el);
    else $list.append(el);
};

// Draws each list Unraid renders into folders, one draw at a time; a list whose draw failed is tried again on the next call.
// `rows` selects the rows Unraid replaces on a reload, `data` is the page's fv3FolderData
window.fv3ListDrawer = (rows, draw, onFail, data) => {
    let drawn = new WeakSet();
    let sinceReload = false;
    let running = null;
    let landed = false;
    let reloaded = false;
    // A reload began after the last list landed: its list is still to come
    let awaiting = false;
    let lists = 0;
    // Every call leaves a line in fv3DrawLog, so a report of missing folders shows what became of each list
    const note = (outcome) => fv3RecordDraw(rows, outcome, $(rows).length, $(rows).filter('.folder').length + $(rows).find('.folder-showcase-outer').length);
    // A list that landed during the draw may have asked for newer folder data than the draw had: once that data is
    // in, and unless another list or draw came first, the page loads the list again
    const refresh = () => {
        const newer = landed && data.behind();
        const at = lists;
        if (newer) newer.then((ok) => { if (ok && at === lists && !running) { note('refresh'); window.loadlist(); } });
    };
    // A reload's held place (fv3HoldPlace) lasts until a draw ends with no reload begun after the last list landed
    const letGo = () => { if (!awaiting) fv3HoldPlace.settle(); };
    const run = () => {
        const list = $(rows).toArray();
        if (running) {
            if (list.length ? list.some((row) => !running.has(row)) : reloaded) { landed = true; awaiting = false; lists++; }
            return note('running');
        }
        if (list.length ? list.some((row) => drawn.has(row)) : sinceReload) return note('kept');
        running = new WeakSet(list);
        landed = false;
        reloaded = false;
        awaiting = false;
        lists++;
        new Promise((resolve) => resolve(draw())).then(() => {
            note('drawn');
            drawn = new WeakSet($(rows).toArray());
            // A reload began during the draw: its list may land after it, empty, and is then drawn
            if (!reloaded) sinceReload = true;
            letGo();
            running = null;
            refresh();
        }, (e) => {
            // Only drawn rows are remembered: the next list, or a view switch, tries again
            note('failed');
            letGo();
            running = null;
            onFail(e);
        });
    };
    // An empty list has no rows to tell a new one by, so the page says when a reload begins; `list` holds its place (fv3HoldPlace)
    run.reload = (list) => { sinceReload = false; reloaded = true; awaiting = true; if (list) fv3HoldPlace.hold(list); };
    return run;
};

// Calls draw once Unraid's request has landed and its own handler has put the list in, before the browser paints that list:
// jQuery's then would wait for a timer, and the bare list could paint in between
window.fv3OnListLanded = (jqXHR, draw) => jqXHR.done(() => queueMicrotask(draw));

// Unraid starts its spinner by a timer (timers[name]) with each list request, and stops it only when the list lands. The function this
// returns takes each such request: one that fails is sent once more, and if that fails too the spinner stops and a banner says so until a list lands
window.fv3WatchListRequests = (name) => {
    const failed = () => fv3I18nOr('list-load-failed', 'Could not load the list. Try refreshing the page.');
    let newest = null;
    let spin = 0;
    return (request, jqXHR) => {
        const timer = typeof timers === 'undefined' ? 0 : timers[name];
        // Unraid forgets the timer of a request still out when the next one starts: left running, it could start the spinner after both lists landed
        if (timer !== spin) clearTimeout(spin);
        spin = timer;
        newest = jqXHR;
        jqXHR.done(() => fv3HideBanner(failed())).fail(() => {
            if (newest !== jqXHR) return;
            // jQuery hands the mark back here with the second request's options
            if (!request.fv3Again) { $.ajax({ ...request, fv3Again: true }); return; }
            clearTimeout(spin);
            $('div.spinner.fixed').hide('slow');
            fv3ShowBanner(failed(), 'error');
        });
    };
};

// A jQuery request as a native promise, settled from done/fail: jQuery's then waits for a timer, and the browser can paint in between
window.fv3Native = (jq) => new Promise((resolve, reject) => { jq.done(resolve).fail(reject); });

// Folder data for a page's draws. ask() takes each reload's requests; answers() waits for the batch asked last when it
// starts, or a newer one that answers first, and gives a copy of the newest that is in: a draw empties what it works from
window.fv3FolderData = () => {
    let asked = 0;
    let given = 0;
    let last = Promise.resolve();
    let newest = null;
    let failure = null;
    let waiting = [];
    const settled = () => { const wake = waiting; waiting = []; wake.forEach((resolve) => resolve()); };
    return {
        // `ifLast` wraps a failure report: a request that fails after a newer batch was asked says nothing
        ask: (build) => {
            const seq = ++asked;
            const requests = build((report) => (...args) => { if (seq === asked) report(...args); });
            last = Promise.all(requests.map((r) => (r && typeof r.done === 'function' ? fv3Native(r) : r)));
            last.then((answers) => { if (!newest || seq > newest.seq) newest = { seq, answers }; }, (e) => { if (seq === asked) failure = { seq, e }; }).then(settled);
            return requests;
        },
        answers: async () => {
            const start = asked;
            if (!start) return [];
            // A hung or failed batch is overtaken by a newer one; only a failure of the batch asked last ends the wait
            while (!(newest && newest.seq >= start)) {
                if (failure && failure.seq === asked) throw failure.e;
                await new Promise((resolve) => waiting.push(resolve));
            }
            given = newest.seq;
            return newest.answers.map((answer) => (answer && typeof answer === 'object' ? JSON.parse(JSON.stringify(answer)) : answer));
        },
        // Null when the answers last given were those of the batch asked last, else resolves true once that batch is in
        behind: () => (given === asked ? null : last.then(() => true, () => false)),
    };
};

// Resource cleanup
window.fv3Cleanups = [];
window.addEventListener('beforeunload', () => {
    fv3Cleanups.forEach(fn => { try { fn(); } catch(e) {} });
});
// Observers of the list now drawn, disconnected when the next draw starts. Never fv3Cleanups: it runs only when the page is
// left, so each draw's observers would keep that draw's rows in memory
let fv3DrawObservers = [];
window.fv3DrawObserver = (observer) => { fv3DrawObservers.push(observer); return observer; };
window.fv3NewDraw = () => { fv3DrawObservers.forEach(o => o.disconnect()); fv3DrawObservers = []; };

// Incognito mode
window.fv3Incognito = false;
(function() {
    function detectPage() {
        if (document.querySelector('#docker_containers, .ToggleViewMode')) return 'docker';
        if (document.querySelector('#kvm_table')) return 'vm';
        if (document.querySelector('.Dashboard')) return 'dashboard';
        return 'other';
    }
    window.fv3IncognitoPage = 'other';
    var nameMap = {};
    var nameCounter = { container: 0, vm: 0, folder: 0 };
    var anonLabels = { folder: ['incognito-folder', 'Folder $1'], vm: ['incognito-vm', 'VM $1'], container: ['incognito-container', 'Container $1'] };

    function getAnon(realName, type) {
        if (!realName || !realName.trim()) return realName;
        var key = type + ':' + realName;
        if (nameMap[key]) return nameMap[key];
        nameCounter[type] = (nameCounter[type] || 0) + 1;
        var label = anonLabels[type] || anonLabels.container;
        nameMap[key] = fv3I18nOr(label[0], label[1], nameCounter[type]);
        return nameMap[key];
    }

    function hiddenLabel() {
        return fv3I18nOr('incognito-hidden', '[hidden]');
    }

    // "<publisher>/<anon name>" with the anon name in English or in the pack's words
    function publisherPrefixRe() {
        var alts = [];
        Object.keys(anonLabels).forEach(function(type) {
            var label = anonLabels[type];
            [label[1].replace('$1', '\u0001'), fv3I18nOr(label[0], label[1], '\u0001')].forEach(function(l) {
                alts.push(l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace('\u0001', '\\d+'));
            });
        });
        return new RegExp('([a-z0-9][a-z0-9._-]*)\\/(' + alts.join('|') + ')', 'g');
    }

    function scrubText(text, knownNames, type) {
        var result = text;
        for (var i = 0; i < knownNames.length; i++) {
            if (!knownNames[i]) continue;
            var escaped = knownNames[i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            var anon = getAnon(knownNames[i], type || 'container');
            result = result.replace(new RegExp(escaped, 'gi'), anon);
        }
        return result;
    }

    // An open tooltip keeps the content it opened with; tooltipster throws on a badge it never initialised
    function syncTsTooltip(el) {
        if ($(el).hasClass('tooltipstered')) $(el).tooltipster('content', el.getAttribute('data-tstitle'));
    }

    var macRe = /[0-9a-fA-F]{2}(?::[0-9a-fA-F]{2}){5}/g;
    var ipv6Re = /[0-9a-fA-F]{1,4}(?::[0-9a-fA-F]{0,4}){2,7}(?:\/\d{1,3})?/g;
    var diskFileRe = /([^\/\s]+)\.(qcow2|img|iso|raw|vmdk|vdi|vhd|vhdx)\b/gi;
    var domainsDirRe = /(\/domains\/)([^\/]+)(\/)/g;
    var stdIface = /^(eth|enp|ens|eno|wl|wlan|br|docker|veth|virbr|vnet|lo|bond|tap|tun)/i;
    var appdataRe = /(\/appdata\/)([^\/\s]+)/g;
    var safeTagRe = /^(latest|stable|lts|release|edge|beta|dev|nightly|rc\d*)$/i;
    var statusTextRe = /^(up-to-date|update ready|force update|checking|not available|install|orphan image|update|rebuild ready)$/i;

    function scrubTextNodes(el, knownNames, type) {
        var hidden = hiddenLabel();
        var hiddenTpl = hidden.replace(/\$/g, '$$$$');
        var prefixRe = publisherPrefixRe();
        var walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null, false);
        var textNodes = [];
        var node;
        while (node = walker.nextNode()) textNodes.push(node);
        var modified = false;
        textNodes.forEach(function(tn) {
            var text = tn.nodeValue;
            var prev = tn.previousSibling;
            if (prev && prev.nodeType === 1 && (prev.classList.contains('fa-info-circle') || prev.classList.contains('fa-docker'))) return;
            var changed = scrubText(text, knownNames, type);
            changed = changed.replace(macRe, 'xx:xx:xx:xx:xx:xx');
            changed = changed.replace(ipv6Re, function(match) {
                if (/^fe80/i.test(match) || /^f[cd]/i.test(match)) return match;
                return 'xxxx:xxxx::xxxx';
            });
            changed = changed.replace(diskFileRe, hiddenTpl + '.$2');
            changed = changed.replace(domainsDirRe, '$1' + hiddenTpl + '$3');
            changed = changed.replace(appdataRe, '$1' + hiddenTpl);
            changed = changed.replace(prefixRe, hiddenTpl + '/$2');
            changed = changed.replace(/([a-zA-Z][a-zA-Z0-9_.-]*)(\s*\(xx:xx:xx:xx:xx:xx\))/, function(m, name, rest) {
                if (stdIface.test(name)) return m;
                return hidden + rest;
            });
            if (changed !== text) {
                if (!tn._fv3Original) tn._fv3Original = text;
                tn.nodeValue = changed;
                modified = true;
            }
        });
        if (modified) el.setAttribute('data-fv3-scrubbed', 'true');
    }

    window.fv3IncognitoApply = function() {
        if (!fv3Incognito) return;
        document.body.classList.add('fv3-incognito');
        var knownNames = [];

        document.querySelectorAll('.folder-appname, .fv3-folder-appname').forEach(function(el) {
            if (el.hasAttribute('data-fv3-real')) return;
            var name = el.textContent.trim();
            if (name) knownNames.push(name);
            el.setAttribute('data-fv3-real', name);
            el.textContent = getAnon(name, 'folder');
        });

        document.querySelectorAll('.appname').forEach(function(el) {
            if (el.closest('.folder-name')) return;
            var link = el.querySelector('a');
            var target = link || el;
            if (target.hasAttribute('data-fv3-real')) return;
            var name = target.textContent.trim();
            if (name) knownNames.push(name);
            target.setAttribute('data-fv3-real', name);
            target.textContent = getAnon(name, 'container');
        });

        document.querySelectorAll('td.vm-name:not(.folder-name) + td').forEach(function(el) {
            if (el.hasAttribute('data-fv3-real')) return;
            var text = el.textContent.trim();
            if (text) {
                el.setAttribute('data-fv3-real', text);
                el.textContent = '';
            }
        });

        document.querySelectorAll('td.vm-name:not(.folder-name) span.inner a').forEach(function(el) {
            if (el.hasAttribute('data-fv3-real')) return;
            var name = el.textContent.trim();
            if (name) knownNames.push(name);
            el.setAttribute('data-fv3-real', name);
            el.textContent = getAnon(name, 'vm');
        });

        document.querySelectorAll('.folder-preview [data-name], .folder-preview .folder-element span, .folder-preview span.inner a').forEach(function(el) {
            if (el.hasAttribute('data-fv3-real')) return;
            var name = (el.getAttribute('data-name') || el.textContent || '').trim();
            if (name) {
                el.setAttribute('data-fv3-real', name);
                var previewType = document.querySelector('#kvm_table') ? 'vm' : 'container';
                el.textContent = getAnon(name, previewType);
            }
        });

        document.querySelectorAll('img.img, .folder-img-docker img, .folder-img-vm img, td.ct-name img, td.vm-name img').forEach(function(el) {
            el.setAttribute('data-fv3-real-src', el.src);
            el.style.filter = 'blur(8px) brightness(0.7)';
        });

        document.querySelectorAll('.Docker_Image, .docker-image, [class*="image-name"]').forEach(function(el) {
            el.setAttribute('data-fv3-real', el.textContent);
            el.textContent = fv3I18nOr('incognito-image-hidden', 'image/hidden');
        });

        // English "By:" and the pack's word for it, as the popup renders it
        var byLabels = ['By:', fv3I18nOr('by', 'By') + ':'];
        var byWalker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null, false);
        var byNode;
        while (byNode = byWalker.nextNode()) {
            var byText = byNode.nodeValue;
            var byLabel = byLabels.find(function(l) { return byText.indexOf(l) !== -1; });
            if (!byLabel) continue;
            var byIdx = byText.indexOf(byLabel);
            var nextSib = byNode.nextSibling;
            if (nextSib && nextSib.nodeType === 1 && nextSib.tagName === 'A') {
                nextSib.setAttribute('data-fv3-real', nextSib.textContent);
                nextSib.setAttribute('data-fv3-real-href', nextSib.getAttribute('href') || '');
                nextSib.textContent = fv3I18nOr('incognito-registry-image', 'registry/image');
                nextSib.setAttribute('href', '#');
            } else {
                var afterBy = byNode.nodeValue.substring(byIdx + byLabel.length).trim();
                if (afterBy) {
                    byNode._fv3Original = byNode.nodeValue;
                    byNode.nodeValue = byNode.nodeValue.substring(0, byIdx + byLabel.length + 1) + fv3I18nOr('incognito-registry-image', 'registry/image');
                    if (byNode.parentElement) byNode.parentElement.setAttribute('data-fv3-scrubbed', '');
                }
            }
        }

        var fv3LinkType = document.querySelector('#kvm_table') ? 'vm' : 'container';
        document.querySelectorAll('a[href*="://"]').forEach(function(el) {
            var href = el.getAttribute('href') || '';
            var text = el.textContent || '';
            if (el.closest('.fv3-incognito-skip')) return;
            if (el.hasAttribute('data-fv3-real-href')) return;
            for (var i = 0; i < knownNames.length; i++) {
                if (href.indexOf(knownNames[i].toLowerCase()) !== -1 || (text && text.indexOf(knownNames[i]) !== -1)) {
                    // Hide the URL (it leaks the container/image name) but PRESERVE the link's icon and
                    // label: neutralise the href and scrub only the text nodes. A hostname-based WebUI
                    // link loses the name; standard menu links like "Project Page" / "More Info" keep
                    // their label and icon. Never use el.textContent = ... here — it deletes the <i>
                    // icon child (the bug this replaces).
                    el.setAttribute('data-fv3-real-href', href);
                    el.setAttribute('href', '#');
                    scrubTextNodes(el, knownNames, fv3LinkType);
                    break;
                }
            }
        });

        // Unraid's Tailscale badge fills its tooltip from data-tstitle on open: hostname, URL and tailnet IPs
        document.querySelectorAll('.TS_tooltip[data-tstitle]').forEach(function(el) {
            if (el.hasAttribute('data-fv3-real-tstitle')) return;
            el.setAttribute('data-fv3-real-tstitle', el.getAttribute('data-tstitle'));
            el.setAttribute('data-tstitle', hiddenLabel());
            syncTsTooltip(el);
        });

        var extraNames = [];
        knownNames.forEach(function(name) {
            var parts = name.split(/[_\-. ]+/);
            if (parts.length > 1) {
                parts.forEach(function(p) {
                    if (p.length >= 4 && knownNames.indexOf(p) === -1 && extraNames.indexOf(p) === -1) extraNames.push(p);
                });
            }
        });
        knownNames = knownNames.concat(extraNames);

        document.querySelectorAll('.info-section td, .tooltip-content, .preview-outbox .status-info').forEach(function(el) {
            var html = el.innerHTML;
            var changed = scrubText(html, knownNames);
            if (changed !== html) {
                el.setAttribute('data-fv3-real-html', html);
                el.innerHTML = changed;
            }
        });

        document.querySelectorAll('#docker_containers td.updatecolumn').forEach(function(cell) {
            var walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT, null, false);
            var tn;
            while (tn = walker.nextNode()) {
                var tag = tn.nodeValue.trim();
                if (!tag || statusTextRe.test(tag) || safeTagRe.test(tag)) continue;
                var prevSib = tn.previousSibling;
                if (prevSib && prevSib.nodeType === 1 && prevSib.tagName === 'I') continue;
                if (/[a-zA-Z]/.test(tag) && /\d/.test(tag)) {
                    tn._fv3Original = tn.nodeValue;
                    tn.nodeValue = tn.nodeValue.replace(tag, hiddenLabel);
                    cell.setAttribute('data-fv3-scrubbed', 'true');
                }
            }
        });

        var isVmPage = !!document.querySelector('#kvm_table');
        document.querySelectorAll('#docker_containers td:not(.updatecolumn):not(.folder-name), #kvm_table td:not(.folder-name)').forEach(function(el) {
            scrubTextNodes(el, knownNames, isVmPage ? 'vm' : 'container');
        });
    };

    window.fv3IncognitoScrubTooltip = function(tooltipEl, containerName) {
        if (!fv3Incognito || !tooltipEl) return;
        var anonName = getAnon(containerName, 'container');
        var names = [containerName];
        var parts = containerName.split(/[_\-. ]+/);
        if (parts.length > 1) {
            parts.forEach(function(p) {
                if (p.length >= 4 && names.indexOf(p) === -1) names.push(p);
            });
        }

        tooltipEl.querySelectorAll('.preview-actual-name .appname').forEach(function(el) {
            if (el.hasAttribute('data-fv3-real')) return;
            el.setAttribute('data-fv3-real', el.textContent);
            el.textContent = anonName;
        });

        tooltipEl.querySelectorAll('img.img').forEach(function(el) {
            if (el.hasAttribute('data-fv3-real-src')) return;
            el.setAttribute('data-fv3-real-src', el.src);
            el.style.filter = 'blur(8px) brightness(0.7)';
        });

        tooltipEl.querySelectorAll('.info-ct .repo a').forEach(function(el) {
            if (el.hasAttribute('data-fv3-real')) return;
            el.setAttribute('data-fv3-real', el.textContent);
            el.setAttribute('data-fv3-real-href', el.getAttribute('href') || '');
            el.textContent = fv3I18nOr('incognito-registry-image', 'registry/image');
            el.setAttribute('href', '#');
        });

        tooltipEl.querySelectorAll('a[href*="://"]').forEach(function(el) {
            if (el.hasAttribute('data-fv3-real-href')) return;
            var href = el.getAttribute('href') || '';
            var text = el.textContent || '';
            for (var i = 0; i < names.length; i++) {
                if (href.toLowerCase().indexOf(names[i].toLowerCase()) !== -1 ||
                    text.indexOf(names[i]) !== -1) {
                    // Preserve icon + label; only hide the URL and scrub names from text (see the note
                    // in fv3IncognitoApply). el.textContent = ... would delete the icon child.
                    el.setAttribute('data-fv3-real-href', href);
                    el.setAttribute('href', '#');
                    scrubTextNodes(el, names, 'container');
                    break;
                }
            }
        });

        tooltipEl.querySelectorAll('.info-ports').forEach(function(el) {
            scrubTextNodes(el, names, 'container');
        });

        tooltipEl.querySelectorAll('.info-volumes').forEach(function(el) {
            scrubTextNodes(el, names, 'container');
        });
    };

    window.fv3IncognitoRemove = function() {
        document.body.classList.remove('fv3-incognito');
        document.querySelectorAll('[data-fv3-real]').forEach(function(el) {
            el.textContent = el.getAttribute('data-fv3-real');
            el.removeAttribute('data-fv3-real');
        });
        document.querySelectorAll('[data-fv3-real-src]').forEach(function(el) {
            el.src = el.getAttribute('data-fv3-real-src');
            el.style.filter = '';
            el.removeAttribute('data-fv3-real-src');
        });
        document.querySelectorAll('[data-fv3-real-href]').forEach(function(el) {
            el.setAttribute('href', el.getAttribute('data-fv3-real-href'));
            el.removeAttribute('data-fv3-real-href');
        });
        document.querySelectorAll('[data-fv3-real-html]').forEach(function(el) {
            el.innerHTML = el.getAttribute('data-fv3-real-html');
            el.removeAttribute('data-fv3-real-html');
        });
        document.querySelectorAll('[data-fv3-real-tstitle]').forEach(function(el) {
            el.setAttribute('data-tstitle', el.getAttribute('data-fv3-real-tstitle'));
            el.removeAttribute('data-fv3-real-tstitle');
            syncTsTooltip(el);
        });
        document.querySelectorAll('[data-fv3-scrubbed]').forEach(function(el) {
            var walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null, false);
            var node;
            while (node = walker.nextNode()) {
                if (node._fv3Original) {
                    node.nodeValue = node._fv3Original;
                    delete node._fv3Original;
                }
            }
            el.removeAttribute('data-fv3-scrubbed');
        });
        nameMap = {};
        nameCounter = { container: 0, vm: 0, folder: 0 };
    };

    window.fv3IncognitoToggle = function() {
        fv3Incognito = !fv3Incognito;
        localStorage.setItem('fv3-incognito-' + fv3IncognitoPage, fv3Incognito);
        if (fv3Incognito) fv3IncognitoApply();
        else fv3IncognitoRemove();
        var btn = document.getElementById('fv3-incognito-btn');
        if (btn) btn.classList.toggle('fv3-incognito-active', fv3Incognito);
    };

    function createBtn() {
        var btn = document.createElement('button');
        btn.id = 'fv3-incognito-btn';
        btn.className = 'fv3-incognito-btn' + (fv3Incognito ? ' fv3-incognito-active' : '');
        btn.title = fv3I18nOr('incognito-mode', 'Incognito Mode');
        btn.setAttribute('data-i18n', '[title]incognito-mode');
        btn.innerHTML = '<i class="fa fa-eye-slash"></i>';
        btn.addEventListener('click', fv3IncognitoToggle);
        return btn;
    }

    function injectToggle() {
        if (document.getElementById('fv3-incognito-btn')) return;

        fv3IncognitoPage = detectPage();
        fv3Incognito = localStorage.getItem('fv3-incognito-' + fv3IncognitoPage) === 'true';

        var toggleView = document.querySelector('.ToggleViewMode');
        if (toggleView) {
            toggleView.insertBefore(createBtn(), toggleView.firstChild);
            return;
        }

        var table = document.querySelector('table#docker_containers, table#kvm_table');
        if (table) {
            var wrapper = document.createElement('div');
            // Unraid 7.0 and 7.1 pull the table up to the title in black and white only: the bar takes that place
            wrapper.className = 'fv3-incognito-bar' + (parseFloat(getComputedStyle(table).marginTop) < 0 ? ' fv3-incognito-bar-pulled' : '');
            wrapper.appendChild(createBtn());
            // Above a banner shown before it: the margins between the bar and the table are the bar's own
            var below = table;
            while (below.previousElementSibling?.classList.contains('fv3-banner')) below = below.previousElementSibling;
            table.parentNode.insertBefore(wrapper, below);
            return;
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function() { setTimeout(injectToggle, 100); });
    } else {
        setTimeout(injectToggle, 100);
    }

    // After every list render, including one where folder rendering failed and the native list was revealed
    window.fv3IncognitoRefresh = function() {
        injectToggle();
        if (fv3Incognito) setTimeout(fv3IncognitoApply, 100);
    };

    if (typeof folderEvents !== 'undefined') {
        folderEvents.addEventListener('docker-post-folders-creation', fv3IncognitoRefresh);
        folderEvents.addEventListener('vm-post-folders-creation', fv3IncognitoRefresh);
    }
})();

// Error banners
var _fv3BannerShown = {};
window.fv3ShowBanner = (message, level) => {
    if (_fv3BannerShown[message]) return;
    var banner = _fv3BannerShown[message] = document.createElement('div');
    banner.className = 'fv3-banner fv3-banner-' + (level || 'warn');
    var text = document.createElement('span');
    text.textContent = message;
    banner.appendChild(text);
    if (level !== 'error') {
        var close = document.createElement('span');
        close.className = 'fv3-banner-close';
        close.textContent = '\u00d7';
        close.onclick = function() { banner.remove(); delete _fv3BannerShown[message]; };
        banner.appendChild(close);
        setTimeout(function() { if (banner.parentNode) banner.remove(); delete _fv3BannerShown[message]; }, 15000);
    } else if (window.fv3CaptureDebug) {
        // Plain DOM here (not a swal modal), so a normal click handler is fine.
        var dl = document.createElement('span');
        dl.className = 'fv3-banner-debug-link';
        dl.textContent = (window.fv3I18nOr && fv3I18nOr('download-debug-info', 'Download Debug Info')) || 'Download Debug Info';
        var label = dl.textContent, busy = false;
        dl.onclick = function() {
            if (busy) return;
            busy = true;
            dl.textContent = '...';
            window.fv3CaptureDebug(window.fv3DebugSource).catch(function(e) { fv3Error('banner-debug-link', e); }).finally(function() { dl.textContent = label; busy = false; });
        };
        banner.appendChild(dl);
    }
    // The lists are table BODIES: a banner put there lays out in an anonymous cell and shrinks
    // to fit, so sit above the table itself — same id pair injectToggle() uses
    var list = document.querySelector('table#docker_containers, table#kvm_table');
    var host = list ? list.parentNode : (document.querySelector('div.content') || document.body);
    host.insertBefore(banner, list || host.firstChild);
    fv3Error('Banner', message);
};
window.fv3HideBanner = (message) => {
    _fv3BannerShown[message]?.remove();
    delete _fv3BannerShown[message];
};

window.fv3EditFolder = (type, basePath, id) => {
    location.href = basePath + '?type=' + encodeURIComponent(type) + '&id=' + encodeURIComponent(id);
};

window.fv3CreateFolderBtn = (type, basePath) => {
    location.href = basePath + '?type=' + type;
};

window.fv3RmFolder = (type, globalFolders, loadlist, id) => {
    swal({
        title: $.i18n('are-you-sure'),
        text: `${$.i18n('remove-folder')}: ${escapeHtml(globalFolders[id].name)}`,
        type: 'warning',
        html: true,
        showCancelButton: true,
        confirmButtonText: $.i18n('yes-delete'),
        cancelButtonText: $.i18n('cancel'),
        showLoaderOnConfirm: true
    },
    async (c) => {
        if (!c) { setTimeout(loadlist, 0); return; }
        $('div.spinner.fixed').show('slow');
        try {
            await $.post('/plugins/folder.view3/server/delete.php', { type: type, id: id }).promise();
        } catch (e) {
            $('div.spinner.fixed').hide('slow');
            fv3ShowBanner(fv3I18nOr('delete-folder-failed', 'Could not delete folder "$1": $2', globalFolders[id].name || id, fv3FailReason(e)));
            return;
        }
        setTimeout(loadlist, 500);
    });
};

window.fv3DropDownButton = (eventPrefix, globalFolders, id, postCallback) => {
    folderEvents.dispatchEvent(new CustomEvent(eventPrefix + '-pre-folder-expansion', {detail: { id }}));
    const element = $(`.dropDown-${id}`);
    const state = element.attr('active') === "true";
    if (state) {
        element.children().removeClass('fa-chevron-up').addClass('fa-chevron-down');
        $(`tr.folder-id-${id}`).addClass('sortable');
        $(`tr.folder-id-${id} .folder-storage`).append($(`.folder-${id}-element`));
        element.attr('active', 'false');
    } else {
        element.children().removeClass('fa-chevron-down').addClass('fa-chevron-up');
        $(`tr.folder-id-${id}`).removeClass('sortable').removeClass('ui-sortable-handle').off().css('cursor', '');
        $(`tr.folder-id-${id}`).after($(`.folder-${id}-element`));
        $(`.folder-${id}-element > td > i.fa-arrows-v`).remove();
        element.attr('active', 'true');
        // listview() on view toggle skips readmore for cells hidden inside .folder-storage; rewrap on expand
        if (eventPrefix === 'docker') {
            const $readmoreEls = $(`.folder-${id}-element .docker_readmore`);
            if ($readmoreEls.length && typeof $readmoreEls.readmore === 'function') {
                $readmoreEls.readmore('destroy');
                $readmoreEls.readmore({
                    maxHeight: 32,
                    moreLink: "<a href='#' style='text-align:center'><i class='fa fa-chevron-down'></i></a>",
                    lessLink: "<a href='#' style='text-align:center'><i class='fa fa-chevron-up'></i></a>"
                });
            }
        }
    }
    if(globalFolders[id]) {
        globalFolders[id].status.expanded = !state;
    }
    folderEvents.dispatchEvent(new CustomEvent(eventPrefix + '-post-folder-expansion', {detail: { id }}));
    if (postCallback) postCallback();
};

// One home for "this container has an update to apply" — docker.js, dashboard.js and the
// advanced preview all gate on it. Only dockerman containers can be updated from the UI.
window.fv3HasUpdate = (ct) => !!(ct && ct.info && ct.info.State)
    && ct.info.State.Updated === false && ct.info.State.manager === 'dockerman';

// Allowlist sanitizer: the debug JSON only needs the fields the renderer actually
// consumes. Dumping the full Docker inspect blob leaked host volume paths (Binds/Mounts),
// ZFS mountpoints, log/template paths, and bloated the file ~10x. Keep an explicit allowlist.
// NOTE: this output feeds the debug JSON only, never rendering — dropping fields is safe.
window.fv3SanitizeContainersInfo = (containersInfo) => {
    var redactIP = (str) => typeof str === 'string' ? str.replace(/\b(\d{1,3}\.){3}\d{1,3}\b/g, 'x.x.x.x') : str;
    var out = {};
    try {
        Object.keys(containersInfo || {}).forEach(key => {
            var ct = containersInfo[key];
            if (!ct || typeof ct !== 'object') { out[key] = ct; return; }
            var info = ct.info || {};
            var st = info.State || {};
            var labels = ct.Labels || {};
            out[key] = {
                shortId: ct.shortId,
                shortImageId: ct.shortImageId,
                Image: ct.Image,
                State: ct.State,
                Status: ct.Status,
                Names: ct.Names,
                Labels: {
                    'folder.view3': labels['folder.view3'],
                    'net.unraid.docker.icon': labels['net.unraid.docker.icon']
                },
                Health: ct.Health ? { Status: ct.Health.Status } : undefined,
                info: {
                    Name: info.Name,
                    Shell: info.Shell,
                    State: {
                        Status: st.Status,
                        Running: st.Running,
                        Paused: st.Paused,
                        Autostart: st.Autostart,
                        Updated: st.Updated,
                        manager: st.manager,
                        WebUi: redactIP(st.WebUi),
                        TSWebUi: redactIP(st.TSWebUi)
                    }
                }
            };
        });
    } catch (e) {
        return { _sanitizeError: String(e) };
    }
    return out;
};

window.fv3CollectEnv = () => {
    const sample = (sel) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const cs = getComputedStyle(el);
        return {
            width: el.offsetWidth,
            height: el.offsetHeight,
            cssHeight: cs.height,
            overflow: cs.overflow,
            display: cs.display,
            flexWrap: cs.flexWrap,
            alignItems: cs.alignItems,
            alignContent: cs.alignContent,
            minWidth: cs.minWidth,
            maxWidth: cs.maxWidth,
            whiteSpace: cs.whiteSpace,
            borderStyle: cs.borderStyle,
            borderWidth: cs.borderWidth,
            borderColor: cs.borderColor,
            borderRadius: cs.borderRadius,
            padding: cs.padding,
            boxSizing: cs.boxSizing
        };
    };
    const tableSize = (id) => {
        const t = document.getElementById(id);
        if (!t) return null;
        return { offsetWidth: t.offsetWidth, scrollWidth: t.scrollWidth, rowCount: t.rows.length };
    };
    const readCssVars = (names) => {
        const cs = getComputedStyle(document.documentElement);
        const out = {};
        for (const n of names) out[n] = (cs.getPropertyValue(n) || '').trim();
        return out;
    };
    const collectStylesheets = () => {
        return [...document.querySelectorAll('link[rel="stylesheet"]')]
            .map(l => l.getAttribute('href'))
            .filter(h => h && h.includes('/folder.view3/'));
    };
    // Foreign stylesheets (a theme/custom plugin restyling the Docker table is a prime
    // layout-bug source and was previously uncaptured — only foreign scripts were).
    const collectForeignStylesheets = () => {
        return [...document.querySelectorAll('link[rel="stylesheet"]')]
            .map(l => l.getAttribute('href'))
            .filter(h => h && !h.includes('/folder.view3/'))
            .slice(0, 20);
    };
    // Deduped set of plugin dirs touching this page, from every <script src> and <link href>.
    // foreignPluginScripts is a capped raw list whose limit can be eaten by Unraid's own ~20 Vue
    // component scripts, hiding a late third-party script; this name-set can't be truncated that way,
    // so it gives a complete at-a-glance "what plugins are on this page" view.
    const collectActivePlugins = () => {
        const set = new Set();
        document.querySelectorAll('script[src], link[href]').forEach(el => {
            const u = el.getAttribute('src') || el.getAttribute('href') || '';
            const m = u.match(/\/plugins\/([^/?#]+)/);
            if (m) set.add(m[1]);
        });
        return [...set].sort();
    };
    // Per-column rendered geometry for whichever container tables exist on this page
    // (Docker tab = #docker_containers, VM tab = #kvm_table). This is what the width-fix
    // keys off and the most likely place a non-standard layout / sub-pixel rounding goes wrong.
    const tableLayoutFor = (tbl) => {
        const ths = [...tbl.querySelectorAll('thead > tr > th')];
        const styleEl = document.getElementById('fv3-width-style');
        return {
            tableLayout: tbl.style.tableLayout || getComputedStyle(tbl).tableLayout,
            widthStylePresent: !!styleEl,
            widthStyle: styleEl ? (styleEl.textContent || '').slice(0, 1500) : null,
            columns: ths.map((h, i) => ({
                i, cls: h.className || '', label: (h.textContent || '').trim().slice(0, 24),
                rectW: Math.round(h.getBoundingClientRect().width * 10) / 10,
                styleW: h.style.width || '', hidden: h.offsetParent === null && h.getBoundingClientRect().width === 0
            }))
        };
    };
    const collectTableLayout = () => {
        const out = {};
        ['docker_containers', 'kvm_table'].forEach(id => {
            const tbl = document.getElementById(id);
            if (tbl) out[id] = tableLayoutFor(tbl);
        });
        // Each page's own width state, where that page is loaded
        if (typeof window.fv3GetWidthState === 'function') out.widthState = window.fv3GetWidthState();
        if (typeof window.fv3GetVmWidthState === 'function') out.vmWidthState = window.fv3GetVmWidthState();
        return Object.keys(out).length ? out : null;
    };
    // Computed facts about one .folder-preview container — shared by every page type.
    const previewInfo = (prev) => {
        const cs = getComputedStyle(prev);
        return {
            offsetWidth: prev.offsetWidth, scrollWidth: prev.scrollWidth,
            justifyContent: cs.justifyContent, display: cs.display, flexWrap: cs.flexWrap,
            overflow: cs.overflow, className: prev.className,
            children: prev.children.length,
            wrappers: prev.querySelectorAll('.folder-preview-wrapper').length,
            dividers: prev.querySelectorAll('.folder-preview-divider').length
        };
    };
    // Per-folder manifest across ALL rendered folders, table-based (Docker/VM tr.folder)
    // and Dashboard showcase (.folder-showcase-outer). Captures preview cell placement,
    // the overflow mode actually applied (in className), and child/divider counts — so
    // "preview pushed right / clipped / wrong-content" is diagnosable on any page, for
    // every folder, not just the first one.
    // Every child cell of a row — index/class/colSpan/position/width/display. This is what
    // reveals a structural mismatch (e.g. the preview colspan cell landing far right because
    // a sibling cell isn't conforming to the locked column grid).
    const cellInfo = (c, i) => {
        const r = c.getBoundingClientRect();
        return { i, tag: c.tagName, cls: (c.className || '').slice(0, 30), colSpan: c.colSpan,
            left: Math.round(r.left), w: Math.round(r.width), disp: getComputedStyle(c).display };
    };
    const collectFolders = () => {
        const out = [];
        const rows = [...document.querySelectorAll('tr.folder')];
        rows.forEach((row, idx) => {
            const prev = row.querySelector('.folder-preview');
            const cell = prev ? [...row.children].find(td => td.contains(prev)) : null;
            const nameEl = row.querySelector('.folder-appname');
            const rec = {
                kind: 'row',
                id: (row.className.match(/folder-id-(\S+)/) || [])[1] || null,
                name: nameEl ? nameEl.textContent.trim().slice(0, 40) : null,
                cell: cell ? { colSpan: cell.colSpan, offsetLeft: cell.offsetLeft, offsetWidth: cell.offsetWidth } : null,
                cells: [...row.children].map(cellInfo),
                storageRows: row.querySelectorAll('.folder-storage tr').length,
                preview: prev ? previewInfo(prev) : null
            };
            if (idx === 0) {
                try {
                    const clone = row.cloneNode(true);
                    clone.querySelectorAll('.folder-storage').forEach(s => { s.innerHTML = ''; });
                    rec.skeletonHTML = clone.outerHTML.slice(0, 2500);
                    const st = row.querySelector('.folder-storage tr');
                    if (st) rec.firstStorageRowCells = [...st.children].map(cellInfo);
                } catch (_) {}
            }
            out.push(rec);
        });
        document.querySelectorAll('.folder-showcase-outer').forEach(box => {
            const prev = box.querySelector('.folder-preview');
            const nameEl = box.querySelector('.folder-appname, .folder-name');
            out.push({
                kind: 'showcase',
                name: nameEl ? nameEl.textContent.trim().slice(0, 40) : null,
                expanded: box.getAttribute('expanded'),
                offsetLeft: box.offsetLeft, offsetWidth: box.offsetWidth,
                preview: prev ? previewInfo(prev) : null
            });
        });
        return out;
    };
    // Browser-divergence signals — to settle whether a layout bug is Chrome-vs-Firefox.
    // Late SVG/icon layout (Gecko resolves intrinsic size later) widens the measure-before-load
    // race window; fractional DPR + scrollbar gutter change the width math between engines.
    const collectRenderSignals = () => {
        const folder = document.querySelector('#docker_containers tr.folder, #kvm_table tr.folder, .folder-showcase-outer');
        const icons = folder
            ? [...folder.querySelectorAll('img')].slice(0, 12).map(img => ({
                complete: img.complete, naturalW: img.naturalWidth, naturalH: img.naturalHeight,
                rectW: Math.round(img.getBoundingClientRect().width * 10) / 10,
                isSvg: /\.svg(\?|$)/i.test(img.currentSrc || img.src || '')
            }))
            : [];
        const tbl = document.getElementById('docker_containers') || document.getElementById('kvm_table');
        const parentW = tbl && tbl.parentElement ? tbl.parentElement.clientWidth : null;
        let fonts = null;
        try { fonts = { status: document.fonts && document.fonts.status, ready: !!window.fv3FontsReadyAt, readyAt: window.fv3FontsReadyAt || null }; } catch (_) {}
        let stats = null;
        try {
            stats = Object.assign({}, window.fv3StatsState, {
                apiAvailable: window.fv3ApiAvailable,
                cpuCores: window.fv3CpuCores,
                cpuThreads: window.fv3CpuThreads,
                wsReadyState: window.fv3StatsConnection ? window.fv3StatsConnection.readyState : null,
                listeners: Array.isArray(window.fv3StatsCallbacks) ? window.fv3StatsCallbacks.length : null
            });
        } catch (_) {}
        return {
            fonts,
            stats,
            icons,
            scrollbarGutter: (parentW != null) ? (window.innerWidth - parentW) : null,
            docClientWidth: document.documentElement.clientWidth,
            outerWidth: window.outerWidth,
            roLoopSettles: window._fv3ROLoopCount || 0,
            widthFixDiff: (typeof window.fv3WidthFixDiff === 'function') ? window.fv3WidthFixDiff() : null
        };
    };
    // Browser-measured load timing — navigation milestones + per-resource network timings for
    // the plugin's own assets and the preview-icon hosts. Lets you compare "when did each icon
    // finish downloading" against the width-fix run times in env.milestones (the race signal).
    const collectPerf = () => {
        const out = { navigation: null, resources: [] };
        try {
            const nav = performance.getEntriesByType('navigation')[0];
            if (nav) out.navigation = {
                type: nav.type,
                responseStart: Math.round(nav.responseStart),
                domContentLoaded: Math.round(nav.domContentLoadedEventEnd),
                loadEventEnd: Math.round(nav.loadEventEnd),
                duration: Math.round(nav.duration)
            };
            const want = /folder\.view3|githubusercontent|hotio\.dev|jsdelivr|lscr\.io|ghcr\.io|notifiarr|\.png|\.svg/i;
            out.resources = performance.getEntriesByType('resource')
                .filter(r => want.test(r.name))
                .slice(-80)
                .map(r => ({
                    name: r.name.slice(0, 200),
                    type: r.initiatorType,
                    start: Math.round(r.startTime),
                    end: Math.round(r.responseEnd),
                    dur: Math.round(r.duration),
                    size: r.transferSize || 0,
                    // HTTP status (modern browsers) — flags a 404/500 on a dependency the size/timing
                    // fields alone can't reveal; null where the browser doesn't expose it.
                    status: (typeof r.responseStatus === 'number') ? r.responseStatus : null
                }));
        } catch (_) {}
        return out;
    };
    // Table + ancestor widths — to spot a container/table forcing an unexpected width, or a
    // duplicate/nested list table that the folder rows might land in.
    const collectTableGeom = () => {
        const t = document.querySelector('#docker_containers, #kvm_table');
        if (!t) return null;
        const cs = getComputedStyle(t);
        const chain = [];
        let el = t;
        for (let i = 0; i < 5 && el; i++) {
            const r = el.getBoundingClientRect();
            chain.push({
                tag: el.tagName, id: el.id || '', cls: (el.className || '').slice(0, 30),
                clientW: el.clientWidth, scrollW: el.scrollWidth,
                rectW: +r.width.toFixed(2),
                overflowX: getComputedStyle(el).overflowX,
                // Firefox-only: how far this element can scroll horizontally (>0 => a scrollbar)
                scrollLeftMax: (typeof el.scrollLeftMax === 'number') ? el.scrollLeftMax : null,
                xOverflow: +(r.width - el.clientWidth).toFixed(2)
            });
            el = el.parentElement;
        }
        // The horizontal scrollbar is a SUB-PIXEL overflow Firefox renders and Chrome discards:
        // the table's fractional rendered width vs its scroll container's integer clientWidth, and
        // the th-width total the width-fix pins. Rounded width fields above hide it — these don't.
        const ths = [...t.querySelectorAll('thead > tr > th')];
        const thSum = ths.reduce((s, th) => s + th.getBoundingClientRect().width, 0);
        const parent = t.parentElement;
        const tableRectW = t.getBoundingClientRect().width;
        const overflow = parent ? {
            tableRectW: +tableRectW.toFixed(2),
            containerClientW: parent.clientWidth,
            containerScrollW: parent.scrollWidth,
            containerScrollLeftMax: (typeof parent.scrollLeftMax === 'number') ? parent.scrollLeftMax : null,
            overflowPx: +(parent.scrollWidth - parent.clientWidth).toFixed(2),
            subPixelOverflowPx: +(tableRectW - parent.clientWidth).toFixed(2),
            thSum: +thSum.toFixed(2),
            thSumVsClient: +(thSum - parent.clientWidth).toFixed(2)
        } : null;
        // Per-cell overflow scan — names exactly which cell's content/padding exceeds its column
        // (scrollWidth > clientWidth). This is the phantom-scrollbar / preview-collapse culprit
        // finder; reports padding + box-sizing so a zero-width-column padding leak is self-evident.
        const cellOverflows = [];
        const scanRows = [];
        const headRow = t.querySelector('thead > tr'); if (headRow) scanRows.push(['thead', headRow]);
        const folderRow = t.querySelector('tbody > tr.folder'); if (folderRow) scanRows.push(['folder', folderRow]);
        const ctRow = t.querySelector('tbody > tr.sortable:not(.folder)'); if (ctRow) scanRows.push(['container', ctRow]);
        scanRows.forEach(([kind, row]) => {
            [...row.cells].forEach(cell => {
                const over = cell.scrollWidth - cell.clientWidth;
                if (over > 0.5) {
                    const ccs = getComputedStyle(cell);
                    cellOverflows.push({
                        row: kind, idx: cell.cellIndex, colSpan: cell.colSpan,
                        cls: (cell.className || '').slice(0, 24),
                        sw: cell.scrollWidth, cw: cell.clientWidth, over: +over.toFixed(1),
                        padL: ccs.paddingLeft, padR: ccs.paddingRight, boxSizing: ccs.boxSizing,
                        // overflowX != visible => the content is CLIPPED and can't leak into the
                        // table's scrollWidth (e.g. the zeroed Uptime header) — not a live leak.
                        overflowX: ccs.overflowX, clipped: ccs.overflowX !== 'visible'
                    });
                }
            });
        });
        return {
            count: document.querySelectorAll(`#${t.id}`).length,
            nestedTables: t.querySelectorAll('table').length,
            tableLayout: cs.tableLayout, width: cs.width, minWidth: cs.minWidth,
            offsetWidth: t.offsetWidth, clientWidth: t.clientWidth, chain, overflow,
            cellOverflows: cellOverflows.slice(0, 16)
        };
    };
    // Self-test the colspan-preview fix against THIS page: transiently pin the folder preview cell
    // to the sum of the columns it spans, measure the preview before/after, then restore. On a
    // broken capture this shows previewBefore≈245 -> previewAfterPin≈full-width, proving the fix
    // from the affected user's own machine without anyone reproducing it. Read-only after restore.
    const collectColspanSelfTest = () => {
        try {
            const tbl = document.getElementById('docker_containers');
            const row = tbl && tbl.querySelector('tbody > tr.folder');
            if (!row) return null;
            const ths = [...tbl.querySelectorAll('thead > tr > th')];
            let idx = 0, target = null, spanStart = 0, span = 0;
            for (const cell of row.cells) {
                const csn = cell.colSpan || 1;
                if (csn >= 5 && !target) { target = cell; spanStart = idx; span = csn; }
                idx += csn;
            }
            if (!target) return null;
            const preview = target.querySelector('.folder-preview');
            const previewBefore = preview ? +preview.getBoundingClientRect().width.toFixed(1) : null;
            const cellBefore = +target.getBoundingClientRect().width.toFixed(1);
            let spannedThSum = 0;
            for (let k = spanStart; k < spanStart + span && k < ths.length; k++) spannedThSum += ths[k].getBoundingClientRect().width;
            spannedThSum = +spannedThSum.toFixed(1);
            const prevInline = target.style.width;
            target.style.width = Math.round(spannedThSum) + 'px';
            void target.getBoundingClientRect();
            const cellAfterPin = +target.getBoundingClientRect().width.toFixed(1);
            const previewAfterPin = preview ? +preview.getBoundingClientRect().width.toFixed(1) : null;
            target.style.width = prevInline;
            return {
                spannedThSum, cellBefore, cellAfterPin, previewBefore, previewAfterPin,
                collapsed: previewBefore != null && spannedThSum > 0 && previewBefore < spannedThSum * 0.6,
                fixWouldHelp: previewBefore != null && previewAfterPin != null && (previewAfterPin - previewBefore) > 20
            };
        } catch (e) { return { error: String(e) }; }
    };
    // Foreign inline <style> blocks (not FV3's own) that touch the lists, the Dashboard's tiles or the preview —
    // collectForeignStylesheets only sees <link>s, so an inline community-CSS override was invisible.
    const collectForeignInlineStyles = () => {
        // Require a selector of the lists' or tiles'; a bare `width:`/`nth-child` matched unrelated
        // libraries (Vaul drawer, readmore.js) and produced misleading "touchesTable" noise.
        const re = /docker_containers|docker_list|kvm_table|kvm_list|docker_view|vm_view|table\.dashboard|table-layout|folder-preview|\.folder\b|colspan/i;
        return [...document.querySelectorAll('style')]
            .filter(s => !(s.id && s.id.indexOf('fv3-') === 0) && !(typeof s.className === 'string' && s.className.indexOf('fv3-') === 0))
            .map(s => {
                const txt = s.textContent || '';
                const at = txt.search(re), hit = at >= 0;
                return { id: s.id || '', len: txt.length, touchesTable: hit, snippet: hit ? txt.slice(Math.max(0, at - 60)).replace(/\s+/g, ' ').slice(0, 300) : '' };
            })
            .filter(x => x.touchesTable)
            .slice(0, 8);
    };
    // Expected globals — a failed include leaves one undefined; a missing dependency is otherwise
    // only inferable. Records presence + version where the library exposes one.
    const collectGlobals = () => {
        const g = {};
        try { g.jQuery = (typeof window.jQuery !== 'undefined') ? ((window.jQuery.fn && window.jQuery.fn.jquery) || true) : false; } catch (_) { g.jQuery = false; }
        try { g.Chart = (typeof window.Chart !== 'undefined') ? (window.Chart.version || true) : false; } catch (_) { g.Chart = false; }
        try { g.i18n = !!(window.jQuery && window.jQuery.i18n); } catch (_) { g.i18n = false; }
        try { g.widthFix = typeof window.fv3InstallDockerTableWidthFix === 'function'; } catch (_) { g.widthFix = false; }
        try { g.detectApi = typeof window.fv3DetectApi === 'function'; } catch (_) { g.detectApi = false; }
        return g;
    };
    return {
        capturedAt: new Date().toISOString(),
        viewport: { innerWidth: window.innerWidth, innerHeight: window.innerHeight, devicePixelRatio: window.devicePixelRatio },
        userAgent: navigator.userAgent,
        path: location.pathname,
        unraidTheme: window.fv3UnraidTheme,
        graphqlAvailable: window.fv3ApiAvailable,
        advancedViewDocker: fv3CurrentDockerView() === 'advanced',
        pageState: fv3CollectPageState(),
        bodyFv3Attrs: {
            unraid: document.body.getAttribute('data-fv3-unraid'),
            preset: document.body.getAttribute('data-fv3-preset'),
            toggle: document.body.getAttribute('data-fv3-toggle')
        },
        externalInjections: {
            dockerVersions: !!document.querySelector('.changelog, .change-log-summary'),
            unraidNet: !!document.querySelector('[id*="unraid-net"], .unraid-net-connect-banner'),
            composeManager: !!document.querySelector('#compose'),
            foreignPluginScripts: [...document.querySelectorAll('script[src*="/plugins/"]')]
                .map(s => s.getAttribute('src'))
                .filter(src => src && !src.includes('/plugins/folder.view3/'))
                .slice(0, 20)
        },
        tables: { docker: tableSize('docker_containers'), vm: tableSize('kvm_table') },
        unraidRelease: window.fv3UnraidRelease || null,
        misaligned: fv3ListMisfits(),
        tableLayout: collectTableLayout(),
        tableGeom: collectTableGeom(),
        foldersRendered: collectFolders(),
        samples: {
            folderPreview: sample('tr.folder .folder-preview'),
            folderPreviewScroll: sample('tr.folder .folder-preview.fv3-overflow-scroll'),
            folderPreviewExpand: sample('tr.folder .folder-preview.fv3-overflow-expand'),
            folderNameSub: sample('tr.folder .folder-name-sub'),
            folderNameTd: sample('tr.folder td.folder-name'),
            ctName: sample('#docker_containers tr.sortable:not(.folder) td.ct-name, #docker_containers tr.folder-element td.ct-name'),
            updateColumn: sample('#docker_containers tr.sortable:not(.folder) td.updatecolumn, #docker_containers tr.folder-element td.updatecolumn')
        },
        cssVariables: readCssVars([
            '--fv3-accent-color',
            '--fv3-appname-color',
            '--fv3-toggle-color',
            '--fv3-toggle-hover-color',
            '--fv3-folder-row-border-width',
            '--fv3-folder-row-border-color',
            '--fv3-folder-row-radius',
            '--fv3-folder-row-padding',
            '--fv3-preview-row-border-width',
            '--fv3-preview-row-border-color',
            '--fv3-folder-preview-bg',
            '--fv3-preview-icon-size',
            '--fv3-folder-icon-size',
            '--fv3-folder-name-weight',
            '--fv3-border'
        ]),
        stylesheets: collectStylesheets(),
        foreignStylesheets: collectForeignStylesheets(),
        activePlugins: collectActivePlugins(),
        foreignInlineStyles: collectForeignInlineStyles(),
        globals: collectGlobals(),
        colspanSelfTest: collectColspanSelfTest(),
        customExtensions: {
            customPhpLoaded: !!document.querySelector('link[href*="/folder.view3/custom.php"], script[src*="/folder.view3/custom.php"]'),
            fv3PresetStyles: [...document.querySelectorAll('style[id^="fv3-"], style.fv3-preset-styles')].map(s => s.id || s.className).slice(0, 10)
        },
        // Eviction-proof page-load timeline + browser-measured timing, captured before
        // renderSignals re-runs the width-fix (which would add a 'widthfix' mark).
        milestones: Object.assign({}, window.fv3Milestones),
        iconLoads: [...(window.fv3IconLoads || [])],
        perf: collectPerf(),
        // renderSignals re-runs the width-fix to compute its diff, so it is evaluated last;
        // tableLayout/previewGeom above captured the original (pre-rerun) locked state.
        renderSignals: collectRenderSignals(),
        traceBuffer: [...(window.fv3TraceBuffer || [])],
        recentFailures: [...(window.fv3FailureBuffer || [])],
        listDraws: [...(window.fv3DrawLog || [])]
    };
};

// debug.js owns the capture helpers; the fuller fv3CollectEnv() above replaces its page-agnostic one.

// openBox and logging.htm take these as raw query values, so each one is encoded here
window.fv3RunUserScript = async (act, prom) => {
    const args = encodeURIComponent(act.script_args || '');
    try {
    if(act.script_sync) {
        let scriptVariables = {};
        let rawVars = await $.post("/plugins/user.scripts/exec.php",{action:'getScriptVariables',script:`/boot/config/plugins/user.scripts/scripts/${act.script}/script`}).promise();
        rawVars.trim().split('\n').forEach((e) => { const variable = e.split('='); scriptVariables[variable[0]] = variable[1] });
        if(scriptVariables['directPHP']) {
            $.post("/plugins/user.scripts/exec.php",{action:'directRunScript',path:`/boot/config/plugins/user.scripts/scripts/${act.script}/script`},function(data) {if(data) { openBox(data,act.name,800,1200, 'loadlist');}});
        } else {
            $.post("/plugins/user.scripts/exec.php",{action:'convertScript',path:`/boot/config/plugins/user.scripts/scripts/${act.script}/script`},function(data) {if(data) {openBox('/plugins/user.scripts/startScript.sh&arg1='+encodeURIComponent(String(data).trim())+'&arg2='+args,act.name,800,1200,true, 'loadlist');}});
        }
    } else {
        const cmd = await $.post("/plugins/user.scripts/exec.php",{action:'convertScript', path:`/boot/config/plugins/user.scripts/scripts/${act.script}/script`}).promise();
        prom.push($.get('/logging.htm?cmd=/plugins/user.scripts/backgroundScript.sh&arg1='+encodeURIComponent(String(cmd).trim())+'&arg2='+args+'&csrf_token='+encodeURIComponent(csrf_token)+'&done=Done').then(() => ({ success: true })));
    }
    } catch (e) { fv3ShowBanner(fv3I18nOr('user-script-failed', 'Could not run the user script — check the User Scripts plugin is installed and the script exists.')); }
};

// Row separators
window.fv3UpdateRowSeparators = (folderMap, folderId) => {
    const ids = folderId !== undefined ? [folderId] : Object.keys(folderMap);
    ids.forEach(id => {
        const folder = folderMap[id];
        if (!folder || !folder.settings.preview_row_separator || folder.settings.preview_overflow !== 1) return;
        const preview = $(`tr.folder-id-${id} div.folder-preview`)[0];
        if (!preview) return;
        preview.querySelectorAll('.fv3-row-separator').forEach(el => el.remove());
        const wrappers = $(`tr.folder-id-${id} div.folder-preview .folder-preview-wrapper`).get();
        if (wrappers.length < 2) return;
        let lastTop = wrappers[0].offsetTop;
        const rows = [[]];
        wrappers.forEach(w => {
            if (w.offsetTop - lastTop > w.offsetHeight / 2) { rows.push([]); lastTop = w.offsetTop; }
            rows[rows.length - 1].push(w);
        });
        if (rows.length > 1) {
            const sepColor = folder.settings.preview_row_separator_color || '';
            for (let i = 0; i < rows.length - 1; i++) {
                const lastInRow = rows[i][rows[i].length - 1];
                const nextRowFirst = rows[i + 1][0];
                const bottom = lastInRow.offsetTop + lastInRow.offsetHeight;
                const top = nextRowFirst.offsetTop;
                const sep = document.createElement('div');
                sep.className = 'fv3-row-separator';
                sep.style.top = Math.round((bottom + top) / 2) + 'px';
                if (sepColor) {
                    if (folder.settings.lock_colors) {
                        sep.style.backgroundColor = sepColor;
                    } else {
                        sep.style.setProperty('--fv3-separator-color', sepColor);
                    }
                }
                preview.appendChild(sep);
            }
        }
    });
};

window._fv3FolderMapGetter = null;
let _fv3SepTimer;

// Preview height sync
window.fv3SyncPreviewHeights = (cookieName) => {
    const isAdvanced = $.cookie(cookieName) == 'advanced';
    document.querySelectorAll('tr.folder div.folder-preview:not(.fv3-overflow-expand)').forEach(el => {
        el.style.height = '';
        const cpuCell = el.closest('tr').querySelector('td.folder-advanced');
        if (isAdvanced && cpuCell && cpuCell.offsetHeight > 0) {
            const targetHeight = cpuCell.offsetHeight - 10;
            const defaultHeight = el.offsetHeight;
            if (targetHeight > defaultHeight) {
                el.style.height = targetHeight + 'px';
            }
        }
    });
    document.querySelectorAll('tr.folder .folder-preview').forEach(el => {
        if (el._fv3CheckExpand) el._fv3CheckExpand();
        if (el._fv3ClipPreview) el._fv3ClipPreview();
    });
    if (_fv3FolderMapGetter) {
        clearTimeout(_fv3SepTimer);
        _fv3SepTimer = setTimeout(() => fv3UpdateRowSeparators(_fv3FolderMapGetter()), 300);
    }
    if (window.fv3SchedulePillSize) window.fv3SchedulePillSize();
};

// Unraid GraphQL API detection + helpers
window.fv3ApiAvailable = null;
window.fv3CpuCores = null;
window.fv3UnraidTheme = null;

// The folders and live stats wait for this answer: ask only for what the API has at hand (the CPU's details take it 100 ms or more)
const fv3ProbeApi = async () => {
    try {
        const { info } = await fv3GraphQL('{ info { versions { core { unraid } } display { theme } } }');
        fv3ApiAvailable = !!info.versions.core.unraid;
        window.fv3UnraidRelease = info.versions.core.unraid;
        window.fv3UnraidTheme = info.display.theme;
        fv3Debug('API', 'Unraid GraphQL API detected, Unraid:', window.fv3UnraidRelease, 'theme:', window.fv3UnraidTheme);
        // Kept for extensions; nothing in FV3 waits for it
        fv3GraphQL('{ info { cpu { cores } } }').then((data) => { fv3CpuCores = data.info.cpu.cores; }).catch((e) => fv3Debug('API', 'No CPU cores:', e.message));
    } catch (e) {
        fv3ApiAvailable = false;
        fv3Debug('API', 'GraphQL not available, using PHP fallback:', e.message);
    }
};
// One request per page, shared by every caller. They wait for it until 4 s after it was sent; a later answer still counts
let fv3ApiProbe = null;
window.fv3DetectApi = async () => {
    fv3ApiProbe = fv3ApiProbe || Promise.race([fv3ProbeApi(), new Promise((resolve) => setTimeout(resolve, 4000))]);
    await fv3ApiProbe;
    return fv3ApiAvailable;
};

window.fv3GraphQL = async (query, variables, signal) => {
    const resp = await fetch('/graphql', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': typeof csrf_token !== 'undefined' ? csrf_token : '' },
        credentials: 'same-origin',
        signal: signal,
        body: JSON.stringify(variables ? { query: query, variables: variables } : { query: query })
    });
    if (!resp.ok) throw new Error('GraphQL HTTP ' + resp.status);
    const json = await resp.json();
    if (json.errors && json.errors.length) throw new Error(json.errors[0].message);
    return json.data;
};

window.fv3IsDarkTheme = () => {
    const t = window.fv3UnraidTheme;
    if (t === 'black' || t === 'gray' || t === 'dark') return true;
    if (t === 'azure' || t === 'white' || t === 'light') return false;
    return document.documentElement.classList.contains('dark');
};

// Action name mapping: FV3 → GraphQL
var fv3DockerActionMap = {
    start: 'start', stop: 'stop', restart: 'restart', pause: 'pause', resume: 'unpause'
};
// No domain-stop or domain-restart: the API's stop powers the VM off after 10 s (unraid/api 2114) and its reboot gives up then;
// Unraid's own handler does neither
var fv3VmActionMap = {
    'domain-start': 'start', 'domain-pause': 'pause', 'domain-resume': 'resume',
    'domain-destroy': 'forceStop', 'domain-reset': 'reset'
};

// Container ID → the actions Unraid's own handler must run (lib.php fv3_unraid_only_actions), from the last list read
let fv3UnraidOnlyActions = {};
window.fv3NoteUnraidActions = (containersInfo) => {
    fv3UnraidOnlyActions = Object.fromEntries(Object.values(containersInfo || {}).map(ct => [ct.Id, ct.info?.State?.UnraidActions || []]));
};

// The action that gets a VM running again from paused, unknown or hibernated (pmsuspended); undefined for any other state
window.fv3VmResumeAction = (state) => ({ paused: 'domain-resume', unknown: 'domain-resume', pmsuspended: 'domain-pmwakeup' })[state];

// Unraid's answer to a container or VM action in the shape the folder actions read: a refusal's reason is in `success` (Events.php)
// or `error` (VMajax.php); an answer that is no object at all is a failure too
window.fv3ActionAnswer = (answer) => {
    if (!answer || typeof answer !== 'object') return { success: false, text: answer ? String(answer) : fv3I18nOr('request-failed', 'Request failed') };
    if (answer.success === true) return answer;
    // Events.php gives up on Docker after PHP's 60 s, while a longer stop or restart carries on
    if (answer.success === null) return { success: false, text: fv3I18nOr('action-still-running', 'Docker has not finished this action after 60 seconds, but it may still complete. Refresh the page in a minute to see.') };
    var reason = typeof answer.success === 'string' && answer.success ? answer.success : answer.error;
    return typeof reason === 'string' && reason ? { success: false, text: reason } : answer;
};

// A request that failed, in words. Status 200 is a page that is no answer (the login page): its status text is "OK"
const fv3RequestFailure = (err) => (err && err.status !== 200 && (err.statusText || err.message)) || fv3I18nOr('request-failed', 'Request failed');
// Settles every action, shows the reason of each one that was refused or failed, and reloads the list
window.fv3FinishActions = async (promises) => {
    const settled = await Promise.allSettled(promises);
    const results = settled.map(s => s.status === 'fulfilled' ? s.value : { success: false, text: fv3RequestFailure(s.reason) });
    const errors = results.filter(e => e.success !== true).map(e => escapeHtml(e.text || JSON.stringify(e)));
    fv3Debug('fv3FinishActions', results.length, 'actions, errors:', errors);
    if (errors.length) {
        swal({
            title: $.i18n('exec-error'),
            text: errors.join('<br>'),
            type: 'error',
            html: true,
            confirmButtonText: fv3I18nOr('ok', 'Ok')
        }, loadlist);
    }
    loadlist();
};

window.fv3DockerAction = (action, containerId, fullId) => {
    var gqlAction = (fv3UnraidOnlyActions[fullId] || []).includes(action) ? undefined : fv3DockerActionMap[action];
    var phpFallback = () => $.post(window.eventURL || '/update.htm', { action: action, container: containerId }, null, 'json').promise()
        .fail(() => fv3ShowBanner(fv3I18nOr('container-action-failed', 'The container action "$1" failed. Check your server connection.', action)))
        .then(fv3ActionAnswer);
    if (fv3ApiAvailable && gqlAction && fullId) {
        return fv3GraphQL('mutation($id: PrefixedID!) { docker { ' + gqlAction + '(id: $id) { id } } }', { id: fullId })
            .then(() => { fv3Debug('API', 'Docker', gqlAction, containerId, 'OK'); return { success: true }; })
            .catch((e) => {
                fv3DebugWarn('API', 'Docker GraphQL failed, falling back:', e.message);
                // Both failed: the banner names the failed request, the dialog gives the API's reason
                return phpFallback().then(undefined, () => ({ success: false, text: e.message }));
            });
    }
    return phpFallback();
};

window.fv3VmAction = (action, uuid) => {
    var gqlAction = fv3VmActionMap[action];
    var phpFallback = () => $.post('/plugins/dynamix.vm.manager/include/VMajax.php', { action: action, uuid: uuid }, null, 'json').promise()
        .fail(() => fv3ShowBanner(fv3I18nOr('vm-action-failed', 'The VM action "$1" failed. Check your server connection.', action.replace('domain-', ''))))
        .then(fv3ActionAnswer);
    if (fv3ApiAvailable && gqlAction) {
        return fv3GraphQL('mutation($id: PrefixedID!) { vm { ' + gqlAction + '(id: $id) } }', { id: uuid })
            .then(() => { fv3Debug('API', 'VM', gqlAction, uuid, 'OK'); return { success: true }; })
            .catch((e) => {
                fv3DebugWarn('API', 'VM GraphQL failed, falling back:', e.message);
                // Both failed: the banner names the failed request, the dialog gives the API's reason
                return phpFallback().then(undefined, () => ({ success: false, text: e.message }));
            });
    }
    return phpFallback();
};

// fv3GraphQL has no timeout, so a hung /graphql would stall the
// render this feeds. Cap it and fall through to the PHP value instead.
window.fv3CheckUpdates = async (timeoutMs = 4000) => {
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer;
    var bail = new Promise(resolve => { timer = setTimeout(() => { if (ctl) ctl.abort(); resolve('__fv3_timeout'); }, timeoutMs); });
    var work = (async () => {
        if (!await fv3DetectApi()) return {};
        // Not containerUpdateStatuses: it re-runs Unraid's list script, so it lands about when the list does and the draw waits (a flash).
        // These look up the image Docker lists: one listed by image ID (its tag moved on) gets null, so lib.php's status for it stands
        var data = await fv3GraphQL('{ docker { containers { names isUpdateAvailable isRebuildReady } } }', undefined, ctl && ctl.signal);
        var containers = data && data.docker && data.docker.containers;
        if (!Array.isArray(containers)) return {};
        var result = {};
        for (var i = 0; i < containers.length; i++) {
            var ct = containers[i] || {};
            // API returns docker-style names ('/plex') — strip the slash to match FV3 names
            var name = String((Array.isArray(ct.names) && ct.names[0]) || '').replace(/^\//, '');
            result[name] = ct.isRebuildReady ? 'REBUILD_READY' : ct.isUpdateAvailable === true ? 'UPDATE_AVAILABLE' : ct.isUpdateAvailable === false ? 'UP_TO_DATE' : 'UNKNOWN';
        }
        fv3Debug('API', 'Update check complete:', Object.keys(result).length, 'containers');
        return result;
    })();
    // the loser of the race is still live — swallow its result so a late reject isn't unhandled
    work.catch(() => {});
    try {
        var won = await Promise.race([work, bail]);
        if (won === '__fv3_timeout') { fv3DebugWarn('API', 'Update check timed out after', timeoutMs, 'ms — using PHP status'); return {}; }
        return won;
    } catch (e) {
        fv3Debug('API', 'Update check failed:', e.message);
        return {};
    } finally {
        clearTimeout(timer);
    }
};

// API is authoritative where it has an opinion; UNKNOWN/absent leaves the PHP value
// (lib.php fv3_container_update_status) intact so non-API installs keep working.
window.fv3ApplyUpdateStatuses = (containersInfo, statuses) => {
    if (!containersInfo || !statuses || !Object.keys(statuses).length) return 0;
    var map = { UPDATE_AVAILABLE: false, REBUILD_READY: false, UP_TO_DATE: true };
    var applied = 0;
    Object.keys(containersInfo).forEach(name => {
        var st = statuses[name];
        if (!Object.prototype.hasOwnProperty.call(map, st)) return;
        var ct = containersInfo[name];
        if (!ct || !ct.info || !ct.info.State) return;
        if (ct.info.State.Updated !== map[st]) {
            fv3Debug('API', 'Update status override:', name, ct.info.State.Updated, '->', map[st], `(${st})`);
        }
        ct.info.State.Updated = map[st];
        applied++;
    });
    fv3Debug('API', 'Applied API update status to', applied, 'containers');
    return applied;
};

// Organizer sync
window.fv3OrganizerSyncDone = false;

window.fv3SyncOrganizer = async (folders) => {
    if (!fv3ApiAvailable || fv3OrganizerSyncDone) return;
    fv3OrganizerSyncDone = true;

    try {
        var data = await fv3GraphQL(
            '{ docker { organizer { views { id rootId flatEntries { id type name childrenIds } } } } }'
        );
        var views = data && data.docker && data.docker.organizer && data.docker.organizer.views;
        if (!views || !views.length) { fv3Debug('OrgSync', 'No organizer views, skipping'); return; }

        var entries = views[0].flatEntries || [];
        var rootId = views[0].rootId;
        var orgFolders = {};
        var orgEntries = {};
        var containerIds = {};
        var inRoot = {};
        for (var i = 0; i < entries.length; i++) {
            var e = entries[i];
            if (e.id === rootId) {
                (e.childrenIds || []).forEach(function(id) { inRoot[id] = true; });
            } else if (e.type === 'folder' || e.type === 'group') {
                if (!orgFolders[e.name]) orgFolders[e.name] = e;
            } else {
                // API returns docker-style names ('/plex') — strip the slash to match FV3 names
                orgEntries[(e.name || '').replace(/^\//, '')] = e.id;
                containerIds[e.id] = true;
            }
        }

        // registry = organizer folders FV3 itself created — the only ones safe to delete on FV3 rename/delete
        var registry = [], regOk = false;
        try {
            var regResp = await fetch('/plugins/folder.view3/server/read_organizer_registry.php', { credentials: 'same-origin' });
            registry = (((await regResp.json()) || {}).folders) || [];
            regOk = true;
        } catch (eReg) { /* registry unavailable — skip all cleanup this round */ }

        var seen = {};
        var created = 0, updated = 0, deleted = 0;

        for (var fv3Id in folders) {
            var folder = folders[fv3Id];
            var name = folder.name;
            if (!name || seen[name]) continue;
            seen[name] = true;

            // containers is an array of names (dashboard) or a name-keyed object (docker page)
            var containerNames = Array.isArray(folder.containers) ? folder.containers : Object.keys(folder.containers || {});
            var childIds = containerNames.map(function(n) { return orgEntries[n]; }).filter(Boolean);
            // members exist but none resolved = lookup failure, not an empty folder — never strip
            if (containerNames.length && !childIds.length) { fv3Debug('OrgSync', 'No members resolved for', name, '— skipping'); continue; }

            var existing = orgFolders[name];
            if (existing) {
                var cur = {};
                (existing.childrenIds || []).forEach(function(id) { cur[id] = true; });
                var want = {};
                childIds.forEach(function(id) { want[id] = true; });
                // move, don't set: moveDockerEntriesToFolder detaches from every old parent (no root duplicates)
                var toAdd = childIds.filter(function(id) { return !cur[id] || inRoot[id]; });
                // containers dropped from the FV3 folder go back to root; never touch nested user folders
                var toEvict = (existing.childrenIds || []).filter(function(id) { return containerIds[id] && !want[id]; });
                if (toAdd.length) {
                    await fv3GraphQL(
                        'mutation($ids: [String!]!, $fid: String!) { moveDockerEntriesToFolder(sourceEntryIds: $ids, destinationFolderId: $fid) { version } }',
                        { ids: toAdd, fid: existing.id }
                    );
                }
                if (toEvict.length) {
                    await fv3GraphQL(
                        'mutation($ids: [String!]!, $fid: String!) { moveDockerEntriesToFolder(sourceEntryIds: $ids, destinationFolderId: $fid) { version } }',
                        { ids: toEvict, fid: rootId }
                    );
                }
                if (toAdd.length || toEvict.length) updated++;
            } else {
                await fv3GraphQL(
                    'mutation($n: String!, $ids: [String!]) { createDockerFolderWithItems(name: $n, sourceEntryIds: $ids) { version } }',
                    { n: name, ids: childIds }
                );
                created++;
            }
        }

        // FV3-registered folders whose FV3 folder no longer exists (deleted or renamed) — remove the
        // organizer twin; its containers return to the organizer root. Unregistered folders are never touched.
        for (var d = 0; d < registry.length; d++) {
            var staleName = registry[d];
            if (regOk && !seen[staleName] && orgFolders[staleName] && orgFolders[staleName].id !== rootId) {
                await fv3GraphQL(
                    'mutation($ids: [String!]!) { deleteDockerEntries(entryIds: $ids) { version } }',
                    { ids: [orgFolders[staleName].id] }
                );
                deleted++;
            }
        }
        // registry follows the mirrored FV3 folder names (adopts folders created before the registry existed)
        var newRegistry = Object.keys(seen).sort();
        if (regOk && newRegistry.join('\n') !== registry.slice().sort().join('\n')) {
            try {
                await fetch('/plugins/folder.view3/server/update_organizer_registry.php', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                    credentials: 'same-origin',
                    body: 'folders=' + encodeURIComponent(JSON.stringify(newRegistry)) +
                          '&csrf_token=' + encodeURIComponent(typeof csrf_token !== 'undefined' ? csrf_token : '')
                });
            } catch (eReg2) { /* flash write failed — retried next sync */ }
        }

        if (created || updated || deleted) fv3Debug('OrgSync', 'Done:', { created: created, updated: updated, deleted: deleted });
    } catch (e) {
        // unconditional console.warn — a silent mirror failure hid a broken feature for two weeks
        console.warn('[FV3] Organizer sync failed (non-fatal):', e.message);
        fv3DebugWarn('OrgSync', 'Sync failed (non-fatal):', e.message);
    }
};

// Stats connections
window.fv3StatsConnection = null;
window.fv3StatsCallbacks = [];
// Live-stats diagnostics: which transport is active and whether data is actually flowing.
// Covers the "graphs blank/frozen" class of report that the layout capture can't see.
window.fv3StatsState = { transport: null, lastStatAt: null, statCount: 0, fallbacks: 0 };
window.fv3StatsMark = (transport) => {
    window.fv3StatsState.transport = transport;
    window.fv3StatsState.lastStatAt = Math.round((typeof performance !== 'undefined' && performance.now ? performance.now() : 0) * 10) / 10;
    window.fv3StatsState.statCount++;
    window.fv3Mark('stats-first');
};

// Logical CPUs (docker's NCPU): docker counts one thread as 100%. Not the API's cores, which leave out hyper-threads
window.fv3CpuThreads = 1;
let fv3CpuThreadsReq = null;
const fv3RetryCpuThreads = (err) => {
    fv3DebugWarn('init', 'error fetching CPU count', err);
    fv3CpuThreadsReq = null;
    setTimeout(fv3LoadCpuThreads, 10000);
};
// Settles even when cpu.php fails, hangs or answers no count (stats wait on it); each of those is asked again 10 s later
window.fv3LoadCpuThreads = () => fv3CpuThreadsReq || (fv3CpuThreadsReq = $.ajax({ url: '/plugins/folder.view3/server/cpu.php', timeout: 10000 }).then((data) => {
    const n = parseInt(data, 10);
    if (!(n > 0)) return fv3RetryCpuThreads(data);
    window.fv3CpuThreads = n;
    fv3Debug('init', `CPU threads: ${window.fv3CpuThreads}`);
}, fv3RetryCpuThreads));
// A container's share of the whole CPU: the API sends a number, docker stats text like "12.5%", or "--" when it has no reading
window.fv3CpuShare = (cpu) => {
    const share = (typeof cpu === 'number' ? cpu : parseFloat(String(cpu).replace('%', ''))) / window.fv3CpuThreads;
    return Number.isFinite(share) ? share : 0;
};
// A number FV3 writes, with Unraid's decimal mark (window.fv3DecimalPoint, from langs/script.php)
window.fv3Decimal = (text) => String(text).replace('.', window.fv3DecimalPoint || '.');
// The API relays docker stats screen output, so an id can carry its clear-screen codes (\e[J\e[H)
window.fv3StatShortId = (rawId) => String(rawId).replace(/\x1b\[[0-?]*[ -\/]*[@-~]/g, '').replace(/[\x00-\x1f]/g, '').split(':').pop().substring(0, 12);
// docker stats "id;cpu%;used / limit" lines (Unraid's dockerload feed, docker_load.php) as {id: {cpu, mem: [used, limit]}}
window.fv3ParseDockerLoad = (text) => {
    const load = {};
    for (const line of String(text || '').split('\n')) {
        const exp = line.split(';');
        if (exp.length >= 3) load[exp[0]] = { cpu: exp[1], mem: exp[2].split(' / ') };
    }
    return load;
};

window.fv3ConnectStats = (onData, onFallback) => {
    if (fv3ApiAvailable) {
        fv3StatsCallbacks.push(onData);
        if (fv3StatsConnection && fv3StatsConnection.readyState <= 1) {
            fv3Debug('API', 'WebSocket already connected, added listener');
            return fv3StatsConnection;
        }
        try {
            return fv3ConnectStatsWebSocket(onFallback);
        } catch (e) {
            fv3DebugWarn('API', 'WebSocket stats init failed, using SSE');
            if (onFallback) onFallback();
        }
    }
    return null;
};

window.fv3ConnectStatsWebSocket = (onFallback) => {
    var wsUrl = (location.protocol === 'https:' ? 'wss:' : 'ws:') + '//' + location.host + '/graphql';
    var ws = new WebSocket(wsUrl, 'graphql-transport-ws');
    // The API's collector can stop without an error or complete (unraid/api#2120): 15 s of silence closes the stream, so onclose falls back
    var stallTimer = null;
    var armStall = () => {
        clearTimeout(stallTimer);
        stallTimer = setTimeout(() => {
            fv3DebugWarn('API', 'WebSocket stats silent for 15 s, falling back');
            ws.close();
        }, 15000);
    };

    ws.onopen = () => {
        armStall();
        ws.send(JSON.stringify({ type: 'connection_init', payload: { 'x-csrf-token': typeof csrf_token !== 'undefined' ? csrf_token : '' } }));
        setTimeout(() => {
            ws.send(JSON.stringify({
                id: 'fv3-stats',
                type: 'subscribe',
                payload: { query: 'subscription { dockerContainerStats { id cpuPercent memUsage } }' }
            }));
        }, 200);
        window.fv3StatsState.transport = 'websocket';
        fv3Debug('API', 'WebSocket stats connected');
    };

    ws.onmessage = (event) => {
        var msg = fv3SafeParse(event.data, null);
        if (!msg) return;
        if (msg.type === 'next' && msg.payload && msg.payload.data && msg.payload.data.dockerContainerStats) {
            var raw = msg.payload.data.dockerContainerStats;
            var stat = {
                shortId: fv3StatShortId(raw.id),
                cpuPercent: raw.cpuPercent,
                mem: raw.memUsage.split(' / ')
            };
            window.fv3StatsMark('websocket');
            armStall();
            for (var i = 0; i < fv3StatsCallbacks.length; i++) {
                try { fv3StatsCallbacks[i](stat); } catch(e) {}
            }
        } else if (msg.type === 'error' || msg.type === 'complete') {
            // An ended subscription sends nothing more: close, so onclose falls back like an error
            fv3DebugWarn('API', `WebSocket subscription ${msg.type}:`, msg.payload);
            ws.close();
        }
    };

    ws.onerror = () => {
        clearTimeout(stallTimer);
        fv3DebugWarn('API', 'WebSocket stats error, falling back to SSE');
        fv3StatsConnection = null;
        fv3StatsCallbacks = [];
        window.fv3StatsState.fallbacks++;
        window.fv3StatsState.transport = 'sse';
        if (onFallback) onFallback();
    };

    var fv3WsClosing = false;
    ws.onclose = () => {
        clearTimeout(stallTimer);
        if (fv3StatsConnection === ws) {
            fv3StatsConnection = null;
            fv3StatsCallbacks = [];
            if (!fv3WsClosing && onFallback) { window.fv3StatsState.fallbacks++; window.fv3StatsState.transport = 'sse'; onFallback(); }
        }
    };

    fv3StatsConnection = ws;
    fv3Cleanups.push(() => { fv3WsClosing = true; if (ws.readyState <= 1) ws.close(); });
    return ws;
};

window.fv3DisconnectStats = () => {
    if (fv3StatsConnection) {
        if (fv3StatsConnection.close) fv3StatsConnection.close();
        fv3StatsConnection = null;
    }
};

fv3Cleanups.push(fv3DisconnectStats);

fv3DetectApi();

// Preview mode setup (overflow: expand / overflow: scroll)
window.fv3SetupPreviewMode = (folder, id) => {
    const $preview = $(`tr.folder-id-${id} div.folder-preview`);
    const el = $preview[0];
    if (!el) return;
    if (window.fv3RecordIconLoads) window.fv3RecordIconLoads(el);
    // Fit in the observer itself, before the frame is painted: a requestAnimationFrame from here would show one frame unfitted
    const fitOnResize = (fit) => fv3DrawObserver(new ResizeObserver(() => fit())).observe(el);

    if (folder.settings.preview_overflow === 1) {
        $preview.addClass('fv3-overflow-expand');
        if (folder.settings.preview_row_separator) {
            $preview.addClass('fv3-has-separators');
        }
        const checkExpand = () => {
            const wrappers = el.querySelectorAll('.folder-preview-wrapper');
            const isWrapped = wrappers.length >= 2 &&
                wrappers[wrappers.length - 1].offsetTop - wrappers[0].offsetTop > wrappers[0].offsetHeight / 2;
            const wasExpand = el.classList.contains('fv3-overflow-expand');
            if (isWrapped && !wasExpand) el.classList.add('fv3-overflow-expand');
            else if (!isWrapped && wasExpand) el.classList.remove('fv3-overflow-expand');
            if (isWrapped) {
                const prev = el.style.minHeight;
                el.style.minHeight = '';
                void el.offsetHeight;
                const needed = el.scrollHeight + 'px';
                if (prev !== needed) el.style.minHeight = needed;
                else el.style.minHeight = prev;
            } else if (el.style.minHeight) {
                el.style.minHeight = '';
            }
        };
        const onPreviewSettled = () => {
            checkExpand();
            // This draw's folder, not the page's folder map: that is replaced once the draw is done
            if (folder.settings.preview_row_separator) fv3UpdateRowSeparators({ [id]: folder }, id);
            // Now, not with the scheduled pass: the pill's old height would hold the row open until then
            fv3SizeFolderPills(el.closest('tr'));
        };
        el._fv3CheckExpand = onPreviewSettled;
        requestAnimationFrame(onPreviewSettled);
        el.querySelectorAll('img').forEach(img => {
            if (!img.complete) {
                img.addEventListener('load', () => requestAnimationFrame(onPreviewSettled), { once: true });
                img.addEventListener('error', () => requestAnimationFrame(onPreviewSettled), { once: true });
            }
        });
        fitOnResize(onPreviewSettled);
    } else if (folder.settings.preview_overflow === 2) {
        $preview.addClass('fv3-overflow-scroll');
        const fitScroll = () => {
            el.classList.add('fv3-overflow-scroll');
            if (el.scrollWidth <= el.clientWidth) el.classList.remove('fv3-overflow-scroll');
        };
        requestAnimationFrame(fitScroll);
        fitOnResize(fitScroll);
    } else {
        const clipPreview = () => {
            const children = el.children;
            for (let i = 0; i < children.length; i++) {
                children[i].style.display = '';
            }
            let firstTop = -1;
            let clipping = false;
            let lastVisibleDivider = null;
            for (let i = 0; i < children.length; i++) {
                const child = children[i];
                const isWrapper = child.classList.contains('folder-preview-wrapper');
                const isDivider = child.classList.contains('folder-preview-divider');
                if (clipping) {
                    child.style.display = 'none';
                    continue;
                }
                if (isWrapper) {
                    if (firstTop < 0) firstTop = child.offsetTop;
                    if (child.offsetTop - firstTop > child.offsetHeight / 2) {
                        clipping = true;
                        child.style.display = 'none';
                        if (lastVisibleDivider) lastVisibleDivider.style.display = 'none';
                        continue;
                    }
                }
                if (isDivider) lastVisibleDivider = child;
            }
        };
        el._fv3ClipPreview = clipPreview;
        requestAnimationFrame(clipPreview);
        el.querySelectorAll('img').forEach(img => {
            if (!img.complete) {
                img.addEventListener('load', () => requestAnimationFrame(clipPreview), { once: true });
            }
        });
        fitOnResize(clipPreview);
    }
};

// Current Docker list view ('basic' | 'advanced'). Read from the cookie (authoritative the instant a
// toggle is registered) so column-visibility decisions don't depend on Unraid's mid-toggle DOM state.
window.fv3CurrentDockerView = () => {
    try {
        if (typeof $ !== 'undefined' && $.cookie) return $.cookie('docker_listview_mode') === 'advanced' ? 'advanced' : 'basic';
    } catch (_) {}
    return /(?:^|;\s*)docker_listview_mode=advanced(?:;|$)/.test(document.cookie) ? 'advanced' : 'basic';
};

// Per-view (basic|advanced) width snapshot cache: { collapsed, expanded, genuine flags, ... }.
let _fv3ViewCache = {};

// An element's style attribute put back as it was read (null: it had none)
window.fv3PutStyle = (el, style) => { if (style === null) el.removeAttribute('style'); else el.setAttribute('style', style); };

// Columns locked to their measured widths: fixed layout at integer DPR; auto at fractional DPR (fixed breaks the colspan preview cell there)
window.fv3LockedLayout = () => (Number.isInteger(window.devicePixelRatio) ? 'fixed' : 'auto');

// measure() run with every folder's members in the table at once, hidden, then put back: the same rows whichever folders are open, so
// at one list width the widths measured with a folder open are the ones measured with all shut. Returns what measure() returns
window.fv3WithMembersIn = (tbl, measure) => {
    const stored = Array.from(tbl.querySelectorAll(':scope > tbody > tr.folder .folder-storage')).map(storage => {
        const children = Array.from(storage.children);
        return { storage, children, styles: children.map(c => c.getAttribute('style')) };
    });
    try {
        stored.forEach(({ storage, children }) => {
            // !important: an inline !important outranks every stylesheet, so no theme or custom CSS shows a row while it is measured
            children.forEach(c => { c.style.cssText += ';visibility:hidden !important;'; });
            storage.closest('tr.folder').after(...children);
        });
        return measure();
    } finally {
        stored.forEach(({ storage, children, styles }) => {
            storage.append(...children);
            children.forEach((c, i) => fv3PutStyle(c, styles[i]));
        });
    }
};

// "Listing height: fixed" (thead/tbody.fixed): the room the rows leave for the list's own scrollbar (folder-common.css); null when not fixed
window.fv3ListGutter = (tbl) => {
    const body = tbl.tBodies[0];
    if (!body || !body.classList.contains('fixed')) return null;
    const cs = getComputedStyle(body);
    return body.offsetWidth - body.clientWidth - (parseFloat(cs.borderLeftWidth) || 0) - (parseFloat(cs.borderRightWidth) || 0);
};

// The width of the list's box that its columns were last fitted to
let _fv3FittedWidth = 0;

// fit() sizes a list's columns to its box, and again when the box then has another width: columns that make the page taller or shorter show
// or hide its scrollbar. The first refit may be to a wider box; wider after that, the narrower fit is kept: the two would take turns
window.fv3FitToBox = (box, fit) => {
    fit();
    for (let refits = 0; refits < 3 && box.clientWidth && box.clientWidth !== _fv3FittedWidth; refits++) {
        if (refits && box.clientWidth > _fv3FittedWidth) return;
        fit();
    }
};

// measure(gutter) run with the list drawn as one table: at a fixed height (fv3ListGutter) its header is laid out apart from the rows.
// fv3WithMembersIn goes inside it: rows added while the list still scrolls on its own move the reader. Returns what measure() returns
window.fv3AsOneTable = (tbl, measure) => {
    const gutter = fv3ListGutter(tbl);
    const parts = [tbl.tHead, ...tbl.tBodies].filter(el => el && el.classList.contains('fixed'));
    const box = tbl.parentElement;
    const boxStyle = box.getAttribute('style');
    const unpinned = document.createElement('style');
    // !important: Unraid pins each cell inline at its last drawn width, a VM's details' too
    unpinned.textContent = `#${tbl.id} > tbody td, #${tbl.id} > tbody th { width: auto !important; }`;
    try {
        // The list drawn for measuring is taller or shorter: the page's scrollbar that shows or goes with it must not change the box
        box.style.width = getComputedStyle(box).width;
        _fv3FittedWidth = box.clientWidth;
        if (gutter !== null) document.head.appendChild(unpinned);
        parts.forEach(el => el.classList.remove('fixed'));
        return measure(gutter);
    } finally {
        unpinned.remove();
        parts.forEach(el => el.classList.add('fixed'));
        fv3PutStyle(box, boxStyle);
    }
};

// A fixed-height list's rows are a table of their own: each cell gets its headers' widths. Unpinned: an orphan image's middle cell, and
// the cells inside a VM's details. ownCells, over the rules before them: [selector, first column, last column]
window.fv3PinRows = (tbl, widths, ownCells) => {
    let sheet = document.getElementById('fv3-row-widths');
    if (!sheet) {
        sheet = document.createElement('style');
        sheet.id = 'fv3-row-widths';
        document.head.appendChild(sheet);
    }
    // jQuery UI's stand-in for a dragged row has a folder's class on the row but none on its cells
    const rows = `#${tbl.id} > tbody.fixed > tr`, row = `${rows}:not(.ui-sortable-placeholder)`;
    const last = widths.length - 1;
    const rule = ([cell, from, to]) => {
        const w = widths.slice(from, to + 1).reduce((a, b) => a + b, 0);
        // !important: Unraid's inline pins, and folder-common.css's max-width on a folder's preview
        return `${row}${cell} { box-sizing: border-box !important; width: ${w}px !important; max-width: ${w}px !important; }`;
    };
    // First and last cells after the middle ones: an orphan image's last cell is its third
    sheet.textContent = [
        ...widths.slice(1, last).map((w, i) => rule([`:not(.folder) > td:nth-child(${i + 2})`, i + 1, i + 1])),
        rule([' > td:first-child:not([colspan])', 0, 0]),
        rule([' > td:last-child:not([colspan])', last, last]),
        // !important: Unraid's inline pins, and the rules above
        `${row}:not(.folder) > td[colspan], ${row} td td, ${row} td th { width: auto !important; max-width: none !important; }`,
        // A cell across the whole row: the empty list's line has no other row to widen it. !important: the rule above
        `${row}:not(.folder) > td[colspan]:only-child { width: ${widths.reduce((a, b) => a + b, 0)}px !important; box-sizing: border-box; }`,
        ...ownCells.map(rule),
        // The stand-in draws the cells its view hides too, a column more than the other rows
        `${rows}.ui-sortable-placeholder > td + td { display: none; }`,
    ].join('\n');
};

// lock() run when the list's box is not as wide as its columns were fitted to: the page's scrollbar showing, or a window resize. A box
// hidden in a tab has no width. In the callback, before the frame paints: a timer would draw the list past its narrower box first
let _fv3ListBox = null;
window.fv3WatchListBox = (box, lock) => {
    if (_fv3ListBox === box) return;
    _fv3ListBox = box;
    const observer = new ResizeObserver(() => { if (box.clientWidth && box.clientWidth !== _fv3FittedWidth) lock(); });
    observer.observe(box);
    fv3Cleanups.push(() => observer.disconnect());
};

// Unraid keeps a dragged row inside the list, so a folder held by its handle stops short of the middle of a shorter first or last row
// and cannot take its place: the row may go out as far as the pointer needs to reach either end
$(document).on('sortstart', '#docker_list, #kvm_list', (e) => {
    const drag = $(e.currentTarget).sortable('instance');
    if (!drag.containment) return;
    drag.containment[1] -= drag.offset.click.top;
    drag.containment[3] += drag.helperProportions.height - drag.offset.click.top;
});

// The rows' widest autostart switch line, a folder's or a member's: the cell's padding, then the track and its labels with their margins
// (FV3's toggle styles add some). Its widest label counts, shown or not: a switch flipped later shows another, and nothing re-measures
window.fv3WidestSwitchLine = (rows) => {
    const outerW = (el, cs = getComputedStyle(el)) => el.getBoundingClientRect().width + (parseFloat(cs.marginLeft) || 0) + (parseFloat(cs.marginRight) || 0);
    const lines = rows.map(row => row.querySelector(':scope > td > .switch-button-background')).filter(Boolean)
        .map(track => ({ track, labels: Array.from(track.parentElement.querySelectorAll(':scope > .switch-button-label')) }));
    lines.forEach(l => { l.shown = l.labels.filter(x => getComputedStyle(x).display !== 'none').reduce((a, x) => a + outerW(x), 0); });
    const labels = lines.flatMap(l => l.labels);
    const styles = labels.map(x => x.getAttribute('style'));
    let widest = 0;
    try {
        // Every label shown at once, then read: one layout. !important: switchButton hides a label inline, FV3 a mixed folder's On and Off
        labels.forEach(x => { x.style.cssText += ';display:inline-block !important;visibility:hidden !important;'; });
        lines.forEach(({ track, labels: own, shown }) => {
            const cs = getComputedStyle(track.parentElement);
            const w = outerW(track) + Math.max(shown, ...own.map(x => outerW(x))) + (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
            if (w > widest) widest = w;
        });
    } finally {
        labels.forEach((x, i) => fv3PutStyle(x, styles[i]));
    }
    return widest;
};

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

// A container's middle cells that stay on one line: Unraid's nowrap ones (Volume Mappings wraps)
const fv3OneLineCells = (row) => Array.from(row.cells).slice(2, 7).filter(td => getComputedStyle(td).whiteSpace === 'nowrap');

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
    headers.forEach(th => { th.style.width = ''; th.style.boxSizing = ''; th.style.padding = ''; th.style.fontSize = ''; th.style.overflow = ''; });
    tbl.style.tableLayout = '';
    tbl.style.minWidth = '';
    void tbl.offsetHeight;
    void document.body.offsetHeight;

    const firstFolder = tbl.querySelector('tr.folder');
    // A fixed-height list is sized without folders too: its header, cleared above, no longer matches Unraid's pins on the rows
    if (!firstFolder && gutter === null) return;

    const targetW = fv3DockerListWidth(tbl, gutter);

    const labelW = headers.map(fv3FitWidth);
    // Middle columns' widest one-line value (Unraid's nowrap cells; Volume Mappings wraps), for when containers show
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
    if (autostartIdx >= 0 && !displayHidden[autostartIdx]) {
        const need = Math.ceil(autostartW);
        // Capped at the widest switch line or 100 px, whichever is wider, and raised to the line: a hidden label is not in the header's width
        maxCols[autostartIdx] = Math.min(Math.max(maxCols[autostartIdx], need), Math.max(need, 100));
    }
    // Before distributeSlack: no shown column below its label, so the room it shares already counts Version's and Autostart's
    maxCols.forEach((w, i) => { if (w > 0) maxCols[i] = Math.max(w, labelW[i]); });

    // CPU & Memory's reserve for its widest text gives way, down to the text it shows now, when that lets the row fit
    const giveWay = (widths, mid, floor) => {
        const short = mid.reduce((a, i) => a + floor(i), 0) + widths.reduce((a, w, i) => a + (mid.includes(i) ? 0 : w), 0) - targetW;
        if (mid.length && short > 0 && loadIdx >= 0 && widths[loadIdx] - short >= statsNow) widths[loadIdx] -= short;
    };
    // Size middle columns (2-6): grow to fill the window if the content fits, else shrink to fit with none below its label
    // (mode 'natural', containers shown: nor below its one-line values), else keep content widths and scroll.
    const distributeSlack = (cols, mode) => {
        const floor = mode === 'natural' ? (i => Math.max(labelW[i], valueW[i])) : (i => labelW[i]);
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
        // One factor for every middle column; a column it would take below its floor stays at the floor, and the rest
        // share what is left. null when none is shown (a hidden table) or the floors alone overflow
        const mid = [2, 3, 4, 5, 6].filter(i => cols[i] > 0);
        giveWay(widths, mid, floor);
        const room = targetW - widths.reduce((a, w, i) => a + (mid.includes(i) ? 0 : w), 0);
        const shrink = (floor) => {
            if (!mid.length || mid.reduce((a, i) => a + floor(i), 0) > room) return null;
            let free = mid;
            let scale = 0;
            for (;;) {
                const pinned = mid.filter(i => !free.includes(i)).reduce((a, i) => a + floor(i), 0);
                scale = (room - pinned) / free.reduce((a, i) => a + cols[i], 0);
                const low = free.filter(i => cols[i] * scale < floor(i));
                if (!low.length) break;
                free = free.filter(i => !low.includes(i));
            }
            const fit = widths.slice();
            mid.forEach(i => { fit[i] = free.includes(i) ? Math.floor(cols[i] * scale) : floor(i); });
            // The rounding's few px go to the last middle column, so the row fills the window exactly
            fit[mid[mid.length - 1]] += targetW - fit.reduce((a, b) => a + b, 0);
            return fit;
        };
        return shrink(floor) || widths;
    };

    const uptimeIdx = headers.findIndex(h => h.classList && h.classList.contains('five'));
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

// A container on screen has a value too long for its column: started since they were sized, it has a network, an address and ports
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
        th.style.width = widths[i] + (i === lastShown ? gutter : 0) + 'px';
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
    const zeroCols = [];
    widths.forEach((w, i) => { if (w === 0 && !snap.displayHidden[i]) zeroCols.push(i); });
    let zeroStyle = document.getElementById('fv3-zerocol-style');
    if (zeroCols.length) {
        const sel = zeroCols
            .map(i => `#docker_containers > tbody > tr > td:nth-last-child(${snap.headerCount - i})`)
            .join(', ');
        if (!zeroStyle) {
            zeroStyle = document.createElement('style');
            zeroStyle.id = 'fv3-zerocol-style';
            document.head.appendChild(zeroStyle);
        }
        zeroStyle.textContent = `${sel} { padding-left: 0; padding-right: 0; }`;
    } else if (zeroStyle) {
        zeroStyle.textContent = '';
    }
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

// Pill height invariants (do not break):
//   1. Clear inline height before measuring; otherwise the pill props the cell open.
//   2. Observe preview CELL not row — observing the row causes growth loops.
const _fv3PreviewObserved = new WeakSet();
const _fv3PreviewRO = ('ResizeObserver' in window) ? new ResizeObserver(() => {
    // Defer via the debounced scheduler, not inside the RO cycle (direct layout mutation there
    // triggers Chrome's "ResizeObserver loop" warning).
    if (window.fv3SchedulePillSize) window.fv3SchedulePillSize();
    else requestAnimationFrame(() => { try { fv3SizeFolderPills(); } catch (e) { fv3DebugWarn('PillSize', e.message); } });
}) : null;
if (_fv3PreviewRO) fv3Cleanups.push(() => _fv3PreviewRO.disconnect());

window.fv3SizeFolderPills = (within = document) => {
    if (!document.body.hasAttribute('data-fv3-preset')) return;
    within.querySelectorAll('tr.folder > td.folder-name').forEach(td => {
        const sub = td.querySelector('.folder-name-sub');
        if (!sub) return;
        const cs = getComputedStyle(td);
        const pad = parseFloat(cs.paddingTop || '0') + parseFloat(cs.paddingBottom || '0');
        sub.style.height = '';
        const h = td.getBoundingClientRect().height - pad;
        if (h > 0) sub.style.height = h + 'px';
        const previewCell = td.parentElement?.querySelector('.folder-preview')?.closest('td');
        if (_fv3PreviewRO && previewCell && !_fv3PreviewObserved.has(previewCell)) {
            _fv3PreviewRO.observe(previewCell);
            _fv3PreviewObserved.add(previewCell);
        }
    });
};

let _fv3PillTimer;
window.fv3SchedulePillSize = () => {
    clearTimeout(_fv3PillTimer);
    _fv3PillTimer = setTimeout(() => {
        try { fv3SizeFolderPills(); } catch (e) { fv3DebugWarn('PillSize', e.message); }
    }, 50);
};

(function() {
    if (typeof folderEvents !== 'undefined') {
        folderEvents.addEventListener('docker-post-folders-creation', fv3SchedulePillSize);
        folderEvents.addEventListener('vm-post-folders-creation', fv3SchedulePillSize);
        folderEvents.addEventListener('docker-post-folder-expansion', fv3SchedulePillSize);
        folderEvents.addEventListener('vm-post-folder-expansion', fv3SchedulePillSize);
        // A folder opened or shut replays the view's snapshot, measuring when none fits or a value outgrew its column (measuring jitters the
        // preview pills), at once, with the rows: a moment later moves the page a second time
        folderEvents.addEventListener('docker-post-folder-expansion', () => fv3TryWidths(fv3ReplayOrMeasureWidths));
    }
    window.addEventListener('resize', fv3SchedulePillSize);
})();

// Resize / view-mode listeners (per-page)
window.fv3SetupResizeListeners = (folderMapGetter, cookieName) => {
    _fv3FolderMapGetter = folderMapGetter;
    let recalcTimer;
    const recalc = () => fv3SyncPreviewHeights(cookieName);

    window.addEventListener('resize', () => {
        clearTimeout(recalcTimer);
        recalcTimer = setTimeout(recalc, 150);
    });

    const ro = new ResizeObserver(() => {
        clearTimeout(recalcTimer);
        recalcTimer = setTimeout(recalc, 50);
    });
    const firstPreview = document.querySelector('tr.folder .folder-preview');
    if (firstPreview) ro.observe(firstPreview);
    const firstCpuCell = document.querySelector('tr.folder td.folder-advanced');
    if (firstCpuCell) ro.observe(firstCpuCell);
    fv3Cleanups.push(() => ro.disconnect());

    let lastAdvanced = $.cookie(cookieName) == 'advanced';
    document.addEventListener('click', () => {
        setTimeout(() => {
            const nowAdvanced = $.cookie(cookieName) == 'advanced';
            if (nowAdvanced !== lastAdvanced) {
                lastAdvanced = nowAdvanced;
                clearTimeout(recalcTimer);
                recalcTimer = setTimeout(recalc, 300);
            }
        }, 100);
    }, true);
};

// switchButton knows only on and off. A folder where some members autostart and some do not is drawn unchecked (one click
// turns them all on), with the knob in the middle and the langs "mixed" label: td.fv3-autostart-mixed in folder-common.css.
const fv3AutostartQuiet = new Set();   // folders whose switch is being set by code: its change handler does nothing
const fv3AutostartBusy = new Set();    // folders switching their members: member changes do not redraw the folder

const fv3AutostartDrawnMixed = (id) => $(`#folder-${id}-auto`).closest('td').hasClass('fv3-autostart-mixed');

// A folder's own switch changed (its change handler): switchMembers(id, on) switches each member, then the folder is redrawn
// from boxes(id), its members' input.autostart
async function fv3FolderAutostartChange(el, boxes, switchMembers) {
    // Element id is folder-<id>-auto and ids may contain '-', so strip the ends rather than split
    const id = el.target.id.slice('folder-'.length, -'-auto'.length);
    if (fv3AutostartQuiet.has(id)) return;
    const wasMixed = fv3AutostartDrawnMixed(id);
    // Before the first await: switchButton animates the knob right after this handler returns
    fv3MarkAutostartMixed(id, false);
    fv3AutostartBusy.add(id);
    try {
        await switchMembers(id, el.target.checked);
    } finally {
        fv3AutostartBusy.delete(id);
        // From the members as they ended: one the reader switched back while the folder was saving leaves it mixed
        fv3RedrawFolderAutostart(id, boxes(id), wasMixed);
    }
}

// A member's own switch changed: redraw its folder's switch (on, off or mixed), unless that folder is switching its members
function fv3WatchMemberAutostart(boxes) {
    $(document).on('change', 'tr[class*="-element"] input.autostart', function () {
        const id = fv3MemberFolderId($(this).closest('tr'));
        if (id === null || fv3AutostartBusy.has(id)) return;
        fv3RedrawFolderAutostart(id, boxes(id));
    });
}

function fv3MarkAutostartMixed(id, mixed) {
    const $td = $(`#folder-${id}-auto`).closest('td');
    $td.toggleClass('fv3-autostart-mixed', mixed).children('.fv3-autostart-mixed-label').remove();
    if (mixed) {
        const $bg = $td.children('.switch-button-background');
        // data-i18n: script.php translates the page again once the language pack loads. The click: Unraid binds clicks only to
        // its own ON and OFF labels
        $('<span class="switch-button-label fv3-autostart-mixed-label" data-i18n="mixed">').text(fv3I18nOr('mixed', 'Mix'))
            .on('click', () => $bg.trigger('click'))
            .insertAfter($bg);
    }
}

// Redraw a folder's switch from its members' own switches ($boxes: their input.autostart), without switching any member.
// wasMixed: how the folder was drawn before the change, for a caller that has already redrawn it
function fv3RedrawFolderAutostart(id, $boxes, wasMixed = fv3AutostartDrawnMixed(id)) {
    const $input = $(`#folder-${id}-auto`);
    if (!$input.siblings('.switch-button-background').length || !$boxes.length) return;
    const on = $boxes.filter(':checked').length;
    const all = on === $boxes.length;
    const mixed = on > 0 && !all;
    // The class goes first: switchButton animates the knob from where it is drawn now
    fv3MarkAutostartMixed(id, false);
    if ($input.prop('checked') !== all) {
        fv3AutostartQuiet.add(id);
        try { $input.switchButton('option', 'checked', all); } finally { fv3AutostartQuiet.delete(id); }
    }
    fv3MarkAutostartMixed(id, mixed);
    // Each list's autostart column is sized to the widest label: measure again, every Docker view, or the VMs page's (vm.js)
    if (mixed !== wasMixed) {
        fv3ResetWidthSnapshots();
        fv3ScheduleWidthFix();
        if (typeof fv3ScheduleVmWidths === 'function') fv3ScheduleVmWidths();
    }
}

// The folder id of a member row (class folder-<id>-element; ids may contain '-')
function fv3MemberFolderId(row) {
    const cls = ($(row).attr('class') || '').split(/\s+/).find((c) => /^folder-.+-element$/.test(c));
    return cls ? cls.slice('folder-'.length, -'-element'.length) : null;
}
