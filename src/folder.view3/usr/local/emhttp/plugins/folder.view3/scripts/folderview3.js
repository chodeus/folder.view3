(function() {
    var isModern = !!document.querySelector('link[href*="default-base"]');
    document.body.dataset.fv3Unraid = isModern ? 'modern' : 'legacy';
    window.fv3UnraidLegacy = !isModern;
})();

const escapeHtml = (str) => {
    if (typeof str !== 'string') return str;
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
};

const rgbToHex = (rgb) => {
    const m = rgb.match(/\d+/g);
    return m ? '#' + m.slice(0, 3).map(x => (+x).toString(16).padStart(2, '0')).join('') : rgb;
};

const fv3ResetColor = (colorId, textId) => {
    const val = rgbToHex($('body').css('color'));
    $(`#${colorId}`).val(val);
    $(`#${textId}`).val(val);
};

const fv3SafeParse = window.fv3SafeParse || ((raw, fallback) => {
    if (raw !== null && typeof raw === 'object') return raw;
    try { return JSON.parse(raw); }
    catch (e) { console.error('[FV3] JSON parse failed:', e); return fallback; }
});

// shared.js is not loaded on this page; mirrors its fv3GraphQL, and the name keeps these documents in the Unraid watch
const fv3GraphQL = window.fv3GraphQL || (async (query, variables) => {
    const resp = await fetch('/graphql', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': typeof csrf_token !== 'undefined' ? csrf_token : '' },
        credentials: 'same-origin',
        body: JSON.stringify(variables ? { query: query, variables: variables } : { query: query })
    });
    if (!resp.ok) throw new Error('GraphQL HTTP ' + resp.status);
    const json = await resp.json();
    if (json.errors && json.errors.length) throw new Error(json.errors[0].message);
    return json.data;
});

let dockers = {};
let vms = {};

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

// Folder ids in the Docker or VMs page's order (createFolders in docker.js, vm.js): folders not in the saved order on top, the last
// one first, then the saved ones in saved order. With nothing saved the Docker page sorts by shown name; same-name folders may swap
const fv3PageFolderIds = (type, folders, savedOrder) => {
    const ids = Object.keys(folders);
    const list = Array.isArray(savedOrder) ? savedOrder : [];
    if (type === 'docker' && Array.isArray(savedOrder) && !list.length) {
        const shown = (id) => String(folders[id]?.name ?? '').trim();
        return ids.slice().sort((a, b) => shown(a).localeCompare(shown(b), undefined, { numeric: true, sensitivity: 'base' }));
    }
    const has = (id) => Object.prototype.hasOwnProperty.call(folders, id);
    const saved = [...new Set(list.filter((x) => typeof x === 'string' && x.startsWith('folder-') && has(x.slice(7))).map((x) => x.slice(7)))];
    return ids.filter((id) => !saved.includes(id)).reverse().concat(saved);
};

const populateTable = async () => {
    let proms;
    try {
        proms = await Promise.all([
            $.get('/plugins/folder.view3/server/read.php?type=docker').promise(),
            $.get('/plugins/folder.view3/server/read.php?type=vm').promise(),
            $.get('/plugins/folder.view3/server/read_order.php?type=docker').promise(),
            $.get('/plugins/folder.view3/server/read_order.php?type=vm').promise()
        ]);
    } catch (e) {
        console.error('[FV3] Failed to load folder data:', e);
        fv3SwalError(fv3I18nOr('folder-data-load-failed', 'Could not load folder data. Try refreshing the page.'), 'SETTINGS');
        return;
    }
    const dockerData = fv3SafeParse(proms[0], {});
    const vmData = fv3SafeParse(proms[1], {});
    const savedDockerOrder = fv3SafeParse(proms[2], []);
    const savedVmOrder = fv3SafeParse(proms[3], []);

    dockers = dockerData;
    vms = vmData;

    const dockerTable = $('tbody#docker');
    const vmsTable = $('tbody#vms');

    dockerTable.empty();
    vmsTable.empty();

    // Ids reach the inline handlers as escaped JSON literals, so any stored key (quotes included) is passed intact, never run
    const dockerIds = fv3PageFolderIds('docker', dockers, savedDockerOrder);
    for (const id of dockerIds) {
        const folder = dockers[id];
        const fld = `<tr><td>${escapeHtml(id)}</td><td><img src="${escapeHtml(folder.icon || '/plugins/dynamix.docker.manager/images/question.png')}" class="img" onerror="this.onerror=null;this.src='/plugins/dynamix.docker.manager/images/question.png';">${escapeHtml(folder.name)}</td><td><button title="${escapeHtml(fv3I18nOr('export', 'Export'))}" data-i18n="[title]export" onclick="downloadDocker(${fv3JsArg(id)})"><i class="fa fa-download"></i></button><button title="${escapeHtml(fv3I18nOr('delete', 'Delete'))}" data-i18n="[title]delete" onclick="clearDocker(${fv3JsArg(id)})"><i class="fa fa-trash"></i></button></td></tr>`;
        dockerTable.append($(fld));
    }

    const vmIds = fv3PageFolderIds('vm', vms, savedVmOrder);
    for (const id of vmIds) {
        const folder = vms[id];
        const fld = `<tr><td>${escapeHtml(id)}</td><td><img src="${escapeHtml(folder.icon || '/plugins/dynamix.docker.manager/images/question.png')}" class="img" onerror="this.onerror=null;this.src='/plugins/dynamix.docker.manager/images/question.png';">${escapeHtml(folder.name)}</td><td><button title="${escapeHtml(fv3I18nOr('export', 'Export'))}" data-i18n="[title]export" onclick="downloadVm(${fv3JsArg(id)})"><i class="fa fa-download"></i></button><button title="${escapeHtml(fv3I18nOr('delete', 'Delete'))}" data-i18n="[title]delete" onclick="clearVm(${fv3JsArg(id)})"><i class="fa fa-trash"></i></button></td></tr>`;
        vmsTable.append($(fld));
    }

    const dockerCount = document.getElementById('fv3-docker-count');
    const vmCount = document.getElementById('fv3-vm-count');
    if (dockerCount) dockerCount.textContent = `(${dockerIds.length})`;
    if (vmCount) vmCount.textContent = `(${vmIds.length})`;
    return true;
};

populateTable();

// The folders in the page's order, so importing the file shows them as they were (fv3ImportFolderMap)
const buildOrderedExport = async (folders, type) => {
    const saved = fv3SafeParse(await $.get(`/plugins/folder.view3/server/read_order.php?type=${type}`).promise(), []);
    const orderedIds = fv3PageFolderIds(type, folders, saved);
    const exportData = {};
    for (const folderId of orderedIds) {
        if (folders[folderId]) {
            exportData[folderId] = folders[folderId];
        }
    }
    return exportData;
};

const downloadDocker = async (id) => {
    if (id !== undefined) {
        fv3SaveFile(`${dockers[id].name}.json`, JSON.stringify(dockers[id]));
    } else {
        try {
            fv3SaveFile(`Docker.json`, JSON.stringify(await buildOrderedExport(dockers, 'docker')));
        } catch (error) {
            fv3SaveFile(`Docker.json`, JSON.stringify(dockers));
        }
    }
};

// A folder export is either one folder object or an id => folder map (both shapes are what
// folder.view2 downloads). Neither carries a docker|vm marker — the caller supplies the type.
const fv3IsFolderShaped = (o) => !!o && typeof o === 'object' && !Array.isArray(o)
    && typeof o.name === 'string'
    && (Array.isArray(o.containers) || (!!o.settings && typeof o.settings === 'object'));

const fv3CountFolderExport = (parsed) => {
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return 0;
    if (fv3IsFolderShaped(parsed)) return 1;
    const folders = Object.values(parsed);
    return (folders.length && folders.every(fv3IsFolderShaped)) ? folders.length : 0;
};

