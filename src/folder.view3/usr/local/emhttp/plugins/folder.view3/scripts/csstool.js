/* CSS Tool — FolderView3 settings page CSS customization */
(function() {
    const API = '/plugins/folder.view3/server';
    let cssConfig = {};
    let cssDefaults = {};
    let currentScope = 'global';
    let dirty = false;
    // The last load: 'read', 'damaged' (css-config.json holds no config, a Reset or an import replaces it) or 'failed'
    let loading = Promise.resolve('failed');
    let fv3ThemeName = null;
    window.fv3IsCssDirty = () => dirty;
    window.fv3ResetCssDirty = () => { dirty = false; loadConfig(); };

    const varMeta = {
        /* ===== Global — shared across all pages ===== */
        'fv3-accent-color': { type: 'text', group: 'colors', label: 'Accent color', desc: 'Active tabs, highlights, active toggle border\nFormat: #hex, rgba(), var(--name), color name' },
        'fv3-surface-tint': { type: 'text', group: 'colors', label: 'Surface tint', desc: 'Subtle background tint on section headers and panels\nFormat: rgba(r,g,b,a) or #hex' },
        'fv3-hover-bg': { type: 'text', group: 'colors', label: 'Hover background', desc: 'Background highlight when hovering rows and buttons\nFormat: rgba(r,g,b,a) or #hex' },
        'fv3-border': { type: 'text', group: 'colors', label: 'Border', desc: 'General border color used throughout the plugin\nFormat: 1px solid rgba(r,g,b,a) or 1px solid #hex' },
        'fv3-folder-name-bg': { type: 'text', group: 'colors', label: 'Folder name bg', desc: 'Background behind the folder name text\nFormat: rgba(r,g,b,a) or #hex' },
        'fv3-folder-name-color': { type: 'text', group: 'colors', label: 'Folder name color', desc: 'Folder name text color in table rows and dashboard\nFormat: #hex, rgba(), inherit' },
        'fv3-appname-color': { type: 'text', group: 'colors', label: 'App name color', desc: 'Container/VM name text color in folder previews\nFormat: #hex, rgba(), inherit' },
        'fv3-folder-icon-size': { type: 'dimension', group: 'dimensions', label: 'Folder icon size', desc: 'Size of the folder icon in the row\nRange: 24px – 96px', min: 24, max: 96, unit: 'px' },
        'fv3-folder-name-size': { type: 'text', group: 'dimensions', label: 'Folder name size', desc: 'Folder name font size\nFormat: 1.4rem, 14px, inherit' },
        'fv3-folder-name-weight': { type: 'text', group: 'dimensions', label: 'Folder name weight', desc: 'Folder name font weight\nFormat: bold, 600, normal, inherit' },

        /* ===== Docker & VM — table row styling ===== */
        'fv3-toggle-color': { type: 'color', group: 'controls', label: 'Toggle button color', desc: 'Folder chevron dropdown button color\nFormat: #hex', pages: ['docker', 'vm'] },
        'fv3-toggle-hover-color': { type: 'color', group: 'controls', label: 'Toggle hover color', desc: 'Chevron button color on hover\nFormat: #hex', pages: ['docker', 'vm'] },
        'fv3-chevron-color': { type: 'text', group: 'controls', label: 'Chevron color', desc: 'Folder expand/collapse chevron color\nFormat: #hex, rgba(), inherit', pages: ['docker', 'vm'] },
        'fv3-chevron-size': { type: 'dimension', group: 'controls', label: 'Chevron button size', desc: 'Font size of the folder expand/collapse chevron\nRange: 8px – 24px', pages: ['docker', 'vm'], min: 8, max: 24, unit: 'px' },
        'fv3-folder-row-border-width': { type: 'text', group: 'rows', label: 'Folder row border width', desc: 'Border widths on folder name cell (top right bottom left)\nFormat: 1px 4px 1px 4px or 0', pages: ['docker', 'vm'] },
        'fv3-folder-row-border-color': { type: 'text', group: 'rows', label: 'Folder row border color', desc: 'Border color on folder name cell\nFormat: #hex, rgba()', pages: ['docker', 'vm'] },
        'fv3-folder-row-radius': { type: 'text', group: 'rows', label: 'Folder row radius', desc: 'Border-radius on folder name and preview cells\nFormat: 4px, 0', pages: ['docker', 'vm'] },
        'fv3-folder-row-padding': { type: 'text', group: 'rows', label: 'Folder row padding', desc: 'Padding inside folder name cell\nFormat: 8px 6px', pages: ['docker', 'vm'] },
        'fv3-preview-row-border-width': { type: 'text', group: 'rows', label: 'Preview row border width', desc: 'Border widths on preview strip (top right bottom left)\nFormat: 1px 1px 1px 4px or 0', pages: ['docker', 'vm'] },
        'fv3-preview-row-border-color': { type: 'text', group: 'rows', label: 'Preview row border color', desc: 'Border color on preview strip\nFormat: #hex, rgba()', pages: ['docker', 'vm'] },
        'fv3-row-bg': { type: 'text', group: 'rows', label: 'Row background', desc: 'Background of the odd rows in the Docker and VM lists\nFormat: rgba(r,g,b,a), #hex, or transparent', pages: ['docker', 'vm'] },
        'fv3-row-alt-bg': { type: 'text', group: 'rows', label: 'Row alt background', desc: 'Background of the even rows in the VM list, and in the Docker list on Unraid 7.1 and later\nFormat: rgba(r,g,b,a), #hex, or transparent', pages: ['docker', 'vm'] },
        'fv3-folder-name-min-width': { type: 'dimension', group: 'dimensions', label: 'Folder name min width', desc: 'Minimum width of folder name cell\nRange: 100px – 400px', pages: ['docker', 'vm'], min: 100, max: 400, unit: 'px' },
        'fv3-folder-preview-bg': { type: 'text', group: 'preview', label: 'Preview background', desc: 'Background of the folder preview area\nFormat: rgba(r,g,b,a) or #hex', pages: ['docker', 'vm'] },
        'fv3-preview-icon-size': { type: 'dimension', group: 'preview', label: 'Preview icon size', desc: 'Size of container/VM icons in folder preview\nRange: 16px – 64px', pages: ['docker', 'vm'], min: 16, max: 64, unit: 'px' },
        'fv3-appname-size': { type: 'text', group: 'preview', label: 'App name size', desc: 'Container/VM name font size in folder previews\nFormat: 1.2rem, 12px, inherit', pages: ['docker', 'vm'], noSwatch: true },
        'fv3-preview-border-color': { type: 'text', group: 'preview', label: 'Preview border', desc: 'Default preview area border color (overridden by per-folder setting)\nFormat: #hex, rgba(), currentColor', pages: ['docker', 'vm'] },
        'fv3-vertical-bars-color': { type: 'text', group: 'preview', label: 'Vertical bars', desc: 'Default vertical divider bar color (overridden by per-folder setting)\nFormat: #hex, rgba(), currentColor', pages: ['docker', 'vm'] },
        'fv3-separator-color': { type: 'text', group: 'preview', label: 'Separator color', desc: 'Default row separator color in expand mode (overridden by per-folder setting)\nFormat: #hex, rgba()', pages: ['docker', 'vm'] },
        'fv3-scrollbar-color': { type: 'text', group: 'preview', label: 'Scrollbar color', desc: 'Scrollbar thumb in scroll-overflow folders\nFormat: rgba(r,g,b,a) or #hex', pages: ['docker', 'vm'] },
        'folder-view3-graph-cpu': { type: 'color', group: 'graphs', label: 'Graph CPU color', desc: 'CPU usage graph line color\nFormat: #hex', pages: ['docker'] },
        'folder-view3-graph-mem': { type: 'color', group: 'graphs', label: 'Graph memory color', desc: 'Memory usage graph line color\nFormat: #hex', pages: ['docker'] },

        /* ===== Dashboard — panel and layout styling ===== */
        'fv3-appname-max-width': { type: 'dimension', group: 'dimensions', label: 'Folder name max width', desc: 'How wide a folder\'s name can get before it is cut short, in the Classic, Inset and Embossed layouts\nRange: 60px – 300px', pages: ['dashboard'], min: 60, max: 300, unit: 'px' },
        'fv3-panel-border': { type: 'text', group: 'panels', label: 'Panel border', desc: 'Fullwidth/accordion expanded panel border\nFormat: rgba(r,g,b,a) or #hex', pages: ['dashboard'] },
        'fv3-panel-bg': { type: 'text', group: 'panels', label: 'Panel background', desc: 'Fullwidth/accordion expanded panel background\nFormat: rgba(r,g,b,a) or #hex', pages: ['dashboard'] },
        'fv3-tab-active-bg': { type: 'text', group: 'panels', label: 'Active tab bg', desc: 'Dashboard expanded tab background\nFormat: rgba(r,g,b,a) or #hex', pages: ['dashboard'] },
        'fv3-tab-active-border': { type: 'text', group: 'panels', label: 'Active tab border', desc: 'Dashboard expanded tab border\nFormat: rgba(r,g,b,a) or #hex', pages: ['dashboard'] },
        'fv3-showcase-bg': { type: 'text', group: 'panels', label: 'Showcase background', desc: 'Background of non-empty showcase area\nFormat: rgba(r,g,b,a) or #hex', pages: ['dashboard'] },
        'fv3-inset-bg': { type: 'text', group: 'inset', label: 'Inset panel bg', desc: 'Inset layout outer panel background\nFormat: rgba(r,g,b,a), #hex, or transparent', pages: ['dashboard'] },
        'fv3-inset-fill': { type: 'text', group: 'inset', label: 'Inset L-shape fill', desc: 'Inset layout SVG L-shape fill color\nFormat: rgba(r,g,b,a) or #hex', pages: ['dashboard'] },
        'fv3-inset-border-color': { type: 'text', group: 'inset', label: 'Inset border', desc: 'Inset layout panel border color\nFormat: rgba(r,g,b,a) or #hex', pages: ['dashboard'] },
        'fv3-inset-showcase-fill': { type: 'text', group: 'inset', label: 'Inset showcase fill', desc: 'Inset showcase area fill\nFormat: rgba(r,g,b,a) or #hex', pages: ['dashboard'] },
        'fv3-inset-showcase-border': { type: 'text', group: 'inset', label: 'Inset showcase border', desc: 'Inset showcase area border\nFormat: rgba(r,g,b,a) or #hex', pages: ['dashboard'] },
        'fv3-embossed-border': { type: 'text', group: 'embossed', label: 'Embossed border', desc: 'Embossed layout outer border\nFormat: rgba(r,g,b,a) or #hex', pages: ['dashboard'] },
        'fv3-embossed-accent': { type: 'text', group: 'embossed', label: 'Embossed accent', desc: 'Embossed layout accent highlight\nFormat: rgba(r,g,b,a) or #hex', pages: ['dashboard'] },
        'fv3-embossed-bg': { type: 'text', group: 'embossed', label: 'Embossed background', desc: 'Embossed layout outer panel background\nFormat: rgba(r,g,b,a), #hex, or transparent', pages: ['dashboard'] },
        'fv3-embossed-inner-border': { type: 'text', group: 'embossed', label: 'Embossed inner border', desc: 'Embossed layout inner panel border\nFormat: rgba(r,g,b,a) or #hex', pages: ['dashboard'] },
        'fv3-embossed-inner-bg': { type: 'text', group: 'embossed', label: 'Embossed inner bg', desc: 'Embossed layout inner panel background\nFormat: rgba(r,g,b,a), #hex, or transparent', pages: ['dashboard'] }
    };

    const presets = [
        {
            name: 'Default',
            values: {}
        },
        {
            name: 'Orange Accent',
            values: {
                'fv3-accent-color': '#f97316',
                'fv3-appname-color': '#fb923c',
                'fv3-toggle-color': '#f97316',
                'fv3-toggle-hover-color': '#fb923c',
                'fv3-embossed-accent': '#f97316',
                'fv3-chevron-color': '#f97316',
                'fv3-preview-border-color': '#f97316',
                'fv3-vertical-bars-color': 'rgba(249,115,22,0.4)',
                'fv3-separator-color': 'rgba(249,115,22,0.3)',
                'folder-view3-graph-cpu': '#f97316',
                'folder-view3-graph-mem': '#eab308',
                'fv3-folder-name-weight': 'bold',
                'fv3-folder-row-border-width': '1px 4px 1px 4px',
                'fv3-folder-row-border-color': 'rgba(249,115,22,0.4)',
                'fv3-folder-row-radius': '4px',
                'fv3-folder-row-padding': '8px 6px',
                'fv3-preview-row-border-width': '1px 1px 1px 4px',
                'fv3-preview-row-border-color': 'rgba(249,115,22,0.3)'
            }
        },
        {
            name: 'Blue Accent',
            values: {
                'fv3-accent-color': '#3b82f6',
                'fv3-appname-color': '#60a5fa',
                'fv3-toggle-color': '#3b82f6',
                'fv3-toggle-hover-color': '#60a5fa',
                'fv3-embossed-accent': '#3b82f6',
                'fv3-chevron-color': '#3b82f6',
                'fv3-preview-border-color': '#3b82f6',
                'fv3-vertical-bars-color': 'rgba(59,130,246,0.4)',
                'fv3-separator-color': 'rgba(59,130,246,0.3)',
                'folder-view3-graph-cpu': '#3b82f6',
                'folder-view3-graph-mem': '#8b5cf6',
                'fv3-folder-name-weight': 'bold',
                'fv3-folder-row-border-width': '1px 4px 1px 4px',
                'fv3-folder-row-border-color': 'rgba(59,130,246,0.4)',
                'fv3-folder-row-radius': '4px',
                'fv3-folder-row-padding': '8px 6px',
                'fv3-preview-row-border-width': '1px 1px 1px 4px',
                'fv3-preview-row-border-color': 'rgba(59,130,246,0.3)'
            }
        },
        {
            name: 'Green Accent',
            values: {
                'fv3-accent-color': '#22c55e',
                'fv3-appname-color': '#4ade80',
                'fv3-toggle-color': '#22c55e',
                'fv3-toggle-hover-color': '#4ade80',
                'fv3-embossed-accent': '#22c55e',
                'fv3-chevron-color': '#22c55e',
                'fv3-preview-border-color': '#22c55e',
                'fv3-vertical-bars-color': 'rgba(34,197,94,0.4)',
                'fv3-separator-color': 'rgba(34,197,94,0.3)',
                'folder-view3-graph-cpu': '#22c55e',
                'folder-view3-graph-mem': '#06b6d4',
                'fv3-folder-name-weight': 'bold',
                'fv3-folder-row-border-width': '1px 4px 1px 4px',
                'fv3-folder-row-border-color': 'rgba(34,197,94,0.4)',
                'fv3-folder-row-radius': '4px',
                'fv3-folder-row-padding': '8px 6px',
                'fv3-preview-row-border-width': '1px 1px 1px 4px',
                'fv3-preview-row-border-color': 'rgba(34,197,94,0.3)'
            }
        },
        {
            name: 'Muted',
            values: {
                'fv3-accent-color': '#9ca3af',
                'fv3-appname-color': '#d1d5db',
                'fv3-toggle-color': '#9ca3af',
                'fv3-toggle-hover-color': '#d1d5db',
                'fv3-embossed-accent': '#9ca3af',
                'fv3-chevron-color': '#9ca3af',
                'fv3-preview-border-color': '#9ca3af',
                'fv3-vertical-bars-color': 'rgba(156,163,175,0.3)',
                'fv3-separator-color': 'rgba(156,163,175,0.2)',
                'fv3-panel-border': 'rgba(128,128,128,0.15)',
                'fv3-panel-bg': 'rgba(128,128,128,0.05)',
                'folder-view3-graph-cpu': '#6b7280',
                'folder-view3-graph-mem': '#9ca3af',
                'fv3-folder-name-weight': 'bold',
                'fv3-folder-row-border-width': '1px 4px 1px 4px',
                'fv3-folder-row-border-color': 'rgba(156,163,175,0.3)',
                'fv3-folder-row-radius': '4px',
                'fv3-folder-row-padding': '8px 6px',
                'fv3-preview-row-border-width': '1px 1px 1px 4px',
                'fv3-preview-row-border-color': 'rgba(156,163,175,0.2)'
            }
        }
    ];

    // Built-in preset names are stored identities; translate them for display only
    var presetLabelKeys = { 'Default': 'css-preset-default', 'Orange Accent': 'css-preset-orange', 'Blue Accent': 'css-preset-blue', 'Green Accent': 'css-preset-green', 'Muted': 'css-preset-muted' };
    function presetLabel(name) {
        return presetLabelKeys[name] ? fv3I18nOr(presetLabelKeys[name], name) : name;
    }

    var pageLabelKeys = { dashboard: ['css-dashboard-scope', 'Dashboard'], docker: ['css-docker-scope', 'Docker'], vm: ['css-vm-scope', 'VM'], settings: ['settings', 'Settings'] };
    function pageLabel(page) {
        return pageLabelKeys[page] ? fv3I18nOr(pageLabelKeys[page][0], pageLabelKeys[page][1]) : page;
    }

    // Tags the text with its key so the page's late i18n pass fixes it if the pack loads after this render
    function i18nText(el, key, fallback) {
        el.textContent = fv3I18nOr(key, fallback);
        el.setAttribute('data-i18n', key);
    }
    function i18nSpan(key, fallback, attrs) {
        return '<span' + (attrs ? ' ' + attrs : '') + ' data-i18n="' + key + '">' + escapeAttr(fv3I18nOr(key, fallback)) + '</span>';
    }

    function customCssKey(scope) {
        return scope === 'global' ? 'custom_css' : 'custom_css_' + scope;
    }

    function updateCssLabel() {
        var label = document.getElementById('fv3-css-scope-label');
        if (!label) return;
        var names = { global: ['css-scope-global-label', 'Global (all pages)'], dashboard: ['dashboard-only', 'Dashboard only'], docker: ['docker-only', 'Docker only'], vm: ['vm-only', 'VM only'] };
        var name = names[currentScope] || names.global;
        i18nText(label, name[0], name[1]);
    }

    function getVal(varName) {
        const scope = cssConfig[currentScope] || {};
        if (scope[varName] !== undefined) return scope[varName];
        const globalVars = cssConfig.global || {};
        if (globalVars[varName] !== undefined) return globalVars[varName];
        if (_selectedPreset && _selectedPreset !== 'Default') {
            var allP = presets.concat(cssConfig.custom_presets || []);
            var sel = allP.find(function(p) { return p.name === _selectedPreset; });
            if (sel && sel.values[varName] !== undefined) return sel.values[varName];
        }
        return cssDefaults[varName] || '';
    }

    function setVal(varName, value) {
        if (!cssConfig[currentScope] || Array.isArray(cssConfig[currentScope])) cssConfig[currentScope] = {};
        cssConfig[currentScope][varName] = value;
        dirty = true;
        document.documentElement.style.setProperty('--' + varName, value);
    }

    function isColor(val) {
        return /^#[0-9a-fA-F]{3,8}$/.test(val);
    }

    // Empties a list for the caller to fill, and returns what then puts the focus back where it was, by data-fv3-focus or else by place
    function emptied(list) {
        const places = () => Array.from(list.querySelectorAll('[data-fv3-focus]')).filter(el => !el.disabled && el.style.display !== 'none');
        // Unraid's swal gives the focus back to window.previousActiveElement when it closes
        const behind = !!document.activeElement?.closest('.sweet-alert');
        const had = behind ? window.previousActiveElement : document.activeElement;
        const at = places().indexOf(had);
        list.innerHTML = '';
        return () => {
            const now = places();
            const place = at < 0 ? null : now.find(el => el.dataset.fv3Focus === had.dataset.fv3Focus) || now[Math.min(at, now.length - 1)];
            if (place && behind) window.previousActiveElement = place;
            else place?.focus({ preventScroll: true });
        };
    }

    function redraw(list, fill) {
        const refocus = emptied(list);
        fill();
        refocus();
    }

    const toggleStyles = [
        { id: 'default', label: 'Unraid Default', desc: 'Standard Unraid toggle switch' },
        { id: 'flat', label: 'Flat', desc: 'Flat minimal with square knob' },
        { id: 'rounded', label: 'Pill Small', desc: 'Small rounded pill with circular knob' },
        { id: 'material', label: 'Material', desc: 'Thin track with floating circle' },
        { id: 'pill', label: 'Pill', desc: 'Wide rounded with sliding circle' }
    ];

    const toggleStyle = () => toggleStyles.find(style => style.id === cssConfig.toggle_style)?.id || 'default';

    function renderTogglePicker() {
        var container = document.getElementById('fv3-toggle-picker');
        if (!container) return;
        const current = toggleStyle();

        redraw(container, () => toggleStyles.forEach(function(style) {
            var card = document.createElement('div');
            card.className = 'fv3-toggle-option' + (style.id === current ? ' active' : '');
            card.title = fv3I18nOr('toggle-style-' + style.id + '-desc', style.desc);
            card.setAttribute('data-i18n', '[title]toggle-style-' + style.id + '-desc');
            card.dataset.fv3Focus = style.id;
            card.setAttribute('aria-pressed', style.id === current);
            card.setAttribute('aria-labelledby', 'fv3-toggle-style-' + style.id);
            fv3ActAsButton(card);

            var preview = document.createElement('div');
            preview.className = 'fv3-toggle-option-preview';

            if (style.id === 'default') {
                preview.innerHTML =
                    '<div style="display:inline-flex;align-items:center;gap:4px;margin-right:8px">' +
                    '<div style="width:25px;height:11px;background:#555;border-radius:2px;position:relative"><div style="width:12px;height:11px;background:#999;border-radius:2px;position:absolute;left:-1px"></div></div>' +
                    '<span style="font-size:10px;opacity:0.5">' + escapeAttr(fv3I18nOr('off', 'Off')) + '</span></div>' +
                    '<div style="display:inline-flex;align-items:center;gap:4px">' +
                    '<div style="width:25px;height:11px;background:#486dba;border-radius:2px;position:relative"><div style="width:12px;height:11px;background:#e8e8e8;border-radius:2px;position:absolute;left:14px"></div></div>' +
                    '<span style="font-size:10px;opacity:0.5">' + escapeAttr(fv3I18nOr('on', 'On')) + '</span></div>';
            } else {
                var cls = 'fv3-toggle-preview fv3-toggle-preview-' + style.id;
                preview.innerHTML =
                    '<span class="' + cls + '"></span>' +
                    '<span class="' + cls + ' checked"></span>';
            }
            var label = document.createElement('div');
            label.className = 'fv3-toggle-option-label';
            label.id = 'fv3-toggle-style-' + style.id;
            i18nText(label, 'toggle-style-' + style.id, style.label);
            card.appendChild(label);
            card.appendChild(preview);

            card.addEventListener('click', function() {
                cssConfig.toggle_style = style.id;
                dirty = true;
                fv3DrawSwitches(style.id);
                renderTogglePicker();
                saveConfig(true);
            });

            container.appendChild(card);
        }));
    }

    function renderVariables() {
        const container = document.getElementById('fv3-var-list');
        if (!container) return;
        let lastGroup = '';

        redraw(container, () => Object.entries(varMeta).forEach(([varName, meta]) => {
            if (currentScope === 'global' && meta.pages) return;
            if (currentScope !== 'global' && (!meta.pages || !meta.pages.includes(currentScope))) return;
            if (meta.group !== lastGroup) {
                lastGroup = meta.group;
                const heading = document.createElement('div');
                heading.className = 'fv3-var-group-heading';
                heading.textContent = meta.group.charAt(0).toUpperCase() + meta.group.slice(1);
                container.appendChild(heading);
            }

            const row = document.createElement('div');
            row.className = 'fv3-var-row';

            const label = document.createElement('div');
            label.className = 'fv3-var-label';
            const labelId = 'fv3-var-name-' + varName;
            label.innerHTML = '<span id="' + labelId + '">' + meta.label + '</span> <code>--' + varName + '</code>';
            if (meta.desc) label.title = meta.desc;
            row.appendChild(label);

            const inputs = document.createElement('div');
            inputs.className = 'fv3-var-inputs';
            const currentVal = getVal(varName);

            if (meta.type === 'color' || (meta.type === 'text' && meta.group !== 'dimensions' && !meta.noSwatch)) {
                const swatch = document.createElement('span');
                swatch.className = 'fv3-var-swatch';
                swatch.style.background = currentVal || cssDefaults[varName] || 'transparent';
                const picker = document.createElement('input');
                picker.type = 'color';
                picker.className = 'fv3-var-picker-hidden';
                picker.id = 'fv3-var-picker-' + varName;
                picker.name = 'fv3-var-picker-' + varName;
                picker.value = isColor(currentVal) ? currentVal : '#000000';
                swatch.addEventListener('click', () => picker.click());
                const text = document.createElement('input');
                text.type = 'text';
                text.id = 'fv3-var-text-' + varName;
                text.name = 'fv3-var-text-' + varName;
                text.value = currentVal;
                text.placeholder = cssDefaults[varName] || '';
                picker.addEventListener('input', () => {
                    text.value = picker.value;
                    swatch.style.background = picker.value;
                    setVal(varName, picker.value);
                });
                text.addEventListener('input', () => {
                    if (isColor(text.value)) { picker.value = text.value; }
                    swatch.style.background = text.value || 'transparent';
                    setVal(varName, text.value);
                });
                // The picker first: its focus ring shows on the swatch after it (csstool.css)
                inputs.appendChild(picker);
                inputs.appendChild(swatch);
                inputs.appendChild(text);
            } else if (meta.type === 'dimension') {
                const numVal = parseInt(currentVal) || meta.min;
                const range = document.createElement('input');
                range.type = 'range';
                range.id = 'fv3-var-range-' + varName;
                range.name = 'fv3-var-range-' + varName;
                range.min = meta.min;
                range.max = meta.max;
                range.value = numVal;
                const num = document.createElement('input');
                num.type = 'number';
                num.id = 'fv3-var-num-' + varName;
                num.name = 'fv3-var-num-' + varName;
                num.min = meta.min;
                num.max = meta.max;
                num.value = numVal;
                range.addEventListener('input', () => {
                    num.value = range.value;
                    setVal(varName, range.value + meta.unit);
                });
                num.addEventListener('input', () => {
                    range.value = num.value;
                    setVal(varName, num.value + meta.unit);
                });
                inputs.appendChild(range);
                inputs.appendChild(num);
            } else {
                const text = document.createElement('input');
                text.type = 'text';
                text.id = 'fv3-var-text-' + varName;
                text.name = 'fv3-var-text-' + varName;
                text.value = currentVal;
                text.placeholder = cssDefaults[varName] || '';
                text.addEventListener('input', () => {
                    setVal(varName, text.value);
                });
                inputs.appendChild(text);
            }

            inputs.querySelectorAll('input').forEach(field => field.setAttribute('aria-labelledby', labelId));
            row.appendChild(inputs);

            const resetBtn = document.createElement('button');
            resetBtn.className = 'fv3-var-reset';
            resetBtn.id = 'fv3-var-reset-' + varName;
            resetBtn.setAttribute('aria-labelledby', resetBtn.id + ' ' + labelId);
            resetBtn.dataset.fv3Focus = varName;
            i18nText(resetBtn, 'reset', 'Reset');
            resetBtn.addEventListener('click', () => {
                if (cssConfig[currentScope] && !Array.isArray(cssConfig[currentScope])) delete cssConfig[currentScope][varName];
                document.documentElement.style.removeProperty('--' + varName);
                dirty = true;
                renderVariables();
            });
            row.appendChild(resetBtn);

            container.appendChild(row);
        }));
    }

    var _selectedPreset = null;

    function getPagePresets() {
        return cssConfig.page_presets || {};
    }

    function assignPresetToPage(presetName, page) {
        if (!cssConfig.page_presets || Array.isArray(cssConfig.page_presets)) cssConfig.page_presets = {};
        if (!cssConfig.page_values || Array.isArray(cssConfig.page_values)) cssConfig.page_values = {};
        var allPresets = presets.concat(cssConfig.custom_presets || []);
        var preset = allPresets.find(function(p) { return p.name === presetName; });
        cssConfig.page_presets[page] = presetName;
        cssConfig.page_values[page] = preset ? Object.assign({}, preset.values) : {};
        dirty = true;
    }

    function removePresetFromPage(page) {
        if (!cssConfig.page_presets || Array.isArray(cssConfig.page_presets)) cssConfig.page_presets = {};
        if (!cssConfig.page_values || Array.isArray(cssConfig.page_values)) cssConfig.page_values = {};
        cssConfig.page_presets[page] = null;
        delete cssConfig.page_values[page];
        dirty = true;
    }

    function previewPresetOnSettings(presetName) {
        (window._fv3AppliedVars || []).forEach(function(k) {
            document.documentElement.style.removeProperty('--' + k);
        });
        Object.keys(varMeta).forEach(function(k) {
            document.documentElement.style.removeProperty('--' + k);
        });
        window._fv3AppliedVars = [];

        if (cssConfig.global && typeof cssConfig.global === 'object') {
            Object.entries(cssConfig.global).forEach(function(entry) {
                document.documentElement.style.setProperty('--' + entry[0], entry[1]);
                window._fv3AppliedVars.push(entry[0]);
            });
        }

        var allPresets = presets.concat(cssConfig.custom_presets || []);
        var preset = allPresets.find(function(p) { return p.name === presetName; });
        if (preset && presetName !== 'Default') {
            Object.entries(preset.values).forEach(function(entry) {
                document.documentElement.style.setProperty('--' + entry[0], entry[1]);
                if (window._fv3AppliedVars.indexOf(entry[0]) === -1) window._fv3AppliedVars.push(entry[0]);
            });
            document.body.setAttribute('data-fv3-preset', presetName);
        } else {
            document.body.removeAttribute('data-fv3-preset');
        }
    }

    function resolveSwatchColor(val, presetValues, fallback) {
        if (!val) return fallback;
        var varMatch = val.match(/^var\(--([^,)]+)(?:,\s*([^)]+))?\)\s*$/);
        if (varMatch) {
            var varName = varMatch[1];
            var varFallback = varMatch[2] ? varMatch[2].trim() : fallback;
            return resolveSwatchColor(presetValues[varName] || varFallback, presetValues, fallback);
        }
        var rgbaMatch = val.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,[\s\d.]+)?\)$/);
        if (rgbaMatch) return 'rgb(' + rgbaMatch[1] + ',' + rgbaMatch[2] + ',' + rgbaMatch[3] + ')';
        return val;
    }

    function getPresetRelevantPages(preset) {
        var pages = {};
        Object.keys(preset.values).forEach(function(varName) {
            var meta = varMeta[varName];
            if (!meta) return;
            if (!meta.pages) {
                pages.dashboard = true;
                pages.docker = true;
                pages.vm = true;
            } else {
                meta.pages.forEach(function(p) { pages[p] = true; });
            }
        });
        if (Object.keys(pages).length > 0) pages.settings = true;
        return pages;
    }

    function renderPresetCard(grid, preset, isCustom) {
        var isSelected = _selectedPreset === preset.name;
        var pagePresets = getPagePresets();
        var assignedPages = [];
        ['dashboard', 'docker', 'vm', 'settings'].forEach(function(p) {
            if (pagePresets[p] === preset.name) assignedPages.push(p);
        });

        var card = document.createElement('div');
        card.className = 'fv3-preset-card' + (isSelected ? ' fv3-preset-active' : '') + (assignedPages.length > 0 ? ' fv3-preset-assigned' : '');

        var header = document.createElement('div');
        header.className = 'fv3-preset-header';
        var name = document.createElement('div');
        name.className = 'fv3-preset-name';
        // The name, not the card: the card holds more buttons and boxes. Its click reaches the card's handler
        fv3ActAsButton(name);
        // "Default" clears the others: it is never the one selected
        if (preset.name !== 'Default') name.setAttribute('aria-pressed', isSelected);
        name.dataset.fv3Focus = preset.name;
        name.id = 'fv3-preset-name-' + grid.children.length;
        if (!isCustom && presetLabelKeys[preset.name]) i18nText(name, presetLabelKeys[preset.name], preset.name);
        else name.textContent = preset.name;
        header.appendChild(name);

        if (isCustom) {
            var del = document.createElement('button');
            del.className = 'fv3-preset-delete';
            del.dataset.fv3Focus = 'delete ' + preset.name;
            del.setAttribute('aria-describedby', name.id);
            del.innerHTML = '<i class="fa fa-trash" aria-hidden="true"></i>';
            del.title = fv3I18nOr('delete-preset', 'Delete preset');
            del.setAttribute('data-i18n', '[title]delete-preset');
            del.addEventListener('click', function(e) {
                e.stopPropagation();
                swal({ title: fv3I18nOr('delete-preset-confirm', 'Delete "$1"?', preset.name), type: 'warning', showCancelButton: true, confirmButtonText: fv3I18nOr('delete', 'Delete'), cancelButtonText: fv3I18nOr('cancel', 'Cancel') }, function(ok) {
                    if (!ok) return;
                    cssConfig.custom_presets = (cssConfig.custom_presets || []).filter(function(p) { return p.name !== preset.name; });
                    ['dashboard', 'docker', 'vm', 'settings'].forEach(function(pg) {
                        if (pagePresets[pg] === preset.name) removePresetFromPage(pg);
                    });
                    if (_selectedPreset === preset.name) _selectedPreset = null;
                    dirty = true;
                    renderPresets();
                });
            });
            header.appendChild(del);
        }
        card.appendChild(header);

        var swatches = document.createElement('div');
        swatches.className = 'fv3-preset-swatches';
        var themeAccent = getComputedStyle(document.documentElement).getPropertyValue('--color-orange').trim() || '#f0a30a';
        var themeGraphCpu = getComputedStyle(document.documentElement).getPropertyValue('--folder-view3-graph-cpu').trim() || '#2b8da3';
        var themeGraphMem = getComputedStyle(document.documentElement).getPropertyValue('--folder-view3-graph-mem').trim() || '#5d6db6';
        var pv = preset.values;
        var swatchColors = [
            resolveSwatchColor(pv['fv3-accent-color'] || cssDefaults['fv3-accent-color'], pv, themeAccent),
            resolveSwatchColor(pv['folder-view3-graph-cpu'] || cssDefaults['folder-view3-graph-cpu'], pv, themeGraphCpu),
            resolveSwatchColor(pv['folder-view3-graph-mem'] || cssDefaults['folder-view3-graph-mem'], pv, themeGraphMem),
            resolveSwatchColor(pv['fv3-toggle-hover-color'] || cssDefaults['fv3-toggle-hover-color'], pv, themeAccent)
        ];
        var seen = [];
        swatchColors.forEach(function(c) {
            if (seen.indexOf(c) === -1) seen.push(c);
        });
        seen.forEach(function(c) {
            var swatch = document.createElement('div');
            swatch.className = 'fv3-preset-swatch';
            swatch.style.background = c;
            swatches.appendChild(swatch);
        });
        card.appendChild(swatches);

        if (assignedPages.length > 0 && preset.name !== 'Default') {
            var badges = document.createElement('div');
            badges.className = 'fv3-preset-badges';
            assignedPages.forEach(function(p) {
                var badge = document.createElement('span');
                badge.className = 'fv3-preset-badge';
                badge.textContent = pageLabel(p);
                badges.appendChild(badge);
            });
            card.appendChild(badges);
        }

        if (isSelected && preset.name !== 'Default') {
            var relevantPages = getPresetRelevantPages(preset);
            var scopeRow = document.createElement('div');
            scopeRow.className = 'fv3-preset-scope';
            ['dashboard', 'docker', 'vm', 'settings'].forEach(function(p) {
                if (!relevantPages[p]) return;
                var label = document.createElement('label');
                label.className = 'fv3-preset-scope-label';
                var cb = document.createElement('input');
                cb.type = 'checkbox';
                cb.dataset.fv3Focus = preset.name + ' ' + p;
                cb.checked = pagePresets[p] === preset.name;
                cb.addEventListener('change', function(e) {
                    e.stopPropagation();
                    const set = (on) => {
                        if (on) assignPresetToPage(preset.name, p);
                        else removePresetFromPage(p);
                        if (p === 'settings') previewPresetOnSettings(on ? preset.name : 'Default');
                        saveConfig(true);
                        renderPresets();
                    };
                    const owner = pagePresets[p], box = this;
                    // Unraid's swal tells only a plain function(ok) of Cancel, not an arrow one
                    if (!this.checked || !owner || owner === preset.name || owner === 'Default') { set(this.checked); return; }
                    swal({ title: fv3I18nOr('preset-page-in-use', '$1 is using $2', pageLabel(p), presetLabel(owner)), text: fv3I18nOr('preset-switch-confirm', 'Switch to $1?', presetLabel(preset.name)), type: 'warning', showCancelButton: true, confirmButtonText: fv3I18nOr('switch', 'Switch'), cancelButtonText: fv3I18nOr('cancel', 'Cancel') }, function(ok) {
                        if (ok) set(true);
                        else box.checked = false;
                    });
                });
                label.appendChild(cb);
                label.appendChild(document.createTextNode(' ' + pageLabel(p)));
                scopeRow.appendChild(label);
            });
            card.appendChild(scopeRow);
        }

        card.addEventListener('click', function(e) {
            if (e.target.closest('label')) return;
            if (preset.name === 'Default') {
                var hasGlobal = cssConfig.global && Object.keys(cssConfig.global).length > 0;
                var hasScoped = ['dashboard', 'docker', 'vm'].some(function(s) { return cssConfig[s] && Object.keys(cssConfig[s]).length > 0; });
                var hasPages = ['dashboard', 'docker', 'vm', 'settings'].some(function(pg) { return cssConfig.page_presets && cssConfig.page_presets[pg]; });
                if (hasGlobal || hasScoped || hasPages) {
                    swal({ title: fv3I18nOr('css-reset-default-confirm-title', 'Reset to Default?'), text: fv3I18nOr('css-reset-default-confirm-text', 'This will clear all variable overrides and page preset assignments.'), type: 'warning', showCancelButton: true, confirmButtonText: fv3I18nOr('reset', 'Reset'), cancelButtonText: fv3I18nOr('cancel', 'Cancel') }, function(ok) {
                        if (!ok) return;
                        ['dashboard', 'docker', 'vm', 'settings'].forEach(function(pg) { removePresetFromPage(pg); });
                        cssConfig.global = {};
                        cssConfig.dashboard = {};
                        cssConfig.docker = {};
                        cssConfig.vm = {};
                        dirty = true;
                        _selectedPreset = null;
                        previewPresetOnSettings('Default');
                        renderPresets();
                        renderVariables();
                    });
                } else {
                    _selectedPreset = null;
                    previewPresetOnSettings('Default');
                    renderPresets();
                    renderVariables();
                }
                return;
            }
            _selectedPreset = preset.name;
            renderPresets();
            renderVariables();
        });

        grid.appendChild(card);
    }

    function renderPresets() {
        var grid = document.getElementById('fv3-preset-grid');
        if (!grid) return;
        redraw(grid, () => {
            presets.forEach(function(p) { renderPresetCard(grid, p, false); });
            (cssConfig.custom_presets || []).forEach(function(p) { renderPresetCard(grid, p, true); });
        });
    }

    async function detectUnraidTheme() {
        const darkFromDom = document.documentElement.classList.contains('dark');
        fv3ThemeName = darkFromDom ? 'dark' : 'light';
        window.fv3UnraidTheme = fv3ThemeName;
        try {
            const resp = await fetch('/graphql', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': typeof csrf_token !== 'undefined' ? csrf_token : '' },
                credentials: 'same-origin',
                body: JSON.stringify({ query: '{ info { display { theme } } }' })
            });
            if (resp.ok) {
                const json = await resp.json();
                const theme = json.data?.info?.display?.theme;
                if (theme) {
                    fv3ThemeName = theme;
                    window.fv3UnraidTheme = fv3ThemeName;
                }
            }
        } catch (e) {}
    }

    // Waits for a load under way, and says why there is no config to work with
    const isLoaded = async (replacesAll) => {
        const state = await loading;
        if (state === 'read' || (replacesAll && state === 'damaged')) return true;
        if (state === 'damaged') fv3SwalError(fv3I18nOr('css-config-damaged', 'css-config.json is damaged, so your CSS settings could not be read. To replace the file, use Reset to Defaults, or Import Config and then Save.'), 'SETTINGS');
        else fv3SettingsLoadFailed();
        return false;
    };

    async function readConfig() {
        const read = async (file) => {
            const resp = await fetch(API + file);
            if (!resp.ok) throw new Error('HTTP ' + resp.status);
            return resp.json();
        };
        try {
            const [config, defaults] = await Promise.all([read('/read_css_config.php'), read('/read_css_defaults.php')]);
            cssConfig = config || {};
            cssDefaults = defaults;
            return config ? 'read' : 'damaged';
        } catch (e) {
            console.error('[FV3] CSS Tool: failed to load config', e);
            return 'failed';
        }
    }

    async function loadConfig() {
        loading = readConfig();
        if (await isLoaded()) showConfig();
    }

    // A reset or an import: no part of the config that was read is left
    function replaceConfig(config) {
        cssConfig = config;
        loading = Promise.resolve('read');
        dirty = true;
        showConfig();
    }

    // Draws all that the config holds: after a load, a reset and an import
    function showConfig() {
        Object.keys(varMeta).forEach(k => document.documentElement.style.removeProperty('--' + k));

        if (cssConfig.global && typeof cssConfig.global === 'object') {
            Object.entries(cssConfig.global).forEach(function(entry) {
                document.documentElement.style.setProperty('--' + entry[0], entry[1]);
            });
        }

        var settingsPreset = cssConfig.page_presets && cssConfig.page_presets.settings;
        _selectedPreset = settingsPreset || null;
        if (settingsPreset && settingsPreset !== 'Default') {
            var vals = cssConfig.page_values && cssConfig.page_values.settings;
            if (vals) {
                Object.entries(vals).forEach(function(entry) {
                    document.documentElement.style.setProperty('--' + entry[0], entry[1]);
                });
            }
            document.body.setAttribute('data-fv3-preset', settingsPreset);
        } else {
            document.body.removeAttribute('data-fv3-preset');
        }
        // Normalize scope objects (PHP encodes empty {} as [])
        ['global', 'dashboard', 'docker', 'vm'].forEach(function(k) {
            if (!cssConfig[k] || Array.isArray(cssConfig[k])) cssConfig[k] = {};
        });
        renderVariables();
        renderPresets();
        renderTogglePicker();
        fv3DrawSwitches(toggleStyle());
        const customCss = document.getElementById('fv3-custom-css');
        if (customCss) customCss.value = cssConfig[customCssKey(currentScope)] || '';
        updateCssLabel();
        const userNotes = document.getElementById('fv3-user-notes');
        if (userNotes) userNotes.value = cssConfig.user_notes || '';
    }

    async function saveConfig(silent) {
        if (!(await isLoaded())) return;
        const customCss = document.getElementById('fv3-custom-css');
        if (customCss) cssConfig[customCssKey(currentScope)] = customCss.value;
        const userNotes = document.getElementById('fv3-user-notes');
        if (userNotes) cssConfig.user_notes = userNotes.value;
        // Normalize scope objects before save (PHP encodes empty {} as [])
        ['global', 'dashboard', 'docker', 'vm'].forEach(function(k) {
            if (Array.isArray(cssConfig[k])) {
                var obj = {};
                Object.keys(cssConfig[k]).forEach(function(p) { obj[p] = cssConfig[k][p]; });
                cssConfig[k] = obj;
            }
        });
        try {
            const resp = await fv3FetchAnswer(await fetch(API + '/update_css_config.php', {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: 'config=' + encodeURIComponent(JSON.stringify(cssConfig)) +
                      '&csrf_token=' + encodeURIComponent(document.querySelector('input[name="csrf_token"]')?.value ||
                      (typeof csrf_token !== 'undefined' ? csrf_token : ''))
            }));
            if (resp.ok) {
                dirty = false;
                if (!silent) fv3NextSwal({ title: fv3I18nOr('saved', 'Saved'), text: fv3I18nOr('css-saved', 'CSS configuration saved.'), type: 'success', timer: 1500 });
            } else {
                const text = await resp.text();
                let reason = text;
                try { reason = JSON.parse(text).error || text; } catch (e) {}
                fv3SwalError(reason || fv3I18nOr('save-failed', 'Save failed'), 'SETTINGS');
            }
        } catch (e) {
            fv3SwalError(fv3I18nOr('network-error', 'Network error'), 'SETTINGS');
        }
    }

    function resetConfig() {
        swal({
            title: fv3I18nOr('css-reset-confirm-title', 'Reset to Defaults?'),
            text: fv3I18nOr('css-reset-confirm-text', 'This will clear all CSS customizations.'),
            type: 'warning',
            showCancelButton: true,
            confirmButtonText: fv3I18nOr('reset', 'Reset'),
            cancelButtonText: fv3I18nOr('cancel', 'Cancel')
        }, (confirmed) => {
            if (!confirmed) return;
            replaceConfig({ user_notes: document.getElementById('fv3-user-notes')?.value });
            saveConfig();
        });
    }

    function exportConfig() {
        fv3SaveFile('fv3-css-config.json', JSON.stringify(cssConfig, null, 2));
    }

    function savePreset() {
        var defaultName = fv3I18nOr('preset-copy-name', '$1 Copy', _selectedPreset ? presetLabel(_selectedPreset) : fv3I18nOr('custom-preset', 'Custom'));
        swal({
            title: fv3I18nOr('css-save-preset', 'Save Preset'),
            text: fv3I18nOr('preset-name-prompt', 'Enter a name for your preset:'),
            type: 'input',
            inputValue: defaultName,
            showCancelButton: true,
            confirmButtonText: fv3I18nOr('css-save', 'Save'),
            cancelButtonText: fv3I18nOr('cancel', 'Cancel'),
            closeOnConfirm: false
        }, function(answer) {
            if (answer === false) return;
            const name = answer.trim();
            if (!name) { swal.showInputError(fv3I18nOr('preset-name-prompt', 'Enter a name for your preset:')); return; }
            if (presets.some(p => [p.name, presetLabel(p.name)].includes(name))) {
                swal.showInputError(fv3I18nOr('preset-name-built-in', 'A built-in preset has this name. Enter another one.'));
                return;
            }
            var values = {};
            var allP = presets.concat(cssConfig.custom_presets || []);
            var selPreset = allP.find(function(p) { return p.name === _selectedPreset; });
            if (selPreset) Object.assign(values, selPreset.values);
            Object.entries(cssConfig.global || {}).forEach(function(entry) {
                if (varMeta[entry[0]]) values[entry[0]] = entry[1];
            });
            ['dashboard', 'docker', 'vm'].forEach(function(scope) {
                Object.entries(cssConfig[scope] || {}).forEach(function(entry) {
                    if (varMeta[entry[0]]) values[entry[0]] = entry[1];
                });
            });
            if (!cssConfig.custom_presets) cssConfig.custom_presets = [];
            var existing = cssConfig.custom_presets.findIndex(function(p) { return p.name === name; });
            if (existing >= 0) {
                cssConfig.custom_presets[existing].values = values;
            } else {
                cssConfig.custom_presets.push({ name: name, values: values });
            }
            _selectedPreset = name;
            dirty = true;
            // A page keeps its own copy of the values
            Object.keys(getPagePresets()).filter(p => getPagePresets()[p] === name).forEach(p => {
                assignPresetToPage(name, p);
                if (p === 'settings') previewPresetOnSettings(name);
            });
            renderPresets();
            fv3NextSwal({ title: fv3I18nOr('saved', 'Saved'), text: fv3I18nOr('preset-saved', 'Preset "$1" saved. Click Save to persist.', name), type: 'success', timer: 2000 });
        });
    }

    // What fv3_sanitize_css_config() stores, and preset_pages of old exports. Not a full backup or a folder export
    function isConfig(config) {
        const maps = ['global', 'dashboard', 'docker', 'vm', 'page_presets', 'page_values', 'preset_pages'];
        const texts = ['preset', 'custom_css', 'custom_css_dashboard', 'custom_css_docker', 'custom_css_vm', 'toggle_style', 'user_notes'];
        const isMap = (v) => typeof v === 'object' && v !== null;
        return isMap(config) && !Array.isArray(config) && Object.entries(config).every(([key, v]) =>
            maps.includes(key) ? isMap(v)
                : texts.includes(key) ? typeof v === 'string'
                    : key === 'custom_presets' && Array.isArray(v) && v.every((p) => typeof p?.name === 'string' && isMap(p.values)));
    }

    function importConfig(file) {
        const reader = new FileReader();
        reader.onload = (e) => {
            try {
                const imported = JSON.parse(e.target.result);
                if (!isConfig(imported)) throw new Error('Invalid');
                replaceConfig(imported);
                const hasUrl = ['global', 'dashboard', 'docker', 'vm'].some((scope) => /url\s*\(/i.test(imported[customCssKey(scope)] || ''));
                swal({ title: fv3I18nOr('imported', 'Imported'), text: fv3I18nOr('css-config-loaded', 'Config loaded. Click Save to persist.') + (hasUrl ? '\n\n' + fv3I18nOr('css-import-url-note', 'Note: url() references are kept as-is — verify they point to sources you trust before saving.') : ''), type: hasUrl ? 'warning' : 'info', timer: hasUrl ? null : 2000 });
            } catch (err) {
                swal({ title: fv3I18nOr('error', 'Error'), text: fv3I18nOr('invalid-config-file', 'Invalid config file'), type: 'error' });
            }
        };
        reader.readAsText(file);
    }

    async function checkThemeUpdates(themes, container) {
        for (const theme of themes.filter(t => t.isDir && t.source?.repo && t.source?.files)) {
            const checkEl = container.querySelector('.fv3-theme-card .fv3-update-check[data-theme="' + theme.name + '"]');
            if (!checkEl) continue;
            const checkBtn = checkEl.closest('.fv3-theme-card')?.querySelector('.fv3-theme-check-update');
            if (checkBtn) { checkBtn.disabled = true; checkBtn.innerHTML = '<i class="fa fa-circle-o-notch fa-spin"></i>'; }
            try {
                const apiBase = 'https://api.github.com/repos/' + theme.source.repo + '/contents/';
                const subPath = theme.source.path || '';
                const branchRef = theme.source.branch ? '?ref=' + encodeURIComponent(theme.source.branch) : '';
                const encodedPath = subPath ? subPath.split('/').map(encodeURIComponent).join('/') : '';
                const fetchUrl = (encodedPath ? apiBase + encodedPath : apiBase) + branchRef;
                const resp = await fetch(fetchUrl, { headers: { 'User-Agent': 'FolderView3' } });
                if (!resp.ok) { console.warn('[FV3] Update check failed for', theme.name, resp.status); checkEl.innerHTML = '<span style="opacity:0.4">' + escapeAttr(fv3I18nOr('update-check-failed', 'check failed ($1)', resp.status)) + '</span>'; continue; }
                const files = await resp.json();
                const remoteShas = {};
                files.filter(f => f.type === 'file' && /\.css$/i.test(f.name)).forEach(f => {
                    remoteShas[f.name] = f.sha;
                });
                if (!subPath) {
                    const dirs = files.filter(f => f.type === 'dir');
                    for (const dir of dirs) {
                        try {
                            const subResp = await fetch(apiBase + encodeURIComponent(dir.name) + branchRef, { headers: { 'User-Agent': 'FolderView3' } });
                            if (!subResp.ok) continue;
                            const subFiles = await subResp.json();
                            subFiles.filter(f => f.type === 'file' && /\.css$/i.test(f.name)).forEach(f => { remoteShas[dir.name + '/' + f.name] = f.sha; });
                        } catch (e) {}
                    }
                }
                const localShas = theme.source.files || {};
                let hasUpdate = false;
                for (const [name, sha] of Object.entries(remoteShas)) {
                    if (!localShas[name] || localShas[name] !== sha) { hasUpdate = true; break; }
                }
                if (!window._fv3ThemeUpdateCache) window._fv3ThemeUpdateCache = {};
                window._fv3ThemeUpdateCache[theme.name] = hasUpdate ? 'update' : 'current';
                try { localStorage.setItem('fv3_theme_update_cache', JSON.stringify(window._fv3ThemeUpdateCache)); } catch(e) {}
                if (hasUpdate) {
                    checkEl.innerHTML = '<span class="fv3-update-available"><i class="fa fa-cloud-download"></i> <span data-i18n="update-ready">' + escapeAttr(fv3I18nOr('update-ready', 'update ready')) + '</span></span>';
                    const card = checkEl.closest('.fv3-theme-card');
                    const updateBtn = card?.querySelector('.fv3-theme-update');
                    if (updateBtn) updateBtn.style.display = '';
                } else {
                    checkEl.innerHTML = '<span class="fv3-update-current"><i class="fa fa-check"></i> <span data-i18n="up-to-date">' + escapeAttr(fv3I18nOr('up-to-date', 'up-to-date')) + '</span></span>';
                }
            } catch (e) {
                console.warn('[FV3] Update check error for', theme.name, e);
                checkEl.innerHTML = i18nSpan('offline', 'offline', 'style="opacity:0.4"');
            } finally {
                // finally, not after the catch: the non-OK branch continues and would skip the reset
                if (checkBtn) { checkBtn.disabled = false; checkBtn.innerHTML = '<i class="fa fa-refresh"></i>'; }
            }
        }
    }

    async function loadThemes() {
        const container = document.getElementById('fv3-theme-list');
        if (!container) return;
        try {
            const resp = await fetch(API + '/list_themes.php');
            const themes = await resp.json();
            const refocus = emptied(container);
            const hasActive = themes.some(t => t.enabled && t.isDir && t.source);

            const defaultCard = document.createElement('div');
            defaultCard.className = 'fv3-theme-card' + (!hasActive ? '' : ' fv3-theme-disabled');
            defaultCard.innerHTML = `
                <div class="fv3-theme-info">
                    <div class="fv3-theme-name">${i18nSpan('theme-default-name', 'Default (Plugin CSS only)')}</div>
                    <div class="fv3-theme-status">${!hasActive ? i18nSpan('active', 'Active') : i18nSpan('theme-default-disable-hint', 'Click to disable all themes')}</div>
                </div>
                <div class="fv3-theme-actions">
                    ${hasActive ? '<button class="fv3-theme-activate">' + i18nSpan('enable', 'Enable') + '</button>' : ''}
                </div>`;
            defaultCard.querySelector('.fv3-theme-activate')?.addEventListener('click', async () => {
                for (const t of themes.filter(t => t.enabled && t.isDir && t.source)) {
                    if (!(await setThemeEnabled(t.entry, false))) break;
                }
                loadThemes();
            });
            container.appendChild(defaultCard);

            window._fv3ThemeRegistry = {};
            themes.filter(t => t.isDir && t.source).forEach(theme => {
                window._fv3ThemeRegistry[theme.name] = theme;
                const card = document.createElement('div');
                card.className = 'fv3-theme-card' + (theme.enabled ? '' : ' fv3-theme-disabled');
                const repo = theme.source?.repo || '';
                const branch = theme.source?.branch || '';
                const sourcePath = theme.source?.path || '';
                const repoDisplay = repo ? escapeAttr(repo) + (branch ? ' (' + escapeAttr(branch) + ')' : '') : '';
                const owner = repo ? escapeAttr(repo.split('/')[0]) : '';
                const displayName = owner && sourcePath ? owner + ' / ' + escapeAttr(sourcePath)
                    : owner ? escapeAttr(repo) : escapeAttr(theme.name);
                card.dataset.entry = theme.entry;
                card.dataset.themeName = theme.name;
                card.innerHTML = `
                    <input type="checkbox" class="fv3-theme-select" title="${escapeAttr(fv3I18nOr('theme-select-bulk', 'Select for bulk delete'))}" data-i18n="[title]theme-select-bulk">
                    <div class="fv3-theme-info">
                        <div class="fv3-theme-name">${displayName}</div>
                        <div class="fv3-theme-status">
                            ${theme.enabled ? i18nSpan('active', 'Active', 'class="fv3-theme-active-label"') : i18nSpan('disabled', 'Disabled')}${repoDisplay ? ' — ' + repoDisplay : ''}
                        </div>
                        <div class="fv3-theme-update-status">
                            ${repo ? '<span class="fv3-update-check" data-theme="' + escapeAttr(theme.name) + '"></span>' : ''}
                        </div>
                    </div>
                    <div class="fv3-theme-actions">
                        ${theme.enabled
                            ? '<button class="fv3-theme-disable">' + i18nSpan('disable', 'Disable') + '</button>'
                            : '<button class="fv3-theme-activate">' + i18nSpan('enable', 'Enable') + '</button>'}
                        ${repo ? '<button class="fv3-theme-check-update" title="' + escapeAttr(fv3I18nOr('check-for-updates', 'Check for Updates')) + '" data-i18n="[title]check-for-updates"><i class="fa fa-refresh"></i></button>' : ''}
                        <button class="fv3-theme-update" title="${escapeAttr(fv3I18nOr('theme-update-from-github', 'Update from GitHub'))}" data-i18n="[title]theme-update-from-github" style="display:none"><i class="fa fa-cloud-download"></i> <span data-i18n="apply-update">${escapeAttr(fv3I18nOr('apply-update', 'apply update'))}</span></button>
                        <button class="fv3-theme-delete" title="${escapeAttr(fv3I18nOr('delete', 'Delete'))}" data-i18n="[title]delete"><i class="fa fa-trash"></i></button>
                    </div>`;
                card.querySelector('.fv3-theme-activate')?.addEventListener('click', async () => {
                    await setThemeEnabled(theme.entry, true);
                    loadThemes();
                });
                card.querySelector('.fv3-theme-disable')?.addEventListener('click', async () => {
                    await setThemeEnabled(theme.entry, false);
                    loadThemes();
                });
                card.querySelector('.fv3-theme-update')?.addEventListener('click', async () => {
                    const repo = theme.source?.repo || '';
                    const path = theme.source?.path || '';
                    const branch = theme.source?.branch || '';
                    if (!repo) { swal({ title: fv3I18nOr('error', 'Error'), text: fv3I18nOr('theme-no-source', 'No source repo recorded. Re-import manually.'), type: 'error' }); return; }
                    var progress = showProgressDialog(fv3I18nOr('updating-theme-title', 'Updating Theme'));
                    progress.status('in-progress');
                    progress.section(fv3I18nOr('updating-item', 'Updating: $1', theme.name));
                    const data = { repo, path };
                    if (branch) data.branch = branch;
                    let failed = false;
                    try {
                        const result = await postFormJson(API + '/import_theme.php', data);
                        if (result.error) {
                            progress.log(fv3I18nOr('failed-reason', 'Failed: $1', result.error), 'error');
                            failed = true;
                        } else {
                            result.files.forEach(function(f) { progress.log(f, 'file'); });
                            progress.log(fv3I18nOr('files-updated', '$1 file(s) updated', result.files.length), 'success');
                            if (window._fv3ThemeUpdateCache) { delete window._fv3ThemeUpdateCache[theme.name]; try { localStorage.setItem('fv3_theme_update_cache', JSON.stringify(window._fv3ThemeUpdateCache)); } catch(e) {} }
                        }
                    } catch (e) {
                        progress.log(fv3I18nOr('error-reason', 'Error: $1', e.message), 'error');
                        failed = true;
                    }
                    progress.status(failed ? 'failed' : 'complete');
                    await progress.done();
                    loadThemes();
                });
                card.querySelector('.fv3-theme-check-update')?.addEventListener('click', async () => {
                    await checkThemeUpdates([theme], container);
                });
                card.querySelector('.fv3-theme-delete')?.addEventListener('click', () => {
                    swal({ title: fv3I18nOr('delete-theme-confirm-title', 'Delete theme?'), text: fv3I18nOr('delete-theme-confirm-text', 'Remove "$1" permanently?', theme.name), type: 'warning', showCancelButton: true, confirmButtonText: fv3I18nOr('delete', 'Delete'), cancelButtonText: fv3I18nOr('cancel', 'Cancel'), showLoaderOnConfirm: true, closeOnConfirm: false }, async (ok) => {
                        if (!ok) return;
                        if (await removeTheme(theme.entry)) fv3CloseSwal();
                        loadThemes();
                    });
                });
                container.appendChild(card);
            });
            const githubThemes = themes.filter(t => t.isDir && t.source?.repo);
            if (githubThemes.length > 0) {
                const btnBar = document.createElement('div');
                btnBar.className = 'fv3-theme-button-bar';
                btnBar.innerHTML = '<button class="fv3-theme-check-all"><span data-i18n="check-for-updates">' + escapeAttr(fv3I18nOr('check-for-updates', 'Check for Updates')) + '</span></button><button class="fv3-theme-update-all"><span data-i18n="update-all">' + escapeAttr(fv3I18nOr('update-all', 'Update All')) + '</span></button>';
                btnBar.querySelector('.fv3-theme-check-all').addEventListener('click', () => {
                    runThemeUpdateCheck();
                });
                btnBar.querySelector('.fv3-theme-update-all').addEventListener('click', async () => {
                    const updatable = githubThemes.filter(t => window._fv3ThemeUpdateCache && window._fv3ThemeUpdateCache[t.name] === 'update');
                    if (!updatable.length) { swal({ title: fv3I18nOr('no-updates', 'No updates'), text: fv3I18nOr('no-updates-text', 'All themes are up-to-date. Run a check first.'), type: 'info', timer: 2000 }); return; }
                    var progress = showProgressDialog(fv3I18nOr('updating-themes-title', 'Updating Themes'));
                    var updated = 0;
                    progress.status('in-progress');
                    for (var i = 0; i < updatable.length; i++) {
                        var t = updatable[i];
                        progress.section(fv3I18nOr('updating-item-n', 'Updating: $1 ($2/$3)', t.name, i + 1, updatable.length));
                        var data = { repo: t.source.repo, path: t.source.path || '' };
                        if (t.source.branch) data.branch = t.source.branch;
                        try {
                            var result = await postFormJson(API + '/import_theme.php', data);
                            if (result.error) {
                                progress.log(fv3I18nOr('failed-reason', 'Failed: $1', result.error), 'error');
                            } else {
                                result.files.forEach(function(f) { progress.log(f, 'file'); });
                                progress.log(fv3I18nOr('files-updated', '$1 file(s) updated', result.files.length), 'success');
                                updated++;
                                if (window._fv3ThemeUpdateCache) { delete window._fv3ThemeUpdateCache[t.name]; }
                            }
                        } catch (e) {
                            progress.log(fv3I18nOr('error-reason', 'Error: $1', e.message), 'error');
                        }
                    }
                    try { localStorage.setItem('fv3_theme_update_cache', JSON.stringify(window._fv3ThemeUpdateCache || {})); } catch(e) {}
                    progress.status('complete');
                    progress.section(fv3I18nOr('summary', 'Summary'));
                    progress.log(fv3I18nOr('themes-updated-summary', '$1 of $2 theme(s) updated', updated, updatable.length));
                    await progress.done();
                    loadThemes();
                });
                container.appendChild(btnBar);
            }
            const manualThemes = themes.filter(t => !t.isDir || (t.isDir && !t.source));
            if (manualThemes.length > 0) {
                const heading = document.createElement('div');
                heading.className = 'fv3-var-group-heading';
                heading.style.marginTop = '1.5rem';
                i18nText(heading, 'themes-manual', 'Manually installed');
                container.appendChild(heading);
                manualThemes.forEach(theme => {
                    const card = document.createElement('div');
                    card.className = 'fv3-theme-card' + (theme.enabled ? '' : ' fv3-theme-disabled');
                    card.dataset.entry = theme.entry;
                    card.dataset.themeName = theme.name;
                    card.innerHTML = `
                        <input type="checkbox" class="fv3-theme-select" title="${escapeAttr(fv3I18nOr('theme-select-bulk', 'Select for bulk delete'))}" data-i18n="[title]theme-select-bulk">
                        <div class="fv3-theme-info">
                            <div class="fv3-theme-name">${escapeAttr(theme.name)}</div>
                            <div class="fv3-theme-status">${theme.enabled ? i18nSpan('active', 'Active', 'class="fv3-theme-active-label"') : i18nSpan('disabled', 'Disabled')} — ${escapeAttr(theme.entry)}</div>
                        </div>
                        <div class="fv3-theme-actions">
                            ${theme.enabled
                                ? '<button class="fv3-theme-disable">' + i18nSpan('disable', 'Disable') + '</button>'
                                : '<button class="fv3-theme-activate">' + i18nSpan('enable', 'Enable') + '</button>'}
                            <button class="fv3-theme-delete" title="${escapeAttr(fv3I18nOr('delete', 'Delete'))}" data-i18n="[title]delete"><i class="fa fa-trash"></i></button>
                        </div>`;
                    card.querySelector('.fv3-theme-activate')?.addEventListener('click', async () => {
                        await setThemeEnabled(theme.entry, true);
                        loadThemes();
                    });
                    card.querySelector('.fv3-theme-disable')?.addEventListener('click', async () => {
                        await setThemeEnabled(theme.entry, false);
                        loadThemes();
                    });
                    card.querySelector('.fv3-theme-delete')?.addEventListener('click', () => {
                        swal({ title: fv3I18nOr('delete-theme-confirm-title', 'Delete theme?'), text: fv3I18nOr('delete-theme-confirm-text', 'Remove "$1" permanently?', theme.name), type: 'warning', showCancelButton: true, confirmButtonText: fv3I18nOr('delete', 'Delete'), cancelButtonText: fv3I18nOr('cancel', 'Cancel'), showLoaderOnConfirm: true, closeOnConfirm: false }, async (ok) => {
                            if (!ok) return;
                            if (await removeTheme(theme.entry)) fv3CloseSwal();
                            loadThemes();
                        });
                    });
                    container.appendChild(card);
                });
            }
            const allDeletableThemes = themes.filter(t => t.isDir);
            if (allDeletableThemes.length > 0) {
                const deleteBar = document.createElement('div');
                deleteBar.className = 'fv3-theme-button-bar';
                deleteBar.innerHTML = '<button class="fv3-theme-delete-selected" disabled><i class="fa fa-trash"></i> ' + i18nSpan('delete-selected', 'Delete Selected') + '</button>';
                deleteBar.querySelector('.fv3-theme-delete-selected').addEventListener('click', () => {
                    const selected = container.querySelectorAll('.fv3-theme-select:checked');
                    if (!selected.length) return;
                    const names = Array.from(selected).map(cb => cb.closest('.fv3-theme-card').dataset.themeName);
                    swal({ title: fv3I18nOr('delete-themes-confirm', 'Delete $1 theme(s)?', selected.length), text: names.join(', '), type: 'warning', showCancelButton: true, confirmButtonText: fv3I18nOr('delete', 'Delete'), cancelButtonText: fv3I18nOr('cancel', 'Cancel'), showLoaderOnConfirm: true, closeOnConfirm: false }, async (ok) => {
                        if (!ok) return;
                        // stops at the first one that fails: its reason is on screen, the rest stay
                        let removed = true;
                        for (const cb of selected) {
                            removed = await removeTheme(cb.closest('.fv3-theme-card').dataset.entry);
                            if (!removed) break;
                        }
                        if (removed) fv3CloseSwal();
                        loadThemes();
                    });
                });
                container.appendChild(deleteBar);
            }
            if (!window._fv3ThemeUpdateCache) {
                try { window._fv3ThemeUpdateCache = JSON.parse(localStorage.getItem('fv3_theme_update_cache')) || null; } catch(e) {}
            }
            if (window._fv3ThemeUpdateCache) {
                container.querySelectorAll('.fv3-update-check[data-theme]').forEach(el => {
                    var status = window._fv3ThemeUpdateCache[el.dataset.theme];
                    if (status === 'update') {
                        el.innerHTML = '<span class="fv3-update-available"><i class="fa fa-cloud-download"></i> <span data-i18n="update-ready">' + escapeAttr(fv3I18nOr('update-ready', 'update ready')) + '</span></span>';
                        var updateBtn = el.closest('.fv3-theme-card')?.querySelector('.fv3-theme-update');
                        if (updateBtn) updateBtn.style.display = '';
                    } else if (status === 'current') {
                        el.innerHTML = '<span class="fv3-update-current"><i class="fa fa-check"></i> <span data-i18n="up-to-date">' + escapeAttr(fv3I18nOr('up-to-date', 'up-to-date')) + '</span></span>';
                    }
                });
            }
            // Enable and Disable take each other's place
            container.querySelectorAll('button, .fv3-theme-select').forEach(el => {
                el.dataset.fv3Focus = (el.closest('.fv3-theme-card')?.dataset.themeName || '') + ' ' + el.className.replace('activate', 'disable');
            });
            refocus();
        } catch (e) {
            container.innerHTML = '<p style="opacity:0.5">' + escapeAttr(fv3I18nOr('themes-load-failed', 'Failed to load themes.')) + '</p>';
        }
    }

    function runThemeUpdateCheck() {
        const container = document.getElementById('fv3-theme-list');
        if (!container) return;
        const themeCards = container.querySelectorAll('.fv3-theme-card .fv3-update-check[data-theme]');
        if (!themeCards.length) return;
        const themes = Array.from(themeCards).map(el => {
            return window._fv3ThemeRegistry && window._fv3ThemeRegistry[el.dataset.theme];
        }).filter(Boolean);
        if (themes.length) {
            checkThemeUpdates(themes, container);
            try { localStorage.setItem('fv3_last_theme_check', Date.now()); } catch (e) {}
        }
    }

    function maybeAutoCheckThemes() {
        try {
            const last = parseInt(localStorage.getItem('fv3_last_theme_check')) || 0;
            if (Date.now() - last < 60 * 60 * 1000) return;
        } catch (e) {}
        runThemeUpdateCheck();
    }

    (function scheduleThemeUpdateChecks() {
        if (window._fv3ThemeCheckInterval) return;
        window._fv3ThemeCheckInterval = setInterval(runThemeUpdateCheck, 60 * 60 * 1000);
    })();

    function parseRepoInput(raw) {
        var val = raw.replace(/^https?:\/\/github\.com\//, '').replace(/\/$/, '');
        var branch = '';
        var treeMatch = val.match(/^([^\/]+\/[^\/]+)\/tree\/(.+)$/);
        if (treeMatch) { return { repo: treeMatch[1], branch: treeMatch[2] }; }
        var colonMatch = val.match(/^([^\/]+\/[^\/]+):(.+)$/);
        if (colonMatch) { return { repo: colonMatch[1], branch: colonMatch[2] }; }
        return { repo: val, branch: '' };
    }

    let importing = false;
    async function importTheme() {
        if (importing) return;
        const input = document.getElementById('fv3-theme-repo');
        const rawInput = input?.value?.trim();
        if (!rawInput) { swal({ title: fv3I18nOr('error', 'Error'), text: fv3I18nOr('theme-repo-required', 'Enter a GitHub repo (owner/repo or owner/repo:branch)'), type: 'error' }); return; }
        const parsed = parseRepoInput(rawInput);
        const repo = parsed.repo;
        const branch = parsed.branch;
        const btn = document.getElementById('fv3-theme-import-btn');
        // Not disabled: a button that is loses the focus, and the dialogs could not give it back
        importing = true;
        if (btn) btn.textContent = fv3I18nOr('checking-repo', 'Checking repo...');
        try {
            var apiUrl = 'https://api.github.com/repos/' + repo + '/contents/';
            if (branch) apiUrl += '?ref=' + encodeURIComponent(branch);
            const resp = await fetch(apiUrl, { headers: { 'User-Agent': 'FolderView3' } });
            if (!resp.ok) { fv3SwalError(fv3I18nOr('theme-repo-unreachable', 'Could not reach repo. Check the URL.'), 'SETTINGS'); return; }
            const contents = await resp.json();
            const dirs = contents.filter(f => f.type === 'dir');
            const rootCss = contents.filter(f => f.type === 'file' && /\.css$/i.test(f.name));
            if (dirs.length > 0 && rootCss.length === 0) {
                const dirNames = dirs.map(d => d.name);
                showDirPicker(repo, dirNames, branch);
                return;
            }
            await doImport(repo, '', branch);
        } catch (e) {
            fv3SwalError(fv3I18nOr('theme-repo-fetch-failed', 'Failed to fetch repo: $1', e.message), 'SETTINGS');
        } finally {
            importing = false;
            if (btn) btn.textContent = fv3I18nOr('css-theme-import', 'Import from GitHub');
        }
    }

    function showDirPicker(repo, dirNames, branch) {
        const existing = document.getElementById('fv3-dir-picker');
        if (existing) existing.remove();
        const picker = document.createElement('div');
        picker.id = 'fv3-dir-picker';
        picker.className = 'fv3-dir-picker';
        picker.innerHTML = '<div class="fv3-dir-picker-title">' + escapeAttr(fv3I18nOr('theme-dir-picker-title', 'This repo has multiple directories. Select which to import:')) + '</div>';
        dirNames.forEach(name => {
            const label = document.createElement('label');
            label.className = 'fv3-dir-picker-option';
            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.value = name;
            label.appendChild(cb);
            label.appendChild(document.createTextNode(' ' + name));
            picker.appendChild(label);
        });
        const actions = document.createElement('div');
        actions.className = 'fv3-dir-picker-actions';
        const importBtn = document.createElement('button');
        importBtn.textContent = fv3I18nOr('import-selected', 'Import Selected');
        importBtn.addEventListener('click', async () => {
            const selected = Array.from(picker.querySelectorAll('input[type="checkbox"]:checked')).map(cb => cb.value);
            if (selected.length === 0) { swal({ title: fv3I18nOr('error', 'Error'), text: fv3I18nOr('theme-dir-required', 'Select at least one directory.'), type: 'error' }); return; }
            picker.remove();
            if (selected.length > 1) {
                await doBatchImport(repo, selected, branch);
            } else {
                await doImport(repo, selected[0], branch);
            }
        });
        const cancel = document.createElement('button');
        cancel.textContent = fv3I18nOr('cancel', 'Cancel');
        cancel.style.opacity = '0.6';
        cancel.addEventListener('click', () => picker.remove());
        actions.appendChild(importBtn);
        actions.appendChild(cancel);
        picker.appendChild(actions);
        const importRow = document.querySelector('.fv3-theme-import');
        if (importRow) {
            importRow.after(picker);
        } else {
            document.getElementById('fv3-tier-themes')?.appendChild(picker);
        }
    }

    async function doImport(repo, path, branch) {
        var label = path || repo;
        var progress = showProgressDialog(fv3I18nOr('importing-theme-title', 'Importing Theme'));
        var input = document.getElementById('fv3-theme-repo');

        progress.section(fv3I18nOr('downloading-item', 'Downloading: $1', label));
        progress.status('in-progress');
        var data = { repo: repo, path: path || '' };
        if (branch) data.branch = branch;
        try {
            var result = await postFormJson(API + '/import_theme.php', data);
            if (result.error) {
                progress.log(fv3I18nOr('failed-reason', 'Failed: $1', result.error), 'error');
                progress.status('failed');
            } else {
                if (input) input.value = '';
                result.files.forEach(function(f) { progress.log(f, 'file'); });
                progress.log(fv3I18nOr('files-downloaded', '$1 file(s) downloaded', result.files.length), 'success');
                if (!window._fv3ThemeUpdateCache) window._fv3ThemeUpdateCache = {};
                window._fv3ThemeUpdateCache[result.name] = 'current';
                try { localStorage.setItem('fv3_theme_update_cache', JSON.stringify(window._fv3ThemeUpdateCache)); } catch(e) {}
                var urlWarnings = (result.warnings || []).filter(function(w) { return w.type === 'url(' && w.url && !w.url.startsWith('data:'); });
                if (urlWarnings.length > 0) {
                    progress.section(fv3I18nOr('theme-external-urls', 'External URLs found'));
                    urlWarnings.forEach(function(w) { progress.log(w.file + ': ' + w.url, 'warning'); });
                    progress.log('');
                    progress.log(fv3I18nOr('theme-external-urls-keep', 'This theme references external URLs. Keep it?'));
                    var keep = await progress.confirm(fv3I18nOr('keep', 'Keep'), fv3I18nOr('delete', 'Delete'));
                    if (!keep) {
                        var del = await postForm(API + '/delete_theme.php', { entry: result.entry });
                        progress.log(del.ok ? fv3I18nOr('theme-deleted', 'Theme deleted.') : fv3I18nOr('theme-delete-failed', 'Could not delete the theme.'), del.ok ? 'success' : 'error');
                        progress.status(del.ok ? 'removed' : 'failed');
                    } else {
                        progress.status('complete');
                    }
                } else {
                    progress.status('complete');
                }
            }
        } catch (e) {
            progress.log(fv3I18nOr('error-reason', 'Error: $1', e.message), 'error');
            progress.status('failed');
        }

        await progress.done();
        loadThemes();
    }

    // Progress statuses are codes the dialog compares; each code is also its pack key
    var statusLabels = { 'in-progress': 'In Progress', complete: 'Complete', failed: 'Failed', removed: 'Removed', finished: 'Finished' };

    function showProgressDialog(title) {
        var html = '<pre id="fv3ProgressLog" style="text-align:left"></pre><hr>';
        swal({
            title: escapeAttr(title) + ' - <span id="fv3ProgressTitle">' + escapeAttr(fv3I18nOr('in-progress', 'In Progress')) + '</span><span class="fv3-swal-spinner">\u21BB</span>',
            text: html,
            html: true,
            showConfirmButton: false,
            showCancelButton: false,
            allowOutsideClick: false,
            animation: 'none',
            customClass: 'fv3-progress',
            // Its Done button is the one way out
            allowEscapeKey: false
        });
        var swalEl = document.querySelector('.sweet-alert');
        var titleEl = swalEl.querySelector('h2');
        var statusEl = document.getElementById('fv3ProgressTitle');
        var log = document.getElementById('fv3ProgressLog');
        var logParent = log.closest('p') || log.parentElement;
        // Unraid's sheet rules beat swal's inline display:block with !important; inline here instead (swal resets both)
        swalEl.style.display = 'flex';
        logParent.style.display = 'flex';
        // Off the button that opened it, which Enter would press again
        log.tabIndex = 0;
        log.focus();
        // csstool.css makes the log its own scroll box
        var scrollToEnd = function() { log.scrollTop = log.scrollHeight; };
        var btnContainer = swalEl.querySelector('.sa-button-container');
        var confirmContainer = swalEl.querySelector('.sa-confirm-button-container');
        var confirmBtn = confirmContainer ? confirmContainer.querySelector('.confirm') : null;
        var dotsEl = confirmContainer ? confirmContainer.querySelector('.la-ball-fall') : null;
        var currentSection = null;
        var statusCode = 'in-progress';

        if (confirmBtn) { confirmBtn.style.display = 'none'; confirmBtn.style.backgroundColor = 'transparent'; }
        btnContainer.style.display = 'block';
        if (confirmContainer) confirmContainer.style.display = 'inline-block';
        if (dotsEl) dotsEl.style.display = 'block';

        return {
            status: function(code) {
                statusCode = code || 'in-progress';
                statusEl.textContent = fv3I18nOr(statusCode, statusLabels[statusCode] || statusCode);
                var spinner = titleEl.querySelector('.fv3-swal-spinner');
                if (spinner) spinner.style.display = statusCode === 'complete' || statusCode === 'finished' ? 'none' : '';
            },
            section: function(title) {
                var s = document.createElement('fieldset');
                s.className = 'docker';
                s.innerHTML = '<legend>' + escapeAttr(title) + '</legend><p class="logLine"></p>';
                log.appendChild(s);
                currentSection = s.querySelector('.logLine');
                scrollToEnd();
            },
            log: function(msg, type) {
                var target = currentSection || log;
                var span = document.createElement('span');
                if (type === 'file') {
                    span.style.cssText = 'opacity:0.7;padding-left:4px';
                    span.innerHTML = '<i class="fa fa-file-text-o" style="margin-right:6px;opacity:0.5"></i>' + escapeAttr(msg);
                } else if (type === 'success') {
                    span.className = 'fv3-log-success';
                    span.textContent = msg;
                } else if (type === 'error') {
                    span.className = 'fv3-log-error';
                    span.textContent = msg;
                } else if (type === 'warning') {
                    span.className = 'fv3-log-warning';
                    span.textContent = msg;
                } else {
                    span.textContent = msg;
                }
                target.appendChild(span);
                target.appendChild(document.createElement('br'));
                scrollToEnd();
            },
            confirm: function(yesLabel, noLabel) {
                if (dotsEl) dotsEl.style.display = 'none';
                var actions = document.createElement('div');
                actions.style.cssText = 'text-align:center;padding:8px 0 0';
                actions.innerHTML = '<button class="confirm" style="background-color:transparent;margin:0 6px">' + escapeAttr(noLabel) + '</button> <button class="confirm" style="background-color:transparent;margin:0 6px">' + escapeAttr(yesLabel) + '</button>';
                btnContainer.appendChild(actions);
                // The buttons take their height from the log box
                scrollToEnd();
                return new Promise(function(resolve) {
                    var btns = actions.querySelectorAll('button');
                    btns[0].addEventListener('click', function() { actions.remove(); if (dotsEl) dotsEl.style.display = 'block'; resolve(false); });
                    btns[1].addEventListener('click', function() { actions.remove(); if (dotsEl) dotsEl.style.display = 'block'; resolve(true); });
                    btns[1].focus();
                });
            },
            done: function() {
                if (statusCode === 'in-progress' || statusCode === 'complete') this.status('finished');
                var spinner = titleEl.querySelector('.fv3-swal-spinner');
                if (spinner) spinner.style.display = 'none';
                if (dotsEl) dotsEl.style.display = 'none';
                if (confirmBtn) { confirmBtn.textContent = fv3I18nOr('done', 'Done'); confirmBtn.style.display = ''; }
                scrollToEnd();
                return new Promise(function(resolve) {
                    if (confirmBtn) {
                        // Once, and the dots as they were: every dialog has this same button and loader
                        confirmBtn.addEventListener('click', function() {
                            if (dotsEl) dotsEl.style.display = '';
                            swal.close();
                            resolve();
                        }, { once: true });
                        confirmBtn.focus();
                    }
                });
            }
        };
    }

    async function doBatchImport(repo, paths, branch) {
        var progress = showProgressDialog(fv3I18nOr('importing-themes-title', 'Importing Themes'));
        var succeeded = 0;
        var failed = 0;
        progress.status('in-progress');
        for (var i = 0; i < paths.length; i++) {
            var path = paths[i];
            progress.section(fv3I18nOr('downloading-item-n', 'Downloading: $1 ($2/$3)', path, i + 1, paths.length));
            var data = { repo: repo, path: path };
            if (branch) data.branch = branch;
            try {
                var result = await postFormJson(API + '/import_theme.php', data);
                if (result.error) {
                    progress.log(fv3I18nOr('failed-reason', 'Failed: $1', result.error), 'error');
                    failed++;
                } else {
                    result.files.forEach(function(f) { progress.log(f, 'file'); });
                    progress.log(fv3I18nOr('files-downloaded', '$1 file(s) downloaded', result.files.length), 'success');
                    if (!window._fv3ThemeUpdateCache) window._fv3ThemeUpdateCache = {};
                    window._fv3ThemeUpdateCache[result.name] = 'current';
                    var urlWarnings = (result.warnings || []).filter(function(w) { return w.type === 'url(' && w.url && !w.url.startsWith('data:'); });
                    if (urlWarnings.length > 0) {
                        urlWarnings.forEach(function(w) { progress.log(w.file + ': ' + w.url, 'warning'); });
                        progress.log(fv3I18nOr('theme-external-urls-keep', 'This theme references external URLs. Keep it?'));
                        var keep = await progress.confirm(fv3I18nOr('keep', 'Keep'), fv3I18nOr('delete', 'Delete'));
                        if (!keep) {
                            var del = await postForm(API + '/delete_theme.php', { entry: result.entry });
                            progress.log(del.ok ? fv3I18nOr('theme-deleted', 'Theme deleted.') : fv3I18nOr('theme-delete-failed', 'Could not delete the theme.'), del.ok ? 'success' : 'error');
                            failed++;
                        } else {
                            succeeded++;
                        }
                    } else {
                        succeeded++;
                    }
                }
            } catch (e) {
                progress.log(fv3I18nOr('error-reason', 'Error: $1', e.message), 'error');
                failed++;
            }
        }
        try { localStorage.setItem('fv3_theme_update_cache', JSON.stringify(window._fv3ThemeUpdateCache || {})); } catch(e) {}
        progress.status('finished');
        progress.section(fv3I18nOr('summary', 'Summary'));
        progress.log(failed ? fv3I18nOr('themes-imported-failed-summary', '$1 imported, $2 skipped/failed', succeeded, failed) : fv3I18nOr('themes-imported-summary', '$1 imported', succeeded));
        await progress.done();
        loadThemes();
    }

    function escapeAttr(s) { return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }

    async function postForm(url, data) {
        const csrfToken = document.querySelector('input[name="csrf_token"]')?.value || (typeof csrf_token !== 'undefined' ? csrf_token : '');
        const body = Object.entries({ ...data, csrf_token: csrfToken }).map(([k,v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
        return fv3FetchAnswer(await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body }));
    }

    // One theme POST: null when it went through, else why it did not
    async function themePostFailure(file, data) {
        try {
            const resp = await postForm(API + file, data);
            if (resp.ok) return null;
            try { return (await resp.json()).error || 'HTTP ' + resp.status; } catch (e) { return 'HTTP ' + resp.status; }
        } catch (e) {
            return e.message || fv3I18nOr('network-error', 'Network error');
        }
    }

    // A refused or failed toggle or delete shows why instead of passing silently; each returns whether it went through
    async function setThemeEnabled(entry, enable) {
        const reason = await themePostFailure('/toggle_theme.php', { entry: entry, enable: enable ? 'true' : 'false' });
        if (reason === null) return true;
        fv3SwalError(enable ? fv3I18nOr('theme-enable-failed', 'Could not enable the theme: $1', reason) : fv3I18nOr('theme-disable-failed', 'Could not disable the theme: $1', reason), 'SETTINGS');
        return false;
    }
    async function removeTheme(entry) {
        const reason = await themePostFailure('/delete_theme.php', { entry: entry });
        if (reason === null) return true;
        fv3SwalError(fv3I18nOr('theme-delete-failed', 'Could not delete the theme.') + ' ' + reason, 'SETTINGS');
        return false;
    }

    async function postFormJson(url, data) {
        try {
            const resp = await postForm(url, data);
            return await resp.json();
        } catch (e) { return { error: fv3I18nOr('network-error', 'Network error') }; }
    }

    function init() {
        document.querySelectorAll('.fv3-tier-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('.fv3-tier-btn').forEach(b => b.classList.remove('fv3-tier-active'));
                btn.classList.add('fv3-tier-active');
                document.querySelectorAll('.fv3-tier-panel').forEach(p => p.style.display = 'none');
                const panel = document.getElementById('fv3-tier-' + btn.dataset.tier);
                if (panel) panel.style.display = '';
            });
        });

        document.querySelectorAll('.fv3-subtab').forEach(tab => {
            tab.addEventListener('click', () => {
                var cssTextarea = document.getElementById('fv3-custom-css');
                if (cssTextarea) cssConfig[customCssKey(currentScope)] = cssTextarea.value;
                document.querySelectorAll('.fv3-subtab').forEach(t => t.classList.remove('fv3-subtab-active'));
                tab.classList.add('fv3-subtab-active');
                currentScope = tab.dataset.scope;
                renderVariables();
                if (cssTextarea) cssTextarea.value = cssConfig[customCssKey(currentScope)] || '';
                updateCssLabel();
            });
        });

        const cssTextarea = document.getElementById('fv3-custom-css');
        const urlWarning = document.getElementById('fv3-css-url-warning');
        if (cssTextarea) {
            var liveTimer = null;
            cssTextarea.addEventListener('input', () => {
                dirty = true;
                if (urlWarning) urlWarning.style.display = /url\s*\(/i.test(cssTextarea.value) ? '' : 'none';
                clearTimeout(liveTimer);
                liveTimer = setTimeout(() => {
                    var matches = cssTextarea.value.match(/--([a-zA-Z0-9-]+)\s*:\s*([^;}\n]+)/g);
                    if (matches) {
                        matches.forEach(function(m) {
                            var parts = m.match(/--([a-zA-Z0-9-]+)\s*:\s*(.+)/);
                            if (parts && varMeta[parts[1]]) {
                                setVal(parts[1], parts[2].trim());
                            }
                        });
                        renderVariables();
                    }
                }, 300);
            });
        }

        document.getElementById('fv3-user-notes')?.addEventListener('input', () => { dirty = true; });

        // Delegated once: loadThemes() rebuilds the cards and the delete bar on every call
        document.getElementById('fv3-theme-list')?.addEventListener('change', (e) => {
            if (!e.target.classList.contains('fv3-theme-select')) return;
            const list = e.currentTarget;
            const btn = list.querySelector('.fv3-theme-delete-selected');
            if (btn) btn.disabled = !list.querySelectorAll('.fv3-theme-select:checked').length;
        });
        document.getElementById('fv3-css-save')?.addEventListener('click', () => saveConfig());
        const onLoaded = (id, run, replacesAll) => document.getElementById(id)?.addEventListener('click', async () => { if (await isLoaded(replacesAll)) run(); });
        onLoaded('fv3-css-reset', resetConfig, true);
        onLoaded('fv3-css-save-preset', savePreset);
        onLoaded('fv3-css-export', exportConfig);
        onLoaded('fv3-css-import-btn', () => document.getElementById('fv3-css-import')?.click(), true);
        document.getElementById('fv3-css-import')?.addEventListener('change', (e) => {
            if (e.target.files[0]) importConfig(e.target.files[0]);
            e.target.value = '';
        });

        document.getElementById('fv3-theme-import-btn')?.addEventListener('click', importTheme);
        document.getElementById('fv3-theme-repo')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); importTheme(); } });

        window.addEventListener('beforeunload', function(e) {
            if (!dirty) return;
            e.preventDefault();
            e.returnValue = '';
        });

        detectUnraidTheme();
        loadConfig();
        loadThemes().then(() => maybeAutoCheckThemes());
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
