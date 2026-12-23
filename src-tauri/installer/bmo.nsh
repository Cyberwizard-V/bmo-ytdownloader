; Dresses Tauri's own installer up as BMO: colours, font, drawings and words.
; Tauri includes this near the top of its script, and everything it does to the PC
; stays Tauri's. Colours are the ones at the top of src/styles.css.

!define BMO_BODY "63C1AA"
!define BMO_SCREEN "D5F8E4"
!define BMO_PAPER "F5FFF9"
!define BMO_INK "12372F"

!define MUI_BGCOLOR "${BMO_SCREEN}"
!define MUI_TEXTCOLOR "${BMO_INK}"
!define MUI_HEADERIMAGE_RIGHT
!define MUI_INSTFILESPAGE_COLORS "${BMO_INK} ${BMO_PAPER}"
!define MUI_DIRECTORYPAGE_BGCOLOR "${BMO_PAPER}"
!define MUI_DIRECTORYPAGE_TEXTCOLOR "${BMO_INK}"

; ---- Words ----

!define MUI_WELCOMEPAGE_TITLE "Hi! BMO wants to move in."
!define MUI_WELCOMEPAGE_TEXT "Give BMO a link, and BMO gives you the video. BMO turns files into other formats too.$\r$\n$\r$\nMoving in takes a few seconds and doesn't need an administrator.$\r$\n$\r$\nPress Next to pick a home for BMO."
!define MUI_TEXT_DIRECTORY_TITLE "Where should BMO live?"
!define MUI_TEXT_DIRECTORY_SUBTITLE "This folder is fine if you're not sure."
!define MUI_DIRECTORYPAGE_TEXT_TOP "BMO moves into this folder. Your videos are saved somewhere else, and you choose where in BMO."
!define MUI_DIRECTORYPAGE_TEXT_DESTINATION "BMO's home"
!define MUI_TEXT_INSTALLING_TITLE "BMO is moving in"
!define MUI_TEXT_INSTALLING_SUBTITLE "Just a moment."
!define MUI_TEXT_FINISH_TITLE "BMO is home!"
!define MUI_TEXT_FINISH_SUBTITLE "Everything is in its place."
!define MUI_TEXT_ABORT_TITLE "Oh no"
!define MUI_TEXT_ABORT_SUBTITLE "BMO couldn't move in. The list below shows why."
!define MUI_FINISHPAGE_TITLE "BMO is home!"
!define MUI_FINISHPAGE_TEXT "The first time you wake BMO up, press Download tools. After that, BMO is ready for your first video."
!define MUI_FINISHPAGE_RUN_TEXT "Wake BMO up"
!define MUI_UNTEXT_CONFIRM_TITLE "Is BMO moving out?"
!define MUI_UNTEXT_CONFIRM_SUBTITLE "The videos and music you saved stay where they are."
!define MUI_UNCONFIRMPAGE_TEXT_TOP "BMO will be removed from this folder. Press Uninstall to say goodbye."
!define MUI_UNTEXT_UNINSTALLING_TITLE "BMO is packing"
!define MUI_UNTEXT_UNINSTALLING_SUBTITLE "Just a moment."
!define MUI_UNTEXT_FINISH_TITLE "Bye bye!"
!define MUI_UNTEXT_FINISH_SUBTITLE "BMO has moved out. Thanks for having BMO."
!define MUI_UNTEXT_ABORT_TITLE "Oh no"
!define MUI_UNTEXT_ABORT_SUBTITLE "BMO couldn't move out. The list below shows why."

; ---- Looks ----

!define MUI_CUSTOMFUNCTION_GUIINIT BmoStart
!define MUI_CUSTOMFUNCTION_UNGUIINIT un.BmoStart

Var BmoFont
Var BmoTitleFont
Var BmoPage
Var BmoControl
Var BmoClass
Var BmoStyle
Var BmoPlace
Var BmoBig
Var BmoDpi
Var BmoBox
Var BmoX
Var BmoY
Var BmoWidth
Var BmoHeight

; Windows' own look ignores custom colours, so take it off where they matter.
!macro BmoPlain CONTROL
  System::Call 'uxtheme::SetWindowTheme(p ${CONTROL}, w " ", w " ")'
!macroend

