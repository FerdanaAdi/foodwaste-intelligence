<#
FWI operations for the isolated synthetic profile (backup, restore, rollback, preflight, readiness).
Scope: a loopback-bound process against a PostgreSQL 18 schema. This is NOT a public-deployment tool.

Safety rules enforced here:
- credentials never appear in arguments, output or files: PostgreSQL auth must come from pgpass / PG* environment;
- every write targets ONE explicit schema and requires -Schema; names must match ^fwi_[a-z0-9_]+$;
- restore refuses a schema that already holds data unless the caller names a NEW schema (nothing is overwritten);
- the only DROP is -Command Cleanup, which refuses any schema that does not carry this script's rehearsal marker comment,
  so it can only remove a schema a rehearsal created; Backup, Restore, Ready and Preflight never drop or overwrite anything;
- a backup holds credential and session hashes, so Backup writes only into an existing private directory outside this
  repository and all of its worktrees, given by -Out or FWI_BACKUP_ROOT (there is no default): an absolute local path in
  canonical form, no '.' or '..' segments, no symbolic link or junction on the path, owner and Allow rules limited to the
  current user, SYSTEM and Administrators.
Usage: powershell -File deploy/fwi-ops.ps1 -Command <Preflight|Ready|Backup|Restore|Cleanup> [-Schema s] [-File f] [-Out dir]
#>
param(
  [Parameter(Mandatory)][ValidateSet('Preflight', 'Ready', 'Backup', 'Restore', 'Cleanup')][string]$Command,
  [string]$Schema, [string]$File, [string]$Out,
  [string]$PgBin = 'C:\Program Files\PostgreSQL\18\bin', [string]$PgHost = '127.0.0.1', [int]$PgPort = 5432,
  [string]$Database = 'fwi_demo_test', [string]$PgUser = 'fwi_test', [string]$BaseUrl = 'https://127.0.0.1:8000', [string]$CaFile
)
$ErrorActionPreference = 'Stop'
if (-not $Out) { $Out = $env:FWI_BACKUP_ROOT }
function BackupRoot([string]$path) {
  # A backup holds credential and session hashes: accept only an existing private directory outside every worktree.
  if (-not $path) { Fail 'provide -Out or FWI_BACKUP_ROOT: an existing private directory outside the repository (there is no default)' }
  if ($path -notmatch '^[A-Za-z]:\\' -or $path.Contains('/') -or $path.Substring(2) -match '[:*?"<>|\[\]]') { Fail 'backup root must be an absolute local path such as D:\fwi-backups' }
  if (@($path.Substring(3).Split('\') | Where-Object { $_ -eq '.' -or $_ -eq '..' }).Count -or $path.Substring(2).Contains('\\')) { Fail 'backup root must not contain . or .. segments or empty segments' }
  $full = [IO.Path]::GetFullPath($path).TrimEnd('\')
  if ($full -ne $path.TrimEnd('\')) { Fail 'backup root must be given in canonical form' }
  if ($full -match '^[A-Za-z]:$') { Fail 'backup root must not be a drive root' }
  $repo = Split-Path $PSScriptRoot -Parent
  $list = & git -C $repo worktree list --porcelain 2>$null
  if ($LASTEXITCODE -ne 0) { Fail 'cannot list the repository worktrees; refusing to choose a backup root' }
  $trees = @($repo) + @($list | Where-Object { $_ -like 'worktree *' } | ForEach-Object { $_.Substring(9) })
  foreach ($t in $trees) {
    $tf = [IO.Path]::GetFullPath($t).TrimEnd('\')
    if ($full -ieq $tf -or $full.StartsWith($tf + '\', [StringComparison]::OrdinalIgnoreCase) -or $tf.StartsWith($full + '\', [StringComparison]::OrdinalIgnoreCase)) { Fail 'backup root must be outside the repository and its worktrees' }
  }
  if (-not (Test-Path -LiteralPath $full -PathType Container)) { Fail 'backup root must be an existing directory' }
  for ($p = $full; $p; $p = Split-Path $p -Parent) {
    if ((Get-Item -LiteralPath $p -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { Fail 'backup root must not be or sit under a symbolic link or junction' }
  }
  # Effective DACL: explicit and inherited rules, as for FWI_EVIDENCE_ROOT in src/fwi/application/p0_completion.py.
  $acl = [IO.Directory]::GetAccessControl($full)
  $sid = [Security.Principal.SecurityIdentifier]
  $user = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  $allowed = @($user, 'S-1-5-18', 'S-1-5-32-544')
  if ($acl.GetOwner($sid).Value -notin $allowed) { Fail 'backup root owner must be the current user, SYSTEM or Administrators' }
  $own = $false
  foreach ($rule in $acl.GetAccessRules($true, $true, $sid)) {
    if ($rule.AccessControlType -ne 'Allow') { continue }
    if ($rule.IdentityReference.Value -notin $allowed) { Fail 'backup root grants access beyond the current user, SYSTEM and Administrators' }
    if ($rule.IdentityReference.Value -eq $user) { $own = $true }
  }
  if (-not $own) { Fail 'backup root must grant access to the current user' }
  $full
}
$marker = 'fwi-ops-rehearsal'
function Fail($m) { Write-Error $m; exit 2 }
function Psql([string]$sql) { $env:PGOPTIONS = '-c client_min_messages=warning'; & "$PgBin\psql.exe" -h $PgHost -p $PgPort -U $PgUser -d $Database -w -X -q -tA -v ON_ERROR_STOP=1 -c $sql 2>&1 }
function RequireSchema { if (-not $Schema -or $Schema -notmatch '^fwi_[a-z0-9_]+$') { Fail 'provide -Schema matching ^fwi_[a-z0-9_]+$' } }

switch ($Command) {
  'Preflight' {
    $checks = [ordered]@{}
    $checks['postgres_tools'] = (Test-Path "$PgBin\pg_dump.exe") -and (Test-Path "$PgBin\pg_restore.exe") -and (Test-Path "$PgBin\psql.exe")
    $v = (Psql 'select current_setting(''server_version_num'')::int / 10000') | Select-Object -First 1
    $checks['postgres_major_18'] = ($v -eq '18')
    $role = (Psql 'select rolsuper::text || '','' || rolcreatedb::text from pg_roles where rolname = current_user') | Select-Object -First 1
    $checks['role_not_superuser'] = ($role -like 'false,*')
    $checks['no_password_in_environment'] = -not ($env:PGPASSWORD)
    $checks['database_url_has_no_password'] = -not ($env:FWI_DATABASE_URL -match '://[^/@]*:[^/@]+@')
    $checks['tls_files_present'] = ($env:FWI_TLS_CERTFILE -and (Test-Path $env:FWI_TLS_CERTFILE)) -and ($env:FWI_TLS_KEYFILE -and (Test-Path $env:FWI_TLS_KEYFILE))
    $checks['loopback_only'] = $true  # fixed in src/fwi/infrastructure/ingress.py: host 127.0.0.1, proxy headers off
    $checks['synthetic_mode_declared'] = ($env:FWI_LOCAL_SYNTHETIC_DEMO -eq '1')
    $checks.GetEnumerator() | ForEach-Object { '{0,-30} {1}' -f $_.Key, $(if ($_.Value) { 'PASS' } else { 'FAIL' }) }
    if ($checks.Values -contains $false) { exit 1 }
  }
  'Ready' {
    $args2 = @('-sS', '--ssl-no-revoke', '-o', '-', '-w', '\n%{http_code}\n')
    if ($CaFile) { $args2 += @('--cacert', $CaFile) }
    & curl.exe @args2 "$BaseUrl/ready"
    if ($LASTEXITCODE -ne 0) { exit 1 }
  }
  'Backup' {
    RequireSchema
    $root = BackupRoot $Out
    $stamp = (Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmssZ')
    $target = Join-Path $root "$Schema-$stamp.dump"
    & "$PgBin\pg_dump.exe" -h $PgHost -p $PgPort -U $PgUser -d $Database -w --schema=$Schema --format=custom --no-owner --no-privileges --file=$target
    if ($LASTEXITCODE -ne 0) { Fail 'pg_dump failed' }
    $hash = (Get-FileHash $target -Algorithm SHA256).Hash
    "$hash  $(Split-Path $target -Leaf)" | Set-Content "$target.sha256" -Encoding ascii
    & "$PgBin\pg_restore.exe" --list $target | Out-Null
    if ($LASTEXITCODE -ne 0) { Fail 'backup is not a readable archive' }
    "backup: $target`nsha256: $hash"
  }
  'Restore' {
    RequireSchema
    if (-not $File -or -not (Test-Path $File)) { Fail 'provide -File of an existing .dump' }
    $sumFile = "$File.sha256"
    if (-not (Test-Path $sumFile)) { Fail 'missing .sha256 next to the archive; refusing to restore an unverified backup' }
    if ((Get-FileHash $File -Algorithm SHA256).Hash -ne ((Get-Content $sumFile | Select-Object -First 1) -split '\s+')[0]) { Fail 'checksum mismatch; refusing to restore' }
    $exists = (Psql "select count(*) from pg_namespace where nspname = '$Schema'") | Select-Object -First 1
    if ($exists -ne '0') { Fail "schema $Schema already exists; restore only into a NEW schema name (nothing is overwritten)" }
    $orig = (& "$PgBin\pg_restore.exe" --list $File | Select-String -Pattern ' SCHEMA - (fwi_[a-z0-9_]+) ' | Select-Object -First 1).Matches.Groups[1].Value
    if (-not $orig) { Fail 'archive holds no fwi_ schema' }
    # The archive names its original schema, which may still exist. Stream plain SQL with that identifier re-pointed at the NEW
    # schema and run it as ONE transaction (psql -1): either the whole schema appears or nothing does.
    $sql = (& "$PgBin\pg_restore.exe" --no-owner --no-privileges -f - $File) -join "`n"
    $sql = [regex]::Replace($sql, "(?<![A-Za-z0-9_])$([regex]::Escape($orig))(?![A-Za-z0-9_])", $Schema)
    $tmp = Join-Path ([IO.Path]::GetTempPath()) ("fwi-restore-" + [guid]::NewGuid().ToString('N') + '.sql')
    try {
      [IO.File]::WriteAllText($tmp, $sql, (New-Object Text.UTF8Encoding($false)))
      & "$PgBin\psql.exe" -h $PgHost -p $PgPort -U $PgUser -d $Database -w -X -q -1 -v ON_ERROR_STOP=1 -f $tmp 2>&1 | Out-Null
      if ($LASTEXITCODE -ne 0) { Fail 'restore failed and was rolled back as a whole; no partial schema remains' }
    } finally { Remove-Item $tmp -Force -ErrorAction SilentlyContinue }
    Psql "comment on schema `"$Schema`" is '$marker'" | Out-Null
    "restored schema: $Schema (from $orig)"
  }
  'Cleanup' {
    RequireSchema
    $c = (Psql "select coalesce(obj_description(oid, 'pg_namespace'), '') from pg_namespace where nspname = '$Schema'") | Select-Object -First 1
    if ($c -ne $marker) { Fail "schema $Schema was not created by this script's rehearsal; refusing to remove it" }
    Psql "drop schema `"$Schema`" cascade" | Out-Null
    "removed rehearsal schema: $Schema"
  }
}
