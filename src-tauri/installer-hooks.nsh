; West update bridge & Geist UI. Only the known OWA product lineage is eligible.
!include LogicLib.nsh
!include FileFunc.nsh
!include "${__FILEDIR__}\installer-tools.nsh"
SetFont "Segoe UI" 9
!define MUI_BGCOLOR "FFFFFF"
!define MUI_TEXTCOLOR "18181B"
!define MUI_INSTALLCOLORS "27272A FFFFFF"
!define MUI_INSTFILESPAGE_COLORS "27272A FFFFFF"
!define MUI_HEADERIMAGE_RIGHT
!define MUI_WELCOMEPAGE_TITLE "Bienvenido a West"
!define MUI_WELCOMEPAGE_TITLE_3LINES
!define MUI_WELCOMEPAGE_TEXT "Versión ${VERSION} · Windows x64$\r$\n$\r$\nTu espacio de estudio con apuntes, tareas, planificador, música, Charvis y plugins modulares en una interfaz minimalista.$\r$\n$\r$\nTus notas, cursos y archivos previos se conservan automáticamente en su carpeta de datos.$\r$\n$\r$\nPulsa Continuar para empezar."
!define MUI_DIRECTORYPAGE_TEXT_TOP "Elige la carpeta de instalación. Tus apuntes, cursos y preferencias permanecen intactos en su ubicación habitual."
!define MUI_INSTFILESPAGE_HEADER_TEXT "Instalando West ${VERSION}"
!define MUI_INSTFILESPAGE_HEADER_SUBTEXT "Preparando archivos y verificando componentes..."
!define MUI_FINISHPAGE_TITLE "West ${VERSION} está listo"
!define MUI_FINISHPAGE_TITLE_3LINES
!define MUI_FINISHPAGE_TEXT "La instalación finalizó correctamente.$\r$\n$\r$\nTus notas, cursos, música y configuración permanecen intactos."
!define MUI_FINISHPAGE_RUN_TEXT "Abrir West"

!define /ifndef FR_PRIVATE 0x10
Var /GLOBAL WestFontsRegistered
Var /GLOBAL WestBodyFont
Var /GLOBAL WestMediumFont
Var /GLOBAL WestTitleFont
Var /GLOBAL WestHeaderTitleFont
Var /GLOBAL WestHeaderSubFont

!ifndef LEGACYUNINSTKEY
  !define LEGACYUNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\APHEKA"
!endif
!ifndef LEGACYPRODUCTKEY
  !define LEGACYPRODUCTKEY "Software\owa\APHEKA"
!endif

!define MUI_CUSTOMFUNCTION_GUIINIT WEST_GUIINIT
Var /GLOBAL AphekaHadPrevious
Var /GLOBAL AphekaPreviousName
Var /GLOBAL AphekaPreviousVersion

Function WEST_APPLY_CHILD_FONTS
  Exch $R0
  Push $R1
  System::Call 'user32::GetWindow(p $R0, i 5) p .R1'
  ${DoWhile} $R1 <> 0
    SendMessage $R1 ${WM_SETFONT} $WestBodyFont 1
    System::Call 'user32::GetWindow(p $R1, i 2) p .R1'
  ${Loop}
  Pop $R1
  Pop $R0
FunctionEnd

Function WEST_STYLE_PAGE
  Push $0
  FindWindow $0 "#32770" "" $HWNDPARENT
  ${If} $0 <> 0
    Push $0
    Call WEST_APPLY_CHILD_FONTS
  ${EndIf}
  GetDlgItem $0 $HWNDPARENT 1037
  ${If} $0 <> 0
    SendMessage $0 ${WM_SETFONT} $WestHeaderTitleFont 1
  ${EndIf}
  GetDlgItem $0 $HWNDPARENT 1038
  ${If} $0 <> 0
    SendMessage $0 ${WM_SETFONT} $WestHeaderSubFont 1
  ${EndIf}
  GetDlgItem $0 $HWNDPARENT 1
  ${If} $0 <> 0
    SendMessage $0 ${WM_SETFONT} $WestMediumFont 1
  ${EndIf}
  GetDlgItem $0 $HWNDPARENT 2
  ${If} $0 <> 0
    SendMessage $0 ${WM_SETFONT} $WestBodyFont 1
  ${EndIf}
  GetDlgItem $0 $HWNDPARENT 3
  ${If} $0 <> 0
    SendMessage $0 ${WM_SETFONT} $WestBodyFont 1
  ${EndIf}
  Pop $0
