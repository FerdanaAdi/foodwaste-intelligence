<#
Starts a LIVE isolated preview of this repository's product for manual use, WITHOUT touching anything on 127.0.0.1:5173/8000.
  powershell -NoProfile -File deploy/live-preview.ps1 -Dir <private folder outside the repo>
Stop safely:  New-Item <Dir>\stop.flag      (stops Chrome, Vite, tunnel, then sends {"command":"stop"} to the harness: schema dropped, TLS removed)
Safety: backend code comes from THIS repo (PYTHONPATH); random credentials go to <Dir>\credentials.txt (current user only) and are never
printed; the certificate is run-owned, valid one day, never added to a trust store; the CA signing key is deleted after signing.
#>
param([Parameter(Mandatory)][string]$Dir, [int]$VitePort = 15173, [int]$BackendPort = 18000, [int]$TunnelPort = 18080)
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
$py = 'D:\Projects\foodwaste-intelligence\.venv\Scripts\python.exe'
$tls = Join-Path $Dir 'tls'; $stop = Join-Path $Dir 'stop.flag'; $log = Join-Path $Dir 'harness.out'
if (Test-Path $tls) { throw "tls dir exists: $tls (previous run not cleaned up)" }
New-Item -ItemType Directory -Force $Dir, $tls | Out-Null; Remove-Item $stop, $log -ErrorAction SilentlyContinue
$env:MSYS_NO_PATHCONV = '1'; $ssl = '"C:\Program Files\Git\usr\bin\openssl.exe"'
Push-Location $tls
"basicConstraints=critical,CA:FALSE`nkeyUsage=critical,digitalSignature,keyEncipherment`nextendedKeyUsage=serverAuth`nsubjectAltName=IP:127.0.0.1" | Set-Content server.ext -Encoding ascii
cmd /c "$ssl req -x509 -newkey rsa:2048 -nodes -sha256 -days 1 -subj ""/CN=FWI preview CA"" -keyout ca.key -out ca.pem -addext ""basicConstraints=critical,CA:TRUE,pathlen:0"" -addext ""keyUsage=critical,keyCertSign,cRLSign"" >nul 2>nul"
cmd /c "$ssl req -new -newkey rsa:2048 -nodes -sha256 -subj /CN=127.0.0.1 -keyout server.key -out server.csr >nul 2>nul"
cmd /c "$ssl x509 -req -sha256 -days 1 -in server.csr -CA ca.pem -CAkey ca.key -CAcreateserial -extfile server.ext -out server.pem >nul 2>nul"
cmd /c "$ssl x509 -in server.pem -pubkey -noout | $ssl pkey -pubin -outform der | $ssl dgst -sha256 -binary | $ssl base64" | Set-Content (Join-Path $Dir 'spki.txt') -Encoding ascii
Remove-Item ca.key, server.csr -Force; icacls . /inheritance:r /grant:r "$(whoami):(OI)(CI)F" | Out-Null; Pop-Location
function Secret { $b = New-Object byte[] 18; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); ([Convert]::ToBase64String($b) -replace '[^A-Za-z0-9]', 'x') + 'Q7' }
$pw = @{ SITE_A_WRITER = Secret; SITE_A_READER = Secret; SITE_B_WRITER = Secret }
$cred = Join-Path $Dir 'credentials.txt'
@('FWI live preview, temporary synthetic credentials (this run only). Account = login name.', "site_a_writer : $($pw.SITE_A_WRITER)", "site_a_reader : $($pw.SITE_A_READER)", "site_b_writer : $($pw.SITE_B_WRITER)") | Set-Content $cred -Encoding ascii
icacls $cred /inheritance:r /grant:r "$(whoami):F" | Out-Null
foreach ($k in $pw.Keys) { Set-Item "env:FWI_BROWSER_$k" $pw[$k] }
$env:FWI_TLS_CERTFILE = "$tls\server.pem"; $env:FWI_TLS_KEYFILE = "$tls\server.key"; $env:FWI_BACKEND_CA_FILE = "$tls\ca.pem"
$env:FWI_LOCAL_SYNTHETIC_DEMO = '1'; $env:FWI_DEMO_SCENARIO = '1'; $env:FWI_BROWSER_MEMBERSHIP_ADMIN = 'site_a_writer'
$env:FWI_TEST_DATABASE_URL = 'postgresql+psycopg://fwi_test@127.0.0.1:5432/fwi_demo_test'; $env:FWI_BROWSER_RUN_TOKEN = [guid]::NewGuid().ToString('N')
$env:FWI_TEST_ISOLATION_TOKEN = [guid]::NewGuid().ToString('N'); $env:FWI_TEST_VITE_PORT = "$VitePort"; $env:FWI_TEST_BACKEND_PORT = "$BackendPort"; $env:FWI_TEST_TUNNEL_PORT = "$TunnelPort"
$env:PYTHONPATH = (Join-Path $repo 'src'); $env:PATH = "D:\Projects\foodwaste-intelligence\.venv\Scripts;$env:PATH"; $env:FWI_PREVIEW_DIR = $Dir
$psi = New-Object Diagnostics.ProcessStartInfo; $psi.FileName = $py; $psi.Arguments = '-u scripts/browser_e2e_harness.py serve'; $psi.WorkingDirectory = $repo
$psi.UseShellExecute = $false; $psi.RedirectStandardInput = $true; $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true
$h = New-Object Diagnostics.Process; $h.StartInfo = $psi
Register-ObjectEvent $h OutputDataReceived -MessageData $log -Action { if ($EventArgs.Data) { Add-Content -Path $Event.MessageData -Value $EventArgs.Data } } | Out-Null
Register-ObjectEvent $h ErrorDataReceived -MessageData "$log.err" -Action { if ($EventArgs.Data) { Add-Content -Path $Event.MessageData -Value $EventArgs.Data } } | Out-Null
[void]$h.Start(); $h.BeginOutputReadLine(); $h.BeginErrorReadLine()
$ready = $false; for ($i = 0; $i -lt 120 -and -not $h.HasExited; $i++) { Start-Sleep 1; if ((Test-Path $log) -and (Select-String -Path $log -Pattern '"ready": true' -Quiet)) { $ready = $true; break } }
$procs = @()
try {
  if (-not $ready) { 'HARNESS NOT READY'; return }
  $procs += Start-Process node -ArgumentList 'node_modules\vite\bin\vite.js', '--port', "$VitePort" -WorkingDirectory "$repo\frontend" -PassThru -NoNewWindow -RedirectStandardOutput "$Dir\vite.out" -RedirectStandardError "$Dir\vite.err"
  $procs += Start-Process node -ArgumentList 'deploy\tunnel-run.mjs' -WorkingDirectory $repo -PassThru -NoNewWindow -RedirectStandardOutput "$Dir\tunnel.out" -RedirectStandardError "$Dir\tunnel.err"
  Start-Sleep 6
  $procs += Start-Process node -ArgumentList 'deploy\preview-browser.mjs' -WorkingDirectory $repo -PassThru -NoNewWindow -RedirectStandardOutput "$Dir\browser.out" -RedirectStandardError "$Dir\browser.err"
  "PREVIEW UP: backend $BackendPort, vite $VitePort, tunnel $TunnelPort. Pinned origin in the preview Chrome: https://127.0.0.1:5173. Credentials: $cred"
  while (-not (Test-Path $stop) -and -not $h.HasExited) { Start-Sleep 2 }
  'PREVIEW: shutting down'
} finally {
  foreach ($p in $procs) { if ($p -and -not $p.HasExited) { taskkill /PID $p.Id /T /F | Out-Null } }
  if (-not $h.HasExited) { $h.StandardInput.WriteLine('{"command":"stop"}'); $h.StandardInput.Flush(); [void]$h.WaitForExit(60000) }
  Start-Sleep 2; if (-not $h.HasExited) { $h.Kill() }
  if (Test-Path $log) { Select-String -Path $log -Pattern 'closed' | ForEach-Object { ($_.Line | ConvertFrom-Json) | ForEach-Object { "harness closed=$($_.closed) cleanup_verified=$($_.cleanup_verified)" } } }
  Remove-Item $tls -Recurse -Force -ErrorAction SilentlyContinue; Remove-Item $cred -Force -ErrorAction SilentlyContinue
  "PREVIEW: stopped; tls removed=$(-not (Test-Path $tls))"
}
