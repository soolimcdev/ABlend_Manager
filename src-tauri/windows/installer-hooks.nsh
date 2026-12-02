; Show the header logo at the right, keeping its proportions on high-DPI
; screens instead of stretching it to the control (NSIS's default FitControl).
!define MUI_HEADERIMAGE_RIGHT
!define MUI_HEADERIMAGE_BITMAP_STRETCH AspectFitHeight

; The app keeps its settings and caches in %LOCALAPPDATA%\AwesomeBlenderManager
; (see cache.rs), not in the bundle-id folder Tauri removes. Clear it too when
; the user ticks "delete app data", so a reinstall starts with first-run setup.
!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $DeleteAppDataCheckboxState = 1
  ${AndIf} $UpdateMode <> 1
    RmDir /r "$LOCALAPPDATA\AwesomeBlenderManager"
  ${EndIf}
!macroend
