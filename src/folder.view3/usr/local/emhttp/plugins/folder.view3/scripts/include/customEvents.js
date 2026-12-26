(function() {
    var isModern = !!document.querySelector('link[href*="default-base"]');
    document.body.dataset.fv3Unraid = isModern ? 'modern' : 'legacy';
    window.fv3UnraidLegacy = !isModern;
})();

window.folderEvents = window.folderEvents || new EventTarget();

window.escapeHtml = window.escapeHtml || ((str) => {
    if (typeof str !== 'string') return str;
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
});

// Which containers that went came back under another name. `saved` has what each was on the loads before (server/lib.known.php). Something has to
// have happened since the last load: the old one went, or the new one came. Gives old name => new, and what the next load needs
window.fv3FollowContainers = window.fv3FollowContainers || ((folders, containersInfo, saved) => {
    const now = Object.create(null), known = Object.assign(Object.create(null), saved), renamed = Object.create(null);
    for (const [name, ct] of Object.entries(containersInfo)) now[name] = ct.origin || {};
    const listed = new Set(Object.values(folders).flatMap(folder => Array.isArray(folder.containers) ? folder.containers : []));
    const step = 1 + Math.max(0, ...Object.values(known).map(origin => origin.gone || 0));
    const wentAt = (name) => known[name].gone || step;
    const same = (a, b, ...keys) => keys.every(key => (a[key] || '') === (b[key] || ''));
    const sameService = (a, b) => !!b.service && same(a, b, 'project', 'service', 'number');
    const isNew = (name) => !known[name] || !!known[name].gone;
    // The one that had this name before: by its Compose service or its data folders, and one without data folders by its image
    const isItself = (name) => {
        const a = known[name], b = now[name];
        return !!a && (sameService(a, b) || (same(a, b, 'data') && (!!b.data || same(a, b, 'image'))));
    };
    // By its Compose service or data folders `to` is another one that is known, not `from`. An image alone does not prove that
    const isAnother = (from, to) => !sameService(known[from], now[to]) && Object.entries(known).some(([name, origin]) => sameService(origin, now[to])
        || (now[to].data && same(origin, now[to], 'data') && (name === to || !same(known[from], now[to], 'data'))));
    const namesOf = (name) => (isNew(name) && !isItself(name) ? [] : known[name].was || []);
    const left = new Set(Object.keys(known).filter(name => !now[name])), free = new Set(Object.keys(now).filter(name => !listed.has(name)));
    const follow = (from, to) => { renamed[from] = to; left.delete(from); free.delete(to); };

    // A folder restored from a backup lists the name from before a rename
    for (const name of listed) {
        const to = now[name] || known[name] ? [] : [...free].filter(n => namesOf(n).includes(name));
        if (to.length === 1) follow(name, to[0]);
    }
    // One that `docker compose run` made has the data folders of its service
    const hasData = (a, b) => a.data && same(a, b, 'data') && !(a.service && !b.service && same(a, b, 'project'));
    const rules = [
        // Its Compose service
        (a, b) => sameService(a, b),
        // Its Compose files, the project renamed
        (a, b, came) => came && a.service && a.dir && same(a, b, 'dir', 'files', 'service', 'number'),
        // Its image and data folders, first with its command too: another version can have its own
        (a, b) => hasData(a, b) && same(a, b, 'command'),
        (a, b) => hasData(a, b),
        // Its image, in the same project or both in none, from one load to the next: later on it can be a new one
        (a, b, came) => came && !a.gone && same(a, b, 'project', 'number', 'image'),
    ];
    for (const rule of rules) {
        const fits = (from, to) => (!known[from].gone || (isNew(to) && !isItself(to))) && !isAnother(from, to) && rule(known[from], now[to], isNew(to));
        const pairs = [];
        for (const from of left) {
            const to = [...free].filter(name => fits(from, name));
            // Of several that it can be, it is the one that went last
            if (to.length === 1 && ![...left].some(name => name !== from && wentAt(name) >= wentAt(from) && fits(name, to[0]))) pairs.push([from, to[0]]);
        }
        pairs.forEach(pair => follow(...pair));
    }

    const next = Object.create(null);
    for (const name of Object.keys(now).sort()) {
        const from = Object.keys(renamed).filter(old => renamed[old] === name);
        const was = [...namesOf(name), ...from.flatMap(old => [...(known[old]?.was || []), old])];
        next[name] = { ...now[name], ...(was.length ? { was: [...new Set(was)].slice(-10) } : {}) };
    }
    // One that comes back is not new, so those that went stay in it: a folder's members, and the last 100 others
    const others = [...left].filter(name => !listed.has(name)).sort((a, b) => wentAt(b) - wentAt(a)).slice(100);
    for (const name of [...left].sort()) if (!others.includes(name)) next[name] = { ...known[name], gone: wentAt(name) };
    return { renamed, known: next };
});

