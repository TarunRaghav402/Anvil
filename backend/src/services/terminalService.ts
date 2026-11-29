import crypto from "crypto";
import { execFile, spawn, type ChildProcess } from "child_process";
import fs from "fs/promises";
import os from "os";
import path from "path";
import type { Server as SocketIOServer } from "socket.io";
import { assertProjectAccess } from "../middleware/accessControl.js";
import { sanitizeProjectRelativePath } from "../utils/filenames.js";
import { classifyUploadedFile, resolveMimeType } from "../utils/fileTypes.js";
import { db, newUuid, sameUuid, type DbProjectNode } from "./db.js";
import {
  resolveWorkspaceDriveRoot,
  syncExplicitNodeCreateToDrive,
  syncExplicitNodeDeletesToDrive,
  syncSavedTextNodeToDrive,
  synchronizeProjectWithWorkspaceDrive,
} from "./driveNodeSync.js";
import { googleDriveService, type GoogleDriveService } from "./googleDriveService.js";
import { buildNodePathMap, deleteSubtreeFromProject } from "./projectTree.js";
import { downloadAssetBuffer, uploadAssetBuffer } from "./storageService.js";
import type { YjsCollaborationServer } from "./yjsServer.js";

const MAX_TERMINALS_PER_SOCKET = 4;
const MAX_COMMAND_LENGTH = 2000;
const COMMAND_TIMEOUT_MS = 120_000;
const MAX_OUTPUT_BYTES = 512 * 1024;
const MAX_SYNC_FILE_BYTES = 4 * 1024 * 1024;

const IGNORED_SYNC_DIRS = new Set([
  ".git",
  ".npm",
  ".pip",
  ".config",
  ".local",
  ".pnpm-store",
  ".yarn",
  "node_modules",
  "__pycache__",
  ".pytest_cache",
  ".mypy_cache",
  ".venv",
  "venv",
  "target",
  "dist",
  "out",
  ".next",
  ".turbo",
  ".cache",
]);

const IGNORED_SYNC_FILES = new Set([".DS_Store", "Thumbs.db", "desktop.ini"]);

const SAFE_BASE_ENV_KEYS = new Set([
  "PATH",
  "PATHEXT",
  "SYSTEMROOT",
  "COMSPEC",
  "WINDIR",
  "OS",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "TEMP",
  "TMP",
  "TMPDIR",
  "TERM_PROGRAM",
  "SSL_CERT_FILE",
  "SSL_CERT_DIR",
  "REQUESTS_CA_BUNDLE",
  "NODE_EXTRA_CA_CERTS",
  "CARGO_HOME",
  "GOPATH",
  "RUSTUP_HOME",
]);

const SECRET_KEY_PATTERN =
  /(?:SECRET|TOKEN|KEY|PASS|PWD|CREDENTIAL|FIREBASE|GOOGLE|SMTP|DATA_CONNECT|ADMIN_EMAIL|DATABASE|SQL|PRIVATE|AUTH)/i;

