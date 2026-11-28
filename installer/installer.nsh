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

  Page custom PasswordPageCreate PasswordPageLeave

  Function PasswordPageCreate
    IfSilent 0 +2
      Abort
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
!macroend
