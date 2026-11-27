param(
  [string]$NewVersion = "",
  [string]$Mode = ""
)

$ErrorActionPreference = "Stop"
$RootDir = Split-Path -Parent $PSScriptRoot
Set-Location $RootDir

# 1. Read package.json
$PkgJsonPath = Join-Path $RootDir "package.json"
$pkg = Get-Content $PkgJsonPath -Raw | ConvertFrom-Json
$currentVer = $pkg.version

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "   ZIVOXTECH POS - AUTO-UPDATER & RELEASE BUILDER         " -ForegroundColor Yellow
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "Current Installed Version: v$currentVer" -ForegroundColor White

# Parse SemVer
$parts = $currentVer.Split('.')
$major = [int]$parts[0]
$minor = [int]$parts[1]
$patch = if ($parts.Length -gt 2) { [int]$parts[2] } else { 0 }

$defaultNextPatch = "$major.$minor.$($patch + 1)"
$defaultNextMinor = "$major.$($minor + 1).0"
$defaultNextMajor = "$($major + 1).0.0"

if (-not $NewVersion) {
  Write-Host ""
  Write-Host "Select the new version to release:" -ForegroundColor Green
  Write-Host "  [1] Small Change / Patch : v$($defaultNextPatch)  (Default - press Enter)" -ForegroundColor White
  Write-Host "  [2] Feature Update       : v$($defaultNextMinor)" -ForegroundColor White
  Write-Host "  [3] Major Version        : v$($defaultNextMajor)" -ForegroundColor White
  Write-Host "  [4] Custom Version" -ForegroundColor White
  Write-Host ""
  $choice = Read-Host "Enter choice (1/2/3/4) [Default: 1 (v$($defaultNextPatch))]"
  
  if ($choice -eq "2") {
    $targetVer = $defaultNextMinor
  } elseif ($choice -eq "3") {
    $targetVer = $defaultNextMajor
  } elseif ($choice -eq "4") {
    $targetVer = Read-Host "Type custom version (e.g. 1.0.2)"
  } else {
    $targetVer = $defaultNextPatch
  }
} else {
  $targetVer = $NewVersion
}

if ($targetVer -notmatch '^\d+\.\d+\.\d+$') {
  Write-Warning "Version '$targetVer' is custom format. Standard format is X.Y.Z (e.g. 1.0.1)."
}

# Update package.json
$pkg.version = $targetVer
$newJson = $pkg | ConvertTo-Json -Depth 10
Set-Content -Path $PkgJsonPath -Value $newJson -Encoding UTF8
Write-Host "[✓] package.json version updated to v$($targetVer)" -ForegroundColor Green

# Choose publish mode
if (-not $Mode) {
  Write-Host ""
  Write-Host "Choose how to publish v$($targetVer):" -ForegroundColor Cyan
  Write-Host "  [1] GitHub Cloud Auto-Build (Recommended)" -ForegroundColor White
  Write-Host "      -> Git commits, tags v$targetVer, and pushes to GitHub."
  Write-Host "      -> GitHub Actions builds installer & publishes release automatically in cloud!"
  Write-Host "  [2] Local Build & Direct Upload to GitHub" -ForegroundColor White
  Write-Host "      -> Builds setup on this PC and uploads via electron-builder (requires GH_TOKEN)."
  Write-Host "  [3] Local Build Only (No Upload)" -ForegroundColor White
  Write-Host "      -> Builds installer in dist-electron folder for offline testing."
  Write-Host ""
  $pubChoice = Read-Host "Enter choice (1/2/3) [Default: 1]"
  if ($pubChoice -eq "2") {
    $selectedMode = "local-publish"
  } elseif ($pubChoice -eq "3") {
    $selectedMode = "local-build"
  } else {
    $selectedMode = "cloud"
  }
} else {
  $selectedMode = $Mode
}

# Auto-load local PFX signing certificate via env vars if available
$defaultPfx = Join-Path $RootDir "certs\ZivoxtechPOS.pfx"
if (-not $env:CSC_LINK -and (Test-Path $defaultPfx)) {
  $env:CSC_LINK = $defaultPfx
  if (-not $env:CSC_KEY_PASSWORD) {
    $env:CSC_KEY_PASSWORD = "Zivoxtech@2026"
  }
  Write-Host "[✓] Using code-signing certificate: $env:CSC_LINK" -ForegroundColor Cyan
}