// Imports every folder, carrying on past failures; closes any open modal or reports the ones refused
const fv3ImportFolderMap = async (content, type) => {
    if (!content || typeof content !== 'object' || Array.isArray(content)) {
        swal({ title: fv3I18nOr('error', 'Error'), text: fv3I18nOr('invalid-folder-export', 'This file is not a folder export.'), type: 'error' });
        return;
    }
    // Structural test, not `content.name` — an empty name is legal and would otherwise route a
    // single folder down the map path, writing its own keys (name, icon, settings…) as folder ids.
    // Docker: saved in the file's order, then import_order.php puts the new ones on top of the saved order. VMs: the page draws folders
    // its saved order does not name on top, the last one in the map first, so they are saved last-first. Folders already there keep their place
    const known = (type === 'docker' ? dockers : vms) || {};
    const fresh = fv3IsFolderShaped(content) ? [] : Object.keys(content).filter((id) => !Object.prototype.hasOwnProperty.call(known, id));
    const jobs = fv3IsFolderShaped(content)
        ? [{ url: '/plugins/folder.view3/server/create.php', data: { type: type, content: JSON.stringify(content) }, label: content.name || fv3I18nOr('folder-unnamed', 'folder') }]
        : (type === 'vm' ? Object.entries(content).reverse() : Object.entries(content)).map(([id, folder]) => ({ url: '/plugins/folder.view3/server/update.php', data: { type: type, content: JSON.stringify(folder), id: id }, label: folder?.name || id, key: id }));
    const failed = await postEach(jobs);
    const outcome = {};
    // nothing saved, nothing to order: the dialog must not say "Saved, but"
    if (type === 'docker' && failed.length < jobs.length) {
        const notSaved = new Set(failed.map((f) => f.key));
        // a single folder gets its id from create.php's answer
        const created = fv3IsFolderShaped(content) ? (typeof jobs[0].answer === 'object' ? jobs[0].answer : fv3SafeParse(jobs[0].answer, {})) : null;
        const ids = created ? [created?.id].filter((id) => typeof id === 'string') : fresh.filter((id) => !notSaved.has(id));
        if (created && !ids.length) outcome.order_warning = "create.php did not answer with the new folder's id";
        try {
            const answer = await $.post('/plugins/folder.view3/server/import_order.php', { ids: JSON.stringify(ids) }).promise();
            Object.assign(outcome, answer && typeof answer === 'object' ? answer : fv3SafeParse(answer, {}));
        } catch (error) {
            console.warn('[FV3] Docker order after import failed:', fv3FailReason(error));
            // the request did neither step: the folders' order and the start order
            outcome.order_warning = outcome.warning = fv3FailReason(error);
        }
    }
    populateTable();
    const warnings = fv3ImportWarnings(outcome);
    // listed in the file's order, not the last-first order VM folders are saved in
    if (showBatchErrors(type === 'vm' ? [...failed].reverse() : failed, { key: 'import-folders-failed', text: 'These folders could not be imported: $1' }, null, warnings)) return;
    if (warnings) { fv3NextSwal({ title: fv3I18nOr('warning', 'Warning'), text: warnings, type: 'warning' }); } else { swal.close(); }
};

const importDocker = () => {
    let input = document.getElementById('fv3-import-docker-file');
    input.onchange = (e) => {

        let file = e.target.files[0];
        e.target.value = ''; // reset so re-selecting the same file fires change again

        let reader = new FileReader();
        reader.readAsText(file, 'UTF-8');

        reader.onload = async (readerEvent) => {
            let content = readerEvent.target.result;
            $(input).off();
            try {
                content = JSON.parse(content);
            } catch (error) {
                swal({
                    title: fv3I18nOr('error', 'Error'),
                    text: fv3I18nOr('import-parse-error', 'Error parsing the input file, please select a JSON file'),
                    type: 'error',
                });
                return;
            }

            if (content && content.fv3_export_version) {
                swal({ title: fv3I18nOr('wrong-import', 'Wrong import'), text: fv3I18nOr('wrong-import-docker', 'This is a full backup bundle — use "Import Everything" to restore it, or select a Docker folders export here.'), type: 'error' });
                return;
            }
            if (fv3IsForeignBundle(content)) { await fv3ImportForeignBundle(readerEvent.target.result, 'docker'); return; }
            await fv3ImportFolderMap(content, 'docker');
        }
    }
    input.click();
};

const importVm = () => {
    let input = document.getElementById('fv3-import-vm-file');
    input.onchange = (e) => {

        let file = e.target.files[0];
        e.target.value = ''; // reset so re-selecting the same file fires change again

        let reader = new FileReader();
        reader.readAsText(file, 'UTF-8');

        reader.onload = async (readerEvent) => {
            let content = readerEvent.target.result;
            $(input).off();
            try {
                content = JSON.parse(content);
            } catch (error) {
                swal({
                    title: fv3I18nOr('error', 'Error'),
                    text: fv3I18nOr('import-parse-error', 'Error parsing the input file, please select a JSON file'),
                    type: 'error',
                });
                return;
            }

            if (content && content.fv3_export_version) {
                swal({ title: fv3I18nOr('wrong-import', 'Wrong import'), text: fv3I18nOr('wrong-import-vm', 'This is a full backup bundle — use "Import Everything" to restore it, or select a VM folders export here.'), type: 'error' });
                return;
            }
            if (fv3IsForeignBundle(content)) { await fv3ImportForeignBundle(readerEvent.target.result, 'vm'); return; }
            await fv3ImportFolderMap(content, 'vm');
        }
    }
    input.click();
};

// Confirm modals stay open until the request settles: a swal reopened inside close()'s hide timer is blanked
const swalLoaderOpts = { showLoaderOnConfirm: true, closeOnConfirm: false };

// Posts each job in turn, carrying on past failures; returns { label, reason } for each one that failed
// Each job that went through keeps the server's answer as job.answer
const postEach = async (jobs) => {
    const failed = [];
    for (const job of jobs) {
        const { url, data, label, key } = job;
        try {
            job.answer = await $.post(url, data).promise();
        } catch (error) {
            console.error('[FV3] Request failed:', label, error);
            failed.push({ label, reason: fv3FailReason(error), key });
        }
    }
    return failed;
};

// What an import's answer says could not be done: `order_warning` (the folders could not be placed in the saved Docker order),
// `warning` (the start order could not be applied); '' when both went through
const fv3ImportWarnings = (result) => [
    result.order_warning ? fv3I18nOr('import-order-failed', "Saved, but the folders' order could not be saved: $1", result.order_warning) : '',
    result.warning ? fv3I18nOr('order-sync-failed', 'Saved, but the Docker start order could not be updated: $1', result.warning) : '',
].filter(Boolean).join('\n');

// The dialog after a restore or a FolderView Plus import: anything fv3ImportWarnings reports makes it a warning
const fv3ImportedDialog = (title, text, result) => {
    const warnings = fv3ImportWarnings(result || {});
    return warnings ? { title: fv3I18nOr('warning', 'Warning'), text: text + '\n' + warnings, type: 'warning' } : { title: title, text: text, type: 'success' };
};

// Replaces the open dialog with one error for a batch: a lone failure with its reason when `one` is given, else the
// failed names and each distinct reason. Returns false, showing nothing, when every job went through
const showBatchErrors = (failed, many, one = null, extra = '') => {
    if (!failed.length) return false;
    const lone = failed.length === 1 && one;
    const text = lone
        ? fv3I18nOr(one.key, one.text, failed[0].label, failed[0].reason)
        : fv3I18nOr(many.key, many.text, failed.map(f => f.label).join(', '));
    const reasons = lone ? [] : [...new Set(failed.map(f => f.reason))];
    fv3SwalError([text, ...reasons, extra].filter(Boolean).join('\n'), 'SETTINGS');
    return true;
};

// Deletes one folder, or every folder of the type when id is omitted; the confirm stays open until the deletes settle
const clearFolders = (type, id) => {
    const folders = type === 'docker' ? dockers : vms;
    // Only an omitted id means every folder: '' is a real (hand-edited) key
    const ids = id !== undefined ? [id] : Object.keys(folders);
    swal({
        title: fv3I18nOr('are-you-sure', 'Are you sure?'),
        text: id !== undefined ? fv3I18nOr('remove-folder-named', 'Remove folder: $1', escapeHtml(folders[id].name)) : fv3I18nOr('remove-all-folders', 'Remove ALL folders'),
        type: 'warning',
        html: true,
        showCancelButton: true,
        confirmButtonText: fv3I18nOr('yes-delete', 'Yes, delete it!'),
        cancelButtonText: fv3I18nOr('cancel', 'Cancel'),
        ...swalLoaderOpts
    },
    async (c) => {
        if (!c) { return; }
        const failed = await postEach(ids.map(fid => ({ url: '/plugins/folder.view3/server/delete.php', data: { type: type, id: fid }, label: folders[fid].name || fid })));
        populateTable();
        if (!showBatchErrors(failed,
            { key: 'clear-folders-failed', text: 'These folders could not be deleted: $1' },
            { key: 'delete-folder-failed', text: 'Could not delete folder "$1": $2' })) { fv3CloseSwal(); }
    });
};

const clearDocker = (id) => clearFolders('docker', id);
const clearVm = (id) => clearFolders('vm', id);

const downloadVm = async (id) => {
    if (id !== undefined) {
        fv3SaveFile(`${vms[id].name}.json`, JSON.stringify(vms[id]));
    } else {
        try {
            fv3SaveFile(`VM.json`, JSON.stringify(await buildOrderedExport(vms, 'vm')));
        } catch (error) {
            fv3SaveFile(`VM.json`, JSON.stringify(vms));
        }
    }
};

const fileManager = async (type) => {
    location.href = location.pathname + '/Browse?dir=/boot/config/plugins/folder.view3';
};

