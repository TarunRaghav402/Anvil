import { ipcMain, BrowserWindow } from "electron";
import { LocalAgentManager } from "../agent/localAgentManager";
import { LocalTerminalService } from "../agent/localTerminalService";
import { LocalGitService } from "../agent/localGitService";
import { ProjectSyncEngine } from "../agent/projectSyncEngine";
import { AutoUpdateManager } from "./updater";
import {
  CloudNodePayload,
  LocalProjectInitOptions,
  LocalTerminalSpawnOptions,
} from "../shared/desktopTypes";

export interface IpcServices {
  agentManager: LocalAgentManager;
  terminalService: LocalTerminalService;
  gitService: LocalGitService;
  syncEngine: ProjectSyncEngine;
  updateManager: AutoUpdateManager;
  apiUrl: string;
  wsUrl: string;
}

export function registerIpcHandlers(services: IpcServices): void {
  const {
    agentManager,
    terminalService,
    gitService,
    syncEngine,
    updateManager,
    apiUrl,
    wsUrl,
  } = services;

  // Terminal streaming callbacks -> forward to all webContents
  terminalService.setCallbacks(
    (outputEvent) => {
      BrowserWindow.getAllWindows().forEach((win) => {
        if (!win.isDestroyed()) {
          win.webContents.send("anvil:terminal:output", outputEvent);
        }
      });
    },
    (exitEvent) => {
      BrowserWindow.getAllWindows().forEach((win) => {
        if (!win.isDestroyed()) {
          win.webContents.send("anvil:terminal:exit", exitEvent);
        }
      });
    }
  );

  // Config (both sync for immediate preload initialization and async for completeness)
  const getConfigPayload = () => ({
    apiUrl,
    wsUrl,
    platform: process.platform,
    isDesktop: true,
  });

  ipcMain.on("anvil:config:getSync", (event) => {
    event.returnValue = getConfigPayload();
  });

  ipcMain.handle("anvil:config:get", () => {
    return getConfigPayload();
  });

  // Local Agent Status & Project management
  ipcMain.handle("anvil:agent:status", async () => {
    return agentManager.getStatus();
  });

  ipcMain.handle(
    "anvil:agent:initProject",
    async (_event, options: LocalProjectInitOptions) => {
      if (!options || !options.projectId) {
        throw new Error("Invalid project init payload.");
      }
      return agentManager.initProject(options);
    }
  );

  ipcMain.handle("anvil:agent:getProjectInfo", async (_event, projectId: string) => {
    if (!projectId || typeof projectId !== "string") {
      throw new Error("Invalid projectId.");
    }
    return agentManager.getProjectInfo(projectId);
  });

  ipcMain.handle("anvil:agent:openInFolder", async (_event, projectId: string) => {
    if (!projectId || typeof projectId !== "string") {
      return false;
    }
    return agentManager.openInFolder(projectId);
  });

  // Synchronization
  ipcMain.handle(
    "anvil:agent:syncPull",
    async (_event, projectId: string, nodes: CloudNodePayload[]) => {
      if (!projectId || !Array.isArray(nodes)) {
        throw new Error("Invalid syncPull payload.");
      }
      return syncEngine.syncPull(projectId, nodes);
    }
  );

  ipcMain.handle("anvil:agent:syncPush", async (_event, projectId: string) => {
    if (!projectId || typeof projectId !== "string") {
      throw new Error("Invalid syncPush payload.");
    }
    return syncEngine.syncPush(projectId);
  });

  // Local Terminal
  ipcMain.handle(
    "anvil:agent:startTerminal",
    async (_event, options: LocalTerminalSpawnOptions) => {
      if (!options || !options.termId || !options.projectId) {
        return { ok: false, termId: "", shell: "", error: "Missing terminal parameters." };
      }
      return terminalService.startTerminal(options);
    }
  );

  ipcMain.handle(
    "anvil:agent:sendTerminalInput",
    async (_event, termId: string, input: string) => {
      if (!termId || typeof input !== "string") {
        return false;
      }
      return terminalService.sendInput(termId, input);
    }
  );

  ipcMain.handle(
    "anvil:agent:resizeTerminal",
    async (_event, termId: string, cols: number, rows: number) => {
      return terminalService.resizeTerminal(termId, cols, rows);
    }
  );

  ipcMain.handle("anvil:agent:killTerminal", async (_event, termId: string) => {
    if (!termId) return false;
    return terminalService.killTerminal(termId);
  });

  // Local Git
  ipcMain.handle("anvil:agent:gitStatus", async (_event, projectId: string) => {
    if (!projectId) throw new Error("Missing projectId.");
    return gitService.getStatus(projectId);
  });

  ipcMain.handle(
    "anvil:agent:gitCommit",
    async (_event, projectId: string, message: string) => {
      if (!projectId || typeof message !== "string") {
        return { ok: false, error: "Missing commit message." };
      }
      return gitService.commit(projectId, message);
    }
  );

  ipcMain.handle(
    "anvil:agent:gitPush",
    async (_event, projectId: string, remote?: string, branch?: string) => {
      if (!projectId) return { ok: false, error: "Missing projectId." };
      return gitService.push(projectId, remote, branch);
    }
  );

  ipcMain.handle(
    "anvil:agent:gitPull",
    async (_event, projectId: string, remote?: string, branch?: string) => {
      if (!projectId) return { ok: false, error: "Missing projectId." };
      return gitService.pull(projectId, remote, branch);
    }
  );

  // Updates
  ipcMain.handle("anvil:update:check", async () => {
    return updateManager.checkForUpdates();
  });

  ipcMain.handle("anvil:update:download", async () => {
    return updateManager.downloadUpdate();
  });

  ipcMain.handle("anvil:update:install", async () => {
    updateManager.quitAndInstall();
  });

  // Window Controls
  ipcMain.handle("anvil:window:minimize", (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    win?.minimize();
  });

  ipcMain.handle("anvil:window:maximize", (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return;
    if (win.isMaximized()) {
      win.unmaximize();
    } else {
      win.maximize();
    }
  });

  ipcMain.handle("anvil:window:close", (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    win?.close();
  });

  ipcMain.handle("anvil:window:isMaximized", (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    return win ? win.isMaximized() : false;
  });
}
