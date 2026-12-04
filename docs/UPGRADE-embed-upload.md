# Обновление Windows-стенда Interactive Maps

Целевая сборка — [5172ff5](https://github.com/Chakchakman/flarum-interactive-maps/pull/19).
По сравнению с 494b41d в ней обновлены три зависимости сборки JavaScript.
Игровой код, Composer и миграции прежние.

## Сначала проверить стенд

[Журнал от 2 декабря](https://github.com/Chakchakman/flarum-interactive-maps/blob/f961d375219545c9d33f343d09c6a92beeb854ce/docs/PROJECT-CONTEXT.md#L558) сообщает, что стенд уже запущен на 5172ff5 после проверенной копии с 494b41d. Старый установщик не успел получить HTTP 200 и не создал `UPGRADE-COMPLETE.txt`. **Из-за отсутствия этого файла повторять установку нельзя.** Текущее состояние определяет Git в самой лаборатории.

Откройте PowerShell в папке с `docker-compose.yml`. Эти команды только читают состояние.

```powershell
git -C .\extension rev-parse HEAD
git --no-optional-locks -C .\extension status --short --branch
docker compose ps --all app db
```

| HEAD и состояние стенда | Следующий шаг |
| --- | --- |
| `5172ff58d8dc1c2697e633cfdcdaeadd77a2d411` | Оставить исходники, stash и базу как есть. Продолжить [проверку в браузере](#проверка-в-браузере). |
| `494b41d8ee49da50d72486b961bb8053f7d6d400` | [Создать только копию](#копия-с-494b41d-без-обновления), затем остановиться. |
| Другой HEAD, посторонние изменения, ошибка команды, остановлен или неисправен app/db | Сохранить состояние и сообщить SHA, ветку и причину. Не переключать ветку для совпадения с инструкцией. |

Чтобы найти копии с 494b41d на уже обновлённом стенде, можно вывести только пути. Это поиск по HEAD и маркеру завершения. Он не проверяет свежесть или содержимое архивов.

```powershell
Get-ChildItem -LiteralPath .\_backups -Directory -Filter 'maps-backup-*' | Where-Object {
    $headFile = Join-Path $_.FullName 'HEAD.txt'
    (Test-Path -LiteralPath (Join-Path $_.FullName 'BACKUP-COMPLETE.txt') -PathType Leaf) -and
    (Test-Path -LiteralPath $headFile -PathType Leaf) -and
    ([IO.File]::ReadAllText($headFile).Trim() -eq '494b41d8ee49da50d72486b961bb8053f7d6d400')
} | Select-Object -ExpandProperty FullName
```

## Копия с 494b41d без обновления

Сохраните черновики и приостановите записи на форум, ходы фишек и изменения файлов на время копирования. Запустите **только этот блок**. Он загружает два файла [из закреплённого коммита](https://github.com/Chakchakman/flarum-interactive-maps/tree/fc8c9e3f995ec9a0d3cb60451e843349c68a650c/scripts) в отдельную папку и сверяет их SHA-256. В блоке нет установщика.

```powershell
& {
    $ErrorActionPreference = 'Stop'
    $head = git -C .\extension rev-parse HEAD
    if ($LASTEXITCODE -ne 0 -or $head -ne '494b41d8ee49da50d72486b961bb8053f7d6d400') {
        throw "Expected 494b41d. Current HEAD is $head. Stop here."
    }
    $dir = Join-Path (Get-Location).Path '_tools\backup-fc8c9e3'
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
    $source = 'https://raw.githubusercontent.com/Chakchakman/flarum-interactive-maps/fc8c9e3f995ec9a0d3cb60451e843349c68a650c/scripts/'
    $hashes = @{
        'Backup-Lab.ps1' = '067ed60c5f4676aef746b9c9f87a38416760312107536ec8a9a4148ba81f1472'
        'Check-EmbedSchema.php' = 'f732107d62a52735140554cc38ede945532675c4418ad93fe156563a6d18d407'
    }
    foreach ($name in $hashes.Keys) {
        $file = Join-Path $dir $name
        Invoke-WebRequest -UseBasicParsing -Uri ($source + $name) -OutFile $file
        if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $hashes[$name]) { throw "Checksum mismatch: $name" }
    }
    $backup = Join-Path $dir 'Backup-Lab.ps1'
    Unblock-File -LiteralPath $backup
    powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File $backup -LabPath (Get-Location).Path -ForBuildOnly
    if ($LASTEXITCODE -ne 0) { throw 'Backup not verified. Stop here.' }
}
```

`-ForBuildOnly` допускает только неизменённые исходники или не добавленные в индекс Git изменения файлов сборки в `js/dist`. Проверка на чтение требует включённое расширение, оба поля и запись миграции. Копия включает extension без node_modules, SQL и storage с файлами Composer. Скрипт проверяет завершение дампа, читаемость архивов, обязательные файлы, размеры и SHA-256, повторно сверяет HEAD и статус Git. Без успешной проверки маркер готовности не создаётся. Пробного восстановления и блокировки записей на рабочей БД нет.

**На этом остановитесь.** После `Fresh 494b41d backup verified` пришлите только путь из `Backup complete` и размеры трёх файлов. При отказе пришлите строку с причиной без конфигурации, паролей, SQL или содержимого архивов. Не удаляйте частичную копию. До отдельного подтверждения ничего не переключать. Если записи возобновлялись, перед обновлением создать новую копию.

## Только сборка для 494b41d

**Только после подтверждения владельца и с новой копией именно с 494b41d.** Ноябрьская копия e917eaa и режим с миграцией для этого перехода исключены. `-BuildOnly` проверяет копию и схему, сохраняет допустимые файлы сборки в stash, создаёт отдельную ветку на 5172ff5, запускает npm ci/audit/check, очищает кеш и перезапускает app. Composer и миграции не запускаются. При ошибке схемы переключение не начинается.

```powershell
& {
    $ErrorActionPreference = 'Stop'
    $mapsBackup = Read-Host 'Путь к свежей копии стенда с 494b41d'
    if ([string]::IsNullOrWhiteSpace($mapsBackup)) { throw 'Не указана свежая копия.' }
    $mapsTools = Join-Path (Get-Location).Path '_tools\build-fc8c9e3'
    New-Item -ItemType Directory -Path $mapsTools -Force | Out-Null
    $mapsSource = 'https://raw.githubusercontent.com/Chakchakman/flarum-interactive-maps/fc8c9e3f995ec9a0d3cb60451e843349c68a650c/scripts/'
    $mapsExpected = @{
        'Upgrade-EmbedUploadLab.ps1' = '50bbfb945f9e48e18929930f8b10c658967ca12a6de2e378e2ce7e4517d04260'
        'Check-EmbedSchema.php' = 'f732107d62a52735140554cc38ede945532675c4418ad93fe156563a6d18d407'
    }
    foreach ($mapsName in $mapsExpected.Keys) {
        $mapsFile = Join-Path $mapsTools $mapsName
        Invoke-WebRequest -UseBasicParsing -Uri ($mapsSource + $mapsName) -OutFile $mapsFile
        if ((Get-FileHash -LiteralPath $mapsFile -Algorithm SHA256).Hash -ne $mapsExpected[$mapsName]) { throw "Checksum mismatch: $mapsName" }
    }
    $mapsInstaller = Join-Path $mapsTools 'Upgrade-EmbedUploadLab.ps1'
    Unblock-File -LiteralPath $mapsInstaller
    powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File $mapsInstaller -LabPath (Get-Location).Path -BackupPath $mapsBackup -BuildOnly
    if ($LASTEXITCODE -ne 0) { throw 'Build-only update stopped. Send the last step/error only.' }
}
```

После перезапуска установщик делает до пяти запросов по 30 секунд с паузой 7 секунд. При отказе он сообщает последнюю ошибку и уже установленный SHA. Оставьте ветку, stash и базу на месте. Проверьте `docker compose ps --all app db` и отдельно откройте главную страницу. HTTP 200 ещё не подтверждает работу редактора.

## Проверка в браузере

1. После обновления нажмите Ctrl+F5. Откройте первое сообщение контрольной темы. Проверьте панель форматирования, отправьте обычный ответ с полужирным текстом и перезагрузите страницу. При сбое первого сообщения, редактора, Mithril или XSLT остановитесь и сохраните первую ошибку Console и путь неуспешного запроса из Network. Не пересылайте cookies или полный сетевой журнал.
2. Под игроком проверьте карту во втором сообщении. При 50% и 300% размеры окна постоянны, фон, сетка и фишки масштабируются вместе. Переместите свою фишку, проверьте клетку после перезагрузки, верните исходную позицию. Чужая фишка не двигается. Существующую привязку не меняйте.
3. Согласно журналу, первые два шага уже пройдены на 5172ff5. Если стенд с тех пор не менялся, продолжите с меню **отдельного сохранённого ответа**. Под администратором выберите «Прикрепить карту», введите ID или маркер. В меню «Отображение карты» проверьте над/под текстом × свёрнута/развёрнута с перезагрузкой. Открепите карту только от ответа. Проверьте текст, исходную привязку, владельца и клетку фишки.
4. На **отдельной тестовой карте** проверьте загрузку PNG/JPEG, замену и отмену, кнопку буфера или Ctrl+V. [Фоны](QA-local-map-backgrounds.md) · [Фишки и буфер](QA-token-images-clipboard.md).

<details>
<summary>Архивный порядок для отдельной установки e917eaa</summary>

**На стенде с 494b41d или 5172ff5 эти команды не выполнять.** Путь e917eaa затрагивает схему. Для другой установки нужна её собственная свежая копия и самостоятельное согласование изменения схемы.

## Безопасная предварительная проверка

Из папки Windows-лаборатории с docker-compose.yml можно выполнить до
согласования миграции; команды читают состояние и ничего не обновляют:

```powershell
git -C .\extension status --short --branch
git -C .\extension rev-parse HEAD
docker compose ps
docker compose exec -T -w /var/www/flarum app composer show intervention/image
docker compose exec -T app php --ri core | Select-String -Pattern '^(upload_max_filesize|post_max_size|memory_limit)'
```

Для нового JPEG strip API нужна Intervention Image 3.11+ (major 3).
Если версия ниже, подготовить точечное обновление зависимости без общего
обновления ядра/расширений; сохранить root composer.json/composer.lock перед
любым изменением. PHP CLI-лимиты — предварительная диагностика; окончательный
upload limit проверяется реальным HTTP-запросом и настройками web-сервера.

## Возобновление после паузы: 2026-11-06

Октябрьский вывод владельца не подтверждает состояние стенда сегодня.
Сначала повторить пять команд предварительной проверки выше; при остановленных
контейнерах прислать их статус, прежде чем выполнять установку. Не показывать
`docker compose config`, переменные окружения, config.php или SQL в чате.

Дополнительно из папки лаборатории можно проверить schema/количество строк и
хранилище без смены ветки, миграций или чтения пользовательского содержимого.
Следующий PHP-блок использует только schema SELECT/count и filesystem predicates;
он проверен на облачном Flarum 2.0.2. Синтаксис PowerShell pipeline рассчитан на
5.1+, но выполнение на Windows владельца ещё не подтверждено. При ошибке
остановиться и прислать её класс, не полный stack trace/config.

```powershell
$mapsReadOnlyProbe = @'
<?php
try {
    $site = require getcwd().'/site.php';
    $container = $site->bootApp()->getContainer();
    $db = $container->make(\Illuminate\Database\ConnectionInterface::class);
    $schema = $db->getSchemaBuilder();
    $columns = [];
    foreach (['display_position', 'starts_collapsed'] as $column) {
        $columns[$column] = $schema->hasColumn('chak_map_embeds', $column);
    }
    $counts = [];
    foreach (['chak_maps', 'chak_tokens', 'chak_map_embeds'] as $table) {
        $counts[$table] = $db->table($table)->count();
    }
    $paths = $container->make(\Flarum\Foundation\Paths::class);
    echo json_encode([
        'presentationColumns' => $columns,
        'rowCounts' => $counts,
        'uploadDirectoryPresent' => is_dir($paths->storage.'/interactive-maps'),
        'storageWritable' => is_writable($paths->storage),
    ], JSON_PRETTY_PRINT | JSON_THROW_ON_ERROR).PHP_EOL;
} catch (\Throwable $error) {
    fwrite(STDERR, 'Read-only preflight failed: '.get_class($error).PHP_EOL);
    exit(1);
}
'@
$mapsReadOnlyProbe | docker compose exec -T -w /var/www/flarum app php
if ($LASTEXITCODE -ne 0) { throw "Read-only preflight failed. Stop here." }
```

`presentationColumns` оба false — прежняя схема; оба true — поля уже есть,
проверить точный checkout и историю обновления перед повторным применением;
одно true — частичная схема, установка останавливается до разбора.
`rowCounts` — только числа, без имён/содержимого. `uploadDirectoryPresent=false`
допустимо до первой загрузки, `storageWritable=false` требует исправления
доступа перед загрузкой. CLI-проверка не заменяет браузерную авторизацию и
реальный HTTP upload. Не переносить эти облачные результаты на стенд владельца.

## Что согласуется отдельно

Одна additive migration:

- chak_map_embeds.display_position VARCHAR(5) NOT NULL DEFAULT 'below';
- chak_map_embeds.starts_collapsed BOOLEAN NOT NULL DEFAULT false.

Существующие карты, фишки и связи сохраняются. Новые поля получают прежний
визуальный default — под текстом/развёрнута. Schema helper проверяет ожидаемую
единственную pending migration и количество строк; неожиданные/частичные
состояния останавливают обновление. Нового upload-schema нет.

AGENTS.md: «Schema changes require a database backup and human approval».
Принятие UX-плана не заменяет отдельное согласование применения конкретной
миграции на существующей БД. В ноябре владелец согласовал эти два поля. По журналу от 2 декабря они уже есть на его стенде.

## Резервная копия до установки

`scripts/Backup-Lab.ps1` из `chore/lab-backup` выполняет только backup.
Его можно скачать вне текущего checkout; переключать рабочую e917eaa для
резервирования не требуется. Перед запуском сохранить черновики, закрыть
страницы стенда и исключить записи/движения до завершения копии.

Сохраняются extension (без node_modules), SQL, storage и root composer files,
HEAD/status, SHA256 manifest и маркер BACKUP-COMPLETE только после всех проверок.
Существующие generated edits сохраняются. Пароль читается только внутри
DB-контейнера из MARIADB_ROOT_PASSWORD или MYSQL_ROOT_PASSWORD; если доступна
только другая схема credentials — helper остановится, секреты в чат не нужны.
Бинарные файлы не перенаправляются через PowerShell pipeline. Проверка архивов
и dump footer не является пробным восстановлением. Папка `_backups` приватная,
не отправлять SQL/tar/checksums с данными в публичные обсуждения.

Helper проверен на **7f4c8c0366745f0754d18de6185f1a2e0f87da80**:
[Extension CI42285448808](https://github.com/Chakchakman/flarum-interactive-maps/actions/runs/42285448808)
успешен (32s), включая Windows PowerShell5.1 orchestration и7 failure paths.
Это версия только вспомогательного скрипта резервирования; актуальная пара исходников указана в начале документа.
SQL/storage commands дополнительно проверены на синтетическом форуме; результат ноябрьского запуска владельца приведён ниже.

Из папки лаборатории с docker-compose.yml:

```powershell
& {
    $ErrorActionPreference = 'Stop'
    New-Item -ItemType Directory -Path .\_tools -Force | Out-Null
    $mapsBackupScript = Join-Path (Get-Location).Path '_tools\Backup-Lab-7f4c8c0.ps1'
    Invoke-WebRequest -UseBasicParsing -Uri 'https://raw.githubusercontent.com/Chakchakman/flarum-interactive-maps/7f4c8c0366745f0754d18de6185f1a2e0f87da80/scripts/Backup-Lab.ps1' -OutFile $mapsBackupScript
    $mapsExpectedHash = '0e1a0b4bc9d1b7a8ff4451a8a35eb213452c67d7f0a21dff6657a29671178b91'
    if ((Get-FileHash -LiteralPath $mapsBackupScript -Algorithm SHA256).Hash -ne $mapsExpectedHash) {
        throw 'Backup helper checksum mismatch. Stop here.'
    }
    Unblock-File -LiteralPath $mapsBackupScript
    powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File $mapsBackupScript -LabPath (Get-Location).Path
    if ($LASTEXITCODE -ne 0) { throw 'Backup incomplete. Stop here.' }
}
```

После запуска прислать только путь/Name/Length. При ошибке остановиться,
не продолжать установку и не удалять частичную копию. Запуск использует RemoteSigned только для дочернего PowerShell-процесса;
постоянная системная политика не меняется. Unblock-File вызывается только
после точной проверки SHA256. Если организация запрещает запуск group policy,
остановиться и прислать ошибку, не обходить её другими настройками. Миграция/checkout в helper отсутствуют; применение schema согласуется отдельно.

Подтверждено владельцем 2026-11-06: backup завершён в
`_backups/maps-backup-20261106-231128-4247d5f2`; extension.tgz1137371 bytes,
database.sql66087 bytes, storage.tgz200643 bytes. Это SQL выбранной установленной
БД, не обязательно архив всех баз MariaDB; размер сам по себе не доказывает
или опровергает полноту. Проверены completion footer, tar readability, размеры
и manifest; пробное восстановление не выполнялось. Windows/Docker запуск
helper фактически подтверждён. До установки не возобновлять записи стенда;
при новых данных потребуется новая согласованная копия.

## Подготовленный порядок установки после разрешения

1. Сохранить черновики, прекратить тестовые записи/движения и закрыть страницы
   стенда на время обновления. Проверить Git: допустимы только ожидаемые
   unstaged generated js/dist; другие изменения требуют разбора, без reset/clean.
2. Создать новый `_backups/before-embed-upload-<timestamp>` с extension.tgz,
   database.sql, storage.tgz и root composer.json/composer.lock. SQL делать
   согласованным mariadb-dump; существующие учётные данные использовать только
   внутри контейнера, не печатать/публиковать. Проверить exit codes, размеры,
   завершение dump и чтение tar. Для PowerShell 5.1: создавать бинарные архивы
   внутри контейнера и копировать docker cp, без перенаправления `>`.
3. Сохранить generated dist в stash после проверенной копии. Fetch ветки,
   проверить существование точного SHA и создать отдельную test-ветку из него.
   При любой ошибке остановиться, не выполнять дальнейшие шаги вручную вслепую.
4. Проверить зависимости, выполнить npm ci, npm audit и npm run check, затем обновить
   Composer autoload. Не коммитить локально пересобранные assets в backup/main.
5. После подтверждённой копии и разрешения выполнить из Flarum root только
   точечный helper `php packages/map-correct/scripts/Migrate-EmbedPresentation.php
   --approved-after-backup`. Этот mount специфичен для лаборатории владельца.
   Не запускать глобальный flarum migrate, reset/down -v или down migrations.
6. Очистить Flarum cache, перезапустить только app, Ctrl+F5 во всех профилях.
   Записать HEAD и путь резервной копии. Проверить обычный форум, затем функции
   из QA отображения/загрузки. При сбое прислать шаг и вывод без паролей/cookies/SQL.

## Установка после полученного разрешения

Исходник расширения: [5172ff5](https://github.com/Chakchakman/flarum-interactive-maps/commit/5172ff58d8dc1c2697e633cfdcdaeadd77a2d411). Точный [установщик e5bf4bc](https://github.com/Chakchakman/flarum-interactive-maps/blob/e5bf4bcf3e68b932b97c9bc6cf345d2a9e2b7ca8/scripts/Upgrade-EmbedUploadLab.ps1) проверяет исходный HEAD и содержимое выбранной резервной копии до переключения. Выполнять из каталога лаборатории с `docker-compose.yml`, только если предварительные условия выше соблюдены. Введите **путь к своей** свежей копии; путь к ноябрьской копии не подставляется автоматически.

```powershell
& {
    $ErrorActionPreference = 'Stop'
    $mapsBackupPath = Read-Host 'Путь к свежей копии, созданной Backup-Lab'
    if ([string]::IsNullOrWhiteSpace($mapsBackupPath)) { throw 'Не указана свежая копия.' }
    New-Item -ItemType Directory -Path .\_tools -Force | Out-Null
    $mapsUpgradeScript = Join-Path (Get-Location).Path '_tools\Upgrade-EmbedUploadLab-e5bf4bc.ps1'
    Invoke-WebRequest -UseBasicParsing -Uri 'https://raw.githubusercontent.com/Chakchakman/flarum-interactive-maps/e5bf4bcf3e68b932b97c9bc6cf345d2a9e2b7ca8/scripts/Upgrade-EmbedUploadLab.ps1' -OutFile $mapsUpgradeScript
    if ((Get-FileHash -LiteralPath $mapsUpgradeScript -Algorithm SHA256).Hash -ne '43cc48d36f9295352f73ae37aae549c8bf1327fff038389af69775c4388b4d9e') {
        throw 'Installer checksum mismatch. Stop here.'
    }
    Unblock-File -LiteralPath $mapsUpgradeScript
    powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File $mapsUpgradeScript -LabPath (Get-Location).Path -BackupPath $mapsBackupPath -ApprovedEmbedMigration
    if ($LASTEXITCODE -ne 0) { throw 'Upgrade stopped. Send the last step/error only.' }
}
```

Архивный установщик e5bf4bc по-прежнему ждёт HTTP только 5 секунд за попытку. Он фиксирует исходные файлы сборки в stash при необходимости, переключается на точный коммит, проверяет зависимости и запускает сборку. Только затем применяется точечная миграция; маркер `UPGRADE-COMPLETE.txt` появится после очистки кеша, перезапуска app и HTTP 200. При сбое пришлите последний шаг и сообщение ошибки. Повторять установку после частичного выполнения, восстанавливать SQL или применять stash поверх нового состояния без разбора не нужно.

После успеха нажмите Ctrl+F5. Сначала откройте обычную тему, проверьте панель форматирования и отправьте тестовый ответ. Затем под игроком откройте прежний пост с картой: она должна остаться под текстом, быть раскрытой, а фишка — на прежней клетке. Загрузку фона/фишки и новые настройки отображения проверяйте на отдельном тестовом сообщении.

</details>

## Сохранность файлов и откат

Загруженные фоны и фишки находятся в storage/interactive-maps, вне extension.
Хранить каталог на постоянном томе Flarum и включать в резервную копию вместе
с SQL. При удалении/замене старые файлы автоматически не очищаются; учитывать
свободное место. Бинарные архивы и SQL не отправлять в публичный GitHub/чат.

Предпочтительный rollback — вернуть прежний исходный код/зависимости, пересобрать
assets и очистить cache, сохранив additive columns и файлы. Принятая e917eaa
игнорирует новые поля; её расширение не умеет отдавать private upload URLs,
поэтому карты/фишки с уже загруженными новыми изображениями потребуют работающего нового
reader или осознанной замены background URL. Не обещать полный функциональный
откат фоновых файлов одним переключением Git. Автоматически не восстанавливать
SQL поверх данных, не удалять колонки/карты/фишки/тома.
