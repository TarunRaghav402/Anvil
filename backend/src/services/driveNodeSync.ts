import { db, sameUuid, type DbProject, type DbProjectNode, type DbWorkspace } from "./db.js";
import { buildNodePathMap } from "./projectTree.js";
import {
  GoogleDriveError,
  googleDriveService,
  type DriveFileMetadata,
  type GoogleDriveService,
} from "./googleDriveService.js";
import { downloadAssetBuffer, uploadAssetBuffer } from "./storageService.js";
import { validateNodeName } from "../utils/filenames.js";
import { classifyUploadedFile, resolveMimeType } from "../utils/fileTypes.js";

const nodeSyncQueues = new Map<string, Promise<unknown>>();

function enqueueNodeSync<T>(nodeId: string, op: () => Promise<T>): Promise<T> {
  const key = nodeId.replace(/-/g, "").toLowerCase();
  const prev = nodeSyncQueues.get(key) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(op);
  nodeSyncQueues.set(key, next);
  void next.finally(() => {
    if (nodeSyncQueues.get(key) === next) {
      nodeSyncQueues.delete(key);
    }
  });
  return next;
}

/**
 * Resolves the workspace & root Google Drive folder ID for a project if linked.
 */
export async function resolveWorkspaceDriveRoot(
  project: DbProject
): Promise<{ workspace: DbWorkspace; folderId: string } | null> {
  if (!project.workspaceId) return null;
  const workspace = await db.getWorkspaceById(project.workspaceId);
  if (!workspace || !workspace.googleDriveFolderId) return null;
  return { workspace, folderId: workspace.googleDriveFolderId };
}

/**
 * Resolves (and creates only if an explicit child node is created under an unlinked folder)
 * the parent Google Drive folder ID for an explicit file/folder operation inside a project.
 */
async function ensureExplicitDriveParentId(
  project: DbProject,
  workspaceRootFolderId: string,
  nodes: DbProjectNode[],
  parentId: string | null,
  driveService: GoogleDriveService
): Promise<string> {
  if (!parentId) {
    return workspaceRootFolderId;
  }
  const parentNode = nodes.find((n) => sameUuid(n.id, parentId));
  if (!parentNode || parentNode.nodeType !== "folder") {
    throw new GoogleDriveError("Target parent folder does not exist in this project.", 400);
  }
  if (parentNode.googleDriveFileId) {
    return parentNode.googleDriveFileId;
  }

  const grandParentDriveId = await ensureExplicitDriveParentId(
    project,
    workspaceRootFolderId,
    nodes,
    parentNode.parentId,
    driveService
  );
  const createdFolder = await driveService.createExplicitFolder(parentNode.name, grandParentDriveId);
  await db.updateProjectNodeDriveMeta({
    id: parentNode.id,
    googleDriveFileId: createdFolder.id,
    driveModifiedTime: createdFolder.modifiedTime ?? null,
    syncStatus: "synced",
  });
  parentNode.googleDriveFileId = createdFolder.id;
  return createdFolder.id;
}

async function createNodeInDriveUnlocked(input: {
  project: DbProject;
  nodes: DbProjectNode[];
  node: DbProjectNode;
  content?: Buffer | string | null;
  driveService?: GoogleDriveService;
}): Promise<DbProjectNode> {
  const driveService = input.driveService ?? googleDriveService;
  const root = await resolveWorkspaceDriveRoot(input.project);
  if (!root) return input.node;

  const status = await driveService.getPublicStatus();
  if (!status.connected) {
    return input.node;
  }

  const parentDriveId = await ensureExplicitDriveParentId(
    input.project,
    root.folderId,
    input.nodes,
    input.node.parentId,
    driveService
  );

  let meta: DriveFileMetadata;
  if (input.node.nodeType === "folder") {
    meta = await driveService.createExplicitFolder(input.node.name, parentDriveId);
  } else {
    meta = await driveService.uploadFileContent({
      name: input.node.name,
      parentFolderId: parentDriveId,
      mimeType: input.node.mimeType,
      content: input.content ?? "",
      existingFileId: input.node.googleDriveFileId,
      expectedModifiedTime: input.node.driveModifiedTime,
    });
  }

  await db.updateProjectNodeDriveMeta({
    id: input.node.id,
    googleDriveFileId: meta.id,
    driveModifiedTime: meta.modifiedTime ?? null,
    syncStatus: "synced",
  });

  return {
    ...input.node,
    googleDriveFileId: meta.id,
    driveModifiedTime: meta.modifiedTime ?? null,
    syncStatus: "synced",
  };
}

export async function syncExplicitNodeCreateToDrive(input: {
  project: DbProject;
  nodes: DbProjectNode[];
  node: DbProjectNode;
  content?: Buffer | string | null;
  driveService?: GoogleDriveService;
}): Promise<DbProjectNode> {
  return enqueueNodeSync(input.node.id, () => createNodeInDriveUnlocked(input));
}

