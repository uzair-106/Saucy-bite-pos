; NSIS Custom Installer Script for Saucy Bite POS & ERP
; 1. Requires Installer Password before proceeding
; 2. Enforces Single-Machine Lock on first installation

!include "nsDialogs.nsh"
!include "LogicLib.nsh"

; Change this installer password before building release
!define INSTALLER_PASSWORD "SaucyBite@2026"

!ifndef BUILD_UNINSTALLER
  Var Dialog
  Var PasswordInput
  Var EnteredPassword

  !macro customInit
    ; Allow Electron's quitAndInstall exit to release all file handles cleanly
    Sleep 1200

    ; Preserve server/.env from either legacy Saucy Bite POS or existing Zivoxtech POS install
    IfFileExists "$PROGRAMFILES64\Saucy Bite POS\resources\app.asar.unpacked\server\.env" 0 +2
      CopyFiles /SILENT "$PROGRAMFILES64\Saucy Bite POS\resources\app.asar.unpacked\server\.env" "$TEMP\saucybite-server.env.bak"
    IfFileExists "$INSTDIR\resources\app.asar.unpacked\server\.env" 0 +2
      CopyFiles /SILENT "$INSTDIR\resources\app.asar.unpacked\server\.env" "$TEMP\zivoxtech-server.env.bak"
  !macroend

  Page custom PasswordPageCreate PasswordPageLeave

  Function PasswordPageCreate
    ; Never prompt during silent updates (/S)
    IfSilent 0 +2
      Abort

    ; Skip password prompt if already authorized & locked on this machine (re-install / upgrade)
    ReadRegStr $0 HKLM "SOFTWARE\SaucyBitePOS" "MachineInstallLock"
    ${If} $0 != ""
      ReadRegStr $1 HKLM "SOFTWARE\Microsoft\Cryptography" "MachineGuid"
      ${If} $0 == $1
        Abort
      ${EndIf}
    ${EndIf}

    nsDialogs::Create 1018
    Pop $Dialog
    ${If} $Dialog == error
      Abort
    ${EndIf}

    ${NSD_CreateLabel} 0 10u 100% 14u "Enter Installer Authorization Password to install Zivoxtech POS:"
    Pop $0

    ${NSD_CreatePassword} 0 30u 60% 14u ""
    Pop $PasswordInput

    nsDialogs::Show
  FunctionEnd

  Function PasswordPageLeave
    ${NSD_GetText} $PasswordInput $EnteredPassword
    ${If} $EnteredPassword != "${INSTALLER_PASSWORD}"
      MessageBox MB_ICONSTOP|MB_OK "Invalid installer password. Installation aborted."
      Abort
    ${EndIf}

    ; Single-machine lock check: prevent repeat fresh installs once locked on a machine
    ReadRegStr $0 HKLM "SOFTWARE\SaucyBitePOS" "MachineInstallLock"
    ${If} $0 != ""
      ReadRegStr $1 HKLM "SOFTWARE\Microsoft\Cryptography" "MachineGuid"
      ${If} $0 != $1
        MessageBox MB_ICONSTOP|MB_OK "This installation package is locked to another machine."
        Abort
      ${EndIf}
    ${EndIf}
  FunctionEnd
!endif

!macro customInstall
  ; Bind installation to this machine's Windows MachineGuid
  ReadRegStr $1 HKLM "SOFTWARE\Microsoft\Cryptography" "MachineGuid"
  WriteRegStr HKLM "SOFTWARE\SaucyBitePOS" "MachineInstallLock" "$1"

  ; Restore preserved server/.env if not already present in $INSTDIR
  IfFileExists "$INSTDIR\resources\app.asar.unpacked\server\.env" +5 0
    IfFileExists "$TEMP\zivoxtech-server.env.bak" 0 +2
      CopyFiles /SILENT "$TEMP\zivoxtech-server.env.bak" "$INSTDIR\resources\app.asar.unpacked\server\.env"
    IfFileExists "$TEMP\saucybite-server.env.bak" 0 +2
      CopyFiles /SILENT "$TEMP\saucybite-server.env.bak" "$INSTDIR\resources\app.asar.unpacked\server\.env"
  Delete "$TEMP\zivoxtech-server.env.bak"
  Delete "$TEMP\saucybite-server.env.bak"

  ; Allow Mobile Device Access (LAN / Wi-Fi) through Windows Firewall on port 5000 & mDNS 5353
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="Zivoxtech POS Mobile LAN"'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="Zivoxtech POS Mobile LAN" dir=in action=allow protocol=TCP localport=5000 profile=any'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="Zivoxtech POS mDNS"'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="Zivoxtech POS mDNS" dir=in action=allow protocol=UDP localport=5353 profile=any'

  ; Ensure Start Menu & Desktop shortcuts point to the updated executable
  CreateShortCut "$DESKTOP\Zivoxtech POS.lnk" "$INSTDIR\Zivoxtech POS.exe"
  CreateShortCut "$SMPROGRAMS\Zivoxtech POS.lnk" "$INSTDIR\Zivoxtech POS.exe"

  ; Migrate legacy Saucy Bite POS installation so old shortcuts/exe never relaunch old version
  IfFileExists "$PROGRAMFILES64\Saucy Bite POS\Saucy Bite POS.exe" 0 +6
    ${If} "$INSTDIR" != "$PROGRAMFILES64\Saucy Bite POS"
      IfFileExists "$SMPROGRAMS\Saucy Bite POS.lnk" 0 +2
        CreateShortCut "$SMPROGRAMS\Saucy Bite POS.lnk" "$INSTDIR\Zivoxtech POS.exe"
      IfFileExists "$DESKTOP\Saucy Bite POS.lnk" 0 +2
        CreateShortCut "$DESKTOP\Saucy Bite POS.lnk" "$INSTDIR\Zivoxtech POS.exe"
      Delete "$PROGRAMFILES64\Saucy Bite POS\Saucy Bite POS.exe"
    ${EndIf}
!macroend
