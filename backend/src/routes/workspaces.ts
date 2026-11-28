import { Router } from "express";
import { z } from "zod";
import { PROJECT_TEMPLATES, PROJECT_TEMPLATE_META } from "../../../appConfig.js";
import { requireWorkspaceMember, requireWorkspaceOwner } from "../middleware/accessControl.js";
import { db, newUuid } from "../services/db.js";
import { validateGitBranchName, GitValidationError } from "../services/gitService.js";
import {
  GoogleDriveError,
  googleDriveService,
  type GoogleDriveService,
} from "../services/googleDriveService.js";
import { createStarterFilesForTemplate } from "../services/starterTemplate.js";
import { normalizeNodeName, sanitizeProjectRelativePath } from "../utils/filenames.js";

export function createWorkspacesRouter(
  driveService: GoogleDriveService = googleDriveService
): Router {
  const router = Router();

  // List workspaces for the authenticated verified user (alongside contained projects)
  router.get("/", async (req, res, next) => {
    try {
      const memberships = await db.listWorkspacesForUser(req.dbUser!.id);
      const workspaces = await Promise.all(
        memberships.map(async (ws) => {
          const projects = await db.listProjectsByWorkspace(ws.id);
          return { ...ws, projects };
        })
      );
      res.json({ workspaces });
    } catch (err) {
      next(err);
    }
  });

  // Create a workspace -> creates strictly ONE completely empty folder directly in Drive root
  router.post("/", async (req, res, next) => {
    try {
      const schema = z.object({
        name: z.string().trim().min(1, "Workspace name is required.").max(120),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid workspace name." });
        return;
      }

      const workspaceName = normalizeNodeName(parsed.data.name);
      const driveFolder = await driveService.createEmptyWorkspaceFolder(workspaceName);

      const workspaceId = newUuid();
      await db.createWorkspace({
        id: workspaceId,
        ownerId: req.dbUser!.id,
        name: workspaceName,
        googleDriveFolderId: driveFolder.folderId,
        driveAccountEmail: driveFolder.connectedEmail,
      });

      await db.upsertWorkspaceMember({
        workspaceId,
        userId: req.dbUser!.id,
        addedBy: req.dbUser!.id,
        role: "owner",
      });

      const workspace = await db.getWorkspaceById(workspaceId);
      res.status(201).json({ workspace, projects: [] });
    } catch (err) {
      if (err instanceof GoogleDriveError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  // Get workspace overview & projects inside it (reopening never creates duplicate Drive folders)
  router.get("/:workspaceId", requireWorkspaceMember, async (req, res, next) => {
    try {
      const workspaceId = req.params.workspaceId!;
      const [members, projects] = await Promise.all([
        db.listWorkspaceMembers(workspaceId),
        db.listProjectsByWorkspace(workspaceId),
      ]);
      res.json({
        workspace: req.workspaceAccess!.workspace,
        isOwner: req.workspaceAccess!.isOwner,
        role: req.workspaceAccess!.role,
        members,
        projects,
      });
    } catch (err) {
      next(err);
    }
  });

  // Rename workspace safely -> also renames the Drive folder when linked
  router.patch("/:workspaceId", requireWorkspaceOwner, async (req, res, next) => {
    try {
      const schema = z.object({
        name: z.string().trim().min(1, "Workspace name is required.").max(120),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid workspace name." });
        return;
      }

      const workspace = req.workspaceAccess!.workspace;
      const nextName = normalizeNodeName(parsed.data.name);

      if (workspace.googleDriveFolderId) {
        await driveService.renameOrMoveItem(workspace.googleDriveFolderId, { name: nextName });
      }

      await db.updateWorkspace(workspace.id, { name: nextName });
      const updated = await db.getWorkspaceById(workspace.id);
      res.json({ workspace: updated });
    } catch (err) {
      if (err instanceof GoogleDriveError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  // Delete Anvil workspace record ONLY — preserves Google Drive folder & contents
  router.delete("/:workspaceId", requireWorkspaceOwner, async (req, res, next) => {
    try {
      const workspaceId = req.params.workspaceId!;
      await db.deleteWorkspace(workspaceId);
      res.json({ deleted: true, driveContentsPreserved: true });
    } catch (err) {
      next(err);
    }
  });

  // Add member to workspace (shared team access)
  router.post("/:workspaceId/members", requireWorkspaceOwner, async (req, res, next) => {
    try {
      const schema = z.object({
        identifier: z.string().trim().min(1, "Username or email is required."),
        role: z.enum(["editor", "viewer"]).default("editor"),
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

      await db.upsertWorkspaceMember({
        workspaceId: req.params.workspaceId!,
        userId: targetUser.id,
        addedBy: req.dbUser!.id,
        role: parsed.data.role,
      });

      const members = await db.listWorkspaceMembers(req.params.workspaceId!);
      res.status(201).json({ members });
    } catch (err) {
      next(err);
    }
  });

  // Remove member from workspace
  router.delete("/:workspaceId/members/:userId", requireWorkspaceOwner, async (req, res, next) => {
    try {
      const workspaceId = req.params.workspaceId!;
      const userId = req.params.userId!;
      if (userId === req.workspaceAccess!.workspace.ownerId) {
        res.status(400).json({ error: "Cannot remove the workspace owner." });
        return;
      }
      await db.deleteWorkspaceMember(workspaceId, userId);
      res.json({ removed: true });
    } catch (err) {
      next(err);
    }
  });

  // Create a project inside this workspace -> NEVER creates any Google Drive folders or auto-files
  router.post("/:workspaceId/projects", requireWorkspaceMember, async (req, res, next) => {
    try {
      if (req.workspaceAccess!.role === "viewer") {
        res.status(403).json({ error: "Workspace viewers have read-only access and cannot create projects." });
        return;
      }
      const workspaceId = req.params.workspaceId!;
      const schema = z.object({
        name: z.string().trim().min(1, "Project name is required.").max(100),
        defaultBranch: z.string().trim().min(1).max(100).default("main"),
        entryFile: z.string().trim().min(1).max(200).optional(),
        template: z.enum(PROJECT_TEMPLATES).default("blank"),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid project payload." });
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

      // Keep local starter files inside SQL only when template !== "blank" — NEVER touch Drive automatically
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

  // List files currently stored in the workspace's root Google Drive folder (strictly scoped)
  router.get("/:workspaceId/drive-files", requireWorkspaceMember, async (req, res, next) => {
    try {
      const ws = req.workspaceAccess!.workspace;
      if (!ws.googleDriveFolderId) {
        res.json({ files: [], googleDriveFolderId: null });
        return;
      }

      const requestedFolderId =
        typeof req.query.folderId === "string" && req.query.folderId.trim()
          ? req.query.folderId.trim()
          : ws.googleDriveFolderId;

      if (requestedFolderId !== ws.googleDriveFolderId) {
        // Ensure requested subfolder actually belongs to a project inside this workspace
        const wsProjects = await db.listProjectsByWorkspace(ws.id);
        let allowed = false;
        for (const p of wsProjects) {
          const nodes = await db.listProjectNodes(p.id);
          if (nodes.some((n) => n.nodeType === "folder" && n.googleDriveFileId === requestedFolderId)) {
            allowed = true;
            break;
          }
        }
        if (!allowed) {
          res.status(403).json({ error: "Forbidden: folder does not belong to this workspace." });
          return;
        }
      }

      const files = await driveService.listFolderChildren(requestedFolderId);
      res.json({ files, googleDriveFolderId: ws.googleDriveFolderId });
    } catch (err) {
      if (err instanceof GoogleDriveError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  return router;
}
