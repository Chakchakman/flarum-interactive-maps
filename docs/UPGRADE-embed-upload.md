# Обновление стенда: отображение, изображения карт и фишек

**Целевая сборка — [5172ff5](https://github.com/Chakchakman/flarum-interactive-maps/commit/5172ff58d8dc1c2697e633cfdcdaeadd77a2d411).** Исправлены три зависимости инструментов сборки JavaScript. Код игры и миграции совпадают с 494b41d. [Исправление сборки — PR #19](https://github.com/Chakchakman/flarum-interactive-maps/pull/19); [репетиция на заполненном форуме — PR #18](https://github.com/Chakchakman/flarum-interactive-maps/pull/18).

Сначала посмотрите текущий `git -C extension rev-parse --short HEAD` в корне лаборатории:

| Ваш HEAD | Действие |
| --- | --- |
| **494b41d** (подтверждён владельцем 2 декабря) | [Обновить только сборку](#только-сборка-для-494b41d). Миграции не запускаются. |
| **e917eaa** | [Согласованная установка с точечной миграцией](#установка-после-полученного-разрешения). |
| **5172ff5** | Вы уже на целевом исходнике; проверьте форум в браузере. |
| Другая версия | Сообщите SHA. Не переключайте ветку ради совпадения с таблицей. |

Оба режима используют собственную свежую копию текущего исходника, SQL и файлов. Если после старой копии форумом пользовались или это неизвестно, сначала сделайте [новую копию](#резервная-копия-до-установки). В ноябрьском preflight на этом стенде уже были Intervention Image 3.11.10 и лимиты PHP CLI 64M/64M/512M.

## Только сборка для 494b41d

Для вашей установки уже есть исходники отображения и загрузки изображений. В этом режиме скрипт запускает проверку состояния таблицы и журнала **на чтение**, сохраняет допустимые локальные js/dist в stash, переключается на 5172ff5, выполняет npm ci/audit/check, очищает кеш и перезапускает app. Команд Composer и применения миграций нет. Если схема не готова, обновление останавливается до переключения Git. В этом случае пришлите последнюю строку, не выбирайте другой режим.

Из папки лаборатории: сохраните черновики, приостановите записи и сделайте [резервную копию](#резервная-копия-до-установки) **с 494b41d**. Ноябрьская копия e917eaa не подходит. Затем выполните блок и укажите путь к новой копии. Источник двух файлов зафиксирован на [b071164](https://github.com/Chakchakman/flarum-interactive-maps/commit/b071164e0c36568895f120b6e2bfa534f96f354b); оба файла проверяются по SHA-256 до запуска.

```powershell
& {
    $ErrorActionPreference = 'Stop'
    $mapsBackup = Read-Host 'Путь к свежей копии стенда с 494b41d'
    if ([string]::IsNullOrWhiteSpace($mapsBackup)) { throw 'Не указана свежая копия.' }
    $mapsTools = Join-Path (Get-Location).Path '_tools\build-b071164'
    New-Item -ItemType Directory -Path $mapsTools -Force | Out-Null
    $mapsSource = 'https://raw.githubusercontent.com/Chakchakman/flarum-interactive-maps/b071164e0c36568895f120b6e2bfa534f96f354b/scripts/'
    $mapsExpected = @{
        'Upgrade-EmbedUploadLab.ps1' = '6be6d3d584b7494fe612d643156d0a1d258397994e4f51232c393a02bc3fc25a'
        'Check-EmbedSchema.php' = '64744514dc3a14e6dd7b3c00fcc0028e83837d7607de7fe9a4b81ffdee86df51'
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

После `Upgrade complete` обновите страницу через Ctrl+F5. Проверьте первый пост и панель BB-кодов, отправьте тестовый ответ, затем откройте прежнюю карту под игроком. Положение карты в посте, флажок сворачивания и клетка своей фишки должны сохраниться. Механизм вложений уже установлен; привязывать карту повторно не нужно.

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
миграции на существующей БД. На стенде владельца эта миграция ещё не применена. Владелец отдельно разрешил её 2026-11-07 после подтверждения свежей копии; повторное согласование не требуется.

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

Установщик фиксирует исходные файлы сборки в stash при необходимости, переключается на точный коммит, проверяет зависимости и запускает сборку. Только затем применяется точечная миграция; маркер `UPGRADE-COMPLETE.txt` появится после очистки кеша, перезапуска app и HTTP 200. При сбое пришлите последний шаг и сообщение ошибки. Повторять установку после частичного выполнения, восстанавливать SQL или применять stash поверх нового состояния без разбора не нужно.

После успеха нажмите Ctrl+F5. Сначала откройте обычную тему, проверьте панель форматирования и отправьте тестовый ответ. Затем под игроком откройте прежний пост с картой: она должна остаться под текстом, быть раскрытой, а фишка — на прежней клетке. Загрузку фона/фишки и новые настройки отображения проверяйте на отдельном тестовом сообщении.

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
