/**
 * Server URL resolution for the Electron desktop application.
 *
 * Priority order:
 *   1. Environment variables (ANVIL_SERVER_URL / ANVIL_WS_URL) — set by CI or power users.
 *   2. User-editable JSON config file at <userData>/anvil-config.json.
 *   3. Build-time defaults embedded via VITE_API_URL / VITE_WS_URL (baked into frontend/dist).
 *   4. Hardcoded localhost fallback (for local development only).
 *
 * This module runs in the Electron **main** process (Node context).
 */

import { app } from "electron";
import fs from "fs";
import path from "path";

export interface ServerConfig {
  apiUrl: string;
  wsUrl: string;
}

const DEV_FALLBACK_API = "http://127.0.0.1:4001";
const DEV_FALLBACK_WS = "ws://127.0.0.1:4001";

/** Path to the user-editable config file */
function getUserConfigPath(): string {
  return path.join(app.getPath("userData"), "anvil-config.json");
}

/** Attempt to read user config JSON. Never throws. */
function readUserConfig(): Partial<ServerConfig> {
  try {
    const configPath = getUserConfigPath();
    if (fs.existsSync(configPath)) {
      const raw = fs.readFileSync(configPath, "utf-8");
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      return {
        apiUrl: typeof parsed.apiUrl === "string" ? parsed.apiUrl.trim() : undefined,
        wsUrl: typeof parsed.wsUrl === "string" ? parsed.wsUrl.trim() : undefined,
      };
    }
  } catch {
    // Corrupt config → ignore silently
  }
  return {};
}

/**
 * Write a default config file if none exists so users can discover it.
 * Called once during app startup.
 */
export function ensureUserConfigFile(currentConfig: ServerConfig): void {
  const configPath = getUserConfigPath();
  if (fs.existsSync(configPath)) return;
  try {
    const template = {
      _comment:
        "Anvil Desktop — Server connection settings. Leave apiUrl/wsUrl empty to use the built-in cloud server URL, or set custom URLs to override.",
      apiUrl: currentConfig.apiUrl,
      wsUrl: currentConfig.wsUrl,
    };
    fs.writeFileSync(configPath, JSON.stringify(template, null, 2) + "\n", "utf-8");
  } catch {
    // Non-fatal — user can create it manually
  }
}

/** Derive the WebSocket URL from an HTTP(S) API URL when no explicit WS URL is set. */
function deriveWsUrl(apiUrl: string): string {
  if (apiUrl.startsWith("https://")) {
    return apiUrl.replace(/^https:\/\//, "wss://");
  }
  if (apiUrl.startsWith("http://")) {
    return apiUrl.replace(/^http:\/\//, "ws://");
  }
  return apiUrl;
}

/**
 * Resolve the definitive server URLs using the priority chain.
 * Must be called after `app.whenReady()` (needs `app.getPath`).
 */
export function resolveServerConfig(): ServerConfig {
  // 1. Explicit environment variables (CI, power users, systemd overrides)
  const envApi = process.env.ANVIL_SERVER_URL?.trim();
  const envWs = process.env.ANVIL_WS_URL?.trim();
  if (envApi) {
    return { apiUrl: envApi, wsUrl: envWs || deriveWsUrl(envApi) };
  }

  // 2. User-editable config file (<userData>/anvil-config.json)
  const userCfg = readUserConfig();
  if (userCfg.apiUrl) {
    return { apiUrl: userCfg.apiUrl, wsUrl: userCfg.wsUrl || deriveWsUrl(userCfg.apiUrl) };
  }

  // 3. Build-time Vite env vars (available in dev or when passed at runtime)
  const viteApi = process.env.VITE_API_URL?.trim();
  const viteWs = process.env.VITE_WS_URL?.trim();
  if (viteApi && !viteApi.includes("localhost") && !viteApi.includes("127.0.0.1")) {
    return { apiUrl: viteApi, wsUrl: viteWs || deriveWsUrl(viteApi) };
  }

  // 4. In packaged builds without overrides, return empty so renderer uses the
  //    VITE_API_URL / VITE_WS_URL baked into frontend/dist at build time.
  if (app.isPackaged) {
    return { apiUrl: "", wsUrl: "" };
  }

  // 5. Development fallback
  return { apiUrl: DEV_FALLBACK_API, wsUrl: DEV_FALLBACK_WS };
}
