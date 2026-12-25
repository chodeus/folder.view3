(function() {
    var isModern = !!document.querySelector('link[href*="default-base"]');
    document.body.dataset.fv3Unraid = isModern ? 'modern' : 'legacy';
    window.fv3UnraidLegacy = !isModern;
})();

const escapeHtml = (str) => {
    if (typeof str !== 'string') return str;
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
};

const fv3SafeParse = window.fv3SafeParse || ((raw, fallback) => {
    if (raw !== null && typeof raw === 'object') return raw;
    try { return JSON.parse(raw); }
    catch (e) { console.error('[FV3] JSON parse failed:', e); return fallback; }
});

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

let choose = [];
let selectedRegex = [];
let selected = [];
let hiddenPreview = [];
// What exists, and the folder's own members: any other name a folder holds is one its regex or label took in, gone for now
const knownNames = new Set();
let labelFolderNames = new Set();
let otherExplicitMembers = new Set();
let regexHeld = new Map();
const regexTicked = new Set();
const type = new URLSearchParams(location.search).get('type');
const folderId = new URLSearchParams(location.search).get('id');
// Only a missing id means a new folder: ?id= is a real (hand-edited) '' key, which must load, not be created again
const isEdit = folderId !== null;
// Save stays blocked until setup finishes: a rejected load (either mode) must not overwrite a folder with a half-built form
let fv3FolderLoaded = false;
const fv3LoadFailedAlert = () => fv3SwalError(fv3I18nOr('folder-load-failed', 'This folder could not be loaded, so saving is disabled. Reload the page and try again.'), 'FOLDER-EDIT');

const rgbToHex = (rgb) => {
    const m = rgb.match(/\d+/g);
    return m ? '#' + m.slice(0, 3).map(x => (+x).toString(16).padStart(2, '0')).join('') : rgb;
};

// Each highlight colour ('' = none picked) and its default on the Defaults tab; fv3Settings: settings.json as last read
const fv3HighlightColors = { preview_update_folder_color: 'default_update_folder_color', preview_update_color: 'default_update_color' };
let fv3Settings = {};

// A custom action's row in the editor: its name, Edit and Delete, and the action itself as submitForm reads it
let fv3ActionRows = 0;
const fv3ActionRow = (cfg) => {
    // Never used twice: a number from the row count is taken again after a delete
    const n = fv3ActionRows++;
    const button = (onclick, icon, key, name) => `<button type="button" onclick="return ${onclick}(${n});" title="${escapeHtml(fv3I18nOr(key, name))}" data-i18n="[title]${key}"><i class="fa ${icon}" aria-hidden="true"></i></button>`;
    return `<div class="custom-action-n-${n}"><span>${escapeHtml(cfg.name)} </span>${button('customAction', 'fa-pencil', 'action-edit', 'Edit action')}${button('rCcustomAction', 'fa-trash', 'delete', 'Delete')}<input type="hidden" name="custom_action[]" value="${escapeHtml(JSON.stringify(cfg))}"></div>`;
};

$('div.canvas > form')[0].preview_border_color.value = rgbToHex($('body').css('color'));
$('div.canvas > form')[0].preview_vertical_bars_color.value = rgbToHex($('body').css('color'));

