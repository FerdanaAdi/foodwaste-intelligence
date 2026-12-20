<#
Isolated rehearsal of the FWI operations procedures. Run through the temporary-TLS wrapper so a run-owned certificate exists:
  fwi_with_tls.ps1 -E2E -WorkDir <repo> -LogPath <log> -Command 'powershell -NoProfile -File deploy/rehearse-ops.ps1'
It starts the isolated synthetic backend (harness) on a private loopback port, never on 8000, and removes everything it creates.
#>
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
$ops = Join-Path $PSScriptRoot 'fwi-ops.ps1'
$py = 'D:\Projects\foodwaste-intelligence\.venv\Scripts\python.exe'
$pgbin = 'C:\Program Files\PostgreSQL\18\bin'
$out = Join-Path ([IO.Path]::GetTempPath()) ('fwi-rehearsal-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory $out | Out-Null
$results = [ordered]@{}
function Step($name, [scriptblock]$body) { try { $r = & $body; $results[$name] = if ($r -eq $false) { 'FAIL' } else { 'PASS' } } catch { $results[$name] = "FAIL: $($_.Exception.Message)" }; "{0,-52} {1}" -f $name, $results[$name] }
function Ops { param([string[]]$a) $p = Start-Process powershell -ArgumentList (@('-NoProfile','-File',$ops) + $a) -NoNewWindow -Wait -PassThru -RedirectStandardOutput (Join-Path $out 'o.txt') -RedirectStandardError (Join-Path $out 'e.txt'); $p.ExitCode }
function Q([string]$sql) { (& "$pgbin\psql.exe" -h 127.0.0.1 -U fwi_test -d fwi_demo_test -w -X -q -tA -c $sql 2>&1) -join "`n" }
function Digest([string]$schema) {
  $tabs = 'waste_events', 'measurements', 'p1_deliveries', 'p2_recommendations', 'audit_events', 'sites', 'organizations'
  ($tabs | ForEach-Object { "$_=" + (Q "select count(*)::text || ':' || coalesce(md5(string_agg(t::text, '|' order by t::text)), '-') from `"$schema`".$_ t") }) -join ';'
}

# --- isolated backend on a private port (token + synthetic opt-in are what the harness requires for a non-default port)
$env:FWI_TEST_ISOLATION_TOKEN = [guid]::NewGuid().ToString('N'); $env:FWI_TEST_BACKEND_PORT = '18000'; $env:FWI_DEMO_SCENARIO = '1'
function Secret { $b = New-Object byte[] 24; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); ([Convert]::ToBase64String($b) -replace '[^A-Za-z0-9]', 'x') + 'Q7' }
foreach ($n in 'SITE_A_WRITER', 'SITE_A_READER', 'SITE_B_WRITER') { Set-Item "env:FWI_BROWSER_$n" (Secret) }
$psi = New-Object Diagnostics.ProcessStartInfo; $psi.FileName = $py; $psi.Arguments = '-u scripts/browser_e2e_harness.py serve'; $psi.WorkingDirectory = $repo
$psi.UseShellExecute = $false; $psi.RedirectStandardInput = $true; $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true
$h = New-Object Diagnostics.Process; $h.StartInfo = $psi; $log = Join-Path $out 'harness.out'
Register-ObjectEvent $h OutputDataReceived -MessageData $log -Action { if ($EventArgs.Data) { Add-Content -Path $Event.MessageData -Value $EventArgs.Data } } | Out-Null
Register-ObjectEvent $h ErrorDataReceived -MessageData "$log.err" -Action { if ($EventArgs.Data) { Add-Content -Path $Event.MessageData -Value $EventArgs.Data } } | Out-Null
[void]$h.Start(); $h.BeginOutputReadLine(); $h.BeginErrorReadLine()
$source = $null
for ($i = 0; $i -lt 90 -and -not $h.HasExited; $i++) { Start-Sleep 1; if ((Test-Path $log) -and (Select-String -Path $log -Pattern '"ready": true' -Quiet)) { $source = ((Get-Content $log | Select-Object -First 1) | ConvertFrom-Json).schema; break } }
if (-not $source) { 'backend did not become ready'; if (-not $h.HasExited) { $h.Kill() }; exit 3 }
"source schema (isolated, harness-owned): $source"
$base = 'https://127.0.0.1:18000'
$restored = 'fwi_rehearsal_' + [guid]::NewGuid().ToString('N').Substring(0, 12)
$rolledBack = 'fwi_rehearsal_' + [guid]::NewGuid().ToString('N').Substring(0, 12)
$env:PGSSLMODE = 'prefer'
try {
  Step 'preflight (tools, PG18, non-superuser, no secrets)' { (& powershell -NoProfile -File $ops -Command Preflight | Out-String) -notmatch 'FAIL' }
  Step 'GET /health is liveness only (200)' { (& curl.exe -sS --ssl-no-revoke --cacert $env:FWI_BACKEND_CA_FILE -o NUL -w '%{http_code}' "$base/health") -eq '200' }
  Step 'GET /ready is 200 ready:true on the migrated schema' { $r = & curl.exe -sS --ssl-no-revoke --cacert $env:FWI_BACKEND_CA_FILE -w '|%{http_code}' "$base/ready"; ($r -match '"ready":true') -and ($r -match '\|200$') }
  $before = Digest $source; "source digest: $before"
  $dump = $null
  Step 'backup: dump + sha256 + archive readable' { $o = & powershell -NoProfile -File $ops -Command Backup -Schema $source -Out $out; $script:dump = ($o | Select-String '^backup: (.+)$').Matches.Groups[1].Value; (Test-Path $script:dump) -and (Test-Path "$script:dump.sha256") }
  Step 'restore into a NEW schema (single transaction)' { & powershell -NoProfile -File $ops -Command Restore -Schema $restored -File $dump | Out-Null; $LASTEXITCODE -eq 0 -and (Q "select count(*) from pg_namespace where nspname='$restored'") -eq '1' }
  Step 'restored data identical to source (counts + row digests)' { (Digest $restored) -eq $before }
  Step 'restore refuses to overwrite an existing schema' { (Ops @('-Command','Restore','-Schema',$restored,'-File',$dump)) -ne 0 }
  Step 'restore refuses a tampered backup (checksum)' { $bad = Join-Path $out 'tampered.dump'; Copy-Item $dump $bad; Copy-Item "$dump.sha256" "$bad.sha256"; $fs = [IO.File]::Open($bad, 'Open', 'ReadWrite'); $fs.Seek(200, 'Begin') | Out-Null; $fs.WriteByte(0x7F); $fs.Close(); $rc = Ops @('-Command','Restore','-Schema',($restored + '_x'),'-File',$bad); ($rc -ne 0) -and (Q "select count(*) from pg_namespace where nspname='${restored}_x'") -eq '0' }
  # The application itself must start on the restored schema and report ready.
  $probe = "import warnings;warnings.simplefilter('ignore');from fastapi.testclient import TestClient;from fwi.api.app import create_app;r=TestClient(create_app()).get('/ready');print('READY-RESULT',r.status_code,r.json())"
  function AppReady($schema) { $u = 'postgresql+psycopg://fwi_test@127.0.0.1:5432/fwi_demo_test?options=-csearch_path%3D' + $schema; $env:FWI_DATABASE_URL = $u; try { ((& $py -W ignore -c $probe 2>&1 | Select-String 'READY-RESULT' | Select-Object -Last 1).Line -replace '^READY-RESULT ','') } finally { Remove-Item Env:FWI_DATABASE_URL -ErrorAction SilentlyContinue } }
  Step 'app on the restored schema reports ready (200)' { (AppReady $restored) -match '^200 .*ready.*True' }
  # Failure + rollback: break the restored copy, see readiness catch it, then recover by restoring the pre-change backup.
  Step 'simulated bad change is caught by /ready (503 behind)' { Q "update `"$restored`".alembic_version set version_num = 'demo_0001'" | Out-Null; (AppReady $restored) -match '^503 .*migrations_behind' }
  Step 'rollback = restore pre-change backup into a new schema' { & powershell -NoProfile -File $ops -Command Restore -Schema $rolledBack -File $dump | Out-Null; $LASTEXITCODE -eq 0 }
  Step 'rolled-back schema identical to the original and ready' { ((Digest $rolledBack) -eq $before) -and ((AppReady $rolledBack) -match '^200 .*ready.*True') }
  Step 'source schema untouched by every step above' { (Digest $source) -eq $before }
} finally {
  foreach ($s in $restored, $rolledBack) { if ((Q "select count(*) from pg_namespace where nspname='$s'") -eq '1') { Ops @('-Command','Cleanup','-Schema',$s) | Out-Null } }
  if (Test-Path "${out}") { Get-ChildItem $out -Filter '*.dump*' | Remove-Item -Force; }
  if (-not $h.HasExited) { $h.StandardInput.WriteLine('{"command":"stop"}'); $h.StandardInput.Flush(); [void]$h.WaitForExit(60000) }
  Start-Sleep 2
  if (-not $h.HasExited) { $h.Kill() }
  Select-String -Path $log -Pattern 'closed' | ForEach-Object { $c = $_.Line | ConvertFrom-Json; "harness closed={0} cleanup_verified={1}" -f $c.closed, $c.cleanup_verified }
  "leftover rehearsal schemas: " + (Q "select count(*) from pg_namespace where nspname like 'fwi_rehearsal_%'")
  Remove-Item $out -Recurse -Force -ErrorAction SilentlyContinue
}
$failed = ($results.Values | Where-Object { $_ -ne 'PASS' }).Count
"RESULT: {0}/{1} steps passed" -f ($results.Count - $failed), $results.Count
if ($failed) { exit 1 }
