# Install Guide (Illustrated)

## macOS
![macOS Screenshot](file:///Users/tarunraghav/.gemini/antigravity/brain/7b8d2923-83ab-4874-89d0-3b8e7dc0b8b9/.user_uploaded/media_1796030220292_33ea32cf.jpg)
- Download `Anvil-<version>-arm64.dmg` (Apple Silicon) or `Anvil-<version>.dmg` (Intel).
- Drag the app onto **Applications**.
- Open via Spotlight; macOS may ask “Open Anyway” for unsigned apps.

## Windows
![Windows Installer](file:///Users/tarunraghav/.gemini/antigravity/brain/7b8d2923-83ab-4874-89d0-3b8e7dc0b8b9/.user_uploaded/media_1796030220292_33ea32cf.jpg)
- Run `Anvil Setup <version>.exe`.
- Follow the wizard, accept optional Git/WebView2 installation prompts.
- Launch from Start Menu or Desktop shortcut.

## Linux
### Arch Linux
- Install the AppImage: `chmod +x Anvil-<version>.AppImage && ./Anvil-<version>.AppImage`.
- Ensure `libfuse2` is present (`pacman -S libfuse2`).

### Ubuntu / Debian
- Install DEB: `sudo apt install ./anvil_<version>_amd64.deb`.
- Dependencies (`libfuse2`, GTK, etc.) are installed automatically.

### Kali Linux
- Use the AppImage method (same as Arch). Ensure `libfuse2` (`apt install libfuse2`).

> All installers auto‑install required runtime libraries and will guide you through Google Drive / Firebase sign‑in on first launch.
