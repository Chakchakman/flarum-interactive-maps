<?php
// Read-only preflight for an existing Flarum. Run from its root (file or stdin).
if (PHP_SAPI !== 'cli' || !is_file(getcwd().'/site.php')) {
    file_put_contents('php://stderr', "Run from the installed Flarum root.\n");
    exit(1);
}
// STDIN/STDERR constants are not guaranteed when PHP reads code from stdin.
// Do not print exception payloads: a connection error may include configuration.
$missing = [];
$step = 'boot Flarum';
try {
    $container = (require getcwd().'/site.php')->bootApp()->getContainer();
    $id = 'chakchakman-interactive-maps';
    $step = 'check extension state';
    $manager = $container->make(\Flarum\Extension\ExtensionManager::class);
    if (!$manager->getExtension($id)) $missing[] = 'extension not installed';
    elseif (!$manager->isEnabled($id)) $missing[] = 'extension disabled';
    $step = 'read presentation columns';
    $schema = $container->make(\Illuminate\Database\ConnectionInterface::class)->getSchemaBuilder();
    foreach (['display_position', 'starts_collapsed'] as $column) {
        if (!$schema->hasColumn('chak_map_embeds', $column)) $missing[] = 'missing chak_map_embeds.'.$column;
    }
    $step = 'read migration journal';
    $ran = $container->make(\Flarum\Database\MigrationRepositoryInterface::class)->getRan($id);
    if (!in_array('2026_10_27_000005_add_embed_presentation', $ran, true)) {
        $missing[] = 'missing embed-presentation migration record';
    }
} catch (Throwable $error) {
    file_put_contents('php://stderr', 'Cannot '.$step.' ('.get_class($error)."). No migration performed.\n");
    exit(1);
}
if ($missing) {
    file_put_contents('php://stderr', 'Presentation schema not ready: '.implode(', ', $missing).". No migration performed.\n");
    exit(2);
}
echo "EMBED_SCHEMA_READY\n";
