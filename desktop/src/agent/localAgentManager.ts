import fs from "fs/promises";
import fsSync from "fs";
import path from "path";
import os from "os";
import {
  LocalAgentStatus,
  LocalProjectInfo,
  LocalProjectInitOptions,
} from "../shared/desktopTypes";

async function openPathSafely(targetPath: string): Promise<boolean> {
  try {
    // Dynamically resolve electron shell so unit tests can run outside Electron runtime
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const electron = require("electron");
    if (electron && electron.shell && typeof electron.shell.openPath === "function") {
      const res = await electron.shell.openPath(targetPath);
      return res === "";
    }
  } catch {
    // Non-electron test environment
  }
  return true;
}

export class LocalAgentManager {
  private authorizedRootDir: string;
  private running = false;
  private activeTerminalCount = 0;
  private projectCache = new Map<string, LocalProjectInfo>();

  constructor(customRootDir?: string) {
    this.authorizedRootDir = customRootDir
      ? path.resolve(customRootDir)
      : path.join(os.homedir(), "AnvilProjects");
  }

  public async start(): Promise<void> {
    if (!fsSync.existsSync(this.authorizedRootDir)) {
      await fs.mkdir(this.authorizedRootDir, { recursive: true, mode: 0o755 });
    }
    this.running = true;
  }

  public async stop(): Promise<void> {
    this.running = false;
  }

  public getStatus(): LocalAgentStatus {
    return {
      running: this.running,
      version: "1.0.0",
      platform: process.platform,
      arch: process.arch,
      authorizedRootDir: this.authorizedRootDir,
      activeTerminals: this.activeTerminalCount,
      syncedProjects: Array.from(this.projectCache.keys()),
    };
  }

  public getAuthorizedRootDir(): string {
    return this.authorizedRootDir;
  }

  public setTerminalCount(count: number): void {
    this.activeTerminalCount = Math.max(0, count);
  }

  public sanitizeProjectFolderName(name: string, projectId: string): string {
    const cleanName = name
      .replace(/[^a-zA-Z0-9_\-.]/g, "_")
      .replace(/_+/g, "_")
      .slice(0, 40)
      .replace(/^[._]+|[._]+$/g, "");
    const safeName = cleanName || "project";
    const shortId = projectId.replace(/-/g, "").slice(0, 8);
    return `${safeName}_${shortId}`;
  }

  public getProjectDir(projectId: string, projectName?: string): string {
    const cached = this.projectCache.get(projectId);
    if (cached) {
      return cached.localPath;
    }
    const folderName = this.sanitizeProjectFolderName(projectName || "project", projectId);
    const resolved = path.resolve(this.authorizedRootDir, folderName);
    this.assertWithinRoot(resolved);
    return resolved;
  }

  public assertWithinRoot(targetPath: string): void {
    const resolvedTarget = path.resolve(targetPath);
    const resolvedRoot = path.resolve(this.authorizedRootDir);
    const relative = path.relative(resolvedRoot, resolvedTarget);

    if (relative.startsWith("..") || path.isAbsolute(relative)) {
      throw new Error(`Security Violation: Path "${targetPath}" escapes the authorized root "${this.authorizedRootDir}".`);
    }
  }

  public assertWithinProject(projectId: string, targetPath: string): string {
    const projectDir = this.getProjectDir(projectId);
    const resolvedTarget = path.resolve(targetPath);
    const relative = path.relative(projectDir, resolvedTarget);

    if (relative.startsWith("..") || path.isAbsolute(relative)) {
      throw new Error(`Security Violation: Path "${targetPath}" escapes project workspace directory.`);
    }

    return resolvedTarget;
  }

  public async initProject(options: LocalProjectInitOptions): Promise<LocalProjectInfo> {
    const projectDir = this.getProjectDir(options.projectId, options.projectName);
    this.assertWithinRoot(projectDir);

    if (!fsSync.existsSync(projectDir)) {
      await fs.mkdir(projectDir, { recursive: true, mode: 0o755 });
    }

    const dotAnvil = path.join(projectDir, ".anvil");
    if (!fsSync.existsSync(dotAnvil)) {
      await fs.mkdir(dotAnvil, { recursive: true, mode: 0o755 });
    }

    const metaFile = path.join(dotAnvil, "metadata.json");
    let lastSyncedAt: number | undefined;
    let cloudRevision: string | undefined;

    if (fsSync.existsSync(metaFile)) {
      try {
        const raw = await fs.readFile(metaFile, "utf-8");
        const parsed = JSON.parse(raw);
        lastSyncedAt = parsed.lastSyncedAt;
        cloudRevision = parsed.cloudRevision;
      } catch {
        // Ignored if corrupt, will be recreated
      }
    } else {
      await fs.writeFile(
        metaFile,
        JSON.stringify(
          {
            projectId: options.projectId,
            projectName: options.projectName,
            createdAt: Date.now(),
            version: "1.0.0",
          },
          null,
          2
        ),
        "utf-8"
      );
    }

    const isGitRepo = fsSync.existsSync(path.join(projectDir, ".git"));

    const info: LocalProjectInfo = {
      projectId: options.projectId,
      projectName: options.projectName,
      localPath: projectDir,
      exists: true,
      lastSyncedAt,
      cloudRevision,
      isGitRepo,
    };

    this.projectCache.set(options.projectId, info);
    return info;
  }

  public async getProjectInfo(projectId: string): Promise<LocalProjectInfo> {
    const cached = this.projectCache.get(projectId);
    if (cached && fsSync.existsSync(cached.localPath)) {
      return cached;
    }

    const projectDir = this.getProjectDir(projectId);
    const exists = fsSync.existsSync(projectDir);

    let lastSyncedAt: number | undefined;
    let cloudRevision: string | undefined;
    const metaFile = path.join(projectDir, ".anvil", "metadata.json");

    if (exists && fsSync.existsSync(metaFile)) {
      try {
        const raw = await fs.readFile(metaFile, "utf-8");
        const parsed = JSON.parse(raw);
        lastSyncedAt = parsed.lastSyncedAt;
        cloudRevision = parsed.cloudRevision;
      } catch {
        // Ignored
      }
    }

    const isGitRepo = exists && fsSync.existsSync(path.join(projectDir, ".git"));

    const info: LocalProjectInfo = {
      projectId,
      projectName: path.basename(projectDir),
      localPath: projectDir,
      exists,
      lastSyncedAt,
      cloudRevision,
      isGitRepo,
    };

    if (exists) {
      this.projectCache.set(projectId, info);
    }

    return info;
  }

  public async openInFolder(projectId: string): Promise<boolean> {
    const info = await this.getProjectInfo(projectId);
    if (!info.exists) {
      return false;
    }
    return openPathSafely(info.localPath);
  }
}
