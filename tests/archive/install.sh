#!/usr/bin/env bash
# Fresh, disposable GitHub service only. No local upgrade, checkout or npm build.
set -euo pipefail
[[ "$GITHUB_ACTIONS" == true && -n "$RUNNER_TEMP" && -n "$GITHUB_WORKSPACE" ]]
package="$GITHUB_WORKSPACE/package"
forum="$RUNNER_TEMP/packaged-forum"
[[ ! -e "$forum" && ! -e "$package/.git" && ! -e "$package/js/node_modules" ]]
[[ "$(cat "$package/BUILD-COMMIT.txt")" == "$GITHUB_SHA" ]]

composer create-project flarum/flarum "$forum" '^2.0' --no-install --no-interaction
cd "$forum"
composer config repositories.maps "$(jq -nc --arg url "$package" \
  '{type:"path",url:$url,options:{symlink:false,versions:{"chakchakman/flarum-interactive-maps":"dev-archive"}}}')"
composer require --with-all-dependencies --no-interaction 'flarum/core:2.0.2' 'flarum/tags:2.0.2' 'chakchakman/flarum-interactive-maps:dev-archive'
composer audit
installed=vendor/chakchakman/flarum-interactive-maps
[[ -d "$installed" && ! -L "$installed" ]]
for file in composer.json extend.php BUILD-COMMIT.txt js/dist/forum.js js/dist/admin.js; do
  test -s "$installed/$file"
  cmp "$package/$file" "$installed/$file"
done
for directory in src migrations less js/dist; do
  diff -qr "$package/$directory" "$installed/$directory"
done
(
  cd "$installed"
  # Covers both entry points, sourcemaps and every PHP, migration and CSS source.
  # Relative filenames keep the result comparable between checkouts and archives.
  find composer.json extend.php src migrations less js/dist -type f -print0 \
    | LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum | sed 's/^/Installed runtime SHA-256: /'
)
cat > "$RUNNER_TEMP/archive-install.json" <<'JSON'
{"baseUrl":"http://127.0.0.1:8888","debug":false,"databaseConfiguration":{"driver":"mysql","host":"127.0.0.1","port":3306,"database":"maps_archive_ci","username":"root","password":"archive-ci-only","prefix":""},"adminUser":{"username":"smokeadmin","password":"Smoke-test-only-9821","email":"smoke@example.test"},"settings":{"forum_title":"Packaged Maps","mail_driver":"log"},"extensions":"flarum-lang-english,flarum-bbcode,flarum-markdown,flarum-tags,chakchakman-interactive-maps"}
JSON
php flarum install --file="$RUNNER_TEMP/archive-install.json"
# Publish the stock fallback on this NEW forum only, before testing a browser
# without a native XSLTProcessor. No modification of a live installation.
php flarum assets:publish
for file in xslt-polyfill.min.js dist/xslt-wasm.js; do
  cmp "vendor/flarum/core/js/dist/xslt-polyfill/$file" "public/assets/xslt-polyfill/$file"
done
php flarum cache:clear