FunctionEnd

Function WEST_GUIINIT
  Push $0
  StrCpy $WestFontsRegistered "0"
  InitPluginsDir
  SetOutPath $PLUGINSDIR
  File "/oname=$PLUGINSDIR\Geist-Regular.ttf" "${__FILEDIR__}\installer-assets\fonts\Geist-Regular.ttf"
  File "/oname=$PLUGINSDIR\Geist-Medium.ttf" "${__FILEDIR__}\installer-assets\fonts\Geist-Medium.ttf"
  File "/oname=$PLUGINSDIR\Geist-SemiBold.ttf" "${__FILEDIR__}\installer-assets\fonts\Geist-SemiBold.ttf"
  SetOutPath $TEMP

  System::Call 'gdi32::AddFontResourceExW(w "$PLUGINSDIR\Geist-Regular.ttf", i ${FR_PRIVATE}, p 0) i .r0'
  ${If} $0 > 0
    StrCpy $WestFontsRegistered "1"
  ${EndIf}
  System::Call 'gdi32::AddFontResourceExW(w "$PLUGINSDIR\Geist-Medium.ttf", i ${FR_PRIVATE}, p 0) i .r0'
  System::Call 'gdi32::AddFontResourceExW(w "$PLUGINSDIR\Geist-SemiBold.ttf", i ${FR_PRIVATE}, p 0) i .r0'

  ${If} $WestFontsRegistered == "1"
    CreateFont $WestBodyFont "Geist" 9 400
    CreateFont $WestMediumFont "Geist Medium" 9 500
    CreateFont $WestTitleFont "Geist SemiBold" 15 600
    CreateFont $WestHeaderTitleFont "Geist SemiBold" 10 600
    CreateFont $WestHeaderSubFont "Geist" 8 400
  ${Else}
    CreateFont $WestBodyFont "Segoe UI" 9 400
    CreateFont $WestMediumFont "Segoe UI" 9 600
    CreateFont $WestTitleFont "Segoe UI Semibold" 15 600
    CreateFont $WestHeaderTitleFont "Segoe UI Semibold" 10 600
    CreateFont $WestHeaderSubFont "Segoe UI" 8 400
  ${EndIf}

  Push $HWNDPARENT
  Call WEST_APPLY_CHILD_FONTS
  GetDlgItem $0 $HWNDPARENT 1037
  ${If} $0 <> 0
    SendMessage $0 ${WM_SETFONT} $WestHeaderTitleFont 1
  ${EndIf}
  GetDlgItem $0 $HWNDPARENT 1038
  ${If} $0 <> 0
    SendMessage $0 ${WM_SETFONT} $WestHeaderSubFont 1
  ${EndIf}
  Pop $0

  Call APHEKA_CAPTURE_HISTORY
FunctionEnd

Function .onGUIEnd
  System::Call 'gdi32::DeleteObject(p $WestBodyFont)'
  System::Call 'gdi32::DeleteObject(p $WestMediumFont)'
  System::Call 'gdi32::DeleteObject(p $WestTitleFont)'
  System::Call 'gdi32::DeleteObject(p $WestHeaderTitleFont)'
  System::Call 'gdi32::DeleteObject(p $WestHeaderSubFont)'
  ${If} $WestFontsRegistered == "1"
    System::Call 'gdi32::RemoveFontResourceExW(w "$PLUGINSDIR\Geist-Regular.ttf", i ${FR_PRIVATE}, p 0)'
    System::Call 'gdi32::RemoveFontResourceExW(w "$PLUGINSDIR\Geist-Medium.ttf", i ${FR_PRIVATE}, p 0)'
    System::Call 'gdi32::RemoveFontResourceExW(w "$PLUGINSDIR\Geist-SemiBold.ttf", i ${FR_PRIVATE}, p 0)'
  ${EndIf}
FunctionEnd

