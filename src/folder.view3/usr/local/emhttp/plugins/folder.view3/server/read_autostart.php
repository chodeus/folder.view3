<?php
    require_once("/usr/local/emhttp/plugins/folder.view3/server/lib.php");
    fv3_get_init();
    header('Content-Type: application/json');
    $cfg = readAutostartConfig();
    // A renamed container has its old name's place here too, before a sync in Custom mode saves it (fv3_custom_sequence)
    if ($cfg['sequence']) {
        $ctNames = fv3_read_container_names(new DockerClient());
        if ($ctNames['complete']) $cfg['sequence'] = fv3_follow_renamed($cfg['sequence'], $ctNames['names']);
    }
    $autoStartFile = fv3_autostart_file();
    $entries = [];
    if (file_exists($autoStartFile)) {
        $lines = fv3_read_autostart_lines($autoStartFile);
        // Unreadable is an error, not "nothing autostarts"
        if ($lines === null) { fv3_error_log('read_autostart', "$autoStartFile is unreadable"); http_response_code(500); echo json_encode(['error' => 'The autostart file could not be read']); exit; }
        foreach ($lines as $line) {
            $parts = explode(' ', $line, 2);
            $entries[] = ['name' => $parts[0], 'wait' => isset($parts[1]) ? (int)trim($parts[1]) : 0];
        }
    }
    // updateAutostartConfiguration writes the stock path, as Unraid does (DockerClient.php); only FV3 reads a dockerMan.cfg override
    $apiFile = $autoStartFile === '/var/lib/docker/unraid-autostart';
    echo json_encode(['mode' => $cfg['mode'], 'sequence' => $cfg['sequence'], 'autostart' => $entries, 'apiFile' => $apiFile]);
?>
