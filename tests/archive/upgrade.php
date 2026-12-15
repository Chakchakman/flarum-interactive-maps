<?php

// Synthetic data only. This helper never accepts a host, DB name or forum path.
$mode = $argv[1] ?? '';
$temp = getenv('RUNNER_TEMP');
if (PHP_SAPI !== 'cli' || getenv('GITHUB_ACTIONS') !== 'true' || getenv('RUNNER_ENVIRONMENT') !== 'github-hosted'
    || getenv('GITHUB_JOB') !== 'installed-archive' || !$temp || getcwd() !== realpath($temp.'/maps-release-forum')
    || !in_array($mode, ['seed', 'first', 'replay'], true)) {
    throw new RuntimeException('Only the isolated archive-upgrade job may run this fixture.');
}
$backup = $temp.'/maps-release-backup';
$db = new PDO('mysql:host=127.0.0.1;port=3306;dbname=maps_release_ci;charset=utf8mb4', 'root', 'archive-ci-only', [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
]);
$migrationFiles = glob('vendor/chakchakman/flarum-interactive-maps/migrations/*.php');
$expected = array_map(fn ($file) => basename($file, '.php'), $migrationFiles);
$applied = $db->query("SELECT migration FROM migrations WHERE extension='chakchakman-interactive-maps' ORDER BY migration")->fetchAll(PDO::FETCH_COLUMN);
if ($expected !== $applied || count($applied) !== ($mode === 'seed' ? 5 : 11)) {
    throw new RuntimeException("Unexpected extension migrations on $mode: ".json_encode($applied));
}
$domain = ['discussions', 'posts', 'chak_maps', 'chak_tokens', 'chak_map_embeds'];
$rows = fn ($table) => $db->query("SELECT * FROM `$table`".(in_array($table, $domain, true) ? ' ORDER BY id' : ''))->fetchAll();
if ($mode === 'seed') {
    $admin = (int) $db->query("SELECT id FROM users WHERE username='smokeadmin'")->fetchColumn();
    if (!$admin) throw new RuntimeException('Missing disposable administrator');
    $db->beginTransaction();
    $db->exec("INSERT INTO discussions (title,slug,created_at,user_id,comment_count)
        VALUES ('Upgrade','upgrade',NOW(),$admin,1)");
    $discussion = (int) $db->lastInsertId();
    $db->exec("INSERT INTO posts (discussion_id,number,created_at,user_id,type,content)
        VALUES ($discussion,1,NOW(),$admin,'comment','<t>Original post</t>')");
    $post = (int) $db->lastInsertId();
    $db->exec("UPDATE discussions SET first_post_id=$post WHERE id=$discussion");
    $db->exec("INSERT INTO chak_maps (title,background_url,creator_id,grid_size,grid_offset_x,grid_offset_y,grid_color,grid_line_width)
        VALUES ('Перевал','/pass.png',$admin,42,-5,7,'#12ab34',2.5)");
    $map = (int) $db->lastInsertId();
    $db->exec("INSERT INTO chak_tokens (map_id,name,image_url,owner_user_id,x,y)
        VALUES ($map,'Следопыт','/scout.png',$admin,0.3125,0.875)");
    $db->exec("INSERT INTO chak_map_embeds (post_id,map_id,created_by,display_position,starts_collapsed)
        VALUES ($post,$map,$admin,'above',1)");
    $db->commit();

    // Capture schema and every row, including binary values, before Composer changes anything.
    $copy = [];
    foreach ($db->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN) as $table) {
        $copy[$table] = ['schema' => $db->query("SHOW CREATE TABLE `$table`")->fetchColumn(1), 'rows' => $rows($table)];
    }
    $bytes = serialize($copy);
    if (file_put_contents("$backup/database.bin", $bytes) !== strlen($bytes)
        || file_get_contents("$backup/database.bin") !== $bytes) throw new RuntimeException('Backup failed');
    echo "Saved and verified the populated v0.3.0 database snapshot.\n";
    exit;
}

$copy = unserialize(file_get_contents("$backup/database.bin"), ['allowed_classes' => false]);
$state = [];
foreach ($domain as $table) {
    $old = $copy[$table]['rows'];
    $current = $state[$table] = $rows($table);
    if (!$old || count($current) !== count($old)) throw new RuntimeException("Row count changed in $table");
    foreach ($old as $i => $row) {
        if (array_intersect_key($current[$i], $row) !== $row) throw new RuntimeException("Changed legacy fields in $table");
    }
}
foreach ([
    'chak_maps' => 'requires_move_approval = 0 AND scene IS NULL AND rotation = 0',
    'chak_tokens' => 'hidden = 0 AND `condition` IS NULL',
    'chak_map_embeds' => 'session_name IS NULL AND session_paused = 0 AND session_gm_id IS NULL',
] as $table => $defaults) {
    if ((int) $db->query("SELECT COUNT(*) FROM $table WHERE $defaults")->fetchColumn() !== count($state[$table])) {
        throw new RuntimeException("Unexpected defaults in $table");
    }
}
if ($rows('chak_token_move_requests')) throw new RuntimeException('New move queue must be empty');
$state['journal'] = $db->query('SELECT * FROM migrations ORDER BY extension, migration')->fetchAll();
$snapshot = serialize($state);
if ($mode === 'first') {
    if (file_put_contents("$backup/first.bin", $snapshot) !== strlen($snapshot)) throw new RuntimeException('Snapshot failed');
} elseif (file_get_contents("$backup/first.bin") !== $snapshot) {
    throw new RuntimeException('Repeated migration changed data or migration history');
}