const fv3ToggleMap = {
    'dashboard-animation': 'dashboard_animation',
    'dashboard-docker-expand-toggle': 'dashboard_docker_expand_toggle',
    'dashboard-docker-greyscale': 'dashboard_docker_greyscale',
    'dashboard-docker-folder-label': 'dashboard_docker_folder_label',
    'dashboard-vm-expand-toggle': 'dashboard_vm_expand_toggle',
    'dashboard-vm-greyscale': 'dashboard_vm_greyscale',
    'dashboard-vm-folder-label': 'dashboard_vm_folder_label',
    'default-preview-hover': 'default_preview_hover',
    'default-preview-grayscale': 'default_preview_grayscale',
    'default-preview-webui': 'default_preview_webui',
    'default-preview-logs': 'default_preview_logs',
    'default-preview-console': 'default_preview_console',
    'default-preview-update': 'default_preview_update',
    'default-preview-update-folder': 'default_preview_update_folder',
    'dashboard-update-container': 'dashboard_update_container',
    'dashboard-update-folder': 'dashboard_update_folder',
    'default-preview-vertical-bars': 'default_preview_vertical_bars',
    'default-preview-border': 'default_preview_border',
    'default-row-separator': 'default_row_separator',
    'default-update-column': 'default_update_column'
};

const fv3SelectMap = {
    'dashboard-docker-layout': 'dashboard_docker_layout',
    'dashboard-vm-layout': 'dashboard_vm_layout',
    'dashboard-context': 'dashboard_context',
    'dashboard-context-trigger': 'dashboard_context_trigger',
    'dashboard-context-graph': 'dashboard_context_graph',
    'default-preview': 'default_preview',
    'default-preview-status': 'default_preview_status',
    'default-overflow': 'default_overflow',
    'default-context': 'default_context',
    'default-context-trigger': 'default_context_trigger',
    'default-context-graph': 'default_context_graph'
};

// What the pages use for a setting that is not saved
const fv3SettingDefaults = {
    ...Object.fromEntries(Object.values(fv3ToggleMap).map((key) => [key, 'no'])),
    dashboard_docker_layout: 'classic', dashboard_vm_layout: 'classic',
    dashboard_context: '0', dashboard_context_trigger: '0', dashboard_context_graph: '1', dashboard_context_graph_time: '60',
    default_preview: '1', default_preview_status: 'none', default_overflow: 'default', default_context: '1',
    default_context_trigger: '0', default_context_graph: '1', default_context_graph_time: '60'
};
const fv3SettingShown = (settings, key) => settings[key] || fv3SettingDefaults[key] || '';

const fv3ColorFields = [
    { toggleId: 'default-preview-vertical-bars', rowId: 'fv3-bars-color-row', colorId: 'default-vertical-bars-color', textId: 'default-vertical-bars-color-text', key: 'default_vertical_bars_color' },
    { toggleId: 'default-preview-border', rowId: 'fv3-border-color-row', colorId: 'default-border-color', textId: 'default-border-color-text', key: 'default_border_color' },
    { toggleId: 'default-row-separator', rowId: 'fv3-separator-color-row', colorId: 'default-separator-color', textId: 'default-separator-color-text', key: 'default_separator_color' },
    { toggleId: 'default-preview-update-folder', rowId: 'fv3-default-update-folder-color-row', colorId: 'default-update-folder-color', textId: 'default-update-folder-color-text', key: 'default_update_folder_color', highlight: true },
    { toggleId: 'default-preview-update', rowId: 'fv3-default-update-color-row', colorId: 'default-update-color', textId: 'default-update-color-text', key: 'default_update_color', highlight: true },
    { toggleId: 'dashboard-update-folder', rowId: 'fv3-dashboard-update-folder-color-row', colorId: 'dashboard-update-folder-color', textId: 'dashboard-update-folder-color-text', key: 'dashboard_update_folder_color', highlight: true },
    { toggleId: 'dashboard-update-container', rowId: 'fv3-dashboard-update-container-color-row', colorId: 'dashboard-update-container-color', textId: 'dashboard-update-container-color-text', key: 'dashboard_update_container_color', highlight: true }
];

// A picker cannot be empty: with no highlight colour set it shows this page's own .orange-text
const fv3ShowColor = (cf, val) => {
    const $text = $(`#${cf.textId}`).val(val);
    if (cf.highlight) $text.attr('placeholder', fv3HighlightHex(''));
    $(`#${cf.colorId}`).val(cf.highlight ? fv3HighlightHex(val) : val || '#000000');
};
const fv3ClearColor = (key) => fv3ShowColor(fv3ColorFields.find((cf) => cf.key === key), '');

const fv3ToggleNonClassicSettings = () => {
    const docker = $('select#dashboard-docker-layout').val();
    const vm = $('select#dashboard-vm-layout').val();
    $('.fv3-docker-nonclassic').css('display', docker !== 'classic' ? '' : 'none');
    $('.fv3-vm-nonclassic').css('display', vm !== 'classic' ? '' : 'none');
};

const fv3ApplyFormState = (settings) => {
    for (const [id, key] of Object.entries(fv3SelectMap)) {
        $(`select#${id}`).val(fv3SettingShown(settings, key));
    }
    for (const [id, key] of Object.entries(fv3ToggleMap)) {
        $(`#${id}`).prop('checked', settings[key] === 'yes');
    }
    fv3SyncSwitches();
    fv3ToggleNonClassicSettings();
    const overflow = settings.default_overflow || '';
    $('.fv3-expand-only').css('display', overflow === 'expand' ? '' : 'none');
    fv3ColorFields.forEach(cf => {
        fv3ShowColor(cf, settings[cf.key] || '');
        $(`#${cf.rowId}`).css('display', $(`#${cf.toggleId}`).is(':checked') ? '' : 'none');
    });
    if (settings.default_preview_text_width) $(`#default-preview-text-width`).val(settings.default_preview_text_width);
    else $(`#default-preview-text-width`).val('');
    $('#default-context-graph-time').val(fv3SettingShown(settings, 'default_context_graph_time'));
    $('#dashboard-context-graph-time').val(fv3SettingShown(settings, 'dashboard_context_graph_time'));
    $('.fv3-dashboard-context-advanced').css('display', ($('select#dashboard-context').val() === '2') ? '' : 'none');
    fv3ApplyConstraints();
};

const fv3ApplyConstraints = () => {
    const preview = $('select#default-preview').val();
    const overflow = $('select#default-overflow').val();
    const context = $('select#default-context').val();
    $('[data-fv3-show-preview]').each(function() {
        const allowed = ($(this).attr('data-fv3-show-preview') || '').split(/\s+/);
        let show = allowed.includes(preview);
        if (show && this.classList.contains('fv3-expand-only')) show = overflow === 'expand';
        if (show && this.classList.contains('fv3-context-advanced')) show = context === '2';
        $(this).css('display', show ? '' : 'none');
    });
};

const fv3CollectSettings = () => {
    const settings = {};
    for (const [id, key] of Object.entries(fv3SelectMap)) {
        settings[key] = $(`select#${id}`).val();
    }
    for (const [id, key] of Object.entries(fv3ToggleMap)) {
        settings[key] = $(`#${id}`).is(':checked') ? 'yes' : 'no';
    }
    fv3ColorFields.forEach(cf => {
        settings[cf.key] = $(`#${cf.textId}`).val() || '';
    });
    settings.default_preview_text_width = $(`#default-preview-text-width`).val() || '';
    settings.default_context_graph_time = $(`#default-context-graph-time`).val() || '';
    settings.dashboard_context_graph_time = $(`#dashboard-context-graph-time`).val() || '';
    return settings;
};

// The settings as last read or saved. null until they are read: the form then holds nothing to save
let fv3LoadedSettings = null;
const fv3SettingsLoadFailed = () => fv3SwalError(fv3I18nOr('settings-load-failed', 'Could not load the settings. Try refreshing the page.'), 'SETTINGS');

const loadDashboardSettings = async () => {
    try {
        fv3LoadedSettings = await fv3ReadSettings();
        fv3ApplyFormState(fv3LoadedSettings);
    } catch (e) {
        console.error('Failed to load dashboard settings:', e);
        fv3SettingsLoadFailed();
    }
};

const fv3ChangedSettings = () => Object.fromEntries(Object.entries(fv3CollectSettings())
    .filter(([key, value]) => value !== fv3SettingShown(fv3LoadedSettings, key)));

const fv3SubmitSettings = async (quiet = false) => {
    if (!fv3LoadedSettings) { fv3SettingsLoadFailed(); return false; }
    const changed = fv3ChangedSettings();
    if (changed.dashboard_docker_layout === 'classic') {
        changed.dashboard_docker_folder_label = 'no';
        changed.dashboard_docker_expand_toggle = 'no';
    }
    if (changed.dashboard_vm_layout === 'classic') {
        changed.dashboard_vm_folder_label = 'no';
        changed.dashboard_vm_expand_toggle = 'no';
    }
    // Apply Defaults asks the server even so: it alone can tell that settings.json is unreadable, which looks empty here
    if (!quiet && Object.keys(changed).length === 0) {
        swal({ title: fv3I18nOr('no-changes', 'No Changes'), text: fv3I18nOr('settings-unchanged', 'Settings are unchanged.'), type: 'info', timer: 1500 });
        return true;
    }
    try {
        await $.ajax({
            url: '/plugins/folder.view3/server/update_settings_batch.php',
            method: 'POST',
            data: { settings: JSON.stringify(changed) }
        }).promise();
        fv3LoadedSettings = { ...fv3LoadedSettings, ...changed };
        fv3ApplyFormState(fv3LoadedSettings);
        if (!quiet) swal({ title: fv3I18nOr('saved', 'Saved'), text: fv3I18nOr('settings-saved', 'Settings saved.'), type: 'success', timer: 1500 });
        return true;
    } catch (e) {
        var msg = fv3FailReason(e);
        console.error('Failed to save settings:', msg);
        fv3SwalError(fv3I18nOr('save-settings-failed', 'Failed to save settings: $1', msg), 'SETTINGS');
        return false;
    }
};

