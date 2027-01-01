; Khai báo WebCRM là trình duyệt, để Windows cho chọn nó trong Cài đặt > Ứng dụng mặc định.
; electron-builder tự nạp file này vì nó tên là build/installer.nsh.
!macro customInstall
  WriteRegStr HKCU "Software\Classes\WebCRMHTML" "" "Trang web WebCRM"
  WriteRegStr HKCU "Software\Classes\WebCRMHTML" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\WebCRMHTML\DefaultIcon" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr HKCU "Software\Classes\WebCRMHTML\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\WebCRM" "" "WebCRM"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\WebCRM\DefaultIcon" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\WebCRM\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}"'
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\WebCRM\Capabilities" "ApplicationName" "WebCRM"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\WebCRM\Capabilities" "ApplicationIcon" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\WebCRM\Capabilities" "ApplicationDescription" "Trình duyệt web WebCRM"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\WebCRM\Capabilities\StartMenu" "StartMenuInternet" "WebCRM"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\WebCRM\Capabilities\URLAssociations" "http" "WebCRMHTML"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\WebCRM\Capabilities\URLAssociations" "https" "WebCRMHTML"
  WriteRegStr HKCU "Software\RegisteredApplications" "WebCRM" "Software\Clients\StartMenuInternet\WebCRM\Capabilities"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro customUnInstall
  DeleteRegValue HKCU "Software\RegisteredApplications" "WebCRM"
  DeleteRegKey HKCU "Software\Clients\StartMenuInternet\WebCRM"
  DeleteRegKey HKCU "Software\Classes\WebCRMHTML"
!macroend
