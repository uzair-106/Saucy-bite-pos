param(
  [switch]$SkipBuild
)

$ErrorActionPreference = "Stop"
$RootDir = Split-Path -Parent $PSScriptRoot
$ReleaseRoot = Join-Path $RootDir "release"
$BundleName = "POS-ERP-Offline-Bundle"
$BundleDir = Join-Path $ReleaseRoot $BundleName
$ZipPath = Join-Path $ReleaseRoot "$BundleName.zip"

Write-Host "=== Building $BundleName ===" -ForegroundColor Cyan

# 1. Build React client & Electron unpacked directory
if (-not $SkipBuild) {
  Write-Host "[1/5] Building React client..." -ForegroundColor Yellow
  Push-Location $RootDir
  try {
    & npm run build:client
    if ($LASTEXITCODE -ne 0) { throw "Client build failed." }

    Write-Host "[2/5] Packaging Electron app (win-unpacked)..." -ForegroundColor Yellow
    & npx electron-builder --win --dir
    if ($LASTEXITCODE -ne 0) { throw "electron-builder --win --dir failed." }
  } finally {
    Pop-Location
  }
}

$UnpackedDir = Join-Path $RootDir "dist-electron\win-unpacked"
$ExeName = if (Test-Path (Join-Path $UnpackedDir "Zivoxtech POS.exe")) { "Zivoxtech POS.exe" } else { "Saucy Bite POS.exe" }
if (-not (Test-Path (Join-Path $UnpackedDir $ExeName))) {
  throw "Unpacked app not found at $UnpackedDir. Run without -SkipBuild first."
}

# 2. Prepare clean bundle folder structure
Write-Host "[3/5] Assembling single-folder bundle structure..." -ForegroundColor Yellow
if (Test-Path $BundleDir) { Remove-Item -Recurse -Force $BundleDir }
if (Test-Path $ZipPath) { Remove-Item -Force $ZipPath }

$PrereqDir = Join-Path $BundleDir "prerequisites"
$DbInitDir = Join-Path $PrereqDir "db-init"
$AppFilesDir = Join-Path $BundleDir "app-files"
$ConfigDir = Join-Path $BundleDir "configuration"

New-Item -ItemType Directory -Path $PrereqDir, $DbInitDir, $AppFilesDir, $ConfigDir -Force | Out-Null

# 3. Populate /prerequisites
Copy-Item -Path (Join-Path $RootDir "installer\scripts\install-cert.ps1") -Destination (Join-Path $PrereqDir "install-cert.ps1") -Force
Copy-Item -Path (Join-Path $RootDir "installer\scripts\setup-postgres.ps1") -Destination (Join-Path $PrereqDir "setup-postgres.ps1") -Force

$SchemaSql = Join-Path $RootDir "server\schema.sql"
if (Test-Path $SchemaSql) {
  Copy-Item -Path $SchemaSql -Destination (Join-Path $DbInitDir "schema.sql") -Force
}
$MigrationsDir = Join-Path $RootDir "server\migrations"
if (Test-Path $MigrationsDir) {
  Copy-Item -Path $MigrationsDir -Destination (Join-Path $DbInitDir "migrations") -Recurse -Force
}

# Include offline PostgreSQL installer if placed in installer/ or Desktop softwere/prereq-files
$PgInstallerCandidates = @(
  (Join-Path $RootDir "installer\postgresql-16-windows-x64.exe"),
  (Join-Path $RootDir "Desktop softwere\prereq-files\postgresql-16-windows-x64.exe")
)
foreach ($cand in $PgInstallerCandidates) {
  if (Test-Path $cand) {
    Copy-Item -Path $cand -Destination (Join-Path $PrereqDir "postgresql-16-windows-x64.exe") -Force
    break
  }
}

# 4. Populate /app-files
Copy-Item -Path (Join-Path $UnpackedDir "*") -Destination $AppFilesDir -Recurse -Force

# Ensure server/node_modules is present inside app.asar.unpacked/server (electron-builder omits subproject node_modules)
$ServerNodeModulesSrc = Join-Path $RootDir "server\node_modules"
$ServerNodeModulesDst = Join-Path $AppFilesDir "resources\app.asar.unpacked\server\node_modules"
if ((Test-Path $ServerNodeModulesSrc) -and -not (Test-Path (Join-Path $ServerNodeModulesDst "dotenv"))) {
  Write-Host "    Copying server/node_modules into packaged app..." -ForegroundColor Yellow
  Copy-Item -Path $ServerNodeModulesSrc -Destination $ServerNodeModulesDst -Recurse -Force
}

