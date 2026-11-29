# Anvil Desktop — Quick Start Guide

Welcome to **Anvil Desktop**, the cross-platform collaborative cloud IDE and local workspace.

Download official releases from the GitHub repository:
👉 **[Download Latest Anvil Release](https://github.com/TarunRaghav402/Anvil/releases)**

---

## 1. Operating System Installation Instructions

### macOS (Apple Silicon & Intel)

1. Navigate to [GitHub Releases](https://github.com/TarunRaghav402/Anvil/releases) and find the latest version.
2. Download the appropriate `.dmg` file for your Mac architecture:
   - **Apple Silicon (M1/M2/M3/M4):** `Anvil-1.0.0-arm64.dmg`
   - **Intel Mac:** `Anvil-1.0.0-x64.dmg`
3. Double-click the downloaded `.dmg` file to mount it.
4. Drag the **Anvil** app icon into your **Applications** folder.
5. Open **Applications** and launch **Anvil**.

> **macOS Gatekeeper Note:**  
> If macOS displays a prompt stating `"Anvil cannot be opened because the developer cannot be verified"` (or macOS Gatekeeper warning on unsigned or ad-hoc builds):
> 1. Open **System Settings** > **Privacy & Security**.
> 2. Scroll down to the **Security** section where you will see: *"Anvil was blocked from use because it is not from an identified developer"*.
> 3. Click **Open Anyway** and confirm your Mac password or Touch ID.
> 4. Alternatively, right-click (or Control-click) `Anvil.app` in `/Applications` and select **Open**, then click **Open** in the dialog.

---

### Windows (x64)

1. Open [GitHub Releases](https://github.com/TarunRaghav402/Anvil/releases).
2. Download the Windows installer: `Anvil-Setup-1.0.0.exe`.
3. Double-click `Anvil-Setup-1.0.0.exe` to run the NSIS setup wizard.
4. Choose an installation directory (defaults to `%LOCALAPPDATA%\Programs\Anvil`).
5. Choose whether to create desktop and start menu shortcuts.
6. Click **Finish** to launch Anvil.

> **Windows SmartScreen Note:**  
> Windows Defender SmartScreen may display a blue dialog: `"Windows protected your PC: Microsoft Defender SmartScreen prevented an unrecognized app from starting"`.
> 1. Click the text link **More info**.
> 2. Click the **Run anyway** button that appears.
> *(This standard prompt appears on new application releases until enough Windows users have downloaded the signed executable to establish SmartScreen reputation).*

---

### Linux (AppImage & Debian/Ubuntu DEB)

You can choose between the standalone portable **AppImage** or the native **DEB** package.

#### Option A: AppImage (Universal / Portable)
1. Download `Anvil-1.0.0.AppImage` from [GitHub Releases](https://github.com/TarunRaghav402/Anvil/releases).
2. Open a terminal and grant executable permissions:
   ```bash
   chmod +x Anvil-1.0.0.AppImage
   ```
3. Run Anvil:
   ```bash
   ./Anvil-1.0.0.AppImage
   ```
   *(On Ubuntu 22.04+, ensure `libfuse2` is installed: `sudo apt install libfuse2`)*.

#### Option B: DEB Package (Ubuntu / Debian / Linux Mint)
1. Download `anvil_1.0.0_amd64.deb` from [GitHub Releases](https://github.com/TarunRaghav402/Anvil/releases).
2. Install via `apt`:
   ```bash
   sudo apt install ./anvil_1.0.0_amd64.deb
   ```
   *(Or using dpkg: `sudo dpkg -i anvil_1.0.0_amd64.deb && sudo apt-get install -f`)*.
3. Launch Anvil from your application launcher or type `anvil` in the terminal.

---

## 2. First Launch & Sign-In

1. **Launch Anvil:** On first launch, the animated Minecraft anvil forge screen will welcome you with audio feedback.
2. **Account Sign-In / Registration:**
   - If you have an account: enter your username and password.
   - If you are new: click **Create Account**, choose a unique username, enter your email address, and pick a password (minimum 6 characters).
3. **Email OTP Verification:**
   - Anvil sends a 6-digit verification code to your email.
   - Enter the 6-digit code or click the verification link in your email, then click **Verify Email**.
4. **Permanent Admin Accounts:**
   - If signing in with one of the designated administrative accounts (`tarunraghav.in@gmail.com`, `sarveshwaran.k2008@gmail.com`, `sriram1080xp@gmail.com`, `tilaksrinivas270208@gmail.com`), you automatically receive the **Admin** tier with full access.

---

## 3. Opening Projects & Collaboration

### Opening a Project
1. In the **Lobby**, view your existing projects or click **New Project**.
2. Select from 8 project templates:
   - **Canvas Game** (HTML, CSS, JS)
   - **Python** (`main.py`)
   - **TypeScript** (`index.ts`)
   - **C++** (`main.cpp`)
   - **Java** (`Main.java`)
   - **Rust** (`src/main.rs`)
   - **Go** (`main.go`)
   - **Blank Cloud Project**
3. Click **Open Workspace** to enter the Monaco IDE workbench.

### Joining a Teammate's Live Session
1. Ask the host for their 6-character session code (e.g. `ABC123`).
2. In the Lobby, enter the code in **Join Live Session** and click **Join Session**.
3. You will join the active workspace with real-time multi-cursor collaboration powered by Yjs CRDTs.

---

## 4. Local Anvil Agent & Local Terminal

Anvil Desktop comes with an integrated **Local Anvil Agent** that manages local working copies and local command execution on your computer.

### Synchronizing a Local Working Copy
1. In the top toolbar, click **Sync Local**.
2. The Local Agent will download and materialize the project tree into:
   - macOS / Linux: `~/AnvilProjects/<projectName>_<id>/`
   - Windows: `%USERPROFILE%\AnvilProjects\<projectName>_<id>\`
3. Click the **Folder icon** in the top toolbar to open the project directly in Finder (macOS), File Explorer (Windows), or Nautilus (Linux).

### Using the Local Terminal vs. Cloud Terminal
Anvil supports two distinct terminal modes:
- **Cloud Terminal (Remote PTY):** Runs inside the cloud sandbox container. Great for quick zero-setup execution.
- **Local Shell (Desktop Agent):** Runs directly on your computer's OS with your local compilers, Node/Python interpreters, and local Git credentials.
  - On macOS: `$SHELL` or `/bin/zsh`
  - On Windows: `PowerShell.exe` or `cmd.exe`
  - On Linux: `$SHELL` or `/bin/bash`
- In the right-hand **Shells sidebar**, click **+ Local** to spawn a local OS shell or **+ (Plus)** to spawn a cloud sandbox shell.

---

## 5. Automatic Updates

Anvil Desktop checks for updates automatically on launch through GitHub Releases.
- **Update Check:** Click **Help** > **Check for Updates...** in the application menu.
- **Update Notification:** When a new version is detected, a green pill badge appears in the top header: `Update v1.x.x Ready`.
- **Installation:** Click the update notification to download and restart Anvil with the latest version. Unsaved editor edits remain protected.

---

## 6. Troubleshooting & FAQ

| Problem | Cause | Solution |
|---------|-------|----------|
| `"App is damaged and can’t be opened"` (macOS) | Quarantine attribute on downloaded DMG | In terminal run: `xattr -cr /Applications/Anvil.app` |
| Port 4001 connection error | Local backend not reachable or offline | Verify your network connection or configure `ANVIL_SERVER_URL` |
| Local terminal displays `cmd.exe` instead of PowerShell (Windows) | System default `COMSPEC` | Set environment variable `SHELL=powershell.exe` or launch PowerShell from inside the shell |
| Live preview pane displays blank screen | Capability token timeout | Click the **Reload** button in the preview pane |
| Local git operations fail | `git` is not installed on system PATH | Install Git: `xcode-select --install` (macOS), [Git for Windows](https://git-scm.com), or `sudo apt install git` (Linux) |