(async () => {
    const previewSummary = document.getElementById('fv3-preview-summary') || document.querySelectorAll('.fv3-section summary')[1];
    if (previewSummary) {
        previewSummary.removeAttribute('data-i18n');
        const lbl = document.createElement('label');
        lbl.className = 'fv3-global-defaults-toggle';
        lbl.title = fv3I18nOr('use-global-defaults-tooltip', 'Use global defaults from Plugin Settings > Defaults');
        lbl.setAttribute('data-i18n', '[title]use-global-defaults-tooltip');
        lbl.onclick = (e) => e.stopPropagation();
        lbl.innerHTML = '<input type="checkbox" name="use_global_defaults" onchange="fv3ToggleGlobalDefaults(this.checked)"><span><i class="fa fa-refresh"></i> <span data-i18n="use-global-defaults">' + escapeHtml(fv3I18nOr('use-global-defaults', 'Use Global Defaults')) + '</span></span>';
        previewSummary.appendChild(lbl);
    }

    const containersSummary = document.getElementById('fv3-containers-summary');
    if (containersSummary) {
        const lbl = document.createElement('label');
        lbl.className = 'fv3-regex-held-toggle';
        lbl.hidden = true;
        lbl.title = fv3I18nOr('show-regex-held-tooltip', "Containers/VMs another folder holds with a specific regex are hidden; a catch-all like ^ hides nothing. Tick to show them; including one moves it into this folder.");
        lbl.setAttribute('data-i18n', '[title]show-regex-held-tooltip');
        lbl.onclick = (e) => e.stopPropagation();
        lbl.innerHTML = '<input type="checkbox"><span><i class="fa fa-filter"></i> <span data-i18n="show-regex-held">' + escapeHtml(fv3I18nOr('show-regex-held', "Show other folders' regex matches")) + '</span> <span class="fv3-regex-held-count"></span></span>';
        lbl.querySelector('input').addEventListener('change', () => fv3ApplyRegexHeld());
        containersSummary.appendChild(lbl);
    }

    fv3NameFields('div.canvas > form');
    fv3ActAsButton(document.querySelector('a.custom-action'));

    if (type !== 'docker') {
        $('[constraint*="docker"]').hide();
    }
    let folders = fv3SafeParse(await $.get(`/plugins/folder.view3/server/read.php?type=${type}`).promise(), {});
    labelFolderNames = new Set(Object.values(folders).map(f => f.name));
    // Other folders' explicit containers[] — their claims beat label/regex here (issue #55).
    // Must be set before the edit-branch updateRegex() call below, which runs pre-prune.
    otherExplicitMembers = new Set(Object.entries(folders).filter(([fid]) => fid !== folderId).flatMap(([, f]) => Array.isArray(f.containers) ? f.containers : []));
    let typeFilter;
    if (type === 'docker') {
        typeFilter = (e) => {
            return {
                'Name': e.info.Name,
                'Icon': e.info.Config?.Labels?.['net.unraid.docker.icon'],
                'Label': e.info.Config?.Labels?.['folder.view3'],
                'Image': e.info.Config?.Image || '',
                'Facts': fv3MatchFacts(e)
            }
        };
    } else if (type === 'vm') {
        typeFilter = (e) => {
            return {
                'Name': e.name,
                'Icon': e.icon,
                'Label': undefined,
                'ContainerId': e.uuid || ''
            }
        };
    }

    choose = Object.values(fv3SafeParse(await $.get(`/plugins/folder.view3/server/read_info.php?type=${type}`).promise(), {})).map(typeFilter);
    const allNames = choose.map(e => e.Name);
    allNames.forEach((name) => knownNames.add(name));
    const factsOf = Object.fromEntries(choose.map(e => [e.Name, e.Facts]));

    // Not caught here: without them the form would hold, and save, other values than the pages draw
    fv3Settings = await fv3ReadSettings();

    const form = $('div.canvas > form')[0];
    // Every setting the Defaults tab has, but the colours
    const fillDefaults = (s) => {
        for (const name of Object.keys(fv3DefaultFolderSettings({})).filter((key) => !key.endsWith('_color'))) {
            if (form[name].type === 'checkbox') form[name].checked = !!s[name];
            else form[name].value = s[name];
        }
    };
    // The form as the pages draw the folder: a setting it was saved without is the Defaults tab's
    const fillSettings = (own) => {
        const s = fv3FillFolderSettings({ ...own }, fv3DefaultFolderSettings(fv3Settings));
        const textColor = rgbToHex($('body').css('color'));
        fillDefaults(s);
        for (const name of ['folder_webui', 'lock_colors', 'use_global_defaults', 'default_action', 'expand_tab', 'override_default_actions', 'expand_dashboard']) {
            if (form[name]) form[name].checked = !!s[name];
        }
        form.folder_webui_url.value = s.folder_webui_url || '';
        form.preview_border_color.value = s.preview_border_color || textColor;
        form.preview_vertical_bars_color.value = s.preview_vertical_bars_color || s.preview_border_color || textColor;
        form.preview_row_separator_color.value = s.preview_row_separator_color || textColor;
        // The folder's own alone: saving the Defaults tab's would stop the folder from following it
        for (const name of Object.keys(fv3HighlightColors)) form[name].value = own[name] || '';
    };

    if (isEdit) {
        const currFolder = folders[folderId];
        if (!currFolder) {
            fv3SwalError(fv3I18nOr('folder-not-found', 'This folder no longer exists.'), 'FOLDER-EDIT');
            return;
        }
        delete folders[folderId];

        form.name.value = currFolder.name;
        form.icon.value = currFolder.icon;
        fillSettings(currFolder.settings || {});
        form.regex_match.value = currFolder.regexMatch || 'name';
        form.regex_ignore_case.checked = currFolder.regexIgnoreCase === true;
        form.regex.value = currFolder.regex;
        for (const ct of currFolder.containers) {
            knownNames.add(ct);
            const index = choose.findIndex((e) => e.Name === ct);
            // A member that is not there now (its Compose stack is down, say) stays one, with what it is known by after a rename
            selected.push(index > -1 ? choose.splice(index, 1)[0]
                : { Name: ct, Absent: true, Image: currFolder.containerImages?.[ct], ContainerId: currFolder.containerIds?.[ct] });
        };

        hiddenPreview = currFolder.hidden_preview || [];

        currFolder.actions?.forEach((e) => {
            $('.custom-action-wrapper').append(fv3ActionRow(e));
        });


        updateForm();
        updateRegex(form.regex);
        updateIcon(form.icon);
    } else {
        fillSettings({});
        updateForm();
    }

    let _fv3ApplyingDefaults = false;
    window.fv3ToggleGlobalDefaults = async (checked) => {
        if (!checked) return;
        _fv3ApplyingDefaults = true;
        try {
            const s = fv3Settings = await fv3ReadSettings();
            fillDefaults(fv3DefaultFolderSettings(s));
            if (!form.lock_colors.checked) {
                if (s.default_vertical_bars_color) form.preview_vertical_bars_color.value = s.default_vertical_bars_color;
                if (s.default_border_color) form.preview_border_color.value = s.default_border_color;
                if (s.default_separator_color) form.preview_row_separator_color.value = s.default_separator_color;
                for (const name of Object.keys(fv3HighlightColors)) form[name].value = '';
            }
            updateForm();
            fv3SyncSwitches();
        } catch (e) {
            console.error('[FV3] Failed to load global defaults:', e);
            form.use_global_defaults.checked = false;
            fv3SwalError(fv3I18nOr('settings-load-failed', 'Could not load the settings. Try refreshing the page.'), 'FOLDER-EDIT');
        }
        _fv3ApplyingDefaults = false;
    };

    $(document).on('change input', [...Object.keys(fv3DefaultFolderSettings({})), 'lock_colors'].map((name) => `div.canvas [name="${name}"]`).join(), function() {
        if (_fv3ApplyingDefaults) return;
        const cb = document.querySelector('input[name="use_global_defaults"]');
        if (cb && cb.checked) cb.checked = false;
    });


    for (const [folderId, value] of Object.entries(folders)) {
        // Only explicit members block availability — containers held elsewhere by regex stay pickable (issue #46)
        for (const container of (Array.isArray(value.containers) ? value.containers : [])) {
            const index = choose.findIndex((e) => e.Name === container);
            if (index > -1) {
                choose.splice(index, 1);
            }
        }
    }
    // folders no longer holds the folder being edited
    regexHeld = fv3RegexHeld(Object.values(folders), allNames, factsOf, type === 'docker');

    choose.sort((a, b) => a.Name.localeCompare(b.Name));

    updateList();

    let toggleStyle;
    try {
        toggleStyle = (await (await fetch('/plugins/folder.view3/server/read_css_config.php', { credentials: 'same-origin' })).json()).toggle_style;
    } catch (e) {
        console.error('[FV3] Failed to load the toggle style:', e);
    }
    fv3DrawSwitches(toggleStyle || 'default');

    $('.canvas form div.basic > dl > dt').css('cursor', 'default').wrapInner('<span style="cursor: help;"></span>');
    // Reached only if every await above resolved; a rejection skips this and the catch alerts
    fv3FolderLoaded = true;
    // Must stay a ready callback, so it runs after Unraid's own, which greys Apply out.
    // A color, a moved row or a row's switch does not turn Apply on again
    $(() => $('div.canvas > form input[type="submit"]').prop('disabled', false));
})().catch((err) => {
    console.error('[FV3] Folder editor setup failed:', err);
    if (!fv3FolderLoaded) fv3LoadFailedAlert();
});