# Ensure app-update.yml exists for electron-updater GitHub Releases
$AppUpdateYml = Join-Path $AppFilesDir "resources\app-update.yml"
Set-Content -Path $AppUpdateYml -Value "provider: github`nowner: uzair-106`nrepo: Saucy-bite-pos`nreleaseType: release`nupdaterCacheDirName: pizza-shop-root-updater" -Encoding UTF8

# Ensure elevate.exe exists in resources if cached locally by electron-builder
$ElevateCandidates = @(
  (Join-Path $env:LOCALAPPDATA "electron-builder\Cache\nsis\nsis-3.0.4.1\elevate.exe"),
  (Join-Path $env:LOCALAPPDATA "electron-builder\Cache\nsis\nsis-resources-3.4.1\elevate.exe"),
  (Join-Path $RootDir "node_modules\app-builder-bin\win\x64\elevate.exe")
)
foreach ($el in $ElevateCandidates) {
  if (Test-Path $el) {
    Copy-Item -Path $el -Destination (Join-Path $AppFilesDir "resources\elevate.exe") -Force
    break
  }
}

# 5. Populate /configuration (.env seed + template + manual helper)
$EnvTemplate = @"
# Saucy Bite POS & ERP - Desktop Configuration
PORT=5000
ELECTRON_DESKTOP=true
DB_MODE=local

# Local PostgreSQL (auto-configured by install-pos.bat)
LOCAL_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5432/saucy_bite

# Cloud Sync Target (Neon / Online PostgreSQL - reused from existing .env)
NEON_DATABASE_URL=
DATABASE_URL=
"@
Set-Content -Path (Join-Path $ConfigDir ".env.template") -Value $EnvTemplate -Encoding UTF8

$ServerEnv = Join-Path $RootDir "server\.env"
if (Test-Path $ServerEnv) {
  Copy-Item -Path $ServerEnv -Destination (Join-Path $ConfigDir ".env") -Force
} else {
  Copy-Item -Path (Join-Path $ConfigDir ".env.template") -Destination (Join-Path $ConfigDir ".env") -Force
}

$ConfigureEnvPs1 = @'
param(
  [string]$LocalUrl = "",
  [string]$NeonUrl = "",
  [string]$TargetEnv = "C:\Program Files\Zivoxtech POS\resources\app.asar.unpacked\server\.env"
)

if (-not (Test-Path $TargetEnv)) {
  Write-Error "Target .env not found at: $TargetEnv"
  exit 1
}

$lines = Get-Content -Path $TargetEnv -Encoding UTF8
$updated = @()
$seenLocal = $false
$seenNeon = $false

foreach ($line in $lines) {
  if ($LocalUrl -and $line -match '^\s*LOCAL_DATABASE_URL\s*=') {
    $updated += "LOCAL_DATABASE_URL=$LocalUrl"
    $seenLocal = $true
  } elseif ($NeonUrl -and $line -match '^\s*NEON_DATABASE_URL\s*=') {
    $updated += "NEON_DATABASE_URL=$NeonUrl"
    $seenNeon = $true
  } else {
    $updated += $line
  }
}

if ($LocalUrl -and -not $seenLocal) { $updated += "LOCAL_DATABASE_URL=$LocalUrl" }
if ($NeonUrl -and -not $seenNeon) { $updated += "NEON_DATABASE_URL=$NeonUrl" }

Set-Content -Path $TargetEnv -Value $updated -Encoding UTF8
Write-Host "Updated $TargetEnv successfully." -ForegroundColor Green
'@
Set-Content -Path (Join-Path $ConfigDir "configure-env.ps1") -Value $ConfigureEnvPs1 -Encoding UTF8

# 6. Create entry launcher script: install-pos.bat
$InstallBat = @'
@echo off
setlocal EnableDelayedExpansion
title Zivoxtech POS ^& ERP - Offline Installer

:: Check Administrator privileges and auto-elevate if needed
net session >nul 2>&1
if %errorlevel% neq 0 (
    echo Requesting Administrator privileges...
    powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    exit /b
)