!macro BmoFont CONTROL FONT
  SendMessage ${CONTROL} ${WM_SETFONT} ${FONT} 1
!macroend

; Finds out where a control is inside the window.
!macro BmoWhere CONTROL
  System::Call '*(i, i, i, i) p .s'
  Pop $BmoBox
  System::Call 'user32::GetWindowRect(p ${CONTROL}, p $BmoBox)'
  System::Call 'user32::MapWindowPoints(p 0, p $HWNDPARENT, p $BmoBox, i 2)'
  System::Call '*$BmoBox(i .s, i .s, i .s, i .s)'
  Pop $BmoX
  Pop $BmoY
  Pop $BmoWidth
  Pop $BmoHeight
  System::Free $BmoBox
  IntOp $BmoWidth $BmoWidth - $BmoX
  IntOp $BmoHeight $BmoHeight - $BmoY
!macroend

; `ORDER` is 0 to put the control in front of the others, or 1 to put it behind them.
!macro BmoPut CONTROL ORDER
  System::Call 'user32::SetWindowPos(p ${CONTROL}, p ${ORDER}, i $BmoX, i $BmoY, i $BmoWidth, i $BmoHeight, i 0x30)'
!macroend

; Makes a control leave the ones in front of it alone when it paints itself.
!macro BmoClip CONTROL
  System::Call 'user32::GetWindowLongW(p ${CONTROL}, i -16) i .s'
  Pop $BmoStyle
  IntOp $BmoStyle $BmoStyle | 0x04000000
  System::Call 'user32::SetWindowLongW(p ${CONTROL}, i -16, i $BmoStyle)'
!macroend

; One-line labels are made for a flatter font. Stop them from cutting off g and q.
!macro BmoRoom
  !insertmacro BmoWhere $BmoControl
  IntOp $BmoStyle $BmoHeight * 96
  IntOp $BmoStyle $BmoStyle / $BmoDpi
  ${If} $BmoStyle > 8
  ${AndIf} $BmoStyle < 17
    IntOp $BmoHeight $BmoDpi * 17
    IntOp $BmoHeight $BmoHeight / 96
    System::Call 'user32::SetWindowPos(p $BmoControl, p 0, i 0, i 0, i $BmoWidth, i $BmoHeight, i 0x16)'
  ${EndIf}
!macroend

; Swaps an etched Windows line for one drawn in ink. Leaves its place in the variables.
!macro BmoLine ID
  GetDlgItem $BmoControl $HWNDPARENT ${ID}
  System::Call 'user32::GetWindowLongW(p $BmoControl, i -16) i .s'
  Pop $BmoStyle
  IntOp $BmoStyle $BmoStyle & 0xFFFFFFE0
  IntOp $BmoStyle $BmoStyle | 0x04000000
  System::Call 'user32::SetWindowLongW(p $BmoControl, i -16, i $BmoStyle)'
  System::Call 'user32::SetWindowLongW(p $BmoControl, i -20, i 0)'
  SetCtlColors $BmoControl "" "${BMO_INK}"
  !insertmacro BmoWhere $BmoControl
  StrCpy $BmoX 0
  StrCpy $BmoWidth 4000
  IntOp $BmoHeight $BmoDpi / 32
  !insertmacro BmoPut $BmoControl 0
!macroend

; Unpacks the drawings that fit the display scale, so BMO is never blurry.
!macro BmoDrawings SCALE HEADER
  File "/oname=$PLUGINSDIR\modern-wizard.bmp" "${TAURIDIR}\installer\side-${SCALE}.bmp"
  File "/oname=$PLUGINSDIR\modern-header.bmp" "${TAURIDIR}\installer\${HEADER}-${SCALE}.bmp"
!macroend

