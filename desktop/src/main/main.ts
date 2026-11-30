import { app, protocol, BrowserWindow } from "electron";
import path from "path";
import { registerCustomProtocol } from "./protocol";
import { registerIpcHandlers } from "./ipcHandlers";
import { setupApplicationMenu } from "./menu";
import { AutoUpdateManager } from "./updater";
import { createMainWindow } from "./windowManager";
import { LocalAgentManager } from "../agent/localAgentManager";
import { LocalTerminalService } from "../agent/localTerminalService";
import { LocalGitService } from "../agent/localGitService";
import { ProjectSyncEngine } from "../agent/projectSyncEngine";

// Must register scheme as privileged before app is ready
protocol.registerSchemesAsPrivileged([
  {
    scheme: "anvil",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

let mainWindow: BrowserWindow | null = null;
let agentManager: LocalAgentManager;
let terminalService: LocalTerminalService;
let gitService: LocalGitService;
let syncEngine: ProjectSyncEngine;
let updateManager: AutoUpdateManager;

// Configure default cloud endpoints (can be overridden via environment variables)
const DEFAULT_API_URL = process.env.ANVIL_SERVER_URL || process.env.VITE_API_URL || "http://127.0.0.1:4001";
const DEFAULT_WS_URL = process.env.ANVIL_WS_URL || process.env.VITE_WS_URL || "ws://127.0.0.1:4001";

// Resolve directories
const isDev = !app.isPackaged;
const appRootDir = isDev
  ? path.resolve(__dirname, "../../..")
  : process.resourcesPath;

const rendererDistDir = isDev
  ? path.join(appRootDir, "frontend", "dist")
  : path.join(process.resourcesPath, "app", "frontend", "dist");

const preloadPath = path.join(__dirname, "../preload/preload.js");
const iconPath = path.join(__dirname, "../../assets/icon.png");

async function initializeApp(): Promise<void> {
  // 1. Register custom protocol
  registerCustomProtocol(rendererDistDir);

  // 2. Initialize local agent and services
  agentManager = new LocalAgentManager();
  await agentManager.start();

  terminalService = new LocalTerminalService(agentManager);
  gitService = new LocalGitService(agentManager);
  syncEngine = new ProjectSyncEngine(agentManager);
  updateManager = new AutoUpdateManager();

  // 3. Register IPC handlers
  registerIpcHandlers({
    agentManager,
    terminalService,
    gitService,
    syncEngine,
    updateManager,
    apiUrl: DEFAULT_API_URL,
    wsUrl: DEFAULT_WS_URL,
  });

  // 4. Setup application menu
  setupApplicationMenu(updateManager);

  // 5. Create main window
  const devServerUrl = isDev && process.env.DEV_SERVER !== "false" ? "http://localhost:5173" : undefined;

  mainWindow = createMainWindow({
    preloadPath,
    devServerUrl,
    iconPath,
  });

  updateManager.setMainWindow(mainWindow);

  mainWindow.on("closed", () => {
    mainWindow = null;
    updateManager.setMainWindow(null);
  });

  // In packaged builds, check for updates after a brief delay
  if (app.isPackaged) {
    setTimeout(() => {
      updateManager.checkForUpdates().catch(() => undefined);
    }, 5000);
  }
}

// App lifecycle
app.whenReady().then(initializeApp).catch((err) => {
  console.error("Failed to start Anvil desktop app:", err);
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    mainWindow = createMainWindow({
      preloadPath,
      iconPath,
    });
    updateManager?.setMainWindow(mainWindow);
  }
});

app.on("before-quit", async () => {
  try {
    terminalService?.killAll();
    await agentManager?.stop();
  } catch {
    // Ignore cleanup errors during shutdown
  }
});
