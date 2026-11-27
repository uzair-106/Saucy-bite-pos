@echo off
setlocal
title Zivoxtech POS - Self-Signed Certificate Installer

:: Auto-elevate to Administrator (required for LocalMachine certificate stores)
net session >nul 2>&1
if %errorlevel% neq 0 (
    echo Requesting Administrator privileges...
    powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    exit /b
)

echo ==========================================================
echo   Zivoxtech POS - Trusted Certificate Setup
echo ==========================================================
echo.

set "CERT_OUT_DIR=%~dp0certs"
if not exist "%CERT_OUT_DIR%" mkdir "%CERT_OUT_DIR%" >nul 2>&1

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ErrorActionPreference = 'Stop';" ^
  "$subject = 'CN=Zivoxtech POS';" ^
  "$friendly = 'Zivoxtech POS Trusted Certificate';" ^
  "$pfxPath = if ($env:CSC_LINK) { $env:CSC_LINK } else { Join-Path '%CERT_OUT_DIR%' 'ZivoxtechPOS.pfx' };" ^
  "$pfxPass = if ($env:CSC_KEY_PASSWORD) { $env:CSC_KEY_PASSWORD } else { 'Zivoxtech@2026' };" ^
  "$cert = Get-ChildItem -Path 'Cert:\LocalMachine\My' -ErrorAction SilentlyContinue | Where-Object { $_.Subject -eq $subject -and $_.NotAfter -gt (Get-Date).AddDays(30) } | Sort-Object NotAfter -Descending | Select-Object -First 1;" ^
  "if ($cert) { Write-Host ('Found existing certificate: ' + $cert.Thumbprint) -ForegroundColor Green } else {" ^
  "  Write-Host 'Creating self-signed Code Signing certificate...' -ForegroundColor Yellow;" ^
  "  $cert = New-SelfSignedCertificate -Subject $subject -FriendlyName $friendly -Type CodeSigningCert -CertStoreLocation 'Cert:\LocalMachine\My' -NotAfter (Get-Date).AddYears(10);" ^
  "  Write-Host ('Created certificate: ' + $cert.Thumbprint) -ForegroundColor Green" ^
  "};" ^
  "$cerPath = Join-Path $env:TEMP 'ZivoxtechPOS-TrustedRoot.cer';" ^
  "try {" ^
  "  Export-Certificate -Cert $cert -FilePath $cerPath -Type CERT -Force | Out-Null;" ^
  "  Write-Host 'Installing certificate into Local Machine Trusted Root Certification Authorities...' -ForegroundColor Yellow;" ^
  "  & certutil.exe -addstore -f 'Root' $cerPath;" ^
  "  if ($LASTEXITCODE -ne 0) { throw ('certutil failed with exit code ' + $LASTEXITCODE) };" ^
  "  $pfxDir = Split-Path -Parent $pfxPath;" ^
  "  if (-not (Test-Path $pfxDir)) { New-Item -ItemType Directory -Path $pfxDir -Force | Out-Null };" ^
  "  $secPass = ConvertTo-SecureString -String $pfxPass -Force -AsPlainText;" ^
  "  Export-PfxCertificate -Cert $cert -FilePath $pfxPath -Password $secPass -Force | Out-Null;" ^
  "  Write-Host ('Exported PFX for Electron Builder signing: ' + $pfxPath) -ForegroundColor Green;" ^
  "  [Environment]::SetEnvironmentVariable('CSC_LINK', $pfxPath, 'User');" ^
  "  [Environment]::SetEnvironmentVariable('CSC_KEY_PASSWORD', $pfxPass, 'User');" ^
  "  Write-Host 'Saved CSC_LINK and CSC_KEY_PASSWORD user environment variables.' -ForegroundColor Cyan;" ^
  "} finally { if (Test-Path $cerPath) { Remove-Item -Path $cerPath -Force -ErrorAction SilentlyContinue } }"

if %errorlevel% neq 0 (
    echo.
    echo [ERROR] Certificate installation failed!
    pause
    exit /b 1
)

echo.
echo ==========================================================
echo   Certificate installed & Electron signing configured!
echo ==========================================================
pause
