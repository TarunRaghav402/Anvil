import { contextBridge, ipcRenderer } from "electron";
import {
  AnvilDesktopBridge,
  CloudNodePayload,
  LocalProjectInitOptions,
  LocalTerminalExitEvent,
  LocalTerminalOutputEvent,
  LocalTerminalSpawnOptions,
  UpdateInfoPayload,
  UpdateProgressPayload,
  UpdateStatus,
} from "../shared/desktopTypes";

// Fetch initial config synchronously from main process to avoid module-load race conditions
let cachedConfig = {
  apiUrl: "",
  wsUrl: "",
  platform: process.platform,
};

try {
  const syncCfg = ipcRenderer.sendSync("anvil:config:getSync");
  if (syncCfg && typeof syncCfg.apiUrl === "string") {
    cachedConfig = syncCfg;
  }
} catch {
  // Fallback to async IPC if sync fails
  ipcRenderer.invoke("anvil:config:get").then((cfg) => {
    if (cfg) {
      cachedConfig = cfg;
    }
  }).catch(() => undefined);
}

const desktopBridge: AnvilDesktopBridge = {
  isDesktop: true,
  platform: process.platform,
  getApiUrl: () => cachedConfig.apiUrl,
  getWsUrl: () => cachedConfig.wsUrl,

  localAgent: {
    getStatus: () => ipcRenderer.invoke("anvil:agent:status"),
    initProject: (options: LocalProjectInitOptions) =>
      ipcRenderer.invoke("anvil:agent:initProject", options),
    getProjectInfo: (projectId: string) =>
      ipcRenderer.invoke("anvil:agent:getProjectInfo", projectId),
    openInFolder: (projectId: string) =>
      ipcRenderer.invoke("anvil:agent:openInFolder", projectId),
    syncPull: (projectId: string, nodes: CloudNodePayload[]) =>
      ipcRenderer.invoke("anvil:agent:syncPull", projectId, nodes),
    syncPush: (projectId: string) =>
      ipcRenderer.invoke("anvil:agent:syncPush", projectId),
    startTerminal: (options: LocalTerminalSpawnOptions) =>
      ipcRenderer.invoke("anvil:agent:startTerminal", options),
    sendTerminalInput: (termId: string, input: string) =>
      ipcRenderer.invoke("anvil:agent:sendTerminalInput", termId, input),
    resizeTerminal: (termId: string, cols: number, rows: number) =>
      ipcRenderer.invoke("anvil:agent:resizeTerminal", termId, cols, rows),
    killTerminal: (termId: string) =>
      ipcRenderer.invoke("anvil:agent:killTerminal", termId),

    onTerminalData: (callback: (event: LocalTerminalOutputEvent) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, data: LocalTerminalOutputEvent) => {
        callback(data);
      };
      ipcRenderer.on("anvil:terminal:output", handler);
      return () => {
        ipcRenderer.removeListener("anvil:terminal:output", handler);
      };
    },

    onTerminalExit: (callback: (event: LocalTerminalExitEvent) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, data: LocalTerminalExitEvent) => {
        callback(data);
      };
      ipcRenderer.on("anvil:terminal:exit", handler);
      return () => {
        ipcRenderer.removeListener("anvil:terminal:exit", handler);
      };
    },

    gitStatus: (projectId: string) =>
      ipcRenderer.invoke("anvil:agent:gitStatus", projectId),
    gitCommit: (projectId: string, message: string) =>
      ipcRenderer.invoke("anvil:agent:gitCommit", projectId, message),
    gitPush: (projectId: string, remote?: string, branch?: string) =>
      ipcRenderer.invoke("anvil:agent:gitPush", projectId, remote, branch),
    gitPull: (projectId: string, remote?: string, branch?: string) =>
      ipcRenderer.invoke("anvil:agent:gitPull", projectId, remote, branch),
  },

  updates: {
    checkForUpdates: () => ipcRenderer.invoke("anvil:update:check"),
    downloadUpdate: () => ipcRenderer.invoke("anvil:update:download"),
    quitAndInstall: () => ipcRenderer.invoke("anvil:update:install"),

    onStatusChange: (
      callback: (status: UpdateStatus, info?: UpdateInfoPayload, error?: string) => void
    ) => {
      const handler = (
        _event: Electron.IpcRendererEvent,
        data: { status: UpdateStatus; info?: UpdateInfoPayload; error?: string }
      ) => {
        callback(data.status, data.info, data.error);
      };
      ipcRenderer.on("anvil:update:status", handler);
      return () => {
        ipcRenderer.removeListener("anvil:update:status", handler);
      };
    },

    onProgress: (callback: (progress: UpdateProgressPayload) => void) => {
      const handler = (
        _event: Electron.IpcRendererEvent,
        data: UpdateProgressPayload
      ) => {
        callback(data);
      };
      ipcRenderer.on("anvil:update:progress", handler);
      return () => {
        ipcRenderer.removeListener("anvil:update:progress", handler);
      };
    },
  },

  window: {
    minimize: () => ipcRenderer.invoke("anvil:window:minimize"),
    maximize: () => ipcRenderer.invoke("anvil:window:maximize"),
    close: () => ipcRenderer.invoke("anvil:window:close"),
    isMaximized: () => ipcRenderer.invoke("anvil:window:isMaximized"),
  },
};

// Expose safely to renderer via contextIsolation
contextBridge.exposeInMainWorld("anvilDesktop", desktopBridge);
