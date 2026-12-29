; Wachten tot de oude radio echt weg is. Op een drukke computer ruimt Windows afgesloten processen soms minuten later pas op,
; en het gewone installatieprogramma van electron-builder geeft het dan na een paar seconden stil op.
; Zolang er nog een Radio-proces is, laat Windows Radio.exe niet openen om te schrijven: daaraan is het te zien.
!include LogicLib.nsh
!macro customCheckAppRunning
  ${If} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    StrCpy $R1 0
    ${Do}
      ClearErrors
      FileOpen $R0 "$INSTDIR\${APP_EXECUTABLE_FILENAME}" a
      ${IfNot} ${Errors}
        FileClose $R0
        ${ExitDo}
      ${EndIf}
      ; Bij afsluiten van 1.8.4 of ouder start dit vanzelf op de achtergrond. Heeft iemand de radio dan alweer aan, laat hem met rust.
      ${If} ${isUpdated}
      ${AndIfNot} ${isForceRun}
      ${AndIf} $R1 >= 20
        Quit
      ${EndIf}
      ${If} $R1 == 3
      ${AndIf} ${isUpdated}
      ${AndIfNot} ${isForceRun}
        IntOp $R1 $R1 + 1
      ${EndIf}
      ${If} $R1 == 3
        nsExec::Exec '"$SYSDIR\cmd.exe" /C taskkill /F /IM "${APP_EXECUTABLE_FILENAME}" /FI "USERNAME eq %USERNAME%"'
        Pop $R0
      ${EndIf}
      ${If} $R1 >= 180
        MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Radio is nog niet helemaal afgesloten. Wacht even en probeer het opnieuw.$\r$\n$\r$\nRadio is still closing. Please wait a moment and try again." IDRETRY +2
        Quit
        StrCpy $R1 3
      ${EndIf}
      Sleep 1000
      IntOp $R1 $R1 + 1
    ${Loop}
  ${EndIf}
  ClearErrors
!macroend