set "BUNDLE_DIR=%~dp0"
if "%BUNDLE_DIR:~-1%"=="\" set "BUNDLE_DIR=%BUNDLE_DIR:~0,-1%"
set "PREREQ_DIR=%BUNDLE_DIR%\prerequisites"
set "APP_FILES=%BUNDLE_DIR%\app-files"
set "CONFIG_DIR=%BUNDLE_DIR%\configuration"
set "TARGET_DIR=%ProgramFiles%\Zivoxtech POS"
set "TARGET_SERVER_DIR=%TARGET_DIR%\resources\app.asar.unpacked\server"
set "TARGET_ENV=%TARGET_SERVER_DIR%\.env"

echo ========================================================
echo   Zivoxtech POS ^& ERP - Step-by-Step Setup
echo ========================================================
echo.

:: Step 0: Generate and install trusted self-signed certificate FIRST before any other steps
echo [0/4] Generating and installing trusted certificate...
powershell -NoProfile -ExecutionPolicy Bypass -File "%PREREQ_DIR%\install-cert.ps1"
if %errorlevel% neq 0 (
    echo ERROR: Certificate generation/installation failed. Please run as Administrator.
    pause
    exit /b 1
)
echo.

:: Step 1: Check/Install Local PostgreSQL
echo [1/4] Checking Local PostgreSQL installation...
set "PG_BIN="
for %%V in (17 16 15 14) do (
    if exist "%ProgramFiles%\PostgreSQL\%%V\bin\psql.exe" (
        set "PG_BIN=%ProgramFiles%\PostgreSQL\%%V\bin"
        goto :pg_found
    )
)

:pg_not_found
echo Local PostgreSQL not found.

:: Ensure Visual C++ 2015-2022 x64 Redistributable is installed (prevents getlocales.exe error)
if not exist "%SystemRoot%\System32\vcruntime140_1.dll" (
    echo Installing Microsoft Visual C++ Redistributable x64...
    powershell -NoProfile -Command "Invoke-WebRequest -Uri 'https://aka.ms/vs/17/release/vc_redist.x64.exe' -OutFile '%TEMP%\vc_redist.x64.exe'"
    if exist "%TEMP%\vc_redist.x64.exe" (
        start /wait "" "%TEMP%\vc_redist.x64.exe" /install /quiet /norestart
    )
)

if exist "%PREREQ_DIR%\postgresql-16-windows-x64.exe" (
    echo Installing PostgreSQL 16 from local bundle...
    start /wait "" "%PREREQ_DIR%\postgresql-16-windows-x64.exe" --mode unattended --unattendedmodeui minimal --superpassword postgres --servicename postgresql-x64-16 --serverport 5432 --disable-components stackbuilder
) else (
    echo Downloading official PostgreSQL 16 installer...
    powershell -NoProfile -Command "Invoke-WebRequest -Uri 'https://get.enterprisedb.com/postgresql/postgresql-16.6-1-windows-x64.exe' -OutFile '%TEMP%\pg16-setup.exe'"
    if exist "%TEMP%\pg16-setup.exe" (
        echo Installing PostgreSQL 16... please wait...
        start /wait "" "%TEMP%\pg16-setup.exe" --mode unattended --unattendedmodeui minimal --superpassword postgres --servicename postgresql-x64-16 --serverport 5432 --disable-components stackbuilder
    )
)

:: Fallback to official PostgreSQL 16 ZIP binaries if GUI installer failed (e.g. getlocales.exe error)
if not exist "%ProgramFiles%\PostgreSQL\16\bin\psql.exe" (
    echo Installer did not complete; switching to PostgreSQL 16 portable binaries setup...
    powershell -NoProfile -ExecutionPolicy Bypass -Command "$zip='%TEMP%\pg16-bin.zip'; Invoke-WebRequest -Uri 'https://get.enterprisedb.com/postgresql/postgresql-16.6-1-windows-x64-binaries.zip' -OutFile $zip; Expand-Archive -Path $zip -DestinationPath '%TEMP%\pg16-extract' -Force; if (!(Test-Path '%ProgramFiles%\PostgreSQL\16')) { New-Item -ItemType Directory -Path '%ProgramFiles%\PostgreSQL\16' -Force | Out-Null }; Copy-Item '%TEMP%\pg16-extract\pgsql\*' '%ProgramFiles%\PostgreSQL\16\' -Recurse -Force"
    if exist "%ProgramFiles%\PostgreSQL\16\bin\initdb.exe" (
        echo postgres>"%TEMP%\pgpass.txt"
        "%ProgramFiles%\PostgreSQL\16\bin\initdb.exe" -D "%ProgramFiles%\PostgreSQL\16\data" -U postgres --pwfile="%TEMP%\pgpass.txt" --encoding=UTF8 --locale=C --auth=scram-sha-256
        del /q "%TEMP%\pgpass.txt" >nul 2>&1
        "%ProgramFiles%\PostgreSQL\16\bin\pg_ctl.exe" register -N "postgresql-x64-16" -D "%ProgramFiles%\PostgreSQL\16\data" -S auto
        net start postgresql-x64-16
    )
)

