# Anvil Desktop — Versioning & Release Process

This document defines the formal release process for building, signing, and publishing **Anvil Desktop** across macOS, Windows, and Linux via GitHub Releases.

---

## 1. Semantic Versioning Strategy

Anvil uses [Semantic Versioning (SemVer)](https://semver.org/):

```
v<MAJOR>.<MINOR>.<PATCH>
```

- **`PATCH` (e.g. `v1.0.1`)**: Backward-compatible bug fixes, security patches, styling updates.
- **`MINOR` (e.g. `v1.1.0`)**: Backward-compatible new features (e.g., new local agent capabilities, language support, new sidebar views).
- **`MAJOR` (e.g. `v2.0.0`)**: Breaking changes or major architectural redesigns.

---

## 2. Pre-Release Verification Checklist

Before creating a release tag, verify that all workspaces build and pass their test suites cleanly on your machine:

```bash
# 1. Check working directory status
git status

# 2. Run secret scan to prevent credential leaks
npm run secrets:scan

# 3. Lint the codebase
npm run lint

# 4. Typecheck all workspaces (backend, frontend, desktop)
npm run typecheck

# 5. Run full test suite (backend, frontend, desktop)
npm test

# 6. Verify production frontend build
npm --workspace=frontend run build

# 7. Verify desktop compilation
npm --workspace=desktop run build
```

---

## 3. Creating a Release Tag

1. Update the version number consistently in:
   - `package.json` (`"version": "1.0.0"`)
   - `frontend/package.json` (`"version": "1.0.0"`)
   - `backend/package.json` (`"version": "1.0.0"`)
   - `desktop/package.json` (`"version": "1.0.0"`)
   - `appConfig.ts` (`APP_VERSION = "1.0.0"`)

2. Commit the version bump:
   ```bash
   git add package.json frontend/package.json backend/package.json desktop/package.json appConfig.ts package-lock.json
   git commit -m "chore(release): bump version to v1.0.0"
   ```

3. Tag the commit with the release version:
   ```bash
   git tag -a v1.0.0 -m "Release v1.0.0: Initial Desktop Release"
   ```

4. Push the commit and tag to GitHub:
   ```bash
   git push origin main
   git push origin v1.0.0
   ```

---

## 4. Automated Multi-Platform Release Pipeline

Pushing tag `v*` automatically triggers the **GitHub Actions Desktop Release Workflow** (`.github/workflows/desktop-release.yml`):

```mermaid
flowchart TD
    Tag["Push Tag v1.0.0"] --> Verify["1. Verify & Test (ubuntu-latest)\nLint · Typecheck · 46 Unit Tests"]
    Verify --> Mac["2a. Build macOS (macos-latest)\nDMG & ZIP · arm64 + x64"]
    Verify --> Win["2b. Build Windows (windows-latest)\nNSIS EXE · x64"]
    Verify --> Linux["2c. Build Linux (ubuntu-latest)\nAppImage & DEB · x64"]
    Mac --> Release["3. Consolidate & Publish GitHub Release\nChecksums · Release Notes · Assets"]
    Win --> Release
    Linux --> Release
```

### Generated Artifacts
| Operating System | File Name | Format |
|------------------|-----------|--------|
| **macOS (Apple Silicon)** | `Anvil-1.0.0-arm64.dmg` | Disk Image Installer |
| **macOS (Apple Silicon)** | `Anvil-1.0.0-arm64-mac.zip` | Portable Archive |
| **macOS (Intel)** | `Anvil-1.0.0-x64.dmg` | Disk Image Installer |
| **macOS (Intel)** | `Anvil-1.0.0-x64-mac.zip` | Portable Archive |
| **Windows** | `Anvil-Setup-1.0.0.exe` | NSIS Full Installer |
| **Linux (Universal)** | `Anvil-1.0.0.AppImage` | Portable Binary |
| **Linux (Debian/Ubuntu)**| `anvil_1.0.0_amd64.deb` | Debian Package |
| **Checksums** | `SHA256SUMS.txt` | Cryptographic Verification |
| **Auto-Update Feeds** | `latest-mac.yml`, `latest.yml`, `latest-linux.yml` | Update Metadata |

---

## 5. Code Signing & Secrets Configuration

For production distribution without OS security warnings, configure the following secrets in **GitHub Repository Settings** > **Secrets and variables** > **Actions**:

### macOS (Apple Developer ID)
- `MAC_CERTIFICATE`: Base64 encoded string of your Apple Developer ID Application `.p12` certificate.
  ```bash
  base64 -i DeveloperIDApplication.p12 | pbcopy
  ```
- `MAC_CERTIFICATE_PASSWORD`: Password for the `.p12` certificate.
- `APPLE_ID`: Your Apple Developer Apple ID email.
- `APPLE_APP_SPECIFIC_PASSWORD`: App-specific password generated from [appleid.apple.com](https://appleid.apple.com).
- `APPLE_TEAM_ID`: Your 10-character Apple Developer Team ID.

### Windows (Authenticode Certificate)
- `WIN_CSC_LINK`: Base64 encoded string of your code-signing certificate (`.pfx` file).
- `WIN_CSC_KEY_PASSWORD`: Password for the `.pfx` certificate.

*Note: If signing secrets are omitted, electron-builder automatically produces unsigned packages for testing and development.*

---

## 6. Verifying Automatic Updates

1. Anvil Desktop uses `electron-updater` targeting GitHub Releases repository `TarunRaghav402/Anvil`.
2. When a GitHub Release is published with `latest-mac.yml`, `latest.yml`, or `latest-linux.yml`, installed applications will detect the update during startup.
3. Users receive an inline prompt to download and restart to apply updates without disrupting active editing sessions.