; ---------------------------------------------------------------------------
; Lee una clave de desinstalación. Si pertenece a la familia OWA, deja:
;   $0 = DisplayName, $1 = Publisher, $2 = DisplayVersion, $3 = "1"
; ---------------------------------------------------------------------------
!macro APHEKA_READ_INSTALL_RECORD ROOT KEY
  ReadRegStr $0 ${ROOT} "Software\Microsoft\Windows\CurrentVersion\Uninstall\${KEY}" "DisplayName"
  ReadRegStr $1 ${ROOT} "Software\Microsoft\Windows\CurrentVersion\Uninstall\${KEY}" "Publisher"
  ReadRegStr $2 ${ROOT} "Software\Microsoft\Windows\CurrentVersion\Uninstall\${KEY}" "DisplayVersion"
  StrCpy $3 "0"
  ${If} $0 == "${KEY}"
    StrCpy $3 "1"
  ${ElseIf} $0 == "APHEKA"
    StrCpy $3 "1"
  ${ElseIf} $0 == "POHU"
    StrCpy $3 "1"
  ${ElseIf} $0 == "POUH"
    StrCpy $3 "1"
  ${ElseIf} $0 == "OWA Studio"
    StrCpy $3 "1"
  ${ElseIf} $0 == "OwA Project"
    StrCpy $3 "1"
  ${ElseIf} $0 == "OwA Project_Beta"
    StrCpy $3 "1"
  ${EndIf}
!macroend

