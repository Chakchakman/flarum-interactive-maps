#!/usr/bin/env bash
# Run after installed-archive.cjs. The clean install and its database are left alone.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]]
[[ "$GITHUB_JOB" == installed-archive && -n "$RUNNER_TEMP" && -n "$GITHUB_WORKSPACE" ]]
umask 077
forum="$RUNNER_TEMP/maps-release-forum"
source_dir="$RUNNER_TEMP/maps-release-source"
backup="$RUNNER_TEMP/maps-release-backup"
name=chakchakman/flarum-interactive-maps
[[ ! -e "$forum" && ! -e "$backup" && ! -e "$source_dir" ]]
mkdir "$backup" "$source_dir"
# Extract the verified artifact again without the browser job's node_modules.
tar -xzf "$GITHUB_WORKSPACE/interactive-maps-test-build.tar.gz" -C "$source_dir"
[[ "$(cat "$source_dir/BUILD-COMMIT.txt")" == "$GITHUB_SHA" ]]

composer create-project flarum/flarum "$forum" '^2.0' --no-install --no-interaction
cd "$forum"
composer require --no-interaction --with-all-dependencies flarum/core:2.0.2 flarum/tags:2.0.2 "$name:0.3.0"
jq -e --arg name "$name" 'any(.packages[]; .name == $name and .source.reference == "44d0e7d6bdbfc456eedacbf71e837488826dc0a6")' composer.lock
# The server and credentials are fixed to the disposable MariaDB service.
# CREATE without IF NOT EXISTS deliberately fails if this database already exists.
php -r '(new PDO("mysql:host=127.0.0.1;port=3306", "root", "archive-ci-only"))->exec("CREATE DATABASE maps_release_ci CHARACTER SET utf8mb4");'
jq -e 'select(.databaseConfiguration.host == "127.0.0.1" and .databaseConfiguration.port == 3306)
  | .databaseConfiguration.database = "maps_release_ci" | .baseUrl = "http://127.0.0.1:8899"' \
  "$RUNNER_TEMP/archive-install.json" > "$RUNNER_TEMP/maps-release-install.json"
php flarum install --file="$RUNNER_TEMP/maps-release-install.json"
php "$source_dir/tests/archive/upgrade.php" seed
cp composer.json composer.lock config.php "$backup/"
cp -a storage "$backup/"
test -s "$backup/database.bin"

composer config repositories.maps "$(jq -nc --arg url "$source_dir" \
  '{type:"path",url:$url,options:{symlink:false,versions:{"chakchakman/flarum-interactive-maps":"1.0.0"}}}')"
composer require --no-interaction "$name:1.0.0"
[[ ! -L "vendor/$name" ]]
cmp "$source_dir/BUILD-COMMIT.txt" "vendor/$name/BUILD-COMMIT.txt"
diff -qr "$source_dir/migrations" "vendor/$name/migrations"
for pass in first replay; do
  php flarum migrate
  php flarum cache:clear
  php "$source_dir/tests/archive/upgrade.php" "$pass"
done
echo "PASS: v0.3.0 -> archive $GITHUB_SHA, legacy rows, six migrations, defaults and replay"
