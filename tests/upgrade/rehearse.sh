#!/usr/bin/env bash
# Runs on the hosted Actions runner only, against the job's disposable MariaDB service.
set -euo pipefail
[[ "$GITHUB_ACTIONS" == true && -n "$RUNNER_TEMP" && -n "$DB_CONTAINER" ]]
forum="$RUNNER_TEMP/upgrade-forum"
subject="$GITHUB_WORKSPACE/subject"
suite="$GITHUB_WORKSPACE/suite"
# Rehearse the same immutable source/destination pair as the Windows installer.
installer_pin() {
  local value
  value=$(awk -v key="$1" '$1 == ("$" key) && $2 == "=" { print $3 }' "$suite/scripts/Upgrade-EmbedUploadLab.ps1" | tr -d "'\r")
  [[ "$value" =~ ^[0-9a-f]{40}$ ]] || { echo "Invalid installer pin: $1" >&2; return 1; }
  printf '%s\n' "$value"
}
case "$UPGRADE_ROUTE" in
  presentation) old=$(installer_pin baseline); old_columns=0 ;;
  build-only) old=$(installer_pin buildBaseline); old_columns=2 ;;
  *) exit 2 ;;
esac
target=$(installer_pin target)
database=maps_upgrade_ci
copy=maps_upgrade_restore_ci
migration=2026_10_27_000005_add_embed_presentation

