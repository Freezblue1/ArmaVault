; Armory Codex installer hooks (Round D design §9).
;
; Uninstalling never deletes the library. Tauri's uninstaller offers "Delete the application data",
; which would remove %APPDATA%\com.armorycodex.desktop, where the library, its pictures and
; library-location.json live. Here that box only clears the web view's cache in %LOCALAPPDATA% and
; the installer's registry keys; the library is left for the owner to remove in Explorer.
; Clearing the flag before Tauri's own block runs means its "RmDir /r $APPDATA\..." never does.
!macro NSIS_HOOK_PREUNINSTALL
  ${If} $DeleteAppDataCheckboxState = 1
  ${AndIf} $UpdateMode <> 1
    DeleteRegKey SHCTX "${MANUPRODUCTKEY}"
    DeleteRegKey /ifempty SHCTX "${MANUKEY}"
    DeleteRegValue HKCU "${MANUPRODUCTKEY}" "Installer Language"
    DeleteRegKey /ifempty HKCU "${MANUPRODUCTKEY}"
    DeleteRegKey /ifempty HKCU "${MANUKEY}"
    SetShellVarContext current
    RmDir /r "$LOCALAPPDATA\${BUNDLEID}"
  ${EndIf}
  StrCpy $DeleteAppDataCheckboxState 0
!macroend