const fv3CancelSettings = () => {
    if (fv3LoadedSettings) fv3ApplyFormState(fv3LoadedSettings);
};

// UI side effects (no save, just visual)
$('select#dashboard-docker-layout, select#dashboard-vm-layout').on('change', fv3ToggleNonClassicSettings);
$('select#default-preview, select#default-overflow, select#default-context').on('change', fv3ApplyConstraints);
$('select#dashboard-context').on('change', function() {
    $('.fv3-dashboard-context-advanced').css('display', this.value === '2' ? '' : 'none');
});
// A click on a caption opens its help (Unraid's own handler): it must not flip the caption's switch too
$('dt label[for]').on('click', function(e) {
    if (this.control?.type === 'checkbox') e.preventDefault();
});
fv3ColorFields.forEach(cf => {
    $(`#${cf.toggleId}`).on('change', function() { $(`#${cf.rowId}`).css('display', this.checked ? '' : 'none'); });
    $(`#${cf.colorId}`).on('input', function() { $(`#${cf.textId}`).val(this.value); });
    $(`#${cf.textId}`).on('change', function() { fv3ShowColor(cf, this.value); });
    // Named by the switch's label too: "Highlight color:" alone fits two rows of a tab
    const labels = [cf.toggleId, cf.colorId].map((id) => $(`label[for="${id}"]`).attr('id', `${id}-label`).attr('id'));
    $(`#${cf.colorId}, #${cf.textId}`).attr('aria-labelledby', labels.join(' '));
});

$('#fv3-apply-defaults').on('click', function() {
    swal({
        title: fv3I18nOr('apply-defaults-confirm-title', 'Apply Defaults?'),
        text: fv3I18nOr('apply-defaults-confirm-text', 'This will update all existing folders to use the current default settings. Per-folder overrides will be replaced.'),
        type: 'warning',
        showCancelButton: true,
        confirmButtonText: fv3I18nOr('apply', 'Apply'),
        cancelButtonText: fv3I18nOr('cancel', 'Cancel'),
        ...swalLoaderOpts
    }, async (confirmed) => {
        if (!confirmed) return;
        // Quiet: its timed toasts would close this dialog's result. A failed save shows its error and stops here
        if (!(await fv3SubmitSettings(true))) return;
        const settings = fv3CollectSettings();
        const defaultMap = { ...fv3DefaultFolderSettings(settings), use_global_defaults: true };
        // One request per type, always both: the server merges the defaults into each folder as it is on disk and keeps the
        // colours of a folder that locks them. This page's copy may be behind a save, or a new folder, from another tab
        const jobs = [['docker', 'Docker folders'], ['vm', 'VM folders']].map(([type, all]) => ({
            url: '/plugins/folder.view3/server/apply_defaults.php',
            data: { type, settings: JSON.stringify(defaultMap) },
            label: fv3I18nOr(`${type}-folders`, all)
        }));
        const failed = await postEach(jobs);
        // the exports on this page read its copy of the folders; a reload that failed is named with the failed requests
        const reloaded = await populateTable();
        const stale = reloaded ? '' : fv3I18nOr('folder-data-load-failed', 'Could not load folder data. Try refreshing the page.');
        if (showBatchErrors(failed, { key: 'defaults-not-applied', text: 'Defaults were not applied to these folders: $1' }, null, stale) || !reloaded) return;
        fv3NextSwal({ title: fv3I18nOr('done', 'Done'), text: fv3I18nOr('defaults-applied', 'Defaults applied to all folders.'), type: 'success', timer: 1500 });
    });
});

const fv3ExportAll = async () => {
    try {
        const resp = await fetch('/plugins/folder.view3/server/export_all.php', { credentials: 'same-origin' });
        const data = await resp.json();
        if (!resp.ok || data.error) {
            // Never save an aborted export as a backup file
            fv3SwalError(data.error || fv3I18nOr('server-returned-status', 'Server returned $1', resp.status), 'SETTINGS', fv3I18nOr('export-failed-title', 'Export Failed'));
            return;
        }
        fv3SaveFile(`fv3-backup-${fv3FileTime().slice(0, 10)}.json`, JSON.stringify(data, null, 2));
        if (data.css_skipped) {
            swal({ title: fv3I18nOr('partial-export', 'Partial Export'), text: data.css_skipped_reason || fv3I18nOr('css-skipped-export', 'Custom CSS files were too large and were excluded. Export them manually via File Manager.'), type: 'warning' });
        }
    } catch (e) {
        fv3SwalError(fv3I18nOr('export-failed', 'Export failed: $1', e.message), 'SETTINGS');
    }
};
window.fv3ExportAll = fv3ExportAll;

const fv3ImportFolderExport = async (content, type) => {
    // Replace the choice modal rather than close it: a swal reopened inside close()'s hide timer is blanked
    fv3NextSwal({ title: fv3I18nOr('importing-folders', 'Importing folders…'), text: '', showConfirmButton: false });
    try {
        await fv3ImportFolderMap(content, type);
    } catch (err) {
        fv3SwalError(fv3I18nOr('import-failed', 'Import failed: $1', fv3FailReason(err)), 'SETTINGS');
    }
};

// Routing only — the server decides what it accepts (lib.foreign_import.php fv3_foreign_detect keys on the same fields)
const fv3IsForeignBundle = (o) => !!o && typeof o === 'object' && !Array.isArray(o)
    && ('schemaVersion' in o || 'rollbackSchemaVersion' in o || 'kind' in o);

const fv3ForeignError = (code) => ({
    'newer-version': () => fv3I18nOr('foreign-error-newer-version', 'This backup was made by a newer FolderView Plus format that this version of FolderView3 cannot read yet.'),
    'no-version': () => fv3I18nOr('foreign-error-no-version', 'This backup has no valid format version.'),
    'unsupported': () => fv3I18nOr('foreign-error-unsupported', 'This kind of backup file is not supported.'),
    'no-type': () => fv3I18nOr('foreign-error-no-type', 'This backup does not say whether it holds Docker or VM folders.'),
    'no-folders': () => fv3I18nOr('foreign-error-no-folders', 'This backup holds no folders.'),
    'no-docker-folders': () => fv3I18nOr('foreign-error-no-docker-folders', 'This backup holds no Docker folders.'),
    'no-vm-folders': () => fv3I18nOr('foreign-error-no-vm-folders', 'This backup holds no VM folders.'),
    'too-many-folders': () => fv3I18nOr('foreign-error-too-many-folders', 'This backup holds too many folders.'),
    'too-large': () => fv3I18nOr('foreign-error-too-large', 'This backup is too large (5 MB max).'),
    'config-unreadable': () => fv3I18nOr('foreign-error-config-unreadable', 'The current folder config could not be read, so nothing was imported.'),
    'write-failed': () => fv3I18nOr('foreign-error-write-failed', 'The folders could not be saved, so nothing was imported.'),
    'write-partial': () => fv3I18nOr('foreign-error-write-partial', 'Some folders could not be saved and could not be undone, so the import may be incomplete. Check the plugin error log for the files left behind.'),
}[code] || (() => fv3I18nOr('foreign-error-unsupported', 'This kind of backup file is not supported.')))();

const fv3ForeignNotesHtml = (notes) => notes.length
    ? `<ul style="text-align:left;margin:4px 0 12px">${notes.map(n => `<li>${escapeHtml(n)}</li>`).join('')}</ul>`
    : '';