export async function syncSavedTextNodeToDrive(input: {
  projectId: string;
  nodeId: string;
  contentText: string;
  forceOverwrite?: boolean;
  driveService?: GoogleDriveService;
}): Promise<{ synced: boolean; created?: boolean; conflict?: boolean; error?: string }> {
  return enqueueNodeSync(input.nodeId, async () => {
    const driveService = input.driveService ?? googleDriveService;
    const project = await db.getProjectById(input.projectId);
    if (!project) return { synced: false };

    const root = await resolveWorkspaceDriveRoot(project);
    if (!root) return { synced: false };

    const node = await db.getProjectNodeById(input.nodeId);
    if (!node || node.nodeType !== "text_file") {
      return { synced: false };
    }

    const status = await driveService.getPublicStatus();
    if (!status.connected) return { synced: false };

    if (!node.googleDriveFileId) {
      const nodes = await db.listProjectNodes(project.id);
      const created = await createNodeInDriveUnlocked({
        project,
        nodes,
        node,
        content: input.contentText,
        driveService,
      });
      return { synced: Boolean(created.googleDriveFileId), created: Boolean(created.googleDriveFileId) };
    }

    try {
      const updated = await driveService.uploadFileContent({
        name: node.name,
        parentFolderId: root.folderId,
        mimeType: node.mimeType,
        content: input.contentText,
        existingFileId: node.googleDriveFileId,
        expectedModifiedTime: node.driveModifiedTime,
        forceOverwrite: input.forceOverwrite,
      });
      await db.updateProjectNodeDriveMeta({
        id: node.id,
        googleDriveFileId: updated.id,
        driveModifiedTime: updated.modifiedTime ?? null,
        syncStatus: "synced",
      });
      return { synced: true, created: false };
    } catch (err) {
      if (err instanceof GoogleDriveError && err.statusCode === 409) {
        const remoteBuf = await driveService.downloadFileContent(node.googleDriveFileId).catch(() => null);
        if (remoteBuf && remoteBuf.toString("utf8") === input.contentText) {
          const remoteMeta = await driveService.getFileMetadata(node.googleDriveFileId).catch(() => null);
          await db.updateProjectNodeDriveMeta({
            id: node.id,
            googleDriveFileId: node.googleDriveFileId,
            driveModifiedTime: remoteMeta?.modifiedTime ?? node.driveModifiedTime,
            syncStatus: "synced",
          });
          return { synced: true, created: false };
        }
        await db
          .updateProjectNodeDriveMeta({
            id: node.id,
            googleDriveFileId: node.googleDriveFileId,
            driveModifiedTime: node.driveModifiedTime,
            syncStatus: "conflict",
          })
          .catch(() => undefined);
        return { synced: false, conflict: true, error: err.message };
      }
      throw err;
    }
  });
}

export async function syncExplicitNodeRenameOrMoveToDrive(input: {
  project: DbProject;
  nodes: DbProjectNode[];
  target: DbProjectNode;
  nextParentId: string | null;
  nextName: string;
  driveService?: GoogleDriveService;
}): Promise<void> {
  return enqueueNodeSync(input.target.id, async () => {
    const driveService = input.driveService ?? googleDriveService;
    if (!input.target.googleDriveFileId) return;

    const root = await resolveWorkspaceDriveRoot(input.project);
    if (!root) return;

    const status = await driveService.getPublicStatus();
    if (!status.connected) return;

    const prevParentDriveId = input.target.parentId
      ? input.nodes.find((n) => sameUuid(n.id, input.target.parentId))?.googleDriveFileId ?? root.folderId
      : root.folderId;

    const nextParentDriveId = await ensureExplicitDriveParentId(
      input.project,
      root.folderId,
      input.nodes,
      input.nextParentId,
      driveService
    );

    const patch: { name?: string; addParents?: string; removeParents?: string } = {};
    if (input.nextName !== input.target.name) {
      patch.name = input.nextName;
    }
    if (nextParentDriveId !== prevParentDriveId) {
      patch.addParents = nextParentDriveId;
      patch.removeParents = prevParentDriveId;
    }

    if (Object.keys(patch).length > 0) {
      const updated = await driveService.renameOrMoveItem(input.target.googleDriveFileId, patch);
      await db.updateProjectNodeDriveMeta({
        id: input.target.id,
        googleDriveFileId: updated.id,
        driveModifiedTime: updated.modifiedTime ?? null,
        syncStatus: "synced",
      });
    }
  });
}