!macro BmoFunctions UN EVENT HEADER
  Function ${UN}BmoStart
    InitPluginsDir
    File "/oname=$PLUGINSDIR\bmo-regular.ttf" "${TAURIDIR}\installer\bmo-regular.ttf"
    File "/oname=$PLUGINSDIR\bmo-bold.ttf" "${TAURIDIR}\installer\bmo-bold.ttf"
    ; 0x10 keeps the font to this window; nothing is installed.
    System::Call 'gdi32::AddFontResourceExW(w "$PLUGINSDIR\bmo-regular.ttf", i 0x10, p 0)'
    System::Call 'gdi32::AddFontResourceExW(w "$PLUGINSDIR\bmo-bold.ttf", i 0x10, p 0)'
    CreateFont $BmoFont "BMO Fredoka" 9 400
    CreateFont $BmoTitleFont "BMO Fredoka" 16 700

    System::Call 'user32::GetDpiForWindow(p $HWNDPARENT) i .s'
    Pop $BmoDpi
    ${If} $BmoDpi < 96
      StrCpy $BmoDpi 96 ; Older Windows 10 can't tell.
    ${EndIf}
    ${If} $BmoDpi > 144
      !insertmacro BmoDrawings 200 ${HEADER}
    ${ElseIf} $BmoDpi > 120
      !insertmacro BmoDrawings 150 ${HEADER}
    ${ElseIf} $BmoDpi > 96
      !insertmacro BmoDrawings 125 ${HEADER}
    ${Else}
      !insertmacro BmoDrawings 100 ${HEADER}
    ${EndIf}
    SetBrandingImage /IMGID=1046 /RESIZETOFIT "$PLUGINSDIR\modern-header.bmp"

    SetCtlColors $HWNDPARENT "" "${BMO_SCREEN}"

    ; The title needs a little more room than Windows gives it.
    CreateFont $mui.Header.Text.Font "BMO Fredoka" 13 700
    !insertmacro BmoFont $mui.Header.Text $mui.Header.Text.Font
    !insertmacro BmoFont $mui.Header.SubText $BmoFont
    !insertmacro BmoWhere $mui.Header.Text
    StrCpy $BmoPlace $BmoX
    StrCpy $BmoBig $BmoHeight
    IntOp $BmoStyle $BmoHeight / 4
    IntOp $BmoY $BmoY - $BmoStyle
    IntOp $BmoHeight $BmoHeight * 9
    IntOp $BmoHeight $BmoHeight / 5
    !insertmacro BmoPut $mui.Header.Text 0
    IntOp $BmoStyle $BmoY + $BmoHeight
    !insertmacro BmoWhere $mui.Header.SubText
    StrCpy $BmoX $BmoPlace
    StrCpy $BmoY $BmoStyle
    IntOp $BmoHeight $BmoBig * 3
    IntOp $BmoHeight $BmoHeight / 2
    !insertmacro BmoPut $mui.Header.SubText 0
    !insertmacro BmoClip $mui.Header.SubText
    !insertmacro BmoClip $mui.Header.Background

    ; Below the bottom line the screen ends and BMO's body begins.
    !insertmacro BmoLine 1036
    !insertmacro BmoLine 1045
    !insertmacro BmoLine 1035
    StrCpy $BmoHeight 1000
    SendMessage $mui.Branding.Background ${WM_SETTEXT} 0 "STR:"
    SetCtlColors $mui.Branding.Background "" "${BMO_BODY}"
    !insertmacro BmoClip $mui.Branding.Background
    !insertmacro BmoPut $mui.Branding.Background 1
    ; BMO's body stays empty. The copyright is in the file's details.
    StrCpy $BmoWidth 0
    StrCpy $BmoHeight 0
    !insertmacro BmoPut $mui.Branding.Text 1

    !insertmacro BmoFont $mui.Button.Next $BmoFont
    !insertmacro BmoFont $mui.Button.Cancel $BmoFont
    !insertmacro BmoFont $mui.Button.Back $BmoFont
    SetCtlColors $mui.Button.Next "" "${BMO_BODY}"
    SetCtlColors $mui.Button.Cancel "" "${BMO_BODY}"
    SetCtlColors $mui.Button.Back "" "${BMO_BODY}"
  FunctionEnd

  ; Runs for every page, right before it becomes visible.
  Function ${UN}BmoDress
    ShowWindow $mui.Branding.Background ${SW_SHOWNA}
    ; The previous page can still be around, so take them all.
    FindWindow $BmoPage "#32770" "" $HWNDPARENT
    ${While} $BmoPage <> 0
      SetCtlColors $BmoPage "" "${BMO_SCREEN}"
      !insertmacro BmoClip $BmoPage
      StrCpy $BmoPlace 0
      StrCpy $BmoBig 0
      System::Call 'user32::GetWindow(p $BmoPage, i 5) p .s'
      Pop $BmoControl
      ${While} $BmoControl <> 0
        IntOp $BmoPlace $BmoPlace + 1
        System::Call 'user32::GetClassNameW(p $BmoControl, w .s, i 64)'
        Pop $BmoClass
        !insertmacro BmoFont $BmoControl $BmoFont
        ${If} $BmoClass == "Static"
          SetCtlColors $BmoControl "${BMO_INK}" "${BMO_SCREEN}"
          ; Only the first and last page start with a picture, and then comes their title.
          System::Call 'user32::GetWindowLongW(p $BmoControl, i -16) i .s'
          Pop $BmoStyle
          IntOp $BmoStyle $BmoStyle & 0x1F
          ${If} $BmoPlace = 1
          ${AndIf} $BmoStyle = 0xE
            StrCpy $BmoBig 1
            ; These pages cover the header too.
            System::Call 'user32::SetWindowPos(p $BmoPage, p 0, i 0, i 0, i 0, i 0, i 0x13)'
          ${ElseIf} $BmoPlace = 2
          ${AndIf} $BmoBig = 1
            !insertmacro BmoFont $BmoControl $BmoTitleFont
          ${EndIf}
          !insertmacro BmoRoom
        ${ElseIf} $BmoClass == "Edit"
          SetCtlColors $BmoControl "${BMO_INK}" "${BMO_PAPER}"
        ${ElseIf} $BmoClass == "Button"
          SetCtlColors $BmoControl "${BMO_INK}" "${BMO_SCREEN}"
          System::Call 'user32::GetWindowLongW(p $BmoControl, i -16) i .s'
          Pop $BmoStyle
          IntOp $BmoStyle $BmoStyle & 0xF
          ${If} $BmoStyle > 1 ; Ticks, choices and frames, but not ordinary buttons.
            !insertmacro BmoPlain $BmoControl
            !insertmacro BmoRoom
          ${EndIf}
        ${ElseIf} $BmoClass == "msctls_progress32"
          !insertmacro BmoPlain $BmoControl
          SendMessage $BmoControl 0x409 0 0x3CD2FF ; Yellow. Windows wants blue first.
          SendMessage $BmoControl 0x2001 0 0xF9FFF5
        ${EndIf}
        System::Call 'user32::GetWindow(p $BmoControl, i 2) p .s'
        Pop $BmoControl
      ${EndWhile}
      FindWindow $BmoPage "#32770" "" $HWNDPARENT $BmoPage
    ${EndWhile}
  FunctionEnd

  ; Let go of the font, or its files can't be cleaned up.
  Function ${EVENT}onGUIEnd
    System::Call 'gdi32::RemoveFontResourceExW(w "$PLUGINSDIR\bmo-regular.ttf", i 0x10, p 0)'
    System::Call 'gdi32::RemoveFontResourceExW(w "$PLUGINSDIR\bmo-bold.ttf", i 0x10, p 0)'
  FunctionEnd
