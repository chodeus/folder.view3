// Global variables
let globalFolders = {};
const folderRegex = /^folder-/;
let folderDebugMode = !!window.FV3_DEBUG;
window.fv3DebugSource = 'DASHBOARD';
let dockerDashboardLayout = 'classic';
let vmDashboardLayout = 'classic';
let fv3DockerCollapseToggle = false;
let fv3VmCollapseToggle = false;
let fv3DockerGreyscale = false;
let fv3VmGreyscale = false;
let fv3DockerShowLabel = false;
let fv3VmShowLabel = false;
let fv3AnimationEnabled = false;
let fv3DashboardUpdateContainer = false;
let fv3DashboardUpdateFolder = false;
// Per tile: false from the start of a draw to its panel pass or failure, so opened folders get full-width panels after it
const fv3LayoutReady = { docker: false, vm: false };
// Opened folders in this tile get full-width panels at once: the tile is full-width and not mid-draw
const fv3PanelsNow = (type) => (type === 'docker' ? dockerDashboardLayout : vmDashboardLayout) === 'fullwidth' && fv3LayoutReady[type];
// Draws started per tile: a draw's panel pass stands down once a newer draw has started
const fv3TileDraws = { docker: 0, vm: 0 };
let dashboardContext = 0;
let dashboardContextTrigger = 0;
let dashboardContextGraph = 1;
let dashboardContextGraphTime = 60;
let dashboardStatsInitialized = false;
let folderReq = {
    docker: [],
    vm: []
};
const fv3Folders = { docker: fv3FolderData(), vm: fv3FolderData() };

// Builds all docker and vm folders on the dashboard
const createFolders = async (types = ['docker', 'vm']) => {
    await fv3LoadFolderDefaults();
    // Every wait comes before the first change to the page: a list that lands meanwhile is drawn whole, never in part.
    // Awaiting a promise that has settled resumes before any request can land
    const want = (type) => types.includes(type) && $(`tbody#${type}_view`).length > 0;
    const answers = {
        docker: want('docker') ? fv3Folders.docker.answers() : null,
        vm: want('vm') ? fv3Folders.vm.answers() : null,
    };
    // Debug mode: each present tile's extra reads, apart, so one that fails costs only its own tile
    const debugFor = (type) => (window.FV3_DEBUG && answers[type] ? Promise.all([$.get('/plugins/folder.view3/server/version.php').promise(),
        $.get(`/plugins/folder.view3/server/read_unraid_order.php?type=${type}`).promise(), fv3CollectCssDebug()]) : null);
    const debug = { docker: debugFor('docker'), vm: debugFor('vm') };
    await Promise.allSettled([answers.docker, answers.vm, debug.docker, debug.vm]);
    // DOCKER

    if (answers.docker) { try {

        let prom = await answers.docker;
        let folders = fv3SafeParseWithRecovery(prom[0], 'docker-folders', {});
        const unraidOrder = fv3SafeParse(prom[1], []);
        const containersInfo = fv3SafeParse(prom[2], {});
        let order = Object.values(fv3SafeParse(prom[3], {}));

        // Must run before the render loop — every update surface reads ct.info.State.Updated
        fv3ApplyUpdateStatuses(containersInfo, prom[4]);

        fv3ResolveRenamedContainers(folders, containersInfo, 'docker');
        Object.values(folders).forEach(f => fv3ApplyDefaults(f));

        let newOnes = fv3PlaceSavedFolders(order, unraidOrder, folders, folderRegex);

        if(window.FV3_DEBUG) {
            const [version, originalOrder, cssDebug] = await debug.docker;
            window.fv3DebugPayloads['DASHBOARD-DOCKER'] = JSON.stringify({
                version: version.trim(),
                folders, unraidOrder,
                originalOrder: fv3SafeParse(originalOrder, []),
                newOnes, order, containersInfo: fv3SanitizeContainersInfo(containersInfo),
                cssDebug
            });
            fv3Debug('dashboard', 'Debug payload stored for DASHBOARD-DOCKER; click the FV3 Debug pill to download. Docker Order:', [...order]);
        }
    
        let foldersDone = {};

        folderEvents.dispatchEvent(new CustomEvent('docker-pre-folders-creation', {detail: {
            folders: folders,
            order: order,
            containersInfo: containersInfo
        }}));

        // Explicit members/label claims of ANY folder beat regex elsewhere (#46); explicit beats label (#55).
        // Must stay AFTER the pre-folders-creation dispatch — extensions may edit memberships there.
        const fv3FolderNames = new Set(Object.values(folders).map(f => f.name));
        const fv3ExplicitMembers = Object.values(folders).flatMap(f => Array.isArray(f.containers) ? f.containers : []);
        const fv3AssignedElsewhere = fv3ExplicitMembers
            .concat(Object.keys(containersInfo).filter(n => { const l = containersInfo[n]?.Labels?.['folder.view3']; return l && fv3FolderNames.has(l); }));
        Object.values(folders).forEach(f => { f.fv3AssignedElsewhere = fv3AssignedElsewhere; f.fv3ExplicitMembers = fv3ExplicitMembers; });

        for (let key = 0; key < order.length; key++) {
            const container = order[key];
            if (container && folderRegex.test(container)) {
                let id = container.replace(folderRegex, '');
                if (folders[id]) {
                    try {
                        key -= createFolderDocker(folders[id], id, key, order, containersInfo, Object.keys(foldersDone));
                        key -= newOnes.length;
                        foldersDone[id] = folders[id];
                    } catch (e) {
                        console.error(`[FV3] Dashboard: docker folder "${folders[id].name}" failed to render:`, e);
                        fv3ShowBanner(fv3I18nOr('folder-render-failed', 'FolderView3: folder "$1" failed to render — check its regex/settings (browser console has details).', folders[id].name), 'error');
                    }
                    delete folders[id];
                }
            }
        }
    
        for (const [id, value] of Object.entries(folders)) {
            order.unshift(`folder-${id}`);
            try {
                createFolderDocker(value, id, 0, order, containersInfo, Object.keys(foldersDone));
                foldersDone[id] = folders[id];
            } catch (e) {
                console.error(`[FV3] Dashboard: docker folder "${value.name}" failed to render:`, e);
                fv3ShowBanner(fv3I18nOr('folder-render-failed', 'FolderView3: folder "$1" failed to render — check its regex/settings (browser console has details).', value.name), 'error');
            }
            delete folders[id];
        }

        if ($('input#apps').is(':checked')) {
            $('tbody#docker_view > tr.updated > td > div > span.outer.stopped').css('display', 'none');
        }
        fv3UpdateHidden();

        
    
        for (const [id, value] of Object.entries(foldersDone)) {
            if ((globalFolders.docker && globalFolders.docker[id] && globalFolders.docker[id].status.expanded) || value.settings.expand_dashboard) {
                value.status.expanded = true;
                expandFolderDocker(id);
            }
        }

        fv3InjectCollapseToggles();
        fv3UpdateGreyscale();
        fv3UpdateInsetBorders();
        fv3AutoWidthTiles();
        document.querySelectorAll('.fv3-layout-inset .folder-showcase, .fv3-layout-embossed .folder-showcase').forEach(el => fv3ShowcaseObserver.observe(el));
        $('tbody#docker_view > tr.updated > td').children('span.outer').not('.folder-docker').not('.folder-element-docker').addClass('fv3-standalone');

        folderEvents.dispatchEvent(new CustomEvent('docker-post-folders-creation', {detail: {
            folders: folders,
            order: order,
            containersInfo: containersInfo
        }}));

        globalFolders.docker = foldersDone;

        fv3SyncOrganizer(globalFolders.docker || {});

    // Isolate the Docker half so a failure here can't abort the VM render below (issue #47)
    } catch (e) {
        console.error('[FV3] Dashboard: Docker folder rendering failed:', e);
        // Reveal the anti-FOUC-hidden native list — only FV3 grouping failed
        document.documentElement.classList.add('fv3-docker-ready');
        if (!e?.fv3Bannered) fv3ShowBanner(fv3I18nOr('docker-render-failed', 'FolderView3: Docker folder rendering failed — see the browser console for details.'), 'error');
    } }


    // VMS

    if (answers.vm) { try {

        const prom = await answers.vm;
        let folders = fv3SafeParseWithRecovery(prom[0], 'vm-folders', {});
        const unraidOrder = Object.values(fv3SafeParse(prom[1], {}));
        const vmInfo = fv3SafeParse(prom[2], {});
        let order = Object.values(fv3SafeParse(prom[3], {}));

        fv3ResolveRenamedContainers(folders, vmInfo, 'vm');
        Object.values(folders).forEach(f => fv3ApplyDefaults(f));

        // Explicit members of ANY folder beat regex matches elsewhere (issue #46)
        const fv3AssignedElsewhere = Object.values(folders).flatMap(f => Array.isArray(f.containers) ? f.containers : []);
        Object.values(folders).forEach(f => { f.fv3AssignedElsewhere = fv3AssignedElsewhere; });

        let newOnes = fv3PlaceSavedFolders(order, unraidOrder, folders, folderRegex);

        if(window.FV3_DEBUG) {
            const [version, originalOrder, cssDebug] = await debug.vm;
            window.fv3DebugPayloads['DASHBOARD-VM'] = JSON.stringify({
                version: version.trim(),
                folders, unraidOrder,
                originalOrder: fv3SafeParse(originalOrder, []),
                newOnes, order, vmInfo,
                cssDebug
            });
            fv3Debug('dashboard', 'Debug payload stored for DASHBOARD-VM; click the FV3 Debug pill to download. VM Order:', [...order]);
        }
    
        let foldersDone = {};

        folderEvents.dispatchEvent(new CustomEvent('vm-pre-folders-creation', {detail: {
            folders: folders,
            order: order,
            vmInfo: vmInfo
        }}));

        for (let key = 0; key < order.length; key++) {
            const container = order[key];
            if (container && folderRegex.test(container)) {
                let id = container.replace(folderRegex, '');
                if (folders[id]) {
                    try {
                        key -= createFolderVM(folders[id], id, key, order, vmInfo, Object.keys(foldersDone));
                        key -= newOnes.length;
                        foldersDone[id] = folders[id];
                    } catch (e) {
                        console.error(`[FV3] Dashboard: VM folder "${folders[id].name}" failed to render:`, e);
                        fv3ShowBanner(fv3I18nOr('folder-render-failed', 'FolderView3: folder "$1" failed to render — check its regex/settings (browser console has details).', folders[id].name), 'error');
                    }
                    delete folders[id];
                }
            }
        }
    
        for (const [id, value] of Object.entries(folders)) {
            order.unshift(`folder-${id}`);
            try {
                createFolderVM(value, id, 0, order, vmInfo, Object.keys(foldersDone));
                foldersDone[id] = folders[id];
            } catch (e) {
                console.error(`[FV3] Dashboard: VM folder "${value.name}" failed to render:`, e);
                fv3ShowBanner(fv3I18nOr('folder-render-failed', 'FolderView3: folder "$1" failed to render — check its regex/settings (browser console has details).', value.name), 'error');
            }
            delete folders[id];
        }

        if ($('input#vms').is(':checked')) {
            $('tbody#vm_view > tr.updated > td > div > span.outer.stopped').css('display', 'none');
        }
        fv3UpdateHidden();

        for (const [id, value] of Object.entries(foldersDone)) {
            if ((globalFolders.vms && globalFolders.vms[id] && globalFolders.vms[id].status.expanded) || value.settings.expand_dashboard) {
                value.status.expanded = true;
                expandFolderVM(id);
            }
        }

        fv3InjectCollapseToggles();
        fv3UpdateGreyscale();
        fv3UpdateInsetBorders();
        fv3AutoWidthTiles();
        document.querySelectorAll('.fv3-layout-inset .folder-showcase, .fv3-layout-embossed .folder-showcase').forEach(el => fv3ShowcaseObserver.observe(el));
        $('tbody#vm_view > tr.updated > td').children('span.outer').not('.folder-vm').not('.folder-element-vm').addClass('fv3-standalone');

        folderEvents.dispatchEvent(new CustomEvent('vm-post-folders-creation', {detail: {
            folders: folders,
            order: order,
            vmInfo: vmInfo
        }}));

        globalFolders.vms = foldersDone;
    } catch (e) {
        console.error('[FV3] Dashboard: VM folder rendering failed:', e);
        document.documentElement.classList.add('fv3-vm-ready');
        if (!e?.fv3Bannered) fv3ShowBanner(fv3I18nOr('vm-render-failed', 'FolderView3: VM folder rendering failed — see the browser console for details.'), 'error');
    } }

    folderDebugMode  = false;
};