// Update the folder icon preview from the icon field value.
const updateIcon = (e) => {
    e.previousElementSibling.src = e.value;
};

// The browser's error for a regex that doesn't compile, else ''
const fv3RegexError = (value) => {
    try { new RegExp(value); return ''; } catch (err) { return err.message; }
};

// Shows the field's compile error under it, or hides the warning; submitForm refuses to save while there is one
const fv3ShowRegexError = (value) => {
    const error = fv3RegexError(value);
    const warning = document.getElementById('fv3-regex-warning');
    warning.textContent = error ? fv3I18nOr('regex-invalid', "The folder can't be saved until the regex is fixed: $1", error) : '';
    warning.style.display = error ? 'block' : 'none';
    return error;
};

// Takes the table's switches and row order into selected, choose and hiddenPreview, so that a redraw keeps them
const fv3ReadRows = () => {
    const known = new Map([...selected, ...choose].map((el) => [el.Name, el]));
    const rows = [...document.querySelectorAll('table.sortable input.container-switch')].filter((box) => !box.disabled && known.has(box.value));
    // The first call comes before the table is drawn. A member that does not exist now, switched off, has left the list
    if (rows.length) [selected, choose] = [true, false].map((on) => rows.filter((box) => box.checked === on).map((box) => known.get(box.value)).filter((el) => on || !el.Absent));
    // A row without the box keeps its state: it may be there only until the regex being typed matches it again
    document.querySelectorAll('table.sortable input.preview-switch').forEach((box) => {
        hiddenPreview = hiddenPreview.filter((name) => name !== box.value).concat(box.checked ? box.value : []);
    });
};

// Re-partition choose/selectedRegex by matching the regex field, as Match and Ignore case read it, against the containers.
const updateRegex = (e) => {
    fv3ReadRows();
    choose = choose.concat(selectedRegex).sort((a, b) => a.Name.localeCompare(b.Name));
    const fldName = $('[name="name"]')[0].value;
    // A label claim is void for containers explicitly assigned to another folder (issue #55)
    selectedRegex = choose.filter(el => el.Label === fldName && !otherExplicitMembers.has(el.Name));
    choose = choose.filter(el => el.Label !== fldName || otherExplicitMembers.has(el.Name));
    const regexError = fv3ShowRegexError(e.value);
    // The Match select and Ignore case box re-run this on change
    const matches = regexError ? null : fv3FolderMatcher({ regex: e.value, regexMatch: e.form.regex_match.value, regexIgnoreCase: e.form.regex_ignore_case.checked }, type === 'docker');
    if (matches) {
        for (let i = 0; i < choose.length; i++) {
            // Containers label-claimed or explicitly assigned elsewhere can't be regex-captured (matches render, issues #46/#55)
            if (matches(choose[i].Name, choose[i].Facts) && !(choose[i].Label && labelFolderNames.has(choose[i].Label)) && !otherExplicitMembers.has(choose[i].Name)) {
                const tmpSel = choose.splice(i, 1)[0];
                if(!selectedRegex.includes(tmpSel)) {
                    selectedRegex.push(tmpSel);
                }
                i--;
            }
        }
    }
    updateList();
};

// Toggle constraint-based visibility for the selected preview mode.
const previewChange = (e) => {
    $('[constraint^="preview-"]').hide();
    $(`[constraint*="preview-${e.value}"]`).show();
    if (type !== 'docker') {
        $('[constraint*="docker"]').hide();
    }
};

