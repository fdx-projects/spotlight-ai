; Removing the app also removes its entry in File Explorer's right-click menu.
; The app writes that entry itself when it starts (src/explorermenu.js).
!macro customUnInstall
  DeleteRegKey HKCU "Software\Classes\*\shell\SpotlightAI"
!macroend
