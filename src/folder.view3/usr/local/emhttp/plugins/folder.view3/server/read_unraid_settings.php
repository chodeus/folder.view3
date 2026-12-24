<?php
    require_once("/usr/local/emhttp/plugins/folder.view3/server/lib.php");
    fv3_get_init();
    header('Content-Type: application/json');
    echo json_encode(fv3_unraid_settings(), JSON_INVALID_UTF8_SUBSTITUTE);
?>
