<?php
    // A folder's regex with its Match and Ignore case, mirrored by langs/script.php (fv3MatchSource, fv3MatchFacts, fv3FolderMatcher); folder_match_test.js runs both

    // What a folder's Match may read; any other saved value reads as name (fv3_normalize_folders)
    const FV3_MATCH_SOURCES = ['name', 'image', 'network', 'compose'];

    // The regex for preg_match: only a / not already escaped gets a backslash, so linuxserver\/ compiles here as it does on the page;
    // u, so é is one character and Ignore case folds É to it, as on the page
    function fv3_regex_pattern(string $regex, bool $ignoreCase = false): string {
        $out = '';
        for ($i = 0, $n = strlen($regex); $i < $n; $i++) {
            if ($regex[$i] === '\\' && $i + 1 < $n) { $out .= $regex[$i] . $regex[++$i]; continue; }
            $out .= $regex[$i] === '/' ? '\/' : $regex[$i];
        }
        return '/' . $out . '/u' . ($ignoreCase ? 'i' : '');
    }

    // What Match reads of one container: its entry in Docker's list plus info.Config.Image, the image it was created from as Unraid
    // lists it (Docker's list shows an image ID once that image's tag moves to a newer image)
    function fv3_match_facts($ct): array {
        $ct = is_array($ct) ? $ct : [];
        $networks = is_array($ct['NetworkSettings']['Networks'] ?? null) ? array_map('strval', array_keys($ct['NetworkSettings']['Networks'])) : [];
        $mode = $ct['HostConfig']['NetworkMode'] ?? '';
        if (is_string($mode) && $mode !== '') { $networks[] = $mode; }
        $image = $ct['info']['Config']['Image'] ?? '';
        $compose = $ct['Labels']['com.docker.compose.project'] ?? '';
        return ['image' => is_string($image) ? $image : '', 'compose' => is_string($compose) ? $compose : '', 'networks' => array_values(array_unique($networks))];
    }

    // fn(string $name, array $facts): bool for a folder; null for a blank regex or one that does not compile, which match nothing
    function fv3_folder_matcher(array $folder): ?callable {
        $regex = $folder['regex'] ?? null;
        // trim, not empty(): a regex of "0" is a regex
        if (!is_string($regex) || trim($regex) === '') { return null; }
        $pattern = fv3_regex_pattern($regex, ($folder['regexIgnoreCase'] ?? false) === true);
        if (@preg_match($pattern, '') === false) { return null; }
        // A container with no such value (no Compose project, say) is not matched, whatever the regex
        $test = fn($v): bool => is_string($v) && $v !== '' && preg_match($pattern, $v) === 1;
        return match ($folder['regexMatch'] ?? 'name') {
            'image' => fn(string $name, array $facts): bool => $test($facts['image'] ?? ''),
            'compose' => fn(string $name, array $facts): bool => $test($facts['compose'] ?? ''),
            'network' => fn(string $name, array $facts): bool => count(array_filter(is_array($facts['networks'] ?? null) ? $facts['networks'] : [], $test)) > 0,
            default => fn(string $name, array $facts = []): bool => preg_match($pattern, $name) === 1,
        };
    }
