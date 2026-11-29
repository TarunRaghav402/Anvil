import type { NextFunction, Request, Response } from "express";
import {
  db,
  sameUuid,
  type DbProject,
  type DbProjectMember,
  type DbWorkspace,
  type DbWorkspaceMember,
} from "../services/db.js";

export interface WorkspaceAccessResult {
  workspace: DbWorkspace;
  isOwner: boolean;
  role: string;
  member: DbWorkspaceMember | null;
}

export interface ProjectAccessResult {
  project: DbProject;
  isOwner: boolean;
  member: DbProjectMember | null;
  workspaceAccess?: WorkspaceAccessResult | null;
}

declare global {
  namespace Express {
    interface Request {
      projectAccess?: ProjectAccessResult;
      workspaceAccess?: WorkspaceAccessResult;
    }
  }
}

export class AccessError extends Error {
  statusCode: number;
  constructor(message: string, statusCode: number) {
    super(message);
    this.statusCode = statusCode;
  }
}

/**
 * Authoritative project and workspace membership checks used across REST routes,
 * Socket.io, Yjs WS, preview routes, zip export, Google Drive operations, and Git actions.
 */
const UUID_REGEX = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;

export async function assertWorkspaceAccess(
  workspaceId: string,
  userId: string
): Promise<WorkspaceAccessResult> {
  if (!UUID_REGEX.test(workspaceId)) {
    throw new AccessError("Invalid workspace ID.", 400);
  }
  const workspace = await db.getWorkspaceById(workspaceId);
  if (!workspace) {
    throw new AccessError("Workspace not found.", 404);
  }

  const member = await db.getWorkspaceMember(workspaceId, userId);
  if (workspace.ownerId === userId) {
    return { workspace, isOwner: true, role: "owner", member };
  }
  if (!member) {
    throw new AccessError("Forbidden: you are not a member of this workspace.", 403);
  }
  return {
    workspace,
    isOwner: false,
    role: member.role || "editor",
    member,
  };
}

export async function requireWorkspaceMember(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const workspaceId = req.params.workspaceId;
    if (!workspaceId) {
      res.status(400).json({ error: "Missing workspaceId parameter." });
      return;
    }
    const access = await assertWorkspaceAccess(workspaceId, req.dbUser!.id);
    req.workspaceAccess = access;
    next();
  } catch (err) {
    if (err instanceof AccessError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    next(err);
  }
}

export async function requireWorkspaceOwner(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const workspaceId = req.params.workspaceId;
    if (!workspaceId) {
      res.status(400).json({ error: "Missing workspaceId parameter." });
      return;
    }
    const access = await assertWorkspaceAccess(workspaceId, req.dbUser!.id);
    if (!access.isOwner) {
      res.status(403).json({ error: "Forbidden: only the workspace owner can perform this action." });
      return;
    }
    req.workspaceAccess = access;
    next();
  } catch (err) {
    if (err instanceof AccessError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    next(err);
  }
}

export async function assertProjectAccess(
  projectId: string,
  userId: string
): Promise<ProjectAccessResult> {
  if (!UUID_REGEX.test(projectId)) {
    throw new AccessError("Invalid project ID.", 400);
  }
  const project = await db.getProjectById(projectId);
  if (!project) {
    throw new AccessError("Project not found.", 404);
  }

  let workspaceAccess: WorkspaceAccessResult | null = null;
  if (project.workspaceId) {
    try {
      workspaceAccess = await assertWorkspaceAccess(project.workspaceId, userId);
    } catch {
      workspaceAccess = null;
    }
  }

  if (project.ownerId === userId || workspaceAccess?.isOwner) {
    const member = await db.getProjectMember(projectId, userId);
    return { project, isOwner: true, member, workspaceAccess };
  }

  const member = await db.getProjectMember(projectId, userId);
  if (member?.permanent) {
    return { project, isOwner: false, member, workspaceAccess };
  }

  // Authorized workspace members share access to all projects inside that workspace
  if (workspaceAccess) {
    return { project, isOwner: false, member, workspaceAccess };
  }

  if (!member) {
    throw new AccessError("Forbidden: you are not a member of this project.", 403);
  }

  // Non-permanent member: valid only while an active session exists and they are in it
  const activeSession = await db.getActiveSessionForProject(projectId);
  if (!activeSession || !sameUuid(activeSession.projectId, projectId)) {
    // Stale temporary membership cleanup
    await db.deleteProjectMember(projectId, userId).catch(() => undefined);
    throw new AccessError("Forbidden: your session has ended.", 403);
  }

  const sessionMembers = await db.listSessionMembers(activeSession.id);
  const inSession = sessionMembers.some((sm) => sm.userId === userId);
  if (!inSession) {
    await db.deleteProjectMember(projectId, userId).catch(() => undefined);
    throw new AccessError("Forbidden: you are not an active participant in this session.", 403);
  }

  return { project, isOwner: false, member, workspaceAccess };
}

export async function requireProjectMember(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const projectId = req.params.projectId;
    if (!projectId) {
      res.status(400).json({ error: "Missing projectId parameter." });
      return;
    }
    const access = await assertProjectAccess(projectId, req.dbUser!.id);
    req.projectAccess = access;
    next();
  } catch (err) {
    if (err instanceof AccessError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    next(err);
  }
}

export async function requireProjectOwner(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const projectId = req.params.projectId;
    if (!projectId) {
      res.status(400).json({ error: "Missing projectId parameter." });
      return;
    }
    const access = await assertProjectAccess(projectId, req.dbUser!.id);
    if (!access.isOwner) {
      res.status(403).json({ error: "Forbidden: only the project owner can perform this action." });
      return;
    }
    req.projectAccess = access;
    next();
  } catch (err) {
    if (err instanceof AccessError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    next(err);
  }
}
