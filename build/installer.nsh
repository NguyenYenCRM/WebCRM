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
  ; Bản 0.13.1 trở về trước tự cập nhật im lặng mà không nhờ mở lại, nên bộ cài tự mở WebCRM.
  ${if} ${Silent}
  ${andIf} ${isUpdated}
  ${andIfNot} ${isForceRun}
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "--updated"
  ${endIf}
!macroend

!macro customUnInstall
  DeleteRegValue HKCU "Software\RegisteredApplications" "WebCRM"
  DeleteRegKey HKCU "Software\Clients\StartMenuInternet\WebCRM"
  DeleteRegKey HKCU "Software\Classes\WebCRMHTML"
!macroend

; WebCRM đang mở mà người dùng chạy bộ cài: nhờ nó tự đóng, tab và dữ liệu được lưu như khi bấm nút đóng.
; Không có phần này thì bộ cài đứng chờ bấm OK, trông như cài xong mà ứng dụng không lên.
; Sau 10 giây vẫn chưa đóng (trang hỏi có rời đi không…) thì bộ cài hỏi như cũ, không buộc dừng.
!macro customInit
  ${ifNot} ${Silent}
  ${andIfNot} ${isUpdated}
    StrCpy $R1 0
    ${do}
      nsExec::Exec `"$SYSDIR\cmd.exe" /C tasklist /FI "USERNAME eq %USERNAME%" /FI "IMAGENAME eq ${APP_EXECUTABLE_FILENAME}" /FO CSV /NH | "$SYSDIR\findstr.exe" /B /I /C:"\"${APP_EXECUTABLE_FILENAME}\""`
      Pop $R0
      ${if} $R0 != 0
      ${orIf} $R1 >= 20
        ${break}
      ${endIf}
      ${if} $R1 == 0
        nsExec::Exec `"$SYSDIR\cmd.exe" /C taskkill /IM "${APP_EXECUTABLE_FILENAME}" /FI "USERNAME eq %USERNAME%"`
        Pop $R0
      ${endIf}
      IntOp $R1 $R1 + 1
      Sleep 500
    ${loop}
  ${endIf}
!macroend