// Builds one docker folder at position; returns count of elements removed before it
const createFolderDocker = (folder, id, position, order, containersInfo, foldersDone) => {

    folderEvents.dispatchEvent(new CustomEvent('docker-pre-folder-creation', {detail: {
        folder: folder,
        id: id,
        position: position,
        order: order,
        containersInfo: containersInfo,
        foldersDone: foldersDone
    }}));

    let upToDate = true;
    let started = 0;
    let paused = 0;
    let autostart = 0;
    let autostartStarted = 0;
    let managed = 0;
    let managerTypes = new Set();
    let remBefore = 0;

    if (!Array.isArray(folder.containers)) { folder.containers = []; }
    if (folder.regex && typeof folder.regex === 'string' && folder.regex.trim() !== "") {
        try {
            const matches = fv3FolderMatcher(folder);
            // Match live container names only — 'order' also holds folder-<id> placeholders (issue #47)
            folder.containers = folder.containers.concat(order.filter(el => containersInfo[el] && matches(el, fv3MatchFacts(containersInfo[el])) && !folder.containers.includes(el) && !(folder.fv3AssignedElsewhere || []).includes(el)));
        } catch (e) { console.error('[FV3] Invalid regex:', folder.regex, e); }
    }

    // Skip containers explicitly assigned to any folder — explicit beats label (issue #55)
    folder.containers = folder.containers.concat(order.filter(el => containersInfo[el]?.Labels?.['folder.view3'] === folder.name && !folder.containers.includes(el) && !(folder.fv3ExplicitMembers || []).includes(el)));

    const fld = `<div class="folder-showcase-outer-${escapeHtml(id)} folder-showcase-outer"><span class="outer solid apps stopped folder-docker"><span id="folder-id-${escapeHtml(id)}" onclick='addDockerFolderContext(${fv3JsArg(id)})' class="hand docker folder-hand-docker fv3-folder-hand fv3-folder-hand-docker"><img src="${escapeHtml(folder.icon || '/plugins/dynamix.docker.manager/images/question.png')}" class="img folder-img-docker fv3-folder-icon fv3-folder-icon-docker" onerror="this.onerror=null;this.src='/plugins/dynamix.docker.manager/images/question.png';"></span><span class="inner folder-inner-docker fv3-folder-inner fv3-folder-inner-docker"><span class="folder-appname-docker fv3-folder-appname fv3-folder-appname-docker" title="${escapeHtml(folder.name)}">${escapeHtml(folder.name)}</span><br><i class="fa fa-square stopped red-text folder-load-status-docker fv3-folder-status-icon fv3-folder-status-icon-docker"></i><span class="state folder-state-docker fv3-folder-state fv3-folder-state-docker">${$.i18n('stopped')}</span></span><div class="folder-storage fv3-folder-storage"></div></span><div class="folder-showcase-${escapeHtml(id)} folder-showcase fv3-folder-showcase" data-folder-name="${escapeHtml(folder.name)}"></div></div>`;

    const $tile = $('tbody#docker_view > tr.updated > td');
    fv3PlaceFolder($tile, $tile.children(), position, $(fld));

    let newFolder = {};

    foldersDone = foldersDone.map(e => 'folder-'+e);

    const cutomOrder = order.filter((e) => {
        return e && (foldersDone.includes(e) || !(folderRegex.test(e) && e !== `folder-${id}`));
    });

    for (const container of folder.containers) {
        const index = cutomOrder.indexOf(container);
        const offsetIndex = order.indexOf(container);

        folderEvents.dispatchEvent(new CustomEvent('docker-pre-folder-preview', {detail: {
            folder: folder,
            id: id,
            position: position,
            order: order,
            containersInfo: containersInfo,
            foldersDone: foldersDone,
            container: container,
            ct: containersInfo[container],
            index: index,
            offsetIndex: offsetIndex
        }}));

        if (index > -1) {
            const ct = containersInfo[container];
            if (!ct) { continue; }

            if(offsetIndex < position) {
                remBefore += 1;
            }

            cutomOrder.splice(index, 1);
            order.splice(offsetIndex, 1);

            const element = $(`tbody#docker_view span#folder-id-${id}`).siblings('div.folder-storage');
            const $containerEl = $('tbody#docker_view > tr.updated > td').children('span.outer').not('.folder-docker').filter(function() {
                const innerText = $(this).find('span.inner').contents().first().text().trim();
                return innerText === container;
            }).first();
            $containerEl.find('span.inner').addClass('fv3-child-appname');
            $containerEl.find('.fv3-name > span').first().addClass('fv3-child-appname-text');
            element.append($containerEl.addClass(`folder-${id}-element`).addClass(`folder-element-docker`).addClass(`${!(ct.info.State.Autostart === false) ? 'autostart' : ''}`));


            newFolder[container] = {};
            newFolder[container].id = ct.shortId;
            newFolder[container].fullId = ct.Id;
            newFolder[container].pause = ct.info.State.Paused;
            newFolder[container].state = ct.info.State.Running;
            newFolder[container].update = fv3HasUpdate(ct);
            newFolder[container].managed = ct.info.State.manager === 'dockerman';
            newFolder[container].manager = ct.info.State.manager;

            if (fv3DashboardUpdateContainer && newFolder[container].update) {
                $containerEl.find('.blue-text').addClass('orange-text');
            }

            if (dashboardContext === 2 && typeof fv3AttachAdvancedPreview === 'function') {
                fv3InitDashboardStats();
                const $trigger = $containerEl.find('span.hand').first();
                if ($trigger.length) {
                    // Suppress Unraid's native inline onclick (addDockerContainerContext)
                    // so it doesn't open the default context menu alongside our popup.
                    $trigger.removeAttr('onclick');
                    fv3AttachAdvancedPreview({
                        triggerEl: $trigger,
                        ct,
                        folder: { ...folder, settings: { ...(folder.settings || {}), context: 2, context_trigger: dashboardContextTrigger, context_graph: dashboardContextGraph, context_graph_time: dashboardContextGraphTime } },
                        id,
                        container_name_in_folder: container
                    });
                }
            }

            // Context 3 (Open WebUI): tile click opens the WebUI; containers without one keep the native menu
            if (dashboardContext === 3 && ct.info.State.WebUi) {
                const $trigger = $containerEl.find('span.hand').first();
                if ($trigger.length) {
                    const webuiUrl = ct.info.State.WebUi;
                    $trigger.removeAttr('onclick');
                    $trigger.on('click', () => { window.open(webuiUrl, '_blank', 'noopener'); });
                }
            }

            if(folderDebugMode) {
                fv3Debug('dashboard', `Docker ${newFolder[container].id}(${offsetIndex}, ${index}) => ${id}`);
            }

            upToDate = upToDate && !newFolder[container].update;
            started += newFolder[container].state ? 1 : 0;
            paused += newFolder[container].pause ? 1 : 0;
            const isDockerMan = ct.info.State.manager === 'dockerman';
            autostart += (isDockerMan && !(ct.info.State.Autostart === false)) ? 1 : 0;
            autostartStarted += (isDockerMan && !(ct.info.State.Autostart === false) && newFolder[container].state) ? 1 : 0;
            managerTypes.add(ct.info.State.manager);
            managed += newFolder[container].managed ? 1 : 0;

            folderEvents.dispatchEvent(new CustomEvent('docker-post-folder-preview', {detail: {
                folder: folder,
                id: id,
                position: position,
                order: order,
                containersInfo: containersInfo,
                foldersDone: foldersDone,
                container: container,
                ct: containersInfo[container],
                index: index,
                offsetIndex: offsetIndex,
                states: {
                    upToDate,
                    started,
                    autostart,
                    autostartStarted,
                    managed
                }
            }}));
        }
    }

    folder.containers = newFolder;

    const sel = $(`tbody#docker_view span#folder-id-${id}`)

    if (!upToDate && managerTypes.has('dockerman')) {
        sel.next('span.inner').children().first().addClass(fv3DashboardUpdateFolder ? 'orange-text' : 'blue-text');
    }

    if (started) {
        sel.parent().removeClass('stopped').addClass('started');
        const allPaused = paused > 0 && paused === started;
        const iconHtml = allPaused
            ? '<i class="fa fa-pause started orange-text"></i>'
            : '<i class="fa fa-play started green-text"></i>';
        sel.next('span.inner').children('i').replaceWith($(iconHtml));
        const stateKey = allPaused ? 'paused' : 'started';
        sel.next('span.inner').children('span.state').text(`${started}/${Object.entries(folder.containers).length} ${$.i18n(stateKey)}`);
    }

    if(autostart === 0) {
        $(`.folder-showcase-outer-${id}, .folder-showcase-outer-${id} > span.outer`).addClass('no-autostart');
    } else if (autostart > 0 && autostartStarted === 0) {
        $(`.folder-showcase-outer-${id}, .folder-showcase-outer-${id} > span.outer`).addClass('autostart-off');
    } else if (autostart > 0 && autostartStarted > 0 && autostart !== autostartStarted) {
        $(`.folder-showcase-outer-${id}, .folder-showcase-outer-${id} > span.outer`).addClass('autostart-partial');
    } else if (autostart > 0 && autostartStarted > 0 && autostart === autostartStarted) {
        $(`.folder-showcase-outer-${id}, .folder-showcase-outer-${id} > span.outer`).addClass('autostart-full');
    }

    if(managed === 0) {
        $(`.folder-showcase-outer-${id}, .folder-showcase-outer-${id} > span.outer`).addClass('no-managed');
    } else if (managed > 0 && managed < Object.values(folder.containers).length) {
        $(`.folder-showcase-outer-${id}, .folder-showcase-outer-${id} > span.outer`).addClass('managed-partial');
    } else if (managed > 0 && managed === Object.values(folder.containers).length) {
        $(`.folder-showcase-outer-${id}, .folder-showcase-outer-${id} > span.outer`).addClass('managed-full');
    }

    folder.status = {};
    folder.status.upToDate = upToDate;
    folder.status.started = started;
    folder.status.paused = paused;
    folder.status.autostart = autostart;
    folder.status.autostartStarted = autostartStarted;
    folder.status.managed = managed;
    folder.status.managerTypes = Array.from(managerTypes);
    folder.status.expanded = false;

    folderEvents.dispatchEvent(new CustomEvent('docker-post-folder-creation', {detail: {
        folder: folder,
        id: id,
        position: position,
        order: order,
        containersInfo: containersInfo,
        foldersDone: foldersDone
    }}));

    return remBefore;
};

