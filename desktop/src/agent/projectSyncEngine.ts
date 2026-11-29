import crypto from "crypto";
import fs from "fs/promises";
import fsSync from "fs";
import path from "path";
import { LocalAgentManager } from "./localAgentManager";
import {
  CloudNodePayload,
  SyncPullResult,
  SyncPushResult,
} from "../shared/desktopTypes";

interface SyncedNodeMeta {
  nodeId: string;
  relativePath: string;
  hash: string;
  mtime: number;
  nodeType: "text_file" | "binary_asset" | "folder";
}

interface ProjectSyncMetadata {
  projectId: string;
  lastSyncedAt: number;
  nodes: Record<string, SyncedNodeMeta>; // keyed by nodeId
}

export class ProjectSyncEngine {
  private agentManager: LocalAgentManager;

  constructor(agentManager: LocalAgentManager) {
    this.agentManager = agentManager;
  }

  public hashBuffer(buf: Buffer): string {
    return crypto.createHash("sha256").update(buf).digest("hex");
  }

  public hashString(str: string): string {
    return crypto.createHash("sha256").update(str, "utf-8").digest("hex");
  }

  private getMetaFilePath(projectDir: string): string {
    return path.join(projectDir, ".anvil", "sync_metadata.json");
  }

  private async loadMetadata(projectDir: string, projectId: string): Promise<ProjectSyncMetadata> {
    const metaPath = this.getMetaFilePath(projectDir);
    if (fsSync.existsSync(metaPath)) {
      try {
        const raw = await fs.readFile(metaPath, "utf-8");
        return JSON.parse(raw);
      } catch {
        // Fallback
      }
    }
    return {
      projectId,
      lastSyncedAt: 0,
      nodes: {},
    };
  }

  private async saveMetadata(projectDir: string, meta: ProjectSyncMetadata): Promise<void> {
    const dotAnvil = path.join(projectDir, ".anvil");
    if (!fsSync.existsSync(dotAnvil)) {
      await fs.mkdir(dotAnvil, { recursive: true, mode: 0o755 });
    }
    const metaPath = this.getMetaFilePath(projectDir);
    await fs.writeFile(metaPath, JSON.stringify(meta, null, 2), "utf-8");
  }

  public buildNodePathMap(nodes: CloudNodePayload[]): Map<string, string> {
    const byId = new Map<string, CloudNodePayload>();
    for (const node of nodes) {
      byId.set(node.id, node);
    }

    const pathMap = new Map<string, string>();

    const getRelPath = (node: CloudNodePayload): string => {
      if (pathMap.has(node.id)) {
        return pathMap.get(node.id)!;
      }
      if (!node.parentId) {
        pathMap.set(node.id, node.name);
        return node.name;
      }
      const parent = byId.get(node.parentId);
      if (!parent) {
        pathMap.set(node.id, node.name);
        return node.name;
      }
      const p = `${getRelPath(parent)}/${node.name}`;
      pathMap.set(node.id, p);
      return p;
    };

    for (const node of nodes) {
      getRelPath(node);
    }

    return pathMap;
  }

