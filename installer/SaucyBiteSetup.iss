; Inno Setup Script Alternative for Saucy Bite POS & ERP
; Includes Installer Password & Single-Machine Lock

#define MyAppName "Saucy Bite POS"
#define MyAppVersion "1.0.0"
#define MyAppPublisher "AzibOptic"
#define MyAppExeName "Saucy Bite POS.exe"
#define InstallerPass "SaucyBite@2026"

[Setup]
AppId={{8F9E4C1A-2B3D-4E5F-9A1B-7C8D9E0F1A2B}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={autopf}\SaucyBitePOS
DefaultGroupName={#MyAppName}
OutputDir=..\Desktop softwere
OutputBaseFilename=SaucyBitePOS-Setup
Compression=lzma
SolidCompression=yes
Password={#InstallerPass}
PrivilegesRequired=admin

[Files]
Source: "..\dist-electron\win-unpacked\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"

[Code]
function InitializeSetup(): Boolean;
var
  PrereqFlag, ExistingLock, CurrentGuid: string;
begin
  Result := True;

  if not RegQueryStringValue(HKEY_LOCAL_MACHINE, 'SOFTWARE\SaucyBitePOS', 'PrereqInstalled', PrereqFlag) or (PrereqFlag <> '1') then
  begin
    MsgBox('Prerequisites (Local PostgreSQL) are not installed yet. Please run SaucyBite-Prerequisites-Setup.exe first.', mbError, MB_OK);
    Result := False;
    Exit;
  end;

  if RegQueryStringValue(HKEY_LOCAL_MACHINE, 'SOFTWARE\SaucyBitePOS', 'MachineInstallLock', ExistingLock) then
  begin
    if RegQueryStringValue(HKEY_LOCAL_MACHINE, 'SOFTWARE\Microsoft\Cryptography', 'MachineGuid', CurrentGuid) then
    begin
      if (ExistingLock <> '') and (ExistingLock <> CurrentGuid) then
      begin
        MsgBox('This installer is already bound to another machine.', mbError, MB_OK);
        Result := False;
      end;
    end;
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  CurrentGuid: string;
begin
  if CurStep = ssPostInstall then
  begin
    if RegQueryStringValue(HKEY_LOCAL_MACHINE, 'SOFTWARE\Microsoft\Cryptography', 'MachineGuid', CurrentGuid) then
    begin
      RegWriteStringValue(HKEY_LOCAL_MACHINE, 'SOFTWARE\SaucyBitePOS', 'MachineInstallLock', CurrentGuid);
    end;
  end;
end;