; ---------------------------------------------------------------------------
; Captura el historial antes de que la página de mantenimiento de Tauri
; pueda eliminar el registro anterior.
; Usa solo if/else if anidados (NO goto, que es inválido en macros NSIS).
; ---------------------------------------------------------------------------
Function APHEKA_CAPTURE_HISTORY
  Push $0
  Push $1
  Push $2
  Push $3
  StrCpy $AphekaHadPrevious "false"
  StrCpy $AphekaPreviousName "West"
  StrCpy $AphekaPreviousVersion ""

  !insertmacro APHEKA_READ_INSTALL_RECORD HKCU "West"
  ${If} $3 == "1"
    ; Ya está West instalado: no hay previo que reemplazar.
    Pop $3
    Pop $2
    Pop $1
    Pop $0
    Return
  ${EndIf}

  !insertmacro APHEKA_READ_INSTALL_RECORD HKLM "West"
  ${If} $3 == "1"
    Pop $3
    Pop $2
    Pop $1
    Pop $0
    Return
  ${EndIf}

  !insertmacro APHEKA_READ_INSTALL_RECORD HKCU "APHEKA"
  ${If} $3 == "1"
    StrCpy $AphekaHadPrevious "true"
    StrCpy $AphekaPreviousName $0
    StrCpy $AphekaPreviousVersion $2
    Pop $3
    Pop $2
    Pop $1
    Pop $0
    Return
  ${EndIf}

  !insertmacro APHEKA_READ_INSTALL_RECORD HKLM "APHEKA"
  ${If} $3 == "1"
    StrCpy $AphekaHadPrevious "true"
    StrCpy $AphekaPreviousName $0
    StrCpy $AphekaPreviousVersion $2
    Pop $3
    Pop $2
    Pop $1
    Pop $0
    Return
  ${EndIf}

  !insertmacro APHEKA_READ_INSTALL_RECORD HKCU "POHU"
  ${If} $3 == "1"
    StrCpy $AphekaHadPrevious "true"
    StrCpy $AphekaPreviousName $0
    StrCpy $AphekaPreviousVersion $2
    Pop $3
    Pop $2
    Pop $1
    Pop $0
    Return
  ${EndIf}

  !insertmacro APHEKA_READ_INSTALL_RECORD HKLM "POHU"
  ${If} $3 == "1"
    StrCpy $AphekaHadPrevious "true"
    StrCpy $AphekaPreviousName $0
    StrCpy $AphekaPreviousVersion $2
    Pop $3
    Pop $2
    Pop $1
    Pop $0
    Return
  ${EndIf}

  !insertmacro APHEKA_READ_INSTALL_RECORD HKCU "POUH"
  ${If} $3 == "1"
    StrCpy $AphekaHadPrevious "true"
    StrCpy $AphekaPreviousName $0
    StrCpy $AphekaPreviousVersion $2
    Pop $3
    Pop $2
    Pop $1
    Pop $0
    Return
  ${EndIf}

  !insertmacro APHEKA_READ_INSTALL_RECORD HKLM "POUH"
  ${If} $3 == "1"
    StrCpy $AphekaHadPrevious "true"
    StrCpy $AphekaPreviousName $0
    StrCpy $AphekaPreviousVersion $2
    Pop $3
    Pop $2
    Pop $1
    Pop $0
    Return
  ${EndIf}

  !insertmacro APHEKA_READ_INSTALL_RECORD HKCU "OWA Studio"
  ${If} $3 == "1"
    StrCpy $AphekaHadPrevious "true"
    StrCpy $AphekaPreviousName $0
    StrCpy $AphekaPreviousVersion $2
    Pop $3
    Pop $2
    Pop $1
    Pop $0
    Return
  ${EndIf}

  !insertmacro APHEKA_READ_INSTALL_RECORD HKLM "OWA Studio"
  ${If} $3 == "1"
    StrCpy $AphekaHadPrevious "true"
    StrCpy $AphekaPreviousName $0
    StrCpy $AphekaPreviousVersion $2
    Pop $3
    Pop $2
    Pop $1
    Pop $0
    Return
  ${EndIf}

  !insertmacro APHEKA_READ_INSTALL_RECORD HKCU "OwA Project"
  ${If} $3 == "1"
    StrCpy $AphekaHadPrevious "true"
    StrCpy $AphekaPreviousName $0
    StrCpy $AphekaPreviousVersion $2
    Pop $3
    Pop $2
    Pop $1
    Pop $0
    Return
  ${EndIf}

  !insertmacro APHEKA_READ_INSTALL_RECORD HKLM "OwA Project"
  ${If} $3 == "1"
    StrCpy $AphekaHadPrevious "true"
    StrCpy $AphekaPreviousName $0
    StrCpy $AphekaPreviousVersion $2
    Pop $3
    Pop $2
    Pop $1
    Pop $0
    Return
  ${EndIf}

  !insertmacro APHEKA_READ_INSTALL_RECORD HKCU "OwA Project_Beta"
  ${If} $3 == "1"
    StrCpy $AphekaHadPrevious "true"
    StrCpy $AphekaPreviousName $0
    StrCpy $AphekaPreviousVersion $2
    Pop $3
    Pop $2
    Pop $1
    Pop $0
    Return
  ${EndIf}

  !insertmacro APHEKA_READ_INSTALL_RECORD HKLM "OwA Project_Beta"
  ${If} $3 == "1"
    StrCpy $AphekaHadPrevious "true"
    StrCpy $AphekaPreviousName $0
    StrCpy $AphekaPreviousVersion $2
    Pop $3
    Pop $2
    Pop $1
    Pop $0
    Return
  ${EndIf}

  Pop $3
  Pop $2
  Pop $1
  Pop $0
FunctionEnd

Function APHEKA_MIGRATE_INSTALLMODE
  ReadRegStr $0 HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\West" "AllUsers"
  ${If} $0 == ""
    ReadRegStr $0 HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\APHEKA" "AllUsers"
    ${If} $0 != ""
      WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\West" "AllUsers" "1"
    ${EndIf}
  ${EndIf}
  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\West" "CurrentUser"
  ${If} $0 == ""
    ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\APHEKA" "CurrentUser"
    ${If} $0 != ""
      WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\West" "CurrentUser" "1"
    ${EndIf}
  ${EndIf}
FunctionEnd

Function APHEKA_CONFIRM_REPLACE
  ; En actualizacion silenciosa (/S) o modo actualizacion (/UPDATE) no se
  ; pregunta nada: el aviso bloquearia la instalacion en segundo plano.
  ${IfNot} ${Silent}
  ${AndIf} $UpdateMode <> 1
  ${AndIf} $AphekaHadPrevious == "true"
    MessageBox MB_OKCANCEL|MB_ICONQUESTION "Se detectó una instalación previa de $AphekaPreviousName ($AphekaPreviousVersion).$\r$\n$\r$\nWest la reemplazará en este mismo equipo.$\r$\nTus notas, cursos, archivos y conversaciones se conservan en su carpeta de datos.$\r$\n$\r$\n¿Desea continuar con la instalación de West?" IDOK +2
    Abort
  ${EndIf}
