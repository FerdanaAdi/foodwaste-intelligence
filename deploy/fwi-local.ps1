<#
FWI LOCAL_OPERATOR launcher (ADR-005): one operator on this computer, no account, loopback only.

  powershell -NoProfile -File deploy\fwi-local.ps1 start     check prerequisites, prepare the database, start, open the browser
  powershell -NoProfile -File deploy\fwi-local.ps1 status    show processes and readiness
  powershell -NoProfile -File deploy\fwi-local.ps1 stop      stop the backend, the frontend and the launcher's browser window
  powershell -NoProfile -File deploy\fwi-local.ps1 restart   stop, then start
  (deploy\fwi-local.cmd <command> does the same.)  Options: -NoBrowser, -DataDir, -Schema, -DatabaseUrl, -Python.

Data persists in the PostgreSQL schema (default fwi_local_operator in operator database fwi_demo_dev; tests use fwi_demo_test) and in -DataDir (default
%LOCALAPPDATA%\FWI\local-operator: evidence files, logs, browser profile). Stop and restart never delete data.
Safety: both servers bind 127.0.0.1 only. The backend opens the no-login session only for a loopback peer with the exact
local Host and the pinned origin https://127.0.0.1:5173, and keeps CSRF, site authorization and audit. TLS uses a
certificate made at each start (its CA key is deleted after signing); it is never added to a trust store and only the
launcher's own browser profile pins it. There are no secrets: PostgreSQL authenticates through pgpass.
#>
[CmdletBinding()]
param(
  [Parameter(Position = 0)][ValidateSet('start', 'stop', 'restart', 'status')][string]$Command = 'start',
  [switch]$NoBrowser,
  [string]$DataDir = (Join-Path $env:LOCALAPPDATA 'FWI\local-operator'),
  [string]$DatabaseUrl = 'postgresql+psycopg://fwi_dev@127.0.0.1:5432/fwi_demo_dev',
  [ValidatePattern('^fwi_local_[a-z0-9_]{1,40}$')][string]$Schema = 'fwi_local_operator',
  [string]$Python = '',
  [int]$ReadyTimeoutSeconds = 120
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
$DataDir = [IO.Path]::GetFullPath($DataDir)
if (($DataDir.TrimEnd('\') + '\').StartsWith($repo.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)) {
  Write-Host '[fwi-local] FAILED: -DataDir must be outside the repository.'; exit 1
}
$run = Join-Path $DataDir 'run'; $logs = Join-Path $DataDir 'logs'; $evidence = Join-Path $DataDir 'evidence'
$browserProfile = Join-Path $DataDir 'browser-profile'; $tls = Join-Path $run 'tls'; $stateFile = Join-Path $run 'state.json'
$BackendPort = 8000; $FrontendPort = 5173   # pinned: the browser origin is https://127.0.0.1:5173 (ADR-004, ADR-005)
$AppUrl = 'https://127.0.0.1:5173/ringkasan'
$fwiLocal = Join-Path $repo 'scripts\fwi_local.py'
$viteJs = Join-Path $repo 'frontend\node_modules\vite\bin\vite.js'

function Say([string]$Message) { Write-Host "[fwi-local] $Message" }
function Fail([string]$Message) { Write-Host "[fwi-local] FAILED: $Message" -ForegroundColor Red; exit 1 }

# Native tools write progress to stderr; Windows PowerShell 5.1 would turn that into terminating errors.
function Invoke-Native([string]$Exe, [string[]]$Arguments) {
  $previous = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
  try { $output = @(& $Exe @Arguments 2>&1 | ForEach-Object { "$_" }); $code = $LASTEXITCODE }
  finally { $ErrorActionPreference = $previous }
  return [pscustomobject]@{ Code = $code; Output = $output }
}

# fwi_local.py prints one JSON object per command; errors never contain a connection string or credential.
function Invoke-FwiLocal([string[]]$Arguments) {
  $result = Invoke-Native $script:py (@('-B', $fwiLocal) + $Arguments)
  $line = $result.Output | Where-Object { $_ -match '^\{"ok"' } | Select-Object -Last 1
  if (-not $line) { return [pscustomobject]@{ ok = $false; error = "no result from fwi_local.py $($Arguments[0]) (exit $($result.Code))" } }
  return ($line | ConvertFrom-Json)
}

function Resolve-Python {
  $candidates = @($Python, $env:FWI_PYTHON, (Join-Path $repo '.venv\Scripts\python.exe'),
    (Join-Path (Split-Path $repo -Parent) 'foodwaste-intelligence\.venv\Scripts\python.exe')) | Where-Object { $_ }
  foreach ($candidate in $candidates) { if (Test-Path $candidate) { return (Resolve-Path $candidate).Path } }
  Fail 'Python environment not found. Pass -Python <path to python.exe> or set FWI_PYTHON.'
}

function Resolve-Tool([string]$Name, [string[]]$Fallbacks) {
  $found = Get-Command $Name -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($found) { return $found.Source }
  foreach ($path in $Fallbacks) { if ($path -and (Test-Path $path)) { return $path } }
  return $null
}

function Resolve-Browser {
  foreach ($path in @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
      "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
      "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe")) {
    if ($path -and (Test-Path $path)) { return $path }
  }
  return $null
}

function Get-Listener([int]$Port) { Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue | Select-Object -First 1 }
function Test-Alive($Id) { return [bool]($Id -and (Get-Process -Id $Id -ErrorAction SilentlyContinue)) }
function Read-State { if (Test-Path $stateFile) { return (Get-Content $stateFile -Raw | ConvertFrom-Json) } return $null }

# Fallback when the state file is gone: only a process that holds port 8000/5173 AND runs this repository's backend
# CLI or Vite binary. Anything else on those ports is reported, never stopped.
function Get-OwnListeners {
  foreach ($port in @($BackendPort, $FrontendPort)) {
    $listener = Get-Listener $port
    if (-not $listener) { continue }
    $process = Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)"
    $line = if ($process) { [string]$process.CommandLine } else { '' }
    if (($line.Contains($fwiLocal) -and $line -match ' serve( |$)') -or $line.Contains($viteJs)) { $listener.OwningProcess }
  }
}

function Set-RunEnvironment {
  # Never inherit synthetic-harness or test switches: this mode serves MANUAL/PUBLIC data only.
  Get-ChildItem Env: | Where-Object { $_.Name -match '^FWI_(TEST_|BROWSER_|DEMO_|LOCAL_SYNTHETIC|DATABASE_URL$|RUNTIME_MODE$)' } |
    ForEach-Object { Remove-Item "Env:$($_.Name)" }
  $env:PYTHONPATH = Join-Path $repo 'src'
  $env:PYTHONDONTWRITEBYTECODE = '1'
  $env:FWI_LOCAL_DATABASE_URL = $DatabaseUrl
  $env:FWI_LOCAL_SCHEMA = $Schema
  $env:FWI_EVIDENCE_ROOT = $evidence
  $env:FWI_TLS_CERTFILE = Join-Path $tls 'server.pem'
  $env:FWI_TLS_KEYFILE = Join-Path $tls 'server.key'
  $env:FWI_BACKEND_CA_FILE = Join-Path $tls 'ca.pem'
}

function Protect-Directory([string]$Path) {
  $result = Invoke-Native 'icacls.exe' @($Path, '/inheritance:r', '/grant:r', "$(whoami):(OI)(CI)F")
  if ($result.Code -ne 0) { Fail "could not restrict access to $Path" }
}

function New-RunCertificate([string]$Ssl) {
  if (Test-Path $tls) { Remove-Item $tls -Recurse -Force }
  New-Item -ItemType Directory -Force $tls | Out-Null
  $env:MSYS_NO_PATHCONV = '1'   # Git's openssl would otherwise rewrite /CN=... into a path
  Push-Location $tls
  try {
    "basicConstraints=critical,CA:FALSE`nkeyUsage=critical,digitalSignature,keyEncipherment`nextendedKeyUsage=serverAuth`nsubjectAltName=IP:127.0.0.1" |
      Set-Content server.ext -Encoding ascii
    $steps = @(
      @('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '30', '-subj', '/CN=FWI local operator CA', '-keyout', 'ca.key',
        '-out', 'ca.pem', '-addext', 'basicConstraints=critical,CA:TRUE,pathlen:0', '-addext', 'keyUsage=critical,keyCertSign,cRLSign'),
      @('req', '-new', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-subj', '/CN=127.0.0.1', '-keyout', 'server.key', '-out', 'server.csr'),
      @('x509', '-req', '-sha256', '-days', '30', '-in', 'server.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial',
        '-extfile', 'server.ext', '-out', 'server.pem'),
      @('pkey', '-in', 'server.key', '-pubout', '-outform', 'der', '-out', 'server.spki.der'))
    foreach ($step in $steps) {
      $result = Invoke-Native $Ssl $step
      if ($result.Code -ne 0) { Fail "openssl $($step[0]) failed (exit $($result.Code))" }
    }
    $hash = [Security.Cryptography.SHA256]::Create().ComputeHash([IO.File]::ReadAllBytes((Join-Path $tls 'server.spki.der')))
    [Convert]::ToBase64String($hash) | Set-Content spki.txt -Encoding ascii
    Remove-Item ca.key, server.csr, server.ext, server.spki.der -Force
    Remove-Item ca.srl -Force -ErrorAction SilentlyContinue
  } finally { Pop-Location }
  Protect-Directory $tls
}

function Start-Hidden([string]$Name, [string]$Exe, [string[]]$Arguments, [string]$WorkingDirectory) {
  $log = Join-Path $logs "$Name.log"
  if (Test-Path $log) { Move-Item $log (Join-Path $logs "$Name.previous.log") -Force }
  $quoted = ($Arguments | ForEach-Object { if ($_ -match '[\s"]') { '"' + $_ + '"' } else { $_ } }) -join ' '
  $cmdFile = Join-Path $run "$Name.cmd"
  @('@echo off', "cd /d `"$WorkingDirectory`"", "`"$Exe`" $quoted > `"$log`" 2>&1") | Set-Content $cmdFile -Encoding ascii
  return (Start-Process -FilePath $env:ComSpec -ArgumentList '/d', '/c', "`"$cmdFile`"" -WindowStyle Hidden -PassThru).Id
}

function Open-Browser([string]$Exe) {
  $spki = (Get-Content (Join-Path $tls 'spki.txt') -Raw).Trim()
  New-Item -ItemType Directory -Force $browserProfile | Out-Null
  # A dedicated profile: the SPKI pin trusts only this run's key and only in this profile; other sites verify normally.
  Start-Process -FilePath $Exe -ArgumentList "--user-data-dir=`"$browserProfile`"", "--ignore-certificate-errors-spki-list=$spki",
    '--no-first-run', '--no-default-browser-check', '--new-window', $AppUrl | Out-Null
  Say "browser opened: $AppUrl"
}

function Close-Browser {
  Get-CimInstance Win32_Process -Filter "Name='chrome.exe' OR Name='msedge.exe'" |
    Where-Object { $_.CommandLine -and $_.CommandLine.Contains($browserProfile) } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}

function Test-Ready {
  if (-not (Test-Path (Join-Path $tls 'ca.pem'))) { return [pscustomobject]@{ ok = $false; error = 'not started' } }
  return (Invoke-FwiLocal @('probe', '--backend-port', "$BackendPort", '--frontend-port', "$FrontendPort"))
}

function Stop-Local {
  $state = Read-State
  $ids = @()
  if ($state) { $ids += @($state.backend_pid, $state.frontend_pid, $state.backend_listener_pid, $state.frontend_listener_pid) | Where-Object { $_ } }
  $ids += @(Get-OwnListeners)
  foreach ($id in ($ids | Select-Object -Unique)) {
    if (Test-Alive $id) { Invoke-Native 'taskkill.exe' @('/PID', "$id", '/T', '/F') | Out-Null }
  }
  Close-Browser
  for ($i = 0; $i -lt 20 -and ((Get-Listener $BackendPort) -or (Get-Listener $FrontendPort)); $i++) { Start-Sleep -Milliseconds 500 }
  foreach ($port in @($BackendPort, $FrontendPort)) {
    $listener = Get-Listener $port
    if ($listener) { Say "port $port is still in use by PID $($listener.OwningProcess); that process was not started by this launcher." }
  }
  if (Test-Path $tls) { Remove-Item $tls -Recurse -Force }   # keys of this run; a new certificate is made at start
  Remove-Item $stateFile -Force -ErrorAction SilentlyContinue
  Say "stopped. Data kept: schema $Schema, folder $DataDir"
}

function Show-Status {
  $state = Read-State
  $backend = Get-Listener $BackendPort; $frontend = Get-Listener $FrontendPort
  if (-not $state) { Say 'not running (no launcher state).'; if ($backend -or $frontend) { Say 'ports 8000/5173 are in use by another program.' }; return }
  $script:py = $state.python
  Set-RunEnvironment
  $probe = Test-Ready
  Say ("backend PID {0} ({1}), frontend PID {2} ({3}), started {4}, commit {5}" -f $state.backend_pid, $(if (Test-Alive $state.backend_pid) { 'alive' } else { 'gone' }),
    $state.frontend_pid, $(if (Test-Alive $state.frontend_pid) { 'alive' } else { 'gone' }), $state.started_at, $state.commit)
  Say ("ready: {0}; mode: {1}; URL: {2}; schema: {3}; data: {4}" -f $probe.ok, $probe.mode, $AppUrl, $state.schema, $DataDir)
}

function Start-Local {
  $script:py = Resolve-Python
  $node = Resolve-Tool 'node' @("$env:ProgramFiles\nodejs\node.exe")
  if (-not $node) { Fail 'Node.js not found (install Node.js 20 or newer).' }
  $nodeVersion = (Invoke-Native $node @('--version')).Output | Select-Object -First 1
  if (-not ($nodeVersion -match '^v(\d+)\.') -or [int]$Matches[1] -lt 20) { Fail "Node.js 20 or newer is required, found $nodeVersion" }
  if (-not (Test-Path $viteJs)) { Fail 'frontend dependencies missing: run "npm ci" in the frontend folder once.' }
  $ssl = Resolve-Tool 'openssl' @("$env:ProgramFiles\Git\usr\bin\openssl.exe", "$env:ProgramFiles\Git\mingw64\bin\openssl.exe")
  if (-not $ssl) { Fail 'openssl not found (install Git for Windows or put openssl on PATH).' }
  $browser = $null
  if (-not $NoBrowser) { $browser = Resolve-Browser; if (-not $browser) { Fail 'Chrome or Edge not found; install one or use -NoBrowser.' } }

  $state = Read-State
  if ($state -and (Test-Alive $state.backend_pid) -and (Test-Alive $state.frontend_pid)) {
    Set-RunEnvironment
    $probe = Test-Ready
    if ($probe.ok) { Say "already running: $AppUrl"; if ($browser) { Open-Browser $browser }; return }
    Say 'previous run is not ready; restarting it.'
    Stop-Local
  }
  foreach ($port in @($BackendPort, $FrontendPort)) {
    $listener = Get-Listener $port
    if ($listener) {
      $owner = Get-Process -Id $listener.OwningProcess -ErrorAction SilentlyContinue
      Fail "port $port is in use by PID $($listener.OwningProcess) ($($owner.ProcessName)). Close that program, or run: deploy\fwi-local.ps1 stop"
    }
  }

  New-Item -ItemType Directory -Force $DataDir, $run, $logs, $evidence | Out-Null
  Protect-Directory $DataDir
  Set-RunEnvironment
  $check = Invoke-FwiLocal @('check')
  if (-not $check.ok) { Fail $check.error }
  Say "prerequisites ok: Python $($check.python), PostgreSQL $($check.postgresql), Node $nodeVersion"
  $prepared = Invoke-FwiLocal @('prepare')
  if (-not $prepared.ok) { Fail $prepared.error }
  $counts = ($prepared.record_counts.PSObject.Properties | ForEach-Object { "$($_.Name)=$($_.Value)" }) -join ', '
  Say ("database ready: schema {0} (created now: {1}), revision {2}, initialized now: [{3}], records: {4}" -f $prepared.schema,
    $prepared.schema_created, $prepared.revision, ($prepared.created -join ', '), $counts)
  New-RunCertificate $ssl

  $backendPid = Start-Hidden 'backend' $script:py @('-B', '-u', $fwiLocal, 'serve', '--port', "$BackendPort") $repo
  $frontendPid = Start-Hidden 'frontend' $node @($viteJs, '--port', "$FrontendPort", '--strictPort') (Join-Path $repo 'frontend')
  $commit = ((Invoke-Native 'git' @('-C', $repo, 'rev-parse', '--short', 'HEAD')).Output | Select-Object -First 1)
  $record = [ordered]@{ backend_pid = $backendPid; frontend_pid = $frontendPid; python = $script:py; schema = $Schema;
    started_at = (Get-Date).ToString('o'); commit = $commit; url = $AppUrl }
  $record | ConvertTo-Json | Set-Content $stateFile -Encoding ascii

  $deadline = (Get-Date).AddSeconds($ReadyTimeoutSeconds)
  $probe = $null
  do {
    Start-Sleep -Seconds 2
    if (-not (Test-Alive $backendPid) -or -not (Test-Alive $frontendPid)) { break }
    $probe = Test-Ready
  } until ($probe.ok -or (Get-Date) -gt $deadline)
  if (-not ($probe -and $probe.ok)) {
    if ($probe) { Say "last readiness result: $($probe | ConvertTo-Json -Compress)" }
    foreach ($name in @('backend', 'frontend')) {
      $log = Join-Path $logs "$name.log"
      if (Test-Path $log) { Say "last lines of $log :"; Get-Content $log -Tail 15 | ForEach-Object { Write-Host "    $_" } }
    }
    Stop-Local
    Fail 'the application did not become ready; see the log lines above.'
  }
  $record.backend_listener_pid = (Get-Listener $BackendPort).OwningProcess
  $record.frontend_listener_pid = (Get-Listener $FrontendPort).OwningProcess
  $record | ConvertTo-Json | Set-Content $stateFile -Encoding ascii
  Say "ready: $AppUrl (no account, no password; this computer only)"
  if ($browser) { Open-Browser $browser }
}

switch ($Command) {
  'start' { Start-Local }
  'stop' { Stop-Local }
  'restart' { Stop-Local; Start-Local }
  'status' { Show-Status }
}