// Builds one vm folder at position; returns count of elements removed before it
const createFolderVM = (folder, id, position, order, vmInfo, foldersDone) => {

    folderEvents.dispatchEvent(new CustomEvent('vm-pre-folder-creation', {detail: {
        folder: folder,
        id: id,
        position: position,
        order: order,
        vmInfo: vmInfo,
        foldersDone: foldersDone
    }}));

    let started = 0;
    let paused = 0;
    let autostart = 0;
    let autostartStarted = 0;
    let remBefore = 0;

    if (!Array.isArray(folder.containers)) { folder.containers = []; }
    if (folder.regex && typeof folder.regex === 'string' && folder.regex.trim() !== "") {
        try {
            const matches = fv3FolderMatcher(folder, false);
            // Match live VM names only — 'order' also holds folder-<id> placeholders (issue #47)
            folder.containers = folder.containers.concat(order.filter(el => vmInfo[el] && matches(el) && !folder.containers.includes(el) && !(folder.fv3AssignedElsewhere || []).includes(el)));
        } catch (e) { console.error('[FV3] Invalid regex:', folder.regex, e); }
    }

    const fld = `<div class="folder-showcase-outer-${escapeHtml(id)} folder-showcase-outer"><span class="outer solid vms stopped folder-vm"><span id="folder-id-${escapeHtml(id)}" onclick='addVMFolderContext(${fv3JsArg(id)})' class="hand vm folder-hand-vm fv3-folder-hand fv3-folder-hand-vm"><img src="${escapeHtml(folder.icon || '/plugins/dynamix.docker.manager/images/question.png')}" class="img folder-img-vm fv3-folder-icon fv3-folder-icon-vm" onerror='this.onerror=null;this.src="/plugins/dynamix.docker.manager/images/question.png"'></span><span class="inner folder-inner-vm fv3-folder-inner fv3-folder-inner-vm"><span class="folder-appname-vm fv3-folder-appname fv3-folder-appname-vm" title="${escapeHtml(folder.name)}">${escapeHtml(folder.name)}</span><br><i class="fa fa-square stopped red-text folder-load-status-vm fv3-folder-status-icon fv3-folder-status-icon-vm"></i><span class="state folder-state-vm fv3-folder-state fv3-folder-state-vm">${$.i18n('stopped')}</span></span><div class="folder-storage fv3-folder-storage" style="display:none"></div></span><div class="folder-showcase-${escapeHtml(id)} folder-showcase fv3-folder-showcase" data-folder-name="${escapeHtml(folder.name)}"></div></div>`;

    const $tile = $('tbody#vm_view > tr.updated > td');
    fv3PlaceFolder($tile, $tile.children(), position, $(fld));

    let newFolder = {};

    foldersDone = foldersDone.map(e => 'folder-'+e);

    const cutomOrder = order.filter((e) => {
        return e && (foldersDone.includes(e) || !(folderRegex.test(e) && e !== `folder-${id}`));
    });

    for (const container of folder.containers) {
        const index = cutomOrder.indexOf(container);
        const offsetIndex = order.indexOf(container);

        folderEvents.dispatchEvent(new CustomEvent('vm-pre-folder-preview', {detail: {
            folder: folder,
            id: id,
            position: position,
            order: order,
            vmInfo: vmInfo,
            foldersDone: foldersDone,
            vm: container,
            ct: vmInfo[container],
            index: index,
            offsetIndex: offsetIndex
        }}));

        if (index > -1) {
            const ct = vmInfo[container];
            if (!ct) { continue; }

            if(offsetIndex < position) {
                remBefore += 1;
            }

            cutomOrder.splice(index, 1);
            order.splice(offsetIndex, 1);

            newFolder[container] = {};
            newFolder[container].id = ct.uuid;
            newFolder[container].state = ct.state;

            const $vmEl = $('tbody#vm_view > tr.updated > td').children('span.outer').not('.folder-vm').filter(function() {
                const innerText = $(this).find('span.inner').contents().first().text().trim();
                return innerText === container;
            }).first();
            $vmEl.find('span.inner').addClass('fv3-child-appname');
            $vmEl.find('.fv3-name').addClass('fv3-child-appname-text');
            $(`tbody#vm_view span#folder-id-${id}`).siblings('div.folder-storage').append($vmEl.addClass(`folder-${id}-element`).addClass(`folder-element-vm`).addClass(`${ct.autostart ? 'autostart' : ''}`));

            if(folderDebugMode) {
                fv3Debug('dashboard', `VM ${newFolder[container].id}(${offsetIndex}, ${index}) => ${id}`);
            }

            started += ct.state!=="shutoff" ? 1 : 0;
            paused += (ct.state === "paused" || ct.state === "pmsuspended") ? 1 : 0;
            autostart += ct.autostart ? 1 : 0;
            autostartStarted += (ct.autostart && ct.state!=="shutoff") ? 1 : 0;

            folderEvents.dispatchEvent(new CustomEvent('vm-post-folder-preview', {detail: {
                folder: folder,
                id: id,
                position: position,
                order: order,
                vmInfo: vmInfo,
                foldersDone: foldersDone,
                vm: container,
                ct: vmInfo[container],
                index: index,
                offsetIndex: offsetIndex,
                states: {
                    started,
                    autostart,
                    autostartStarted
                }
            }}));
        }
    }

    folder.containers = newFolder;

    if (started) {
        const sel = $(`tbody#vm_view span#folder-id-${id}`);
        sel.parent().removeClass('stopped').addClass('started');
        const allPaused = paused > 0 && paused === started;
        const iconHtml = allPaused
            ? '<i class="fa fa-pause started orange-text"></i>'
            : '<i class="fa fa-play started green-text"></i>';
        sel.next('span.inner').children('i').replaceWith($(iconHtml));
        const stateKey = allPaused ? 'paused' : 'started';
        sel.next('span.inner').children('span.state').text(`${started}/${Object.entries(folder.containers).length} ${$.i18n(stateKey)}`);
    }

    if(autostart === 0) {
        $(`.folder-showcase-outer-${id}, .folder-showcase-outer-${id} > span.outer`).addClass('no-autostart');
    } else if (autostart > 0 && autostartStarted === 0) {
        $(`.folder-showcase-outer-${id}, .folder-showcase-outer-${id} > span.outer`).addClass('autostart-off');
    } else if (autostart > 0 && autostartStarted > 0 && autostart !== autostartStarted) {
        $(`.folder-showcase-outer-${id}, .folder-showcase-outer-${id} > span.outer`).addClass('autostart-partial');
    } else if (autostart > 0 && autostartStarted > 0 && autostart === autostartStarted) {
        $(`.folder-showcase-outer-${id}, .folder-showcase-outer-${id} > span.outer`).addClass('autostart-full');
    }

    folder.status = {};
    folder.status.started = started;
    folder.status.paused = paused;
    folder.status.autostart = autostart;
    folder.status.autostartStarted = autostartStarted;
    folder.status.expanded = false;

    folderEvents.dispatchEvent(new CustomEvent('vm-post-folder-creation', {detail: {
        folder: folder,
        id: id,
        position: position,
        order: order,
        vmInfo: vmInfo,
        foldersDone: foldersDone
    }}));

    return remBefore;
};

