; Install location follows electron-builder's standard assisted-installer defaults:
; all users -> C:\Program Files\Fluyt Runtime, current user -> %LocalAppData%\Programs\Fluyt Runtime.
; The wizard's install-mode page chooses between them; allowToChangeInstallationDirectory: false
; keeps the location fixed to those defaults (no directory-picker page).

; The welcome page explains the two install scopes and shows the default directory before the
; mode page. MUI2 is included first by electron-builder's installer.nsi.
; Since 2026-11-30 the prose ships as a LangString pair per sentence: the language dialog
; (electron-builder.yml installerLanguages: zh_CN + en) picks what is read; a silent run shows
; no dialog and speaks the default. Numeric language ids (1033 English, 2052 Simplified Chinese)
; stand in for the ${LANG_*} defines — the electron-builder template expands this macro before
; the !insertmacro MUI_LANGUAGE lines, where those constants do not exist yet (the builder's
; own messages.nsh generator emits numeric lcid for the same reason).
!macro customWelcomePage
  LangString FLUYT_WELCOME_TITLE 1033 "Install Fluyt Runtime"
  LangString FLUYT_WELCOME_TITLE 2052 "安装 Fluyt Runtime"
  LangString FLUYT_WELCOME_TEXT 1033 "Fluyt Runtime is the shared runtime: install once, every Fluyt app you own uses it.$\r$\n$\r$\nOn the next page choose whether to install for all users (C:\Program Files) or only for you (%LocalAppData%\Programs). Default install directory:$\r$\n$INSTDIR$\r$\n$\r$\nFluyt Store is installed with it into apps\fluyt-store under your user profile (an existing Store is kept); open Fluyt Store to browse and install apps, or drag a .fluyt file into it. Double-click any app shortcut to run it with the Fluyt Runtime.exe installed here.$\r$\n$\r$\nClick Next to start the installation."
  LangString FLUYT_WELCOME_TEXT 2052 "Fluyt Runtime 是共用运行时：装一次，你的所有 Fluyt 应用都使用它。$\r$\n$\r$\n在下一页选择为所有用户安装（C:\Program Files）还是只为你安装（%LocalAppData%\Programs）。默认安装目录：$\r$\n$INSTDIR$\r$\n$\r$\nFluyt Store 会一并装进你的用户目录下的 apps\fluyt-store（已有的 Store 会保留）；打开 Fluyt Store 可以浏览并安装应用，也可以把 .fluyt 文件拖进去安装。双击应用快捷方式就会用装在这里的 Fluyt Runtime.exe 运行它。$\r$\n$\r$\n点击「下一步」开始安装。"
  !define MUI_WELCOMEPAGE_TITLE "$(FLUYT_WELCOME_TITLE)"
  !define MUI_WELCOMEPAGE_TEXT "$(FLUYT_WELCOME_TEXT)"
  !insertmacro MUI_PAGE_WELCOME
!macroend

; First install of Fluyt Store: the built Store directory rides along in the runtime package
; (win.extraFiles → $INSTDIR\fluyt-store) and is moved into %USERPROFILE%\.fluyt\apps\fluyt-store
; when no Store is installed yet. An existing Store is kept (Store updates itself) and the
; payload is removed from the runtime directory so apps stay solely under apps\. Store's
; shortcuts use the same target and argument shape as Store-managed apps; only the runtime's
; own NSIS shortcuts stay off (electron-builder.yml).
!macro customInstall
  CreateDirectory "$PROFILE\.fluyt\apps"
  IfFileExists "$INSTDIR\fluyt-store\package.json" 0 fluyt_store_cleanup
  IfFileExists "$PROFILE\.fluyt\apps\fluyt-store\package.json" fluyt_store_cleanup 0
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
; every other app directory). Reinstalling the runtime restores the shortcuts.
!macro customUnInstall
  Delete "$DESKTOP\Fluyt Store.lnk"
  Delete "$SMPROGRAMS\Fluyt Store.lnk"
!macroend
