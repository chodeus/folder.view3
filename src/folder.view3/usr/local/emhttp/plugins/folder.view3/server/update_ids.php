<?php
    require_once("/usr/local/emhttp/plugins/folder.view3/server/lib.php");
    fv3_post_init();
    $type = fv3_validate_type($_POST['type'] ?? '');
    updateFolderIds($type, fv3_post_string('data', '{}'));
    // After the folders: a rename that could not be saved is found again on the next load
    if ($type === 'docker' && isset($_POST['known'])) { saveKnownContainers(fv3_post_string('known')); }
    fv3_ok();
?>
