<?php
    // known-docker.json: the containers the pages have seen, name => origin (`was`: its earlier names; `gone`: when it went, counted up).
    // fv3FollowContainers (customEvents.js) reads and rewrites it to tell a container that came back under another name from one that is gone

    // What a container is made from, by docker inspect: it tells it after a rename, which gives it a new ID on Unraid. '' is left out
    function fv3_container_origin(array $details): array {
        $image = (string)($details['Config']['Image'] ?? '');
        $labels = $details['Config']['Labels'] ?? null;
        $label = fn(string $key): string => (string)($labels["com.docker.compose.$key"] ?? '');
        $data = [];
        foreach ($details['Mounts'] ?? [] as $mount) {
            // Folders under /mnt and /boot and named volumes: not Docker's socket or /etc/localtime, nor a volume Docker made up the name of
            $volume = ($mount['Type'] ?? '') === 'volume';
            $from = (string)($volume ? $mount['Name'] ?? '' : $mount['Source'] ?? '');
            if (preg_match($volume ? '#^(?![0-9a-f]{64}$).#' : '#^/(mnt|boot)/#', $from)) $data[] = [$from, $mount['Destination'] ?? ''];
        }
        sort($data);
        $hash = fn(array $value): string => md5(json_encode($value, JSON_INVALID_UTF8_SUBSTITUTE));
        // One that `docker compose run` made has its service's labels and is not it
        $service = $label('oneoff') !== 'True';
        return array_filter([
            'image' => $image,
            // The image goes in without its tag
            'data' => $data ? $hash([preg_replace('#[:@][^/]*$#', '', $image), $data]) : '',
            // Hashed: a command can hold a password
            'command' => $data ? $hash([$details['Path'] ?? '', $details['Args'] ?? []]) : '',
            'project' => $label('project'),
            'service' => $service ? $label('service') : '',
            'number' => $service ? $label('container-number') : '',
            'dir' => $label('project.working_dir'),
            'files' => $label('project.config_files'),
        ], fn(string $value): bool => $value !== '');
    }

    function readKnownContainers(): string {
        global $configDir;
        $file = "$configDir/known-docker.json";
        $raw = file_exists($file) ? @file_get_contents($file) : '{}';
        if ($raw === false) {
            // Fail the request: the page then follows nothing and writes nothing over it
            fv3_error_log('readKnownContainers', 'known-docker.json is unreadable');
            http_response_code(500);
            return json_encode(['error' => 'known-docker.json is unreadable']);
        }
        // Anything but a map of names is replaced by this load's containers
        return json_encode((object)fv3_known_containers($raw));
    }

    function saveKnownContainers(string $data): void {
        global $configDir;
        $known = fv3_known_containers($data);
        // A page with no container to show sends nothing
        if (!$known) { http_response_code(400); exit; }
        $json = json_encode((object)$known);
        // A page that draws one load twice sends it twice
        if (@file_get_contents("$configDir/known-docker.json") === $json) return;
        if (!fv3_atomic_write("$configDir/known-docker.json", $json)) {
            fv3_error_log('saveKnownContainers', 'could not write known-docker.json');
            http_response_code(500);
            header('Content-Type: application/json');
            echo json_encode(['error' => 'Could not write known-docker.json, the list of containers seen before']);
            exit;
        }
    }

    // The names and origins in $json, without what is no origin
    function fv3_known_containers(string $json): array {
        $known = [];
        $decoded = json_decode($json, true);
        foreach (is_array($decoded) && !array_is_list($decoded) ? $decoded : [] as $name => $origin) {
            if (!is_array($origin)) continue;
            $clean = [];
            foreach (['image', 'data', 'command', 'project', 'service', 'number', 'dir', 'files'] as $key) {
                if (is_string($origin[$key] ?? null) && $origin[$key] !== '') $clean[$key] = $origin[$key];
            }
            $was = is_array($origin['was'] ?? null) ? array_values(array_filter($origin['was'], 'is_string')) : [];
            if ($was) $clean['was'] = $was;
            if (is_int($origin['gone'] ?? null) && $origin['gone'] > 0) $clean['gone'] = $origin['gone'];
            $known[$name] = (object)$clean;
        }
        return $known;
    }

    // $names with a renamed container's old name replaced by its new one, by `was`. $running must be Docker's whole list. Mirrors the
    // restored folder step of fv3FollowContainers: an old name that another container had since, or that two running ones had, stays
    function fv3_follow_renamed(array $names, array $running): array {
        global $configDir;
        $missing = array_diff($names, $running);
        if (!$missing) return $names;
        $known = fv3_known_containers((string)@file_get_contents("$configDir/known-docker.json"));
        foreach ($missing as $at => $old) {
            if (isset($known[$old])) continue;
            $new = array_values(array_filter($running, fn($name) => in_array($old, $known[$name]->was ?? [], true)));
            if (count($new) === 1 && !in_array($new[0], $names, true)) $names[$at] = $new[0];
        }
        return $names;
    }
