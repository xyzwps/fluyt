; Install location is fixed to exactly two choices — never a custom path:
; all users -> C:\Program Files\Fluyt Runtime, current user -> %LocalAppData%\Programs\Fluyt Runtime.
; The wizard's first page offers those two directories with radio buttons (no directory picker);
; the stock electron-builder install-mode page is then forced to the picked scope and skipped.

!include nsDialogs.nsh

; MUI2 is included first by electron-builder's installer.nsi.
; Numeric language ids (1033 English, 2052 Simplified Chinese) stand in for the ${LANG_*}
; defines — this macro expands before the !insertmacro MUI_LANGUAGE lines, where those
; constants do not exist yet (the builder's own messages.nsh generator emits numeric lcid
; for the same reason).
!macro customWelcomePage
  Var FluytModePage
  Var FluytModeRadioAll
  Var FluytModeRadioCurrent
  Var FluytModeChoice
  Var FluytModeDirAll
  Var FluytModeDirCurrent

  LangString FLUYT_CHOOSE_TITLE 1033 "Install Fluyt Runtime"
  LangString FLUYT_CHOOSE_TITLE 2052 "安装 Fluyt Runtime"
  LangString FLUYT_CHOOSE_SUBTITLE 1033 "Choose the install location"
  LangString FLUYT_CHOOSE_SUBTITLE 2052 "选择安装目录"
  LangString FLUYT_CHOOSE_INTRO 1033 "Fluyt Runtime is the shared runtime: install once, every Fluyt app you own uses it. Choose one of the two install directories:"
  LangString FLUYT_CHOOSE_INTRO 2052 "Fluyt Runtime 是共用运行时：装一次，你的所有 Fluyt 应用都使用它。请在以下两个安装目录中选择一个："
  LangString FLUYT_CHOOSE_ALL 1033 "Install for all users"
  LangString FLUYT_CHOOSE_ALL 2052 "为所有用户安装"
  LangString FLUYT_CHOOSE_CURRENT 1033 "Install only for me"
  LangString FLUYT_CHOOSE_CURRENT 2052 "仅为我安装"
  LangString FLUYT_CHOOSE_DIR 1033 "Directory: "
  LangString FLUYT_CHOOSE_DIR 2052 "目录："
  LangString FLUYT_CHOOSE_NOTE 1033 "Only these two directories are offered; a custom path is not supported. Fluyt Store is installed into apps\fluyt-store under your user profile (an existing Store is replaced by the one bundled here, app data is kept); opening an app shortcut runs it with the Fluyt Runtime.exe installed here. Installing for all users may ask for administrator approval."
  LangString FLUYT_CHOOSE_NOTE 2052 "只提供以上两个目录，不支持自定义路径。Fluyt Store 会装进你的用户目录下的 apps\fluyt-store（已有的 Store 会被随包的版本替换，应用数据保留）；打开应用快捷方式就会用装在这里的 Fluyt Runtime.exe 运行它。为所有用户安装时可能会要求管理员授权。"

  Page custom FluytModePageCreate FluytModePageLeave

  Function FluytModePageCreate
    ${If} ${UAC_IsInnerInstance}
      Abort
    ${EndIf}

    !insertmacro MUI_HEADER_TEXT "$(FLUYT_CHOOSE_TITLE)" "$(FLUYT_CHOOSE_SUBTITLE)"

    StrCpy $FluytModeDirAll "$PROGRAMFILES"
    !ifdef APP_64
      ${If} ${RunningX64}
        StrCpy $FluytModeDirAll "$PROGRAMFILES64"
      ${EndIf}
    !endif
    StrCpy $FluytModeDirAll "$FluytModeDirAll\${APP_FILENAME}"
    StrCpy $FluytModeDirCurrent "$LOCALAPPDATA\Programs\${APP_FILENAME}"

    nsDialogs::Create 1018
    Pop $FluytModePage
    ${If} $FluytModePage == error
      Abort
    ${EndIf}

    ${NSD_CreateLabel} 0u 0u 100% 28u "$(FLUYT_CHOOSE_INTRO)"
    Pop $0
    ${NSD_CreateRadioButton} 0u 36u 100% 12u "$(FLUYT_CHOOSE_ALL)"
    Pop $FluytModeRadioAll
    ${NSD_CreateLabel} 14u 49u 96% 11u "$(FLUYT_CHOOSE_DIR)$FluytModeDirAll"
    Pop $0
    ${NSD_CreateRadioButton} 0u 68u 100% 12u "$(FLUYT_CHOOSE_CURRENT)"
    Pop $FluytModeRadioCurrent
    ${NSD_CreateLabel} 14u 81u 96% 11u "$(FLUYT_CHOOSE_DIR)$FluytModeDirCurrent"
    Pop $0
    ${NSD_CreateLabel} 0u 102u 100% 46u "$(FLUYT_CHOOSE_NOTE)"
    Pop $0

    ${If} $FluytModeChoice == "all"
      ${NSD_Check} $FluytModeRadioAll
    ${Else}
      ${NSD_Check} $FluytModeRadioCurrent
    ${EndIf}
    nsDialogs::Show
  FunctionEnd

  Function FluytModePageLeave
    ${NSD_GetState} $FluytModeRadioAll $0
    ${If} $0 == ${BST_CHECKED}
      StrCpy $FluytModeChoice "all"
    ${Else}
      StrCpy $FluytModeChoice "CurrentUser"
    ${EndIf}
  FunctionEnd