if not exist "%ProgramFiles%\PostgreSQL\16\bin\psql.exe" (
    echo ERROR: PostgreSQL 16 installation failed. Please install PostgreSQL 16 manually and re-run install-pos.bat.
    pause
    exit /b 1
)
set "PG_BIN=%ProgramFiles%\PostgreSQL\16\bin"

:pg_found
echo Using PostgreSQL at: %PG_BIN%

:: Step 2: Install Zivoxtech POS app files
echo.
echo [2/4] Installing Zivoxtech POS to "%TARGET_DIR%"...
taskkill /F /IM "Zivoxtech POS.exe" /T >nul 2>&1
taskkill /F /IM "Saucy Bite POS.exe" /T >nul 2>&1
timeout /t 1 /nobreak >nul
if not exist "%TARGET_DIR%" mkdir "%TARGET_DIR%"
xcopy "%APP_FILES%\*" "%TARGET_DIR%\" /E /I /H /Y >nul
if %errorlevel% neq 0 (
    echo ERROR: Failed to copy application files.
    pause
    exit /b 1
)

:: Open Windows Firewall for Mobile Device Access (TCP 5000 + UDP 5353 mDNS)
netsh advfirewall firewall delete rule name="Zivoxtech POS Mobile LAN" >nul 2>&1
netsh advfirewall firewall add rule name="Zivoxtech POS Mobile LAN" dir=in action=allow protocol=TCP localport=5000 profile=any >nul 2>&1
netsh advfirewall firewall delete rule name="Zivoxtech POS mDNS" >nul 2>&1
netsh advfirewall firewall add rule name="Zivoxtech POS mDNS" dir=in action=allow protocol=UDP localport=5353 profile=any >nul 2>&1

:: Step 3: Seed .env (preserving existing cloud DATABASE_URL / NEON_DATABASE_URL)
echo.
echo [3/4] Configuring .env and initializing Local PostgreSQL database...
if not exist "%TARGET_ENV%" (
    if exist "%CONFIG_DIR%\.env" (
        copy /Y "%CONFIG_DIR%\.env" "%TARGET_ENV%" >nul
    ) else (
        copy /Y "%CONFIG_DIR%\.env.template" "%TARGET_ENV%" >nul
    )
)

powershell -NoProfile -ExecutionPolicy Bypass -File "%PREREQ_DIR%\setup-postgres.ps1" -PgBin "%PG_BIN%" -PgPassword "postgres" -DbName "saucy_bite" -SchemaDir "%PREREQ_DIR%\db-init" -EnvFilePath "%TARGET_ENV%"
if %errorlevel% neq 0 (
    echo WARNING: PostgreSQL setup reported an issue. Check output above.
)

:: Step 4: Create Desktop and Start Menu shortcuts
echo.
echo [4/4] Creating Desktop and Start Menu shortcuts...
powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Desktop')+'\Zivoxtech POS.lnk'); $s.TargetPath='%TARGET_DIR%\Zivoxtech POS.exe'; $s.WorkingDirectory='%TARGET_DIR%'; $s.Save()"
powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Programs')+'\Zivoxtech POS.lnk'); $s.TargetPath='%TARGET_DIR%\Zivoxtech POS.exe'; $s.WorkingDirectory='%TARGET_DIR%'; $s.Save()"

