<p align="center">
  <img src="docs/images/banner.svg" alt="Anvil — Collaborative Cloud Workspace Banner" width="100%" />
</p>

<p align="center">
  <a href="https://github.com/TarunRaghav402/Anvil/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/TarunRaghav402/Anvil/ci.yml?branch=main&label=CI&style=flat-square&color=007acc" alt="CI Status" /></a>
  <a href="https://github.com/TarunRaghav402/Anvil/actions/workflows/desktop-release.yml"><img src="https://img.shields.io/github/actions/workflow/status/TarunRaghav402/Anvil/desktop-release.yml?label=Desktop%20Release&style=flat-square&color=007acc" alt="Desktop Release Workflow" /></a>
  <a href="https://github.com/TarunRaghav402/Anvil/releases"><img src="https://img.shields.io/github/v/release/TarunRaghav402/Anvil?style=flat-square&color=10b981&label=Releases" alt="GitHub Releases" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-4ec9b0?style=flat-square" alt="License: MIT" /></a>
  <img src="https://img.shields.io/badge/Node.js-22%20LTS%20(%3E%3D20)-339933?style=flat-square" alt="Node.js LTS" />
  <img src="https://img.shields.io/badge/Electron-33.4.11-47848f?style=flat-square" alt="Electron 33.4.11" />
  <img src="https://img.shields.io/badge/Platforms-macOS%20%7C%20Windows%20%7C%20Linux-569cd6?style=flat-square" alt="Platforms: macOS, Windows, Linux" />
</p>

**Anvil** is a real-time collaborative IDE, shared workspace platform, and cross-platform Electron desktop application styled after Visual Studio Code. Programmers, designers, animators, and testers can edit code together with live multi-cursors, inspect sprites/audio/fonts, run commands in a cloud sandbox or local OS terminal, manage workspace storage backed by Google Drive, preview live HTML apps, and commit directly to GitHub.

---

## Quick Start

