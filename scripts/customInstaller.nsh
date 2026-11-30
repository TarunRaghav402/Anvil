# Custom NSIS Installer Script for Anvil
# This script runs after the main NSIS installer files are generated.
# It checks for required system components and offers to install them.

Function .onInit
  ; Check if Git is installed (optional for local repo features)
  ExecWait 'cmd /c where git' $0
  ${If} $0 != 0
    MessageBox MB_YESNO "Git is not installed. The Anvil app can use local repositories.\nWould you like to download and install Git now?" IDYES InstallGit
    Goto DoneGit
  InstallGit:
    ; Download the Git for Windows installer (64‑bit) to a temp location
    InetLoad::download /TIMEOUT=30000 "https://github.com/git-for-windows/git/releases/download/v2.45.0.windows.1/Git-2.45.0-64-bit.exe" "$TEMP\GitInstaller.exe"
    ExecWait "$TEMP\GitInstaller.exe /VERYSILENT /NORESTART"
    Delete "$TEMP\GitInstaller.exe"
  DoneGit:
FunctionEnd

Function .onInstSuccess
  ; Ensure WebView2 runtime is installed (required by Electron on Windows 10+)
  ExecWait 'powershell -Command "Get-ItemProperty -Path HKLM:\\SOFTWARE\\Microsoft\\EdgeUpdate\\Clients\\{5607E76F-3EBF-4F91-8792-3CBD73B5733A} -Name "pv""' $0
  ${If} $0 == 0
    MessageBox MB_YESNO "Microsoft Edge WebView2 Runtime is missing. Install now?" IDYES InstallWebView2
    Goto DoneWebView2
  InstallWebView2:
    InetLoad::download /TIMEOUT=30000 "https://go.microsoft.com/fwlink/p/?LinkId=2124703" "$TEMP\WebView2RuntimeInstaller.exe"
    ExecWait "$TEMP\WebView2RuntimeInstaller.exe /install /quiet /norestart"
    Delete "$TEMP\WebView2RuntimeInstaller.exe"
  DoneWebView2:
FunctionEnd
