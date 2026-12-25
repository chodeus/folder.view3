// Shared globals used by docker.js, dashboard.js, and the advanced preview helper below.
// Defined here so Dashboard can use them too without loading docker.js.

window.fv3UsingWebSocket = window.fv3UsingWebSocket || false;

window.memToB = window.memToB || ((mem) => {
    if (typeof mem !== 'string') return 0;
    const unitMatch = mem.match(/[a-zA-Z]+/);
    const unit = unitMatch ? unitMatch[0] : 'B';
    const numPart = parseFloat(mem.replace(unit, ''));
    if (isNaN(numPart)) return 0;
    let multiplier = 1;
    switch (unit) {
        case 'Bytes': case 'B': multiplier = 1; break;
        case 'KiB': multiplier = 2 ** 10; break;
        case 'MiB': multiplier = 2 ** 20; break;
        case 'GiB': multiplier = 2 ** 30; break;
        case 'TiB': multiplier = 2 ** 40; break;
        case 'PiB': multiplier = 2 ** 50; break;
        case 'EiB': multiplier = 2 ** 60; break;
        case 'ZiB': multiplier = 2 ** 70; break;
        case 'YiB': multiplier = 2 ** 80; break;
        default: multiplier = 1;
    }
    return numPart * multiplier;
});

// Convert a byte count to a human-readable memory string (B/KiB/MiB/...).
window.bToMem = window.bToMem || ((b) => {
    if (typeof b !== 'number' || isNaN(b) || b < 0) {
        fv3DebugWarn('bToMem', `Invalid input ${b}. Returning '0 B'.`);
        return '0 B';
    }
    if (b === 0) return '0 B';

    const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB', 'EiB', 'ZiB', 'YiB'];
    let i = 0;
    let value = b;
    while (value >= 1024 && i < units.length - 1) {
        value /= 1024;
        i++;
    }
    const result = `${value.toFixed(2)} ${units[i]}`;
    return result;
});

// One container's sample from fv3-stats-update: null when the event isn't about it, zeros when docker stats left it out (stopped)
window.fv3StatSample = (detail, shortId) => {
    const { source, stat, load } = detail || {};
    let s;
    if (source === 'ws' && stat && stat.shortId === shortId) s = { cpu: stat.cpuPercent, mem: stat.mem };
    else if (source === 'sse' && load) s = load[shortId];
    else return null;
    if (!s) return { cpu: 0, mem: 0 };
    const used = memToB(s.mem[0]), limit = memToB(s.mem[1]);
    // Two decimals, as the folder rows show it: docker's own text ("9.776GiB") changes length and shifts the popup's table
    return { cpu: fv3CpuShare(s.cpu), mem: limit > 0 ? used / limit * 100 : 0, memText: fv3MemText(used, limit) };
};
// CPU text as the folder rows show it: capped at 100, always two decimals (a steady width), Unraid's decimal mark
window.fv3CpuText = (share) => fv3Decimal(`${(Number.isFinite(share) ? Math.min(share, 100) : 0).toFixed(2)}%`);
// Memory text as the folder rows show it: used / limit, in bToMem's units
window.fv3MemText = (usedB, limitB) => `${bToMem(usedB)} / ${bToMem(limitB)}`;
// That text may carry a decimal comma, so "4,33%" has to become a width of 4.33%
window.fv3CpuBarWidth = (text) => {
    const pct = parseFloat(String(text).replace(',', '.'));
    return Number.isFinite(pct) ? `${Math.min(100, Math.max(0, pct))}%` : null;
};

window.hideAllTips = window.hideAllTips || (() => {
    if (!$.tooltipster) return;
    $.each($.tooltipster.instances(), (i, instance) => instance.close());
});

// The autostart checkbox in the container's own row: on the Docker tab, for a container that Unraid manages
const fv3RowAutostart = (shortId) => document.getElementById(`${shortId}-auto`);

// The popup's switch was moved: the row's follows it, and Unraid saves that one
window.advancedAutostart = window.advancedAutostart || ((el) => {
    const m = el.target.closest('.preview-outbox')?.className.match(/preview-outbox-([a-zA-Z0-9]+)/);
    const row = m && fv3RowAutostart(m[1]);
    if (row && row.checked !== el.target.checked) $(row).siblings('.switch-button-background').click();
});