FunctionEnd

!macro APHEKA_REMOVE_OWNED_SHORTCUT_IN_DIR NAME DIR SHORTCUT
  ${If} ${FileExists} "${DIR}\owa-studio.exe"
    !insertmacro IsShortcutTarget "${SHORTCUT}" "${DIR}\owa-studio.exe"
    Pop $0
    ${If} $0 = 1
      Delete "${SHORTCUT}"
    ${EndIf}
  ${EndIf}
  ${If} ${FileExists} "${DIR}\${NAME}.exe"
    !insertmacro IsShortcutTarget "${SHORTCUT}" "${DIR}\${NAME}.exe"
    Pop $0
    ${If} $0 = 1
      Delete "${SHORTCUT}"
    ${EndIf}
  ${EndIf}
  ${If} ${FileExists} "${DIR}\APHEKA.exe"
    !insertmacro IsShortcutTarget "${SHORTCUT}" "${DIR}\APHEKA.exe"
    Pop $0
    ${If} $0 = 1
      Delete "${SHORTCUT}"
    ${EndIf}
  ${EndIf}
  ${If} ${FileExists} "${DIR}\POHU.exe"
    !insertmacro IsShortcutTarget "${SHORTCUT}" "${DIR}\POHU.exe"
    Pop $0
    ${If} $0 = 1
      Delete "${SHORTCUT}"
    ${EndIf}
  ${EndIf}
  ${If} ${FileExists} "${DIR}\POUH.exe"
    !insertmacro IsShortcutTarget "${SHORTCUT}" "${DIR}\POUH.exe"
    Pop $0
    ${If} $0 = 1
      Delete "${SHORTCUT}"
    ${EndIf}
  ${EndIf}
!macroend

!macro APHEKA_REMOVE_LEGACY_LINKS NAME DIR
  !insertmacro APHEKA_REMOVE_OWNED_SHORTCUT_IN_DIR "${NAME}" "${DIR}" "$DESKTOP\${NAME}.lnk"
  !insertmacro APHEKA_REMOVE_OWNED_SHORTCUT_IN_DIR "${NAME}" "${DIR}" "$SMPROGRAMS\${NAME}.lnk"
  !insertmacro APHEKA_REMOVE_OWNED_SHORTCUT_IN_DIR "${NAME}" "${DIR}" "$SMPROGRAMS\${NAME}\${NAME}.lnk"
!macroend

