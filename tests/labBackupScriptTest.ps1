# PowerShell 5.1+, synthetic files and command stubs; no Docker/database is accessed.
$ErrorActionPreference = 'Stop'
$fixture = Join-Path ([IO.Path]::GetTempPath()) ('maps backup fixture ' + [guid]::NewGuid())
$originalLocation = (Get-Location).Path
New-Item -ItemType Directory -Path (Join-Path $fixture 'extension') -Force | Out-Null
Set-Content (Join-Path $fixture 'docker-compose.yml') 'services: {}'
Set-Content (Join-Path $fixture 'extension/preserved.txt') 'local edits must survive'
$global:backupTestMode = ''
$global:backupTestCalls = @()
$buildHead = '494b41d8ee49da50d72486b961bb8053f7d6d400'
$nativeTar = (Get-Command tar.exe -CommandType Application | Select-Object -First 1).Source
function git {
    $global:LASTEXITCODE = 0
    $global:backupTestCalls += 'git ' + ($args -join ' ')
    if ($args -contains 'rev-parse') {
        if ($global:backupTestMode -eq 'build-target') { return '5172ff58d8dc1c2697e633cfdcdaeadd77a2d411' }
        if ($global:backupTestMode -eq 'build-race' -and @($global:backupTestCalls -like '*rev-parse HEAD').Count -gt 1) { return ('f' * 40) }
        if ($global:backupTestMode -like 'build-*') { return $buildHead }
        return ('e' * 40)
    }
    if ($args -contains '--show-current') {
        if ($global:backupTestMode -eq 'build-protected') { return 'backup/test' }
        return 'test/fixture'
    }
    if ($global:backupTestMode -eq 'build-edits') { return 'M  js/dist/forum.js' }
    '## test/fixture'
    return ' M js/dist/forum.js'
}
function docker {
    $global:LASTEXITCODE = 0
    $line = $args -join ' '
    $global:backupTestCalls += 'docker ' + $line
    if (($global:backupTestMode -eq 'config' -and $args -contains 'config') -or
        ($global:backupTestMode -eq 'dump' -and $args -contains 'sh')) {
        $global:LASTEXITCODE = 17; return
    }
    if ($args -contains 'ps') {
        if ($global:backupTestMode -eq 'servicesdown') { return 'app' }
        return @('app', 'db')
    }
    if ($args -contains 'php') {
        if ($args[-1] -eq 'php') {
            if ($global:backupTestMode -eq 'build-schema') { $global:LASTEXITCODE = 2; return }
            if ($global:backupTestMode -eq 'build-blank') { return }
            return 'EMBED_SCHEMA_READY'
        }
        if ($global:backupTestMode -eq 'metadata') { return '<unexpected output>' }
        return 'ZmxhcnVtX3Rlc3Q='
    }
    $index = [Array]::IndexOf([object[]]$args, 'cp')
    if ($index -ge 0) {
        $source = [string]$args[$index + 1]; $destination = [string]$args[$index + 2]
        if ($source.StartsWith('db:/tmp/')) {
            if ($global:backupTestMode -eq 'copySQL') { $global:LASTEXITCODE = 17; return }
            if ($global:backupTestMode -eq 'build-sql') { [IO.File]::WriteAllText($destination, '-- truncated'); return }
            [IO.File]::WriteAllText($destination, "-- synthetic dump`n-- Dump completed on test`n")
        } elseif ($source.StartsWith('app:/tmp/')) {
            if ($global:backupTestMode -like 'build-*') {
                $entries = @('storage', 'composer.json')
                if ($global:backupTestMode -ne 'build-storage') { $entries += 'composer.lock' }
                & $nativeTar -czf $destination -C $fixture @entries
                if ($LASTEXITCODE -ne 0) { throw 'Cannot create fixture archive.' }
                return
            }
            [IO.File]::WriteAllText($destination, $(if ($global:backupTestMode -eq 'emptyfile') { '' } else { 'synthetic archive' }))
        }
    }
}
function tar.exe {
    $global:LASTEXITCODE = 0
    $global:backupTestCalls += 'tar.exe ' + ($args -join ' ')
    if ($global:backupTestMode -like 'build-*') { & $nativeTar @args; return }
    if ($global:backupTestMode -eq 'archive' -and $args -contains '-tzf') { $global:LASTEXITCODE = 17; return }
    $index = [Array]::IndexOf([object[]]$args, '-czf')
    if ($index -ge 0) { [IO.File]::WriteAllText([string]$args[$index + 1], 'synthetic source archive') }
}
try {
    $script = Join-Path $PSScriptRoot '../scripts/Backup-Lab.ps1'
    $tokens = $null; $errors = $null
    [Management.Automation.Language.Parser]::ParseFile($script, [ref]$tokens, [ref]$errors) | Out-Null
    if ($errors.Count) { throw ($errors | Out-String) }
    & $script -LabPath $fixture
    $complete = @(Get-ChildItem -Path (Join-Path $fixture '_backups/*/BACKUP-COMPLETE.txt'))
    if ($complete.Count -ne 1) { throw 'Exactly one complete backup is required.' }
    $backup = $complete[0].Directory.FullName
    $checksums = ConvertFrom-Json -InputObject ([IO.File]::ReadAllText((Join-Path $backup 'checksums.json')))
    if ($checksums.Count -ne 3) { throw "Missing backup manifest entries: $($checksums.Count)." }
    if (($checksums.Name | Sort-Object) -join ',' -ne 'database.sql,extension.tgz,storage.tgz') { throw 'Wrong backup manifest file names.' }
    foreach ($entry in $checksums) {
        if ($entry.Length -le 0 -or $entry.SHA256 -ne (Get-FileHash (Join-Path $backup $entry.Name)).Hash) { throw 'Backup checksum mismatch.' }
    }
    if ([IO.File]::ReadAllText((Join-Path $backup 'dump-database.sh')).Contains("`r")) { throw 'Shell payload must have Unix line endings.' }
    if ((Get-Location).Path -ne $originalLocation) { throw 'Location was not restored.' }
    foreach ($mode in @('config', 'servicesdown', 'metadata', 'dump', 'copySQL', 'archive', 'emptyfile')) {
        $global:backupTestMode = $mode; $global:backupTestCalls = @(); $caught = $false
        try { & $script -LabPath $fixture } catch { $caught = $true }
        if (-not $caught) { throw "Ignored failure: $mode" }
        if (@(Get-ChildItem -Path (Join-Path $fixture '_backups/*/BACKUP-COMPLETE.txt')).Count -ne 1) { throw "Marked incomplete backup complete: $mode" }
        if ((Get-Location).Path -ne $originalLocation) { throw "Location not restored after $mode" }
        if (($global:backupTestCalls -join "`n") -match '\b(migrate|restart|down|switch|stash|reset)\b') { throw 'A backup must not mutate checkout, services or schema.' }
        if ((Get-Content -Raw (Join-Path $fixture 'extension/preserved.txt')).Trim() -ne 'local edits must survive') { throw 'Existing source was changed.' }
    }
    # Real tar files for the guarded path. Only Docker and Git are simulated.
    New-Item -ItemType Directory -Path (Join-Path $fixture 'extension/js/dist'), (Join-Path $fixture 'storage') -Force | Out-Null
    foreach ($path in @('composer.json', 'composer.lock', 'extension/extend.php', 'extension/composer.json',
        'extension/js/dist/forum.js', 'extension/js/dist/forum.js.map', 'extension/js/dist/admin.js', 'extension/js/dist/admin.js.map')) {
        [IO.File]::WriteAllText((Join-Path $fixture $path), 'fixture')
    }
    foreach ($mode in @('build-target', 'build-protected', 'build-edits', 'build-schema', 'build-blank', 'build-storage', 'build-sql', 'build-race', 'build-ok')) {
        $global:backupTestMode = $mode; $global:backupTestCalls = @(); $caught = $false
        $foldersBefore = @(Get-ChildItem -LiteralPath (Join-Path $fixture '_backups') -Directory).Count
        try { & $script -LabPath $fixture -ForBuildOnly }
        catch { if ($mode -eq 'build-ok') { throw }; $caught = $true }
        $markers = @(Get-ChildItem -Path (Join-Path $fixture '_backups/*/BACKUP-COMPLETE.txt'))
        if ($mode -eq 'build-ok') {
            if ($markers.Count -ne 2) { throw 'Guarded copy missing.' }
            $new = $markers | Where-Object { $_.Directory.FullName -ne $backup }
            if ((Get-Content -LiteralPath (Join-Path $new.Directory.FullName 'HEAD.txt')) -ne $buildHead) { throw 'Wrong backup HEAD.' }
        } elseif (-not $caught -or $markers.Count -ne 1) { throw "Invalid build-only copy accepted: $mode" }
        $calls = $global:backupTestCalls -join "`n"
        if ($mode -in @('build-target','build-protected','build-edits','build-schema','build-blank') -and
            ($calls -match ' cp ' -or $foldersBefore -ne @(Get-ChildItem -LiteralPath (Join-Path $fixture '_backups') -Directory).Count)) {
            throw "Started a backup before validation: $mode"
        }
        if ($calls -match '\b(migrate|restart|down|switch|stash|reset|fetch|npm)\b|app composer ') { throw "Unexpected mutation: $mode" }
        if ((Get-Location).Path -ne $originalLocation) { throw "Location not restored after $mode" }
    }
    $global:LASTEXITCODE = 0
    Write-Host 'Backup orchestration, private metadata, manifests and seven failure paths passed.'
    Write-Host 'Verified real Windows archives and guarded 494b41d backup including eight refusal paths.'
}
finally {
    Remove-Item -LiteralPath $fixture -Recurse -Force
    Remove-Item Function:docker, Function:git, Function:tar.exe
    Remove-Variable backupTestMode, backupTestCalls -Scope Global
}
