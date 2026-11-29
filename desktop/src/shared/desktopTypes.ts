/**
 * Anvil Desktop & Local Agent Shared Types
 */

export interface LocalAgentStatus {
  running: boolean;
  version: string;
  platform: NodeJS.Platform;
  arch: string;
  authorizedRootDir: string;
  activeTerminals: number;
  syncedProjects: string[];
}

export interface LocalProjectInitOptions {
  projectId: string;
  projectName: string;
  customPath?: string;
}

export interface LocalProjectInfo {
  projectId: string;
  projectName: string;
  localPath: string;
  exists: boolean;
  lastSyncedAt?: number;
  cloudRevision?: string;
  isGitRepo: boolean;
}

export interface CloudNodePayload {
  id: string;
  name: string;
  nodeType: "text_file" | "binary_asset" | "folder";
  parentId: string | null;
  contentText?: string | null;
  storagePath?: string | null;
  mimeType?: string;
  updatedAt?: string;
}

export interface SyncPullResult {
  projectId: string;
  createdFiles: number;
  updatedFiles: number;
  deletedFiles: number;
  conflicts: Array<{ path: string; reason: string }>;
  localPath: string;
}

export interface SyncPushResult {
  projectId: string;
  createdNodes: Array<{ path: string; name: string; content?: string }>;
  updatedNodes: Array<{ nodeId: string; path: string; content?: string }>;
  deletedNodes: Array<{ nodeId: string; path: string }>;
  conflicts: Array<{ path: string; reason: string }>;
}

export interface LocalGitStatus {
  isRepo: boolean;
  branch: string;
  clean: boolean;
  ahead: number;
  behind: number;
  modified: string[];
  untracked: string[];
  staged: string[];
}

export interface LocalTerminalSpawnOptions {
  termId: string;
  projectId: string;
  cols?: number;
  rows?: number;
  shell?: string;
}

export interface LocalTerminalOutputEvent {
  termId: string;
  data: string;
}

export interface LocalTerminalExitEvent {
  termId: string;
  exitCode: number | null;
  signal?: string | null;
}

export type UpdateStatus =
  | "idle"
  | "checking"
  | "available"
  | "not-available"
  | "downloading"
  | "downloaded"
  | "error";

export interface UpdateInfoPayload {
  version: string;
  releaseDate?: string;
  releaseNotes?: string | null;
  downloadUrl?: string;
}

export interface UpdateProgressPayload {
  percent: number;
  bytesPerSecond: number;
  transferred: number;
  total: number;
}

export interface AnvilDesktopBridge {
  isDesktop: boolean;
  platform: string;
  getApiUrl: () => string;
  getWsUrl: () => string;
  localAgent: {
    getStatus: () => Promise<LocalAgentStatus>;
    initProject: (options: LocalProjectInitOptions) => Promise<LocalProjectInfo>;
    getProjectInfo: (projectId: string) => Promise<LocalProjectInfo>;
    openInFolder: (projectId: string) => Promise<boolean>;
    syncPull: (projectId: string, nodes: CloudNodePayload[]) => Promise<SyncPullResult>;
    syncPush: (projectId: string) => Promise<SyncPushResult>;
    startTerminal: (options: LocalTerminalSpawnOptions) => Promise<{ ok: boolean; termId: string; shell: string; error?: string }>;
    sendTerminalInput: (termId: string, input: string) => Promise<boolean>;
    resizeTerminal: (termId: string, cols: number, rows: number) => Promise<boolean>;
    killTerminal: (termId: string) => Promise<boolean>;
    onTerminalData: (callback: (event: LocalTerminalOutputEvent) => void) => () => void;
    onTerminalExit: (callback: (event: LocalTerminalExitEvent) => void) => () => void;
    gitStatus: (projectId: string) => Promise<LocalGitStatus>;
    gitCommit: (projectId: string, message: string) => Promise<{ ok: boolean; sha?: string; error?: string }>;
    gitPush: (projectId: string, remote?: string, branch?: string) => Promise<{ ok: boolean; output?: string; error?: string }>;
    gitPull: (projectId: string, remote?: string, branch?: string) => Promise<{ ok: boolean; output?: string; error?: string }>;
  };
  updates: {
    checkForUpdates: () => Promise<{ ok: boolean; status: UpdateStatus; info?: UpdateInfoPayload; error?: string }>;
    downloadUpdate: () => Promise<boolean>;
    quitAndInstall: () => Promise<void>;
    onStatusChange: (callback: (status: UpdateStatus, info?: UpdateInfoPayload, error?: string) => void) => () => void;
    onProgress: (callback: (progress: UpdateProgressPayload) => void) => () => void;
  };
  window: {
    minimize: () => void;
    maximize: () => void;
    close: () => void;
    isMaximized: () => Promise<boolean>;
  };
}
