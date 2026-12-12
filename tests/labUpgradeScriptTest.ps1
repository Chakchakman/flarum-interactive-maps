# Synthetic local files and command stubs only; no real Docker/forum/Git is changed.
$ErrorActionPreference = 'Stop'
$fixture = Join-Path ([IO.Path]::GetTempPath()) ('maps upgrade fixture ' + [guid]::NewGuid())
$originalLocation = (Get-Location).Path
New-Item -ItemType Directory -Path $fixture | Out-Null
$global:upgradeTestCalls = @()
$global:upgradeTestMode = ''
$global:upgradeTestHead = ''
$global:upgradeTestStashed = $false
$global:upgradeTestFailSuffix = ''
function git {
    $global:LASTEXITCODE = 0
    $line = 'git ' + ($args -join ' '); $global:upgradeTestCalls += $line
    if ($args -contains 'status') {
        if ($global:upgradeTestMode -eq 'localchanges') { return ' M src/custom.php' }
        if (-not $global:upgradeTestStashed) { return ' M js/dist/forum.js' }
        return
    }
    if ($args -contains 'branch') {
        if ($global:upgradeTestMode -eq 'protected') { return 'main' }
        return 'test/release-hardening-e917eaa'
    }
    if ($args -contains 'stash') { $global:upgradeTestStashed = $true; return }
    if ($args -contains 'switch') { $global:upgradeTestHead = '5172ff58d8dc1c2697e633cfdcdaeadd77a2d411'; return }
    if ($args -contains 'refs/stash') { return ('a' * 40) }
    if ($args -contains '--verify') {
        if ($global:upgradeTestMode -eq 'target') { return ('f' * 40) }
        return '5172ff58d8dc1c2697e633cfdcdaeadd77a2d411'
    }
    if ($args -contains 'HEAD') { return $global:upgradeTestHead }
}
function docker {
    $global:LASTEXITCODE = 0
    $line = 'docker ' + ($args -join ' '); $global:upgradeTestCalls += $line
    if ($global:upgradeTestFailSuffix -and $line.EndsWith($global:upgradeTestFailSuffix)) { $global:LASTEXITCODE = 17; return }
    if ($args[-1] -eq 'php') {
        if ($global:upgradeTestMode -eq 'build-schema') { $global:LASTEXITCODE = 2; return }
        return 'EMBED_SCHEMA_READY'
    }
    if ($args -contains 'ps') { return @('app', 'db') }
}
function Start-Sleep { param([int]$Seconds) $global:upgradeTestSleeps++ }
function Invoke-WebRequest {
    param([switch]$UseBasicParsing, [string]$Uri, [int]$TimeoutSec)
    $global:upgradeTestRequests++
    if ($Uri -ne 'http://localhost:8080/' -or -not $UseBasicParsing) { throw 'Unexpected readiness request.' }
    if ($global:upgradeTestMode -eq 'build-http-failure') { return [pscustomobject]@{ StatusCode = 503 } }
    if ($global:upgradeTestMode -eq 'build-success') {
        if ($global:upgradeTestRequests -eq 1) { throw [Net.WebException]::new('Starting', [Net.WebExceptionStatus]::ConnectFailure) }
        if ($global:upgradeTestRequests -ne 2 -or $TimeoutSec -ne 30) { throw 'Unexpected retry or timeout.' }
        # Exercise the real Windows HTTP client against a cold response on an
        # ephemeral loopback port. Never connect to a developer's port 8080.
        $server = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
        $worker = [PowerShell]::Create()
        try {
            $server.Start()
            $null = $worker.AddScript({
                param($server)
                $client = $server.AcceptTcpClient()
                try {
                    $stream = $client.GetStream()
                    $stream.ReadTimeout = 5000
                    $reader = [IO.StreamReader]::new($stream)
                    while ($reader.ReadLine()) { }
                    [Threading.Thread]::Sleep(23000)
                    $response = [Text.Encoding]::ASCII.GetBytes("HTTP/1.1 200 OK`r`nContent-Length: 2`r`nConnection: close`r`n`r`nOK")
                    $stream.Write($response, 0, $response.Length)
                } finally { $client.Close() }
            }).AddArgument($server)
            $pending = $worker.BeginInvoke()
            $response = Microsoft.PowerShell.Utility\Invoke-WebRequest -Uri ("http://127.0.0.1:" + $server.LocalEndpoint.Port + '/') -UseBasicParsing -TimeoutSec $TimeoutSec
            $null = $worker.EndInvoke($pending)
            return $response
        } finally { $server.Stop(); $worker.Dispose() }
    }
    return [pscustomobject]@{ StatusCode = 200 }
}
try {
    $script = Join-Path $PSScriptRoot '../scripts/Upgrade-EmbedUploadLab.ps1'
    $tokens = $null; $errors = $null
    [System.Management.Automation.Language.Parser]::ParseFile($script, [ref]$tokens, [ref]$errors) | Out-Null
    if ($errors.Count) { throw ($errors | Out-String) }
    $modes = @('success', 'build-success', 'build-http-failure', 'build-used-backup', 'build-schema', 'build-wrong-head', 'approval', 'backuphash', 'localchanges', 'protected', 'target', 'npm ci', 'npm audit', 'npm run check', 'composer dump-autoload --no-scripts', '--approved-after-backup', 'php flarum cache:clear', 'restart app')
    foreach ($mode in $modes) {
        $buildMode = $mode -like 'build-*'
        $start = if ($buildMode) { '494b41d8ee49da50d72486b961bb8053f7d6d400' } else { 'e917eaae890be4695868ae2852f0c4f71ceb394f' }
        $lab = Join-Path $fixture ([guid]::NewGuid().ToString('N'))
        $backup = Join-Path $lab '_backups/reviewed'
        New-Item -ItemType Directory -Path $backup -Force | Out-Null
        New-Item -ItemType Directory -Path (Join-Path $lab 'extension') | Out-Null
        Set-Content (Join-Path $lab 'extension/preserved.txt') 'untouched source'
        Set-Content (Join-Path $lab 'docker-compose.yml') 'services: {}'
        Set-Content (Join-Path $backup 'BACKUP-COMPLETE.txt') 'synthetic verified backup'
        Set-Content (Join-Path $backup 'HEAD.txt') $start
        $files = foreach ($name in @('extension.tgz', 'database.sql', 'storage.tgz')) {
            $path = Join-Path $backup $name; [IO.File]::WriteAllText($path, 'synthetic backup bytes')
            [pscustomobject]@{ Name = $name; Length = (Get-Item $path).Length; SHA256 = (Get-FileHash $path).Hash }
        }
        [IO.File]::WriteAllText((Join-Path $backup 'checksums.json'), (ConvertTo-Json -InputObject @($files)))
        if ($mode -eq 'backuphash') { Add-Content (Join-Path $backup 'database.sql') 'changed after backup' }
        if ($mode -eq 'build-used-backup') { Set-Content (Join-Path $backup 'UPGRADE-STASH.txt') 'preserved' }
        $global:upgradeTestRequests = 0; $global:upgradeTestSleeps = 0
        $global:upgradeTestMode = $mode; $global:upgradeTestCalls = @(); $global:upgradeTestStashed = $false
        $global:upgradeTestHead = if ($mode -eq 'build-wrong-head') { 'e917eaae890be4695868ae2852f0c4f71ceb394f' } else { $start }
        $global:upgradeTestFailSuffix = $(if ($buildMode -or $mode -in @('success', 'approval', 'backuphash', 'localchanges', 'protected', 'target')) { '' } else { $mode })
        $caught = $false
        try {
            if ($buildMode) { & $script -LabPath $lab -BackupPath '_backups/reviewed' -BuildOnly }
            else { & $script -LabPath $lab -BackupPath '_backups/reviewed' -ApprovedEmbedMigration:($mode -ne 'approval') }
        } catch {
            $caught = $true
            if ($mode -in @('success','build-success')) { throw }
            if ($mode -eq 'build-http-failure' -and $_.Exception.Message -notmatch 'HTTP 503.*already 5172ff5') { throw }
        }
        $expectedRequests = switch ($mode) { 'success' {1} 'build-success' {2} 'build-http-failure' {5} default {0} }
        if ($global:upgradeTestRequests -ne $expectedRequests -or $global:upgradeTestSleeps -ne [Math]::Max(0, $expectedRequests - 1)) { throw "Wrong HTTP retry count: $mode" }
        if ($mode -eq 'build-used-backup' -and ($global:upgradeTestCalls.Count -ne 0 -or
            (Get-Content (Join-Path $backup 'UPGRADE-STASH.txt')) -ne 'preserved')) { throw 'Reused a previous installation backup.' }
        if ($mode -eq 'build-http-failure' -and (-not $global:upgradeTestCalls[-1].EndsWith('restart app') -or
            $global:upgradeTestHead -ne '5172ff58d8dc1c2697e633cfdcdaeadd77a2d411' -or
            -not (Test-Path (Join-Path $backup 'UPGRADE-STASH.txt')))) { throw 'Unexpected recovery after HTTP failure.' }
        if ($mode -in @('success','build-success')) {
            if (-not (Test-Path (Join-Path $backup 'UPGRADE-COMPLETE.txt'))) { throw 'Missing completion marker.' }
            if (-not (Test-Path (Join-Path $backup 'UPGRADE-STASH.txt'))) { throw 'Missing recovery stash record.' }
            $migration = @($global:upgradeTestCalls | Where-Object { $_ -like '*Migrate-EmbedPresentation.php --approved-after-backup' })
            if ($migration.Count -ne [int](-not $buildMode)) { throw 'Unexpected scoped migration count for this mode.' }
            $calls = $global:upgradeTestCalls -join "`n"
            if ($calls -match '(?m)^git -C extension (reset|clean|push)(?: |$)|php flarum migrate|(?m)^docker .* down(?: |$)') { throw 'Unexpected destructive/global operation.' }
            if ($buildMode) {
                $probeAt = $calls.IndexOf('app php' + [char]10)
                if ($probeAt -lt 0 -or $probeAt -ge $calls.IndexOf(' switch ') -or $calls -match 'composer|Migrate-EmbedPresentation|--approved-after-backup' -or
                    $calls.IndexOf('npm audit') -lt 0 -or $calls.IndexOf('php flarum cache:clear') -le $calls.IndexOf('npm run check')) { throw 'Unexpected build-only operations.' }
            } elseif ($calls.IndexOf('npm audit') -lt 0 -or $calls.IndexOf('npm audit') -ge $calls.IndexOf('npm run check') -or
                $calls.IndexOf('npm run check') -ge $calls.IndexOf('Migrate-EmbedPresentation.php') -or
                $calls.IndexOf('composer dump-autoload --no-scripts') -ge $calls.IndexOf('Migrate-EmbedPresentation.php') -or
                $calls.IndexOf('Migrate-EmbedPresentation.php') -ge $calls.IndexOf('php flarum cache:clear')) { throw 'Wrong upgrade ordering.' }
        } else {
            if (-not $caught) { throw "Ignored failure: $mode" }
            if (Test-Path (Join-Path $backup 'UPGRADE-COMPLETE.txt')) { throw "False completion: $mode" }
            if ($global:upgradeTestFailSuffix -and -not $global:upgradeTestCalls[-1].EndsWith($global:upgradeTestFailSuffix)) { throw "Continued after failure: $mode" }
            if ($mode -in @('build-schema', 'build-wrong-head', 'approval', 'backuphash', 'localchanges', 'protected', 'target') -and $global:upgradeTestStashed) { throw "Mutated source before validation: $mode" }
        }
        if ((Get-Location).Path -ne $originalLocation) { throw 'Working directory was not restored.' }
        if ((Get-Content -Raw (Join-Path $lab 'extension/preserved.txt')).Trim() -ne 'untouched source') { throw 'Fixture source was changed.' }
    }
    $global:LASTEXITCODE = 0
    Write-Host 'Both installer modes passed, including refusal on missing schema or mismatched build-only HEAD.'
    Write-Host 'Windows HTTP received a 23 s cold response after a refusal. Five 503s left the new HEAD and stash without a completion marker.'
}
finally {
    Remove-Item -LiteralPath $fixture -Recurse -Force
    Remove-Item Function:docker, Function:git, Function:Invoke-WebRequest, Function:Start-Sleep
    Remove-Variable upgradeTestCalls, upgradeTestMode, upgradeTestHead, upgradeTestStashed, upgradeTestFailSuffix, upgradeTestRequests, upgradeTestSleeps -Scope Global
}