const fv3ForeignPreviewHtml = (report) => {
    const lines = [];
    for (const [type, r] of Object.entries(report.types || {})) {
        const notes = [];
        const names = r.folders.map(f => f.name);
        if (!names.length) continue;
        const shown = r.folders.slice(0, 12).map(f => escapeHtml(f.merged?.length
            ? fv3I18nOr('foreign-preview-includes', '$1 (includes $2)', f.name, f.merged.join(', '))
            : f.name)).join('<br>') + (names.length > 12 ? '<br>…' : '');
        const head = type === 'docker'
            ? fv3I18nOr('foreign-preview-docker', '$1 Docker folders will be added:', names.length)
            : fv3I18nOr('foreign-preview-vm', '$1 VM folders will be added:', names.length);
        lines.push(`<p><b>${escapeHtml(head)}</b><br>${shown}</p>`);
        const counts = [
            [r.merged_children, 'foreign-note-merged', '$1 nested folders merged into their top-level folder (their own name, icon and settings are not kept)'],
            [r.broken_parents, 'foreign-note-broken-parents', '$1 folders had a missing, invalid or looping parent and were kept as top-level'],
            [r.renamed, 'foreign-note-renamed', '$1 folders renamed because the name was missing, not usable, or already in use'],
            [r.members_kept_elsewhere, 'foreign-note-members-kept', '$1 containers or VMs already in another folder stay there'],
            [r.dropped_settings, 'foreign-note-settings', '$1 settings left out because FolderView3 does not have them or the value is not valid'],
            [r.dropped_keys, 'foreign-note-fields', '$1 other folder fields left out'],
            [r.dropped_actions, 'foreign-note-actions', '$1 custom actions left out because FolderView3 cannot run them as they are, or the folder has more than FolderView3 keeps'],
            [r.child_actions, 'foreign-note-child-actions', '$1 custom actions from nested folders left out'],
            [r.dropped_icons, 'foreign-note-icons', '$1 icons left out because FolderView3 cannot use them'],
            [r.plus_icons, 'foreign-note-plus-icons', '$1 icons left out because they are FolderView Plus files, which are deleted with it. Choose new icons in the folder editor'],
            [r.dropped_regex, 'foreign-note-regex', '$1 folder regexes left out because FolderView3 cannot use them or their folder was merged into a top-level folder'],
            [r.dropped_members, 'foreign-note-members-dropped', '$1 folder members left out because the folder holds more than FolderView3 keeps'],
            [r.dropped_invalid, 'foreign-note-invalid', '$1 malformed entries in the backup left out'],
        ];
        for (const [n, key, text] of counts) if (n > 0) notes.push(fv3I18nOr(key, text, n));
        lines.push(fv3ForeignNotesHtml(notes));
    }
    const notes = [];
    for (const section of report.skipped_sections || []) {
        if (section === 'prefs') notes.push(fv3I18nOr('foreign-note-prefs', 'Plugin preferences are not imported; only their folder order is used'));
        if (section === 'themes') notes.push(fv3I18nOr('foreign-note-themes', 'Themes are not imported'));
        if (section === 'docker') notes.push(fv3I18nOr('foreign-note-other-docker', 'Docker folders in this file were not imported — use Import Docker Folders or Import Everything'));
        if (section === 'vm') notes.push(fv3I18nOr('foreign-note-other-vm', 'VM folders in this file were not imported — use Import VM Folders or Import Everything'));
    }
    lines.push(fv3ForeignNotesHtml(notes));
    lines.push(`<p>${escapeHtml(fv3I18nOr('foreign-preview-merge', 'Existing folders are kept; nothing is overwritten.'))}</p>`);
    return lines.join('');
};

const fv3PostForeign = async (text, type, action) => {
    const resp = await $.post('/plugins/folder.view3/server/import_foreign.php', { bundle: text, type, action }).promise();
    const result = (typeof resp === 'object' && resp !== null) ? resp : fv3SafeParse(resp, null);
    if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error(fv3I18nOr('invalid-restore-response', 'Invalid restore response'));
    return result;
};

// type is 'docker' | 'vm' from the per-type buttons, '' from Import Everything (every type in the file)
const fv3ImportForeignBundle = async (text, type) => {
    let preview;
    try {
        preview = await fv3PostForeign(text, type, 'preview');
    } catch (err) {
        fv3SwalError(fv3I18nOr('import-failed', 'Import failed: $1', fv3FailReason(err)), 'SETTINGS');
        return;
    }
    if (preview.error) { fv3SwalError(fv3ForeignError(preview.error), 'SETTINGS'); return; }
    swal({
        title: escapeHtml(fv3I18nOr('foreign-preview-title', 'Import FolderView Plus backup?')),
        text: fv3ForeignPreviewHtml(preview.report),
        html: true,
        type: 'info',
        showCancelButton: true,
        confirmButtonText: fv3I18nOr('import', 'Import'),
        cancelButtonText: fv3I18nOr('cancel', 'Cancel'),
        ...swalLoaderOpts
    }, async (confirmed) => {
        if (!confirmed) return;
        let result;
        try {
            result = await fv3PostForeign(text, type, 'apply');
        } catch (err) {
            fv3SwalError(fv3I18nOr('import-failed', 'Import failed: $1', fv3FailReason(err)), 'SETTINGS');
            return;
        }
        if (result.error) { fv3SwalError(fv3ForeignError(result.error), 'SETTINGS'); return; }
        const added = Object.values(result.report.types).reduce((n, r) => n + r.folders.length, 0);
        populateTable();
        fv3NextSwal(fv3ImportedDialog(fv3I18nOr('foreign-imported-title', 'Imported'), fv3I18nOr('foreign-imported', '$1 folders imported.', added), result));
    });
};

$('#fv3-import-all-btn').on('click', () => $('#fv3-import-all').click());
$('#fv3-import-all').on('change', function() {
    const file = this.files[0];
    if (!file) return;
    this.value = '';
    const reader = new FileReader();
    reader.onload = async (e) => {
        try {
            const parsed = JSON.parse(e.target.result);
            if (fv3IsForeignBundle(parsed)) { fv3ImportForeignBundle(e.target.result, ''); return; }
            if (!parsed.fv3_export_version) {
                // folder.view2 exports land here — take them rather than dead-ending the user.
                const count = fv3CountFolderExport(parsed);
                if (!count) { swal({ title: fv3I18nOr('error', 'Error'), text: fv3I18nOr('invalid-backup-file', 'Not a valid FV3 backup file.'), type: 'error' }); return; }
                // The choice can't ride on the confirm/cancel boolean: swal reports ESC and Cancel
                // identically, so a dismissal would silently import as whichever type lost the coin toss.
                swal({
                    title: fv3I18nOr('folder-export-detected', 'Folder export detected'),
                    text: `<p>${escapeHtml(fv3I18nOr('folder-export-detected-text', `This file holds $1 folder${count === 1 ? '' : 's'} — a FolderView2 or per-type export, not a full FV3 backup.`, count))}</p>`
                        + `<p>${escapeHtml(fv3I18nOr('import-as', 'Import as:'))}</p><p>`
                        + `<button class="fv3-choice" style="margin:0 4px" data-fv3-type="docker">${escapeHtml(fv3I18nOr('docker-folders', 'Docker folders'))}</button>`
                        + `<button class="fv3-choice" style="margin:0 4px" data-fv3-type="vm">${escapeHtml(fv3I18nOr('vm-folders', 'VM folders'))}</button></p>`,
                    html: true,
                    showConfirmButton: false,
                    showCancelButton: true,
                    cancelButtonText: fv3I18nOr('cancel', 'Cancel')
                });
                // An inline onclick inside swal's own markup never fires — bind explicitly instead.
                // The buttons exist synchronously once swal() has returned.
                document.querySelectorAll('.sweet-alert button.fv3-choice').forEach(b => {
                    b.addEventListener('click', () => fv3ImportFolderExport(parsed, b.dataset.fv3Type));
                });
                document.querySelector('.sweet-alert button.fv3-choice').focus();
                return;
            }
            const items = [];
            if (parsed.docker && Object.keys(parsed.docker).length) items.push(fv3I18nOr('backup-item-docker', '$1 Docker folders', Object.keys(parsed.docker).length));
            if (parsed.vm && Object.keys(parsed.vm).length) items.push(fv3I18nOr('backup-item-vm', '$1 VM folders', Object.keys(parsed.vm).length));
            if (parsed.settings && Object.keys(parsed.settings).length) items.push(fv3I18nOr('backup-item-settings', 'settings'));
            if (parsed.autostart && Object.keys(parsed.autostart).length) items.push(fv3I18nOr('backup-item-autostart', 'autostart order'));
            if (parsed.css_config && Object.keys(parsed.css_config).length) items.push(fv3I18nOr('backup-item-css-config', 'CSS config'));
            if (parsed.custom_styles && Object.keys(parsed.custom_styles).length) items.push(fv3I18nOr('backup-item-custom-css', '$1 custom CSS files', Object.keys(parsed.custom_styles).length));
            if (parsed.css_skipped) items.push(fv3I18nOr('backup-item-css-skipped', '(custom CSS excluded — too large)'));
            swal({
                title: fv3I18nOr('import-backup-confirm-title', 'Import Backup?'),
                text: fv3I18nOr('import-backup-confirm-text', 'This will overwrite current config with: $1.', items.join(', ')) + (parsed.exported ? '\n' + fv3I18nOr('backup-exported-on', 'Exported: $1', parsed.exported) : ''),
                type: 'warning',
                showCancelButton: true,
                confirmButtonText: fv3I18nOr('import', 'Import'),
                cancelButtonText: fv3I18nOr('cancel', 'Cancel'),
                ...swalLoaderOpts
            }, async (confirmed) => {
                if (!confirmed) return;
                let result;
                try {
                    const resp = await $.post('/plugins/folder.view3/server/import_all.php', { bundle: JSON.stringify(parsed) }).promise();
                    result = (typeof resp === 'object' && resp !== null) ? resp : fv3SafeParse(resp, null);
                    // A reply that isn't a result object is a failed restore, never "0 items restored"
                    if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error(fv3I18nOr('invalid-restore-response', 'Invalid restore response'));
                } catch (err) {
                    console.error('Import Everything error:', err);
                    fv3SwalError(fv3I18nOr('import-failed', 'Import failed: $1', fv3FailReason(err)), 'SETTINGS');
                    return;
                }
                if (result.error) {
                    fv3SwalError(result.error, 'SETTINGS');
                } else {
                    const dialog = fv3ImportedDialog(fv3I18nOr('restored', 'Restored'), fv3I18nOr('items-restored', '$1 items restored.', (result.restored || []).length), result);
                    // A warning waits to be read before the reload; its answer goes to a plain function, as Unraid's swal tells no arrow one of Escape
                    if (dialog.type === 'warning') { fv3NextSwal(dialog, function(ok) { location.reload(); }); } else { fv3NextSwal({ ...dialog, timer: 2000 }); setTimeout(function() { location.reload(); }, 2000); }
                }
            });
        } catch (err) {
            swal({ title: fv3I18nOr('error', 'Error'), text: fv3I18nOr('invalid-json-file', 'Invalid JSON file.'), type: 'error' });
        }
    };
    reader.readAsText(file);
});