// Recompute all constraint-based setting visibility from current form state.
const updateForm = () => {
    const form = $('div.canvas > form')[0];
    $('[constraint*="preview-"]').hide();
    $(`[constraint*="preview-${form.preview.value}"]`).show();
    $('[constraint*="context-"]').hide();
    $(`[constraint*="context-${form.context.value}"]`).show();
    $('[constraint*="border-color"]').hide();
    $('[constraint*="bars-color"]').hide();
    if(form.preview_border.checked) {
        $('[constraint*="border-color"]').show();
    }
    if(form.preview_vertical_bars.checked) {
        $('[constraint*="bars-color"]').show();
    }
    $('[constraint*="overflow-expand"]').hide();
    $('[constraint*="separator-color"]').hide();
    if(form.preview_overflow.value === '1') {
        $('[constraint*="overflow-expand"]').show();
        if(form.preview_row_separator.checked) {
            $('[constraint*="separator-color"]').show();
        }
    }
    $('[constraint*="update-folder-color"]').toggle(form.preview_update_folder.checked);
    $('[constraint*="update-color"]').toggle(form.preview_update.checked);
    // The folder name's colour can be locked without a preview too
    $('[constraint*="lock-colors"]').toggle(form.preview.value !== '0' || (type === 'docker' && form.preview_update_folder.checked));
    // A picker cannot be empty: with no colour picked it shows the one the name is drawn in
    for (const [name, key] of Object.entries(fv3HighlightColors)) {
        form[`${name}_picker`].value = fv3HighlightHex(form[name].value || (form.lock_colors.checked ? '' : fv3Settings[key]));
    }
    $('[constraint*="folder-webui"]').hide();
    if(form.folder_webui.checked) {
        $('[constraint*="folder-webui"]').show();
    }

    if (type !== 'docker') {
        $('[constraint*="docker"]').hide();
    }
};

// A highlight colour from its picker, or '' from its reset button
const fv3PickHighlight = (name, color) => {
    const form = $('div.canvas > form')[0];
    if (form[name].value === color) return;
    form[name].value = color;
    if (!color) updateForm();
    $(form[name]).trigger('change');
};

// Container name -> the other folders whose specific regex matches it, read through each folder's Match (factsOf: fv3MatchFacts by name; docker
// false: names only). A catch-all (it matches even a NUL value: ^, .*, ^(?!x)) is left out, so its members stay pickable (issue #46)
window.fv3RegexHeld = (folders, names, factsOf = {}, docker = false) => {
    const held = new Map();
    const nul = { image: '\u0000', compose: '\u0000', networks: ['\u0000'] };
    for (const f of folders) {
        let matches;
        try { matches = fv3FolderMatcher(f, docker); } catch (e) { continue; }
        if (!matches || matches('\u0000', nul)) continue;
        const holder = { name: f.name, regex: f.regex, match: fv3MatchSource(f, docker), ignoreCase: f.regexIgnoreCase === true };
        for (const n of names.filter(n => matches(n, factsOf[n]))) held.set(n, [...(held.get(n) || []), holder]);
    }
    return held;
};

// A label claim beats regex elsewhere (issue #55), so a labelled row has no regex holders
window.fv3RegexRowHolders = (el, fldName, held, labelFolders) => {
    if (el.Label && (el.Label === fldName || labelFolders.has(el.Label))) return undefined;
    return held.get(el.Name);
};

// No tick box shows everything; a row ticked here stays visible, also once it is off again
window.fv3RegexRowVisible = (toggle, ticked, tickedBefore) => !toggle || toggle.checked || ticked || tickedBefore;

// " (Network, Ignore case)" after a holder's regex, in the form's own labels (their colon dropped); nothing for a Name match
const fv3RegexHow = (h) => {
    const how = [h.match === 'name' ? '' : fv3I18nOr(`regex-match-${h.match}`, { image: 'Image', network: 'Network', compose: 'Compose project' }[h.match]),
        h.ignoreCase ? fv3I18nOr('regex-ignore-case', 'Ignore case:').replace(/\s*[:：]\s*$/, '') : ''].filter(Boolean);
    return how.length ? ` (${how.join(', ')})` : '';
};

const fv3RegexHeldTag = (holders, cls, icon, text, title) => `<span class="${cls}" title="${escapeHtml(title + holders.map(h => `\n${h.name}: ${h.regex}${fv3RegexHow(h)}`).join(''))}"><i class="fa ${icon}" aria-hidden="true"></i> ${escapeHtml(text + holders.map(h => h.name).join(', '))}</span>`;

const fv3ApplyRegexHeld = () => {
    const toggle = document.querySelector('.fv3-regex-held-toggle input');
    $('table.sortable tr.fv3-regex-held').each(function() {
        const cb = $(this).find('input.container-switch')[0];
        $(this).toggle(fv3RegexRowVisible(toggle, cb.checked, regexTicked.has(cb.value)));
    });
    fv3NumberRows();
};

// A row that can be dragged is moved from the keyboard at its handle. A spin button says its place, and each new one
const fv3RowHandle = '<span class="fv3-row-handle" role="spinbutton" tabindex="0"></span>';
const fv3RowIcon = (el) => `<span style="cursor: pointer;" onclick="setIconAsContainer(this)" aria-label="${escapeHtml(`${fv3I18nOr('use-icon', "Use as the folder's icon")}: ${el.Name}`)}"><img src="${escapeHtml(el.Icon || '/plugins/dynamix.docker.manager/images/question.png')}" class="img" onerror="this.onerror=null;this.src='/plugins/dynamix.docker.manager/images/question.png';"></span>`;
const fv3MovedRows = () => $('.sortable > tbody > .item[draggable="true"]').filter((i, row) => row.style.display !== 'none');

