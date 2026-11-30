import { app, BrowserWindow } from "electron";
import type { AppUpdater, UpdateInfo } from "electron-updater";
import {
  UpdateInfoPayload,
  UpdateProgressPayload,
  UpdateStatus,
} from "../shared/desktopTypes";

function getAutoUpdater(): AppUpdater | null {
  try {
    // Dynamically require electron-updater with graceful fallback
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("electron-updater");
    return mod?.autoUpdater || null;
  } catch (err) {
    console.warn("[Anvil AutoUpdater] electron-updater module not available:", err);
    return null;
  }
}

export class AutoUpdateManager {
  private currentStatus: UpdateStatus = "idle";
  private latestInfo?: UpdateInfoPayload;
  private lastError?: string;
  private mainWindow: BrowserWindow | null = null;
  private updater: AppUpdater | null = null;

  constructor() {
    this.updater = getAutoUpdater();
    if (this.updater) {
      this.updater.autoDownload = false;
      this.updater.autoInstallOnAppQuit = true;
      this.setupListeners();
    } else {
      this.currentStatus = "not-available";
    }
  }

  public setMainWindow(window: BrowserWindow | null): void {
    this.mainWindow = window;
  }

  private emitStatus(status: UpdateStatus, info?: UpdateInfoPayload, error?: string): void {
    this.currentStatus = status;
    if (info) this.latestInfo = info;
    if (error) this.lastError = error;

    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.webContents.send("anvil:update:status", {
        status,
        info: this.latestInfo,
        error: this.lastError,
      });
    }
  }

  private emitProgress(progress: UpdateProgressPayload): void {
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.webContents.send("anvil:update:progress", progress);
    }
  }

  private setupListeners(): void {
    if (!this.updater) return;

    this.updater.on("checking-for-update", () => {
      this.emitStatus("checking");
    });

    this.updater.on("update-available", (info: UpdateInfo) => {
      const payload: UpdateInfoPayload = {
        version: info.version,
        releaseDate: info.releaseDate,
        releaseNotes: typeof info.releaseNotes === "string" ? info.releaseNotes : null,
      };
      this.emitStatus("available", payload);
    });

    this.updater.on("update-not-available", (info: UpdateInfo) => {
      const payload: UpdateInfoPayload = {
        version: info.version,
        releaseDate: info.releaseDate,
      };
      this.emitStatus("not-available", payload);
    });

    this.updater.on("error", (err: Error) => {
      this.emitStatus("error", undefined, err.message);
    });

    this.updater.on("download-progress", (progressObj) => {
      this.emitStatus("downloading");
      this.emitProgress({
        percent: Math.round(progressObj.percent),
        bytesPerSecond: progressObj.bytesPerSecond,
        transferred: progressObj.transferred,
        total: progressObj.total,
      });
    });

    this.updater.on("update-downloaded", (info: UpdateInfo) => {
      const payload: UpdateInfoPayload = {
        version: info.version,
        releaseDate: info.releaseDate,
      };
      this.emitStatus("downloaded", payload);
    });
  }

  public async checkForUpdates(): Promise<{
    ok: boolean;
    status: UpdateStatus;
    info?: UpdateInfoPayload;
    error?: string;
  }> {
    if (!app.isPackaged) {
      // In dev mode, return informational status
      const devPayload: UpdateInfoPayload = {
        version: app.getVersion() || "1.0.0",
        releaseNotes: "Development build — updates are verified through packaged release artifacts.",
      };
      this.emitStatus("not-available", devPayload);
      return {
        ok: true,
        status: "not-available",
        info: devPayload,
      };
    }

    if (!this.updater) {
      const fallbackPayload: UpdateInfoPayload = {
        version: app.getVersion() || "1.0.0",
        releaseNotes: "Automatic updates module not initialized.",
      };
      this.emitStatus("not-available", fallbackPayload);
      return {
        ok: true,
        status: "not-available",
        info: fallbackPayload,
      };
    }

    try {
      this.emitStatus("checking");
      const checkResult = await this.updater.checkForUpdates();
      if (!checkResult) {
        return { ok: true, status: this.currentStatus, info: this.latestInfo };
      }

      return {
        ok: true,
        status: this.currentStatus,
        info: this.latestInfo,
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.emitStatus("error", undefined, msg);
      return { ok: false, status: "error", error: msg };
    }
  }

  public async downloadUpdate(): Promise<boolean> {
    if (!app.isPackaged || !this.updater) {
      return false;
    }
    try {
      await this.updater.downloadUpdate();
      return true;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.emitStatus("error", undefined, msg);
      return false;
    }
  }

  public quitAndInstall(): void {
    if (!app.isPackaged || !this.updater) return;
    this.updater.quitAndInstall(false, true);
  }

  public getStatus(): { status: UpdateStatus; info?: UpdateInfoPayload; error?: string } {
    return {
      status: this.currentStatus,
      info: this.latestInfo,
      error: this.lastError,
    };
  }
}