// ---- Autostart tab ----
let fv3AsSnapshot = null;
let fv3AsInfo = {};
let fv3AsMembership = null;
// The whole order: the rows under Startup sequence as drawn, and between them the custom sequence's names without a row (switched off or removed)
let fv3AsFull = [];
// fv3AsFull as last read or switched: with the rows back in this order, a moved row was moved back
let fv3AsFullBefore = [];
let fv3AsLoadStarted = false;

const fv3AsFolderOf = (name) => {
    // Server-computed effective membership — explicit > label > regex (issue #61);
    // explicit-only scan is the fallback when that read failed.
    if (fv3AsMembership) {
        return Object.prototype.hasOwnProperty.call(fv3AsMembership, name) ? fv3AsMembership[name] : '';
    }
    for (const folder of Object.values(dockers)) {
        if (Array.isArray(folder.containers) && folder.containers.includes(name)) return folder.name || '';
    }
    return '';
};

const fv3AsRowHtml = (name, wait, enabled) => {
    const folder = fv3AsFolderOf(name);
    const safeName = escapeHtml(name);
    return `<tr class="fv3-as-item" data-name="${safeName}"${enabled ? ' draggable="true"' : ''}>
        <td class="fv3-as-pos">${enabled ? `<input type="number" class="fv3-as-pos-input" min="1" name="fv3-as-pos-${safeName}">` : ''}</td>
        <td class="fv3-as-name"><img ${fv3IconAttrs(fv3AsInfo[name]?.icon, fv3AsInfo[name]?.saved)} class="img" draggable="false">${safeName}</td>
        <td>${folder ? `<span class="fv3-scope-badge">${escapeHtml(folder)}</span>` : ''}</td>
        <td class="fv3-as-toggle-cell"><input type="checkbox" class="fv3-as-toggle fv3-checkbox fv3-toggle" name="fv3-as-autostart-${safeName}"${enabled ? ' checked' : ''}></td>
        <td><input type="number" class="fv3-as-wait" min="0" max="3600" name="fv3-as-wait-${safeName}" value="${Number.isFinite(wait) ? wait : 0}"${enabled ? '' : ' disabled'}></td>
    </tr>`;
};

const fv3AsNameFields = ($rows) => $rows.each(function() {
    for (const [cls, headingId] of [['fv3-as-pos-input', 'fv3-as-heading'], ['fv3-as-toggle', 'fv3-as-th-autostart'], ['fv3-as-wait', 'fv3-as-th-wait']]) {
        const field = this.querySelector(`.${cls}`);
        if (field) fv3NameRowField(field, this.getAttribute('data-name'), headingId);
    }
});

const fv3AsSortTable = (e) => {
    if (!$('#fv3-as-rows .fv3-as-dragging').length) return;
    e.preventDefault();
    const sib = [...$('#fv3-as-rows .fv3-as-item:not(.fv3-as-dragging)')];
    const bound = e.delegateTarget.getBoundingClientRect();
    const near = sib.find(el => e.clientY - bound.top <= el.offsetTop + el.offsetHeight / 2);
    if (near) $(near).before($('.fv3-as-dragging'));
    else $('#fv3-as-rows').append($('.fv3-as-dragging'));
};

// A row switched on goes back to its place, one that has none to the end
const fv3AsPlaceRow = ($tr) => {
    const name = $tr.attr('data-name');
    if (!fv3AsFull.includes(name)) fv3AsFull = [...fv3AsFull, name];
    const at = fv3AsFull.indexOf(name);
    const $next = $('#fv3-as-rows .fv3-as-item').filter((_, tr) => fv3AsFull.indexOf(tr.getAttribute('data-name')) > at).first();
    if ($next.length) $next.before($tr);
    else $('#fv3-as-rows').append($tr);
};

// Must run once after each move of a row, when it is dropped. The names without a row stay where they are: the moved one passes as few
// of them as it can
const fv3AsMoved = (tr) => {
    const name = tr.getAttribute('data-name');
    const rows = $('#fv3-as-rows .fv3-as-item').map((_, row) => row.getAttribute('data-name')).get();
    const drawn = (order) => order.filter(n => rows.includes(n));
    if (drawn(fv3AsFullBefore).every((n, i) => n === rows[i])) { fv3AsFull = fv3AsFullBefore; return; }
    const to = rows.indexOf(name);
    const from = drawn(fv3AsFull).indexOf(name);
    if (to === from) return;
    const full = fv3AsFull.filter(n => n !== name);
    full.splice(to > from ? full.indexOf(rows[to - 1]) + 1 : full.indexOf(rows[to + 1]), 0, name);
    fv3AsFull = full;
};

const fv3AsRenumber = () => {
    $('#fv3-as-rows .fv3-as-item').each(function(i) { $(this).find('.fv3-as-pos-input').val(i + 1); });
};

const fv3AsDrop = (tr) => {
    // Never picked up, or dropped already by a second finger
    if (!tr.classList.contains('fv3-as-dragging')) return;
    tr.classList.remove('fv3-as-dragging');
    fv3AsMoved(tr);
    fv3AsRenumber();
};

// One row at a time: a second finger drops the first one's row where it is
const fv3AsPickUp = (tr) => {
    $('#fv3-as-rows .fv3-as-dragging').not(tr).each((_, other) => fv3AsDrop(other));
    tr.classList.add('fv3-as-dragging');
};

// the sequence is only editable in custom mode — folder/off show a read-only view
const fv3AsApplyModeState = () => {
    const custom = $('#fv3-autostart-mode').val() === 'custom';
    $('#fv3-as-rows .fv3-as-item').attr('draggable', custom ? 'true' : 'false');
    $('#fv3-as-rows .fv3-as-wait').prop('disabled', !custom);
    $('#fv3-as-rows .fv3-as-pos-input').prop('disabled', !custom);
    $('.fv3-as-table .fv3-as-toggle').prop('disabled', !custom);
    $('.fv3-as-table').toggleClass('fv3-as-locked', !custom);
};

const fv3AsBindOnce = () => {
    $('#fv3-autostart-mode').on('change', fv3AsApplyModeState);
    $('.fv3-as-seq-table').on('dragover', fv3AsSortTable).on('dragenter', (e) => { e.preventDefault(); });
    let nativeDrag = false;
    // a child (e.g. the icon img) can natively start a drag even when the row is draggable=false — block it
    $(document).on('dragstart', '#fv3-as-rows .fv3-as-item', function(e) {
        if (this.getAttribute('draggable') !== 'true') { e.preventDefault(); return; }
        nativeDrag = true;
        fv3AsPickUp(this);
    });
    $(document).on('dragend touchend touchcancel', '#fv3-as-rows .fv3-as-item', function(e) {
        // A long press can become a native drag, which cancels the touch: the row is dropped at the dragend
        if (e.type === 'touchcancel' && nativeDrag) return;
        nativeDrag = false;
        fv3AsDrop(this);
    });
    $(document).on('touchstart', '#fv3-as-rows .fv3-as-item[draggable="true"]', function() { fv3AsPickUp(this); });
    $(document).on('touchmove', '#fv3-as-rows .fv3-as-item', function(e) {
        if (!this.classList.contains('fv3-as-dragging')) return;
        e.preventDefault();
        const touch = e.originalEvent.touches[0];
        fv3AsSortTable({ clientY: touch.clientY, preventDefault: () => {}, delegateTarget: this.closest('table') });
    });
    // toggling moves the row between the sequence (its place there) and the not-autostarted section
    $(document).on('change', '.fv3-as-table .fv3-as-toggle', function() {
        const $tr = $(this).closest('tr');
        const on = this.checked;
        const focused = this === document.activeElement;
        const byKeyboard = CSS.supports('selector(:focus-visible)') && this.matches(':focus-visible');
        const $wait = $tr.find('.fv3-as-wait').prop('disabled', !on);
        if (on) {
            $tr.attr('draggable', 'true');
            $tr.find('.fv3-as-pos').html('<input type="number" class="fv3-as-pos-input" min="1" name="fv3-as-pos-' + $tr.attr('data-name') + '">');
            $wait.val($wait.data('was') ?? $wait.val());
            fv3AsPlaceRow($tr);
        } else {
            $tr.removeAttr('draggable');
            // One that had no place when the tab was read has none again
            const name = $tr.attr('data-name');
            if (!fv3AsSnapshot.sequence.includes(name)) fv3AsFull = fv3AsFull.filter(n => n !== name);
            $wait.data('was', $wait.val()).val(0);
            $tr.find('.fv3-as-pos').empty();
            $('#fv3-as-off-rows').append($tr);
        }
        fv3AsFullBefore = fv3AsFull;
        // Moving the row dropped the focus. The page follows it for the keyboard only: a mouse user's stays where it is
        if (focused) this.focus({ preventScroll: !byKeyboard });
        fv3AsNameFields($tr);
        fv3AsRenumber();
    });
    // type-to-jump: committing a number in the # column moves the row to that position
    $(document).on('change', '#fv3-as-rows .fv3-as-pos-input', function() {
        const $rows = $('#fv3-as-rows .fv3-as-item');
        const $tr = $(this).closest('tr');
        let pos = parseInt(this.value, 10);
        if (!Number.isFinite(pos)) { fv3AsRenumber(); return; }
        pos = Math.max(1, Math.min($rows.length, pos));
        const target = pos - 1;
        if (target === $rows.index($tr)) { fv3AsRenumber(); return; }
        const $others = $rows.not($tr);
        if (target >= $others.length) $('#fv3-as-rows').append($tr);
        else $others.eq(target).before($tr);
        fv3AsMoved($tr[0]);
        fv3AsRenumber();
    });
    $(document).on('keydown', '#fv3-as-rows .fv3-as-pos-input', function(e) {
        if (e.key === 'Enter') { e.preventDefault(); this.blur(); }
    });
};