export async function syncExplicitNodeDeletesToDrive(
  deletedNodesBottomUp: DbProjectNode[],
  driveService: GoogleDriveService = googleDriveService
): Promise<void> {
  const status = await driveService.getPublicStatus();
  if (!status.connected) return;

  for (const node of deletedNodesBottomUp) {
    if (node.googleDriveFileId) {
      await driveService.deleteItem(node.googleDriveFileId);
    }
  }
}

/**
 * Synchronizes existing Drive contents in a workspace folder into this project's tree metadata
 * and pushes explicitly tracked local edits/binary assets cleanly.
 */
export async function synchronizeProjectWithWorkspaceDrive(input: {
  project: DbProject;
  getLiveText: (projectId: string, nodeId: string, fallback: string | null) => string;
  driveService?: GoogleDriveService;
  pullOnly?: boolean;
  resolution?: "push_local" | "pull_remote";
  onRemoteTextUpdated?: (nodeId: string, newText: string) => Promise<void> | void;
}): Promise<{
  uploaded: number;
  imported: number;
  conflicts: Array<{ nodeId: string; path: string; reason: string }>;
}> {
  const driveService = input.driveService ?? googleDriveService;
  const root = await resolveWorkspaceDriveRoot(input.project);
  if (!root) {
    throw new GoogleDriveError("This project is not linked to a Google Drive workspace folder.", 400);
  }

  const status = await driveService.getPublicStatus();
  if (!status.connected) {
    throw new GoogleDriveError("Google Drive is not connected.", 412);
  }

  let nodes = await db.listProjectNodes(input.project.id);
  const pathMap = buildNodePathMap(nodes);
  const conflicts: Array<{ nodeId: string; path: string; reason: string }> = [];
  let uploaded = 0;
  let imported = 0;

  // 1. Push tracked & local project files to Google Drive (skip if pullOnly / pull_remote resolution)
  if (!input.pullOnly && input.resolution !== "pull_remote") {
    for (const node of nodes) {
      if (node.nodeType === "folder") {
        if (!node.googleDriveFileId) {
          await syncExplicitNodeCreateToDrive({
            project: input.project,
            nodes,
            node,
            content: null,
            driveService,
          });
          nodes = await db.listProjectNodes(input.project.id);
        }
        continue;
      }

      try {
        const content =
          node.nodeType === "text_file"
            ? input.getLiveText(input.project.id, node.id, node.contentText)
            : node.storagePath
            ? await downloadAssetBuffer(node.storagePath)
            : Buffer.alloc(0);

        if (!node.googleDriveFileId) {
          const synced = await syncExplicitNodeCreateToDrive({
            project: input.project,
            nodes,
            node,
            content,
            driveService,
          });
          if (synced.googleDriveFileId) {
            uploaded += 1;
            nodes = await db.listProjectNodes(input.project.id);
          }
          continue;
        }

        const updated = await enqueueNodeSync(node.id, () =>
          driveService.uploadFileContent({
            name: node.name,
            parentFolderId: root.folderId,
            mimeType: node.mimeType,
            content,
            existingFileId: node.googleDriveFileId,
            expectedModifiedTime: node.driveModifiedTime,
            forceOverwrite: input.resolution === "push_local",
          })
        );
        await db.updateProjectNodeDriveMeta({
          id: node.id,
          googleDriveFileId: updated.id,
          driveModifiedTime: updated.modifiedTime ?? null,
          syncStatus: "synced",
        });
        uploaded += 1;
      } catch (err) {
        if (err instanceof GoogleDriveError && err.statusCode === 409) {
          conflicts.push({
            nodeId: node.id,
            path: pathMap.get(node.id) ?? node.name,
            reason: err.message,
          });
          await db
            .updateProjectNodeDriveMeta({
              id: node.id,
              googleDriveFileId: node.googleDriveFileId,
              driveModifiedTime: node.driveModifiedTime,
              syncStatus: "conflict",
            })
            .catch(() => undefined);
        } else {
          throw err;
        }
      }
    }
  }

  // 2. Import remote files/folders added in the workspace's Google Drive folder
  const byDriveId = new Map<string, DbProjectNode>();
  for (const n of await db.listProjectNodes(input.project.id)) {
    if (n.googleDriveFileId) byDriveId.set(n.googleDriveFileId, n);
  }

  async function pullFolder(driveFolderId: string, parentNodeId: string | null): Promise<void> {
    const children = await driveService.listFolderChildren(driveFolderId);
    for (const remote of children) {
      const nameCheck = validateNodeName(remote.name);
      if (!nameCheck.valid) continue;

      const isFolder = remote.mimeType === "application/vnd.google-apps.folder";
      const existing = byDriveId.get(remote.id);

      if (isFolder) {
        let localFolderId = existing?.id ?? null;
        if (!localFolderId) {
          const siblings = await db.listProjectNodes(input.project.id);
          const sameName = siblings.find(
            (s) =>
              (parentNodeId === null ? s.parentId === null : sameUuid(s.parentId, parentNodeId)) &&
              s.name.toLowerCase() === nameCheck.normalized.toLowerCase()
          );
          if (sameName && sameName.nodeType === "folder") {
            localFolderId = sameName.id;
            await db.updateProjectNodeDriveMeta({
              id: sameName.id,
              googleDriveFileId: remote.id,
              driveModifiedTime: remote.modifiedTime ?? null,
              syncStatus: "synced",
            });
          } else if (!sameName) {
            localFolderId = crypto.randomUUID().replace(/-/g, "");
            await db.createProjectNode({
              id: localFolderId,
              projectId: input.project.id,
              parentId: parentNodeId,
              name: nameCheck.normalized,
              nodeType: "folder",
              contentText: null,
              storagePath: null,
              mimeType: "inode/directory",
              googleDriveFileId: remote.id,
              driveModifiedTime: remote.modifiedTime ?? null,
              syncStatus: "synced",
            });
            imported += 1;
          }
        }
        if (localFolderId) {
          await pullFolder(remote.id, localFolderId);
        }
        continue;
      }

      // Skip native Google Docs/Sheets/Slides virtual docs that have no raw binary media stream
      if (remote.mimeType.startsWith("application/vnd.google-apps.")) {
        continue;
      }

      if (existing) {
        const shouldPullRemote =
          input.resolution === "pull_remote" ||
          (remote.modifiedTime &&
            remote.modifiedTime !== existing.driveModifiedTime &&
            existing.syncStatus !== "conflict");

        if (shouldPullRemote) {
          const buf = await driveService.downloadFileContent(remote.id);
          if (existing.nodeType === "text_file") {
            const nextText = buf.toString("utf8");
            if (nextText !== (existing.contentText ?? "")) {
              await db.updateProjectNodeContent(existing.id, nextText);
              await input.onRemoteTextUpdated?.(existing.id, nextText);
              imported += 1;
            }
            await db.updateProjectNodeDriveMeta({
              id: existing.id,
              googleDriveFileId: remote.id,
              driveModifiedTime: remote.modifiedTime ?? null,
              syncStatus: "synced",
            });
          } else if (existing.nodeType === "binary_asset") {
            const mime = resolveMimeType(existing.name, remote.mimeType);
            const storagePath =
              existing.storagePath ??
              `projects/${input.project.id}/assets/${existing.id}/${existing.name}`;
            await uploadAssetBuffer(storagePath, buf, mime);
            await db.updateProjectNodeAsset(existing.id, storagePath, mime);
            await db.updateProjectNodeDriveMeta({
              id: existing.id,
              googleDriveFileId: remote.id,
              driveModifiedTime: remote.modifiedTime ?? null,
              syncStatus: "synced",
            });
            imported += 1;
          }
        }
        continue;
      }

      const buf = await driveService.downloadFileContent(remote.id);
      const classification = classifyUploadedFile(nameCheck.normalized, buf);
      if (!classification.allowed) continue;

      const siblings = await db.listProjectNodes(input.project.id);
      const duplicateSibling = siblings.find(
        (s) =>
          (parentNodeId === null ? s.parentId === null : sameUuid(s.parentId, parentNodeId)) &&
          s.name.toLowerCase() === nameCheck.normalized.toLowerCase()
      );
      if (duplicateSibling) continue;

      const nodeId = crypto.randomUUID().replace(/-/g, "");
      const mime = resolveMimeType(nameCheck.normalized, remote.mimeType);
      if (classification.kind === "text_file") {
        await db.createProjectNode({
          id: nodeId,
          projectId: input.project.id,
          parentId: parentNodeId,
          name: nameCheck.normalized,
          nodeType: "text_file",
          contentText: buf.toString("utf8"),
          storagePath: null,
          mimeType: mime,
          googleDriveFileId: remote.id,
          driveModifiedTime: remote.modifiedTime ?? null,
          syncStatus: "synced",
        });
      } else {
        const storagePath = `projects/${input.project.id}/assets/${nodeId}/${nameCheck.normalized}`;
        await uploadAssetBuffer(storagePath, buf, mime);
        await db.createProjectNode({
          id: nodeId,
          projectId: input.project.id,
          parentId: parentNodeId,
          name: nameCheck.normalized,
          nodeType: "binary_asset",
          contentText: null,
          storagePath,
          mimeType: mime,
          googleDriveFileId: remote.id,
          driveModifiedTime: remote.modifiedTime ?? null,
          syncStatus: "synced",
        });
      }
      imported += 1;
    }
  }

  await pullFolder(root.folderId, null);

  return { uploaded, imported, conflicts };
}