const fv3AnimateExpand = (el) => {
    if (!el) return;
    const isContents = getComputedStyle(el).display === 'contents';
    if (isContents) {
        el.style.display = 'flex';
        el.style.flexWrap = 'wrap';
    }
    el.style.transition = 'none';
    el.style.maxHeight = '0px';
    el.style.overflow = 'hidden';
    el.style.opacity = '0';
    el.offsetHeight;
    el.style.transition = '';
    el.style.maxHeight = el.scrollHeight + 'px';
    el.style.opacity = '1';
    const done = (e) => {
        if (e.propertyName !== 'max-height') return;
        el.removeEventListener('transitionend', done);
        el.style.maxHeight = '';
        el.style.overflow = '';
        el.style.opacity = '';
        if (isContents) {
            el.style.display = '';
            el.style.flexWrap = '';
        }
        fv3UpdateInsetBorders();
    };
    el.addEventListener('transitionend', done);
};

const fv3AnimateCollapse = (el, onComplete) => {
    if (!el || el.offsetHeight === 0) { if (onComplete) onComplete(); return; }
    const isContents = getComputedStyle(el).display === 'contents';
    if (isContents) {
        el.style.display = 'flex';
        el.style.flexWrap = 'wrap';
    }
    el.style.transition = 'none';
    el.style.maxHeight = el.offsetHeight + 'px';
    el.style.overflow = 'hidden';
    el.offsetHeight;
    el.style.transition = '';
    el.style.maxHeight = '0px';
    el.style.opacity = '0';
    const done = (e) => {
        if (e.propertyName !== 'max-height') return;
        el.removeEventListener('transitionend', done);
        el.style.maxHeight = '';
        el.style.overflow = '';
        el.style.opacity = '';
        if (isContents) {
            el.style.display = '';
            el.style.flexWrap = '';
        }
        if (onComplete) onComplete();
    };
    el.addEventListener('transitionend', done);
};

const fv3GetAnimTarget = (layout, outer, showcase) => {
    if (!fv3AnimationEnabled) return null;
    if (layout === 'fullwidth' && outer.data('fv3-panel')) return outer.data('fv3-panel')[0];
    return showcase[0] || null;
};

// Toggle expand/collapse of a docker folder's dropdown
const expandFolderDocker = (id) => {
    folderEvents.dispatchEvent(new CustomEvent('docker-pre-folder-expansion', {detail: { id }}));
    const el = $(`tbody#docker_view > tr.updated > td span.outer.apps > span#folder-id-${id}`);
    const state = el.attr('expanded') === "true";
    const outer = $(`.folder-showcase-outer-${id}`);
    const showcase = el.parents().siblings('div.folder-showcase');
    if (state) {
        const animTarget = fv3GetAnimTarget(dockerDashboardLayout, outer, showcase);
        const doCollapse = () => {
            const panel = outer.data('fv3-panel');
            if (panel) {
                showcase.append(panel.children());
                panel.remove();
                outer.removeData('fv3-panel');
            }
            el.siblings('div.folder-storage').append(showcase.children());
            el.attr('expanded', 'false');
            outer.attr('expanded', 'false');
            if(globalFolders.docker && globalFolders.docker[id]) {
                globalFolders.docker[id].status.expanded = false;
            }
            fv3InjectCollapseToggles();
            fv3UpdateGreyscale();
            fv3UpdateInsetBorders();
            fv3AutoWidthTiles();
            folderEvents.dispatchEvent(new CustomEvent('docker-post-folder-expansion', {detail: { id }}));
        };
        fv3AnimateCollapse(animTarget, doCollapse);
    } else {
        showcase.append(el.siblings('div.folder-storage').children());
        el.attr('expanded', 'true');
        outer.attr('expanded', 'true');
        if(globalFolders.docker && globalFolders.docker[id]) {
            globalFolders.docker[id].status.expanded = true;
        }
        if (fv3PanelsNow('docker')) {
            fv3FullwidthExpand(id, 'docker');
        }
        fv3InjectCollapseToggles();
        fv3UpdateGreyscale();
        fv3AutoWidthTiles();
        const animTarget = fv3GetAnimTarget(dockerDashboardLayout, outer, showcase);
        fv3AnimateExpand(animTarget);
        folderEvents.dispatchEvent(new CustomEvent('docker-post-folder-expansion', {detail: { id }}));
    }
};

// Toggle expand/collapse of a vm folder's dropdown
const expandFolderVM = (id) => {
    folderEvents.dispatchEvent(new CustomEvent('vm-pre-folder-expansion', {detail: { id }}));
    const el = $(`tbody#vm_view > tr.updated > td span.outer.vms > span#folder-id-${id}`);
    const state = el.attr('expanded') === "true";
    const outer = $(`.folder-showcase-outer-${id}`);
    const showcase = el.parents().siblings('div.folder-showcase');
    if (state) {
        const animTarget = fv3GetAnimTarget(vmDashboardLayout, outer, showcase);
        const doCollapse = () => {
            const panel = outer.data('fv3-panel');
            if (panel) {
                showcase.append(panel.children());
                panel.remove();
                outer.removeData('fv3-panel');
            }
            el.siblings('div.folder-storage').append(showcase.children());
            el.attr('expanded', 'false');
            outer.attr('expanded', 'false');
            if(globalFolders.vms && globalFolders.vms[id]) {
                globalFolders.vms[id].status.expanded = false;
            }
            fv3InjectCollapseToggles();
            fv3UpdateGreyscale();
            fv3UpdateInsetBorders();
            fv3AutoWidthTiles();
            folderEvents.dispatchEvent(new CustomEvent('vm-post-folder-expansion', {detail: { id }}));
        };
        fv3AnimateCollapse(animTarget, doCollapse);
    } else {
        showcase.append(el.siblings('div.folder-storage').children());
        el.attr('expanded', 'true');
        outer.attr('expanded', 'true');
        if(globalFolders.vms && globalFolders.vms[id]) {
            globalFolders.vms[id].status.expanded = true;
        }
        if (fv3PanelsNow('vm')) {
            fv3FullwidthExpand(id, 'vm');
        }
        fv3InjectCollapseToggles();
        fv3UpdateGreyscale();
        fv3AutoWidthTiles();
        const animTarget = fv3GetAnimTarget(vmDashboardLayout, outer, showcase);
        fv3AnimateExpand(animTarget);
        folderEvents.dispatchEvent(new CustomEvent('vm-post-folder-expansion', {detail: { id }}));
    }
};

// Confirm and delete a docker folder
const rmDockerFolder = (id) => fv3RmFolder('docker', globalFolders.docker, loadlist, id);

// Confirm and delete a vm folder
const rmVMFolder = (id) => fv3RmFolder('vm', globalFolders.vms, loadlist, id);

// Navigate to the docker folder edit page
const editDockerFolder = (id) => {
    location.href = location.pathname + "/Folder?type=docker&id=" + id;
};

// Navigate to the vm folder edit page
const editVMFolder = (id) => {
    location.href = location.pathname + "/Folder?type=vm&id=" + id;
};

// Run a folder's custom action (container ops or user script) for docker
const folderDockerCustomAction = async (id, action) => {
    $('div.spinner.fixed').show('slow');
    if (!globalFolders.docker || !globalFolders.docker[id]) { $('div.spinner.fixed').hide('slow'); loadlist(); return; }
    const folder = globalFolders.docker[id];
    let act = folder.actions[action];
    let prom = [];
    if(act.type === 0) {
        const cts = act.conatiners.map(e => folder.containers[e]).filter(e => e);
        let ctAction = (e) => {};
        if(act.action === 0) {

            if(act.modes === 0) {
                ctAction = (e) => {
                    if(e.state) {
                        prom.push(fv3DockerAction('stop', e.id, e.fullId));
                    } else {
                        prom.push(fv3DockerAction('start', e.id, e.fullId));
                    }
                };
            } else if(act.modes === 1) {
                ctAction = (e) => {
                    if(e.state) {
                        if(e.pause) {
                            prom.push(fv3DockerAction('resume', e.id, e.fullId));
                        } else {
                            prom.push(fv3DockerAction('pause', e.id, e.fullId));
                        }
                    }
                };
            }

        } else if(act.action === 1) {

            if(act.modes === 0) {
                ctAction = (e) => {
                    if(!e.state) {
                        prom.push(fv3DockerAction('start', e.id, e.fullId));
                    }
                };
            } else if(act.modes === 1) {
                ctAction = (e) => {
                    if(e.state) {
                        prom.push(fv3DockerAction('stop', e.id, e.fullId));
                    }
                };
            } else if(act.modes === 2) {
                ctAction = (e) => {
                    if(e.state && !e.pause) {
                        prom.push(fv3DockerAction('pause', e.id, e.fullId));
                    }
                };
            } else if(act.modes === 3) {
                ctAction = (e) => {
                    if(e.state && e.pause) {
                        prom.push(fv3DockerAction('resume', e.id, e.fullId));
                    }
                };
            }

        } else if(act.action === 2) {

            ctAction = (e) => {
                if(e.state) {
                    prom.push(fv3DockerAction('restart', e.id, e.fullId));
                }
            };

        }

        cts.forEach((e) => {
            ctAction(e);
        });
    } else if(act.type === 1) {
        await fv3RunUserScript(act, prom);
    }

    await Promise.allSettled(prom);

    loadlist();
    $('div.spinner.fixed').hide('slow');
};

