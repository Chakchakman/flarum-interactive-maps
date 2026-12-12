#Requires -Version 5.1
[CmdletBinding()]
param(
    [string]$LabPath = (Get-Location).Path,
    [switch]$ForBuildOnly
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
function Invoke-BackupNative {
    param([string]$Executable, [string[]]$Arguments)
    & $Executable @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Executable failed (exit $LASTEXITCODE). Backup is incomplete; stop here." }
}
function Write-BackupText {
    param([string]$Path, [string]$Value)
    [IO.File]::WriteAllText($Path, $Value.Replace("`r`n", "`n"), [Text.UTF8Encoding]::new($false))
}

$lab = (Resolve-Path -LiteralPath $LabPath).Path
if (-not (Test-Path -LiteralPath (Join-Path $lab 'docker-compose.yml') -PathType Leaf) -or
    -not (Test-Path -LiteralPath (Join-Path $lab 'extension') -PathType Container)) {
    throw 'Expected docker-compose.yml and extension in the lab folder.'
}
foreach ($command in @('docker', 'git', 'tar.exe')) { Get-Command $command -ErrorAction Stop | Out-Null }
$tag = 'maps-backup-' + (Get-Date -Format yyyyMMdd-HHmmss) + '-' + [guid]::NewGuid().ToString('N').Substring(0, 8)
$backup = Join-Path $lab ('_backups/' + $tag)
Push-Location $lab
try {
    $dc = @('compose', '--project-directory', $lab, '-f', (Join-Path $lab 'docker-compose.yml'))
    Invoke-BackupNative 'docker' ($dc + @('config', '--quiet'))
    $services = @(Invoke-BackupNative 'docker' ($dc + @('ps', '--status', 'running', '--services')))
    if ($services -notcontains 'app' -or $services -notcontains 'db') { throw 'Both app and db must be running.' }
    $head = (Invoke-BackupNative 'git' @('-C', 'extension', 'rev-parse', 'HEAD')) -join ''
    if ($head -notmatch '^[a-f0-9]{40}$') { throw 'Could not identify the current Git commit.' }
    $statusArgs = @('--no-optional-locks', '-C', 'extension', 'status', '--porcelain=v1', '--branch', '--untracked-files=all')
    $lines = @(Invoke-BackupNative 'git' $statusArgs)
    $status = $lines -join "`n"
    if ($ForBuildOnly) {
        Write-Host "HEAD $head. Running services include app and db."
        Write-Host $status
        if ($head -ne '494b41d8ee49da50d72486b961bb8053f7d6d400') {
            throw "Expected 494b41d, found $head. No backup started. Do not switch branches."
        }
        $branch = (Invoke-BackupNative 'git' @('-C', 'extension', 'branch', '--show-current')) -join ''
        if ($branch -eq 'main' -or $branch -like 'backup/*') { throw 'Protected branch. Stop here.' }
        foreach ($line in $lines) {
            if ($line -notmatch '^## ' -and $line -cnotmatch '^ M js/dist/(forum|admin)\.js(\.map)?$') {
                throw 'Unexpected local change. Inspect git status. No backup started.'
            }
        }
        $probe = Join-Path $PSScriptRoot 'Check-EmbedSchema.php'
        $probeArgs = $dc + @('exec', '-T', '-w', '/var/www/flarum', 'app', 'php')
        $result = @([IO.File]::ReadAllText($probe) | & docker @probeArgs)
        if ($LASTEXITCODE -ne 0 -or $result -notcontains 'EMBED_SCHEMA_READY') {
            throw 'Schema check failed. See the probe error above. No backup started.'
        }
        Write-Host 'EMBED_SCHEMA_READY'
    }
    New-Item -ItemType Directory -Path $backup -ErrorAction Stop | Out-Null
    Write-BackupText (Join-Path $backup 'HEAD.txt') ($head + "`n")
    Write-BackupText (Join-Path $backup 'git-status.txt') ($status + "`n")

    # PHP obtains only the actual database name; credentials never leave containers.
    $probe = @'
<?php
try {
    $config = require '/var/www/flarum/config.php';
    $name = $config['database']['database'] ?? null;
    if (!is_string($name) || $name === '') throw new RuntimeException();
    echo base64_encode($name);
} catch (Throwable $error) {
    fwrite(STDERR, 'Database metadata probe failed.'.PHP_EOL);
    exit(1);
}
'@
    $probePath = Join-Path $backup 'database-name-probe.php'
    Write-BackupText $probePath $probe
    Invoke-BackupNative 'docker' ($dc + @('cp', $probePath, "app:/tmp/$tag.php"))
    $database64 = (Invoke-BackupNative 'docker' ($dc + @('exec', '-T', 'app', 'php', "/tmp/$tag.php"))) -join ''
    if ($database64 -notmatch '^[A-Za-z0-9+/]+={0,2}$') { throw 'Unexpected database metadata. Stop here.' }
    # Fail on malformed base64 too, before any dump command.
    if ([Convert]::FromBase64String($database64).Length -eq 0) { throw 'Empty database name.' }
    $dump = @'
set -eu
umask 077
maps_backup_tag=$1
case "$maps_backup_tag" in maps-backup-*[!a-zA-Z0-9-]*|'') exit 2;; maps-backup-*) ;; *) exit 2;; esac
maps_backup_database=$(printf '%s' "$2" | base64 -d)
[ -n "$maps_backup_database" ]
MYSQL_PWD=${MARIADB_ROOT_PASSWORD:-${MYSQL_ROOT_PASSWORD:-}}
if [ -z "$MYSQL_PWD" ]; then
    echo 'Root password environment is unavailable; no dump was made.' >&2
    exit 1
