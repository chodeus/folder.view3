<?php
    $loc = substr($_SESSION['locale'] ?? '', 0, 2);
    // Only a shipped pack is requested: an unsupported locale would 404 and skip the translate pass that runs once the pack loads
    if ($loc === '' || !is_file((($_SERVER['DOCUMENT_ROOT'] ?? '') ?: '/usr/local/emhttp') . "/plugins/folder.view3/langs/$loc.json")) { $loc = 'en'; }
    // Display Settings' number format (decimal mark first), as Unraid's Docker page reads it
    $fv3Number = is_array($display ?? null) && !empty($display['number']) ? (string)$display['number'] : '.,';
?>
<script src="/plugins/folder.view3/scripts/include/CLDRPluralRuleParser.js"></script>
<script src="/plugins/folder.view3/scripts/include/jquery.i18n.js"></script>
<script src="/plugins/folder.view3/scripts/include/jquery.i18n.messagestore.js"></script>
<script src="/plugins/folder.view3/scripts/include/jquery.i18n.fallbacks.js"></script>
<script src="/plugins/folder.view3/scripts/include/jquery.i18n.language.js"></script>
<script src="/plugins/folder.view3/scripts/include/jquery.i18n.parser.js"></script>
<script src="/plugins/folder.view3/scripts/include/jquery.i18n.emitter.js"></script>
<script src="/plugins/folder.view3/scripts/include/jquery.i18n.emitter.bidi.js"></script>
<script>
    // The style sheets' mark of a light theme: Unraid 7.0 has no colour variables and names its theme nowhere on the page
    document.documentElement.classList.toggle('fv3-light', <?= json_encode(in_array($display['theme'] ?? '', ['white', 'azure'], true)) ?>);
    // A value as a JavaScript string literal inside an inline on*= handler: the browser decodes HTML entities
    // before parsing the attribute as JS, so the JSON form is escaped whole and supplies its own quotes
    window.fv3JsArg = (v) => escapeHtml(JSON.stringify(String(v ?? '')));
    window.fv3DecimalPoint = <?= json_encode(substr($fv3Number, 0, 1)) ?>;
    // Shared by every FV3 page: $.i18n returns the key itself until the pack loads, so fall back to English with $n filled in
    window.fv3I18nOr = (key, fallback, ...args) => {
        const s = $.i18n(key, ...args);
        return s && s !== key ? s : fallback.replace(/\$(\d+)/g, (m, n) => (args[n - 1] !== undefined ? args[n - 1] : m));
    };
    // The server's JSON error when it sent one, else the HTTP status (HTTP/2 carries no status text)
    window.fv3FailReason = (err) => err?.responseJSON?.error || (err?.status ? 'HTTP ' + err.status : err?.statusText || err?.message || fv3I18nOr('unknown-error', 'Unknown error'));
    // True when a POST to the plugin's server never reached it: no X-FV3-Answer header (fv3_post_init), and either a success that is
    // not JSON (Unraid's empty 200 for a stale csrf_token before 7.4, or its login page) or 7.4's own 403 for that token
    window.fv3NotPluginAnswer = (status, marker, body) => {
        if (marker) return false;
        let json;
        try { json = JSON.parse(body); } catch (e) { return status >= 200 && status < 300; }
        return status === 403 && /csrf_token$/.test(json?.error || '');
    };
    window.fv3DroppedAnswer = () => ({ error: fv3I18nOr('request-dropped', 'Unraid did not accept the request. Reload the page and try again.') });
    // $.post to the plugin's server then fails with that reason, marked fv3Dropped; fetch callers get it as the 403 Unraid 7.4 answers.
    // Out of reach here: jQuery's global ajaxSuccess event and a statusCode[200] option still fire for such a POST
    $.ajaxPrefilter((options, originalOptions, jqXHR) => {
        if (options.type?.toUpperCase() !== 'POST' || !options.url?.includes('/plugins/folder.view3/server/')) return;
        const answered = $.Deferred();
        const dropped = (xhr) => fv3NotPluginAnswer(xhr.status, xhr.getResponseHeader('X-FV3-Answer'), xhr.responseText);
        jqXHR.done(function(data, status, xhr) {
            if (!dropped(xhr)) { answered.resolveWith(this, arguments); return; }
            xhr.fv3Dropped = true;
            xhr.responseJSON = fv3DroppedAnswer();
            // jQuery counts it a success, so debug.js's ajaxError hook never sees it
            if (window.fv3RecordFailure) fv3RecordFailure('POST', options.url, xhr.status, 'not answered by the plugin', '');
            answered.rejectWith(this, [xhr, 'error', 'not answered by the plugin']);
        }).fail(function(xhr) {
            // jQuery's own parse failure (dataType json) of such an answer, and Unraid 7.4's 403, are the same drop
            if (dropped(xhr)) { xhr.fv3Dropped = true; xhr.responseJSON = fv3DroppedAnswer(); }
            answered.rejectWith(this, arguments);
        });
        // from here every handler, the caller's included, hangs off `answered`
        answered.promise(jqXHR);
    });
    window.fv3FetchAnswer = async (resp) => {
        if (resp.headers.get('X-FV3-Answer') || !fv3NotPluginAnswer(resp.status, null, await resp.clone().text())) return resp;
        if (window.fv3RecordFailure) fv3RecordFailure('POST', resp.url, resp.status, 'not answered by the plugin', '');
        return new Response(JSON.stringify(fv3DroppedAnswer()), { status: 403 });
    };
    // A folder's regex with its Match and Ignore case, mirrored from server/lib.match.php; folder_match_test.js runs both.
    // What Match reads of one container: read_info.php's entry (Docker's list fields plus `info`), the image as Unraid lists it
    window.fv3MatchFacts = (ct) => {
        const nets = ct?.NetworkSettings?.Networks;
        const networks = nets && typeof nets === 'object' && !Array.isArray(nets) ? Object.keys(nets) : [];
        const mode = ct?.HostConfig?.NetworkMode;
        if (typeof mode === 'string' && mode !== '') networks.push(mode);
        const image = ct?.info?.Config?.Image;
        const compose = ct?.Labels?.['com.docker.compose.project'];
        return { image: typeof image === 'string' ? image : '', compose: typeof compose === 'string' ? compose : '', networks: [...new Set(networks)] };
    };
    // What a container is known by after a rename, which gives it a new ID on Unraid: its Compose service, or its image.
    // One that `docker compose run` made has its service's labels and is not it
    window.fv3ContainerIdentity = (ct) => {
        const config = ct?.info?.Config, label = (key) => config?.Labels?.[`com.docker.compose.${key}`];
        if (label('oneoff') === 'True') return '';
        return label('project') && label('service') ? `compose:${label('project')}/${label('service')}/${label('container-number') || 1}` : config?.Image || '';
    };
    // The Match a folder's regex reads: a VM folder (docker false) and an unknown value read the name
    window.fv3MatchSource = (folder, docker = true) => (docker && ['image', 'network', 'compose'].includes(folder?.regexMatch) ? folder.regexMatch : 'name');
    // fn(name, facts) for a folder; null for a blank regex, and throws on one that does not compile. A VM folder (docker false) matches names
    window.fv3FolderMatcher = (folder, docker = true) => {
        if (typeof folder?.regex !== 'string' || folder.regex.trim() === '') return null;
        const re = new RegExp(folder.regex, folder.regexIgnoreCase === true ? 'i' : '');
        // A container with no such value (no Compose project, say) is not matched, whatever the regex
        const test = (v) => typeof v === 'string' && v !== '' && re.test(v);
        const source = fv3MatchSource(folder, docker);
        if (source === 'image') return (name, facts) => test(facts?.image);
        if (source === 'compose') return (name, facts) => test(facts?.compose);
        if (source === 'network') return (name, facts) => (Array.isArray(facts?.networks) ? facts.networks : []).some(test);
        return (name) => re.test(name);
    };
    // The Defaults tab's settings as a folder's own: what Apply Defaults writes, and what a folder saved without one is drawn with
    window.fv3DefaultFolderSettings = (settings) => ({
        preview: parseInt(settings.default_preview !== undefined ? settings.default_preview : '1', 10),
        preview_hover: settings.default_preview_hover === 'yes',
        preview_status: settings.default_preview_status || 'none',
        preview_grayscale: settings.default_preview_grayscale === 'yes',
        preview_webui: settings.default_preview_webui === 'yes',
        preview_logs: settings.default_preview_logs === 'yes',
        preview_console: settings.default_preview_console === 'yes',
        preview_update: settings.default_preview_update === 'yes',
        preview_update_color: settings.default_update_color || '',
        preview_update_folder: settings.default_preview_update_folder === 'yes',
        preview_update_folder_color: settings.default_update_folder_color || '',
        preview_vertical_bars: settings.default_preview_vertical_bars === 'yes',
        preview_vertical_bars_color: settings.default_vertical_bars_color || '',
        preview_border: settings.default_preview_border === 'yes',
        preview_border_color: settings.default_border_color || '',
        preview_row_separator: settings.default_row_separator === 'yes',
        preview_row_separator_color: settings.default_separator_color || '',
        preview_text_width: settings.default_preview_text_width || '',
        preview_overflow: settings.default_overflow === 'scroll' ? 2 : settings.default_overflow === 'expand' ? 1 : 0,
        context: parseInt(settings.default_context !== undefined ? settings.default_context : '1', 10),
        context_trigger: parseInt(settings.default_context_trigger || '0', 10),
        context_graph: parseInt(settings.default_context_graph || '1', 10),
        context_graph_time: parseInt(settings.default_context_graph_time || '60', 10),
        update_column: settings.default_update_column === 'yes'
    });
    // Fills in what a folder was saved without. One that locks its colours keeps an unset colour unset
    window.fv3FillFolderSettings = (settings, defaults) => {
        for (const [key, value] of Object.entries(defaults)) {
            if (settings.lock_colors && key.endsWith('_color')) continue;
            if ([undefined, null, ''].includes(settings[key])) settings[key] = value;
        }
        return settings;
    };
    // The #rrggbb a highlighted name shows on this page: its colour, or the orange when that is unset or no colour. Needs the page's rgbToHex
    window.fv3HighlightHex = (color) => {
        const $name = $('<span class="orange-text">').css('color', color || '').appendTo('body');
        const hex = rgbToHex($name.css('color'));
        $name.remove();
        return hex;
    };
    // switchButton labels in the pack's words, upper-cased like the English OFF/ON
    window.fv3SwitchLabels = () => ({ off_label: fv3I18nOr('off', 'Off').toUpperCase(), on_label: fv3I18nOr('on', 'On').toUpperCase() });
    if(typeof folderi18n === 'undefined' ) {
        folderi18n = () => {};
    }
    $.i18n({
        'locale': <?= json_encode($loc) ?>
    }).load(<?php
        // autov() versions each URL so an update's new keys aren't masked by a cached pack
        $packs = [];
        if ($loc != 'en') { $packs[$loc] = autov("/plugins/folder.view3/langs/$loc.json", true); }
        $packs['en'] = autov('/plugins/folder.view3/langs/en.json', true);
        echo json_encode($packs);
    // Wait for the pack AND DOM ready: pages define their own folderi18n in a later <script>, so a
    // cached pack resolves first and calls the stub. Failure stays a no-op — .i18n() with no messages shows raw keys.
    ?>).then(() => $(() => folderi18n()), () => {});
</script>