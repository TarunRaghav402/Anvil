import { BrowserWindow, shell, app } from "electron";

export interface WindowOptions {
  preloadPath: string;
  devServerUrl?: string;
  iconPath?: string;
}

export function createMainWindow(options: WindowOptions): BrowserWindow {
  const isMac = process.platform === "darwin";

  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    backgroundColor: "#141518",
    title: "Anvil",
    titleBarStyle: isMac ? "hiddenInset" : "default",
    trafficLightPosition: isMac ? { x: 12, y: 12 } : undefined,
    icon: options.iconPath,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      preload: options.preloadPath,
      spellcheck: false,
    },
  });

  // Handle external link clicks securely
  win.webContents.setWindowOpenHandler((details) => {
    const url = details.url;
    if (url.startsWith("http:") || url.startsWith("https:") || url.startsWith("mailto:")) {
      shell.openExternal(url);
    }
    return { action: "deny" };
  });

  // Prevent navigation outside anvil:// or local dev server
  win.webContents.on("will-navigate", (event, navigationUrl) => {
    const parsed = new URL(navigationUrl);
    if (parsed.protocol === "anvil:" || (options.devServerUrl && navigationUrl.startsWith(options.devServerUrl))) {
      return; // Allowed
    }
    event.preventDefault();
    if (navigationUrl.startsWith("http:") || navigationUrl.startsWith("https:")) {
      shell.openExternal(navigationUrl);
    }
  });

  win.once("ready-to-show", () => {
    win.show();
  });

  if (!app.isPackaged && options.devServerUrl) {
    win.loadURL(options.devServerUrl).catch(() => {
      // If dev server not running, fall back to anvil://
      win.loadURL("anvil://app/index.html");
    });
  } else {
    win.loadURL("anvil://app/index.html");
  }

  return win;
}
