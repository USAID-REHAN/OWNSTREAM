!ifndef BUILD_UNINSTALLER
  !include "nsDialogs.nsh"

  ; Let the existing uninstaller clean up shortcuts. Only the install step needs an opt-in.
  !define DO_NOT_CREATE_DESKTOP_SHORTCUT
  !define MUI_FINISHPAGE_TITLE "Ownstream Host is ready"
  !define MUI_FINISHPAGE_TEXT "Open Ownstream Host to get a pairing code. Enter that code in Devices on the Ownstream website."

  Var DesktopShortcutCheckbox
  Var DesktopShortcutChoice

  !macro customInit
    StrCpy $DesktopShortcutChoice ${BST_UNCHECKED}
  !macroend

  !macro customWelcomePage
    !define MUI_WELCOMEPAGE_TITLE "Install Ownstream Host"
    !define MUI_WELCOMEPAGE_TEXT "Set up this Windows PC to run your local AI and stream your games.$\r$\n$\r$\nAfter setup, open Ownstream Host and pair this PC with your Ownstream account."
    !insertmacro skipPageIfUpdated
    !insertmacro MUI_PAGE_WELCOME
  !macroend

  !macro customPageAfterChangeDir
    Page custom DesktopOptionsPage DesktopOptionsLeave

    Function DesktopOptionsPage
      ${If} ${isUpdated}
        Abort
      ${EndIf}
      !insertmacro MUI_HEADER_TEXT "Desktop shortcut" "Choose how to open Ownstream Host after setup."
      nsDialogs::Create 1018
      Pop $0
      ${If} $0 == error
        Abort
      ${EndIf}
      ${NSD_CreateLabel} 0 0 100% 24u "Ownstream Host is available from the Windows Start menu."
      Pop $0
      ${NSD_CreateCheckbox} 0 30u 100% 14u "Create a desktop shortcut"
      Pop $DesktopShortcutCheckbox
      ${NSD_SetState} $DesktopShortcutCheckbox $DesktopShortcutChoice
      nsDialogs::Show
    FunctionEnd

    Function DesktopOptionsLeave
      ${NSD_GetState} $DesktopShortcutCheckbox $DesktopShortcutChoice
    FunctionEnd
  !macroend

  !macro customInstall
    ${If} $DesktopShortcutChoice == ${BST_CHECKED}
    ${AndIfNot} ${isNoDesktopShortcut}
      ClearErrors
      CreateShortCut "$newDesktopLink" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
      ${IfNot} ${Errors}
        WinShell::SetLnkAUMI "$newDesktopLink" "${APP_ID}"
      ${EndIf}
    ${EndIf}
  !macroend
!endif