!macro APHEKA_REMOVE_NSIS ROOT NAME
  ReadRegStr $0 ${ROOT} "Software\Microsoft\Windows\CurrentVersion\Uninstall\${NAME}" "DisplayName"
  ReadRegStr $1 ${ROOT} "Software\Microsoft\Windows\CurrentVersion\Uninstall\${NAME}" "Publisher"
  ${If} $0 == "${NAME}"
  ${AndIf} $1 != "Unrelated publisher"
    ${If} $1 == "owa"
    ${OrIf} $1 == "Gewodev"
    ${OrIf} $1 == "APHEKA"
    ${OrIf} $1 == "POHU"
    ${OrIf} $1 == "OWA Studio"
    ${OrIf} $1 == ""
      StrCpy $AphekaHadPrevious "true"
      StrCpy $AphekaPreviousName "${NAME}"
      ReadRegStr $AphekaPreviousVersion ${ROOT} "Software\Microsoft\Windows\CurrentVersion\Uninstall\${NAME}" "DisplayVersion"
      DetailPrint "Actualizando ${NAME}. Se conservarán los datos."

      ReadRegStr $2 ${ROOT} "Software\Microsoft\Windows\CurrentVersion\Uninstall\${NAME}" "InstallLocation"
      StrCpy $3 $2 1
      ${If} $3 == '$\"'
        StrCpy $4 $2 1 -1
        ${If} $4 == '$\"'
          StrCpy $2 $2 -1 1
        ${EndIf}
      ${EndIf}

      ReadRegStr $3 ${ROOT} "Software\Microsoft\Windows\CurrentVersion\Uninstall\${NAME}" "UninstallString"
      StrCpy $4 $3 1
      ${If} $4 == '$\"'
        StrCpy $4 $3 1 -1
        ${If} $4 == '$\"'
          StrCpy $3 $3 -1 1
        ${EndIf}
      ${EndIf}

      ${If} $2 == ""
        DeleteRegKey ${ROOT} "Software\Microsoft\Windows\CurrentVersion\Uninstall\${NAME}"
      ${Else}
        Push $R8
        Push $R9
        StrCpy $R8 $2
        StrCpy $R9 $3

        !insertmacro APHEKA_REMOVE_LEGACY_LINKS "${NAME}" "$R8"

        ${If} $R9 != ""
          ClearErrors
          ExecWait '$\"$R9$\" /S /UPDATE _?=$R8' $4
          ${If} ${Errors}
            DetailPrint "El desinstalador de ${NAME} no pudo ejecutarse."
          ${ElseIf} $4 != 0
            DetailPrint "El desinstalador de ${NAME} no pudo ejecutarse."
          ${EndIf}
          Delete "$R9"
        ${EndIf}

        Delete "$R8\uninstall.exe"
        Delete "$R8\owa-studio.exe"
        Delete "$R8\West.exe"
        Delete "$R8\APHEKA.exe"
        Delete "$R8\POHU.exe"
        Delete "$R8\POUH.exe"
        Delete "$R8\apheka-install.json"
        RMDir "$R8"

        Pop $R9
        Pop $R8
        DeleteRegKey ${ROOT} "Software\Microsoft\Windows\CurrentVersion\Uninstall\${NAME}"
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend

!macro APHEKA_REMOVE_MSI GUID NAME
  System::Call 'msi::MsiEnumRelatedProductsW(w "${GUID}", i 0, i 0, w .r0) i .r1'
  ${If} $1 = 0
    StrCpy $AphekaHadPrevious "true"
    StrCpy $AphekaPreviousName "${NAME}"
    DetailPrint "Sustituyendo ${NAME} (MSI). Se conservarán los datos."
    ExecWait '$\"$SYSDIR\msiexec.exe$\" /x $0 /qn /norestart' $4
    ${If} $4 != 0
    ${AndIf} $4 != 3010
      MessageBox MB_ICONSTOP "No se pudo sustituir ${NAME} (MSI). Cierra la versión anterior y vuelve a intentarlo."
      Abort
    ${EndIf}
  ${EndIf}
!macroend