# No host/database override: both databases live inside this job's service container.
db() {
  docker exec -i "$DB_CONTAINER" sh -c 'export MYSQL_PWD="$MARIADB_ROOT_PASSWORD"; exec mariadb -uroot -BN "$@"' db "$@"
}
domain_rows() {
  local posts=''
  # The browser adds one reply. Still compare every pre-existing post by its
  # original ID from the restored copy, and *all* maps, tokens and links.
  if [[ "${2:-}" == original-posts ]]; then posts="WHERE id IN (SELECT id FROM $copy.posts)"; fi
  db "$1" <<SQL
SELECT id, title, first_post_id, user_id FROM discussions ORDER BY id;
SELECT id, discussion_id, number, user_id, type, content FROM posts $posts ORDER BY id;
SELECT * FROM chak_maps ORDER BY id;
SELECT * FROM chak_tokens ORDER BY id;
SELECT id, map_id, post_id, created_by, created_at, updated_at FROM chak_map_embeds ORDER BY id;
SQL
  if [[ "$UPGRADE_ROUTE" == build-only || "${2:-}" == original-posts ]]; then
    db "$1" -e 'SELECT id, display_position, starts_collapsed FROM chak_map_embeds ORDER BY id'
  fi
}
migrations() {
  db "$1" -e "SELECT COALESCE(extension,'<core>'), migration FROM migrations" | LC_ALL=C sort
}
presentation_columns() {
  db "$1" -e "SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='chak_map_embeds' AND COLUMN_NAME IN ('display_position','starts_collapsed')"
}
build_subject() (
  cd "$subject/js"
  npm ci
  if [[ "$(git -C "$subject" rev-parse HEAD)" == "$target" ]]; then npm audit; fi
  npm run build
)
forum_browser() (
  cd "$forum"
  php -S 127.0.0.1:8888 -t public >"$RUNNER_TEMP/upgrade-http-$1.log" 2>&1 &
  server=$!
  trap 'kill "$server" 2>/dev/null || true; wait "$server" 2>/dev/null || true' EXIT
  for unused in {1..30}; do
    kill -0 "$server"
    if curl --silent --fail --max-time 2 http://127.0.0.1:8888/ >/dev/null; then break; fi
    sleep 1
  done
  curl --silent --show-error --fail --max-time 5 http://127.0.0.1:8888/ >/dev/null
  node "$suite/tests/browser/upgrade-rehearsal.cjs" "$1"
)
case "$1" in
  install)
    git -C "$subject" switch --detach "$old"
    [[ "$(git -C "$subject" rev-parse HEAD)" == "$old" ]]
    build_subject
    composer create-project flarum/flarum "$forum" '^2.0' --no-install --no-interaction
    cd "$forum"
    composer config repositories.maps "$(jq -nc --arg url "$subject" \
      '{type:"path",url:$url,options:{symlink:true,versions:{"chakchakman/flarum-interactive-maps":"dev-upgrade-fixture"}}}')"
    composer require --with-all-dependencies --no-interaction 'flarum/core:2.0.2' 'intervention/image:3.11.10' 'chakchakman/flarum-interactive-maps:dev-upgrade-fixture'
    cat > "$RUNNER_TEMP/upgrade-install.json" <<'JSON'
{"baseUrl":"http://127.0.0.1:8888","debug":true,"databaseConfiguration":{"driver":"mysql","host":"127.0.0.1","port":3306,"database":"maps_upgrade_ci","username":"root","password":"temporary-ci-only","prefix":""},"adminUser":{"username":"smokeadmin","password":"Smoke-test-only-9821","email":"smoke@example.test"},"settings":{"forum_title":"Populated upgrade rehearsal","mail_driver":"log"},"extensions":"flarum-lang-english,flarum-bbcode,flarum-markdown,chakchakman-interactive-maps"}
JSON
    php flarum install --file="$RUNNER_TEMP/upgrade-install.json"
    php flarum cache:clear
    [[ "$(presentation_columns "$database")" == "$old_columns" ]]
    # Windows streams the helper into PHP stdin via Docker, outside the checkout.
    if [[ "$UPGRADE_ROUTE" == build-only ]]; then
      php < "$suite/scripts/Check-EmbedSchema.php" | grep -Fx 'EMBED_SCHEMA_READY'
    else
      # The build-only preflight must refuse the earlier, unprepared schema.
      result=0
      php < "$suite/scripts/Check-EmbedSchema.php" 2>"$RUNNER_TEMP/schema-probe.log" || result=$?
      [[ "$result" == 2 ]]
      for reason in 'missing chak_map_embeds.display_position' 'missing chak_map_embeds.starts_collapsed' 'missing embed-presentation migration record'; do
        grep -Fq "$reason" "$RUNNER_TEMP/schema-probe.log"
      done
    fi
    ;;
  backup)
    forum_browser before
    [[ "$(db "$database" -e 'SELECT COUNT(*) FROM chak_map_embeds')" == 1 ]]
    domain_rows "$database" > "$RUNNER_TEMP/old-domain.tsv"
    migrations "$database" > "$RUNNER_TEMP/old-migrations.tsv"
    umask 077
    docker exec "$DB_CONTAINER" sh -c 'export MYSQL_PWD="$MARIADB_ROOT_PASSWORD"; exec mariadb-dump -uroot --single-transaction --quick --skip-lock-tables --no-tablespaces "$MARIADB_DATABASE"' > "$RUNNER_TEMP/old-forum.sql"
    test -s "$RUNNER_TEMP/old-forum.sql"
    # Read the backup back into a different, newly created DB before changing the populated one.
    db -e "CREATE DATABASE $copy"
    db "$copy" < "$RUNNER_TEMP/old-forum.sql"
    domain_rows "$copy" > "$RUNNER_TEMP/restored-domain.tsv"
    migrations "$copy" > "$RUNNER_TEMP/restored-migrations.tsv"
    cmp "$RUNNER_TEMP/old-domain.tsv" "$RUNNER_TEMP/restored-domain.tsv"
    cmp "$RUNNER_TEMP/old-migrations.tsv" "$RUNNER_TEMP/restored-migrations.tsv"
    [[ "$(presentation_columns "$copy")" == "$old_columns" ]]
    if [[ "$UPGRADE_ROUTE" == build-only ]]; then
      # Private uploads live outside both Git and MariaDB. Restore into an
      # empty directory only, never on top of the original forum storage.
      tar -czf "$RUNNER_TEMP/images.tgz" -C "$forum/storage" interactive-maps
      mkdir "$RUNNER_TEMP/restored-images"
      tar -xzf "$RUNNER_TEMP/images.tgz" -C "$RUNNER_TEMP/restored-images"
      diff -qr "$forum/storage/interactive-maps" "$RUNNER_TEMP/restored-images/interactive-maps"
    fi
    ;;
  upgrade)
    git -C "$subject" stash push -m 'Disposable pre-upgrade build' -- js/dist
    git -C "$subject" switch --detach "$target"
    [[ "$(git -C "$subject" rev-parse HEAD)" == "$target" ]]
    build_subject
    cd "$forum"
    if [[ "$UPGRADE_ROUTE" == build-only ]]; then
      # Same PHP/database contract; this route deliberately runs no migrator or Composer command.
      git -C "$subject" diff --quiet "$old" "$target" -- composer.json extend.php migrations src js/src js/package.json
      php "$suite/scripts/Check-EmbedSchema.php"
      migrations "$database" > "$RUNNER_TEMP/actual-migrations.tsv"
      cmp "$RUNNER_TEMP/old-migrations.tsv" "$RUNNER_TEMP/actual-migrations.tsv"
      domain_rows "$database" > "$RUNNER_TEMP/new-domain.tsv"
      cmp "$RUNNER_TEMP/old-domain.tsv" "$RUNNER_TEMP/new-domain.tsv"
      [[ "$(db "$database" -e "SELECT CONCAT(display_position,':',starts_collapsed) FROM chak_map_embeds")" == 'above:1' ]]
    else
      composer dump-autoload --no-scripts --no-interaction
      test -s "$RUNNER_TEMP/old-forum.sql"
      helper="$subject/scripts/Migrate-EmbedPresentation.php"
      php "$helper" --approved-after-backup | tee "$RUNNER_TEMP/upgrade-first.log"
      grep -Fq 'Only the approved Interactive Maps embed-presentation migration was applied.' "$RUNNER_TEMP/upgrade-first.log"
      { cat "$RUNNER_TEMP/old-migrations.tsv"; printf 'chakchakman-interactive-maps\t%s\n' "$migration"; } | LC_ALL=C sort > "$RUNNER_TEMP/expected-migrations.tsv"
      for pass in first replay; do
        if [[ "$pass" == replay ]]; then
          php "$helper" --approved-after-backup | tee "$RUNNER_TEMP/upgrade-replay.log"
          grep -Fq 'already present; no migration performed' "$RUNNER_TEMP/upgrade-replay.log"
        fi
        migrations "$database" > "$RUNNER_TEMP/actual-migrations.tsv"
        cmp "$RUNNER_TEMP/expected-migrations.tsv" "$RUNNER_TEMP/actual-migrations.tsv"
        domain_rows "$database" > "$RUNNER_TEMP/new-domain.tsv"
        cmp "$RUNNER_TEMP/old-domain.tsv" "$RUNNER_TEMP/new-domain.tsv"
        [[ "$(presentation_columns "$database")" == 2 ]]
        [[ "$(db "$database" -e "SELECT CONCAT(display_position,':',starts_collapsed) FROM chak_map_embeds")" == 'below:0' ]]
      done
    fi
    php flarum cache:clear
    ;;
  verify)
    domain_rows "$database" original-posts > "$RUNNER_TEMP/before-menu.tsv"
    forum_browser after
    domain_rows "$database" original-posts > "$RUNNER_TEMP/after-menu.tsv"
    cmp "$RUNNER_TEMP/before-menu.tsv" "$RUNNER_TEMP/after-menu.tsv"
    migrations "$database" > "$RUNNER_TEMP/after-menu-migrations.tsv"
    cmp "$RUNNER_TEMP/actual-migrations.tsv" "$RUNNER_TEMP/after-menu-migrations.tsv"
    [[ "$(db "$database" -e "SELECT (SELECT COUNT(*) FROM posts) - (SELECT COUNT(*) FROM $copy.posts)")" == 1 ]]
    if [[ "$UPGRADE_ROUTE" == build-only ]]; then
      diff -qr "$forum/storage/interactive-maps" "$RUNNER_TEMP/restored-images/interactive-maps"
    fi
    echo 'One extra reply. Original posts, map, token, attachment row, layout and migration journal preserved.'
    ;;
  *) exit 2 ;;
esac
