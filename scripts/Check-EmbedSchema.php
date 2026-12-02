<?php
// Read-only preflight for an existing Flarum. Run from its root (file or stdin).
if (PHP_SAPI !== 'cli' || !is_file(getcwd().'/site.php')) {
    fwrite(STDERR, "Run from the installed Flarum root.\n");
    exit(1);
}
$container = (require getcwd().'/site.php')->bootApp()->getContainer();
$id = 'chakchakman-interactive-maps';
$manager = $container->make(\Flarum\Extension\ExtensionManager::class);
$db = $container->make(\Illuminate\Database\ConnectionInterface::class);
$ran = $container->make(\Flarum\Database\MigrationRepositoryInterface::class)->getRan($id);
$schema = $db->getSchemaBuilder();
$extension = $manager->getExtension($id);
if (!$extension || !$manager->isEnabled($id)
    || !$schema->hasColumn('chak_map_embeds', 'display_position')
    || !$schema->hasColumn('chak_map_embeds', 'starts_collapsed')
    || !in_array('2026_10_27_000005_add_embed_presentation', $ran, true)) {
    fwrite(STDERR, "Presentation schema not ready. No migration performed.\n");
    exit(2);
}
echo "EMBED_SCHEMA_READY\n";
