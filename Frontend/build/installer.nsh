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