!macro NSIS_HOOK_PREINSTALL
  ${If} $AphekaHadPrevious != "true"
    StrCpy $AphekaHadPrevious "false"
    StrCpy $AphekaPreviousName "West"
    StrCpy $AphekaPreviousVersion ""
    Call APHEKA_CAPTURE_HISTORY
  ${EndIf}
  Call APHEKA_CONFIRM_REPLACE

  ${If} ${FileExists} "$LOCALAPPDATA\com.west.studio\west-installed.txt"
    StrCpy $AphekaHadPrevious "true"
  ${ElseIf} ${FileExists} "$APPDATA\com.west.studio\owa_studio_data.json"
    StrCpy $AphekaHadPrevious "true"
  ${ElseIf} ${FileExists} "$LOCALAPPDATA\com.owa.studio\west-installed.txt"
    StrCpy $AphekaHadPrevious "true"
  ${ElseIf} ${FileExists} "$LOCALAPPDATA\com.owa.studio\apheka-installed.txt"
    StrCpy $AphekaHadPrevious "true"
  ${ElseIf} ${FileExists} "$APPDATA\com.owa.studio\owa_studio_data.json"
    StrCpy $AphekaHadPrevious "true"
  ${ElseIf} ${FileExists} "$LOCALAPPDATA\com.owa.studio\EBWebView\Default\Preferences"
    StrCpy $AphekaHadPrevious "true"
  ${EndIf}

  ReadRegStr $0 SHCTX "${UNINSTKEY}" "DisplayVersion"
  ${If} $0 != ""
    StrCpy $AphekaHadPrevious "true"
    StrCpy $AphekaPreviousVersion $0
  ${EndIf}

  !insertmacro APHEKA_REMOVE_MSI "{c04548b4-0a91-545e-a9c4-28a510f945d5}" "OWA Studio"
  !insertmacro APHEKA_REMOVE_MSI "{7a642181-3a2b-5476-98ce-2844134642f5}" "OwA Project"
  !insertmacro APHEKA_REMOVE_MSI "{a33f82cd-8f77-5b20-8afd-9b5687e89143}" "OwA Project_Beta"
  !insertmacro APHEKA_REMOVE_MSI "{2c58d5ce-7ade-517b-ae4c-6a57e15f39fd}" "APHEKA"

  !insertmacro APHEKA_REMOVE_NSIS HKCU "APHEKA"
  !insertmacro APHEKA_REMOVE_NSIS HKLM "APHEKA"
  !insertmacro APHEKA_REMOVE_NSIS HKCU "POHU"
  !insertmacro APHEKA_REMOVE_NSIS HKLM "POHU"
  !insertmacro APHEKA_REMOVE_NSIS HKCU "POUH"
  !insertmacro APHEKA_REMOVE_NSIS HKLM "POUH"
  !insertmacro APHEKA_REMOVE_NSIS HKCU "OWA Studio"
  !insertmacro APHEKA_REMOVE_NSIS HKLM "OWA Studio"
  !insertmacro APHEKA_REMOVE_NSIS HKCU "OwA Project"
  !insertmacro APHEKA_REMOVE_NSIS HKLM "OwA Project"
  !insertmacro APHEKA_REMOVE_NSIS HKCU "OwA Project_Beta"
  !insertmacro APHEKA_REMOVE_NSIS HKLM "OwA Project_Beta"

  Call APHEKA_MIGRATE_INSTALLMODE
!macroend

