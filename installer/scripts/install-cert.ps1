<#
.SYNOPSIS
  Generates a self-signed Code Signing certificate for Zivoxtech POS and installs it
  into the Local Machine Trusted Root Certification Authorities store via certutil.
#>
param(
  [string]$SubjectName = "CN=Zivoxtech POS",
  [string]$FriendlyName = "Zivoxtech POS Trusted Certificate",
  [int]$ValidYears = 10
)

$ErrorActionPreference = "Stop"

# Verify Administrator privileges (required for Cert:\LocalMachine\My and certutil -addstore Root)
$currentPrincipal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $currentPrincipal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Write-Error "Administrator privileges are required to install a Local Machine certificate."
  exit 1
}

Write-Host "Checking for existing certificate ($SubjectName)..." -ForegroundColor Cyan

# Check if an unexpired certificate with this subject already exists in LocalMachine\My
$existingCert = Get-ChildItem -Path "Cert:\LocalMachine\My" -ErrorAction SilentlyContinue |
  Where-Object { $_.Subject -eq $SubjectName -and $_.NotAfter -gt (Get-Date).AddDays(30) } |
  Sort-Object NotAfter -Descending |
  Select-Object -First 1

if ($existingCert) {
  Write-Host "Found existing valid certificate (Thumbprint: $($existingCert.Thumbprint))." -ForegroundColor Green
  $cert = $existingCert
} else {
  Write-Host "Creating new self-signed certificate ($SubjectName)..." -ForegroundColor Yellow
  $cert = New-SelfSignedCertificate `
    -Subject $SubjectName `
    -FriendlyName $FriendlyName `
    -Type CodeSigningCert `
    -CertStoreLocation "Cert:\LocalMachine\My" `
    -NotAfter (Get-Date).AddYears($ValidYears)
  Write-Host "Created certificate (Thumbprint: $($cert.Thumbprint))." -ForegroundColor Green
}

# Export public certificate (.cer) to temp and install into LocalMachine Trusted Root CA store
$cerPath = Join-Path $env:TEMP "ZivoxtechPOS-TrustedRoot.cer"
try {
  Export-Certificate -Cert $cert -FilePath $cerPath -Type CERT -Force | Out-Null

  Write-Host "Installing certificate into Local Machine Trusted Root Certification Authorities..." -ForegroundColor Yellow
  & certutil.exe -addstore -f "Root" $cerPath
  if ($LASTEXITCODE -ne 0) {
    throw "certutil -addstore failed with exit code $LASTEXITCODE"
  }

  Write-Host "Certificate successfully installed in Trusted Root Certification Authorities." -ForegroundColor Green
} finally {
  if (Test-Path $cerPath) {
    Remove-Item -Path $cerPath -Force -ErrorAction SilentlyContinue
  }
}