# Step 1: Always build React client first
Write-Host ""
Write-Host "[1/3] Building React client for v$targetVer..." -ForegroundColor Yellow
npm run build:client
if ($LASTEXITCODE -ne 0) { throw "React client build failed." }
Write-Host "[✓] Client build completed successfully." -ForegroundColor Green

if ($selectedMode -eq "cloud") {
  Write-Host ""
  Write-Host "[2/3] Preparing Git Commit & Release Tag v$targetVer..." -ForegroundColor Yellow
  git add package.json client/ electron/ dev-app-update.yml scripts/ Publish-New-Update.bat
  $commitMsg = "Release v$targetVer"
  git commit -m $commitMsg
  git tag -a "v$targetVer" -m "Release v$targetVer"
  
  Write-Host ""
  Write-Host "[3/3] Pushing to GitHub (origin main & tag v$targetVer)..." -ForegroundColor Yellow
  git push origin main
  git push origin "v$targetVer"
  
  Write-Host ""
  Write-Host "==========================================================" -ForegroundColor Green
  Write-Host "   SUCCESS! Tag v$targetVer pushed to GitHub!             " -ForegroundColor Green
  Write-Host "==========================================================" -ForegroundColor Green
  Write-Host "GitHub Actions is now automatically building your Windows installer." -ForegroundColor Cyan
  Write-Host "Track build progress at:" -ForegroundColor White
  Write-Host "https://github.com/uzair-106/Saucy-bite-pos/actions" -ForegroundColor Yellow
  Write-Host ""
  Write-Host "Once finished (takes ~3-4 mins), open POS and click:" -ForegroundColor White
  Write-Host "  'Check for Updates' -> It will automatically download v$targetVer!" -ForegroundColor Green
} elseif ($selectedMode -eq "local-publish") {
  Write-Host ""
  Write-Host "[2/3] Checking GH_TOKEN for GitHub upload..." -ForegroundColor Yellow
  if (-not $env:GH_TOKEN) {
    $serverEnv = Join-Path $RootDir "server\.env"
    if (Test-Path $serverEnv) {
      $match = Select-String -Path $serverEnv -Pattern "GH_TOKEN=(.+)"
      if ($match) { $env:GH_TOKEN = $match.Matches[0].Groups[1].Value.Trim() }
    }
  }
  if (-not $env:GH_TOKEN) {
    $tokenInput = Read-Host "Please enter your GitHub Personal Access Token (GH_TOKEN)"
    if ($tokenInput) { $env:GH_TOKEN = $tokenInput.Trim() }
    else { throw "GH_TOKEN is required to upload directly to GitHub Releases." }
  }
  
  Write-Host ""
  Write-Host "[3/3] Building & Publishing installer to GitHub..." -ForegroundColor Yellow
  npx electron-builder --win --publish always
  if ($LASTEXITCODE -ne 0) { throw "electron-builder publish failed." }
  
  Write-Host ""
  Write-Host "==========================================================" -ForegroundColor Green
  Write-Host "   SUCCESS! v$targetVer published to GitHub Releases!     " -ForegroundColor Green
  Write-Host "==========================================================" -ForegroundColor Green
} else {
  Write-Host ""
  Write-Host "[2/3] Building Windows Installer locally (dist-electron)..." -ForegroundColor Yellow
  npx electron-builder --win
  if ($LASTEXITCODE -ne 0) { throw "electron-builder build failed." }
  
  Write-Host ""
  Write-Host "==========================================================" -ForegroundColor Green
  Write-Host "   SUCCESS! v$targetVer built in dist-electron!           " -ForegroundColor Green
  Write-Host "==========================================================" -ForegroundColor Green
  Write-Host "Files generated:" -ForegroundColor White
  Get-ChildItem -Path (Join-Path $RootDir "dist-electron") -Filter "*$targetVer*" | Select-Object Name, Length
}