// Unraid's own page loader (webGui DefaultPageLayout): the animated logo after 0.5 s; returns the stop function
const fv3AsShowLoading = () => {
    if ($('#fv3-as-rows').children().length) return () => {};
    const $row = $('<tr class="fv3-as-loading"><td></td><td colspan="4"><div class="spinner"></div></td></tr>');
    $('#fv3-as-rows').append($row);
    const timer = setTimeout(() => {
        $row.find('.spinner').html(typeof unraid_logo === 'string' ? unraid_logo : '<i class="fa fa-spinner fa-spin"></i>');
    }, 500);
    return () => { clearTimeout(timer); $row.remove(); };
};

// keepEdits: a refresh on coming back to the tab, which gives way to what the user changed while it was read
const fv3LoadAutostart = async (keepEdits = false) => {
    const stopLoading = fv3AsShowLoading();
    try {
        const [as, info, memb] = (await Promise.all([
            $.get('/plugins/folder.view3/server/read_autostart.php').promise(),
            $.get('/plugins/folder.view3/server/read_info.php?type=docker').promise(),
            // badge enrichment only — a failed membership read must not break the tab
            $.get('/plugins/folder.view3/server/read_membership.php?type=docker').promise().catch(() => null)
        ])).map(r => fv3SafeParse(r, {}));
        if (keepEdits && fv3IsAutostartDirty()) return;
        fv3AsMembership = memb && typeof memb.membership === 'object' && memb.membership !== null ? memb.membership : null;
        fv3AsInfo = {};
        for (const [name, ct] of Object.entries(info)) {
            // only dockerman-managed containers participate in Unraid autostart
            if (ct && ct.info && ct.info.State && ct.info.State.manager && ct.info.State.manager !== 'dockerman') continue;
            fv3AsInfo[name] = { icon: ct?.info?.Config?.Labels?.['net.unraid.docker.icon'], saved: ct?.info?.SavedIcon };
        }
        const fileEntries = as.autostart || [];
        const enabledNames = fileEntries.map(e => e.name);
        const waits = {};
        fileEntries.forEach(e => { waits[e.name] = e.wait || 0; });
        // custom mode displays the saved sequence; other modes show the true live-file order
        const seq = (as.mode === 'custom') ? (as.sequence || []) : [];
        fv3AsFull = seq.concat(enabledNames.filter(n => !seq.includes(n)));
        fv3AsFullBefore = fv3AsFull;
        const ordered = fv3AsFull.filter(n => enabledNames.includes(n));
        const disabled = Object.keys(fv3AsInfo).filter(n => !enabledNames.includes(n))
            .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
        $('#fv3-autostart-mode').val(as.mode || 'folder');
        $('#fv3-as-rows').html(ordered.map(n => fv3AsRowHtml(n, waits[n] || 0, true)).join(''));
        $('#fv3-as-off-rows').html(disabled.map(n => fv3AsRowHtml(n, 0, false)).join(''));
        fv3DrawSwitches();
        fv3AsNameFields($('.fv3-as-table .fv3-as-item'));
        fv3AsRenumber();
        fv3AsApplyModeState();
        const toggles = {};
        ordered.forEach(n => { toggles[n] = true; });
        disabled.forEach(n => { toggles[n] = false; });
        fv3AsSnapshot = { mode: as.mode || 'folder', sequence: fv3AsFull, waits: { ...waits }, toggles };
    } catch (e) {
        console.error('[FV3] Failed to load autostart tab:', e);
        fv3SwalError(fv3I18nOr('autostart-load-failed', 'Failed to load autostart data.'), 'SETTINGS');
    } finally {
        stopLoading();
    }
};

const fv3AsCollect = () => {
    const waits = {};
    const toggles = {};
    $('.fv3-as-table .fv3-as-item').each(function() {
        const name = this.getAttribute('data-name');
        toggles[name] = $(this).find('.fv3-as-toggle').is(':checked');
        const w = parseInt($(this).find('.fv3-as-wait').val(), 10);
        waits[name] = Number.isFinite(w) && w > 0 ? w : 0;
    });
    return { mode: $('#fv3-autostart-mode').val(), sequence: fv3AsFull, waits, toggles };
};

const fv3IsAutostartDirty = () => {
    if (!fv3AsSnapshot) return false;
    const cur = fv3AsCollect();
    if (cur.mode !== fv3AsSnapshot.mode) return true;
    if (cur.sequence.join('\n') !== fv3AsSnapshot.sequence.join('\n')) return true;
    for (const [name, on] of Object.entries(cur.toggles)) {
        if ((fv3AsSnapshot.toggles[name] || false) !== on) return true;
    }
    for (const [name, w] of Object.entries(cur.waits)) {
        if ((fv3AsSnapshot.waits[name] || 0) !== w) return true;
    }
    return false;
};

const fv3CancelAutostart = () => { if (fv3AsSnapshot) fv3LoadAutostart(); };

const fv3AsFileWaits = (lines) => {
    const waits = {};
    lines.forEach(e => { waits[e.name] = e.wait || 0; });
    return waits;
};

// Waits the user edited, a cleared one as 0; the rest stay as the live file has them
const fv3AsChangedWaits = (cur, snapshot) => {
    const waits = {};
    for (const [name, wait] of Object.entries(cur.waits)) {
        const before = Object.prototype.hasOwnProperty.call(snapshot.waits, name) ? snapshot.waits[name] : 0;
        if (wait !== before) waits[name] = wait;
    }
    return waits;
};

// Each name's wanted state: the user's toggle where they changed it (touched), the live file's otherwise.
// A line already in the file keeps its wait unless the user edited it (another tab may have just set it)
const fv3AsWant = (cur, snapshot, lines) => {
    const inFile = fv3AsFileWaits(lines);
    const edited = fv3AsChangedWaits(cur, snapshot);
    const want = {};
    for (const [name, on] of Object.entries(cur.toggles)) {
        const has = Object.prototype.hasOwnProperty.call(inFile, name);
        const fileWait = has && !Object.prototype.hasOwnProperty.call(edited, name);
        want[name] = (snapshot.toggles[name] || false) === on
            ? { on: has, wait: has ? inFile[name] : 0, touched: false }
            : { on, wait: fileWait ? inFile[name] : (cur.waits[name] || 0), touched: true };
    }
    for (const [name, wait] of Object.entries(inFile)) {
        if (!Object.prototype.hasOwnProperty.call(want, name)) want[name] = { on: true, wait, touched: false };
    }
    return want;
};

// UpdateConfig.php calls that bring the file to the wanted state: Unraid removes by the exact "name wait" line, appends on add.
// An untouched name is only put back (an API write dropped it), never removed: another tab may have just enabled it
const fv3AsUpdateConfigCalls = (want, lines) => {
    const inFile = fv3AsFileWaits(lines);
    const calls = [];
    for (const [name, w] of Object.entries(want)) {
        const has = Object.prototype.hasOwnProperty.call(inFile, name);
        if (w.on === has || (!w.touched && !w.on)) continue;
        calls.push({ name, on: w.on, wait: w.on ? (w.wait > 0 ? w.wait : '') : (inFile[name] > 0 ? inFile[name] : '') });
    }
    return calls;
};