!macro APHEKA_REMOVE_OWNED_SHORTCUT SHORTCUT
  !insertmacro IsShortcutTarget "${SHORTCUT}" "$INSTDIR\${MAINBINARYNAME}.exe"
  Pop $0
  ${If} $0 <> 1
    !insertmacro IsShortcutTarget "${SHORTCUT}" "$INSTDIR\owa-studio.exe"
    Pop $0
  ${EndIf}
  ${If} $0 <> 1
    !insertmacro IsShortcutTarget "${SHORTCUT}" "$INSTDIR\APHEKA.exe"
    Pop $0
  ${EndIf}
  ${If} $0 <> 1
    !insertmacro IsShortcutTarget "${SHORTCUT}" "$INSTDIR\POHU.exe"
    Pop $0
  ${EndIf}
  ${If} $0 <> 1
    !insertmacro IsShortcutTarget "${SHORTCUT}" "$INSTDIR\POUH.exe"
    Pop $0
  ${EndIf}
  ${If} $0 = 1
    Delete "${SHORTCUT}"
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  !insertmacro APHEKA_REMOVE_OWNED_SHORTCUT "$DESKTOP\APHEKA.lnk"
  !insertmacro APHEKA_REMOVE_OWNED_SHORTCUT "$SMPROGRAMS\APHEKA.lnk"
  !insertmacro APHEKA_REMOVE_OWNED_SHORTCUT "$SMPROGRAMS\APHEKA\APHEKA.lnk"
  !insertmacro APHEKA_REMOVE_OWNED_SHORTCUT "$DESKTOP\POHU.lnk"
  !insertmacro APHEKA_REMOVE_OWNED_SHORTCUT "$SMPROGRAMS\POHU.lnk"
  !insertmacro APHEKA_REMOVE_OWNED_SHORTCUT "$SMPROGRAMS\POHU\POHU.lnk"
  !insertmacro APHEKA_REMOVE_OWNED_SHORTCUT "$DESKTOP\POUH.lnk"
  !insertmacro APHEKA_REMOVE_OWNED_SHORTCUT "$SMPROGRAMS\POUH.lnk"
  !insertmacro APHEKA_REMOVE_OWNED_SHORTCUT "$SMPROGRAMS\POUH\POUH.lnk"
  !insertmacro APHEKA_REMOVE_OWNED_SHORTCUT "$DESKTOP\OWA Studio.lnk"
  !insertmacro APHEKA_REMOVE_OWNED_SHORTCUT "$SMPROGRAMS\OWA Studio.lnk"
  !insertmacro APHEKA_REMOVE_OWNED_SHORTCUT "$SMPROGRAMS\OWA Studio\OWA Studio.lnk"

  RMDir "$SMPROGRAMS\APHEKA"
  RMDir "$SMPROGRAMS\POHU"
  RMDir "$SMPROGRAMS\POUH"
  RMDir "$SMPROGRAMS\OWA Studio"

  ${If} ${FileExists} "$INSTDIR\bin\ffmpeg.exe"
    Delete "$INSTDIR\bin\ffmpeg-x86_64-pc-windows-msvc.exe"
    Delete "$INSTDIR\ffmpeg.exe"
  ${EndIf}
  ${If} ${FileExists} "$INSTDIR\bin\ffprobe.exe"
    Delete "$INSTDIR\bin\ffprobe-x86_64-pc-windows-msvc.exe"
    Delete "$INSTDIR\ffprobe.exe"
  ${EndIf}
  ${If} ${FileExists} "$INSTDIR\bin\yt-dlp.exe"
    Delete "$INSTDIR\bin\yt-dlp-x86_64-pc-windows-msvc.exe"
    Delete "$INSTDIR\yt-dlp.exe"
  ${EndIf}

  ${GetTime} "" "L" $0 $1 $2 $3 $4 $5 $6
  Delete "$INSTDIR\apheka-install.json"
  FileOpen $7 "$INSTDIR\west-install.json" w
  FileWrite $7 '{$\"version$\":$\"${VERSION}$\",$\"installationId$\":$\"${VERSION}-$2$1$0-$4$5$6$\",$\"hadPreviousInstall$\":$AphekaHadPrevious,$\"previousName$\":$\"$AphekaPreviousName$\",$\"previousVersion$\":$\"$AphekaPreviousVersion$\"}'
  FileClose $7
  CreateDirectory "$LOCALAPPDATA\com.west.studio"
  Delete "$LOCALAPPDATA\com.owa.studio\apheka-installed.txt"
  Delete "$LOCALAPPDATA\com.owa.studio\west-installed.txt"
  FileOpen $7 "$LOCALAPPDATA\com.west.studio\west-installed.txt" w
  FileWrite $7 "${VERSION}"
  FileClose $7
  FileOpen $7 "$LOCALAPPDATA\com.west.studio\west-installed-path.txt" w
  FileWrite $7 "$INSTDIR\${MAINBINARYNAME}.exe"
  FileClose $7

  ; Evitar instalaciones duplicadas de West en distinto ambito (per-user vs per-machine)
  ; que causan que accesos directos antiguos abran una version anterior.
  !if "${INSTALLMODE}" == "both"
    ${If} $MultiUser.InstallMode == "AllUsers"
      ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\West" "InstallLocation"
      StrCpy $1 $0 1
      ${If} $1 == '$\"'
        StrCpy $0 $0 -1 1
      ${EndIf}
      ${If} $0 != ""
      ${AndIf} $0 != "$INSTDIR"
        Delete "$0\West.exe"
        Delete "$0\uninstall.exe"
        Delete "$0\west-install.json"
        RMDir "$0"
        DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\West"
      ${EndIf}
    ${ElseIf} $MultiUser.InstallMode == "CurrentUser"
      ReadRegStr $0 HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\West" "InstallLocation"
      StrCpy $1 $0 1
      ${If} $1 == '$\"'
        StrCpy $0 $0 -1 1
      ${EndIf}
      ${If} $0 != ""
      ${AndIf} $0 != "$INSTDIR"
        Delete "$0\West.exe"
        Delete "$0\uninstall.exe"
        Delete "$0\west-install.json"
        RMDir "$0"
        DeleteRegKey HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\West"
      ${EndIf}
    ${EndIf}
  !endif
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  Delete "$INSTDIR\west-install.json"
  Delete "$INSTDIR\apheka-install.json"
!macroend