  /**
   * Pull changes from authoritative Cloud into local working copy.
   */
  public async syncPull(
    projectId: string,
    cloudNodes: CloudNodePayload[]
  ): Promise<SyncPullResult> {
    const projectDir = this.agentManager.getProjectDir(projectId);
    this.agentManager.assertWithinRoot(projectDir);

    if (!fsSync.existsSync(projectDir)) {
      await fs.mkdir(projectDir, { recursive: true, mode: 0o755 });
    }

    const meta = await this.loadMetadata(projectDir, projectId);
    const pathMap = this.buildNodePathMap(cloudNodes);

    let createdFiles = 0;
    let updatedFiles = 0;
    let deletedFiles = 0;
    const conflicts: Array<{ path: string; reason: string }> = [];

    const activeCloudNodeIds = new Set<string>();

    for (const node of cloudNodes) {
      activeCloudNodeIds.add(node.id);
      const relPath = pathMap.get(node.id);
      if (!relPath) continue;

      const fullPath = this.agentManager.assertWithinProject(
        projectId,
        path.join(projectDir, ...relPath.split("/"))
      );

      if (node.nodeType === "folder") {
        if (!fsSync.existsSync(fullPath)) {
          await fs.mkdir(fullPath, { recursive: true, mode: 0o755 });
        }
        meta.nodes[node.id] = {
          nodeId: node.id,
          relativePath: relPath,
          hash: "",
          mtime: Date.now(),
          nodeType: "folder",
        };
        continue;
      }

      // Text file
      if (node.nodeType === "text_file") {
        const cloudContent = node.contentText ?? "";
        const cloudHash = this.hashString(cloudContent);
        const prevMeta = meta.nodes[node.id];

        await fs.mkdir(path.dirname(fullPath), { recursive: true, mode: 0o755 });

        if (fsSync.existsSync(fullPath)) {
          const localBuf = await fs.readFile(fullPath);
          const localHash = this.hashBuffer(localBuf);

          if (localHash === cloudHash) {
            // In sync, just update mtime
            meta.nodes[node.id] = {
              nodeId: node.id,
              relativePath: relPath,
              hash: cloudHash,
              mtime: (await fs.stat(fullPath)).mtimeMs,
              nodeType: "text_file",
            };
            continue;
          }

          // Check if local was modified since last sync
          if (prevMeta && prevMeta.hash !== localHash) {
            // Local modified AND cloud modified -> conflict
            const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
            const conflictPath = `${fullPath}.conflict.${timestamp}`;
            await fs.writeFile(conflictPath, localBuf);

            conflicts.push({
              path: relPath,
              reason: `Local file had unsaved changes. Preserved local copy as ${path.basename(conflictPath)} and applied cloud version.`,
            });
          }

          // Write cloud version atomically
          const tmpPath = `${fullPath}.tmp.${Date.now()}`;
          await fs.writeFile(tmpPath, cloudContent, "utf-8");
          await fs.rename(tmpPath, fullPath);
          updatedFiles++;
        } else {
          // File does not exist locally -> create
          await fs.writeFile(fullPath, cloudContent, "utf-8");
          createdFiles++;
        }

        const stat = await fs.stat(fullPath);
        meta.nodes[node.id] = {
          nodeId: node.id,
          relativePath: relPath,
          hash: cloudHash,
          mtime: stat.mtimeMs,
          nodeType: "text_file",
        };
      }
    }

    // Check for nodes deleted in cloud
    for (const [nodeId, prev] of Object.entries(meta.nodes)) {
      if (!activeCloudNodeIds.has(nodeId)) {
        const fullPath = path.join(projectDir, ...prev.relativePath.split("/"));
        if (fsSync.existsSync(fullPath)) {
          try {
            const currentBuf = await fs.readFile(fullPath);
            const currentHash = this.hashBuffer(currentBuf);
            if (currentHash === prev.hash) {
              // Untouched locally, safe to delete
              await fs.rm(fullPath, { recursive: true, force: true });
              deletedFiles++;
            } else {
              // User edited locally after cloud deletion
              conflicts.push({
                path: prev.relativePath,
                reason: "File was deleted in cloud but modified locally. Kept local file.",
              });
            }
          } catch {
            // Ignored
          }
        }
        delete meta.nodes[nodeId];
      }
    }

    meta.lastSyncedAt = Date.now();
    await this.saveMetadata(projectDir, meta);

    return {
      projectId,
      createdFiles,
      updatedFiles,
      deletedFiles,
      conflicts,
      localPath: projectDir,
    };
  }

  /**
   * Scan local working copy to identify changes ready to upload to authoritative Cloud.
   */
  public async syncPush(projectId: string): Promise<SyncPushResult> {
    const projectDir = this.agentManager.getProjectDir(projectId);
    this.agentManager.assertWithinRoot(projectDir);

    const meta = await this.loadMetadata(projectDir, projectId);

    const createdNodes: Array<{ path: string; name: string; content?: string }> = [];
    const updatedNodes: Array<{ nodeId: string; path: string; content?: string }> = [];
    const deletedNodes: Array<{ nodeId: string; path: string }> = [];
    const conflicts: Array<{ path: string; reason: string }> = [];

    // Map existing synced nodes by relative path
    const metaByPath = new Map<string, SyncedNodeMeta>();
    for (const node of Object.values(meta.nodes)) {
      metaByPath.set(node.relativePath, node);
    }

    // Walk local files
    const localFiles = await this.walkLocalFiles(projectDir);
    const visitedPaths = new Set<string>();

    for (const relPath of localFiles) {
      visitedPaths.add(relPath);
      const fullPath = path.join(projectDir, ...relPath.split("/"));
      const content = await fs.readFile(fullPath, "utf-8");
      const currentHash = this.hashString(content);

      const existingMeta = metaByPath.get(relPath);

      if (!existingMeta) {
        // New file created locally
        createdNodes.push({
          path: relPath,
          name: path.basename(relPath),
          content,
        });
      } else if (existingMeta.hash !== currentHash) {
        // File modified locally
        updatedNodes.push({
          nodeId: existingMeta.nodeId,
          path: relPath,
          content,
        });
      }
    }

    // Check for files deleted locally
    for (const [relPath, nodeMeta] of metaByPath.entries()) {
      if (nodeMeta.nodeType !== "folder" && !visitedPaths.has(relPath)) {
        deletedNodes.push({
          nodeId: nodeMeta.nodeId,
          path: relPath,
        });
      }
    }

    return {
      projectId,
      createdNodes,
      updatedNodes,
      deletedNodes,
      conflicts,
    };
  }

  private async walkLocalFiles(rootDir: string, relPrefix = ""): Promise<string[]> {
    const absDir = relPrefix ? path.join(rootDir, relPrefix) : rootDir;
    const entries = await fs.readdir(absDir, { withFileTypes: true });
    const results: string[] = [];

    for (const entry of entries) {
      if (entry.name.startsWith(".anvil") || entry.name === ".git" || entry.name === "node_modules") {
        continue;
      }
      const relPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        results.push(...(await this.walkLocalFiles(rootDir, relPath)));
      } else if (entry.isFile()) {
        results.push(relPath);
      }
    }

    return results;
  }
}