// Build and attach the context menu for a docker folder icon
const addDockerFolderContext = (id) => {
    if (!globalFolders.docker || !globalFolders.docker[id]) { return; }
    const exp = $(`tbody#docker_view .folder-showcase-outer-${id}`).attr('expanded') === "true";
    let opts = [];
    context.settings({
        right: false,
        above: false
    });

    opts.push({
        text: exp ? $.i18n('compress') : $.i18n('expand'),
        icon: exp ? 'fa-minus' : 'fa-plus',
        action: (e) => { e.preventDefault(); expandFolderDocker(id); }
    });

    opts.push({
        divider: true
    });

    if (globalFolders.docker[id].settings.folder_webui && globalFolders.docker[id].settings.folder_webui_url) {
        opts.push({
            text: $.i18n('webui'),
            icon: 'fa-globe',
            action: (e) => { e.preventDefault(); window.open(globalFolders.docker[id].settings.folder_webui_url, '_blank'); }
        });
        opts.push({ divider: true });
    }

    if(globalFolders.docker[id].settings.override_default_actions && globalFolders.docker[id].actions && globalFolders.docker[id].actions.length) {
        opts.push(
            ...globalFolders.docker[id].actions.map((e, i) => {
                return {
                    text: escapeHtml(e.name),
                    icon: String(e.script_icon || "fa-bolt").replace(/[^a-zA-Z0-9 _-]/g, '') || "fa-bolt",
                    action: (e) => { e.preventDefault(); folderDockerCustomAction(id, i); }
                }
            })
        );
    
        opts.push({
            divider: true
        });

    } else if(!globalFolders.docker[id].settings.default_action) {
        const _cts = Object.values(globalFolders.docker[id].containers || {});
        const _total = _cts.length;
        const _running = _cts.filter(c => c.state).length;
        const _paused = _cts.filter(c => c.state && c.pause).length;
        const _stopped = _total - _running;
        const _runningNotPaused = _running - _paused;
        let _added = false;
        if (_stopped > 0) {
            opts.push({
                text: $.i18n('start'),
                icon: 'fa-play',
                action: (e) => { e.preventDefault(); actionFolderDocker(id, "start"); }
            });
            _added = true;
        }
        if (_running > 0) {
            opts.push({
                text: $.i18n('stop'),
                icon: 'fa-stop',
                action: (e) => { e.preventDefault(); actionFolderDocker(id, "stop"); }
            });
            _added = true;
        }
        if (_runningNotPaused > 0) {
            opts.push({
                text: $.i18n('pause'),
                icon: 'fa-pause',
                action: (e) => { e.preventDefault(); actionFolderDocker(id, "pause"); }
            });
            _added = true;
        }
        if (_paused > 0) {
            opts.push({
                text: $.i18n('resume'),
                icon: 'fa-play-circle',
                action: (e) => { e.preventDefault(); actionFolderDocker(id, "resume"); }
            });
            _added = true;
        }
        if (_running > 0) {
            opts.push({
                text: $.i18n('restart'),
                icon: 'fa-refresh',
                action: (e) => { e.preventDefault(); actionFolderDocker(id, "restart"); }
            });
            _added = true;
        }
        if (_added) opts.push({ divider: true });
    }

    if(globalFolders.docker[id].status.managed > 0) {
        if(!globalFolders.docker[id].status.upToDate) {
            opts.push({
                text: $.i18n('update'),
                icon: 'fa-cloud-download',
                action: (e) => { e.preventDefault();  updateFolderDocker(id); }
            });
        } else {
            opts.push({
                text: $.i18n('update-force'),
                icon: 'fa-cloud-download',
                action: (e) => { e.preventDefault(); forceUpdateFolderDocker(id); }
            });
        }
        
        opts.push({
            divider: true
        });
    }

    opts.push({
        text: $.i18n('edit'),
        icon: 'fa-wrench',
        action: (e) => { e.preventDefault(); editDockerFolder(id); }
    });

    opts.push({
        text: $.i18n('remove'),
        icon: 'fa-trash',
        action: (e) => { e.preventDefault(); rmDockerFolder(id); }
    });

    if(!globalFolders.docker[id].settings.override_default_actions && globalFolders.docker[id].actions && globalFolders.docker[id].actions.length) {
        opts.push({
            divider: true
        });

        opts.push({
            text: $.i18n('custom-actions'),
            icon: 'fa-bars',
            subMenu: globalFolders.docker[id].actions.map((e, i) => {
                return {
                    text: escapeHtml(e.name),
                    icon: String(e.script_icon || "fa-bolt").replace(/[^a-zA-Z0-9 _-]/g, '') || "fa-bolt",
                    action: (e) => { e.preventDefault(); folderDockerCustomAction(id, i); }
                }
            })
        });
    }

    folderEvents.dispatchEvent(new CustomEvent('docker-folder-context', {detail: { id, opts }}));

    context.attach(`#folder-id-${id}`, opts);
};

// Force-update all managed containers in a folder
const forceUpdateFolderDocker = (id) => {
    const folder = globalFolders.docker[id];
    openDocker('update_container ' + Object.entries(folder.containers).filter(([k, v]) => v.managed).map(e => e[0]).join('*'), $.i18n('updating', folder.name),'','loadlist');
};

// Update only the containers in a folder that have updates available
const updateFolderDocker = (id) => {
    const folder = globalFolders.docker[id];
    openDocker('update_container ' + Object.entries(folder.containers).filter(([k, v]) => v.managed && v.update).map(e => e[0]).join('*'), $.i18n('updating', folder.name),'','loadlist');
};

// Run a start/stop/pause/resume/restart action across all containers in a docker folder
const actionFolderDocker = async (id, action) => {
    const folder =  globalFolders.docker[id];
    const cts = Object.keys(folder.containers);
    let proms = [];
    let errors;

    $(`.folder-showcase-outer-${id} i.folder-load-status-docker`).removeClass('fa-play fa-square fa-pause').addClass('fa-refresh fa-spin');
    $('div.spinner.fixed').show('slow');

    for (let index = 0; index < cts.length; index++) {
        const ct = folder.containers[cts[index]];
        const cid = ct.id;
        const fullCid = ct.fullId;
        let pass;
        switch (action) {
            case "start":
                pass = !ct.state;
                break;
            case "stop":
                pass = ct.state;
                break;
            case "pause":
                pass = ct.state && !ct.pause;
                break;
            case "resume":
                pass = ct.state && ct.pause;
                break;
            case "restart":
                pass = ct.state;
                break;
            default:
                pass = false;
                break;
        }
        if(pass) {
            proms.push(fv3DockerAction(action, cid, fullCid));
        }
    }

    const settled = await Promise.allSettled(proms);
    proms = settled.map(s => s.status === 'fulfilled' ? s.value : { success: false, text: (s.reason && (s.reason.statusText || s.reason.message)) || fv3I18nOr('request-failed', 'Request failed') });
    errors = proms.filter(e => e.success !== true);
    errors = errors.map(e => escapeHtml(e.text || JSON.stringify(e)));

    if(errors.length > 0) {
        swal({
            title: $.i18n('exec-error'),
            text:errors.join('<br>'),
            type:'error',
            html:true,
            confirmButtonText: fv3I18nOr('ok', 'Ok')
        }, loadlist);
    }

    loadlist();
    $('div.spinner.fixed').hide('slow');
}

// Run a folder's custom action (vm ops or user script) for vms
const folderVMCustomAction = async (id, action) => {
    $('div.spinner.fixed').show('slow');
    const eventURL = '/plugins/dynamix.vm.manager/include/VMajax.php';
    if (!globalFolders.vms || !globalFolders.vms[id]) { $('div.spinner.fixed').hide('slow'); loadlist(); return; }
    const folder = globalFolders.vms[id];
    let act = folder.actions[action];
    let prom = [];
    if(act.type === 0) {
        const cts = act.conatiners.map(e => folder.containers[e]).filter(e => e);
        let ctAction = (e) => {};
        if(act.action === 0) {

            if(act.modes === 0) {
                ctAction = (e) => {
                    if(e.state === "running") {
                        prom.push(fv3VmAction('domain-stop', e.id));
                    } else if(e.state !== "running" && e.state !== "pmsuspended" && e.state !== "paused" && e.state !== "unknown"){
                        prom.push(fv3VmAction('domain-start', e.id));
                    }
                };
            } else if(act.modes === 1) {
                ctAction = (e) => {
                    if(e.state === "running") {
                        prom.push(fv3VmAction('domain-pause', e.id));
                    } else if(e.state === "paused" || e.state === "unknown") {
                        prom.push(fv3VmAction('domain-resume', e.id));
                    }
                };
            }

        } else if(act.action === 1) {

            if(act.modes === 0) {
                ctAction = (e) => {
                    if(e.state !== "running" && e.state !== "pmsuspended" && e.state !== "paused" && e.state !== "unknown") {
                        prom.push(fv3VmAction('domain-start', e.id));
                    }
                };
            } else if(act.modes === 1) {
                ctAction = (e) => {
                    if(e.state === "running") {
                        prom.push(fv3VmAction('domain-stop', e.id));
                    }
                };
            } else if(act.modes === 2) {
                ctAction = (e) => {
                    if(e.state === "running") {
                        prom.push(fv3VmAction('domain-pause', e.id));
                    }
                };
            } else if(act.modes === 3) {
                ctAction = (e) => {
                    if(e.state === "running") {
                        prom.push(fv3VmAction('domain-restart', e.id));
                    }
                };
            }

        } else if(act.action === 2) {

            ctAction = (e) => {
                if(e.state === "running") {
                    prom.push(fv3VmAction('domain-pause', e.id));
                }
            };

        }

        cts.forEach((e) => {
            ctAction(e);
        });
    } else if(act.type === 1) {
        await fv3RunUserScript(act, prom);
    }

    await Promise.allSettled(prom);

    loadlist();
    $('div.spinner.fixed').hide('slow');
};