fi
export MYSQL_PWD
mariadb-dump --user=root --single-transaction --quick --routines --triggers --events --result-file="/tmp/$maps_backup_tag.sql" -- "$maps_backup_database"
test -s "/tmp/$maps_backup_tag.sql"
tail -n 5 "/tmp/$maps_backup_tag.sql" | grep -q '^-- Dump completed'
echo 'Database dump completed and footer checked.'
'@
    $dumpPath = Join-Path $backup 'dump-database.sh'
    Write-BackupText $dumpPath $dump
    Invoke-BackupNative 'docker' ($dc + @('cp', $dumpPath, "db:/tmp/$tag.sh"))
    Invoke-BackupNative 'docker' ($dc + @('exec', '-T', 'db', 'sh', "/tmp/$tag.sh", $tag, $database64))
    Invoke-BackupNative 'docker' ($dc + @('cp', "db:/tmp/$tag.sql", (Join-Path $backup 'database.sql')))

    # Binary archives are created as files, never redirected through PowerShell stdout.
    Invoke-BackupNative 'tar.exe' @('--exclude=node_modules', '-czf', (Join-Path $backup 'extension.tgz'), '-C', $lab, 'extension')
    Invoke-BackupNative 'docker' ($dc + @('exec', '-T', '-w', '/var/www/flarum', 'app', 'tar', '-czf', "/tmp/$tag-storage.tgz", 'storage', 'composer.json', 'composer.lock'))
    Invoke-BackupNative 'docker' ($dc + @('exec', '-T', 'app', 'tar', '-tzf', "/tmp/$tag-storage.tgz")) | Out-Null
    Invoke-BackupNative 'docker' ($dc + @('cp', "app:/tmp/$tag-storage.tgz", (Join-Path $backup 'storage.tgz')))
    $required = @{
        'extension.tgz' = @('extension/extend.php', 'extension/composer.json', 'extension/js/dist/forum.js',
            'extension/js/dist/forum.js.map', 'extension/js/dist/admin.js', 'extension/js/dist/admin.js.map')
        'storage.tgz' = @('storage/', 'composer.json', 'composer.lock')
    }
    foreach ($archive in @('extension.tgz', 'storage.tgz')) {
        $found = @(Invoke-BackupNative 'tar.exe' @('-tzf', (Join-Path $backup $archive)) |
            Where-Object { $required[$archive] -ccontains $_ })
        if ($ForBuildOnly) {
            foreach ($member in $required[$archive]) {
                if ($found -cnotcontains $member) { throw "Missing $member in $archive. Backup incomplete." }
            }
        }
    }
    if (-not (Get-Content -LiteralPath (Join-Path $backup 'database.sql') -Tail 5 | Select-String '^-- Dump completed' -Quiet)) {
        throw 'SQL dump footer missing in the local copy.'
    }
    $files = foreach ($name in @('extension.tgz', 'database.sql', 'storage.tgz')) {
        $file = Get-Item -LiteralPath (Join-Path $backup $name)
        if ($file.Length -le 0) { throw "Empty backup file: $name" }
        [pscustomobject]@{ Name = $name; Length = $file.Length; SHA256 = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash }
    }
    Write-BackupText (Join-Path $backup 'checksums.json') (ConvertTo-Json -InputObject @($files))
    if ($ForBuildOnly) {
        $saved = ConvertFrom-Json -InputObject ([IO.File]::ReadAllText((Join-Path $backup 'checksums.json')))
        if ($saved.Count -ne 3 -or (($saved.Name | Sort-Object) -join ',') -cne 'database.sql,extension.tgz,storage.tgz') {
            throw 'Invalid backup manifest.'
        }
        foreach ($entry in $saved) {
            $file = Get-Item -LiteralPath (Join-Path $backup $entry.Name)
            if ($entry.Length -ne $file.Length -or $entry.SHA256 -ne (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash) {
                throw "Backup verification failed: $($entry.Name)"
            }
        }
        $finalHead = (Invoke-BackupNative 'git' @('-C', 'extension', 'rev-parse', 'HEAD')) -join ''
        $finalStatus = (Invoke-BackupNative 'git' $statusArgs) -join "`n"
        if ($head -ne $finalHead -or $status -cne $finalStatus) { throw 'Git HEAD or status changed during backup. Stop here.' }
    }
    Write-BackupText (Join-Path $backup 'BACKUP-COMPLETE.txt') "Archives readable; dump completed; hashes recorded. No restore test performed.`n"
    Write-Host "Backup complete: $backup"
    $files | Format-Table Name, Length -AutoSize
    Write-Host 'Keep this folder private. Send only the path and file sizes, never SQL or archives.'
    Write-Host 'Checkout, database schema and services have not been changed.'
    if ($ForBuildOnly) { Write-Host 'Fresh 494b41d backup verified. Stop here and wait for approval. No upgrade was run.' }
}
finally { Pop-Location }
