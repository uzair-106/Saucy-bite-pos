; Installer 1: Saucy Bite POS Prerequisites Installer (Local PostgreSQL + DB Init)
; Run this FIRST before installing the main Saucy Bite POS Electron app.
; Note: Node.js and Electron are bundled inside the main app and are NOT installed separately.

#define PrereqAppName "Saucy Bite POS - Prerequisites"
#define PrereqVersion "1.0.0"

[Setup]
AppId={{4C2B1A0D-9E8F-4A12-B345-6789ABCDEF01}
AppName={#PrereqAppName}
AppVersion={#PrereqVersion}
AppPublisher=AzibOptic
DefaultDirName={commonpf}\SaucyBitePrereq
DisableProgramGroupPage=yes
OutputDir=..\Desktop softwere
OutputBaseFilename=SaucyBite-Prerequisites-Setup
Compression=lzma
SolidCompression=yes
PrivilegesRequired=admin

[Files]
; Place PostgreSQL 16 Windows x64 installer in installer\prereqs\ before compiling
Source: "prereqs\postgresql-16-windows-x64.exe"; DestDir: "{tmp}"; Flags: deleteafterinstall
Source: "scripts\setup-postgres.ps1"; DestDir: "{app}\scripts"; Flags: ignoreversion
Source: "..\server\schema.sql"; DestDir: "{app}\db-init"; Flags: ignoreversion
Source: "..\server\migrations\*.sql"; DestDir: "{app}\db-init\migrations"; Flags: ignoreversion

[Run]
; 1. Silent unattended Local PostgreSQL installation
Filename: "{tmp}\postgresql-16-windows-x64.exe"; \
  Parameters: "--mode unattended --unattendedmodeui minimal --superpassword postgres --servicename postgresql-x64-16 --serverport 5432"; \
  StatusMsg: "Installing Local PostgreSQL 16 Service..."; \
  Flags: waituntilterminated

; 2. Initialize saucy_bite database and schema
Filename: "powershell.exe"; \
  Parameters: "-ExecutionPolicy Bypass -NoProfile -File ""{app}\scripts\setup-postgres.ps1"" -SchemaDir ""{app}\db-init"""; \
  StatusMsg: "Initializing Saucy Bite Local Database..."; \
  Flags: runhidden waituntilterminated

[Registry]
; Mark prerequisites as installed for Installer 2
Root: HKLM; Subkey: "SOFTWARE\SaucyBitePOS"; ValueType: string; ValueName: "PrereqInstalled"; ValueData: "1"; Flags: uninsdeletevalue