// Build and attach the context menu for a vm folder icon
const addVMFolderContext = (id) => {
    if (!globalFolders.vms || !globalFolders.vms[id]) { return; }
    const exp = $(`tbody#vm_view .folder-showcase-outer-${id}`).attr('expanded') === "true";
    let opts = [];
    context.settings({
        right: false,
        above: false
    });

    opts.push({
        text: exp ? $.i18n('compress') : $.i18n('expand'),
        icon: exp ? 'fa-minus' : 'fa-plus',
        action: (e) => { e.preventDefault(); expandFolderVM(id); }
    });

    opts.push({
        divider: true
    });

    if(globalFolders.vms[id].settings.override_default_actions && globalFolders.vms[id].actions && globalFolders.vms[id].actions.length) {
        opts.push(
            ...globalFolders.vms[id].actions.map((e, i) => {
                return {
                    text: escapeHtml(e.name),
                    icon: String(e.script_icon || "fa-bolt").replace(/[^a-zA-Z0-9 _-]/g, '') || "fa-bolt",
                    action: (e) => { e.preventDefault(); folderVMCustomAction(id, i); }
                }
            })
        );
    
        opts.push({
            divider: true
        });

    } else if(!globalFolders.vms[id].settings.default_action) {
        const _cts = Object.values(globalFolders.vms[id].containers || {});
        const _running = _cts.filter(c => c.state === "running").length;
        const _shutoff = _cts.filter(c => c.state === "shutoff").length;
        const _resumable = _cts.filter(c => c.state === "paused" || c.state === "pmsuspended" || c.state === "unknown").length;
        const _destroyable = _running + _resumable;
        let _added = false;
        if (_shutoff > 0) {
            opts.push({
                text: $.i18n('start'),
                icon: "fa-play",
                action: (e) => { e.preventDefault(); actionFolderVM(id, 'domain-start'); }
            });
            _added = true;
        }
        if (_running > 0) {
            opts.push({
                text: $.i18n('stop'),
                icon: "fa-stop",
                action: (e) => { e.preventDefault(); actionFolderVM(id, 'domain-stop'); }
            });
            opts.push({
                text: $.i18n('pause'),
                icon: "fa-pause",
                action: (e) => { e.preventDefault(); actionFolderVM(id, 'domain-pause'); }
            });
            _added = true;
        }
        if (_resumable > 0) {
            opts.push({
                text: $.i18n('resume'),
                icon: "fa-play-circle",
                action: (e) => { e.preventDefault(); actionFolderVM(id, 'domain-resume'); }
            });
            _added = true;
        }
        if (_running > 0) {
            opts.push({
                text: $.i18n('restart'),
                icon: "fa-refresh",
                action: (e) => { e.preventDefault(); actionFolderVM(id, 'domain-restart'); }
            });
            opts.push({
                text: $.i18n('hibernate'),
                icon: "fa-bed",
                action: (e) => { e.preventDefault(); actionFolderVM(id, 'domain-pmsuspend'); }
            });
            _added = true;
        }
        if (_destroyable > 0) {
            opts.push({
                text: $.i18n('force-stop'),
                icon: "fa-bomb",
                action: (e) => { e.preventDefault(); actionFolderVM(id, 'domain-destroy'); }
            });
            _added = true;
        }
        if (fv3ApiAvailable && _running > 0) {
            opts.push({
                text: $.i18n('reset'),
                icon: "fa-bolt",
                action: (e) => { e.preventDefault(); actionFolderVM(id, 'domain-reset'); }
            });
            _added = true;
        }
        if (_added) opts.push({ divider: true });
    }


    opts.push({
        text: $.i18n('edit'),
        icon: 'fa-wrench',
        action: (e) => { e.preventDefault(); editVMFolder(id); }
    });

    opts.push({
        text: $.i18n('remove'),
        icon: 'fa-trash',
        action: (e) => { e.preventDefault(); rmVMFolder(id); }
    });

    if(!globalFolders.vms[id].settings.override_default_actions && globalFolders.vms[id].actions && globalFolders.vms[id].actions.length) {
        opts.push({
            divider: true
        });

        opts.push({
            text: $.i18n('custom-actions'),
            icon: 'fa-bars',
            subMenu: globalFolders.vms[id].actions.map((e, i) => {
                return {
                    text: escapeHtml(e.name),
                    icon: String(e.script_icon || "fa-bolt").replace(/[^a-zA-Z0-9 _-]/g, '') || "fa-bolt",
                    action: (e) => { e.preventDefault(); folderVMCustomAction(id, i); }
                }
            })
        });
    }

    folderEvents.dispatchEvent(new CustomEvent('vm-folder-context', {detail: { id, opts }}));

    context.attach(`#folder-id-${id}`, opts);
};

// Run a start/stop/pause/resume/restart action across all vms in a vm folder
const actionFolderVM = async (id, action) => {
    const folder =  globalFolders.vms[id];
    const cts = Object.keys(folder.containers);
    let proms = [];
    let errors;
    const oldAction = action;

    $(`.folder-showcase-outer-${id} i.folder-load-status-vm`).removeClass('fa-play fa-square fa-pause').addClass('fa-refresh fa-spin');
    $('div.spinner.fixed').show('slow');

    for (let index = 0; index < cts.length; index++) {
        const ct = folder.containers[cts[index]];
        const cid = ct.id;
        let pass;
        action = oldAction;
        switch (action) {
            case "domain-start":
                pass = ct.state !== "running" && ct.state !== "pmsuspended" && ct.state !== "paused" && ct.state !== "unknown";
                break;
            case "domain-stop":
            case "domain-pause":
            case "domain-restart":
            case "domain-reset":
            case "domain-pmsuspend":
                pass = ct.state === "running";
                break;
            case "domain-resume":
                pass = ct.state === "paused" || ct.state === "unknown";
                if(!pass) {
                    pass = ct.state === "pmsuspended";
                    action = "domain-pmwakeup";
                }
                break;
            case "domain-destroy":
                pass = ct.state === "running" || ct.state === "pmsuspended" || ct.state === "paused" || ct.state === "unknown";
                break;
            default:
                pass = false;
                break;
        }
        if(pass) {
            proms.push(fv3VmAction(action, cid));
        }
    }

    const settled = await Promise.allSettled(proms);
    proms = settled.map(s => s.status === 'fulfilled' ? s.value : { success: false, text: (s.reason && (s.reason.statusText || s.reason.message)) || fv3I18nOr('request-failed', 'Request failed') });
    errors = proms.filter(e => e.success !== true);
    errors = errors.map(e => escapeHtml(e.text || JSON.stringify(e)));

    if(errors.length > 0) {
        swal({
            title: $.i18n('exec-error'),
            text:errors.join('<br>'),
            type:'error',
            html:true,
            confirmButtonText: fv3I18nOr('ok', 'Ok')
        }, loadlist);
    }

    loadlist();
    $('div.spinner.fixed').hide('slow');
}

// Native throughout: each tile draw awaits it, and a jQuery then would wait for a timer, so the bare tile could paint
const fv3SettingsReq = fv3Native($.get('/plugins/folder.view3/server/read_settings.php')).then(r => {
    try {
        const s = fv3SafeParse(r, {});
        if (s.dashboard_docker_layout) dockerDashboardLayout = s.dashboard_docker_layout;
        if (s.dashboard_vm_layout) vmDashboardLayout = s.dashboard_vm_layout;
        fv3DockerCollapseToggle = s.dashboard_docker_expand_toggle === 'yes';
        fv3VmCollapseToggle = s.dashboard_vm_expand_toggle === 'yes';
        fv3DockerGreyscale = s.dashboard_docker_greyscale === 'yes';
        fv3VmGreyscale = s.dashboard_vm_greyscale === 'yes';
        fv3DockerShowLabel = s.dashboard_docker_folder_label === 'yes';
        fv3VmShowLabel = s.dashboard_vm_folder_label === 'yes';
        fv3AnimationEnabled = s.dashboard_animation === 'yes';
        fv3DashboardUpdateContainer = s.dashboard_update_container === 'yes';
        fv3DashboardUpdateFolder = s.dashboard_update_folder === 'yes';
        dashboardContext = parseInt(s.dashboard_context || '0', 10);
        dashboardContextTrigger = parseInt(s.dashboard_context_trigger || '0', 10);
        dashboardContextGraph = parseInt(s.dashboard_context_graph || '1', 10);
        dashboardContextGraphTime = parseInt(s.dashboard_context_graph_time || '60', 10);
    } catch(e) {}
}).catch((e) => {
    console.warn('[FV3] Dashboard settings unavailable, using default layouts:', e);
    fv3ShowBanner(fv3I18nOr('dashboard-settings-load-failed', 'Could not load Dashboard settings, so the default layouts are shown. Try refreshing the page.'));
});

// Without the API stream there is no dockerload feed here (only the Docker page runs it), so poll docker_load.php while a preview is open
let fv3DashboardPolls = false;
let fv3LoadPolling = false;
let fv3LoadTimer = null;
const fv3OpenPreviews = new Set();
const fv3PollDockerLoad = () => {
    if (!fv3DashboardPolls || !fv3OpenPreviews.size || fv3LoadPolling) return;
    // One timer: a preview opened while an old chain's timer waits must not start a second chain
    clearTimeout(fv3LoadTimer);
    fv3LoadPolling = true;
    $.ajax({ url: '/plugins/folder.view3/server/docker_load.php', timeout: 15000 }).then((text) => {
        fv3StatsMark('sse');
        folderEvents.dispatchEvent(new CustomEvent('fv3-stats-update', { detail: { load: fv3ParseDockerLoad(text), source: 'sse' } }));
    }).always(() => {
        fv3LoadPolling = false;
        fv3LoadTimer = setTimeout(fv3PollDockerLoad, 1000);
    });
};
// A Set, not a count: a hover trigger can fire ready more than once per open
folderEvents.addEventListener('docker-tooltip-ready-end', (e) => { fv3OpenPreviews.add(e.detail.containerInfo.shortId); fv3PollDockerLoad(); });
folderEvents.addEventListener('docker-tooltip-after', (e) => fv3OpenPreviews.delete(e.detail.containerInfo.shortId));

const fv3InitDashboardStats = () => {
    if (dashboardStatsInitialized) return;
    dashboardStatsInitialized = true;
    const poll = () => { fv3DashboardPolls = true; fv3PollDockerLoad(); };
    Promise.all([fv3DetectApiWithin(), fv3LoadCpuThreads()]).then(() => {
        if (!fv3ApiAvailable || typeof fv3ConnectStats !== 'function') { poll(); return; }
        fv3ConnectStats((stat) => {
            window.fv3UsingWebSocket = true;
            folderEvents.dispatchEvent(new CustomEvent('fv3-stats-update', { detail: { stat, source: 'ws' } }));
        }, poll);
    });
};

const applyDashboardLayouts = () => {
    const layouts = ['fv3-layout-classic', 'fv3-layout-fullwidth', 'fv3-layout-accordion', 'fv3-layout-inset', 'fv3-layout-embossed'];
    const dockerTd = $('tbody#docker_view > tr.updated > td');
    const vmTd = $('tbody#vm_view > tr.updated > td');
    dockerTd.removeClass(layouts.join(' ')).addClass('fv3-layout-' + dockerDashboardLayout);
    vmTd.removeClass(layouts.join(' ')).addClass('fv3-layout-' + vmDashboardLayout);
    dockerTd.toggleClass('fv3-label-hidden', !fv3DockerShowLabel);
    vmTd.toggleClass('fv3-label-hidden', !fv3VmShowLabel);
    dockerTd.toggleClass('fv3-animate', fv3AnimationEnabled);
    vmTd.toggleClass('fv3-animate', fv3AnimationEnabled);
    dockerTd.toggleClass('fv3-collapse-padded', dockerDashboardLayout === 'fullwidth' && fv3DockerCollapseToggle);
    vmTd.toggleClass('fv3-collapse-padded', vmDashboardLayout === 'fullwidth' && fv3VmCollapseToggle);
};

