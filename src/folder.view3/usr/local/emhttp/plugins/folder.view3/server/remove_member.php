<?php
    require_once("/usr/local/emhttp/plugins/folder.view3/server/lib.php");
    fv3_post_init();
    $type = fv3_validate_type($_POST['type'] ?? '');
    $removed = fv3_post_required('removed');
    // A VM's UUID, or a container's name as lib.order.php takes one
    if (!preg_match($type === 'vm' ? '/\A[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\z/i' : '/\A[a-zA-Z0-9][a-zA-Z0-9_.-]*\z/', $removed)) {
        http_response_code(400);
        exit;
    }
    takeOutRemoved($type, $removed);
    fv3_ok();
?>
