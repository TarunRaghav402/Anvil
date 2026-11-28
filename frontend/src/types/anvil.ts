import type { ProjectRole } from "../../../appConfig";

export interface AnvilUser {
  id: string;
  username: string;
  usernameLower: string;
  email: string;
  planTier: string;
  role?: string;
  createdAt: string;
}

export interface AnvilProject {
  id: string;
  ownerId: string;
  workspaceId?: string | null;
  name: string;
  githubOriginUrl: string | null;
  googleDriveFolderId: string | null;
  defaultBranch: string;
  entryFile: string;
  updatedAt: string;
  permanent?: boolean;
  workspaceRole?: string | null;
  owner?: { id: string; username: string; email?: string };
  activeSession?: AnvilSession | null;
}

export interface AnvilWorkspace {
  id: string;
  ownerId: string;
  name: string;
  googleDriveFolderId: string | null;
  driveAccountEmail: string | null;
  updatedAt: string;
  role?: string;
  owner?: { id: string; username: string; email?: string };
  projects?: AnvilProject[];
}

export interface AnvilWorkspaceMember {
  workspaceId: string;
  userId: string;
  addedBy: string;
  role: "owner" | "editor" | "viewer" | string;
  createdAt: string;
  user?: { id: string; username: string; email: string };
}

export interface GoogleDriveStatus {
  enabled: boolean;
  configured: boolean;
  connected: boolean;
  connectedEmail: string | null;
  updatedAt: string | null;
  redirectUri: string;
  isAdmin?: boolean;
}

export interface DriveRevision {
  id: string;
  modifiedTime?: string;
  keepForever?: boolean;
  size?: string;
  lastModifyingUser?: {
    displayName?: string;
    emailAddress?: string;
  };
}

export interface GitStatusResult {
  originUrl: string;
  branch: string;
  remoteExists: boolean;
  remoteSha: string | null;
  dirty: boolean;
  changes: Array<{ status: string; path: string }>;
  summary: string;
}

export interface GitPullResult {
  commitSha: string;
  branch: string;
  originUrl: string;
  createdFiles: number;
  updatedFiles: number;
  message: string;
}

export interface AnvilSession {
  id: string;
  projectId: string;
  hostId: string;
  sessionCode: string;
  status: "active" | "ended";
  isPersistent: boolean;
  createdAt: string;
  endedAt: string | null;
}

export interface AnvilProjectMember {
  projectId: string;
  userId: string;
  addedBy: string;
  permanent: boolean;
  createdAt: string;
  user?: { id: string; username: string; email: string; planTier?: string };
}

export interface AnvilSessionMember {
  sessionId: string;
  userId: string;
  role: ProjectRole;
  joinedAt: string;
  user?: { id: string; username: string; email: string };
}

export interface AnvilProjectNode {
  id: string;
  projectId: string;
  parentId: string | null;
  name: string;
  relativePath: string;
  nodeType: "folder" | "text_file" | "binary_asset";
  storagePath: string | null;
  mimeType: string;
  googleDriveFileId?: string | null;
  driveModifiedTime?: string | null;
  syncStatus?: string;
  updatedAt: string;
}

export interface OnlinePresenceEntry {
  userId: string;
  username: string;
  role: ProjectRole;
  activeNodeId: string | null;
  activeFilePath: string | null;
  color: string;
}

export interface AnvilComment {
  id: string;
  projectId: string;
  nodeId: string;
  authorId: string;
  parentCommentId: string | null;
  lineNumber: number | null;
  body: string;
  resolved: boolean;
  createdAt: string;
  nodePath?: string;
  author?: { id: string; username: string };
  node?: { id: string; name: string; nodeType: string; parentId: string | null };
}

export interface GitLogEntry {
  id: string;
  timestamp: string;
  stream: "stdout" | "stderr" | "info" | "error";
  line: string;
}

export interface ProblemEntry {
  nodeId: string;
  filePath: string;
  line: number;
  column: number;
  severity: "error" | "warning" | "info";
  message: string;
  source?: string;
}