const fv3InjectCollapseToggles = () => {
    document.querySelectorAll('.folder-showcase-outer').forEach(outer => {
        const expanded = outer.getAttribute('expanded') === 'true';
        const tab = outer.querySelector(':scope > span.outer');
        if (!tab) return;
        const isDocker = outer.querySelector('.folder-appname-docker') !== null;
        const enabled = isDocker ? fv3DockerCollapseToggle : fv3VmCollapseToggle;
        const isInset = outer.closest('.fv3-layout-inset') !== null;
        const isClassic = outer.closest('.fv3-layout-classic') !== null;
        const isFullwidth = outer.closest('.fv3-layout-fullwidth') !== null;
        const inner = tab.querySelector('span.inner');
        tab.classList.toggle('fv3-expanded-tab', expanded && enabled && !isClassic && !isFullwidth);
        outer.classList.toggle('fv3-collapse-enabled', isFullwidth && enabled);
        if (expanded && enabled && !isClassic && !isFullwidth) {
            if (inner) {
                inner.style.width = 'auto';
                inner.style.whiteSpace = 'nowrap';
            }
        } else {
            if (inner) {
                inner.style.width = '';
                inner.style.whiteSpace = '';
            }
        }
        if (!enabled || !expanded || isClassic) {
            outer.querySelectorAll('.fv3-collapse-toggle').forEach(el => el.remove());
            return;
        }
        if (outer.querySelector('.fv3-collapse-toggle')) return;
        const idEl = outer.querySelector('[id^="folder-id-"]');
        if (!idEl) return;
        const id = idEl.id.replace('folder-id-', '');
        const btn = document.createElement('button');
        btn.className = 'fv3-collapse-toggle';
        btn.innerHTML = '<i class="fa fa-chevron-up" aria-hidden="true"></i>';
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (isDocker) expandFolderDocker(id);
            else expandFolderVM(id);
        });
        if (isInset) {
            tab.appendChild(btn);
        } else {
            if (inner) inner.after(btn);
        }
    });
    requestAnimationFrame(() => fv3UpdateInsetBorders());
};

const fv3UpdateGreyscale = () => {
    const dockerTd = $('tbody#docker_view > tr.updated > td');
    const vmTd = $('tbody#vm_view > tr.updated > td');
    if (!fv3DockerGreyscale) {
        dockerTd.removeClass('fv3-greyscale-active');
    } else {
        dockerTd.toggleClass('fv3-greyscale-active', dockerTd.find('.folder-showcase-outer[expanded="true"]').length > 0);
    }
    if (!fv3VmGreyscale) {
        vmTd.removeClass('fv3-greyscale-active');
    } else {
        vmTd.toggleClass('fv3-greyscale-active', vmTd.find('.folder-showcase-outer[expanded="true"]').length > 0);
    }
};

const fv3UpdateInsetBorders = () => {
    requestAnimationFrame(() => {
        document.querySelectorAll('.fv3-inset-border').forEach(el => el.remove());
        document.querySelectorAll('.fv3-layout-inset .folder-showcase-outer[expanded="true"]').forEach(outer => {
            const tab = outer.querySelector(':scope > span.outer');
            const showcase = outer.querySelector('.folder-showcase');
            if (!tab || !showcase) return;
            const visibleChildren = showcase.querySelectorAll(':scope > span.outer:not([style*="display: none"])');
            if (visibleChildren.length === 0) return;

            outer.style.border = 'none';
            outer.style.outline = 'none';
            showcase.style.border = 'none';
            showcase.style.outline = 'none';

            const W = outer.offsetWidth;
            const outerRect = outer.getBoundingClientRect();
            const chevron = outer.querySelector('.fv3-collapse-toggle');
            const appname = tab.querySelector('.fv3-folder-appname');
            const state = tab.querySelector('.state');
            const icon = tab.querySelector('[id^="folder-id-"]');
            const right = (el) => el.getBoundingClientRect().right;
            const ends = [icon, state, chevron].filter(Boolean).map(right);
            // A long name ends where its span.inner cuts it (dashboard.css)
            const inner = tab.querySelector('span.inner');
            if (appname) ends.push(inner ? Math.min(right(appname), right(inner)) : right(appname));
            const tabEndX = Math.max(...ends) - outerRect.left + 4;
            const jointY = showcase.offsetTop;
            const H = jointY + showcase.offsetHeight;
            if (W <= 0 || H <= 0) return;
            const r1 = 6;
            const r2 = 8;

            const ns = 'http://www.w3.org/2000/svg';
            const svg = document.createElementNS(ns, 'svg');
            svg.classList.add('fv3-inset-border');
            svg.setAttribute('width', W + 1);
            svg.setAttribute('height', H);

            const lShape = document.createElementNS(ns, 'path');
            lShape.classList.add('fv3-inset-lshape');
            lShape.setAttribute('d', [
                `M ${r1} 0`,
                `H ${tabEndX - r1}`,
                `A ${r1} ${r1} 0 0 1 ${tabEndX} ${r1}`,
                `V ${jointY}`,
                `H ${W - r2}`,
                `A ${r2} ${r2} 0 0 1 ${W} ${jointY + r2}`,
                `V ${H - r2}`,
                `A ${r2} ${r2} 0 0 1 ${W - r2} ${H}`,
                `H ${r2}`,
                `A ${r2} ${r2} 0 0 1 0 ${H - r2}`,
                `V ${r1}`,
                `A ${r1} ${r1} 0 0 1 ${r1} 0`,
                'Z'
            ].join(' '));
            svg.appendChild(lShape);

            const inset = 6;
            const ir = 4;
            const innerBox = document.createElementNS(ns, 'rect');
            innerBox.classList.add('fv3-inset-innerbox');
            innerBox.setAttribute('x', inset);
            innerBox.setAttribute('y', jointY + inset);
            innerBox.setAttribute('width', W - inset * 2);
            innerBox.setAttribute('height', H - jointY - inset * 2);
            innerBox.setAttribute('rx', ir);
            innerBox.setAttribute('ry', ir);
            svg.appendChild(innerBox);

            outer.appendChild(svg);
        });
    });
};

let fv3FullwidthRaf = null;
const fv3FullwidthReflowSync = (onlyType) => {
    const types = onlyType ? [onlyType] : ['docker', 'vm'];
    types.forEach(type => {
        // A tile mid-draw is left to its own panel pass (fv3TileDrawer), which runs after its layout
        if (!fv3PanelsNow(type)) return;
        const tbody = type === 'docker' ? 'docker_view' : 'vm_view';
        const parentTd = $(`tbody#${tbody} > tr.updated > td`);
        const expandedOuters = $(`tbody#${tbody} .folder-showcase-outer[expanded="true"]:not(.fv3-hidden)`).toArray();
        const needsPanel = expandedOuters.filter(el => !$(el).data('fv3-panel'));
        if (needsPanel.length === 0) return;
        $(`tbody#${tbody} .folder-showcase-outer[expanded="true"]`).each(function() {
            const panel = $(this).data('fv3-panel');
            if (panel) {
                $(this).find('.folder-showcase').append(panel.children());
                panel.remove();
                $(this).removeData('fv3-panel');
            }
        });
        expandedOuters.forEach(el => {
            $(el).find('.folder-showcase').css('display', 'none');
        });
        expandedOuters.forEach((current, idx) => {
            const id = (current.className || '').match(/folder-showcase-outer-(\S+)/)?.[1];
            if (!id) return;
            const outer = $(current);
            const showcase = outer.find('.folder-showcase');
            const folderTile = outer.children('span.outer').first()[0];
            if (!folderTile) return;
            const folderTop = folderTile.getBoundingClientRect().top;
            let lastInRow = outer;
            const nextExpanded = idx < expandedOuters.length - 1 ? expandedOuters[idx + 1] : null;
            parentTd.children('.folder-showcase-outer, span.outer:not(:empty)').each(function() {
                if (this.classList.contains('fv3-fullwidth-panel')) return;
                if (nextExpanded && this === nextExpanded) return false;
                let visualEl;
                if (this.classList.contains('folder-showcase-outer')) {
                    visualEl = this.querySelector(':scope > span.outer');
                } else {
                    visualEl = this;
                }
                if (!visualEl || visualEl.offsetParent === null) return;
                if (Math.abs(visualEl.getBoundingClientRect().top - folderTop) <= 2) {
                    lastInRow = $(this);
                }
            });
            const folderName = showcase.attr('data-folder-name') || '';
            const panel = $(`<div class="fv3-fullwidth-panel" data-folder-name="${escapeHtml(folderName)}"></div>`);
            let insertAfter = lastInRow;
            while (insertAfter.next('.fv3-fullwidth-panel').length) {
                insertAfter = insertAfter.next('.fv3-fullwidth-panel');
            }
            insertAfter.after(panel);
            panel.append(showcase.children());
            outer.data('fv3-panel', panel);
        });
        $(`tbody#${tbody} .folder-showcase`).css('display', '');
    });
};
const fv3FullwidthReflow = (onlyType) => {
    if (fv3FullwidthRaf) return;
    fv3FullwidthRaf = requestAnimationFrame(() => {
        fv3FullwidthRaf = null;
        fv3FullwidthReflowSync(onlyType);
    });
};

const fv3InsetObserver = new ResizeObserver(() => {
    fv3UpdateInsetBorders();
    fv3FullwidthReflow();
});
fv3InsetObserver.observe(document.documentElement);

const fv3ShowcaseObserver = new ResizeObserver(() => fv3UpdateInsetBorders());