echo.
echo ========================================================
echo   Installation Complete!
echo   App Installed : %TARGET_DIR%\Zivoxtech POS.exe
echo   Config (.env) : %TARGET_ENV%
echo   Shortcut      : Desktop -^> Zivoxtech POS
echo ========================================================
echo.
echo Launching Zivoxtech POS...
start "" "%TARGET_DIR%\Zivoxtech POS.exe"
timeout /t 3 /nobreak >nul
'@
Set-Content -Path (Join-Path $BundleDir "install.bat") -Value $InstallBat -Encoding ASCII
Set-Content -Path (Join-Path $BundleDir "install-pos.bat") -Value $InstallBat -Encoding ASCII
$StandaloneCertBat = Join-Path $RootDir "install-certificate.bat"
if (Test-Path $StandaloneCertBat) {
  Copy-Item -Path $StandaloneCertBat -Destination (Join-Path $BundleDir "install-certificate.bat") -Force
}

# 7. Create README.txt
$ReadmeTxt = @'
================================================================
  ZIVOXTECH POS & ERP - OFFLINE DESKTOP INSTALLATION GUIDE
================================================================

FOLDER STRUCTURE:
  /prerequisites   -> Local PostgreSQL setup script & SQL schema/migrations
  /app-files       -> Built Electron + React + Express POS/ERP application
  /configuration   -> .env template, existing cloud DB wiring, & helper script
  install-pos.bat  -> Main step-by-step installer (run this first!)
  README.txt       -> This guide

STEP-BY-STEP INSTALLATION ON A TARGET WINDOWS PC:
  1. Extract (Unzip) POS-ERP-Offline-Bundle.zip to a folder (e.g. Desktop).
  2. Right-click "install-pos.bat" and choose "Run as administrator".
     - Installs/verifies Local PostgreSQL (port 5432, password: postgres).
     - Creates database "saucy_bite" and applies schema + migrations (preserves existing data).
     - Copies app files to "C:\Program Files\Zivoxtech POS".
     - Opens Windows Firewall TCP 5000 / UDP 5353 for Mobile LAN Access.
     - Writes LOCAL_DATABASE_URL into .env while preserving your existing
       online DATABASE_URL / NEON_DATABASE_URL as the cloud sync target.
     - Creates a "Zivoxtech POS" shortcut on the Desktop.
  3. Double-click "Zivoxtech POS" on your Desktop to launch the app.

MANUALLY EDITING LOCAL_DATABASE_URL:
  Option A (Inside App - Recommended):
    Open Zivoxtech POS -> Settings -> Developer tab.
    Update "Local PostgreSQL URL" or "Neon Cloud URL", test, and save.

  Option B (Directly in .env):
    Edit as Administrator:
      C:\Program Files\Zivoxtech POS\resources\app.asar.unpacked\server\.env
    Or run PowerShell as Administrator:
      .\configuration\configure-env.ps1 -LocalUrl "postgres://postgres:YOURPASS@127.0.0.1:5432/saucy_bite"

NOTE ON WINDOWS 11 SMART APP CONTROL:
  If Windows Smart App Control blocks "Zivoxtech POS.exe" because it is not
  yet signed with a commercial Authenticode Code Signing Certificate, either:
  - Sign the executable with a trusted Code Signing Certificate, OR
  - On a dedicated shop PC, review Windows Security -> App & browser control ->
    Smart App Control settings.
================================================================
'@
Set-Content -Path (Join-Path $BundleDir "README.txt") -Value $ReadmeTxt -Encoding UTF8

# 8. Compress into POS-ERP-Offline-Bundle.zip
Write-Host "[4/5] Compressing bundle to $ZipPath..." -ForegroundColor Yellow
if (Test-Path $ZipPath) { Remove-Item -Force $ZipPath }
$SevenZa = Join-Path $RootDir "node_modules\7zip-bin\win\x64\7za.exe"
if (Test-Path $SevenZa) {
  & $SevenZa a -tzip -bd -y -mx=5 $ZipPath $BundleDir
  if ($LASTEXITCODE -ne 0) { throw "7za.exe zip compression failed." }
} else {
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [System.IO.Compression.ZipFile]::CreateFromDirectory(
    $BundleDir,
    $ZipPath,
    [System.IO.Compression.CompressionLevel]::Fastest,
    $true
  )
}

Write-Host "[5/5] Done!" -ForegroundColor Green
Get-Item $ZipPath | Select-Object Name, Length, FullName