> **Release Availability Notice:** No pre-built desktop installers are currently published under [GitHub Releases](https://github.com/TarunRaghav402/Anvil/releases) yet. Once the first `v*` release tag is pushed or the release workflow runs, download the installer matching your operating system from the [Anvil Releases page](https://github.com/TarunRaghav402/Anvil/releases). To package installers on your own machine right now, skip ahead to **[Build from Source](#build-from-source)**.

### macOS

**Architecture Compatibility:**

- **Apple Silicon (`arm64` — M1, M2, M3, M4+):** Recommended native build (`Anvil-<version>-arm64.dmg`).
- **Intel (`x64`):** Native Intel build (`Anvil-<version>.dmg`). Apple Silicon Macs can also run the Intel build under Rosetta 2, though using the native Apple Silicon DMG avoids emulation overhead.
- Not sure which Mac you have? Open the **Apple menu () → About This Mac**: if **Chip** lists `Apple M1/M2/M3/M4`, download the `arm64` DMG; if **Processor** lists `Intel`, download the standard Intel `.dmg`.

**Installation Steps:**

1. Open [GitHub Releases](https://github.com/TarunRaghav402/Anvil/releases) and download your Mac installer placeholder:
   - Apple Silicon: `Anvil-<version>-arm64.dmg` (e.g., `Anvil-1.0.0-arm64.dmg`)
   - Intel: `Anvil-<version>.dmg` (e.g., `Anvil-1.0.0.dmg`)
   - _(Portable `.zip` archives are also configured: `Anvil-<version>-arm64-mac.zip` / `Anvil-<version>-mac.zip`.)_
2. Double-click the downloaded `.dmg` file to open the disk image window.
3. Drag the **Anvil** application icon into the **Applications** folder shortcut shown in the window.
4. Eject the mounted disk image from Finder, then launch **Anvil** from **Applications** or Spotlight.

**First-Launch Security Instructions (If Unsigned):**

- Because Apple Developer signing secrets are optional in the release pipeline, unsigned or ad-hoc builds trigger macOS Gatekeeper on first launch (`"Anvil cannot be opened because the developer cannot be verified"`):
  1. **Recommended (GUI):** Open Finder → **Applications**, right-click (or **Control-click**) `Anvil.app`, select **Open**, and click **Open** in the confirmation prompt. Alternatively, go to **System Settings → Privacy & Security → Security** and click **Open Anyway**.
  2. **If macOS says the app is "damaged and can't be opened":** Remove the Finder download quarantine flag in Terminal:
     ```bash
     xattr -cr /Applications/Anvil.app
     ```

### Windows

**Supported Architecture:** Windows 10 and Windows 11 (64-bit `x64`).

**Installation Steps:**

1. Open [GitHub Releases](https://github.com/TarunRaghav402/Anvil/releases) and download the NSIS installer:
   - 64-bit Installer: `Anvil Setup <version>.exe` (e.g., `Anvil Setup 1.0.0.exe`).
2. Double-click `Anvil Setup <version>.exe` to launch the interactive installation wizard (`oneClick` is disabled so you can review options).
3. Choose the installation folder when prompted (or leave the default `%LOCALAPPDATA%\Programs\Anvil`) and proceed through the wizard.
4. Complete the setup — the installer automatically creates both a **Desktop shortcut** (`Anvil`) and a **Start Menu shortcut** (`Anvil`).
5. Click **Finish** to start Anvil immediately, or double-click the **Anvil** icon on your Desktop / Start Menu later.

**Windows Defender SmartScreen (If Unsigned):**

- If Microsoft Defender SmartScreen displays a blue warning (`"Windows protected your PC"`):
  1. Click **More info**.
  2. Verify the installer filename matches the downloaded release asset (`Anvil Setup <version>.exe`).
  3. Click **Run anyway** to start the setup wizard.

### Linux

**Supported Installer Formats:**
- **AppImage (`x64`):** `Anvil-<version>.AppImage` (e.g., `Anvil-1.0.0.AppImage`)
- **Debian/Ubuntu DEB (`amd64`):** `anvil_<version>_amd64.deb` (e.g., `anvil_1.0.0_amd64.deb`)

_(RPM, Snap, Flatpak, and `arm64` installers are not currently provided.)_

**System Dependencies:**

- **AppImage:** Requires FUSE 2. Install with:
  ```bash
  # Ubuntu 22.04 / Debian 12
  sudo apt update && sudo apt install -y libfuse2

  # Ubuntu 24.04+
  sudo apt update && sudo apt install -y libfuse2t64
  ```

- **DEB package:** `apt` will automatically pull required libraries (GTK 3, NSS, etc.). Ensure `git` is installed for local repository features:
  ```bash
  sudo apt install -y git
  ```

**Installation Options**

1. **Run the AppImage directly**
   ```bash
   chmod +x Anvil-<version>.AppImage
   ./Anvil-<version>.AppImage
   ```
   _If FUSE mounts are blocked, use:_
   ```bash
   ./Anvil-<version>.AppImage --appimage-extract-and-run
   ```
   _For Chromium sandbox errors, add `--no-sandbox`._

2. **Install the DEB package**
   ```bash
   sudo apt install ./anvil_<version>_amd64.deb
   ```

**Launching Anvil**

- After installation, start Anvil from your desktop launcher or run `anvil` in a terminal.
- For first‑time sign‑in, session‑code entry, and local agent usage, see [docs/QUICK_START.md](docs/QUICK_START.md).

**Downloading the installers**

Visit the GitHub Releases page:
https://github.com/TarunRaghav402/Anvil/releases

Select the asset matching your Linux architecture (`AppImage` or `deb`). Replace `<version>` with the released version number (e.g., `1.0.0`).

**Note:** No release has been published yet; once a `vX.Y.Z` tag is pushed, the assets will appear automatically.


**Supported Installer Formats Only:**

Per `electron-builder.yml`, Anvil builds **64-bit (`x64` / `amd64`)** Linux packages in **two formats only**:

- **AppImage (`x64`):** `Anvil-<version>.AppImage` (e.g., `Anvil-1.0.0.AppImage`)
- **Debian / Ubuntu DEB (`amd64`):** `anvil_<version>_amd64.deb` (e.g., `anvil_1.0.0_amd64.deb`)

_(RPM, Snap, Flatpak, and Linux `arm64` installers are not currently configured.)_

**System Dependencies:**

- **For AppImage:** Requires FUSE 2 (`libfuse2` on Ubuntu 22.04 / Debian 12, or `libfuse2t64` on Ubuntu 24.04+):
  ```bash
  # Ubuntu 22.04 / Debian 12
  sudo apt update && sudo apt install -y libfuse2

  # Ubuntu 24.04+
  sudo apt update && sudo apt install -y libfuse2t64
  ```
- **For Desktop / Local Git & Minimal Systems:** Installing via `apt` resolves Chromium/Electron shared runtime libraries automatically (on headless/minimal setups ensure `libgtk-3-0`, `libnss3`, `libgbm1`, and `libasound2` or `libasound2t64` are available). Install `git` if you use Anvil's local repository workflow (`sudo apt install -y git`).

**Option A — Run AppImage:**

```bash
chmod +x Anvil-<version>.AppImage
./Anvil-<version>.AppImage
```

_(If your container or kernel blocks FUSE mounts, run `./Anvil-<version>.AppImage --appimage-extract-and-run`. If Chromium fails with a SUID sandbox error on older kernels, pass `--no-sandbox`.)_

**Option B — Install DEB Package (Ubuntu / Debian / Linux Mint):**

```bash
sudo apt install ./anvil_<version>_amd64.deb
```

**Launch on Linux:**

- Open **Anvil** from your desktop application launcher, or run `anvil` in a terminal.

For post-install sign-in, session codes, and Local Anvil Agent usage, see [docs/QUICK_START.md](docs/QUICK_START.md).

---

## GitHub Releases

- **Releases Page:** [https://github.com/TarunRaghav402/Anvil/releases](https://github.com/TarunRaghav402/Anvil/releases)
- **Release Workflow:** [`.github/workflows/desktop-release.yml`](.github/workflows/desktop-release.yml)
- **Electron Builder Config:** [`electron-builder.yml`](electron-builder.yml)
- **Package Version:** `1.0.0` (defined in root [`package.json`](package.json), [`desktop/package.json`](desktop/package.json), and [`appConfig.ts`](appConfig.ts))

> **Current Status:** Inspected `https://api.github.com/repos/TarunRaghav402/Anvil/releases` and repository tags (`git tag -l`) — **no GitHub Releases or `v*` tags have been published yet**. The filenames below are verified directly against `electron-builder.yml` (`productName: Anvil`, `name: anvil`) and `.github/workflows/desktop-release.yml` (`--publish never` + `softprops/action-gh-release@v2`). Do not hardcode direct download links until a release tag is published.

### Expected Release Artifacts (`<version>` = e.g. `1.0.0`)

| Operating System | Architecture             | Target     | Expected Artifact Filename      | Checksum / Metadata                  |
| ---------------- | ------------------------ | ---------- | ------------------------------- | ------------------------------------ |
| **macOS**        | Apple Silicon (`arm64`)  | `dmg`      | `Anvil-<version>-arm64.dmg`     | `SHA256SUMS.txt`                     |
| **macOS**        | Intel (`x64`)            | `dmg`      | `Anvil-<version>.dmg`           | `SHA256SUMS.txt`                     |
| **macOS**        | Apple Silicon (`arm64`)  | `zip`      | `Anvil-<version>-arm64-mac.zip` | `latest-mac.yml`, `SHA256SUMS.txt`   |
| **macOS**        | Intel (`x64`)            | `zip`      | `Anvil-<version>-mac.zip`       | `latest-mac.yml`, `SHA256SUMS.txt`   |
| **Windows**      | 64-bit (`x64`)           | `nsis`     | `Anvil Setup <version>.exe`     | `latest.yml`, `SHA256SUMS.txt`       |
| **Linux**        | 64-bit (`x64`)           | `AppImage` | `Anvil-<version>.AppImage`      | `latest-linux.yml`, `SHA256SUMS.txt` |
| **Linux**        | 64-bit (`amd64` / `x64`) | `deb`      | `anvil_<version>_amd64.deb`     | `latest-linux.yml`, `SHA256SUMS.txt` |

### What Needs to Be Configured to Publish a Release

1. **Align Release Versions:** Keep `"version"` matching across [`package.json`](package.json), [`desktop/package.json`](desktop/package.json), [`backend/package.json`](backend/package.json), [`frontend/package.json`](frontend/package.json), and [`appConfig.ts`](appConfig.ts) (`APP_VERSION`).
2. **Optional Code Signing & Notarization Secrets** (in **GitHub Repository Settings → Secrets and variables → Actions**):
   - **macOS:** `MAC_CERTIFICATE` (base64 `.p12`), `MAC_CERTIFICATE_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`.
   - **Windows:** `WIN_CSC_LINK` (base64 `.pfx`), `WIN_CSC_KEY_PASSWORD`.
   - _(If omitted, `.github/workflows/desktop-release.yml` still packages unsigned installers for testing.)_
3. **Trigger the Release Workflow:**
   - Push a version tag:
     ```bash
     git tag -a v1.0.0 -m "Release v1.0.0"
     git push origin v1.0.0
     ```
   - Or trigger **Actions → Desktop Release → Run workflow** manually in GitHub (`publish_release: true`).
4. **Release Pipeline Output:** `desktop-release.yml` runs `verify` (`lint`, `typecheck`, tests, builds across workspaces), builds macOS (`macos-latest`), Windows (`windows-latest`), and Linux (`ubuntu-latest`), consolidates installers + `latest*.yml` + `SHA256SUMS.txt`, and publishes them to [GitHub Releases](https://github.com/TarunRaghav402/Anvil/releases). See [docs/RELEASE_PROCESS.md](docs/RELEASE_PROCESS.md) for the full maintainer checklist.

---

## Features

- **Cross-Platform Desktop App & Custom Protocol (`anvil://`):** Built with Electron `33.4.11`, context-isolated preload IPC (`desktop/src/preload/preload.ts`), native menus, and GitHub-backed auto-updates (`electron-updater`).
- **Workspace Storage Backed by Central Google Drive:** Each created workspace automatically creates one folder in the configured central personal Google Drive account (backend OAuth 2.0 + AES-256-GCM encrypted refresh token storage), with explicit file create/save/edit/delete sync, per-node sync locking, Drive revisions inspection, and one-click Push/Pull conflict resolution.
- **Dual Terminal Modes:** Run commands either in the **Local OS Shell** (`zsh`/`bash` on macOS & Linux, `PowerShell`/`cmd` on Windows inside `~/AnvilProjects/` via Local Anvil Agent) or in the **Sandboxed Backend Terminal** synchronized with workspace Google Drive files.
- **Real-Time Multi-Cursor Editing:** Monaco Editor + Yjs CRDTs (`y-monaco` + `y-websocket`) stream simultaneous edits and `"username · Role"` cursor labels with automatic conflict-free merging.
- **Shared Assets & Live Server Preview:** Upload and inspect sprites (`PNG`, `SVG`, `JPG`, `GIF`, `WEBP`, `ICO`), audio (`WAV`, `MP3`, `OGG`), and fonts (`WOFF`, `WOFF2`, `TTF`, `OTF`), alongside a sandboxed `<iframe>` Live Preview secured with HMAC capability tokens.
- **Team Roles, Sessions & Permissions:** Role-aware access control across workspaces and projects (`owner`/`admin`, `editor`, `viewer`) plus discipline tags (`Coder`, `Designer`, `Animator`, `Tester`) and shareable 6-character live session codes (`SESSION_HOST_GRACE_MS=30000`).
- **GitHub Integration & `.zip` Export:** Check repository status, pull, stage, commit, and push over HTTPS using volatile runtime PATs scrubbed from logs/errors, or export any project as a cross-OS `.zip` archive with Windows/macOS NFC path safety.
- **Authenticated MCP Server (`/mcp`):** Model Context Protocol endpoint verified by Firebase ID tokens or local MCP configuration for listing workspaces and project context safely.

---

## Supported Operating Systems

| Target Surface       | Operating System                   | Architecture(s)                        | Format / Notes                                                              |
| -------------------- | ---------------------------------- | -------------------------------------- | --------------------------------------------------------------------------- |
| **Desktop App**      | macOS 12+ (recommended)            | `arm64` (Apple Silicon), `x64` (Intel) | `.dmg` installer, `.zip` archive                                            |
| **Desktop App**      | Windows 10 / 11                    | `x64` (64-bit)                         | NSIS `.exe` installer                                                       |
| **Desktop App**      | Linux (Ubuntu, Debian, etc.)       | `x64` / `amd64` (64-bit)               | `.AppImage`, `.deb`                                                         |
| **Web Client**       | Modern Chromium / Firefox / Safari | Any                                    | Served via Vite (`:5173`) in dev or `frontend/dist`                         |
| **Dev & Build Host** | macOS, Windows, Linux              | `arm64` / `x64`                        | Verified across `ubuntu-latest`, `windows-latest`, `macos-latest` CI matrix |

---

## System Requirements

### Desktop App (End Users)

- **Operating System:** macOS (Apple Silicon `arm64` or Intel `x64`), Windows 10/11 (`x64`), or 64-bit Linux (`x64` / `amd64`)
- **Memory & Storage:** At least 4 GB RAM (8 GB recommended for Monaco + multiple terminals) and ~500 MB free disk space
- **Connectivity:** Reachable Anvil backend URL (defaults to `http://127.0.0.1:4001`, override via `ANVIL_SERVER_URL` / `ANVIL_WS_URL`)
- **Linux Runtime Libraries:** `libfuse2` (or `libfuse2t64` on Ubuntu 24.04+) for AppImage; standard desktop GTK3/NSS/ALSA libs (`apt install ./anvil_*.deb` resolves them automatically); optional `git` on `PATH` for local Git actions

### Building from Source & Running Local Backend + Emulators

1. **Node.js:** `>= 20.0.0` (`.nvmrc` and CI pin **Node.js 22 LTS**) and **npm** `>= 10`
2. **Git:** `>= 2.30`
3. **Java JDK 21+:** Required by `firebase-tools` (`^15.37.0`) for the Firebase Local Emulator Suite (Auth, Storage, Data Connect / PGlite)
4. **gitleaks:** Recommended locally so `npm run secrets:scan` and `.githooks/pre-commit` run full secret detection

OS-specific toolchain install guides:

- [macOS Setup Guide](docs/setup-macos.md)
- [Windows Setup Guide](docs/setup-windows.md)
- [Linux Setup Guide](docs/setup-linux.md)

---

## Development Setup

### 1. Clone the Repository & Create Config Files

```bash
git clone https://github.com/TarunRaghav402/Anvil.git
cd Anvil
```

Copy the environment and Firebase templates (**never commit `.env` or `.firebaserc`**):

**macOS & Linux:**

```bash
cp .env.example .env
cp .firebaserc.example .firebaserc
```

**Windows (PowerShell):**

```powershell
Copy-Item .env.example .env
Copy-Item .firebaserc.example .firebaserc
```

_(`.env.example` works out of the box with local Firebase Emulators (`USE_FIREBASE_EMULATORS=true`).)_

### 2. Install Dependencies

```bash
npm install
```

`npm install` runs the root `prepare` script (`node scripts/setup-hooks.mjs`), which configures `git config core.hooksPath .githooks` so the cross-platform pre-commit secret guard runs on every commit.

### 3. Start Emulators, Backend & Frontend

```bash
npm run dev
```

This launches concurrently (`scripts/run-emulators.mjs` + workspace dev scripts):

- **Firebase Emulator UI:** `http://127.0.0.1:4002` (Auth `:9100`, Storage `:9199`, Data Connect `:9399`, PGlite `:5432`)
- **Backend API & WebSocket Server:** `http://127.0.0.1:4001`
- **Frontend Vite Dev Server:** `http://localhost:5173`

Once emulators are ready, open a second terminal in the repo root to seed starter accounts and sample projects:

```bash
npm run seed
```

Seeded local accounts:

- `alice@anvil.local` / `AnvilTest!123`
- `bob@anvil.local` / `AnvilTest!123`

To also launch the **Electron desktop shell** against your running dev stack:

```bash
npm run dev:desktop
```

### 4. Available Verification Commands

```bash
npm run lint           # ESLint across all workspaces
npm run typecheck      # TypeScript --noEmit (backend, frontend, desktop)
npm run format:check   # Prettier formatting check
npm test               # Backend (node:test), Frontend (Vitest), Desktop (node:test)
npm run test:desktop   # Desktop-only unit tests
npm run test:e2e       # End-to-end Firebase Emulator integration test
npm run secrets:scan   # Gitleaks secret scan across repo files
```

### 5. Environment Variables Reference

All configuration lives in root `.env` (see [`.env.example`](.env.example) for full inline comments):

| Variable                            | Required     | Scope    | Description                                               | Default / Example Placeholder                             |
| ----------------------------------- | ------------ | -------- | --------------------------------------------------------- | --------------------------------------------------------- |
| `NODE_ENV`                          | Optional     | Backend  | Runtime mode (`development`, `test`, `production`)        | `development`                                             |
| `PORT`                              | Optional     | Backend  | Express + Socket.io + Yjs port                            | `4001`                                                    |
| `FRONTEND_ORIGIN`                   | Optional     | Backend  | Allowed CORS and preview `frame-ancestors` origin         | `http://localhost:5173`                                   |
| `FIREBASE_PROJECT_ID`               | **Required** | Backend  | Firebase project ID (`demo-*` for local emulators)        | `demo-anvil`                                              |
| `FIREBASE_STORAGE_BUCKET`           | **Required** | Backend  | Cloud Storage bucket name                                 | `demo-anvil.firebasestorage.app`                          |
| `USE_FIREBASE_EMULATORS`            | Optional     | Backend  | `"true"` to route Admin SDK to local emulators            | `true`                                                    |
| `FIREBASE_AUTH_EMULATOR_HOST`       | Conditional  | Backend  | Auth emulator `host:port`                                 | `127.0.0.1:9099`                                          |
| `FIREBASE_STORAGE_EMULATOR_HOST`    | Conditional  | Backend  | Storage emulator `host:port`                              | `127.0.0.1:9199`                                          |
| `DATA_CONNECT_EMULATOR_HOST`        | Conditional  | Backend  | Data Connect emulator `host:port`                         | `127.0.0.1:9399`                                          |
| `GOOGLE_APPLICATION_CREDENTIALS`    | Conditional  | Backend  | Path to service account JSON (prod outside GCP)           | `""`                                                      |
| `FIREBASE_SERVICE_ACCOUNT_JSON`     | Conditional  | Backend  | Inline service account JSON (alternative for PaaS)        | `""`                                                      |
| `GOOGLE_DRIVE_ENABLED`              | Optional     | Backend  | Central Google Drive toggle (`auto`, `true`, `false`)     | `auto`                                                    |
| `GOOGLE_DRIVE_CLIENT_ID`            | Conditional  | Backend  | Google Cloud Web OAuth Client ID for central Drive        | `""`                                                      |
| `GOOGLE_DRIVE_CLIENT_SECRET`        | Conditional  | Backend  | Google Cloud Web OAuth Client Secret                      | `""`                                                      |
| `GOOGLE_DRIVE_REDIRECT_URI`         | Conditional  | Backend  | Authorized callback URI in Google Cloud Console           | `http://localhost:4001/api/google-drive/oauth/callback`   |
| `GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY` | Conditional  | Backend  | AES-256-GCM key for encrypted refresh tokens              | `""`                                                      |
| `PREVIEW_TOKEN_SECRET`              | **Required** | Backend  | HMAC secret (`>= 16` chars) for preview capability tokens | `replace-with-random-32-char-secret-change-in-production` |
| `SESSION_HOST_GRACE_MS`             | Optional     | Backend  | Host disconnect grace window in milliseconds              | `30000`                                                   |
| `ENABLE_PAID_TIERS`                 | Optional     | Backend  | Paid/persistent tier toggle (`false` = free mode only)    | `false`                                                   |
| `YJS_SAVE_DEBOUNCE_MS`              | Optional     | Backend  | Debounce delay before flushing Yjs state to SQL           | `2000`                                                    |
| `MAX_UPLOAD_SIZE_MB`                | Optional     | Backend  | Max uploaded binary asset size (1–100 MB)                 | `15`                                                      |
| `GIT_TIMEOUT_MS`                    | Optional     | Backend  | Timeout (ms) for Git commands                             | `60000`                                                   |
| `ANVIL_SERVER_URL`                  | Optional     | Desktop  | Override backend HTTP URL for Electron client             | `http://127.0.0.1:4001`                                   |
| `ANVIL_WS_URL`                      | Optional     | Desktop  | Override backend WebSocket URL for Electron client        | `ws://127.0.0.1:4001`                                     |
| `VITE_API_URL`                      | Optional     | Frontend | REST API base URL in frontend build                       | `http://localhost:4001`                                   |
| `VITE_WS_URL`                       | Optional     | Frontend | WebSocket base URL for `/yjs` in frontend build           | `ws://localhost:4001`                                     |
| `VITE_USE_EMULATORS`                | Optional     | Frontend | Point browser Firebase SDK to local emulators             | `true`                                                    |
| `VITE_FIREBASE_API_KEY`             | **Required** | Frontend | Firebase Web App API key (public project ID)              | `your-firebase-web-api-key`                               |
| `VITE_FIREBASE_AUTH_DOMAIN`         | **Required** | Frontend | Firebase Web Auth domain                                  | `demo-anvil.firebaseapp.com`                              |
| `VITE_FIREBASE_PROJECT_ID`          | **Required** | Frontend | Firebase Web project ID                                   | `demo-anvil`                                              |
| `VITE_FIREBASE_STORAGE_BUCKET`      | **Required** | Frontend | Firebase Web Storage bucket                               | `demo-anvil.firebasestorage.app`                          |
| `VITE_FIREBASE_APP_ID`              | **Required** | Frontend | Firebase Web App ID                                       | `your-firebase-web-app-id`                                |

---

## Build from Source

To compile production code or generate desktop installers locally (requires prerequisites from [System Requirements](#system-requirements) and an initialized `.env` copied from `.env.example`):

```bash
# 1. Install all workspace dependencies
npm install

# 2. Compile backend, frontend, and desktop bundles
npm run build
# (Or compile only frontend + Electron desktop main/preload/agent:)
npm run build:desktop

# 3. Verify everything passes before packaging
npm run typecheck && npm test
```

### Package Local Desktop Installers (`release/`)

```bash
# Unpacked directory bundle for fast local inspection
npm run pack:desktop

# Platform installer(s) for your current OS (written to ./release/)
npm run dist:desktop

# Or target a specific OS from desktop workspace scripts:
npm --workspace=desktop run dist:mac     # Builds on macOS (.dmg + .zip for arm64 & x64)
npm --workspace=desktop run dist:win     # Builds NSIS .exe (x64)
npm --workspace=desktop run dist:linux   # Builds AppImage + DEB (x64)
```

_(Note: Packaging macOS `.dmg` and `.zip` requires a macOS host. Multi-OS production packages are built automatically by `.github/workflows/desktop-release.yml`.)_

---

## Troubleshooting

| Symptom                                                                                          | Cause                                                     | Fix                                                                                                                                                |
| ------------------------------------------------------------------------------------------------ | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| **macOS:** _"Anvil cannot be opened because the developer cannot be verified"_ or _"is damaged"_ | Unsigned DMG / macOS Finder quarantine attribute          | Right-click `Anvil.app` in **Applications → Open → Open**, or run `xattr -cr /Applications/Anvil.app` in Terminal.                                 |
| **Windows:** _"Windows protected your PC"_                                                       | Unsigned installer lacks Microsoft SmartScreen reputation | Click **More info → Run anyway** after verifying the installer name.                                                                               |
| **Windows:** PowerShell blocks `npm` scripts                                                     | Restricted PowerShell execution policy                    | Run `Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned` once in PowerShell.                                                     |
| **Linux:** AppImage exits with `dlopen(): error loading libfuse.so.2`                            | FUSE 2 missing on Ubuntu 22.04+ / Debian 12+              | Install `sudo apt install libfuse2` (or `libfuse2t64` on Ubuntu 24.04+), or run `./Anvil-<version>.AppImage --appimage-extract-and-run`.           |
| **Linux:** Chromium SUID sandbox error on startup                                                | Restricted kernel unprivileged user namespaces            | Launch with `./Anvil-<version>.AppImage --no-sandbox` (or install via `.deb`).                                                                     |
| **Desktop:** Cannot reach backend (`ECONNREFUSED 127.0.0.1:4001`)                                | Local backend not started or custom server needed         | Start local stack with `npm run dev`, or set `ANVIL_SERVER_URL` and `ANVIL_WS_URL` when launching Electron.                                        |
| **Dev:** Port `5432` or `4001` already in use                                                    | Local PostgreSQL or stale Anvil/emulator process          | Run `npm run clean-dev` (`scripts/clean-dev.sh`) on macOS/Linux, or `Stop-Service postgresql*` on Windows.                                         |
| **Drive:** Google OAuth callback fails with `redirect_uri_mismatch`                              | OAuth Authorized Redirect URI mismatch                    | Ensure Google Cloud Auth Platform includes `http://localhost:4001/api/google-drive/oauth/callback` matching `GOOGLE_DRIVE_REDIRECT_URI` in `.env`. |
| **Emulators:** Firebase Data Connect or Auth emulator fails to start                             | Java JDK `< 21` or missing JDK                            | Install OpenJDK 21+ (`java -version`) and confirm `JAVA_HOME` is configured.                                                                       |

---

## Architecture & Visual Walkthrough

![Anvil Architecture](docs/images/architecture.svg)

```mermaid
flowchart LR
  Client["Desktop (Electron) / Browser (React + Monaco + Yjs)"]
  Backend["Backend (Express + Socket.io + Terminal + MCP)"]
  YjsWS["Yjs WebSocket Server"]
  Auth["Firebase Auth"]
  SQL["Data Connect (PostgreSQL / PGlite)"]
  Storage["Firebase Storage"]
  Drive["Central Google Drive (OAuth 2.0)"]
  GitHub["GitHub Remote"]

  Client <-->|"REST + Socket.io"| Backend
  Client <-->|"CRDT /yjs/*"| YjsWS
  Client -->|"JWT ID Token"| Auth
  Backend -->|"Verify Token"| Auth
  Backend <-->|"GraphQL Admin SDK"| SQL
  YjsWS <-->|"Hydrate & Debounced Flush"| SQL
  Backend <-->|"Binary Assets"| Storage
  Backend <-->|"Workspace Files & Revisions"| Drive
  Backend -->|"Runtime PAT Git Sync"| GitHub
```

<details>
<summary>Team Workflow, Session Lifecycle & Collaborator Diagrams</summary>

![Anvil Team Workflow](docs/images/workflow.svg)

![Anvil Session Lifecycle](docs/images/session-lifecycle.svg)

```mermaid
stateDiagram-v2
  [*] --> SoloWorkspace: Project Created
  SoloWorkspace --> ActiveSession: Host clicks Start Session (6-char code)
  ActiveSession --> ActiveSession: Host refreshes (< 30s grace)
  ActiveSession --> GraceTimer: Host disconnects
  GraceTimer --> ActiveSession: Host reconnects (< 30s)
  GraceTimer --> SessionEnded: 30s grace timeout expires
  ActiveSession --> SessionEnded: Host clicks End Session
  SessionEnded --> SoloWorkspace: Yjs flushed, code invalidated, guests kicked (403)
```

![Anvil Collaborator Roles](docs/images/roles.svg)

</details>

---

## Project Structure

```text
anvil/
├── .env.example                 # Documented environment variable template
├── .firebaserc.example          # Firebase CLI project alias template
├── .gitignore                   # Ignore rules for secrets, DBs, build/installer/crash artifacts
├── .gitattributes               # Cross-OS LF/CRLF line ending and binary file rules
├── .gitleaks.toml               # Secret scanner allowlists for templates and fixtures
├── .githooks/pre-commit         # Pre-commit secret guard entry point (Node)
├── .github/workflows/           # CI (ci.yml) and multi-OS installer release (desktop-release.yml)
├── appConfig.ts                 # Shared app version, team roles, and project templates
├── electron-builder.yml         # macOS, Windows, and Linux packaging configuration
├── firebase.json                # Firebase Local Emulator Suite config
├── storage.rules                # Firebase Storage security rules
├── dataconnect/                 # PostgreSQL schema and server GraphQL connectors
├── scripts/                     # Emulator runner, secret scan, clean-dev, hook installer
├── docs/                        # Setup guides, architecture, quick start, release process, SVGs
├── backend/                     # Express API, Yjs WS, Drive sync, Sandboxed Terminal, Git & MCP
├── desktop/                     # Electron main/preload, Local Agent, icons & entitlements
└── frontend/                    # React + Vite + Monaco + Yjs collaborative workbench UI
```

---

## Security

- **Credentials Isolation:** `.env`, `.firebaserc`, service account JSON files, signing certificates (`.pem`, `.key`, `.p12`, `.pfx`), local databases, and encrypted OAuth refresh tokens stay on the server/developer machine and are never bundled into frontend code or committed to Git.
- **GitHub PAT Handling:** Personal Access Tokens entered in the Source Control panel remain strictly in volatile memory during the command and are scrubbed from error logs.
- **Reporting Vulnerabilities:** See [SECURITY.md](SECURITY.md) and [docs/security.md](docs/security.md).

---

## Contributing

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) and follow our [Code of Conduct](CODE_OF_CONDUCT.md) before opening a pull request.

## License

Licensed under the [MIT License](LICENSE) (`Copyright (c) 2026 Tarun Raghav`).

## Acknowledgements

Built with [Electron](https://www.electronjs.org/), [Monaco Editor](https://microsoft.github.io/monaco-editor/), [Yjs](https://docs.yjs.dev/), [Socket.io](https://socket.io/), [Express](https://expressjs.com/), [React](https://react.dev/), [Tailwind CSS](https://tailwindcss.com/), and [Firebase](https://firebase.google.com/).