const fv3NumberRows = () => {
    const rows = fv3MovedRows();
    rows.each(function(i) {
        $(this).find('.fv3-row-handle').attr({
            'aria-label': `${fv3I18nOr('order', 'Order:')} ${$(this).find('input.container-switch').val()}`,
            // ArrowUp is a spin button's "more", here nearer to the top: the text says the place
            'aria-valuemin': 1, 'aria-valuemax': rows.length, 'aria-valuenow': rows.length - i, 'aria-valuetext': `${i + 1} / ${rows.length}`,
        });
    });
};

$('.sortable').on('keydown', '.fv3-row-handle', function(e) {
    if (!['ArrowUp', 'ArrowDown'].includes(e.key) || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    const rows = fv3MovedRows(), row = $(this).closest('tr'), at = rows.index(row);
    // The other row is the one that moves: this one would lose the focus
    if (e.key === 'ArrowUp') row.after(rows[at - 1]);
    if (e.key === 'ArrowDown') row.before(rows[at + 1]);
    fv3NumberRows();
    this.scrollIntoView({ block: 'nearest' });
});

// Rebuild the container select table from selected/choose/selectedRegex.
const updateList = () => {
    const table = $('.sortable > tbody');
    table.empty();
    const fldName = $('[name="name"]')[0].value;
    let heldCount = 0;

    for (const el of selected) {
        const isHidden = hiddenPreview.includes(el.Name);
        const absentTag = el.Absent ? `<span class="fv3-absent-tag" title="${escapeHtml(fv3I18nOr('member-absent-tooltip', 'This container or VM does not exist now. It stays in the folder and shows again when it is back. Turn off Included to take it out.'))}" data-i18n="[title]member-absent-tooltip"><i class="fa fa-chain-broken" aria-hidden="true"></i> ${escapeHtml(fv3I18nOr('member-absent', 'Does not exist now'))}</span>` : '';
        table.append($(`<tr class="item" draggable="true"><td>${fv3RowHandle}${fv3RowIcon(el)}${escapeHtml(el.Name)}${absentTag}</td><td><input class="container-switch fv3-checkbox" checked type="checkbox" name="containers[]" value="${escapeHtml(el.Name)}"></td><td><input class="preview-switch fv3-checkbox" ${isHidden ? 'checked' : ''} type="checkbox" value="${escapeHtml(el.Name)}"></td></tr>`));
    }

    for (const el of choose) {
        // fa-tag marker: this container carries a live label claim (issue #55)
        const labelled = el.Label && labelFolderNames.has(el.Label);
        const labelClaim = labelled ? `<span class="fv3-label-claim" title="${escapeHtml(fv3I18nOr('label-claim-tooltip', 'Claimed by a folder.view3 label — an explicit folder assignment anywhere overrides it'))}" data-i18n="[title]label-claim-tooltip"><i class="fa fa-tag" aria-hidden="true"></i> ${escapeHtml(el.Label)}</span>` : '';
        const holders = fv3RegexRowHolders(el, fldName, regexHeld, labelFolderNames);
        if (holders) heldCount++;
        const heldTag = holders ? fv3RegexHeldTag(holders, 'fv3-regex-held-tag', 'fa-filter', '', fv3I18nOr('regex-held-tooltip', "Held by another folder's regex. Including it here moves it into this folder.")) : '';
        table.append($(`<tr class="item${holders ? ' fv3-regex-held' : ''}" draggable="true"><td>${fv3RowHandle}${fv3RowIcon(el)}${escapeHtml(el.Name)}${labelClaim}${heldTag}</td><td><input class="container-switch fv3-checkbox" type="checkbox" name="containers[]" value="${escapeHtml(el.Name)}"></td><td></td></tr>`));
    }

    for (const el of selectedRegex) {
        const isHidden = hiddenPreview.includes(el.Name);
        // A regex capture goes to whichever matching folder the Docker/VM page builds first, which the editor can't know
        const overlap = fv3RegexRowHolders(el, fldName, regexHeld, labelFolderNames);
        const overlapTag = overlap ? fv3RegexHeldTag(overlap, 'fv3-regex-overlap-tag', 'fa-exclamation-triangle', fv3I18nOr('regex-overlap', 'Also matched by') + ' ', fv3I18nOr('regex-overlap-tooltip', "This folder's regex and another folder's both match it. Only one of these folders gets it.")) : '';
        table.prepend($(`<tr class="item"><td>${fv3RowIcon(el)}${escapeHtml(el.Name)}${overlapTag}</td><td><input class="container-switch fv3-checkbox" checked disabled type="checkbox" name="containers[]" value="${escapeHtml(el.Name)}"></td><td><input class="preview-switch fv3-checkbox" ${isHidden ? 'checked' : ''} type="checkbox" value="${escapeHtml(el.Name)}"></td></tr>`));
    }

    const heldToggle = document.querySelector('.fv3-regex-held-toggle');
    if (heldToggle) {
        heldToggle.hidden = heldCount === 0;
        heldToggle.querySelector('.fv3-regex-held-count').textContent = `(${heldCount})`;
    }
    fv3ApplyRegexHeld();

    $('table.sortable > tbody > tr > td > input.container-switch:disabled').parent().css('opacity', '0.5').css('cursor', 'default');

    $('table.sortable').off('change', 'input.container-switch').on('change', 'input.container-switch', function() {
        if (this.checked && $(this).closest('tr').hasClass('fv3-regex-held')) regexTicked.add(this.value);
        if (!this.checked) hiddenPreview = hiddenPreview.filter((name) => name !== this.value);
        syncHidePreview($(this).closest('tr'));
    });

    $('.item').css('border-color', $('body').css('color'));

    $('.sortable > tbody > .item[draggable="true"] > td:first-child').wrapInner('<span style="cursor: move;"></span>');

    $('.item span[onclick]').each((i, icon) => fv3ActAsButton(icon));

    $('.item').on('dragstart', (e) => { e.target.classList.add("dragging") }).on('dragend', (e) => { e.target.classList.remove("dragging"); fv3NumberRows(); });

    $('.item[draggable="true"]').on('touchstart', function() {
        this.classList.add('dragging');
    }).on('touchmove', function(e) {
        if (!this.classList.contains('dragging')) return;
        e.preventDefault();
        const touch = e.originalEvent.touches[0];
        sortTable({ clientY: touch.clientY, preventDefault: () => {}, delegateTarget: this.closest('table') });
    }).on('touchend', function() {
        this.classList.remove('dragging');
        fv3NumberRows();
    });

    fv3FinishRowSwitches();
};

const fv3FinishRowSwitches = () => {
    $('table.sortable input.fv3-checkbox').each(function() {
        fv3NameRowField(this, this.value, this.classList.contains('preview-switch') ? 'fv3-th-hide-preview' : 'fv3-th-included');
    });
    fv3DrawSwitches();
};

const sortTable = (e) => {
    e.preventDefault();

    const sib = [...$('.item:not(.dragging)')];

    const bound = e.delegateTarget.getBoundingClientRect();

    const near = sib.find(el => {
        return e.clientY - bound.top <= el.offsetTop + el.offsetHeight / 2;
    });

    $(near).before($('.dragging'));
}
$('.sortable').on('dragover', sortTable).on('dragenter', (e) => { e.preventDefault(); });

const syncHidePreview = ($row) => {
    const $cb = $row.find('input.container-switch');
    const isIncluded = $cb.is(':checked');
    const $td = $row.find('td:nth-child(3)');
    if (isIncluded) {
        if (!$td.find('input.preview-switch').length) {
            $td.html(`<input class="preview-switch fv3-checkbox" type="checkbox" value="${escapeHtml($cb.val())}">`);
            fv3FinishRowSwitches();
        }
    } else {
        $td.empty();
    }
};


// One save at a time: a second click on Apply would create a new folder twice
let fv3Saving = false;
// The browser's Back can show this page as it was left
window.addEventListener('pageshow', () => { fv3Saving = false; });
const submitForm = async (e) => {
    if (fv3Saving) return false;
    fv3Saving = true;
    let saved = false;
    // Stays true after a save: the page can still be clicked until the tab's page is there
    try { saved = await fv3SaveFolder(e); } finally { fv3Saving = saved; }
    return false;
};

const fv3Listed = () => [...selected, ...selectedRegex, ...choose];

// Those of the names that a regex or a label takes in and that do not exist now: no row stands for them
const fv3Missing = (names) => (names || []).filter((name) => !knownNames.has(name));

// Name => the image, or the UUID that tells a VM after a rename
const fv3MemberIdentity = (members, key) => Object.fromEntries(fv3Listed().filter((el) => members.includes(el.Name) && el[key]).map((el) => [el.Name, el[key]]));

// Serializes the form to a folder object, posts it, then returns to the tab. Returns whether it was saved
const fv3SaveFolder = async (e) => {
    if (!fv3FolderLoaded) { fv3LoadFailedAlert(); return false; }
    // 'root' is reserved by Unraid's Docker organizer — server rejects it too
    if (e.name.value.toString().trim().toLowerCase() === 'root') {
        swal({ title: fv3I18nOr('reserved-name', 'Reserved Name'), text: fv3I18nOr('reserved-name-root', "'root' is reserved by Unraid's Docker organizer — please pick another folder name."), type: 'error' });
        return false;
    }
    const regexError = fv3RegexError(e.regex.value.toString());
    if (regexError) {
        swal({ title: fv3I18nOr('regex-invalid-title', 'Regex Error'), text: fv3I18nOr('regex-invalid', "The folder can't be saved until the regex is fixed: $1", regexError), type: 'error' });
        return false;
    }
    const actions = $('input[name*="custom_action"]').map((i, e) => fv3SafeParse($(e).val(), {})).get();
    const members = [...$('input[name*="containers"]:checked:not(:disabled)').map((i, e) => $(e).val())];
    const folder = {
        name: e.name.value.toString(),
        icon: e.icon.value.toString(),
        settings: {
            folder_webui: e.folder_webui.checked,
            folder_webui_url: e.folder_webui_url.value.toString(),
            preview: parseInt(e.preview.value.toString()),
            preview_hover: e.preview_hover.checked,
            preview_update: e.preview_update.checked,
            preview_update_color: e.preview_update_color.value,
            preview_update_folder: e.preview_update_folder.checked,
            preview_update_folder_color: e.preview_update_folder_color.value,
            preview_text_width: e.preview_text_width.value,
            preview_grayscale: e.preview_grayscale.checked,
            preview_status: e.preview_status?.value || 'none',
            preview_webui: e.preview_webui.checked,
            preview_logs: e.preview_logs.checked,
            preview_console: e.preview_console.checked,
            preview_vertical_bars: e.preview_vertical_bars.checked,
            preview_overflow: parseInt(e.preview_overflow.value.toString()),
            preview_row_separator: e.preview_row_separator.checked,
            preview_row_separator_color: e.preview_row_separator_color.value.toString(),
            context: parseInt(e.context.value.toString()),
            context_trigger: parseInt(e.context_trigger.value.toString()),
            context_graph: parseInt(e.context_graph.value.toString()),
            context_graph_time: parseInt(e.context_graph_time.value.toString()),
            preview_border: e.preview_border.checked,
            preview_border_color: e.preview_border_color.value.toString(),
            preview_vertical_bars_color: e.preview_vertical_bars_color.value.toString(),
            lock_colors: e.lock_colors.checked,
            update_column: e.update_column.checked,
            use_global_defaults: e.use_global_defaults?.checked || false,
            default_action: e.default_action.checked,
            expand_tab: e.expand_tab.checked,
            override_default_actions: e.override_default_actions.checked,
            expand_dashboard: e.expand_dashboard.checked,
        },
        regex: e.regex.value.toString(),
        regexMatch: type === 'docker' ? e.regex_match.value : 'name',
        regexIgnoreCase: e.regex_ignore_case.checked,
        containers: members,
        containerIds: type === 'vm' ? fv3MemberIdentity(members, 'ContainerId') : undefined,
        containerImages: type === 'docker' ? fv3MemberIdentity(members, 'Image') : undefined,
        hidden_preview: [...$('input.preview-switch:checked').map((i, e) => $(e).val()), ...fv3Missing(hiddenPreview)],
        actions
    }
    try {
        if (isEdit) {
            await $.post('/plugins/folder.view3/server/update.php', { type: type, content: JSON.stringify(folder), id: folderId });
        } else {
            await $.post('/plugins/folder.view3/server/create.php', { type: type, content: JSON.stringify(folder) });
        }
    } catch (err) {
        fv3SwalError(fv3I18nOr('save-folder-failed', 'Could not save the folder: $1', fv3FailReason(err)), 'FOLDER-EDIT');
        return false;
    }

    const back = () => { const loc = location.pathname.split('/'); loc.pop(); location.href = loc.join('/'); };
    if (type === 'docker') {
        // The folder is already saved: report a failed order sync, then still return to the tab
        try {
            await $.post('/plugins/folder.view3/server/sync_order.php', { type: type }).promise();
        } catch (err) {
            console.warn('[FV3] Autostart order sync failed after save:', fv3FailReason(err));
            // Unraid's swal tells only a plain function(ok) of Escape, not an arrow one
            swal({ title: fv3I18nOr('warning', 'Warning'), text: fv3I18nOr('order-sync-failed', 'Saved, but the Docker start order could not be updated: $1', fv3FailReason(err)), type: 'warning' }, function(ok) { back(); });
            return true;
        }
    }
    back();
    return true;
}

// Return to the tab without saving.
const cancelBtn = () => {
    let loc = location.pathname.split('/');
    loc.pop();
    location.href = loc.join('/');
};

/**
 * Handles the Delete folder button — confirmation dialog + POST to delete.php
 */
const deleteFolderBtn = () => {
    if (!isEdit) return;
    const folderName = $('div.canvas > form')[0]?.name?.value || folderId;
    swal({
        title: fv3I18nOr('delete-folder-confirm-title', 'Delete folder?'),
        text: fv3I18nOr('delete-folder-confirm-text', 'This will permanently delete the folder "$1". The containers/VMs inside are NOT deleted — they return to the main list.', folderName),
        type: 'warning',
        showCancelButton: true,
        confirmButtonText: fv3I18nOr('delete', 'Delete'),
        cancelButtonText: fv3I18nOr('cancel', 'Cancel'),
        confirmButtonColor: '#a02020',
        // Stay open until the delete settles: a swal reopened inside close()'s hide timer is blanked
        showLoaderOnConfirm: true,
        closeOnConfirm: false
    }, async (confirmed) => {
        if (!confirmed) return;
        try {
            await $.post('/plugins/folder.view3/server/delete.php', { type: type, id: folderId }).promise();
            let loc = location.pathname.split('/');
            loc.pop();
            location.href = loc.join('/');
        } catch (err) {
            fv3SwalError(fv3I18nOr('delete-folder-failed', 'Could not delete folder "$1": $2', folderName, fv3FailReason(err)), 'FOLDER-EDIT');
        }
    });
};

// Set the folder icon to the clicked element's icon.
const setIconAsContainer = (e) => {
    $('div.canvas > form')[0].icon.value = e.firstChild.src;
    $($('div.canvas > form')[0].icon).trigger('input');
};

// Open the custom-action dialog to add (action undefined) or edit an existing action.
const customAction = (action = undefined) => {
    let config = {
        name: '',
        type: 0,
        action: 0,
        modes: 0,
        conatiners: [],
        script_icon: ''
    }
    if(action !== undefined) {
        config = fv3SafeParse($(`.custom-action-n-${action} > input[type="hidden"]`).val(), {});
    }
    const selectCt = $('.action-subject [name="action_elements"]');
    selectCt.children().remove();
    const listed = [...$('input[name*="containers"]:checked:not(:disabled)').map((i, e) => $(e).val()), ...selectedRegex.map(e => e.Name)];
    const missing = fv3Missing(config.conatiners);
    const absent = new Set([...missing, ...selected.filter((el) => el.Absent).map((el) => el.Name)]);
    [...listed, ...missing].forEach((e) => {
        const text = absent.has(e) ? `${e} (${fv3I18nOr('member-absent', 'Does not exist now')})` : e;
        selectCt.append(`<option value="${escapeHtml(e)}"${config.conatiners?.includes(e) ? ' selected' : ''}>${escapeHtml(text)}</option>`);
    });
    const dialog = $('.dialogCustomAction');
    dialog.html($('.templateDialogCustomAction').html());
    dialog.find('[name="action_elements"]').multiselect({
        header: false,
        noneSelectedText: fv3I18nOr('select-options', 'Select options'),
        zIndex: 99998,
        appendTo: document.body,
        selectedText: (numChecked, numTotal, checkedItems) => {
            return checkedItems.map(e => e.value).join(', ');
        },
        classes: 'multiselect-container'
    });
    fv3NameFields(dialog);
    dialog.find('[name="action_name"]').val(config.name);
    dialog.find('[name="action_type"]').val(config.type);
    dialog.find('[constraint*=\'action-type-\']').hide();
    dialog.find(`[constraint*=\'action-type-${config.type}\']`).show();
    dialog.find('input.basic-switch-sync').addClass('fv3-checkbox').prop("checked", config.script_sync || false);
    fv3DrawSwitches();
    if(config.type === 0) {
        dialog.find('[name="action_standard"]').val(config.action);
        dialog.find('[constraint*=\'action-standard-\']').hide();
        dialog.find(`[constraint*=\'action-standard-${config.action}\']`).show();
        if(config.action === 0) {
            dialog.find('[name="action_cycle"]').val(config.modes);
        } else if(config.action === 1) {
            dialog.find('[name="action_set"]').val(config.modes);
        }
    } else if(config.type === 1){
        dialog.find('[name="action_script"]').val(config.script || '');
        dialog.find('[name="action_script_args"]').val(config.script_args || '');
    }
    dialog.find('[name="action_script_icon"]').val(config.script_icon);
    let buttons = {};
    buttons[(action !== undefined) ? fv3I18nOr('action-edit-btn', 'Save') : fv3I18nOr('action-add-btn', 'Add')] = function() {
        const that = $(this);
        let cfg = {
            name: that.find('[name="action_name"]').val(),
            type: parseInt(that.find('[name="action_type"]').val()),
        }
        cfg.script_icon = that.find('[name="action_script_icon"]').val() || ((cfg.type === 0) ? 'fa-cogs' : ((cfg.type === 1) ? 'fa-file-text-o' : 'fa-bolt'));
        if(cfg.type === 0) {
            cfg.conatiners = that.find('[name="action_elements"]').val();
            cfg.action = parseInt(that.find('[name="action_standard"]').val());
            if(cfg.action === 0) {
                cfg.modes = parseInt(that.find('[name="action_cycle"]').val());
            } else if(cfg.action === 1) {
                cfg.modes = parseInt(that.find('[name="action_set"]').val());
            }
        } else if(cfg.type === 1) {
            cfg.script = that.find('[name="action_script"]').val();
            cfg.script_args = that.find('[name="action_script_args"]').val();
            cfg.script_sync = that.find('[name="action_script_sync"]').prop("checked");
        }
        if(action !== undefined) {
            $(`.custom-action-n-${action} > input[type="hidden"]`).val(JSON.stringify(cfg));
            $(`.custom-action-n-${action} > span`).text(cfg.name + ' ');
        } else {
            $('.custom-action-wrapper').append(fv3ActionRow(cfg));
        }
        $(this).dialog("close");
    };
    buttons[fv3I18nOr('cancel', 'Cancel')] = function() {
        $(this).dialog("close");
    };
    dialog.dialog({
        title: (action !== undefined) ? fv3I18nOr('action-edit', 'Edit action') : fv3I18nOr('action-add', 'Add action'),
        resizable: false,
        width: Math.min(800, window.innerWidth - 40),
        modal: true,
        show: { effect: 'fade', duration: 250 },
        hide: { effect: 'fade', duration: 250 },
        buttons,
        close: () => {
            dialog.find('[name="action_elements"]').multiselect("destroy");
        }
    });
    $(".ui-dialog .ui-dialog-titlebar").addClass('menu');
    $('.ui-dialog .ui-dialog-titlebar-close').css({'display':'none'});
    $(".ui-dialog .ui-dialog-title").css({'text-align':'center','width':'100%'});
    $(".ui-dialog .ui-dialog-content").css({'padding-top':'15px','vertical-align':'bottom'});
    $(".ui-button-text").css({'padding':'0px 5px'});
    return false;
};

// Remove a custom action from the folder.
const rCcustomAction =  (action) => {
    const $row = $(`.custom-action-n-${action}`);
    const near = $row.next()[0] || $row.prev()[0];
    $row.remove();
    // The focus went with the row
    (near ? near.querySelector('button:last-of-type') : document.querySelector('a.custom-action')).focus({ preventScroll: true });
    return false;
};

const nameInput = document.querySelector('input[name="name"]');
const nameWarning = document.getElementById('fv3-name-warning');
if (nameInput && nameWarning) {
    nameInput.addEventListener('input', function() {
        nameWarning.style.display = this.value.length > 20 ? 'block' : 'none';
    });
    if (nameInput.value.length > 20) nameWarning.style.display = 'block';
}

