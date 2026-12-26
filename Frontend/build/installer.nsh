!macro customInit
  ; Runs before electron-builder invokes the previous uninstaller.
  IfFileExists "$INSTDIR\resources\backend-bin\.env" 0 axonEnvDone
  IfFileExists "$APPDATA\Axon POS\backend\.env" axonEnvDone
  CreateDirectory "$APPDATA\Axon POS\backend"
  System::Call 'kernel32::CopyFileW(w "$INSTDIR\resources\backend-bin\.env", w "$APPDATA\Axon POS\backend\.env", i 1) i .r0'
  StrCmp $0 0 0 axonEnvDone
  MessageBox MB_OK|MB_ICONSTOP "Could not preserve the Axon POS backend settings in $APPDATA\Axon POS\backend\.env." /SD IDOK
  SetErrorLevel 1
  Quit
  axonEnvDone:
!macroend

; Only a direct, interactive install can offer cleanup. Record the exact
; source and the independent copy made by electron-builder for the updater.
!macro customInstall
  ${ifNot} ${isUpdated}
  ${andIfNot} ${Silent}
    Push $0
    FileOpen $0 "$INSTDIR\resources\setup-origin.txt" w
    IfErrors axonNoOrigin
    FileWriteUTF16LE $0 "$EXEPATH$\n$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}"
    FileClose $0
    axonNoOrigin:
    Pop $0
  ${endIf}
!macroend
