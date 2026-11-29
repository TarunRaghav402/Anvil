import { Router, type NextFunction, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import multer from "multer";
import { z } from "zod";
import { PROJECT_TEMPLATES, PROJECT_TEMPLATE_META } from "../../../appConfig.js";
import { env } from "../config/env.js";
import {
  assertWorkspaceAccess,
  requireProjectMember,
  requireProjectOwner,
} from "../middleware/accessControl.js";
import { db, newUuid, sameUuid } from "../services/db.js";
import {
  syncExplicitNodeCreateToDrive,
  syncExplicitNodeDeletesToDrive,
  syncExplicitNodeRenameOrMoveToDrive,
  syncSavedTextNodeToDrive,
  synchronizeProjectWithWorkspaceDrive,
} from "../services/driveNodeSync.js";
import type { GitService } from "../services/gitService.js";
import { GitValidationError, validateGitBranchName } from "../services/gitService.js";
import {
  GoogleDriveError,
  googleDriveService,
  type GoogleDriveService,
} from "../services/googleDriveService.js";
import { issuePreviewToken } from "../services/previewTokens.js";
import {
  assertValidAndUniqueSiblingName,
  attachRelativePaths,
  deleteSubtreeFromProject,
  isDescendantNode,
} from "../services/projectTree.js";
import type { SessionManager } from "../services/sessionManager.js";
import { createStarterFilesForTemplate } from "../services/starterTemplate.js";
import { downloadAssetBuffer, uploadAssetBuffer } from "../services/storageService.js";
import type { YjsCollaborationServer } from "../services/yjsServer.js";
import { streamProjectZip } from "../services/zipExport.js";
import { normalizeNodeName, sanitizeProjectRelativePath } from "../utils/filenames.js";
import { classifyUploadedFile, resolveMimeType } from "../utils/fileTypes.js";

const uuidSchema = z
  .string()
  .trim()
  .regex(/^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i, "Invalid UUID.");

export function createProjectsRouter(
  yjs: YjsCollaborationServer,
  sessions: SessionManager,
  gitService: GitService,
  driveService: GoogleDriveService = googleDriveService
): Router {
  const router = Router();

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: env.MAX_UPLOAD_SIZE_MB * 1024 * 1024,
      files: 20,
    },
  });

  const gitPushLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 12,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many Git push requests. Please wait a minute." },
  });

  function requireProjectEditor(req: Request, res: Response, next: NextFunction): void {
    if (req.projectAccess?.workspaceAccess?.role === "viewer") {
      res.status(403).json({ error: "Workspace viewers have read-only access." });
      return;
    }
    next();
  }

  // List projects for authenticated verified user (direct memberships + workspace memberships)
  router.get("/", async (req, res, next) => {
    try {
      const userId = req.dbUser!.id;
      const [directProjects, workspaces] = await Promise.all([
        db.listProjectsForUser(userId),
        db.listWorkspacesForUser(userId),
      ]);

      const merged = new Map<string, (typeof directProjects)[number] & { workspaceRole?: string | null }>();
      for (const p of directProjects) {
        merged.set(p.id.replace(/-/g, "").toLowerCase(), p);
      }

      for (const ws of workspaces) {
        const wsProjects = await db.listProjectsByWorkspace(ws.id);
        for (const p of wsProjects) {
          const key = p.id.replace(/-/g, "").toLowerCase();
          const existing = merged.get(key);
          merged.set(key, {
            ...p,
            permanent: existing?.permanent ?? true,
            workspaceRole: ws.role,
          });
        }
      }

      const projects = Array.from(merged.values());
      const enriched = await Promise.all(
        projects.map(async (p) => {
          const activeSession = await db.getActiveSessionForProject(p.id);
          return { ...p, activeSession };
        })
      );
      res.json({ projects: enriched });
    } catch (err) {
      next(err);
    }
  });

  // Create a project linked to a Drive-backed workspace (never creates extra Drive folders or auto-uploads files)
  router.post("/", async (req, res, next) => {
    try {
      const schema = z.object({
        name: z.string().trim().min(1, "Project name is required.").max(100),
        workspaceId: uuidSchema,
        defaultBranch: z.string().trim().min(1).max(100).default("main"),
        entryFile: z.string().trim().min(1).max(200).optional(),
        template: z.enum(PROJECT_TEMPLATES).default("canvas-game"),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid project payload." });
        return;
      }

      const workspaceId = parsed.data.workspaceId;
      const wsAccess = await assertWorkspaceAccess(workspaceId, req.dbUser!.id);
      if (!wsAccess) {
        res.status(404).json({ error: "Workspace not found or access denied." });
        return;
      }
      if (wsAccess.role === "viewer") {
        res.status(403).json({ error: "Workspace viewers cannot create projects." });
        return;
      }
      if (!wsAccess.workspace.googleDriveFolderId) {
        res.status(400).json({ error: "Selected workspace is not linked to a Google Drive folder." });
        return;
      }

      const projectName = normalizeNodeName(parsed.data.name);
      const defaultBranch = validateGitBranchName(parsed.data.defaultBranch);
      const entryFile = sanitizeProjectRelativePath(
        parsed.data.entryFile ?? PROJECT_TEMPLATE_META[parsed.data.template].defaultEntryFile
      );

      const projectId = newUuid();
      await db.createProject({
        id: projectId,
        ownerId: req.dbUser!.id,
        workspaceId,
        name: projectName,
        defaultBranch,
        entryFile,
        googleDriveFolderId: null,
      });

      await db.upsertProjectMember({
        projectId,
        userId: req.dbUser!.id,
        addedBy: req.dbUser!.id,
        permanent: true,
      });

      await createStarterFilesForTemplate(projectId, projectName, parsed.data.template);

      const project = await db.getProjectById(projectId);
      res.status(201).json({ project });
    } catch (err) {
      if (err instanceof GitValidationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      if (err instanceof Error && /file path|traversal|forbidden|reserved|empty/i.test(err.message)) {
        res.status(400).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  // Get single project workspace overview
  router.get("/:projectId", requireProjectMember, async (req, res, next) => {
    try {
      const projectId = req.params.projectId!;
      const [members, activeSession, rawNodes] = await Promise.all([
        db.listProjectMembers(projectId),
        db.getActiveSessionForProject(projectId),
        db.listProjectNodes(projectId),
      ]);
      const sessionMembers = activeSession ? await db.listSessionMembers(activeSession.id) : [];

      res.json({
        project: req.projectAccess!.project,
        isOwner: req.projectAccess!.isOwner,
        workspace: req.projectAccess!.workspaceAccess?.workspace ?? null,
        workspaceRole: req.projectAccess!.workspaceAccess?.role ?? null,
        members,
        activeSession,
        sessionMembers,
        presence: sessions.getProjectPresence(projectId),
        nodes: attachRelativePaths(rawNodes).map(({ contentText: _ct, ...meta }) => meta),
      });
    } catch (err) {
      next(err);
    }
  });

  // Update project settings (entry file, github origin, branch, or name for owner)
  router.patch("/:projectId", requireProjectMember, requireProjectEditor, async (req, res, next) => {
    try {
      const schema = z.object({
        name: z.string().trim().min(1).max(100).optional(),
        githubOriginUrl: z.string().trim().max(500).nullable().optional(),
        defaultBranch: z.string().trim().min(1).max(120).optional(),
        entryFile: z.string().trim().min(1).max(255).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid update." });
        return;
      }

      if (parsed.data.name !== undefined && !req.projectAccess!.isOwner) {
        res.status(403).json({ error: "Only the project owner can rename the project." });
        return;
      }

      const patch = { ...parsed.data };
      if (patch.name !== undefined) {
        patch.name = normalizeNodeName(patch.name);
      }
      if (patch.defaultBranch !== undefined) {
        patch.defaultBranch = validateGitBranchName(patch.defaultBranch);
      }
      if (patch.entryFile !== undefined) {
        patch.entryFile = sanitizeProjectRelativePath(patch.entryFile);
      }

      await db.updateProjectSettings(req.params.projectId!, patch);
      const updated = await db.getProjectById(req.params.projectId!);
      res.json({ project: updated });
    } catch (err) {
      if (err instanceof GitValidationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      if (err instanceof Error && /file path|traversal|forbidden|reserved|empty/i.test(err.message)) {
        res.status(400).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  // List members
  router.get("/:projectId/members", requireProjectMember, async (req, res, next) => {
    try {
      const members = await db.listProjectMembers(req.params.projectId!);
      res.json({ members });
    } catch (err) {
      next(err);
    }
  });

  // Owner adds permanent collaborator by username or email
  router.post("/:projectId/members", requireProjectOwner, async (req, res, next) => {
    try {
      const schema = z.object({
        identifier: z.string().trim().min(1, "Username or email is required."),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid input." });
        return;
      }

      const id = parsed.data.identifier;
      const targetUser = id.includes("@")
        ? await db.getUserByEmail(id)
        : await db.getUserByUsername(id);

      if (!targetUser) {
        res.status(404).json({ error: `No registered Anvil user found matching "${id}".` });
        return;
      }

      await db.upsertProjectMember({
        projectId: req.params.projectId!,
        userId: targetUser.id,
        addedBy: req.dbUser!.id,
        permanent: true,
      });

      sessions.emitMembersUpdated(req.params.projectId!);
      const members = await db.listProjectMembers(req.params.projectId!);
      res.status(201).json({ members });
    } catch (err) {
      next(err);
    }
  });

  // Owner removes a collaborator
  router.delete("/:projectId/members/:userId", requireProjectOwner, async (req, res, next) => {
    try {
      const projectId = req.params.projectId!;
      const targetUserId = req.params.userId!;
      if (targetUserId === req.projectAccess!.project.ownerId) {
        res.status(400).json({ error: "Cannot remove the project owner." });
        return;
      }

      await db.deleteProjectMember(projectId, targetUserId);
      sessions.disconnectUserFromProject(projectId, targetUserId, "Removed from project by owner.");
      sessions.emitMembersUpdated(projectId);
      res.json({ removed: true });
    } catch (err) {
      next(err);
    }
  });

  // List file tree nodes
  router.get("/:projectId/nodes", requireProjectMember, async (req, res, next) => {
    try {
      const nodes = await db.listProjectNodes(req.params.projectId!);
      res.json({
        nodes: attachRelativePaths(nodes).map(({ contentText: _ct, ...meta }) => meta),
      });
    } catch (err) {
      next(err);
    }
  });

  // Create folder or text file (explicit user action -> also creates in workspace Drive folder when connected)
  router.post("/:projectId/nodes", requireProjectMember, requireProjectEditor, async (req, res, next) => {
    try {
      const projectId = req.params.projectId!;
      const schema = z.object({
        parentId: uuidSchema.nullable().default(null),
        name: z.string().min(1),
        nodeType: z.enum(["folder", "text_file"]),
        contentText: z.string().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid node payload." });
        return;
      }

      const nodes = await db.listProjectNodes(projectId);
      if (parsed.data.parentId) {
        const parent = nodes.find((n) => sameUuid(n.id, parsed.data.parentId));
        if (!parent || parent.nodeType !== "folder") {
          res.status(400).json({ error: "Parent folder does not exist." });
          return;
        }
      }

      const nameCheck = assertValidAndUniqueSiblingName(
        nodes,
        projectId,
        parsed.data.parentId,
        parsed.data.name
      );
      if (!nameCheck.valid) {
        res.status(nameCheck.statusCode).json({ error: nameCheck.error });
        return;
      }

      const nodeId = newUuid();
      const mimeType =
        parsed.data.nodeType === "folder"
          ? "inode/directory"
          : resolveMimeType(nameCheck.normalizedName);

      await db.createProjectNode({
        id: nodeId,
        projectId,
        parentId: parsed.data.parentId,
        name: nameCheck.normalizedName,
        nodeType: parsed.data.nodeType,
        contentText: parsed.data.nodeType === "text_file" ? parsed.data.contentText ?? "" : null,
        storagePath: null,
        mimeType,
      });

      const currentNodes = await db.listProjectNodes(projectId);
      const createdRaw = currentNodes.find((n) => sameUuid(n.id, nodeId));
      if (createdRaw) {
        try {
          await syncExplicitNodeCreateToDrive({
            project: req.projectAccess!.project,
            nodes: currentNodes,
            node: createdRaw,
            content: parsed.data.nodeType === "text_file" ? parsed.data.contentText ?? "" : null,
            driveService,
          });
        } catch (driveErr) {
          await db.deleteProjectNode(nodeId).catch(() => undefined);
          if (driveErr instanceof GoogleDriveError) {
            res.status(driveErr.statusCode).json({ error: driveErr.message });
            return;
          }
          throw driveErr;
        }
      }

      sessions.emitTreeUpdated(projectId);
      if (parsed.data.nodeType === "text_file") {
        sessions.schedulePreviewReload(projectId, "node-created");
      }

      const updatedNodes = attachRelativePaths(await db.listProjectNodes(projectId));
      const created = updatedNodes.find((n) => sameUuid(n.id, nodeId));
      res.status(201).json({ node: created });
    } catch (err) {
      if (err instanceof GoogleDriveError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  // Rename or move node
  router.patch("/:projectId/nodes/:nodeId", requireProjectMember, requireProjectEditor, async (req, res, next) => {
    try {
      const projectId = req.params.projectId!;
      const nodeId = req.params.nodeId!;
      if (!uuidSchema.safeParse(nodeId).success) {
        res.status(400).json({ error: "Invalid node ID." });
        return;
      }
      const schema = z.object({
        name: z.string().min(1).optional(),
        parentId: uuidSchema.nullable().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid rename/move payload." });
        return;
      }

      const nodes = await db.listProjectNodes(projectId);
      const target = nodes.find((n) => sameUuid(n.id, nodeId));
      if (!target) {
        res.status(404).json({ error: "File or folder not found." });
        return;
      }

      const nextParentId = parsed.data.parentId !== undefined ? parsed.data.parentId : target.parentId;
      const nextName = parsed.data.name !== undefined ? parsed.data.name : target.name;

      if (nextParentId) {
        const parent = nodes.find((n) => sameUuid(n.id, nextParentId));
        if (!parent || parent.nodeType !== "folder") {
          res.status(400).json({ error: "Destination folder does not exist." });
          return;
        }
        if (sameUuid(nextParentId, target.id) || isDescendantNode(nodes, parent.id, target.id)) {
          res.status(400).json({ error: "Cannot move a folder into itself or its descendant." });
          return;
        }
      }

      const nameCheck = assertValidAndUniqueSiblingName(
        nodes,
        projectId,
        nextParentId,
        nextName,
        target.id
      );
      if (!nameCheck.valid) {
        res.status(nameCheck.statusCode).json({ error: nameCheck.error });
        return;
      }

      await syncExplicitNodeRenameOrMoveToDrive({
        project: req.projectAccess!.project,
        nodes,
        target,
        nextParentId,
        nextName: nameCheck.normalizedName,
        driveService,
      });

      await db.updateProjectNodeMeta({
        id: target.id,
        projectId,
        parentId: nextParentId,
        name: nameCheck.normalizedName,
      });

      sessions.emitTreeUpdated(projectId);
      sessions.schedulePreviewReload(projectId, "node-renamed");

      const updatedNodes = attachRelativePaths(await db.listProjectNodes(projectId));
      const updated = updatedNodes.find((n) => sameUuid(n.id, target.id));
      res.json({ node: updated });
    } catch (err) {
      if (err instanceof GoogleDriveError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  // Delete file or folder recursively
  router.delete("/:projectId/nodes/:nodeId", requireProjectMember, requireProjectEditor, async (req, res, next) => {
    try {
      const projectId = req.params.projectId!;
      const nodeId = req.params.nodeId!;
      if (!uuidSchema.safeParse(nodeId).success) {
        res.status(400).json({ error: "Invalid node ID." });
        return;
      }
      const nodes = await db.listProjectNodes(projectId);
      const target = nodes.find((n) => sameUuid(n.id, nodeId));
      if (!target) {
        res.status(404).json({ error: "Node not found." });
        return;
      }

      const deleted = await deleteSubtreeFromProject(nodes, target.id, async (n) => {
        if (n.nodeType === "text_file") {
          await yjs.dropNodeDoc(projectId, n.id);
        }
      });

      await syncExplicitNodeDeletesToDrive(deleted, driveService);

      sessions.emitTreeUpdated(projectId);
      sessions.emitCommentsUpdated(projectId);
      sessions.schedulePreviewReload(projectId, "node-deleted");

      res.json({ deletedIds: deleted.map((d) => d.id) });
    } catch (err) {
      if (err instanceof GoogleDriveError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  // Drag-and-drop upload of assets (PNG, SVG, JSON, WAV, MP3, fonts, or text files)
  router.post(
    "/:projectId/nodes/upload",
    requireProjectMember,
    requireProjectEditor,
    upload.array("files", 20),
    async (req, res, next) => {
      try {
        const projectId = req.params.projectId!;
        const parentIdRaw = typeof req.body?.parentId === "string" && req.body.parentId ? req.body.parentId.trim() : null;
        if (parentIdRaw && !uuidSchema.safeParse(parentIdRaw).success) {
          res.status(400).json({ error: "Invalid parentId UUID." });
          return;
        }
        const overwrite = req.body?.overwrite === "true" || req.body?.overwrite === true;
        const files = (req.files as Express.Multer.File[] | undefined) ?? [];

        if (files.length === 0) {
          res.status(400).json({ error: "No files uploaded." });
          return;
        }

        let nodes = await db.listProjectNodes(projectId);
        if (parentIdRaw) {
          const parent = nodes.find((n) => sameUuid(n.id, parentIdRaw));
          if (!parent || parent.nodeType !== "folder") {
            res.status(400).json({ error: "Target parent folder not found." });
            return;
          }
        }

        const createdOrUpdatedIds: string[] = [];

        for (const file of files) {
          // Strip any directory prefix sent by browser upload and validate filename
          const rawBaseName = file.originalname.replace(/\\/g, "/").split("/").pop() ?? file.originalname;
          const classification = classifyUploadedFile(rawBaseName, file.buffer);

          if (!classification.allowed) {
            res.status(400).json({ error: classification.reason });
            return;
          }

          const isText = classification.kind === "text_file";
          const existingSameParent = nodes.find(
            (n) =>
              (parentIdRaw === null ? n.parentId === null : sameUuid(n.parentId, parentIdRaw)) &&
              normalizeNodeName(n.name).toLowerCase() === normalizeNodeName(rawBaseName).toLowerCase()
          );

          if (existingSameParent) {
            if (!overwrite || existingSameParent.name !== normalizeNodeName(rawBaseName)) {
              res.status(409).json({
                error: `A file or folder named "${existingSameParent.name}" already exists in this folder.`,
              });
              return;
            }
            if (existingSameParent.nodeType === "folder") {
              res.status(409).json({ error: `"${existingSameParent.name}" is a folder.` });
              return;
            }
            if (
              (isText && existingSameParent.nodeType !== "text_file") ||
              (!isText && existingSameParent.nodeType !== "binary_asset")
            ) {
              res.status(409).json({
                error: `Cannot overwrite ${existingSameParent.nodeType} "${existingSameParent.name}" with an incompatible file type. Delete it first.`,
              });
              return;
            }

            if (isText) {
              const uploadedText = file.buffer.toString("utf8");
              await yjs.dropNodeDoc(projectId, existingSameParent.id);
              await db.updateProjectNodeContent(existingSameParent.id, uploadedText);
              if (existingSameParent.googleDriveFileId) {
                await syncSavedTextNodeToDrive({
                  projectId,
                  nodeId: existingSameParent.id,
                  contentText: uploadedText,
                  forceOverwrite: true,
                  driveService,
                });
              } else {
                await syncExplicitNodeCreateToDrive({
                  project: req.projectAccess!.project,
                  nodes,
                  node: existingSameParent,
                  content: uploadedText,
                  driveService,
                });
              }
            } else {
              const mimeType = resolveMimeType(existingSameParent.name, file.mimetype);
              const storagePath = `projects/${projectId}/assets/${existingSameParent.id}/${existingSameParent.name}`;
              await uploadAssetBuffer(storagePath, file.buffer, mimeType);
              await db.updateProjectNodeAsset(existingSameParent.id, storagePath, mimeType);
              await syncExplicitNodeCreateToDrive({
                project: req.projectAccess!.project,
                nodes,
                node: { ...existingSameParent, storagePath, mimeType },
                content: file.buffer,
                driveService,
              });
            }
            nodes = await db.listProjectNodes(projectId);
            createdOrUpdatedIds.push(existingSameParent.id);
            continue;
          }

          const check = assertValidAndUniqueSiblingName(nodes, projectId, parentIdRaw, rawBaseName);
          if (!check.valid) {
            res.status(check.statusCode).json({ error: check.error });
            return;
          }

          const nodeId = newUuid();
          const mimeType = resolveMimeType(check.normalizedName, file.mimetype);

          if (isText) {
            const uploadedText = file.buffer.toString("utf8");
            await db.createProjectNode({
              id: nodeId,
              projectId,
              parentId: parentIdRaw,
              name: check.normalizedName,
              nodeType: "text_file",
              contentText: uploadedText,
              storagePath: null,
              mimeType,
            });
          } else {
            const storagePath = `projects/${projectId}/assets/${nodeId}/${check.normalizedName}`;
            await uploadAssetBuffer(storagePath, file.buffer, mimeType);
            await db.createProjectNode({
              id: nodeId,
              projectId,
              parentId: parentIdRaw,
              name: check.normalizedName,
              nodeType: "binary_asset",
              contentText: null,
              storagePath,
              mimeType,
            });
          }

          nodes = await db.listProjectNodes(projectId);
          const createdUploaded = nodes.find((n) => sameUuid(n.id, nodeId));
          if (createdUploaded) {
            try {
              await syncExplicitNodeCreateToDrive({
                project: req.projectAccess!.project,
                nodes,
                node: createdUploaded,
                content: isText ? file.buffer.toString("utf8") : file.buffer,
                driveService,
              });
              nodes = await db.listProjectNodes(projectId);
            } catch (driveErr) {
              await db.deleteProjectNode(nodeId).catch(() => undefined);
              if (driveErr instanceof GoogleDriveError) {
                res.status(driveErr.statusCode).json({ error: driveErr.message });
                return;
              }
              throw driveErr;
            }
          }

          createdOrUpdatedIds.push(nodeId);
        }

        sessions.emitTreeUpdated(projectId);
        sessions.schedulePreviewReload(projectId, "asset-uploaded");

        const latestNodes = attachRelativePaths(await db.listProjectNodes(projectId));
        res.status(201).json({
          uploaded: latestNodes.filter((n) => createdOrUpdatedIds.some((id) => sameUuid(id, n.id))),
        });
      } catch (err) {
        if (err instanceof GoogleDriveError) {
          res.status(err.statusCode).json({ error: err.message });
          return;
        }
        next(err);
      }
    }
  );

  // Get text content or binary asset bytes
  router.get("/:projectId/nodes/:nodeId/content", requireProjectMember, async (req, res, next) => {
    try {
      const projectId = req.params.projectId!;
      const nodeId = req.params.nodeId!;
      if (!uuidSchema.safeParse(nodeId).success) {
        res.status(400).json({ error: "Invalid node ID." });
        return;
      }
      const node = await db.getProjectNodeById(nodeId);
      if (!node || !sameUuid(node.projectId, projectId)) {
        res.status(404).json({ error: "Node not found." });
        return;
      }

      if (node.nodeType === "folder") {
        res.status(400).json({ error: "Folders do not have file content." });
        return;
      }

      if (node.nodeType === "text_file") {
        const text = yjs.getLiveText(projectId, node.id, node.contentText);
        res.json({ nodeId: node.id, name: node.name, mimeType: node.mimeType, contentText: text });
        return;
      }

      if (!node.storagePath) {
        res.status(404).json({ error: "Binary asset has no storage path." });
        return;
      }

      const buffer = await downloadAssetBuffer(node.storagePath);
      res.setHeader("Content-Type", node.mimeType || "application/octet-stream");
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
      res.send(buffer);
    } catch (err) {
      next(err);
    }
  });

  // Force sync (Ctrl/Cmd+S) flushes Yjs docs to SQL, updates Drive-tracked files, and triggers preview refresh
  router.post("/:projectId/sync", requireProjectMember, requireProjectEditor, async (req, res, next) => {
    try {
      const projectId = req.params.projectId!;
      const bodySchema = z.object({
        nodeId: uuidSchema.optional(),
        forceOverwrite: z.boolean().optional(),
      });
      const parsed = bodySchema.safeParse(req.body ?? {});
      const targetNodeId = parsed.success ? parsed.data.nodeId : undefined;
      const forceOverwrite = parsed.success ? parsed.data.forceOverwrite : false;

      const flushedNodeIds = await yjs.flushProjectDocs(projectId);
      const flushedSet = new Set(flushedNodeIds.map((id) => id.replace(/-/g, "").toLowerCase()));

      const allNodes = await db.listProjectNodes(projectId);
      const targetTextNodes = allNodes.filter((n) => {
        if (n.nodeType !== "text_file") return false;
        const isFlushed = flushedSet.has(n.id.replace(/-/g, "").toLowerCase());
        if (targetNodeId) {
          return sameUuid(n.id, targetNodeId) || isFlushed;
        }
        return true;
      });

      let driveSyncedCount = 0;
      let treeCreatedInDrive = false;
      const conflicts: Array<{ nodeId: string; name: string; error: string }> = [];
      for (const node of targetTextNodes) {
        const liveContent = yjs.getLiveText(projectId, node.id, node.contentText);
        const syncRes = await syncSavedTextNodeToDrive({
          projectId,
          nodeId: node.id,
          contentText: liveContent,
          forceOverwrite,
          driveService,
        });
        if (syncRes.synced) {
          driveSyncedCount += 1;
          if (syncRes.created) {
            treeCreatedInDrive = true;
          }
        } else if (syncRes.conflict) {
          conflicts.push({
            nodeId: node.id,
            name: node.name,
            error: syncRes.error ?? "Google Drive file was modified externally.",
          });
        }
      }

      if (treeCreatedInDrive) {
        sessions.emitTreeUpdated(projectId);
      }
      sessions.schedulePreviewReload(projectId, "manual-save");
      res.json({
        synced: conflicts.length === 0,
        driveSyncedCount,
        conflicts,
        timestamp: Date.now(),
      });
    } catch (err) {
      if (err instanceof GoogleDriveError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  // Bidirectional sync between this project and its workspace Google Drive root folder
  router.post("/:projectId/drive/sync", requireProjectMember, requireProjectEditor, async (req, res, next) => {
    try {
      const projectId = req.params.projectId!;
      const bodySchema = z.object({
        resolution: z.enum(["push_local", "pull_remote"]).optional(),
      });
      const parsed = bodySchema.safeParse(req.body ?? {});
      const resolution = parsed.success ? parsed.data.resolution : undefined;

      await yjs.flushProjectDocs(projectId);
      const result = await synchronizeProjectWithWorkspaceDrive({
        project: req.projectAccess!.project,
        getLiveText: (pid, nid, fallback) => yjs.getLiveText(pid, nid, fallback),
        driveService,
        resolution,
        onRemoteTextUpdated: async (nodeId, newText) => {
          yjs.replaceNodeText(projectId, nodeId, newText);
          await yjs.flushNodeDoc(projectId, nodeId);
        },
      });
      if (result.imported > 0 || result.uploaded > 0) {
        sessions.emitTreeUpdated(projectId);
      }
      if (result.imported > 0) {
        sessions.schedulePreviewReload(projectId, "drive-sync");
      }
      res.json(result);
    } catch (err) {
      if (err instanceof GoogleDriveError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  // List Google Drive version/revision history for a synced file
  router.get("/:projectId/nodes/:nodeId/revisions", requireProjectMember, async (req, res, next) => {
    try {
      const projectId = req.params.projectId!;
      const nodeId = req.params.nodeId!;
      if (!uuidSchema.safeParse(nodeId).success) {
        res.status(400).json({ error: "Invalid node ID." });
        return;
      }
      const node = await db.getProjectNodeById(nodeId);
      if (!node || !sameUuid(node.projectId, projectId)) {
        res.status(404).json({ error: "File not found." });
        return;
      }
      if (!node.googleDriveFileId) {
        res.json({ linkedToDrive: false, revisions: [] });
        return;
      }
      const revisions = await driveService.listFileRevisions(node.googleDriveFileId);
      res.json({ linkedToDrive: true, googleDriveFileId: node.googleDriveFileId, revisions });
    } catch (err) {
      if (err instanceof GoogleDriveError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  // Issue short-lived preview capability token for sandboxed Live Preview iframe
  router.post("/:projectId/preview-token", requireProjectMember, async (req, res) => {
    const token = issuePreviewToken(req.params.projectId!, req.dbUser!.id);
    res.json({ token });
  });

  // Export entire project tree as cross-OS .zip archive
  router.get("/:projectId/export", requireProjectMember, async (req, res, next) => {
    try {
      const projectId = req.params.projectId!;
      await yjs.flushProjectDocs(projectId);
      const nodes = await db.listProjectNodes(projectId);
      await streamProjectZip(req.projectAccess!.project, nodes, res, yjs);
    } catch (err) {
      next(err);
    }
  });

  // Check remote Git repository status vs current project snapshot
  router.post("/:projectId/git/status", gitPushLimiter, requireProjectMember, async (req, res, next) => {
    try {
      const schema = z.object({
        originUrl: z.string().min(1).optional(),
        branch: z.string().min(1).optional(),
        pat: z.string().optional(),
      });
      const parsed = schema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid Git status request." });
        return;
      }
      const originUrl = parsed.data.originUrl ?? req.projectAccess!.project.githubOriginUrl;
      const branch = parsed.data.branch ?? req.projectAccess!.project.defaultBranch ?? "main";
      if (!originUrl) {
        res.status(400).json({ error: "GitHub Origin URL is required." });
        return;
      }

      const result = await gitService.getStatus({
        projectId: req.params.projectId!,
        originUrl,
        branch,
        pat: parsed.data.pat,
      });
      res.json(result);
    } catch (err) {
      if (err instanceof GitValidationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  // Pull latest commits from remote GitHub branch into Anvil (+ Drive when linked)
  router.post(
    "/:projectId/git/pull",
    gitPushLimiter,
    requireProjectMember,
    requireProjectEditor,
    async (req, res, next) => {
      try {
        const schema = z.object({
          originUrl: z.string().min(1).optional(),
          branch: z.string().min(1).optional(),
          pat: z.string().optional(),
        });
        const parsed = schema.safeParse(req.body ?? {});
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid Git pull request." });
          return;
        }
        const originUrl = parsed.data.originUrl ?? req.projectAccess!.project.githubOriginUrl;
        const branch = parsed.data.branch ?? req.projectAccess!.project.defaultBranch ?? "main";
        if (!originUrl) {
          res.status(400).json({ error: "GitHub Origin URL is required." });
          return;
        }

        const result = await gitService.enqueuePullFromRemote({
          projectId: req.params.projectId!,
          user: req.dbUser!,
          originUrl,
          branch,
          pat: parsed.data.pat,
          driveService,
        });
        res.json(result);
      } catch (err) {
        if (err instanceof GitValidationError) {
          res.status(err.statusCode).json({ error: err.message });
          return;
        }
        if (err instanceof GoogleDriveError) {
          res.status(err.statusCode).json({ error: err.message });
          return;
        }
        next(err);
      }
    }
  );

  // One-click GitHub Commit & Push (authorized project editors/owners)
  router.post(
    "/:projectId/git/commit-push",
    gitPushLimiter,
    requireProjectMember,
    requireProjectEditor,
    async (req, res, next) => {
      try {
        const schema = z.object({
          originUrl: z.string().min(1),
          branch: z.string().min(1).default("main"),
          pat: z.string().min(1, "Personal Access Token is required."),
          commitMessage: z.string().min(1, "Commit message is required."),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid Git push request." });
          return;
        }

        const result = await gitService.enqueueCommitAndPush({
          projectId: req.params.projectId!,
          user: req.dbUser!,
          originUrl: parsed.data.originUrl,
          branch: parsed.data.branch,
          pat: parsed.data.pat,
          commitMessage: parsed.data.commitMessage,
        });

        res.json(result);
      } catch (err) {
        if (err instanceof GitValidationError) {
          res.status(err.statusCode).json({ error: err.message });
          return;
        }
        next(err);
      }
    }
  );

  return router;
}
