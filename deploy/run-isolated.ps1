<#
Runs ONE command inside an isolated synthetic environment, using THIS repository's backend code.
  powershell -NoProfile -File deploy/run-isolated.ps1 -Command '<command>' -WorkDir <dir> -LogPath <log> [-IsolatedPorts]

What it does (and nothing else): creates a run-owned loopback CA + server certificate (valid 1 day, never added to any trust
store), exports the synthetic-test environment for the child process, runs the command, then removes only the TLS directory
it created. Database credentials are never read or printed (pgpass authenticates fwi_test).
It deliberately sets PYTHONPATH to this repository's src so a stale sibling checkout can never serve the backend.
#>
param(
  [Parameter(Mandatory)][string]$Command, [Parameter(Mandatory)][string]$WorkDir, [Parameter(Mandatory)][string]$LogPath,
  [switch]$IsolatedPorts, [string]$Python = 'D:\Projects\foodwaste-intelligence\.venv\Scripts'
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
$tls = Join-Path ([IO.Path]::GetTempPath()) ('fwi-tls.' + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory $tls | Out-Null
$env:MSYS_NO_PATHCONV = '1'
$ssl = '"C:\Program Files\Git\usr\bin\openssl.exe"'
Push-Location $tls
try {
  "basicConstraints=critical,CA:FALSE`nkeyUsage=critical,digitalSignature,keyEncipherment`nextendedKeyUsage=serverAuth`nsubjectAltName=IP:127.0.0.1" | Set-Content server.ext -Encoding ascii
  cmd /c "$ssl req -x509 -newkey rsa:2048 -nodes -sha256 -days 1 -subj ""/CN=FWI run-owned CA"" -keyout ca.key -out ca.pem -addext ""basicConstraints=critical,CA:TRUE,pathlen:0"" -addext ""keyUsage=critical,keyCertSign,cRLSign"" >nul 2>nul"
  cmd /c "$ssl req -new -newkey rsa:2048 -nodes -sha256 -subj /CN=127.0.0.1 -keyout server.key -out server.csr >nul 2>nul"
  cmd /c "$ssl x509 -req -sha256 -days 1 -in server.csr -CA ca.pem -CAkey ca.key -CAcreateserial -extfile server.ext -out server.pem >nul 2>nul"
  Remove-Item ca.key, server.csr -Force
  icacls . /inheritance:r /grant:r "$(whoami):(OI)(CI)F" | Out-Null
} finally { Pop-Location }
$names = 'FWI_TLS_CERTFILE', 'FWI_TLS_KEYFILE', 'FWI_BACKEND_CA_FILE', 'NODE_EXTRA_CA_CERTS', 'FWI_LOCAL_SYNTHETIC_DEMO', 'FWI_TEST_TEMPORARY_TLS',
  'FWI_TEST_DATABASE_URL', 'FWI_BROWSER_RUN_TOKEN', 'PYTHONPATH', 'FWI_TEST_ISOLATED_PORTS', 'FWI_BROWSER_MEMBERSHIP_ADMIN', 'PLAYWRIGHT_HTML_OPEN'
$saved = @{}; foreach ($n in $names) { $saved[$n] = [Environment]::GetEnvironmentVariable($n) }
$pathBefore = $env:PATH
try {
  $env:FWI_TLS_CERTFILE = "$tls\server.pem"; $env:FWI_TLS_KEYFILE = "$tls\server.key"; $env:FWI_BACKEND_CA_FILE = "$tls\ca.pem"
  $env:NODE_EXTRA_CA_CERTS = "$tls\ca.pem"; $env:FWI_LOCAL_SYNTHETIC_DEMO = '1'; $env:FWI_TEST_TEMPORARY_TLS = '1'
  $env:FWI_TEST_DATABASE_URL = 'postgresql+psycopg://fwi_test@127.0.0.1:5432/fwi_demo_test'
  $env:FWI_BROWSER_RUN_TOKEN = [guid]::NewGuid().ToString('N')
  $env:FWI_BROWSER_MEMBERSHIP_ADMIN = 'site_a_writer'; $env:PLAYWRIGHT_HTML_OPEN = 'never'
  $env:PYTHONPATH = (Join-Path $repo 'src')            # THIS repository's backend, never a sibling checkout
  $env:PATH = "$Python;$env:PATH"
  if ($IsolatedPorts) { $env:FWI_TEST_ISOLATED_PORTS = '1' }
  Push-Location $WorkDir
  try { cmd /c "$Command > ""$LogPath"" 2>&1"; $code = $LASTEXITCODE } finally { Pop-Location }
} finally {
  foreach ($n in $names) { [Environment]::SetEnvironmentVariable($n, $saved[$n]) }
  $env:PATH = $pathBefore
  if ((Split-Path $tls -Leaf) -like 'fwi-tls.*') { Remove-Item -Recurse -Force $tls }
}
"command-exit=$code tls-dir-removed=$(-not (Test-Path $tls)) backend-code=$((Join-Path $repo 'src'))"
exit $code
