param(
  [string]$PgBin = "C:\Program Files\PostgreSQL\16\bin",
  [string]$PgPassword = "postgres",
  [string]$DbName = "saucy_bite",
  [string]$SchemaDir = "$PSScriptRoot\..\db-init",
  [string]$EnvFilePath = "$PSScriptRoot\..\..\server\.env"
)

$env:PGPASSWORD = $PgPassword

# 1. Ensure Local PostgreSQL service is running
$svc = Get-Service -Name "postgresql*" -ErrorAction SilentlyContinue | Select-Object -First 1
if ($svc -and $svc.Status -ne "Running") {
  Start-Service -Name $svc.Name
  Start-Sleep -Seconds 3
}

$psql = Join-Path $PgBin "psql.exe"
if (!(Test-Path $psql)) {
  Write-Error "psql.exe not found at $psql"
  exit 1
}

# 2. Create local database if it does not exist
$exists = & $psql -U postgres -h 127.0.0.1 -tAc "SELECT 1 FROM pg_database WHERE datname='$DbName'"
if ($exists -ne "1") {
  & $psql -U postgres -h 127.0.0.1 -c "CREATE DATABASE $DbName;"
}

# 3. Apply schema.sql only if database has no tables yet (prevents wiping existing data on re-install)
$existingUsersTable = & $psql -U postgres -h 127.0.0.1 -d $DbName -tAc "SELECT to_regclass('public.users')"
$schemaFile = Join-Path $SchemaDir "schema.sql"
if ((-not $existingUsersTable -or $existingUsersTable.Trim() -eq "") -and (Test-Path $schemaFile)) {
  & $psql -U postgres -h 127.0.0.1 -d $DbName -f $schemaFile
} else {
  Write-Output "Existing schema detected in $DbName - preserving existing data."
}

$migDir = Join-Path $SchemaDir "migrations"
if (Test-Path $migDir) {
  Get-ChildItem -Path $migDir -Filter "*.sql" | Sort-Object Name | ForEach-Object {
    & $psql -U postgres -h 127.0.0.1 -d $DbName -f $_.FullName
  }
}

# 4. Update .env: write LOCAL_DATABASE_URL and reuse existing online DATABASE_URL as NEON_DATABASE_URL
$localUrl = "postgres://postgres:$PgPassword@127.0.0.1:5432/$DbName"

if (Test-Path $EnvFilePath) {
  $lines = Get-Content -Path $EnvFilePath -Encoding UTF8
  $existingCloudUrl = ""
  $hasLocal = $false
  $hasNeon = $false
  $hasDbMode = $false

  foreach ($line in $lines) {
    if ($line -match '^\s*DATABASE_URL\s*=\s*(.+)$') {
      $existingCloudUrl = $Matches[1].Trim().Trim('"').Trim("'")
    }
    if ($line -match '^\s*LOCAL_DATABASE_URL\s*=') { $hasLocal = $true }
    if ($line -match '^\s*NEON_DATABASE_URL\s*=') { $hasNeon = $true }
    if ($line -match '^\s*DB_MODE\s*=') { $hasDbMode = $true }
  }

  $updatedLines = @()
  foreach ($line in $lines) {
    if ($line -match '^\s*LOCAL_DATABASE_URL\s*=') {
      $updatedLines += "LOCAL_DATABASE_URL=$localUrl"
    } elseif ($line -match '^\s*DB_MODE\s*=') {
      $updatedLines += "DB_MODE=local"
    } else {
      $updatedLines += $line
    }
  }

  if (-not $hasDbMode) { $updatedLines += "DB_MODE=local" }
  if (-not $hasLocal) { $updatedLines += "LOCAL_DATABASE_URL=$localUrl" }
  if (-not $hasNeon -and $existingCloudUrl) {
    $updatedLines += "NEON_DATABASE_URL=$existingCloudUrl"
  }

  Set-Content -Path $EnvFilePath -Value $updatedLines -Encoding UTF8
  Write-Output "Updated $EnvFilePath with LOCAL_DATABASE_URL and preserved existing online DATABASE_URL."
} else {
  Write-Warning "Env file not found at $EnvFilePath. Add LOCAL_DATABASE_URL=$localUrl manually."
}

Write-Output "PostgreSQL prerequisites initialized for $DbName."
