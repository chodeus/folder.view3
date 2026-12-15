<?php
    // Folder rules: a Docker folder's regex field holds a regex, or one rule as the whole field (tag:arr, net:br0, compose:immich).
    // langs/script.php prints these presets and mirrors the matcher as fv3FolderMatcher for the pages; folder_rules_test.js runs both

    // Preset name => the app names it matches (a case-insensitive regex, the same in PCRE and JavaScript)
    function fv3_rule_presets(): array {
        return [
            'arr' => 'radarr|sonarr|lidarr|prowlarr|bazarr|readarr|whisparr|tdarr|unpackerr',
            'media' => 'plex|jellyfin|emby|kodi|tautulli|overseerr|jellyseerr|navidrome|audiobookshelf',
            'downloaders' => 'qbittorrent|transmission|deluge|sabnzbd|nzbget|aria2|jdownloader',
            'networking' => 'wireguard|tailscale|cloudflared|adguard|pihole|nginx|traefik|caddy|swag|openvpn',
            'automation' => 'homeassistant|home-assistant|zigbee2mqtt|nodered|esphome|mosquitto|mqtt',
            'database' => 'postgres|mariadb|mysql|redis|mongodb|influxdb',
            'monitoring' => 'grafana|prometheus|uptime-kuma|glances|netdata|dozzle',
        ];
    }

    // What a rule reads of one container: its entry in Docker's list plus `info` (inspect), as read_info.php sends it. The image is the one it
    // was created from (info.Config.Image): Docker's list shows an image ID instead once that image's tag moves to a newer image
    function fv3_rule_facts($rc): array {
        $rc = is_array($rc) ? $rc : [];
        $networks = is_array($rc['NetworkSettings']['Networks'] ?? null) ? array_map('strval', array_keys($rc['NetworkSettings']['Networks'])) : [];
        $mode = $rc['HostConfig']['NetworkMode'] ?? '';
        if (is_string($mode) && $mode !== '') { $networks[] = $mode; }
        $image = $rc['info']['Config']['Image'] ?? null;
        if (!is_string($image) || $image === '') { $image = $rc['Image'] ?? ''; }
        $compose = $rc['Labels']['com.docker.compose.project'] ?? '';
        return ['image' => is_string($image) ? $image : '', 'compose' => is_string($compose) ? $compose : '', 'networks' => array_values(array_unique($networks))];
    }

    // fn(string $name, array $facts): bool for a folder's regex field; null for a regex that does not compile (it matches nothing)
    function fv3_folder_matcher(string $field): ?callable {
        if (preg_match('/^[ \t]*tag:[ \t]*[a-z0-9-]+([ \t]*,[ \t]*tag:[ \t]*[a-z0-9-]+)*[ \t]*$/iD', $field)) {
            preg_match_all('/tag:[ \t]*([a-z0-9-]+)/i', $field, $m);
            $presets = fv3_rule_presets();
            $res = [];
            foreach ($m[1] as $tag) {
                $tag = strtolower($tag);
                if (isset($presets[$tag])) { $res[] = '/' . $presets[$tag] . '/i'; }
            }
            return function (string $name, array $facts) use ($res): bool {
                foreach ($res as $re) {
                    if (preg_match($re, $name) || preg_match($re, $facts['image'] ?? '')) { return true; }
                }
                return false;
            };
        }
        if (preg_match('/^[ \t]*(net|compose):[ \t]*([a-z0-9][a-z0-9_.-]*)[ \t]*$/iD', $field, $m)) {
            $want = strtolower($m[2]);
            if (strtolower($m[1]) === 'net') {
                return fn(string $name, array $facts): bool => in_array($want, array_map('strtolower', $facts['networks'] ?? []), true);
            }
            return fn(string $name, array $facts): bool => strtolower($facts['compose'] ?? '') === $want;
        }
        $regex = '/' . str_replace('/', '\/', $field) . '/';
        if (@preg_match($regex, '') === false) { return null; }
        return fn(string $name, array $facts): bool => preg_match($regex, $name) === 1;
    }
