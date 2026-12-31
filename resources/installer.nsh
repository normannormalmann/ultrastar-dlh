; Songs of users who never chose a folder lie in $INSTDIR\songs (the app
; used to default to <working directory>\songs, and the shortcut starts it
; in $INSTDIR). Removing the old version deletes $INSTDIR with everything in
; it, so the folder is parked next to it first and put back afterwards. The
; app then asks the user to move it to a place of their own.

!macro customInit
  ${If} ${FileExists} "$INSTDIR\songs\*.*"
  ${AndIfNot} ${FileExists} "$INSTDIR\..\ultrastar-songs-keep\*.*"
    ClearErrors
    Rename "$INSTDIR\songs" "$INSTDIR\..\ultrastar-songs-keep"
    ${If} ${Errors}
      MessageBox MB_OK|MB_ICONSTOP "Your songs in $INSTDIR\songs could not be secured before the update (a file is in use). Please close UltraStar - Dirty Little Helper and every program that has a song open, then start the update again." /SD IDOK
      Quit
    ${EndIf}
  ${EndIf}
!macroend

!macro customInstall
  ${If} ${FileExists} "$INSTDIR\..\ultrastar-songs-keep\*.*"
  ${AndIfNot} ${FileExists} "$INSTDIR\songs\*.*"
    Rename "$INSTDIR\..\ultrastar-songs-keep" "$INSTDIR\songs"
  ${EndIf}
!macroend