// Unraid's Remove on a container or a VM has ended: FV3's server takes it out of its folder if it is gone
if (typeof $ !== 'undefined') {
    const removes = { remove_container: ['docker', 'name'], remove_all: ['docker', 'name'], 'domain-undefine': ['vm', 'uuid'], 'domain-delete': ['vm', 'uuid'] };
    $(document).off('ajaxComplete.fv3Removed').on('ajaxComplete.fv3Removed', (event, jqXHR, settings) => {
        if (!/\/dynamix\.(docker|vm)\.manager\/include\/(Events|VMajax)\.php/.test(settings.url)) return;
        const sent = new URLSearchParams(typeof settings.data === 'string' ? settings.data : '');
        const [type, field] = removes[sent.get('action')] || [];
        if (!type) return;
        $.post('/plugins/folder.view3/server/remove_member.php', { type, removed: sent.get(field) })
            .fail((err) => fv3ShowBanner(fv3I18nOr('save-folder-failed', 'Could not save the folder: $1', fv3FailReason(err))));
    });
}

// Finds the members that got another name: a VM by its UUID, a container by fv3FollowContainers
window.fv3ResolveRenamedContainers = window.fv3ResolveRenamedContainers || ((folders, containersInfo, type, saved) => {
    const identity = type === 'vm' ? 'containerIds' : 'containerImages';
    const byUuid = Object.create(null);
    if (type === 'vm') for (const [name, vm] of Object.entries(containersInfo)) if (vm.uuid) byUuid[vm.uuid] = name;
    // No containers at all is Docker without an answer, not all of them gone
    const { renamed, known } = type === 'docker' && saved && Object.keys(containersInfo).length ? fv3FollowContainers(folders, containersInfo, saved) : { renamed: {} };
    const claimedNames = new Set();
    for (const folder of Object.values(folders)) {
        if (!Array.isArray(folder.containers)) continue;
        for (const name of folder.containers) {
            if (containersInfo[name]) claimedNames.add(name);
        }
    }
    // What this pass found, per folder: the server applies it to the folder as it is on disk, never this page's copy
    const found = Object.create(null);
    const note = (folderId) => (found[folderId] = found[folderId] || { renames: Object.create(null), identity: Object.create(null) });
    for (const [folderId, folder] of Object.entries(folders)) {
        if (!Array.isArray(folder.containers)) continue;
        for (let i = 0; i < folder.containers.length; i++) {
            const oldName = folder.containers[i];
            if (containersInfo[oldName]) continue;
            const newName = type === 'vm' ? byUuid[folder[identity]?.[oldName]] : renamed[oldName];
            if (!newName || claimedNames.has(newName)) continue;
            folder.containers[i] = newName;
            claimedNames.add(newName);
            if (folder[identity]) {
                folder[identity][newName] = folder[identity][oldName];
                delete folder[identity][oldName];
            }
            if (folder.hidden_preview && Array.isArray(folder.hidden_preview)) {
                const hIdx = folder.hidden_preview.indexOf(oldName);
                if (hIdx !== -1) folder.hidden_preview[hIdx] = newName;
            }
            note(folderId).renames[oldName] = newName;
        }
    }
    // Backfill identity maps for legacy/migrated folders (e.g. imported from folder.view2, which has no containerImages/containerIds)
    for (const [folderId, folder] of Object.entries(folders)) {
        if (!Array.isArray(folder.containers)) continue;
        for (const name of folder.containers) {
            const ct = containersInfo[name];
            const id = type === 'vm' ? ct?.uuid : ct?.info?.Config?.Image;
            if (!id || (folder[identity] && name in folder[identity])) continue;
            folder[identity] = { ...folder[identity], [name]: id };
            note(folderId).identity[name] = id;
        }
    }
    const changed = known && JSON.stringify(known) !== JSON.stringify(saved);
    if ((Object.keys(found).length || changed) && typeof $ !== 'undefined') {
        $.post('/plugins/folder.view3/server/update_ids.php', { type: type, data: JSON.stringify(found), ...(changed ? { known: JSON.stringify(known) } : {}) });
    }
});

window.fv3SafeParse = window.fv3SafeParse || ((raw, fallback) => {
    if (raw !== null && typeof raw === 'object') return raw;
    try { return JSON.parse(raw); }
    catch (e) { console.error('[FV3] JSON parse failed:', e); return fallback; }
});