// Preview graphs: Chart.js 4 has no realtime scale, so fv3GraphLoop slides the x range (epoch ms) about 30 times a second.
// .github/scripts/preview_graph_test.js runs these outside the page
(() => {
    // Plotted a second behind now, so the newest sample has arrived
    const DELAY = 1000;
    const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];
    const pad = (n) => String(n).padStart(2, '0');
    const time = (ms) => {
        const d = new Date(ms);
        return `${d.getHours()}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    };
    const STAMP = { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' };
    // Charts fv3GraphChart built; anything an extension adds to the shared charts array is left alone
    const own = new WeakSet();

    // The settings forms allow 5–600 s; longer would put hour labels on UTC-round times in +5:30-style zones
    window.fv3GraphDuration = window.fv3GraphDuration || ((seconds) => 1000 * Math.min(600, Math.max(5, Number(seconds) || 60)));

    window.fv3GraphOptions = window.fv3GraphOptions || ((duration, now) => {
        // About six labels, on whole seconds or minutes
        const step = 1000 * (STEPS.find((s) => s * 1000 >= duration / 6) || STEPS[STEPS.length - 1]);
        return {
            // Desktop fills the fixed-height panel; the <=768px accordion in functionReady sizes the panel from the chart
            maintainAspectRatio: window.innerWidth <= 768,
            scales: {
                x: {
                    type: 'linear',
                    min: now - DELAY - duration,
                    max: now - DELAY,
                    // Chart.js counts ticks from min; these stay on round times and slide with the window
                    afterBuildTicks: (scale) => {
                        const ticks = [];
                        for (let v = Math.ceil(scale.min / step) * step; v <= scale.max; v += step) ticks.push({ value: v });
                        scale.ticks = ticks;
                    },
                    ticks: {
                        maxRotation: 0,
                        callback: (value) => time(value)
                    }
                },
                y: {
                    min: 0,
                }
            },
            interaction: {
                intersect: false,
                mode: 'index',
            },
            plugins: {
                tooltip: {
                    position: 'nearest',
                    callbacks: { title: (items) => (items.length ? new Date(items[0].parsed.x).toLocaleString(undefined, STAMP) : '') }
                }
            }
        };
    });

    // Its own options object every time: Chart.js 4 ignores later x-range changes on options two charts share
    window.fv3GraphChart = window.fv3GraphChart || ((canvas, datasets, duration) => {
        const chart = new Chart(canvas, { type: 'line', data: { datasets }, options: fv3GraphOptions(duration, Date.now()) });
        own.add(chart);
        return chart;
    });

    window.fv3GraphScroll = window.fv3GraphScroll || ((charts, series, duration, now) => {
        const max = now - DELAY;
        const min = max - duration;
        // The last point before the window stays, so the line still enters from the left edge
        for (const points of series) {
            while (points.length > 1 && points[1].x < min) points.shift();
        }
        for (const chart of charts) {
            try {
                if (!own.has(chart) || !chart.canvas || !document.body.contains(chart.canvas)) continue;
                chart.options.scales.x.min = min;
                chart.options.scales.x.max = max;
                chart.update('none');
            } catch (e) { /* chart was destroyed between ticks */ }
        }
    });

    // About 30 redraws a second, as chartjs-plugin-streaming did, so the window glides; returns the stop function
    window.fv3GraphLoop = window.fv3GraphLoop || ((getCharts, series, duration) => {
        let frame;
        let drawn = -Infinity;
        let at = Date.now();
        const draw = () => {
            at = Date.now();
            fv3GraphScroll(getCharts(), series, duration, at);
        };
        const tick = (t) => {
            // 30 ms, not 1000/30: frame times jitter, and a hair short would skip to every third frame
            if (t - drawn >= 30) {
                drawn = t;
                draw();
            }
            frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        // A hidden tab gets no frames but its stats keep arriving; without this the samples pile up until it returns
        const timer = setInterval(() => { if (Date.now() - at >= 1000) draw(); }, 1000);
        return () => {
            cancelAnimationFrame(frame);
            clearInterval(timer);
        };
    });
})();

// Tooltipster measures the inline span.hand, which is one text line tall, so aim at the icon inside it
window.fv3AimAtIcon = window.fv3AimAtIcon || ((instance, helper, position) => {
    const box = helper.origin.querySelector('.img')?.getBoundingClientRect();
    if (!box || !box.width) return position;
    const origin = helper.geo.origin.windowOffset;
    const win = helper.geo.window.size;
    // Moving toward the icon must not push a popup that fit the window past its edge
    const shift = (from, by, size, room) => (from >= 0 && from + size <= room ? Math.min(Math.max(from + by, 0), room - size) : from + by);
    if (position.side === 'top' || position.side === 'bottom') {
        position.target = Math.floor(box.left + box.width / 2);
        if (position.size.width <= win.width) {
            position.coord.left = Math.min(Math.max(Math.floor(position.target - position.size.width / 2), 0), win.width - position.size.width);
        }
        position.coord.top = shift(position.coord.top, position.side === 'top' ? box.top - origin.top : box.bottom - origin.bottom, position.size.height, win.height);
    } else {
        position.target = Math.floor(box.top + box.height / 2);
        if (position.size.height <= win.height) {
            position.coord.top = Math.min(Math.max(Math.floor(position.target - position.size.height / 2), 0), win.height - position.size.height);
        }
        position.coord.left = shift(position.coord.left, position.side === 'left' ? box.left - origin.left : box.right - origin.right, position.size.width, win.width);
    }
    return position;
});

// Variables tab helpers; .github/scripts/variables_tab_test.js runs them outside the page
(() => {
    const COMMON = ['PUID', 'PGID', 'UMASK', 'TZ', 'HOST_OS', 'HOST_HOSTNAME', 'HOST_CONTAINERNAME'];
    // Over-masking costs one click; a miss puts a secret in someone's screenshot
    const SECRET_NAME = /pass|secret|token|key|auth|credential|claim|webhook|private|cookie|session|salt|(?:^|[_-])pwd?(?:$|[_-])/i;
    const DOTS = '••••••••';
    const imageEnvCache = new Map();
    const squash = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
    const byKey = (a, b) => a.key.localeCompare(b.key, undefined, { numeric: true, sensitivity: 'base' });
    const redacts = (s) => typeof fv3RedactString === 'function' && fv3RedactString(s) !== s;

    window.fv3EnvIsSecret = (key, value, templateMask) => templateMask === true || SECRET_NAME.test(key) || redacts(value);

    // Any secret-looking NAME= or --flag hides the whole text: quoted values make partial masking leak
    window.fv3EnvParamsSecret = (text) => {
        const s = String(text);
        const names = [...s.matchAll(/([A-Za-z0-9_.-]+)=/g), ...s.matchAll(/(?:^|[\s'"=])--?([A-Za-z][A-Za-z0-9_-]*)/g)].map((m) => m[1]);
        return names.some((n) => SECRET_NAME.test(n)) || redacts(s);
    };

    // Set for this container (template order first), Common (pinned last), and values identical to the image's own
    window.fv3EnvGroups = (env, imageEnv, templateVars) => {
        const tpl = Array.isArray(templateVars) ? templateVars : [];
        const order = new Map(tpl.map((v, i) => [v.target, i]));
        const fromImage = new Set(Array.isArray(imageEnv) ? imageEnv : []);
        const groups = { main: [], common: [], image: [] };
        for (const entry of Array.isArray(env) ? env : []) {
            if (typeof entry !== 'string') continue;
            const eq = entry.indexOf('=');
            const key = eq < 0 ? entry : entry.slice(0, eq);
            const value = eq < 0 ? '' : entry.slice(eq + 1);
            const t = order.has(key) ? tpl[order.get(key)] : null;
            const row = { key, value, label: t?.name && squash(t.name) !== squash(key) ? t.name : '', secret: fv3EnvIsSecret(key, value, t?.mask) };
            if (COMMON.includes(key)) groups.common.push(row);
            else if (t || !fromImage.has(entry)) groups.main.push(row);
            else groups.image.push(row);
        }
        groups.main.sort((a, b) => (order.get(a.key) ?? Infinity) - (order.get(b.key) ?? Infinity) || byKey(a, b));
        groups.common.sort((a, b) => COMMON.indexOf(a.key) - COMMON.indexOf(b.key));
        groups.image.sort(byKey);
        return groups;
    };

    // From the labels Compose puts on every container it creates (docker/compose pkg/api/labels.go)
    window.fv3EnvComposeRows = (labels) => {
        const l = labels && typeof labels === 'object' ? labels : {};
        if (!l['com.docker.compose.project']) return [];
        const list = (v) => String(v ?? '').split(',').map((s) => s.trim());
        return [
            { key: 'compose-project', fallback: 'Project', values: [l['com.docker.compose.project']] },
            { key: 'compose-service', fallback: 'Service', values: [l['com.docker.compose.service']] },
            { key: 'compose-files', fallback: 'Compose files', values: list(l['com.docker.compose.project.config_files']) },
            { key: 'compose-env-files', fallback: 'Env files', values: list(l['com.docker.compose.project.environment_file']) },
            { key: 'compose-folder', fallback: 'Folder', values: [l['com.docker.compose.project.working_dir']] },
            // "service:condition:restart,…" (docker/compose pkg/compose/create.go)
            { key: 'compose-depends-on', fallback: 'Depends on', values: list(l['com.docker.compose.depends_on']).map((d) => d.split(':')[0]) }
        ].map((r) => ({ ...r, values: r.values.filter((v) => typeof v === 'string' && v !== '') })).filter((r) => r.values.length);
    };

    // Every attached network (NetworkMode's first); everything else only when it differs from Docker's default
    window.fv3EnvRuntimeRows = (info) => {
        const hc = info?.HostConfig || {};
        const rows = [];
        const mode = typeof hc.NetworkMode === 'string' ? hc.NetworkMode : '';
        const nets = info?.NetworkSettings?.Networks && typeof info.NetworkSettings.Networks === 'object' ? info.NetworkSettings.Networks : {};
        const names = [...new Set([mode, ...Object.keys(nets).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))])].filter(Boolean);
        if (names.length) {
            const ipOf = (n) => nets[n]?.IPAddress || nets[n]?.GlobalIPv6Address || '';
            rows.push({ key: 'runtime-network', fallback: 'Network', values: names.map((n) => (ipOf(n) ? `${n} · ${ipOf(n)}` : n)), personal: true });
        }
        const gpus = (Array.isArray(hc.DeviceRequests) ? hc.DeviceRequests : [])
            .filter((r) => Array.isArray(r?.Capabilities) && r.Capabilities.some((c) => Array.isArray(c) && c.includes('gpu')))
            .map((r) => r.Count === -1 ? fv3I18nOr('runtime-gpu-all', 'All GPUs') : (Array.isArray(r.DeviceIDs) && r.DeviceIDs.length ? r.DeviceIDs.join(', ') : String(r.Count)));
        if (hc.Runtime === 'nvidia') gpus.unshift('nvidia');
        if (gpus.length) rows.push({ key: 'runtime-gpu', fallback: 'GPU', values: gpus });
        if (typeof hc.Runtime === 'string' && hc.Runtime !== '' && !['runc', 'nvidia'].includes(hc.Runtime)) rows.push({ key: 'runtime-oci', fallback: 'OCI runtime', values: [hc.Runtime] });
        if (typeof hc.CpusetCpus === 'string' && hc.CpusetCpus !== '') rows.push({ key: 'runtime-cpu-pinning', fallback: 'CPU pinning', values: [hc.CpusetCpus] });
        const devices = (Array.isArray(hc.Devices) ? hc.Devices : []).map((d) => d.PathOnHost === d.PathInContainer ? String(d.PathOnHost) : `${d.PathOnHost} → ${d.PathInContainer}`);
        if (devices.length) rows.push({ key: 'runtime-devices', fallback: 'Devices', values: devices });
        if (hc.Privileged === true) rows.push({ key: 'runtime-privileged', fallback: 'Privileged', values: [fv3I18nOr('yes', 'Yes')] });
        if (hc.Memory > 0) rows.push({ key: 'runtime-memory', fallback: 'Memory limit', values: [bToMem(hc.Memory)] });
        if (Array.isArray(hc.CapAdd) && hc.CapAdd.length) rows.push({ key: 'runtime-capabilities', fallback: 'Capabilities', values: [hc.CapAdd.join(', ')] });
        const restart = hc.RestartPolicy?.Name;
        if (typeof restart === 'string' && restart !== '' && restart !== 'no') {
            const retries = hc.RestartPolicy.MaximumRetryCount;
            rows.push({ key: 'runtime-restart', fallback: 'Restart policy', values: [restart === 'on-failure' && retries > 0 ? `${restart} (${retries})` : restart] });
        }
        return rows;
    };

    // Masked values are never written into the page until revealed
    window.fv3EnvPanelHtml = (ct, state) => {
        const text = (s) => escapeHtml(String(s));
        if (state.loading) return `<div class="fv3-env-note">${text(fv3I18nOr('env-loading', 'Loading…'))}</div>`;
        const incognito = state.incognito === true;
        const hidden = fv3I18nOr('incognito-hidden', '[hidden]');
        const heading = (label) => `<div class="fv3-env-heading">${text(label)}</div>`;
        const reveal = (id, open) => {
            const label = text(open ? fv3I18nOr('env-hide-value', 'Hide value') : fv3I18nOr('env-show-value', 'Show value'));
            return `<a href="#" class="fv3-env-reveal" data-fv3-env-reveal="${text(id)}" role="button" aria-label="${label}" title="${label}"><i class="fa fa-${open ? 'eye-slash' : 'eye'}" aria-hidden="true"></i></a>`;
        };
        const row = (r, dim) => {
            const masked = incognito || (r.secret && !state.revealed.has(`env:${r.key}`));
            const value = masked ? DOTS : r.value === '' ? fv3I18nOr('env-empty', '(empty)') : r.value;
            return `<div class="fv3-env-row${dim ? ' fv3-env-dim' : ''}"><div class="fv3-env-name"><span class="fv3-env-key">${text(r.key)}</span>`
                + (r.label ? `<span class="fv3-env-label">${text(r.label)}</span>` : '')
                + `</div><div class="fv3-env-cell"><span class="fv3-env-value${masked || r.value === '' ? ' fv3-env-muted' : ''}">${text(value)}</span>`
                + (r.secret && !incognito ? reveal(`env:${r.key}`, !masked) : '') + '</div></div>';
        };
        const params = (label, value, id) => {
            const secret = value !== '' && fv3EnvParamsSecret(value);
            const masked = secret && !state.revealed.has(`params:${id}`);
            const shown = value === '' ? fv3I18nOr('env-params-none', 'None') : incognito ? hidden : masked ? DOTS : value;
            return heading(label) + `<div class="fv3-env-cell"><div class="fv3-env-code${value === '' || masked || incognito ? ' fv3-env-muted' : ''}">${text(shown)}</div>`
                + (secret && !incognito ? reveal(`params:${id}`, !masked) : '') + '</div>';
        };
        const props = (rows, personal) => rows.map((r) => `<div class="fv3-env-row"><span class="fv3-env-prop">${text(fv3I18nOr(r.key, r.fallback))}</span>`
            + `<span class="fv3-env-value">${(incognito && (personal || r.personal) ? [hidden] : r.values).map(text).join('<br>')}</span></div>`).join('');

        const groups = fv3EnvGroups(ct.info?.Config?.Env, state.imageEnv, ct.info?.template?.variables);
        let html = heading(fv3I18nOr('variables', 'Variables'));
        if (!groups.main.length && !groups.common.length) html += `<div class="fv3-env-note">${text(fv3I18nOr('env-none', 'No variables set'))}</div>`;
        html += groups.main.map((r) => row(r, false)).join('');
        if (groups.common.length) html += `<div class="fv3-env-group">${text(fv3I18nOr('env-common', 'Common'))}</div>` + groups.common.map((r) => row(r, false)).join('');
        const tpl = ct.info?.template;
        if (tpl) {
            html += params(fv3I18nOr('extra-parameters', 'Extra Parameters'), typeof tpl.extraParams === 'string' ? tpl.extraParams : '', 'extra');
            if (typeof tpl.postArgs === 'string' && tpl.postArgs !== '') html += params(fv3I18nOr('post-arguments', 'Post Arguments'), tpl.postArgs, 'post');
        }
        const compose = fv3EnvComposeRows(ct.Labels ?? ct.info?.Config?.Labels);
        if (compose.length) html += heading(fv3I18nOr('compose', 'Compose')) + props(compose, true);
        const runtime = fv3EnvRuntimeRows(ct.info);
        if (runtime.length) html += heading(fv3I18nOr('runtime', 'Runtime')) + props(runtime, false);
        if (groups.image.length) {
            const label = state.showImage ? fv3I18nOr('env-image-hide', 'Hide image defaults') : fv3I18nOr('env-image-show', 'Show $1 image defaults', groups.image.length);
            html += `<a href="#" class="fv3-env-more" role="button" aria-expanded="${state.showImage === true}"><i class="fa fa-chevron-${state.showImage ? 'down' : 'right'}" aria-hidden="true"></i> ${text(label)}</a>`;
            if (state.showImage) html += groups.image.map((r) => row(r, true)).join('');
        }
        // One grid for every row, so the name column sizes to the longest name across all sections
        return `<div class="fv3-env-list">${html}</div>`;
    };

    // One request per image per page; a failed one leaves the cache so the next view asks again
    window.fv3ImageEnv = (imageId) => {
        if (!imageEnvCache.has(imageId)) {
            const request = Promise.resolve($.get('/plugins/folder.view3/server/read_image_env.php', { image: imageId })).then((raw) => {
                const env = fv3SafeParse(raw, null)?.env;
                if (!Array.isArray(env)) throw new Error('read_image_env.php returned no env list');
                return env;
            });
            request.catch(() => imageEnvCache.delete(imageId));
            imageEnvCache.set(imageId, request);
        }
        return imageEnvCache.get(imageId);
    };

    // One per popup: the tab's state, its redraws and its clicks
    window.fv3EnvTab = (ct) => {
        const state = { revealed: new Set(), showImage: false, imageEnv: undefined, loading: false };
        let $panel = null;
        const render = () => { if ($panel) $panel.html(fv3EnvPanelHtml(ct, { ...state, incognito: !!window.fv3Incognito })); };
        const show = () => {
            if (state.imageEnv === undefined && !state.loading && typeof ct.ImageID === 'string') {
                state.loading = true;
                fv3ImageEnv(ct.ImageID)
                    .then((env) => { state.imageEnv = env; }, (e) => fv3DebugWarn('variablesTab', ct.shortId, 'image defaults unavailable:', fv3FailReason(e)))
                    .then(() => { state.loading = false; render(); });
            }
            render();
        };
        return {
            bind($el) {
                $panel = $el;
                // stopPropagation: the redraw detaches the clicked link, so tooltipster's click-outside check would close the popup
                $panel.on('click', '.fv3-env-reveal', function (e) {
                    e.preventDefault();
                    e.stopPropagation();
                    if (window.fv3Incognito) return;
                    const id = this.getAttribute('data-fv3-env-reveal');
                    if (state.revealed.has(id)) state.revealed.delete(id); else state.revealed.add(id);
                    render();
                    $panel.find(`[data-fv3-env-reveal="${CSS.escape(id)}"]`).trigger('focus');
                }).on('click', '.fv3-env-more', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    state.showImage = !state.showImage;
                    render();
                    $panel.find('.fv3-env-more').trigger('focus');
                });
            },
            show,
            // Redrawn on re-open only while it is the active tab: incognito may have changed meanwhile
            refresh() { if ($panel && $panel.attr('aria-hidden') === 'false') show(); },
            // A revealed value never outlives the popup
            close() { if (state.revealed.size) { state.revealed.clear(); render(); } }
        };
    };
})();

/**
 * Attaches the FolderView3 advanced preview (tooltipster popup with CPU/MEM graphs)
 * to a given trigger element. Called from docker.js and dashboard.js.
 */
window.fv3AttachAdvancedPreview = function({ triggerEl, ct, folder, id, container_name_in_folder }) {
    if (!triggerEl || (triggerEl.length !== undefined && triggerEl.length === 0)) { return; }
    if (!$.fn.tooltipster) {
        fv3DebugWarn('fv3AttachAdvancedPreview', 'tooltipster plugin not loaded on this page; aborting');
        return;
    }

    let CPU = []; let MEM = []; let charts = []; let tootltipObserver; let tooltipResizeObserver; let chartHeightGuards = []; let stopGraphs; let blankClicks; let tooltipBuilt = false;
    fv3Debug('createFolder', id, container_name_in_folder, 'Initialized CPU, MEM, charts, tootltipObserver for tooltip.');

    const envTab = fv3EnvTab(ct);

    // fv3GraphLoop redraws; a sample only needs recording
    const pushChartData = (cpuVal, memVal) => {
        const now = Date.now();
        CPU.push({ x: now, y: cpuVal });
        MEM.push({ x: now, y: memVal });
    };

    const statsListener = (e) => {
        let sample;
        try {
            sample = fv3StatSample(e.detail, ct.shortId);
        } catch (error) {
            sample = { cpu: 0, mem: 0 };
        }
        if (!sample) return;
        pushChartData(sample.cpu, sample.mem);
        // fv3- classes, not Unraid's cpu-<id>/mem-<id>: its Docker page handler divides by a different count and would overwrite them
        if (sample.memText) {
            $(`.preview-outbox-${ct.shortId} span.fv3-cpu-${ct.shortId}`).text(fv3CpuText(sample.cpu));
            $(`.preview-outbox-${ct.shortId} span.fv3-mem-${ct.shortId}`).text(sample.memText);
        }
    };

    fv3Debug('createFolder', id, ct.shortId, 'tooltip_trigger_element is valid. Initializing tooltipster.');
    $(triggerEl).tooltipster({
        interactive: true,
        theme: ['tooltipster-docker-folder'],
        trigger: (folder.settings.context_trigger===1 ? 'hover' : 'click') || 'click',
        zIndex: 99998,
        functionPosition: fv3AimAtIcon,
        functionBefore: function(instance, helper) {
            const origin = helper.origin;

            fv3Debug('tooltipster', ct.shortId, 'functionBefore', instance, helper, origin);
            fv3Debug('tooltipster', ct.shortId, 'folder settings', {...folder.settings});

            fv3Debug('tooltipster', ct.shortId, 'Dispatching docker-tooltip-before event.');
            folderEvents.dispatchEvent(new CustomEvent('docker-tooltip-before', {detail: {
                folder: folder,
                id: id,
                containerInfo: ct,
                origin: origin,
                charts: charts,
                stats: {
                    CPU: CPU,
                    MEM: MEM
                }
            }}));

            fv3Debug('tooltipster', ct.shortId, 'functionBefore completed. Allowing tooltip to proceed by default.');
        },
        functionReady: function(instance, helper) {
            const triggerOriginEl = helper.origin;
            const tooltipDomEl = helper.tooltip;

            const $loadIcon = $(`i#load-${ct.info.Name}`);
            if ($loadIcon.length) {
                const liveRunning = $loadIcon.hasClass('started') || $loadIcon.hasClass('paused');
                const livePaused = $loadIcon.hasClass('paused');
                const iconName = liveRunning ? (livePaused ? 'pause' : 'play') : 'square';
                const stateClass = liveRunning ? (livePaused ? 'paused' : 'started') : 'stopped';
                const colorClass = liveRunning ? (livePaused ? 'orange-text' : 'green-text') : 'red-text';
                const stateText = liveRunning ? (livePaused ? $.i18n('paused') : $.i18n('started')) : $.i18n('stopped');
                $(`.preview-outbox-${ct.shortId} .preview-actual-name i`, tooltipDomEl)
                    .attr('class', `fa fa-${iconName} ${stateClass} ${colorClass}`);
                $(`.preview-outbox-${ct.shortId} .preview-actual-name .state`, tooltipDomEl)
                    .text(' ' + stateText);

                const actionItems = [];
                if (liveRunning && !livePaused) {
                    if (ct.info.State.WebUi) actionItems.push(`<li><a href="${escapeHtml(ct.info.State.WebUi)}" target="_blank"><i class="fa fa-globe" aria-hidden="true"></i> ${$.i18n('webui')}</a></li>`);
                    if (ct.info.State.TSWebUi) actionItems.push(`<li><a href="${escapeHtml(ct.info.State.TSWebUi)}" target="_blank"><i class="fa fa-shield" aria-hidden="true"></i> ${$.i18n('tailscale-webui')}</a></li>`);
                    actionItems.push(`<li><a onclick="event.preventDefault(); openTerminal('docker', ${fv3JsArg(ct.info.Name)}, ${fv3JsArg(ct.info.Shell)});"><i class="fa fa-terminal" aria-hidden="true"></i> ${$.i18n('console')}</a></li>`);
                }
                if (!liveRunning) {
                    actionItems.push(`<li><a onclick="event.preventDefault(); eventControl({action:'start', container:'${ct.shortId}'}, 'loadlist');"><i class="fa fa-play" aria-hidden="true"></i> ${$.i18n('start')}</a></li>`);
                } else if (livePaused) {
                    actionItems.push(`<li><a onclick="event.preventDefault(); eventControl({action:'resume', container:'${ct.shortId}'}, 'loadlist');"><i class="fa fa-play" aria-hidden="true"></i> ${$.i18n('resume')}</a></li>`);
                } else {
                    actionItems.push(`<li><a onclick="event.preventDefault(); eventControl({action:'stop', container:'${ct.shortId}'}, 'loadlist');"><i class="fa fa-stop" aria-hidden="true"></i> ${$.i18n('stop')}</a></li>`);
                    actionItems.push(`<li><a onclick="event.preventDefault(); eventControl({action:'pause', container:'${ct.shortId}'}, 'loadlist');"><i class="fa fa-pause" aria-hidden="true"></i> ${$.i18n('pause')}</a></li>`);
                }
                if (liveRunning) {
                    actionItems.push(`<li><a onclick="event.preventDefault(); eventControl({action:'restart', container:'${ct.shortId}'}, 'loadlist');"><i class="fa fa-refresh" aria-hidden="true"></i> ${$.i18n('restart')}</a></li>`);
                }
                actionItems.push(`<li><a onclick="event.preventDefault(); openTerminal('docker', ${fv3JsArg(ct.info.Name)}, '.log');"><i class="fa fa-navicon" aria-hidden="true"></i> ${$.i18n('logs')}</a></li>`);
                if (ct.info.template) actionItems.push(`<li><a onclick="event.preventDefault(); editContainer(${fv3JsArg(ct.info.Name)}, ${fv3JsArg(ct.info.template.path)});"><i class="fa fa-wrench" aria-hidden="true"></i> ${$.i18n('edit')}</a></li>`);
                actionItems.push(`<li><a onclick="event.preventDefault(); rmContainer(${fv3JsArg(ct.info.Name)}, '${ct.shortImageId}', '${ct.shortId}');"><i class="fa fa-trash" aria-hidden="true"></i> ${$.i18n('remove')}</a></li>`);
                $(`.preview-outbox-${ct.shortId} .action-left ul.fa-ul`, tooltipDomEl).html(actionItems.join(''));
            }

            fv3Debug('tooltipster', ct.shortId, 'functionReady. Instance:', instance, "Helper:", helper, "Trigger Origin Element:", triggerOriginEl[0], "Tooltip DOM Element:", tooltipDomEl[0]);
            fv3Debug('tooltipster', ct.shortId, 'Dispatching docker-tooltip-ready-start event.');

            folderEvents.dispatchEvent(new CustomEvent('docker-tooltip-ready-start', {detail: {
                folder: folder,
                id: id,
                containerInfo: ct,
                origin: triggerOriginEl,
                tooltip: tooltipDomEl,
                charts,
                stats: {
                    CPU,
                    MEM
                }
            }}));

            let diabled = [];
            let active = 0;
            const graphDuration = fv3GraphDuration(folder.settings.context_graph_time);
            fv3Debug('tooltipster', ct.shortId, 'Chart.js options:', fv3GraphOptions(graphDuration, Date.now()), "Graph mode setting:", folder.settings.context_graph);

            charts = [];
            switch (folder.settings.context_graph) {
                case 0:
                    fv3Debug('tooltipster', ct.shortId, 'Graph mode 0 (None).');
                    diabled = [0, 1, 2];
                    active = 3;
                    break;
                case 2:
                    fv3Debug('tooltipster', ct.shortId, 'Graph mode 2 (Split). Creating CPU and MEM charts.');
                    diabled = [0];
                    active = 1;
                    try {
                        charts.push(fv3GraphChart($(`.cpu-graph-${ct.shortId} > canvas`, tooltipDomEl).get(0), [ { label: 'CPU', data: CPU, borderColor: getComputedStyle(document.documentElement).getPropertyValue('--folder-view3-graph-cpu'), backgroundColor: getComputedStyle(document.documentElement).getPropertyValue('--folder-view3-graph-cpu'), tension: 0.4, pointRadius: 0, borderWidth: 1 } ], graphDuration));
                        charts.push(fv3GraphChart($(`.mem-graph-${ct.shortId} > canvas`, tooltipDomEl).get(0), [ { label: fv3I18nOr('mem', 'MEM'), data: MEM, borderColor: getComputedStyle(document.documentElement).getPropertyValue('--folder-view3-graph-mem'), backgroundColor: getComputedStyle(document.documentElement).getPropertyValue('--folder-view3-graph-mem'), tension: 0.4, pointRadius: 0, borderWidth: 1 } ], graphDuration));
                         fv3Debug('tooltipster', ct.shortId, 'Split charts created. CPU canvas:', $(`.cpu-graph-${ct.shortId} > canvas`, tooltipDomEl).get(0), "MEM canvas:", $(`.mem-graph-${ct.shortId} > canvas`, tooltipDomEl).get(0));
                    } catch(e) {
                        fv3DebugWarn('tooltipster', ct.shortId, 'Error creating split charts:', e);
                    }
                    break;
                case 3:
                     fv3Debug('tooltipster', ct.shortId, 'Graph mode 3 (CPU only). Creating CPU chart.');
                    diabled = [0, 2];
                    active = 1;
                    try {
                        charts.push(fv3GraphChart($(`.cpu-graph-${ct.shortId} > canvas`, tooltipDomEl).get(0), [ { label: 'CPU', data: CPU, borderColor: getComputedStyle(document.documentElement).getPropertyValue('--folder-view3-graph-cpu'), backgroundColor: getComputedStyle(document.documentElement).getPropertyValue('--folder-view3-graph-cpu'), tension: 0.4, pointRadius: 0, borderWidth: 1 } ], graphDuration));
                         fv3Debug('tooltipster', ct.shortId, 'CPU chart created. Canvas:', $(`.cpu-graph-${ct.shortId} > canvas`, tooltipDomEl).get(0));
                    } catch(e) {
                         fv3DebugWarn('tooltipster', ct.shortId, 'Error creating CPU chart:', e);
                    }
                    break;
                case 4:
                    fv3Debug('tooltipster', ct.shortId, 'Graph mode 4 (MEM only). Creating MEM chart.');
                    diabled = [0, 1];
                    active = 2;
                    try {
                        charts.push(fv3GraphChart($(`.mem-graph-${ct.shortId} > canvas`, tooltipDomEl).get(0), [ { label: fv3I18nOr('mem', 'MEM'), data: MEM, borderColor: getComputedStyle(document.documentElement).getPropertyValue('--folder-view3-graph-mem'), backgroundColor: getComputedStyle(document.documentElement).getPropertyValue('--folder-view3-graph-mem'), tension: 0.4, pointRadius: 0, borderWidth: 1 } ], graphDuration));
                        fv3Debug('tooltipster', ct.shortId, 'MEM chart created. Canvas:', $(`.mem-graph-${ct.shortId} > canvas`, tooltipDomEl).get(0));
                    } catch(e) {
                        fv3DebugWarn('tooltipster', ct.shortId, 'Error creating MEM chart:', e);
                    }
                    break;
                case 1:
                default:
                    fv3Debug('tooltipster', ct.shortId, 'Graph mode 1 (Combined) or default. Creating combined chart.');
                    diabled = [1, 2];
                    active = 0;
                    try {
                        charts.push(fv3GraphChart($(`.comb-graph-${ct.shortId} > canvas`, tooltipDomEl).get(0), [
                                { label: 'CPU', data: CPU, borderColor: getComputedStyle(document.documentElement).getPropertyValue('--folder-view3-graph-cpu'), backgroundColor: getComputedStyle(document.documentElement).getPropertyValue('--folder-view3-graph-cpu'), tension: 0.4, pointRadius: 0, borderWidth: 1 },
                                { label: fv3I18nOr('mem', 'MEM'), data: MEM, borderColor: getComputedStyle(document.documentElement).getPropertyValue('--folder-view3-graph-mem'), backgroundColor: getComputedStyle(document.documentElement).getPropertyValue('--folder-view3-graph-mem'), tension: 0.4, pointRadius: 0, borderWidth: 1 }
                        ], graphDuration));
                        fv3Debug('tooltipster', ct.shortId, 'Combined chart created. Canvas:', $(`.comb-graph-${ct.shortId} > canvas`, tooltipDomEl).get(0));
                    } catch(e) {
                         fv3DebugWarn('tooltipster', ct.shortId, 'Error creating combined chart:', e);
                    }
                    break;
            };
            fv3Debug('tooltipster', ct.shortId, `Tab states: disabled=${diabled}, active=${active}. Charts array length: ${charts.length}`);
            if (stopGraphs) stopGraphs();
            stopGraphs = charts.length ? fv3GraphLoop(() => charts, [CPU, MEM], graphDuration) : undefined;

            fv3Debug('tooltipster', ct.shortId, 'canvas check', {
                comb: $(`.comb-graph-${ct.shortId} > canvas`, tooltipDomEl).length,
                cpu: $(`.cpu-graph-${ct.shortId} > canvas`, tooltipDomEl).length,
                mem: $(`.mem-graph-${ct.shortId} > canvas`, tooltipDomEl).length
            });

            tootltipObserver = new MutationObserver((mutationList, observer) => {
                fv3Debug('tooltipObserver', ct.shortId, 'Mutation observed for CPU text.', mutationList);
                for (const mutation of mutationList) {
                    const width = fv3CpuBarWidth(mutation.target.textContent);
                    if (width) $(`.preview-outbox-${ct.shortId} span.fv3-cpu-bar-${ct.shortId}`, tooltipDomEl).css('width', width);
                }
            });

            const cpuTextElement = $(`.preview-outbox-${ct.shortId} span.fv3-cpu-${ct.shortId}`, tooltipDomEl).get(0);
            if (cpuTextElement) {
                tootltipObserver.observe(cpuTextElement, {childList: true});
                fv3Debug('tooltipster', ct.shortId, 'tootltipObserver observing CPU text element.', cpuTextElement);
            } else {
                fv3DebugWarn('tooltipster', ct.shortId, 'CPU text element for tootltipObserver not found.');
            }

            const $autostart = $(`.preview-outbox-${ct.shortId} .status-autostart`, tooltipDomEl), $autostartBox = $autostart.children('input[type="checkbox"]');
            const rowAutostart = fv3RowAutostart(ct.shortId);
            // No row to save it through: the Dashboard, and a Compose or third-party container, which Unraid does not autostart
            if (!rowAutostart) $autostart.text(ct.info.State.manager !== 'dockerman' ? '\u2013' : $.i18n(ct.info.State.Autostart === false ? 'off' : 'on'));
            else if (tooltipBuilt) $autostartBox.switchButton('option', 'checked', rowAutostart.checked);
            else $autostartBox.switchButton({ labels_placement: 'right', off_label: $.i18n('off'), on_label: $.i18n('on'), checked: rowAutostart.checked }).on('change', advancedAutostart);

            // Every opening shows the same elements again
            if (!tooltipBuilt) {
                tooltipBuilt = true;
                fv3Debug('tooltipster', ct.shortId, 'Initializing tabs for tooltip content.');
                envTab.bind($(`.preview-outbox-${ct.shortId} .info-env`, tooltipDomEl));
                $(`.preview-outbox-${ct.shortId} .info-section`, tooltipDomEl).tabs({
                    heightStyle: 'auto',
                    disabled: diabled,
                    active: active,
                    activate: (event, ui) => { if (ui.newPanel.hasClass('info-env')) envTab.show(); }
                });
                // Tooltipster sized the popup while the disabled graph tabs still showed
                instance.reposition();
            }
            envTab.refresh();

            if (window.innerWidth <= 768) {
                fv3Debug('tooltipster', ct.shortId, 'Mobile detected — applying hybrid accordion layout.');
                const $secondRow = $(`.preview-outbox-${ct.shortId} .second-row`, tooltipDomEl);
                const $actionInfo = $secondRow.children('.action-info');
                const $infoSection = $secondRow.children('.info-section');
                const $infoCt = $actionInfo.children('.info-ct');

                const $actionsDetails = $(`<details class="fv3-mobile-details" open><summary>${fv3I18nOr('quick-actions', 'Quick Actions')}</summary></details>`);
                $actionInfo.before($actionsDetails);
                $actionsDetails.append($actionInfo);

                const $graphDetails = $(`<details class="fv3-mobile-details"><summary>${fv3I18nOr('graph-details', 'Graph & Details')}</summary></details>`);
                $infoSection.before($graphDetails);
                $graphDetails.append($infoSection);

                $secondRow.append($infoCt);

                const $allDetails = $secondRow.find('.fv3-mobile-details');
                $allDetails.on('toggle', function () {
                    chartHeightGuards.forEach(id => clearTimeout(id));
                    chartHeightGuards = [];

                    if (this.open) {
                        $allDetails.not(this).each(function () { this.open = false; });
                        $(this).find('canvas').each(function () {
                            const canvas = this;
                            const container = canvas.parentElement;
                            requestAnimationFrame(() => {
                                if (!document.body.contains(canvas)) return;
                                const chart = Chart.getChart(canvas);
                                if (chart) {
                                    chart.resize();
                                    chart.update();
                                }
                                container.style.height = 'auto';
                                const guardId = setTimeout(() => {
                                    if (document.body.contains(container)) {
                                        container.style.height = 'auto';
                                    }
                                }, 1100);
                                chartHeightGuards.push(guardId);
                            });
                        });
                    }
                });

                let resizeTimer;
                tooltipResizeObserver = new ResizeObserver(() => {
                    clearTimeout(resizeTimer);
                    resizeTimer = setTimeout(() => {
                        try {
                            $(triggerEl).tooltipster('reposition');
                        } catch(e) {}
                    }, 150);
                });
                tooltipResizeObserver.observe($(`.preview-outbox-${ct.shortId}`, tooltipDomEl).get(0));
            }

            // Either source arrives on the bus, whichever connects later; a repeat add of the same listener is a no-op
            folderEvents.addEventListener('fv3-stats-update', statsListener);
            fv3Debug('tooltipster', ct.shortId, 'Listening for fv3-stats-update.');

            // Tooltipster closes on a click inside <body>; one in the blank space below the page's content lands on <html>.
            // So does a drag between the popup and that space (text being selected): press and release must both land on <html>
            const html = document.documentElement;
            let blank = false;
            blankClicks = new AbortController();
            const heard = { capture: true, signal: blankClicks.signal };
            html.addEventListener('mousedown', (e) => { blank = e.target === html; }, heard);
            html.addEventListener('mouseup', (e) => { blank = blank && e.target === html; }, heard);
            html.addEventListener('click', (e) => { if (blank && e.target === html) instance.close(); }, heard);

            if (fv3Incognito) fv3IncognitoScrubTooltip($(tooltipDomEl)[0], ct.info.Name);

            fv3Debug('tooltipster', ct.shortId, 'Dispatching docker-tooltip-ready-end event.');
            folderEvents.dispatchEvent(new CustomEvent('docker-tooltip-ready-end', {detail: {
                folder: folder,
                id: id,
                containerInfo: ct,
                origin: triggerOriginEl,
                tooltip: tooltipDomEl,
                charts,
                tootltipObserver,
                stats: {
                    CPU,
                    MEM
                }
            }}));
        },
        functionAfter: function(instance, helper) {
            const origin = helper.origin;
            fv3Debug('tooltipster', ct.shortId, 'functionAfter. Instance:', instance, "Helper:", helper, "Origin:", origin);
            fv3Debug('tooltipster', ct.shortId, 'Dispatching docker-tooltip-after event.');
            folderEvents.dispatchEvent(new CustomEvent('docker-tooltip-after', {detail: {
                folder: folder,
                id: id,
                containerInfo: ct,
                origin: origin,
                charts,
                tootltipObserver,
                stats: {
                    CPU,
                    MEM
                }
            }}));
            folderEvents.removeEventListener('fv3-stats-update', statsListener);
            fv3Debug('tooltipster', ct.shortId, 'Removed stats listener.');
            blankClicks?.abort();
            blankClicks = undefined;
            if (stopGraphs) stopGraphs();
            stopGraphs = undefined;
            for (const chart of charts) {
                chart.destroy();
            }
            fv3Debug('tooltipster', ct.shortId, `Destroyed ${charts.length} charts.`);
            charts = [];
            if (tootltipObserver) {
                tootltipObserver.disconnect();
                tootltipObserver = undefined;
                fv3Debug('tooltipster', ct.shortId, 'Disconnected and cleared tootltipObserver.');
            }
            if (tooltipResizeObserver) {
                tooltipResizeObserver.disconnect();
                tooltipResizeObserver = undefined;
            }
            chartHeightGuards.forEach(id => clearTimeout(id));
            chartHeightGuards = [];
            envTab.close();
        },
       content: $(`
            <div class="preview-outbox preview-outbox-${ct.shortId}">
                <div class="first-row">
                    <div class="preview-name">
                        <div class="preview-img"><img src="${escapeHtml(ct.Labels?.['net.unraid.docker.icon'] || '/plugins/dynamix.docker.manager/images/question.png')}" class="img folder-img" onerror='this.onerror=null;this.src="/plugins/dynamix.docker.manager/images/question.png"'></div>
                        <div class="preview-actual-name">
                            <span class="blue-text appname">${escapeHtml(ct.info.Name)}</span><br>
                            <i class="fa fa-${ct.info.State.Running ? (ct.info.State.Paused ? 'pause' : 'play') : 'square'} ${ct.info.State.Running ? (ct.info.State.Paused ? 'paused' : 'started') : 'stopped'} ${ct.info.State.Running ? (ct.info.State.Paused ? 'orange-text' : 'green-text') : 'red-text'}"></i>
                            <span class="state"> ${ct.info.State.Running ? (ct.info.State.Paused ? $.i18n('paused') : $.i18n('started')) : $.i18n('stopped')}</span>
                        </div>
                    </div>
                    <table class="preview-status">
                        <thead class="status-header"><tr><th class="status-header-version">${$.i18n('version')}</th><th class="status-header-stats">${fv3I18nOr('cpu-mem', 'CPU/MEM')}</th><th class="status-header-autostart">${$.i18n('autostart')}</th></tr></thead>
                        <tbody><tr>
                            <td><div class="status-version">${ct.info.State.manager === 'composeman' ? `<span class="folder-update-text"><i class="fa fa-docker fa-fw"></i> ${$.i18n('compose')}</span>` : ct.info.State.manager !== 'dockerman' ? `<span class="folder-update-text"><i class="fa fa-docker fa-fw"></i> ${$.i18n('third-party')}</span>` : !fv3HasUpdate(ct) ? `<span class="green-text folder-update-text"><i class="fa fa-check fa-fw"></i>${$.i18n('up-to-date')}</span><br><a class="exec" onclick="hideAllTips(); updateContainer(${fv3JsArg(ct.info.Name)});"><span style="white-space:nowrap;"><i class="fa fa-cloud-download fa-fw"></i>${$.i18n('force-update')}</span></a>` : `<span class="orange-text folder-update-text" style="white-space:nowrap;"><i class="fa fa-flash fa-fw"></i>${$.i18n('update-ready')}</span><br><a class="exec" onclick="hideAllTips(); updateContainer(${fv3JsArg(ct.info.Name)});"><span style="white-space:nowrap;"><i class="fa fa-cloud-download fa-fw"></i>${$.i18n('apply-update')}</span></a>`}<br><i class="fa fa-info-circle fa-fw"></i> ${escapeHtml(ct.info.Config.Image.split(':').pop())}</div></td>
                            <td><div class="status-stats"><span class="fv3-cpu-${ct.shortId}">0%</span><div class="usage-disk mm"><span class="fv3-cpu-bar-${ct.shortId}" style="width: 0%;"></span><span></span></div><br><span class="fv3-mem-${ct.shortId}">0 / 0</span></div></td>
                            <td><div class="status-autostart"><input type="checkbox" style="display:none" class="staus-autostart-checkbox" name="preview-autostart-${ct.shortId}"></div></td>
                        </tr></tbody>
                    </table>
                </div>
                <div class="second-row">
                    <div class="action-info">
                        <div class="action">
                            <div class="action-left">
                                <ul class="fa-ul">
                                    ${(ct.info.State.Running && !ct.info.State.Paused) ?
                                        `${ct.info.State.WebUi ? `<li><a href="${escapeHtml(ct.info.State.WebUi)}" target="_blank"><i class="fa fa-globe" aria-hidden="true"></i> ${$.i18n('webui')}</a></li>` : ''}
                                         ${ct.info.State.TSWebUi ? `<li><a href="${escapeHtml(ct.info.State.TSWebUi)}" target="_blank"><i class="fa fa-shield" aria-hidden="true"></i> ${$.i18n('tailscale-webui')}</a></li>` : ''}
                                         <li><a onclick="event.preventDefault(); openTerminal('docker', ${fv3JsArg(ct.info.Name)}, ${fv3JsArg(ct.info.Shell)});"><i class="fa fa-terminal" aria-hidden="true"></i> ${$.i18n('console')}</a></li>`
                                    : ''}
                                    ${!ct.info.State.Running ? `<li><a onclick="event.preventDefault(); eventControl({action:'start', container:'${ct.shortId}'}, 'loadlist');"><i class="fa fa-play" aria-hidden="true"></i> ${$.i18n('start')}</a></li>` :
                                        `${ct.info.State.Paused ? `<li><a onclick="event.preventDefault(); eventControl({action:'resume', container:'${ct.shortId}'}, 'loadlist');"><i class="fa fa-play" aria-hidden="true"></i> ${$.i18n('resume')}</a></li>` :
                                            `<li><a onclick="event.preventDefault(); eventControl({action:'stop', container:'${ct.shortId}'}, 'loadlist');"><i class="fa fa-stop" aria-hidden="true"></i> ${$.i18n('stop')}</a></li>
                                             <li><a onclick="event.preventDefault(); eventControl({action:'pause', container:'${ct.shortId}'}, 'loadlist');"><i class="fa fa-pause" aria-hidden="true"></i> ${$.i18n('pause')}</a></li>`}
                                    <li><a onclick="event.preventDefault(); eventControl({action:'restart', container:'${ct.shortId}'}, 'loadlist');"><i class="fa fa-refresh" aria-hidden="true"></i> ${$.i18n('restart')}</a></li>`}
                                    <li><a onclick="event.preventDefault(); openTerminal('docker', ${fv3JsArg(ct.info.Name)}, '.log');"><i class="fa fa-navicon" aria-hidden="true"></i> ${$.i18n('logs')}</a></li>
                                    ${ct.info.template ? `<li><a onclick="event.preventDefault(); editContainer(${fv3JsArg(ct.info.Name)}, ${fv3JsArg(ct.info.template.path)});"><i class="fa fa-wrench" aria-hidden="true"></i> ${$.i18n('edit')}</a></li>` : ''}
                                    <li><a onclick="event.preventDefault(); rmContainer(${fv3JsArg(ct.info.Name)}, '${ct.shortImageId}', '${ct.shortId}');"><i class="fa fa-trash" aria-hidden="true"></i> ${$.i18n('remove')}</a></li>
                                </ul>
                            </div>
                            <div class="action-right">
                                <ul class="fa-ul">
                                    ${ct.info.ReadMe ? `<li><a href="${escapeHtml(ct.info.ReadMe)}" target="_blank"><i class="fa fa-book" aria-hidden="true"></i> ${$.i18n('read-me-first')}</a></li>` : ''}
                                    ${ct.info.Project ? `<li><a href="${escapeHtml(ct.info.Project)}" target="_blank"><i class="fa fa-life-ring" aria-hidden="true"></i> ${$.i18n('project-page')}</a></li>` : ''}
                                    ${ct.info.Support ? `<li><a href="${escapeHtml(ct.info.Support)}" target="_blank"><i class="fa fa-question" aria-hidden="true"></i> ${$.i18n('support')}</a></li>` : ''}
                                    ${ct.info.registry ? `<li><a href="${escapeHtml(ct.info.registry)}" target="_blank"><i class="fa fa-info-circle" aria-hidden="true"></i> ${$.i18n('more-info')}</a></li>` : ''}
                                    ${ct.info.DonateLink ? `<li><a href="${escapeHtml(ct.info.DonateLink)}" target="_blank"><i class="fa fa-usd" aria-hidden="true"></i> ${$.i18n('donate')}</a></li>` : ''}
                                </ul>
                            </div>
                        </div>
                        <div class="info-ct">
                            <span class="container-id">${$.i18n('container-id')}: ${ct.shortId}</span><br>
                            <span class="repo">${$.i18n('by')}: <a target="_blank" ${ct.info.registry ? `href="${escapeHtml(ct.info.registry)}"` : ''} >${escapeHtml(ct.info.Config.Image.split(':').shift())}</a></span>
                        </div>
                    </div>
                    <div class="info-section">
                        <ul class="info-tabs">
                            <li><a class="tabs-graph localURL" href="#comb-graph-${ct.shortId}">${$.i18n('graph')}</a></li>
                            <li><a class="tabs-cpu-graph localURL" href="#cpu-graph-${ct.shortId}">${$.i18n('cpu-graph')}</a></li>
                            <li><a class="tabs-mem-graph localURL" href="#mem-graph-${ct.shortId}">${$.i18n('mem-graph')}</a></li>
                            <li><a class="tabs-ports localURL" href="#info-ports-${ct.shortId}">${$.i18n('port-mappings')}</a></li>
                            <li><a class="tabs-volumes localURL" href="#info-volumes-${ct.shortId}">${$.i18n('volume-mappings')}</a></li>
                            <li><a class="tabs-env localURL" href="#info-env-${ct.shortId}">${fv3I18nOr('variables', 'Variables')}</a></li>
                        </ul>
                        <div class="comb-graph-${ct.shortId} comb-stat-graph" id="comb-graph-${ct.shortId}" style="display: none;"><canvas></canvas></div>
                        <div class="cpu-graph-${ct.shortId} cpu-stat-graph" id="cpu-graph-${ct.shortId}" style="display: none;"><canvas></canvas></div>
                        <div class="mem-graph-${ct.shortId} mem-stat-graph" id="mem-graph-${ct.shortId}" style="display: none;"><canvas></canvas></div>
                        <div class="info-ports" id="info-ports-${ct.shortId}" style="display: none;">${ct.info.Ports?.length > 10 ? (`<span class="info-ports-more" style="display: none;">${ct.info.Ports?.map(e=>`${e.PrivateIP ? escapeHtml(e.PrivateIP) + ':' : ''}${escapeHtml(e.PrivatePort)}/${escapeHtml((e.Type||'').toUpperCase())} <i class="fa fa-arrows-h"></i> ${e.PublicIP ? escapeHtml(e.PublicIP) + ':' : ''}${escapeHtml(e.PublicPort)}`).join('<br>') || ''}<br><a onclick="event.preventDefault(); $(this).parent().css('display', 'none').siblings('.info-ports-less').css('display', 'inline')">${$.i18n('compress')}</a></span><span class="info-ports-less">${ct.info.Ports?.slice(0,10).map(e=>`${e.PrivateIP ? escapeHtml(e.PrivateIP) + ':' : ''}${escapeHtml(e.PrivatePort)}/${escapeHtml((e.Type||'').toUpperCase())} <i class="fa fa-arrows-h"></i> ${e.PublicIP ? escapeHtml(e.PublicIP) + ':' : ''}${escapeHtml(e.PublicPort)}`).join('<br>') || ''}<br><a onclick="event.preventDefault(); $(this).parent().css('display', 'none').siblings('.info-ports-more').css('display', 'inline')">${$.i18n('expand')}</a></span>`) : (`<span class="info-ports-mono">${ct.info.Ports?.map(e=>`${e.PrivateIP ? escapeHtml(e.PrivateIP) + ':' : ''}${escapeHtml(e.PrivatePort)}/${escapeHtml((e.Type||'').toUpperCase())} <i class="fa fa-arrows-h"></i> ${e.PublicIP ? escapeHtml(e.PublicIP) + ':' : ''}${escapeHtml(e.PublicPort)}`).join('<br>') || ''}</span>`)}</div>
                        <div class="info-volumes" id="info-volumes-${ct.shortId}" style="display: none;">${ct.Mounts?.filter(e => e.Type==='bind').length > 10 ? (`<span class="info-volumes-more" style="display: none;">${ct.Mounts?.filter(e => e.Type==='bind').map(e=>`${escapeHtml(e.Destination)} <i class="fa fa-arrows-h"></i> ${escapeHtml(e.Source)}`).join('<br>') || ''}<br><a onclick="event.preventDefault(); $(this).parent().css('display', 'none').siblings('.info-volumes-less').css('display', 'inline')">${$.i18n('compress')}</a></span><span class="info-volumes-less">${ct.Mounts?.filter(e => e.Type==='bind').slice(0,10).map(e=>`${escapeHtml(e.Destination)} <i class="fa fa-arrows-h"></i> ${escapeHtml(e.Source)}`).join('<br>') || ''}<br><a onclick="event.preventDefault(); $(this).parent().css('display', 'none').siblings('.info-volumes-more').css('display', 'inline')">${$.i18n('expand')}</a></span>`) : (`<span class="info-volumes-mono">${ct.Mounts?.filter(e => e.Type==='bind').map(e=>`${escapeHtml(e.Destination)} <i class="fa fa-arrows-h"></i> ${escapeHtml(e.Source)}`).join('<br>') || ''}</span>`)}</div>
                        <div class="info-env" id="info-env-${ct.shortId}" style="display: none;"></div>
                    </div>
                </div>
            </div>
        `)
    });
};