!macroend

!insertmacro BmoFunctions "" "." header
!insertmacro BmoFunctions "un." "un." header-sad

; Every page of the wizard passes through here just before it shows.
!macroundef MUI_PAGE_FUNCTION_CUSTOM
!macro MUI_PAGE_FUNCTION_CUSTOM TYPE
  !ifdef MUI_PAGE_CUSTOMFUNCTION_${TYPE}
    Call "${MUI_PAGE_CUSTOMFUNCTION_${TYPE}}"
    !undef MUI_PAGE_CUSTOMFUNCTION_${TYPE}
  !endif
  !if "${TYPE}" == "SHOW"
    Call ${MUI_PAGE_UNINSTALLER_FUNCPREFIX}BmoDress
  !endif
!macroend

; Tauri's "already installed" page doesn't, but it sets the focus last.
!macroundef __NSD_SetFocus
!macro __NSD_SetFocus HWND
  Call ${MUI_PAGE_UNINSTALLER_FUNCPREFIX}BmoDress
  System::Call "user32::SetFocus(p${HWND})"
!macroend

; Go straight on to "BMO is home!" unless something went wrong.
!macro NSIS_HOOK_PREFINISHPAGE
  !undef MUI_FINISHPAGE_NOAUTOCLOSE
!macroend