const SHELL_OPERATOR_PATTERN = /(?:&&|\|\||[;|<>\r\n`])/;
const PROTECTED_EXPORT_KEYS = new Set([
  "PATH",
  "HOME",
  "USERPROFILE",
  "LD_PRELOAD",
  "LD_LIBRARY_PATH",
  "DYLD_INSERT_LIBRARIES",
  "NODE_OPTIONS",
]);

export interface TerminalEventsEmitter {
  emitTreeUpdated(projectId: string): void;
  schedulePreviewReload(projectId: string, reason?: string): void;
}

interface ProjectSandbox {
  projectId: string;
  userId: string;
  rootDir: string;
  trackedTextFiles: Set<string>;
  trackedBinaryFiles: Set<string>;
  trackedDirs: Set<string>;
  syncLock: Promise<void>;
}

interface SandboxMaterializeSnapshot {
  beforeTextByRel: Map<string, string>;
  beforeBinaryHashByRel: Map<string, string>;
  beforeDirPaths: Set<string>;
  nodeByRel: Map<string, DbProjectNode>;
}

function sha256Buffer(buf: Buffer): string {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

interface TerminalSession {
  termId: string;
  socketId: string;
  projectId: string;
  userId: string;
  username: string;
  sandbox: ProjectSandbox;
  relCwd: string;
  sessionEnv: Record<string, string>;
  runningChild: ChildProcess | null;
  killTimer: NodeJS.Timeout | null;
}

export function isSecretEnvKey(key: string): boolean {
  if (key === "TERM" || key === "FORCE_COLOR" || key === "COLORTERM" || key === "PYTHONUNBUFFERED") {
    return false;
  }
  return SECRET_KEY_PATTERN.test(key);
}

export function buildSanitizedTerminalEnv(
  workspaceRoot: string,
  extraEnv: Record<string, string> = {},
  baseEnv: NodeJS.ProcessEnv = process.env
): NodeJS.ProcessEnv {
  const clean: NodeJS.ProcessEnv = {};

  for (const [k, v] of Object.entries(baseEnv)) {
    if (v === undefined) continue;
    if (SAFE_BASE_ENV_KEYS.has(k.toUpperCase()) && !isSecretEnvKey(k)) {
      clean[k] = v;
    }
  }

  for (const [k, v] of Object.entries(extraEnv)) {
    if (!k || isSecretEnvKey(k) || PROTECTED_EXPORT_KEYS.has(k.toUpperCase())) continue;
    clean[k] = v;
  }

  clean.HOME = workspaceRoot;
  clean.USERPROFILE = workspaceRoot;
  clean.PWD = workspaceRoot;
  const cacheRoot = path.join(os.tmpdir(), "anvil-pkg-cache");
  clean.NPM_CONFIG_CACHE = path.join(cacheRoot, "npm");
  clean.NPM_CONFIG_UPDATE_NOTIFIER = "false";
  clean.PIP_CACHE_DIR = path.join(cacheRoot, "pip");
  clean.PIP_DISABLE_PIP_VERSION_CHECK = "1";
  clean.TERM = "xterm-256color";
  clean.COLORTERM = "truecolor";
  clean.FORCE_COLOR = "1";
  clean.PYTHONUNBUFFERED = "1";
  return clean;
}

export function isSkippedSyncPath(relPath: string): boolean {
  const normalized = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!normalized) return true;
  const parts = normalized.split("/").filter(Boolean);
  if (parts.length === 0) return true;
  const fileName = parts[parts.length - 1]!;
  if (IGNORED_SYNC_FILES.has(fileName)) return true;
  return parts.some((segment) => IGNORED_SYNC_DIRS.has(segment));
}

export async function resolveWorkspaceCd(
  workspaceRoot: string,
  currentRelCwd: string,
  rawTarget: string
): Promise<{ ok: true; relCwd: string; absCwd: string } | { ok: false; error: string }> {
  const rootReal = await fs.realpath(workspaceRoot);
  const trimmed = rawTarget.trim().replace(/^(['"])(.*)\1$/, "$2").replace(/\\/g, "/");

  if (!trimmed || trimmed === "~" || trimmed === "~/" || trimmed === "/") {
    return { ok: true, relCwd: "", absCwd: rootReal };
  }

  const normalizedRelTarget = trimmed.startsWith("~/")
    ? trimmed.slice(2)
    : trimmed.startsWith("/")
    ? trimmed.slice(1)
    : trimmed;

  const currentAbs = currentRelCwd
    ? path.resolve(rootReal, ...currentRelCwd.split("/").filter(Boolean))
    : rootReal;

  const baseDir = trimmed.startsWith("~/") || trimmed.startsWith("/") ? rootReal : currentAbs;
  const candidate = path.resolve(baseDir, normalizedRelTarget);

  const lexicalRel = path.relative(rootReal, candidate);
  if (lexicalRel.startsWith("..") || path.isAbsolute(lexicalRel)) {
    return {
      ok: false,
      error: `cd: ${rawTarget}: Permission denied (path must stay inside workspace root)`,
    };
  }

  let targetReal: string;
  try {
    targetReal = await fs.realpath(candidate);
  } catch {
    return { ok: false, error: `cd: ${rawTarget}: No such file or directory` };
  }

  const realRel = path.relative(rootReal, targetReal);
  if (realRel.startsWith("..") || path.isAbsolute(realRel)) {
    return {
      ok: false,
      error: `cd: ${rawTarget}: Permission denied (symlink escapes workspace root)`,
    };
  }

  try {
    const st = await fs.stat(targetReal);
    if (!st.isDirectory()) {
      return { ok: false, error: `cd: ${rawTarget}: Not a directory` };
    }
  } catch {
    return { ok: false, error: `cd: ${rawTarget}: No such file or directory` };
  }

  return {
    ok: true,
    relCwd: realRel ? realRel.split(path.sep).join("/") : "",
    absCwd: targetReal,
  };
}

function killProcessTree(child: ChildProcess, signal: NodeJS.Signals = "SIGINT"): void {
  const pid = child.pid;
  if (!pid) return;
  try {
    if (process.platform === "win32") {
      execFile("taskkill", ["/pid", String(pid), "/T", "/F"], () => undefined);
    } else {
      process.kill(-pid, signal);
    }
  } catch {
    try {
      child.kill(signal);
    } catch {
      // already exited
    }
  }
}

export class TerminalService {
  private io: SocketIOServer;
  private yjs: YjsCollaborationServer;
  private events: TerminalEventsEmitter;
  private driveService: GoogleDriveService;
  private sandboxes = new Map<string, ProjectSandbox>();
  private terminals = new Map<string, TerminalSession>();

  constructor(
    io: SocketIOServer,
    yjs: YjsCollaborationServer,
    events: TerminalEventsEmitter,
    driveService: GoogleDriveService = googleDriveService
  ) {
    this.io = io;
    this.yjs = yjs;
    this.events = events;
    this.driveService = driveService;
  }

  private sandboxKey(socketId: string, projectId: string): string {
    return `${socketId}:${projectId.replace(/-/g, "").toLowerCase()}`;
  }

  private termKey(socketId: string, termId: string): string {
    return `${socketId}:${termId}`;
  }

  private async withSandboxLock<T>(sandbox: ProjectSandbox, task: () => Promise<T>): Promise<T> {
    const run = sandbox.syncLock.catch(() => undefined).then(task);
    sandbox.syncLock = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  private async ensureSandbox(socketId: string, projectId: string, userId: string): Promise<ProjectSandbox> {
    const key = this.sandboxKey(socketId, projectId);
    const existing = this.sandboxes.get(key);
    if (existing) return existing;

    const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "anvil-term-"));
    const sandbox: ProjectSandbox = {
      projectId,
      userId,
      rootDir,
      trackedTextFiles: new Set(),
      trackedBinaryFiles: new Set(),
      trackedDirs: new Set(),
      syncLock: Promise.resolve(),
    };
    this.sandboxes.set(key, sandbox);
    return sandbox;
  }

  private async pullRemoteDriveIfConnected(projectId: string): Promise<void> {
    try {
      const project = await db.getProjectById(projectId);
      if (!project) return;
      const root = await resolveWorkspaceDriveRoot(project);
      if (!root) return;
      const status = await this.driveService.getPublicStatus();
      if (!status.connected) return;

      const syncRes = await synchronizeProjectWithWorkspaceDrive({
        project,
        getLiveText: (pid, nid, fallback) => this.yjs.getLiveText(pid, nid, fallback),
        driveService: this.driveService,
        pullOnly: true,
        onRemoteTextUpdated: async (nodeId, newText) => {
          this.yjs.replaceNodeText(projectId, nodeId, newText);
          await this.yjs.flushNodeDoc(projectId, nodeId);
        },
      });
      if (syncRes.imported > 0) {
        this.events.emitTreeUpdated(projectId);
      }
    } catch (err) {
      console.warn(
        "[Anvil Terminal] Remote Drive pull skipped:",
        err instanceof Error ? err.message : err
      );
    }
  }

  private async materializeWorkspace(
    sandbox: ProjectSandbox
  ): Promise<SandboxMaterializeSnapshot> {
    return this.withSandboxLock(sandbox, async () => {
      await this.yjs.flushProjectDocs(sandbox.projectId);
      const nodes = await db.listProjectNodes(sandbox.projectId);
      const pathMap = buildNodePathMap(nodes);

      const beforeTextByRel = new Map<string, string>();
      const beforeBinaryHashByRel = new Map<string, string>();
      const beforeDirPaths = new Set<string>();
      const nodeByRel = new Map<string, DbProjectNode>();

      // Create folders first
      for (const node of nodes) {
        if (node.nodeType !== "folder") continue;
        const relRaw = pathMap.get(node.id);
        if (!relRaw) continue;
        let safeRel: string;
        try {
          safeRel = sanitizeProjectRelativePath(relRaw);
        } catch {
          continue;
        }
        if (isSkippedSyncPath(safeRel)) continue;
        nodeByRel.set(safeRel, node);
        beforeDirPaths.add(safeRel);
        const absDir = path.join(sandbox.rootDir, ...safeRel.split("/"));
        await fs.mkdir(absDir, { recursive: true });
      }

      // Write text files & binary assets
      for (const node of nodes) {
        if (node.nodeType === "folder") continue;
        const relRaw = pathMap.get(node.id);
        if (!relRaw) continue;
        let safeRel: string;
        try {
          safeRel = sanitizeProjectRelativePath(relRaw);
        } catch {
          continue;
        }
        if (isSkippedSyncPath(safeRel)) continue;
        nodeByRel.set(safeRel, node);

        const targetFile = path.join(sandbox.rootDir, ...safeRel.split("/"));
        await fs.mkdir(path.dirname(targetFile), { recursive: true });

        if (node.nodeType === "text_file") {
          const liveText = this.yjs.getLiveText(sandbox.projectId, node.id, node.contentText);
          beforeTextByRel.set(safeRel, liveText);
          const currOnDisk = await fs.readFile(targetFile, "utf8").catch(() => null);
          if (currOnDisk !== liveText) {
            await fs.writeFile(targetFile, liveText, "utf8");
          }
        } else if (node.nodeType === "binary_asset" && node.storagePath) {
          try {
            const buf = await downloadAssetBuffer(node.storagePath);
            beforeBinaryHashByRel.set(safeRel, sha256Buffer(buf));
            const diskBuf = await fs.readFile(targetFile).catch(() => null);
            if (!diskBuf || !diskBuf.equals(buf)) {
              await fs.writeFile(targetFile, buf);
            }
          } catch {
            const diskBuf = await fs.readFile(targetFile).catch(() => null);
            if (diskBuf) {
              beforeBinaryHashByRel.set(safeRel, sha256Buffer(diskBuf));
            }
          }
        }
      }

      // Remove files previously tracked that were removed in Explorer/Drive
      for (const oldRel of sandbox.trackedTextFiles) {
        if (!beforeTextByRel.has(oldRel)) {
          const targetFile = path.join(sandbox.rootDir, ...oldRel.split("/"));
          await fs.rm(targetFile, { force: true }).catch(() => undefined);
        }
      }
      for (const oldBinRel of sandbox.trackedBinaryFiles) {
        if (!beforeBinaryHashByRel.has(oldBinRel)) {
          const targetFile = path.join(sandbox.rootDir, ...oldBinRel.split("/"));
          await fs.rm(targetFile, { force: true }).catch(() => undefined);
        }
      }
      for (const oldDirRel of Array.from(sandbox.trackedDirs).sort((a, b) => b.length - a.length)) {
        if (!beforeDirPaths.has(oldDirRel)) {
          const targetDir = path.join(sandbox.rootDir, ...oldDirRel.split("/"));
          await fs.rm(targetDir, { recursive: true, force: true }).catch(() => undefined);
        }
      }

      sandbox.trackedTextFiles = new Set(beforeTextByRel.keys());
      sandbox.trackedBinaryFiles = new Set(beforeBinaryHashByRel.keys());
      sandbox.trackedDirs = new Set(beforeDirPaths);

      return { beforeTextByRel, beforeBinaryHashByRel, beforeDirPaths, nodeByRel };
    });
  }

  private async walkWorkspaceFiles(rootDir: string): Promise<{
    textFiles: Map<string, string>;
    binaryFiles: Map<string, { buf: Buffer; hash: string; mime: string }>;
    dirs: Set<string>;
  }> {
    const textFiles = new Map<string, string>();
    const binaryFiles = new Map<string, { buf: Buffer; hash: string; mime: string }>();
    const dirs = new Set<string>();
    const rootReal = await fs.realpath(rootDir);

    const visit = async (dirAbs: string, relPrefix: string) => {
      const entries = await fs.readdir(dirAbs, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        if (IGNORED_SYNC_DIRS.has(entry.name) || IGNORED_SYNC_FILES.has(entry.name)) {
          continue;
        }
        if (entry.isSymbolicLink()) continue;

        const relCandidate = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
        let safeRel: string;
        try {
          safeRel = sanitizeProjectRelativePath(relCandidate);
        } catch {
          continue;
        }
        if (isSkippedSyncPath(safeRel)) continue;

        const childAbs = path.join(dirAbs, entry.name);
        if (entry.isDirectory()) {
          dirs.add(safeRel);
          await visit(childAbs, safeRel);
        } else if (entry.isFile()) {
          const st = await fs.stat(childAbs).catch(() => null);
          if (!st || st.size > MAX_SYNC_FILE_BYTES) continue;
          const buf = await fs.readFile(childAbs).catch(() => null);
          if (!buf) continue;
          const check = classifyUploadedFile(entry.name, buf);
          if (!check.allowed) continue;
          if (check.kind === "text_file") {
            textFiles.set(safeRel, buf.toString("utf8"));
          } else {
            binaryFiles.set(safeRel, {
              buf,
              hash: sha256Buffer(buf),
              mime: resolveMimeType(entry.name),
            });
          }
        }
      }
    };

    await visit(rootReal, "");
    return { textFiles, binaryFiles, dirs };
  }

  private async syncWorkspaceToProject(
    sandbox: ProjectSandbox,
    beforeSnapshot: SandboxMaterializeSnapshot
  ): Promise<void> {
    await this.withSandboxLock(sandbox, async () => {
      const { beforeTextByRel, beforeBinaryHashByRel, beforeDirPaths } = beforeSnapshot;
      const { textFiles: diskFiles, binaryFiles: diskBinaryFiles, dirs: diskDirs } =
        await this.walkWorkspaceFiles(sandbox.rootDir);

      const project = await db.getProjectById(sandbox.projectId);
      if (!project) return;

      let currentNodes = await db.listProjectNodes(sandbox.projectId);
      const pathMap = buildNodePathMap(currentNodes);

      const nodeByRel = new Map<string, DbProjectNode>();
      for (const node of currentNodes) {
        const relRaw = pathMap.get(node.id);
        if (!relRaw) continue;
        try {
          nodeByRel.set(sanitizeProjectRelativePath(relRaw), node);
        } catch {
          // ignore
        }
      }

      let treeChanged = false;
      let filesChanged = false;

      const syncCreatedNodeToDrive = async (nodeId: string, content: Buffer | string | null) => {
        try {
          const latestNodes = await db.listProjectNodes(sandbox.projectId);
          const created = latestNodes.find((n) => sameUuid(n.id, nodeId));
          if (!created) return;
          const synced = await syncExplicitNodeCreateToDrive({
            project,
            nodes: latestNodes,
            node: created,
            content,
            driveService: this.driveService,
          });
          currentNodes = await db.listProjectNodes(sandbox.projectId);
          const rel = buildNodePathMap(currentNodes).get(synced.id);
          if (rel) {
            try {
              nodeByRel.set(sanitizeProjectRelativePath(rel), synced);
            } catch {
              // ignore
            }
          }
        } catch (err) {
          console.warn(
            "[Anvil Terminal] Drive create sync warning:",
            err instanceof Error ? err.message : err
          );
        }
      };

      const ensureFolderChain = async (folderRel: string): Promise<string | null> => {
        if (!folderRel) return null;
        const segments = folderRel.split("/").filter(Boolean);
        let parentId: string | null = null;
        let runningPath = "";

        for (const seg of segments) {
          runningPath = runningPath ? `${runningPath}/${seg}` : seg;
          const existing = nodeByRel.get(runningPath);
          if (existing) {
            if (existing.nodeType !== "folder") return null;
            parentId = existing.id;
            continue;
          }
          const folderId = newUuid();
          await db.createProjectNode({
            id: folderId,
            projectId: sandbox.projectId,
            parentId,
            name: seg,
            nodeType: "folder",
            contentText: null,
            storagePath: null,
            mimeType: "inode/directory",
          });
          const created: DbProjectNode = {
            id: folderId,
            projectId: sandbox.projectId,
            parentId,
            name: seg,
            uniqueSiblingKey: "",
            nodeType: "folder",
            contentText: null,
            storagePath: null,
            mimeType: "inode/directory",
            updatedAt: new Date().toISOString(),
          };
          nodeByRel.set(runningPath, created);
          await syncCreatedNodeToDrive(folderId, null);
          parentId = folderId;
          treeChanged = true;
        }
        return parentId;
      };

      // Create directories created by mkdir or downloads
      const sortedDirs = Array.from(diskDirs).sort((a, b) => a.length - b.length);
      for (const d of sortedDirs) {
        if (!nodeByRel.has(d)) {
          await ensureFolderChain(d);
        }
      }

      // Create or update text files -> DB + Yjs + Google Drive
      for (const [rel, diskText] of diskFiles) {
        const existing = nodeByRel.get(rel);
        const beforeText = beforeTextByRel.get(rel);

        if (existing) {
          if (existing.nodeType === "text_file" && beforeText !== undefined && diskText !== beforeText) {
            await db.updateProjectNodeContent(existing.id, diskText);
            this.yjs.replaceNodeText(sandbox.projectId, existing.id, diskText);
            await this.yjs.flushNodeDoc(sandbox.projectId, existing.id);
            await syncSavedTextNodeToDrive({
              projectId: sandbox.projectId,
              nodeId: existing.id,
              contentText: diskText,
              forceOverwrite: true,
              driveService: this.driveService,
            }).catch((err) => {
              console.warn(
                "[Anvil Terminal] Drive edit sync warning:",
                err instanceof Error ? err.message : err
              );
            });
            filesChanged = true;
          }
        } else {
          const slashIdx = rel.lastIndexOf("/");
          const parentDir = slashIdx > -1 ? rel.slice(0, slashIdx) : "";
          const fileName = slashIdx > -1 ? rel.slice(slashIdx + 1) : rel;
          const parentId = parentDir ? await ensureFolderChain(parentDir) : null;
          if (parentDir && !parentId) continue;

          const nodeId = newUuid();
          await db.createProjectNode({
            id: nodeId,
            projectId: sandbox.projectId,
            parentId,
            name: fileName,
            nodeType: "text_file",
            contentText: diskText,
            storagePath: null,
            mimeType: resolveMimeType(fileName),
          });
          await syncCreatedNodeToDrive(nodeId, diskText);
          treeChanged = true;
          filesChanged = true;
        }
      }

      // Create or update binary assets downloaded/generated in Terminal -> Storage + DB + Google Drive
      for (const [rel, binInfo] of diskBinaryFiles) {
        const existing = nodeByRel.get(rel);
        const beforeHash = beforeBinaryHashByRel.get(rel);
        if (existing) {
          if (existing.nodeType === "binary_asset" && beforeHash !== undefined && binInfo.hash !== beforeHash) {
            const storagePath = `projects/${sandbox.projectId}/assets/${existing.id}/${existing.name}`;
            await uploadAssetBuffer(storagePath, binInfo.buf, binInfo.mime);
            await db.updateProjectNodeAsset(existing.id, storagePath, binInfo.mime);
            await syncExplicitNodeCreateToDrive({
              project,
              nodes: await db.listProjectNodes(sandbox.projectId),
              node: { ...existing, storagePath, mimeType: binInfo.mime },
              content: binInfo.buf,
              driveService: this.driveService,
            }).catch((err) => {
              console.warn(
                "[Anvil Terminal] Drive asset update sync warning:",
                err instanceof Error ? err.message : err
              );
            });
            filesChanged = true;
          }
        } else {
          const slashIdx = rel.lastIndexOf("/");
          const parentDir = slashIdx > -1 ? rel.slice(0, slashIdx) : "";
          const fileName = slashIdx > -1 ? rel.slice(slashIdx + 1) : rel;
          const parentId = parentDir ? await ensureFolderChain(parentDir) : null;
          if (parentDir && !parentId) continue;

          const nodeId = newUuid();
          const storagePath = `projects/${sandbox.projectId}/assets/${nodeId}/${fileName}`;
          await uploadAssetBuffer(storagePath, binInfo.buf, binInfo.mime);
          await db.createProjectNode({
            id: nodeId,
            projectId: sandbox.projectId,
            parentId,
            name: fileName,
            nodeType: "binary_asset",
            contentText: null,
            storagePath,
            mimeType: binInfo.mime,
          });
          await syncCreatedNodeToDrive(nodeId, binInfo.buf);
          treeChanged = true;
          filesChanged = true;
        }
      }

      // Delete files and directories removed by terminal commands (rm, rmdir, mv) from DB AND Drive
      const deletePaths: string[] = [];
      for (const beforeRel of beforeTextByRel.keys()) {
        if (!diskFiles.has(beforeRel)) deletePaths.push(beforeRel);
      }
      for (const beforeBinRel of beforeBinaryHashByRel.keys()) {
        if (!diskBinaryFiles.has(beforeBinRel)) deletePaths.push(beforeBinRel);
      }
      for (const beforeDirRel of Array.from(beforeDirPaths).sort((a, b) => b.length - a.length)) {
        if (!diskDirs.has(beforeDirRel)) deletePaths.push(beforeDirRel);
      }

      for (const delRel of deletePaths) {
        const existing = nodeByRel.get(delRel);
        if (!existing) continue;
        const freshNodes = await db.listProjectNodes(sandbox.projectId);
        if (freshNodes.some((n) => sameUuid(n.id, existing.id))) {
          const deleted = await deleteSubtreeFromProject(freshNodes, existing.id, async (n) => {
            if (n.nodeType === "text_file") {
              await this.yjs.dropNodeDoc(sandbox.projectId, n.id);
            }
          });
          await syncExplicitNodeDeletesToDrive(deleted, this.driveService).catch((err) => {
            console.warn(
              "[Anvil Terminal] Drive delete sync warning:",
              err instanceof Error ? err.message : err
            );
          });
          treeChanged = true;
          filesChanged = true;
        }
      }

      sandbox.trackedTextFiles = new Set(diskFiles.keys());
      sandbox.trackedBinaryFiles = new Set(diskBinaryFiles.keys());
      sandbox.trackedDirs = new Set(diskDirs);

      if (treeChanged) {
        this.events.emitTreeUpdated(sandbox.projectId);
      }
      if (filesChanged) {
        this.events.schedulePreviewReload(sandbox.projectId, "terminal-sync");
      }
    });
  }

  async openTerminal(
    socketId: string,
    user: { id: string; username: string },
    projectId: string,
    rawTermId: string
  ): Promise<{ ok: true; termId: string; cwd: string; projectName: string } | { ok: false; error: string }> {
    const termId = rawTermId.trim();
    if (!termId || termId.length > 64) {
      return { ok: false, error: "Invalid terminal ID." };
    }

    const activeForSocket = Array.from(this.terminals.values()).filter((t) => t.socketId === socketId);
    const key = this.termKey(socketId, termId);
    if (!this.terminals.has(key) && activeForSocket.length >= MAX_TERMINALS_PER_SOCKET) {
      return { ok: false, error: `Maximum ${MAX_TERMINALS_PER_SOCKET} concurrent terminal tabs reached.` };
    }

    const access = await assertProjectAccess(projectId, user.id);
    const sandbox = await this.ensureSandbox(socketId, projectId, user.id);
    await this.pullRemoteDriveIfConnected(projectId);
    await this.materializeWorkspace(sandbox);

    const existing = this.terminals.get(key);
    if (existing) {
      return { ok: true, termId, cwd: existing.relCwd, projectName: access.project.name };
    }

    const session: TerminalSession = {
      termId,
      socketId,
      projectId,
      userId: user.id,
      username: user.username,
      sandbox,
      relCwd: "",
      sessionEnv: {},
      runningChild: null,
      killTimer: null,
    };
    this.terminals.set(key, session);
    return { ok: true, termId, cwd: "", projectName: access.project.name };
  }

  async execCommand(
    socketId: string,
    rawTermId: string,
    rawCommand: string
  ): Promise<{ ok: boolean; error?: string }> {
    const session = this.terminals.get(this.termKey(socketId, rawTermId));
    if (!session) {
      return { ok: false, error: "Terminal session is not open." };
    }
    const access = await assertProjectAccess(session.projectId, session.userId);
    if (access.workspaceAccess?.role === "viewer") {
      this.io.to(socketId).emit("terminal:output", {
        termId: session.termId,
        data: "Permission denied: workspace viewers have read-only access.\n",
        stream: "stderr",
      });
      this.io.to(socketId).emit("terminal:exit", {
        termId: session.termId,
        code: 1,
        signal: null,
        cwd: session.relCwd,
      });
      return { ok: false, error: "Workspace viewers have read-only access." };
    }

    if (session.runningChild) {
      return { ok: false, error: "A process is already running in this terminal. Press Ctrl+C to stop it." };
    }

    const command = rawCommand.replace(/\r?\n$/, "");
    if (command.length > MAX_COMMAND_LENGTH) {
      return { ok: false, error: `Command exceeds ${MAX_COMMAND_LENGTH} characters.` };
    }

    const emitOutput = (data: string, stream: "stdout" | "stderr" | "system") => {
      this.io.to(socketId).emit("terminal:output", {
        termId: session.termId,
        data,
        stream,
      });
    };
    const emitExit = (code: number | null, signal: string | null = null) => {
      this.io.to(socketId).emit("terminal:exit", {
        termId: session.termId,
        code,
        signal,
        cwd: session.relCwd,
      });
    };

    const trimmed = command.trim();
    if (!trimmed) {
      emitExit(0);
      return { ok: true };
    }

    const beforeSnapshot = await this.materializeWorkspace(session.sandbox);

    // Handle standalone built-in commands cleanly across Windows / macOS / Linux
    if (!SHELL_OPERATOR_PATTERN.test(trimmed)) {
      if (trimmed === "clear" || trimmed === "cls") {
        this.io.to(socketId).emit("terminal:clear", { termId: session.termId });
        emitExit(0);
        return { ok: true };
      }

      if (trimmed === "pwd") {
        emitOutput(`/workspace${session.relCwd ? `/${session.relCwd}` : ""}\n`, "stdout");
        emitExit(0);
        return { ok: true };
      }

      if (trimmed === "help") {
        emitOutput(
          [
            "\x1b[36mAnvil Integrated Workspace Terminal\x1b[0m",
            "  Run project commands directly inside your isolated cloud workspace sandbox.",
            "  Built-ins: \x1b[33mcd <dir>\x1b[0m, \x1b[33mpwd\x1b[0m, \x1b[33mclear\x1b[0m, \x1b[33mexport K=V\x1b[0m, \x1b[33munset K\x1b[0m, \x1b[33mhelp\x1b[0m",
            "  Shortcuts: \x1b[33mTab\x1b[0m autocomplete • \x1b[33m↑/↓\x1b[0m history • \x1b[33mCtrl+C\x1b[0m stop process • \x1b[33mCtrl+L\x1b[0m clear",
            "",
          ].join("\n"),
          "system"
        );
        emitExit(0);
        return { ok: true };
      }

      if (trimmed === "cd" || /^cd\s+/.test(trimmed)) {
        const arg = trimmed === "cd" ? "" : trimmed.slice(2).trim();
        const res = await resolveWorkspaceCd(session.sandbox.rootDir, session.relCwd, arg);
        if (!res.ok) {
          emitOutput(`${res.error}\n`, "stderr");
          emitExit(1);
          return { ok: true };
        }
        session.relCwd = res.relCwd;
        this.io.to(socketId).emit("terminal:cwd", {
          termId: session.termId,
          cwd: session.relCwd,
        });
        emitExit(0);
        return { ok: true };
      }

      const exportMatch = /^export\s+([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(trimmed);
      if (exportMatch) {
        const key = exportMatch[1]!;
        const val = exportMatch[2]!.trim().replace(/^(['"])(.*)\1$/, "$2");
        if (isSecretEnvKey(key) || PROTECTED_EXPORT_KEYS.has(key.toUpperCase())) {
          emitOutput(`export: variable "${key}" is restricted in sandboxed workspace\n`, "stderr");
          emitExit(1);
          return { ok: true };
        }
        session.sessionEnv[key] = val;
        emitExit(0);
        return { ok: true };
      }

      const unsetMatch = /^unset\s+([A-Za-z_][A-Za-z0-9_]*)$/.exec(trimmed);
      if (unsetMatch) {
        delete session.sessionEnv[unsetMatch[1]!];
        emitExit(0);
        return { ok: true };
      }
    }

    const cwdCheck = await resolveWorkspaceCd(session.sandbox.rootDir, session.relCwd, ".");
    const absCwd = cwdCheck.ok ? cwdCheck.absCwd : session.sandbox.rootDir;
    const cleanEnv = buildSanitizedTerminalEnv(session.sandbox.rootDir, session.sessionEnv);

    const child = spawn(command, {
      cwd: absCwd,
      env: cleanEnv,
      shell: true,
      windowsHide: true,
      detached: process.platform !== "win32",
    });

    session.runningChild = child;
    let totalBytes = 0;
    let truncated = false;
    let finalized = false;

    const clearTimer = () => {
      if (session.killTimer) {
        clearTimeout(session.killTimer);
        session.killTimer = null;
      }
    };

    session.killTimer = setTimeout(() => {
      if (session.runningChild === child) {
        emitOutput(`\n\x1b[33m[Process timed out after ${COMMAND_TIMEOUT_MS / 1000}s]\x1b[0m\n`, "stderr");
        killProcessTree(child, "SIGKILL");
      }
    }, COMMAND_TIMEOUT_MS);

    const handleChunk = (chunkText: string, stream: "stdout" | "stderr") => {
      if (truncated) return;
      totalBytes += Buffer.byteLength(chunkText, "utf8");
      if (totalBytes > MAX_OUTPUT_BYTES) {
        truncated = true;
        emitOutput(
          "\n\x1b[33m[Output truncated: 512 KB limit reached for single command]\x1b[0m\n",
          "stderr"
        );
        killProcessTree(child, "SIGKILL");
        return;
      }
      emitOutput(chunkText, stream);
    };

    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => handleChunk(chunk, "stdout"));
    child.stderr?.on("data", (chunk: string) => handleChunk(chunk, "stderr"));

    const finishExecution = async (code: number | null, signal: string | null) => {
      if (finalized) return;
      finalized = true;
      clearTimer();
      if (session.runningChild === child) {
        session.runningChild = null;
      }

      // Sync newly created/edited/removed text & binary files back to cloud project tree and Google Drive
      if (this.terminals.has(this.termKey(socketId, rawTermId))) {
        await this.syncWorkspaceToProject(session.sandbox, beforeSnapshot).catch(() => undefined);
      }
      emitExit(code, signal);
    };

    child.on("error", (err) => {
      emitOutput(`${err.message}\n`, "stderr");
      void finishExecution(1, null);
    });

    child.on("close", (code, signal) => {
      void finishExecution(code, signal);
    });

    return { ok: true };
  }

  sendInput(socketId: string, rawTermId: string, data: string): void {
    const session = this.terminals.get(this.termKey(socketId, rawTermId));
    const child = session?.runningChild;
    if (!child || !child.stdin || child.stdin.destroyed) return;
    try {
      child.stdin.write(data);
    } catch {
      // ignore closed pipe
    }
  }

  sendSignal(socketId: string, rawTermId: string, signal: "SIGINT" | "SIGTERM" = "SIGINT"): void {
    const session = this.terminals.get(this.termKey(socketId, rawTermId));
    const child = session?.runningChild;
    if (!child) return;

    this.io.to(socketId).emit("terminal:output", {
      termId: session.termId,
      data: "^C\n",
      stream: "system",
    });

    killProcessTree(child, signal);
    setTimeout(() => {
      if (session.runningChild === child) {
        killProcessTree(child, "SIGKILL");
      }
    }, 500);
  }

  closeTerminal(socketId: string, rawTermId: string): void {
    const key = this.termKey(socketId, rawTermId);
    const session = this.terminals.get(key);
    if (!session) return;
    if (session.killTimer) {
      clearTimeout(session.killTimer);
      session.killTimer = null;
    }
    if (session.runningChild) {
      killProcessTree(session.runningChild, "SIGKILL");
      session.runningChild = null;
    }
    this.terminals.delete(key);
  }

  cleanupSocket(socketId: string): void {
    for (const [key, session] of Array.from(this.terminals.entries())) {
      if (session.socketId === socketId) {
        this.closeTerminal(socketId, session.termId);
        this.terminals.delete(key);
      }
    }

    for (const [key, sandbox] of Array.from(this.sandboxes.entries())) {
      if (key.startsWith(`${socketId}:`)) {
        this.sandboxes.delete(key);
        void fs.rm(sandbox.rootDir, { recursive: true, force: true }).catch(() => undefined);
      }
    }
  }
}