window.fv3ApplyToggleStyle = window.fv3ApplyToggleStyle || ((style) => {
    if (!style || style === 'default') {
        document.body.removeAttribute('data-fv3-toggle');
        return;
    }
    document.body.setAttribute('data-fv3-toggle', style);
    document.querySelectorAll('.fv3-toggle').forEach(el => {
        el.classList.remove('fv3-toggle-rounded', 'fv3-toggle-material', 'fv3-toggle-pill');
        if (style !== 'flat') el.classList.add('fv3-toggle-' + style);
    });
    var stripSwitchInline = function(bg) {
        bg.style.width = '';
        bg.style.height = '';
        bg.style.borderRadius = '';
        bg.style.background = '';
        bg.style.border = '';
        var btn = bg.querySelector('.switch-button-button');
        if (btn) {
            btn.style.width = '';
            btn.style.height = '';
            btn.style.borderRadius = '';
            btn.style.top = '';
            btn.style.left = '';
            btn.style.background = '';
            btn.style.border = '';
            btn.style.boxShadow = '';
            btn.style.margin = '';
        }
    };
    var processSwitch = function(bg) {
        stripSwitchInline(bg);
        var btn = bg.querySelector('.switch-button-button');
        if (btn && !btn._fv3StyleObserver) {
            btn._fv3StyleObserver = new MutationObserver(function() {
                if (btn.style.left) btn.style.left = '';
                if (btn.style.top) btn.style.top = '';
            });
            btn._fv3StyleObserver.observe(btn, { attributes: true, attributeFilter: ['style'] });
        }
    };
    document.querySelectorAll('.switch-button-background').forEach(processSwitch);
    if (!window._fv3SwitchAddObserver) {
        window._fv3SwitchAddObserver = new MutationObserver(function(mutations) {
            for (var i = 0; i < mutations.length; i++) {
                var added = mutations[i].addedNodes;
                for (var j = 0; j < added.length; j++) {
                    var node = added[j];
                    if (node.nodeType !== 1) continue;
                    if (node.classList && node.classList.contains('switch-button-background')) processSwitch(node);
                    if (node.querySelectorAll) node.querySelectorAll('.switch-button-background').forEach(processSwitch);
                }
            }
        });
        window._fv3SwitchAddObserver.observe(document.body, { childList: true, subtree: true });
    }
    ['#apps', '#vms'].forEach(id => {
        const cb = document.querySelector('input' + id);
        if (cb) {
            const sw = cb.nextElementSibling;
            if (sw && sw.classList.contains('switch-button-background')) {
                sw.classList.add('fv3-styled-switch');
            }
        }
    });
});

window._fv3ToggleStyle = null;
window._fv3AppliedVars = [];
window.fv3LoadToggleStyle = window.fv3LoadToggleStyle || (() => {
    if (window._fv3ToggleStyle) { window.fv3ApplyToggleStyle(window._fv3ToggleStyle); return; }
    fetch('/plugins/folder.view3/server/read_css_config.php', { credentials: 'same-origin' })
        .then(r => r.json())
        .then(config => {
            window._fv3ToggleStyle = config.toggle_style || 'default';
            window.fv3ApplyToggleStyle(window._fv3ToggleStyle);

            var path = location.pathname.toLowerCase();
            var currentPage = path.includes('/docker') ? 'docker' : path.includes('/vms') ? 'vm' : path.includes('/dashboard') ? 'dashboard' : path.includes('/folderview3') ? 'settings' : 'other';

            window._fv3AppliedVars.forEach(function(k) {
                document.documentElement.style.removeProperty('--' + k);
            });
            window._fv3AppliedVars = [];

            // CSS variable precedence: global → page-scoped → preset (preset wins).
            var applyVars = function(vars) {
                if (vars && typeof vars === 'object' && !Array.isArray(vars)) {
                    Object.entries(vars).forEach(function(entry) {
                        document.documentElement.style.setProperty('--' + entry[0], entry[1]);
                        if (window._fv3AppliedVars.indexOf(entry[0]) === -1) window._fv3AppliedVars.push(entry[0]);
                    });
                }
            };

            applyVars(config.global);
            if (currentPage !== 'other') applyVars(config[currentPage]);

            var pagePresets = (!config.page_presets || Array.isArray(config.page_presets)) ? {} : config.page_presets;
            var presetName = pagePresets[currentPage];
            var pageValuesMap = (!config.page_values || Array.isArray(config.page_values)) ? {} : config.page_values;
            var pageValues = pageValuesMap[currentPage];
            if (presetName && presetName !== 'Default' && pageValues) {
                applyVars(pageValues);
                document.body.setAttribute('data-fv3-preset', presetName);
            } else {
                document.body.removeAttribute('data-fv3-preset');
            }
            if (typeof window.fv3ScheduleWidthFix === 'function') window.fv3ScheduleWidthFix();
            if (typeof fv3ScheduleVmWidths === 'function') fv3ScheduleVmWidths();
        })
        .catch(() => {});
});

if (window.folderEvents) {
    window.folderEvents.addEventListener('docker-post-folders-creation', () => window.fv3LoadToggleStyle());
    window.folderEvents.addEventListener('vm-post-folders-creation', () => window.fv3LoadToggleStyle());
    // Anti-FOUC reveal: each .page pre-hides the native list (inline <style>); reveal once folders are built
    window.folderEvents.addEventListener('docker-post-folders-creation', () => document.documentElement.classList.add('fv3-docker-ready'));
    window.folderEvents.addEventListener('vm-post-folders-creation', () => document.documentElement.classList.add('fv3-vm-ready'));
}

if (typeof $ !== 'undefined' && typeof csrf_token !== 'undefined') {
    $.ajaxPrefilter(function(options, originalOptions, jqXHR) {
        if (options.type?.toUpperCase() === 'POST' && options.url?.includes('/plugins/folder.view3/')) {
            if (typeof options.data === 'string') {
                options.data += (options.data ? '&' : '') + 'csrf_token=' + encodeURIComponent(csrf_token);
            } else if (options.data && typeof options.data === 'object') {
                options.data.csrf_token = csrf_token;
            }
        }
    });
}