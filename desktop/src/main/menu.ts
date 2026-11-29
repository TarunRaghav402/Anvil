import { app, Menu, MenuItemConstructorOptions, shell, BrowserWindow } from "electron";
import { AutoUpdateManager } from "./updater";

export function setupApplicationMenu(updateManager: AutoUpdateManager): void {
  const isMac = process.platform === "darwin";

  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: "about" as const },
              { type: "separator" as const },
              {
                label: "Check for Updates...",
                click: () => {
                  updateManager.checkForUpdates();
                },
              },
              { type: "separator" as const },
              { role: "services" as const },
              { type: "separator" as const },
              { role: "hide" as const },
              { role: "hideOthers" as const },
              { role: "unhide" as const },
              { type: "separator" as const },
              { role: "quit" as const },
            ],
          },
        ]
      : []),
    {
      label: "File",
      submenu: [
        {
          label: "Open Local Workspace Directory...",
          accelerator: "CmdOrCtrl+O",
          click: () => {
            const focused = BrowserWindow.getFocusedWindow();
            if (focused) {
              focused.webContents.send("anvil:menu:open-folder");
            }
          },
        },
        { type: "separator" },
        isMac ? { role: "close" as const } : { role: "quit" as const },
      ],
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" as const },
        { role: "redo" as const },
        { type: "separator" },
        { role: "cut" as const },
        { role: "copy" as const },
        { role: "paste" as const },
        { role: "selectAll" as const },
      ],
    },
    {
      label: "View",
      submenu: [
        { role: "reload" as const },
        { role: "forceReload" as const },
        { role: "toggleDevTools" as const },
        { type: "separator" },
        { role: "resetZoom" as const },
        { role: "zoomIn" as const },
        { role: "zoomOut" as const },
        { type: "separator" },
        { role: "togglefullscreen" as const },
      ],
    },
    {
      label: "Terminal",
      submenu: [
        {
          label: "New Local Terminal",
          accelerator: "CmdOrCtrl+`",
          click: () => {
            const focused = BrowserWindow.getFocusedWindow();
            if (focused) {
              focused.webContents.send("anvil:menu:toggle-terminal");
            }
          },
        },
      ],
    },
    {
      label: "Help",
      submenu: [
        {
          label: "Anvil Documentation",
          click: async () => {
            await shell.openExternal("https://github.com/TarunRaghav402/Anvil");
          },
        },
        {
          label: "GitHub Releases & Downloads",
          click: async () => {
            await shell.openExternal("https://github.com/TarunRaghav402/Anvil/releases");
          },
        },
        {
          label: "Report Issue",
          click: async () => {
            await shell.openExternal("https://github.com/TarunRaghav402/Anvil/issues");
          },
        },
        ...(!isMac
          ? [
              { type: "separator" as const },
              {
                label: "Check for Updates...",
                click: () => {
                  updateManager.checkForUpdates();
                },
              },
              { type: "separator" as const },
              { role: "about" as const },
            ]
          : []),
      ],
    },
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}