// updateAutostartConfiguration entries in file order, then newly enabled names; null when the container list is empty
// or a wanted name has no API id, because the mutation drops such lines without an error
const fv3AsApiEntries = (want, lines, containers) => {
    if (!Array.isArray(containers) || !containers.length) return null;
    const ids = {};
    containers.forEach(c => {
        // the name the API writes: the first one, leading slash dropped (its getDockerContainerPrimaryName)
        const name = c && Array.isArray(c.names) && typeof c.names[0] === 'string' ? c.names[0].replace(/^\//, '') : '';
        if (name && typeof c.id === 'string' && !Object.prototype.hasOwnProperty.call(ids, name)) ids[name] = c.id;
    });
    const entries = [];
    for (const name of new Set([...lines.map(e => e.name), ...Object.keys(want)])) {
        const w = Object.prototype.hasOwnProperty.call(want, name) ? want[name] : null;
        if (!w) return null;
        if (!w.on) continue;
        if (!Object.prototype.hasOwnProperty.call(ids, name)) return null;
        entries.push({ id: ids[name], autoStart: true, wait: w.wait > 0 ? w.wait : 0 });
    }
    return entries;
};

// true once the mutation was sent, even if it then failed: the file may have changed. Failures are only logged;
// the UpdateConfig.php calls that follow repair a skipped or failed write
const fv3AsApiSave = async (want, lines) => {
    let sent = false;
    try {
        const data = await fv3GraphQL('{ docker { containers { id names } } }');
        const entries = fv3AsApiEntries(want, lines, data && data.docker && data.docker.containers);
        if (!entries) return false;
        sent = true;
        await fv3GraphQL('mutation($entries: [DockerAutostartEntryInput!]!) { docker { updateAutostartConfiguration(entries: $entries) } }', { entries: entries });
    } catch (e) {
        fv3DebugWarn('API', 'Autostart save through GraphQL failed, using UpdateConfig.php:', e.message);
    }
    return sent;
};

// One save at a time: the second click's removals would name lines that the first already took out, and Unraid's
// UpdateConfig.php answers that by dropping the file's first line
let fv3AsSaving = false;
const fv3SubmitAutostart = async () => {
    if (!fv3AsSnapshot || fv3AsSaving) return;
    const cur = fv3AsCollect();
    fv3AsSaving = true;
    try {
        // fresh file state, not the load-time snapshot: Unraid removes by exact "name wait" line match
        // (mismatch corrupts entry 0) and duplicates on re-add — a concurrent docker-page edit must not trip either
        const readLive = async () => {
            const live = fv3SafeParse(await $.get('/plugins/folder.view3/server/read_autostart.php').promise(), null);
            // an unreadable answer is not an empty file: the calls below would skip every removal
            if (!live || !Array.isArray(live.autostart)) throw new Error('read_autostart.php returned no autostart list');
            return live;
        };
        let live = await readLive();
        const want = fv3AsWant(cur, fv3AsSnapshot, live.autostart);
        // one whole-file write through the API where it writes this same file. Not in Off mode: Unraid's own handler
        // re-sorts by the Docker page order, which only Off mode keeps (the other modes re-sort below)
        const useApi = cur.mode !== 'off' && live.apiFile && fv3AsUpdateConfigCalls(want, live.autostart).length > 0;
        if (useApi && await fv3AsApiSave(want, live.autostart)) live = await readLive();
        // remaining on/off changes go through Unraid's own handler; the batch below re-asserts order after its re-sort
        for (const call of fv3AsUpdateConfigCalls(want, live.autostart)) {
            await $.post('/plugins/dynamix.docker.manager/include/UpdateConfig.php', {
                action: 'autostart', container: call.name, wait: call.wait, auto: call.on ? 'true' : 'false',
                csrf_token: typeof csrf_token !== 'undefined' ? csrf_token : ''
            }).promise();
        }
        const saved = fv3SafeParse(await $.ajax({
            url: '/plugins/folder.view3/server/update_autostart.php',
            method: 'POST',
            data: { mode: cur.mode, sequence: JSON.stringify(cur.sequence), waits: JSON.stringify(fv3AsChangedWaits(cur, fv3AsSnapshot)) }
        }).promise(), null);
        // the dialog below reads `warning`, so an answer that is not a JSON object (a login page, say) is not a save
        if (!saved || typeof saved !== 'object') throw new Error('update_autostart.php returned no JSON answer');
        await fv3LoadAutostart();
        // `warning`: the mode and sequence were saved, but a wait edit or the start order could not be applied
        fv3NextSwal(saved.warning
            ? { title: fv3I18nOr('warning', 'Warning'), text: fv3I18nOr('autostart-partly-applied', 'Saved, but not everything could be applied: $1', saved.warning), type: 'warning' }
            : { title: fv3I18nOr('saved', 'Saved'), text: fv3I18nOr('autostart-saved', 'Start order saved and applied.'), type: 'success', timer: 1800 });
    } catch (e) {
        var msg = fv3FailReason(e);
        console.error('[FV3] Failed to save autostart:', msg);
        fv3SwalError(fv3I18nOr('autostart-save-failed', 'Failed to save start order: $1', msg), 'SETTINGS');
    } finally {
        fv3AsSaving = false;
    }
};

// Page-level tab switching
const fv3IsSettingsDirty = () => !!fv3LoadedSettings && Object.keys(fv3ChangedSettings()).length > 0;

const fv3ConfirmDiscard = (onDiscard) => swal({
    title: fv3I18nOr('unsaved-changes', 'Unsaved Changes'),
    text: fv3I18nOr('unsaved-changes-text', 'You have unsaved changes. Discard them?'),
    type: 'warning',
    showCancelButton: true,
    confirmButtonText: fv3I18nOr('discard', 'Discard'),
    cancelButtonText: fv3I18nOr('stay', 'Stay')
}, (confirmed) => { if (confirmed === true) onDiscard(); });

window.fv3SwitchTab = (function() {
    var tabs = document.querySelectorAll('.fv3-page-tab');
    var panels = document.querySelectorAll('.fv3-page-panel');
    var currentTab = '';

    function switchTab(tabName, force) {
        if (!force && currentTab && currentTab !== tabName && currentTab !== 'backup') {
            var isDirty = false;
            if (currentTab === 'dashboard' || currentTab === 'defaults') {
                isDirty = fv3IsSettingsDirty();
            } else if (currentTab === 'autostart') {
                isDirty = fv3IsAutostartDirty();
            } else if (currentTab === 'css' && window.fv3IsCssDirty) {
                isDirty = window.fv3IsCssDirty();
            }
            if (isDirty) {
                var fromTab = currentTab;
                fv3ConfirmDiscard(function() {
                    if (fromTab === 'dashboard' || fromTab === 'defaults') {
                        fv3CancelSettings();
                    } else if (fromTab === 'autostart') {
                        fv3CancelAutostart();
                    } else if (fromTab === 'css' && window.fv3ResetCssDirty) {
                        window.fv3ResetCssDirty();
                    }
                    switchTab(tabName, true);
                });
                return;
            }
        }
        currentTab = tabName;
        tabs.forEach(function(t) {
            t.classList.toggle('fv3-page-tab-active', t.getAttribute('data-tab') === tabName);
        });
        panels.forEach(function(p) {
            p.style.display = p.id === 'fv3-panel-' + tabName ? '' : 'none';
        });
        if (tabName === 'autostart') {
            if (!fv3AsLoadStarted) {
                fv3AsLoadStarted = true;
                fv3AsBindOnce();
                fv3LoadAutostart();
            } else if (!fv3IsAutostartDirty()) {
                // re-entering refreshes from the live file so docker-page edits always show
                fv3LoadAutostart(true);
            }
        }
    }

    tabs.forEach(function(t) {
        t.addEventListener('click', function() { switchTab(this.getAttribute('data-tab')); });
    });

    return switchTab;
})();

loadDashboardSettings();
fv3SwitchTab('backup');

// Intercept Unraid's SPA navigation to warn about unsaved changes
if (typeof initab === 'function') {
    const _origInitab = initab;
    window.initab = function(url) {
        const cssDirty = window.fv3IsCssDirty && window.fv3IsCssDirty();
        const settingsDirty = typeof fv3IsSettingsDirty === 'function' && fv3IsSettingsDirty();
        const autostartDirty = typeof fv3IsAutostartDirty === 'function' && fv3IsAutostartDirty();
        if (cssDirty || settingsDirty || autostartDirty) {
            fv3ConfirmDiscard(() => _origInitab(url));
            return false;
        }
        return _origInitab(url);
    };
}

// Unraid top-nav links keep their href even when onclick returns false, so catch the click in the
// capture phase and navigate manually after the dirty-check.
document.addEventListener('click', function(e) {
    const a = e.target.closest && e.target.closest('a[onclick*="initab"]');
    if (!a) return;
    const cssDirty = window.fv3IsCssDirty && window.fv3IsCssDirty();
    const settingsDirty = typeof fv3IsSettingsDirty === 'function' && fv3IsSettingsDirty();
    const autostartDirty = typeof fv3IsAutostartDirty === 'function' && fv3IsAutostartDirty();
    if (!(cssDirty || settingsDirty || autostartDirty)) return;
    e.preventDefault();
    e.stopPropagation();
    const href = a.getAttribute('href') || '';
    fv3ConfirmDiscard(() => { if (href) window.location.href = href; });
}, true);