const fv3UpdateHidden = () => {
    const dockerChecked = $('input#apps').is(':checked');
    $('tbody#docker_view .folder-showcase-outer').each(function() {
        const isStopped = $(this).children('span.outer').hasClass('stopped');
        const shouldHide = dockerChecked && isStopped;
        $(this).toggleClass('fv3-hidden', shouldHide);
        const panel = $(this).data('fv3-panel');
        if (panel) panel.toggle(!shouldHide);
    });
    $('tbody#docker_view .folder-showcase > span.outer, tbody#docker_view .fv3-fullwidth-panel > span.outer').each(function() {
        const isStopped = $(this).hasClass('stopped');
        $(this).toggle(!(dockerChecked && isStopped));
    });
    const vmChecked = $('input#vms').is(':checked');
    $('tbody#vm_view .folder-showcase-outer').each(function() {
        const isStopped = $(this).children('span.outer').hasClass('stopped');
        const shouldHide = vmChecked && isStopped;
        $(this).toggleClass('fv3-hidden', shouldHide);
        const panel = $(this).data('fv3-panel');
        if (panel) panel.toggle(!shouldHide);
    });
    $('tbody#vm_view .folder-showcase > span.outer, tbody#vm_view .fv3-fullwidth-panel > span.outer').each(function() {
        const isStopped = $(this).hasClass('stopped');
        $(this).toggle(!(vmChecked && isStopped));
    });
    // An opened folder shown again on a full-width tile not mid-draw gets its panel now (the reflow skips hidden folders)
    fv3FullwidthReflowSync();
};

const fv3AutoWidthTiles = () => {
    document.querySelectorAll('.folder-showcase:not(:empty), .fv3-fullwidth-panel').forEach(panel => {
        const children = panel.querySelectorAll('span.outer.solid, span.outer.apps, span.outer.vms');
        if (children.length <= 3) {
            children.forEach(el => {
                el.style.width = 'auto';
                el.style.overflow = 'visible';
            });
        } else {
            children.forEach(el => {
                el.style.width = '';
                el.style.overflow = '';
            });
        }
    });
};

const fv3OnFilterChange = (type) => {
    const tbody = type === 'docker' ? 'docker_view' : 'vm_view';
    fv3InsetObserver.disconnect();
    if (fv3FullwidthRaf) { cancelAnimationFrame(fv3FullwidthRaf); fv3FullwidthRaf = null; }
    fv3UpdateHidden();
    document.querySelectorAll(`#${tbody} .folder-showcase-outer:not(.fv3-hidden)[expanded="true"] .fv3-collapse-toggle`).forEach(el => el.remove());
    requestAnimationFrame(() => { requestAnimationFrame(() => {
        fv3InjectCollapseToggles();
        fv3UpdateGreyscale();
        fv3AutoWidthTiles();
        fv3UpdateInsetBorders();
        requestAnimationFrame(() => {
            document.documentElement.style.paddingRight = '0.25px';
            fv3InsetObserver.observe(document.documentElement);
            requestAnimationFrame(() => { document.documentElement.style.paddingRight = ''; });
        });
    }); });
};
$(document).on('change', 'input#apps', () => fv3OnFilterChange('docker'));
$(document).on('change', 'input#vms', () => fv3OnFilterChange('vm'));

const fv3FullwidthExpand = (id, type) => {
    const tbody = type === 'docker' ? 'docker_view' : 'vm_view';
    const outer = $(`.folder-showcase-outer-${id}`);
    const showcase = outer.find('.folder-showcase');
    const expanded = outer.attr('expanded') === 'true';

    // A folder hidden by "hide stopped" gets no panel until it is shown again (see fv3UpdateHidden)
    if (expanded && showcase.children().length > 0 && !outer.hasClass('fv3-hidden')) {
        showcase.css('display', 'none');
        const parentTd = $(`tbody#${tbody} > tr.updated > td`);
        const folderTile = outer.children('span.outer').first()[0];
        if (!folderTile) { showcase.css('display', ''); return; }
        const folderTop = folderTile.getBoundingClientRect().top;

        let lastInRow = outer;
        parentTd.children('.folder-showcase-outer, span.outer:not(:empty)').each(function() {
            if (this.classList.contains('fv3-fullwidth-panel')) return;
            let visualEl;
            if (this.classList.contains('folder-showcase-outer')) {
                visualEl = this.querySelector(':scope > span.outer');
            } else {
                visualEl = this;
            }
            if (!visualEl) return;
            if (visualEl.offsetParent === null) return;
            if (Math.abs(visualEl.getBoundingClientRect().top - folderTop) <= 2) {
                lastInRow = $(this);
            }
        });

        const folderName = showcase.attr('data-folder-name') || '';
        const panel = $(`<div class="fv3-fullwidth-panel" data-folder-name="${escapeHtml(folderName)}"></div>`);
        if (!fv3LayoutReady[type]) panel.css('display', 'none');
        let insertAfter = lastInRow;
        while (insertAfter.next('.fv3-fullwidth-panel').length) {
            insertAfter = insertAfter.next('.fv3-fullwidth-panel');
        }
        insertAfter.after(panel);
        panel.append(showcase.children());
        outer.data('fv3-panel', panel);
    } else if (!expanded) {
        const panel = outer.data('fv3-panel');
        if (panel) {
            showcase.append(panel.children());
            panel.remove();
            outer.removeData('fv3-panel');
        }
    }
};

// One list drawer (fv3ListDrawer) per tile, each from its own data: a slow or failed read costs only its own tile
const fv3TileDrawer = (type) => fv3ListDrawer(`tbody#${type}_view > tr.updated`, async () => {
    const at = ++fv3TileDraws[type];
    fv3LayoutReady[type] = false;
    await fv3SettingsReq;
    await createFolders([type]);
    applyDashboardLayouts();
    requestAnimationFrame(() => { requestAnimationFrame(() => {
        if (at !== fv3TileDraws[type]) return;
        if ((type === 'docker' ? dockerDashboardLayout : vmDashboardLayout) === 'fullwidth') {
            $(`tbody#${type}_view .folder-showcase`).css('display', 'none');
            $(`tbody#${type}_view .folder-showcase-outer[expanded="true"]`).each(function() {
                const id = ($(this).attr('class') || '').match(/folder-showcase-outer-(\S+)/)?.[1];
                if (id) fv3FullwidthExpand(id, type);
            });
            $(`tbody#${type}_view .folder-showcase`).css('display', '');
            $(`tbody#${type}_view .fv3-fullwidth-panel`).css('display', '');
        }
        fv3LayoutReady[type] = true;
    }); });
    $('div.spinner.fixed').hide();
}, (e) => {
    console.error(`[FV3] Dashboard ${type} folders failed:`, e);
    // No panel pass follows: folders opened from now on get their panels at once
    fv3LayoutReady[type] = true;
    $('div.spinner.fixed').hide();
}, fv3Folders[type]);
const fv3DrawLists = { docker: fv3TileDrawer('docker'), vm: fv3TileDrawer('vm') };

// Unraid dashboard patches — inject folder rendering after containers/VMs render
window.loadlist_original = window.loadlist;
window.loadlist = (x) => {
    fv3DrawLists.docker.reload();
    fv3DrawLists.vm.reload();
    if($('tbody#docker_view').length > 0) {
        folderReq.docker = fv3Folders.docker.ask((ifLast) => [
            $.get('/plugins/folder.view3/server/read.php?type=docker').fail(ifLast((jq) => { jq.fv3Bannered = true; fv3ShowBanner(fv3I18nOr('docker-folders-load-failed', 'Could not load Docker folder data. Try refreshing the page.'), 'error'); })).promise(),
            $.get('/plugins/folder.view3/server/read_order.php?type=docker').promise(),
            $.get('/plugins/folder.view3/server/read_info.php?type=docker').fail(ifLast((jq) => { jq.fv3Bannered = true; fv3ShowBanner(fv3I18nOr('container-details-load-failed', 'Could not load container details. Try refreshing the page.'), 'error'); })).promise(),
            $.get('/plugins/folder.view3/server/read_unraid_order.php?type=docker').promise(),
            fv3CheckUpdates()
        ]);
    }

    if($('tbody#vm_view').length > 0) {
        folderReq.vm = fv3Folders.vm.ask((ifLast) => [
            $.get('/plugins/folder.view3/server/read.php?type=vm').fail(ifLast((jq) => { jq.fv3Bannered = true; fv3ShowBanner(fv3I18nOr('vm-folders-load-failed', 'Could not load VM folder data. Try refreshing the page.'), 'error'); })).promise(),
            $.get('/plugins/folder.view3/server/read_order.php?type=vm').promise(),
            $.get('/plugins/folder.view3/server/read_info.php?type=vm').fail(ifLast((jq) => { jq.fv3Bannered = true; fv3ShowBanner(fv3I18nOr('vm-details-load-failed', 'Could not load VM details. Try refreshing the page.'), 'error'); })).promise(),
            $.get('/plugins/folder.view3/server/read_unraid_order.php?type=vm').promise()
        ]);
    }
    if (typeof window.loadlist_original === 'function') { loadlist_original(x); }
};

// Each container's and VM's name in a span of its own, titled whole (dashboard.css ends a long one in an ellipsis); a VM's warning
// icons go on its line after it. Runs as the list lands, so a draw that fails keeps it
const fv3NameLines = () => document.querySelectorAll('tbody#docker_view > tr.updated span.outer:not(.folder-docker) > span.inner, tbody#vm_view > tr.updated span.outer:not(.folder-vm) > span.inner').forEach((inner) => {
    if (inner.querySelector(':scope > .fv3-name-line')) return;
    const line = document.createElement('span');
    const name = document.createElement('span');
    line.className = 'fv3-name-line';
    name.className = 'fv3-name';
    line.append(name);
    while (inner.firstChild && inner.firstChild.nodeName !== 'BR') (inner.firstChild.nodeName === 'I' ? line : name).append(inner.firstChild);
    inner.prepend(line);
    name.title = name.textContent.trim();
});

$.ajaxPrefilter((options, originalOptions, jqXHR) => {
    if (options.url === "/webGui/include/DashboardApps.php") fv3OnListLanded(jqXHR, () => { fv3NameLines(); fv3DrawLists.docker(); fv3DrawLists.vm(); });
});
