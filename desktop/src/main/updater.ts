import { app, BrowserWindow } from "electron";
import { autoUpdater, UpdateInfo } from "electron-updater";
import {
  UpdateInfoPayload,
  UpdateProgressPayload,
  UpdateStatus,
} from "../shared/desktopTypes";

export class AutoUpdateManager {
  private currentStatus: UpdateStatus = "idle";
  private latestInfo?: UpdateInfoPayload;
  private lastError?: string;
  private mainWindow: BrowserWindow | null = null;

  constructor() {
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = true;

    this.setupListeners();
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
    autoUpdater.on("checking-for-update", () => {
      this.emitStatus("checking");
    });

    autoUpdater.on("update-available", (info: UpdateInfo) => {
      const payload: UpdateInfoPayload = {
        version: info.version,
        releaseDate: info.releaseDate,
        releaseNotes: typeof info.releaseNotes === "string" ? info.releaseNotes : null,
      };
      this.emitStatus("available", payload);
    });

    autoUpdater.on("update-not-available", (info: UpdateInfo) => {
      const payload: UpdateInfoPayload = {
        version: info.version,
        releaseDate: info.releaseDate,
      };
      this.emitStatus("not-available", payload);
    });

    autoUpdater.on("error", (err: Error) => {
      this.emitStatus("error", undefined, err.message);
    });

    autoUpdater.on("download-progress", (progressObj) => {
      this.emitStatus("downloading");
      this.emitProgress({
        percent: Math.round(progressObj.percent),
        bytesPerSecond: progressObj.bytesPerSecond,
        transferred: progressObj.transferred,
        total: progressObj.total,
      });
    });

    autoUpdater.on("update-downloaded", (info: UpdateInfo) => {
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

    try {
      this.emitStatus("checking");
      const checkResult = await autoUpdater.checkForUpdates();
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
    if (!app.isPackaged) {
      return false;
    }
    try {
      await autoUpdater.downloadUpdate();
      return true;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.emitStatus("error", undefined, msg);
      return false;
    }
  }

  public quitAndInstall(): void {
    if (!app.isPackaged) return;
    autoUpdater.quitAndInstall(false, true);
  }

  public getStatus(): { status: UpdateStatus; info?: UpdateInfoPayload; error?: string } {
    return {
      status: this.currentStatus,
      info: this.latestInfo,
      error: this.lastError,
    };
  }
}