!macroend

; Default the choice to the previous installation / command-line scope before the page is shown.
!macro customInit
  !ifndef BUILD_UNINSTALLER
    ${If} ${UAC_IsInnerInstance}
      StrCpy $FluytModeChoice "all"
    ${Else}
      StrCpy $FluytModeChoice $installMode
      ${If} $FluytModeChoice != "all"
        StrCpy $FluytModeChoice "CurrentUser"
      ${EndIf}
    ${EndIf}
  !endif
!macroend

; The stock install-mode page applies the chosen scope and is then skipped (Abort), so the two
; directory radios on the first page are the only choice the user ever sees.
!macro customInstallMode
  !ifndef BUILD_UNINSTALLER
    ${If} $FluytModeChoice == "all"
      StrCpy $isForceMachineInstall "1"
    ${Else}
      StrCpy $isForceCurrentInstall "1"
    ${EndIf}
  !endif
!macroend

; Fluyt Store rides along in the runtime package (win.extraFiles → $INSTDIR\fluyt-store) and is
; moved into %USERPROFILE%\.fluyt\apps\fluyt-store on every install/upgrade, replacing any
; previously installed Store (including a self-updated one) with the bundled version. Store's
; data under ~\.fluyt\data\fluyt-store is untouched. The payload is removed from the runtime
; directory so apps stay solely under apps\. Store's shortcuts use the same target and argument
; shape as Store-managed apps; only the runtime's own NSIS shortcuts stay off
; (electron-builder.yml).
!macro customInstall
  CreateDirectory "$PROFILE\.fluyt\apps"
  IfFileExists "$INSTDIR\fluyt-store\package.json" 0 fluyt_store_cleanup
  RMDir /r "$PROFILE\.fluyt\apps\fluyt-store"
  Rename "$INSTDIR\fluyt-store" "$PROFILE\.fluyt\apps\fluyt-store"
fluyt_store_cleanup:
  RMDir /r "$INSTDIR\fluyt-store"

  IfFileExists "$PROFILE\.fluyt\apps\fluyt-store\package.json" 0 fluyt_store_shortcuts_done
  IfFileExists "$PROFILE\.fluyt\apps\fluyt-store\icon.ico" 0 fluyt_store_noicon
  CreateShortcut "$DESKTOP\Fluyt Store.lnk" "$INSTDIR\Fluyt Runtime.exe" '"$PROFILE\.fluyt\apps\fluyt-store"' "$PROFILE\.fluyt\apps\fluyt-store\icon.ico"
  CreateShortcut "$SMPROGRAMS\Fluyt Store.lnk" "$INSTDIR\Fluyt Runtime.exe" '"$PROFILE\.fluyt\apps\fluyt-store"' "$PROFILE\.fluyt\apps\fluyt-store\icon.ico"
  Goto fluyt_store_shortcuts_done
fluyt_store_noicon:
  CreateShortcut "$DESKTOP\Fluyt Store.lnk" "$INSTDIR\Fluyt Runtime.exe" '"$PROFILE\.fluyt\apps\fluyt-store"'
  CreateShortcut "$SMPROGRAMS\Fluyt Store.lnk" "$INSTDIR\Fluyt Runtime.exe" '"$PROFILE\.fluyt\apps\fluyt-store"'
fluyt_store_shortcuts_done:
!macroend

; Uninstalling the runtime removes Store's shortcuts (apps\fluyt-store and data stay put, like
; every other app directory). Reinstalling the runtime replaces Store with the bundled version
; and restores the shortcuts.
!macro customUnInstall
  Delete "$DESKTOP\Fluyt Store.lnk"
  Delete "$SMPROGRAMS\Fluyt Store.lnk"
!macroend
