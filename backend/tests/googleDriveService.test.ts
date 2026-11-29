import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import test from "node:test";
import express from "express";
import { ADMIN_EMAILS } from "../../appConfig.js";
import { isServerAdminUser, requireAdminUser } from "../src/middleware/auth.js";
import { createGoogleDriveRouter } from "../src/routes/googleDrive.js";
import { createProjectsRouter } from "../src/routes/projects.js";
import { createWorkspacesRouter } from "../src/routes/workspaces.js";
import {
  db,
  type DbGoogleDriveConnection,
  type DbProject,
  type DbProjectMember,
  type DbProjectNode,
  type DbUser,
  type DbWorkspace,
  type DbWorkspaceMember,
} from "../src/services/db.js";
import type { GitService } from "../src/services/gitService.js";
import {
  GoogleDriveError,
  GoogleDriveService,
  type GoogleDriveConfig,
} from "../src/services/googleDriveService.js";
import type { SessionManager } from "../src/services/sessionManager.js";
import { YjsCollaborationServer } from "../src/services/yjsServer.js";
import {
  decryptSecretAes256Gcm,
  deriveAes256Key,
  encryptSecretAes256Gcm,
} from "../src/utils/tokenCrypto.js";

function baseConfig(overrides: Partial<GoogleDriveConfig> = {}): GoogleDriveConfig {
  return {
    enabledMode: "auto",
    useEmulators: false,
    clientId: "test-oauth-client-id.apps.googleusercontent.com",
    clientSecret: "test-oauth-client-secret-xyz",
    redirectUri: "http://localhost:4001/api/google-drive/oauth/callback",
    timeoutMs: 5000,
    ...overrides,
  };
}

function makeInMemoryConnectionStore() {
  let conn: DbGoogleDriveConnection | null = null;
  return {
    getRaw: () => conn,
    store: {
      getConnection: async () => conn,
      upsertConnection: async (input: {
        connectedEmail: string | null;
        scope: string;
        encryptedRefreshToken: string;
        connectedByUserId: string;
      }) => {
        conn = {
          id: "primary",
          connectedEmail: input.connectedEmail,
          scope: input.scope,
          encryptedRefreshToken: input.encryptedRefreshToken,
          connectedByUserId: input.connectedByUserId,
          updatedAt: new Date().toISOString(),
        };
      },
      deleteConnection: async () => {
        conn = null;
      },
    },
  };
}

test("tokenCrypto encrypts and decrypts OAuth refresh tokens with AES-256-GCM and rejects tampering", () => {
  const key = deriveAes256Key("0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef");
  const plaintext = "1//0gFakeRefreshTokenSecretValue123456";
  const ciphertext = encryptSecretAes256Gcm(plaintext, key);

  assert.ok(ciphertext.startsWith("v1:"));
  assert.equal(ciphertext.includes(plaintext), false);
  assert.equal(decryptSecretAes256Gcm(ciphertext, key), plaintext);

  // Tamper auth tag or ciphertext -> must fail authentication
  const parts = ciphertext.split(":");
  parts[3] = `${parts[3]}A`;
  assert.throws(() => decryptSecretAes256Gcm(parts.join(":"), key));

  // Wrong key -> must fail
  const wrongKey = crypto.randomBytes(32);
  assert.throws(() => decryptSecretAes256Gcm(ciphertext, wrongKey));
});

test("GoogleDriveService central OAuth 2.0 flow stores encrypted refresh token and reuses personal Drive access", async () => {
  const mem = makeInMemoryConnectionStore();
  let folderSeq = 0;
  let tokenExchangeCalls = 0;

  const mockFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const bodyText = typeof init?.body === "string" ? init.body : "";

    if (url === "https://oauth2.googleapis.com/token") {
      tokenExchangeCalls += 1;
      const form = new URLSearchParams(bodyText);
      if (form.get("grant_type") === "authorization_code") {
        assert.equal(form.get("redirect_uri"), "http://localhost:4001/api/google-drive/oauth/callback");
        assert.ok(form.get("code_verifier"));
        return new Response(
          JSON.stringify({
            access_token: "oauth-access-token-initial",
            refresh_token: "1//real-refresh-secret-token",
            expires_in: 3600,
            scope: "https://www.googleapis.com/auth/drive",
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          access_token: "oauth-access-token-refreshed",
          expires_in: 3600,
        }),
        { status: 200 }
      );
    }

    if (url.startsWith("https://www.googleapis.com/drive/v3/about")) {
      return new Response(
        JSON.stringify({ user: { emailAddress: "owner.personal@gmail.com" } }),
        { status: 200 }
      );
    }

    if (url.startsWith("https://www.googleapis.com/drive/v3/files")) {
      folderSeq += 1;
      const body = JSON.parse(bodyText) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          id: `root-folder-${folderSeq}`,
          name: body.name,
          mimeType: body.mimeType,
        }),
        { status: 200 }
      );
    }

    throw new Error(`Unexpected URL: ${url}`);
  };

  const service = new GoogleDriveService(baseConfig(), {
    fetchImpl: mockFetch,
    connectionStore: mem.store,
  });

  const beforeStatus = await service.getPublicStatus(true);
  assert.equal(beforeStatus.connected, false);
  assert.equal(beforeStatus.redirectUri, "http://localhost:4001/api/google-drive/oauth/callback");

  const { authorizeUrl } = service.createOAuthAuthorizeUrl("admin-1");
  const authUrlParsed = new URL(authorizeUrl);
  assert.equal(authUrlParsed.searchParams.get("redirect_uri"), "http://localhost:4001/api/google-drive/oauth/callback");
  assert.equal(authUrlParsed.searchParams.get("access_type"), "offline");
  assert.equal(authUrlParsed.searchParams.get("prompt"), "consent");
  assert.equal(authUrlParsed.searchParams.get("scope"), "https://www.googleapis.com/auth/drive");
  assert.equal(authUrlParsed.searchParams.get("code_challenge_method"), "S256");

  const state = authUrlParsed.searchParams.get("state")!;
  const callbackRes = await service.handleOAuthCallback({ code: "google-auth-code-123", state });
  assert.equal(callbackRes.connectedEmail, "owner.personal@gmail.com");

  // Reusing state must be rejected (one-time CSRF state)
  await assert.rejects(() => service.handleOAuthCallback({ code: "google-auth-code-123", state }));

  // Stored connection encrypts refresh token cleanly (never plaintext)
  const storedRaw = mem.getRaw();
  assert.ok(storedRaw);
  assert.ok(storedRaw.encryptedRefreshToken.startsWith("v1:"));
  assert.equal(storedRaw.encryptedRefreshToken.includes("1//real-refresh-secret-token"), false);
  assert.equal(decryptSecretAes256Gcm(storedRaw.encryptedRefreshToken), "1//real-refresh-secret-token");

  // Non-admin public status never exposes encrypted token, secrets, or admin metadata
  const teamStatus = await service.getPublicStatus(false);
  assert.equal(teamStatus.connected, true);
  assert.equal(teamStatus.connectedEmail, "owner.personal@gmail.com");
  assert.equal(JSON.stringify(teamStatus).includes("1//real-refresh-secret-token"), false);
  assert.equal(JSON.stringify(teamStatus).includes("test-oauth-client-secret-xyz"), false);

  // Creating workspace folders creates directly in Drive root using the connected account
  const wsFolder = await service.createEmptyWorkspaceFolder("Anvil Test Workspace");
  assert.equal(wsFolder.folderId, "root-folder-1");
  assert.equal(wsFolder.connectedEmail, "owner.personal@gmail.com");
  assert.equal(tokenExchangeCalls, 1);
});

test("GoogleDriveService scrubs clientSecret and tokens from error messages", async () => {
  const mem = makeInMemoryConnectionStore();
  await mem.store.upsertConnection({
    connectedEmail: "owner@gmail.com",
    scope: "https://www.googleapis.com/auth/drive",
    encryptedRefreshToken: encryptSecretAes256Gcm("refresh-secret-abc-999"),
    connectedByUserId: "admin-1",
  });

  const failService = new GoogleDriveService(
    baseConfig({ clientSecret: "client-secret-abc-999" }),
    {
      connectionStore: mem.store,
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            error: "invalid_grant",
            error_description: "Failed for refresh-secret-abc-999 and client-secret-abc-999",
          }),
          { status: 400 }
        ),
    }
  );

  await assert.rejects(
    () => failService.createEmptyWorkspaceFolder("Should Fail"),
    (err: unknown) => {
      assert.ok(err instanceof GoogleDriveError);
      assert.equal(err.message.includes("refresh-secret-abc-999"), false);
      assert.equal(err.message.includes("client-secret-abc-999"), false);
      assert.equal(err.message.includes("[REDACTED]"), true);
      return true;
    }
  );
});

test("Workspace creation, project creation, explicit file create/edit/sync, rename/delete, and member permissions", async (t) => {
  const orig = {
    createWorkspace: db.createWorkspace,
    getWorkspaceById: db.getWorkspaceById,
    listWorkspacesForUser: db.listWorkspacesForUser,
    updateWorkspace: db.updateWorkspace,
    deleteWorkspace: db.deleteWorkspace,
    upsertWorkspaceMember: db.upsertWorkspaceMember,
    getWorkspaceMember: db.getWorkspaceMember,
    listWorkspaceMembers: db.listWorkspaceMembers,
    listProjectsByWorkspace: db.listProjectsByWorkspace,
    createProject: db.createProject,
    getProjectById: db.getProjectById,
    listProjectsForUser: db.listProjectsForUser,
    upsertProjectMember: db.upsertProjectMember,
    getProjectMember: db.getProjectMember,
    listProjectMembers: db.listProjectMembers,
    createProjectNode: db.createProjectNode,
    getProjectNodeById: db.getProjectNodeById,
    listProjectNodes: db.listProjectNodes,
    updateProjectNodeContent: db.updateProjectNodeContent,
    updateProjectNodeDriveMeta: db.updateProjectNodeDriveMeta,
    updateProjectNodeMeta: db.updateProjectNodeMeta,
    deleteProjectNode: db.deleteProjectNode,
    listProjectComments: db.listProjectComments,
    getUserByUsername: db.getUserByUsername,
    getUserByEmail: db.getUserByEmail,
    getActiveSessionForProject: db.getActiveSessionForProject,
  };

  t.after(() => {
    Object.assign(db, orig);
  });

  const users = new Map<string, DbUser>([
    [
      "admin-1",
      {
        id: "admin-1",
        username: "adminuser",
        usernameLower: "adminuser",
        email: "admin@example.com",
        planTier: "admin",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    ],
    [
      "editor-2",
      {
        id: "editor-2",
        username: "teameditor",
        usernameLower: "teameditor",
        email: "editor@example.com",
        planTier: "free",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    ],
    [
      "viewer-3",
      {
        id: "viewer-3",
        username: "teamviewer",
        usernameLower: "teamviewer",
        email: "viewer@example.com",
        planTier: "free",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    ],
  ]);

  const workspaces = new Map<string, DbWorkspace>();
  const wsMembers: DbWorkspaceMember[] = [];
  const projects = new Map<string, DbProject>();
  const projMembers: DbProjectMember[] = [];
  const nodes = new Map<string, DbProjectNode>();

  db.getUserByUsername = async (u) => Array.from(users.values()).find((x) => x.usernameLower === u.toLowerCase()) ?? null;
  db.getUserByEmail = async (e) => Array.from(users.values()).find((x) => x.email.toLowerCase() === e.toLowerCase()) ?? null;
  db.createWorkspace = async (i) => {
    workspaces.set(i.id, {
      id: i.id,
      ownerId: i.ownerId,
      name: i.name,
      googleDriveFolderId: i.googleDriveFolderId ?? null,
      driveAccountEmail: i.driveAccountEmail ?? null,
      updatedAt: new Date().toISOString(),
    });
  };
  db.getWorkspaceById = async (id) => workspaces.get(id) ?? null;
  db.listWorkspacesForUser = async (uid) =>
    wsMembers
      .filter((m) => m.userId === uid)
      .map((m) => {
        const ws = workspaces.get(m.workspaceId)!;
        return { ...ws, role: m.role };
      })
      .filter((x) => Boolean(x.id));
  db.updateWorkspace = async (id, patch) => {
    const ws = workspaces.get(id);
    if (ws) {
      if (patch.name !== undefined) ws.name = patch.name;
    }
  };
  db.deleteWorkspace = async (id) => {
    workspaces.delete(id);
  };
  db.upsertWorkspaceMember = async (i) => {
    const idx = wsMembers.findIndex((m) => m.workspaceId === i.workspaceId && m.userId === i.userId);
    const entry: DbWorkspaceMember = {
      workspaceId: i.workspaceId,
      userId: i.userId,
      addedBy: i.addedBy,
      role: i.role,
      createdAt: new Date().toISOString(),
      user: users.get(i.userId),
    };
    if (idx >= 0) wsMembers[idx] = entry;
    else wsMembers.push(entry);
  };
  db.getWorkspaceMember = async (wsId, uid) =>
    wsMembers.find((m) => m.workspaceId === wsId && m.userId === uid) ?? null;
  db.listWorkspaceMembers = async (wsId) => wsMembers.filter((m) => m.workspaceId === wsId);
  db.listProjectsByWorkspace = async (wsId) =>
    Array.from(projects.values()).filter((p) => p.workspaceId === wsId);

  db.createProject = async (i) => {
    projects.set(i.id, {
      id: i.id,
      ownerId: i.ownerId,
      workspaceId: i.workspaceId ?? null,
      name: i.name,
      githubOriginUrl: null,
      googleDriveFolderId: i.googleDriveFolderId ?? null,
      defaultBranch: i.defaultBranch ?? "main",
      entryFile: i.entryFile ?? "index.html",
      updatedAt: new Date().toISOString(),
    });
  };
  db.getProjectById = async (id) => projects.get(id) ?? null;
  db.listProjectsForUser = async (uid) =>
    projMembers
      .filter((m) => m.userId === uid)
      .map((m) => ({ ...projects.get(m.projectId)!, permanent: m.permanent }))
      .filter((p) => Boolean(p.id));
  db.upsertProjectMember = async (i) => {
    projMembers.push({
      projectId: i.projectId,
      userId: i.userId,
      addedBy: i.addedBy,
      permanent: i.permanent,
      createdAt: new Date().toISOString(),
      user: users.get(i.userId),
    });
  };
  db.getProjectMember = async (pid, uid) =>
    projMembers.find((m) => m.projectId === pid && m.userId === uid) ?? null;
  db.listProjectMembers = async (pid) => projMembers.filter((m) => m.projectId === pid);
  db.getActiveSessionForProject = async () => null;

  db.createProjectNode = async (i) => {
    nodes.set(i.id, {
      id: i.id,
      projectId: i.projectId,
      parentId: i.parentId,
      name: i.name,
      uniqueSiblingKey: `${i.parentId ?? "root"}:${i.name.toLowerCase()}`,
      nodeType: i.nodeType,
      contentText: i.contentText,
      storagePath: i.storagePath,
      mimeType: i.mimeType,
      googleDriveFileId: i.googleDriveFileId ?? null,
      driveModifiedTime: i.driveModifiedTime ?? null,
      syncStatus: i.syncStatus ?? "synced",
      updatedAt: new Date().toISOString(),
    });
  };
  db.getProjectNodeById = async (id) => nodes.get(id) ?? null;
  db.listProjectNodes = async (pid) => Array.from(nodes.values()).filter((n) => n.projectId === pid);
  db.updateProjectNodeContent = async (id, txt) => {
    const n = nodes.get(id);
    if (n) n.contentText = txt;
  };
  db.updateProjectNodeDriveMeta = async (i) => {
    const n = nodes.get(i.id);
    if (n) {
      n.googleDriveFileId = i.googleDriveFileId ?? null;
      n.driveModifiedTime = i.driveModifiedTime ?? null;
      n.syncStatus = i.syncStatus ?? null;
    }
  };
  db.updateProjectNodeMeta = async (i) => {
    const n = nodes.get(i.id);
    if (n) {
      n.name = i.name;
      n.parentId = i.parentId;
    }
  };
  db.deleteProjectNode = async (id) => {
    nodes.delete(id);
  };
  db.listProjectComments = async () => [];

  // Simulated Google Drive Server state
  const driveFiles = new Map<
    string,
    { id: string; name: string; mimeType: string; parents?: string[]; content?: string; modifiedTime: string; trashed?: boolean }
  >();
  let driveSeq = 0;

  const mem = makeInMemoryConnectionStore();
  await mem.store.upsertConnection({
    connectedEmail: "owner.personal@gmail.com",
    scope: "https://www.googleapis.com/auth/drive",
    encryptedRefreshToken: encryptSecretAes256Gcm("1//stored-refresh-token"),
    connectedByUserId: "admin-1",
  });

  const driveService = new GoogleDriveService(baseConfig(), {
    connectionStore: mem.store,
    fetchImpl: async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url === "https://oauth2.googleapis.com/token") {
        return new Response(JSON.stringify({ access_token: "live-tok", expires_in: 3600 }), { status: 200 });
      }

      if (url.startsWith("https://www.googleapis.com/upload/drive/v3/files")) {
        const bodyRaw =
          init?.body instanceof Uint8Array
            ? Buffer.from(init.body).toString("utf8")
            : String(init?.body ?? "");
        const u = new URL(url);
        const matchPatch = u.pathname.match(/\/upload\/drive\/v3\/files\/([^/]+)$/);
        if (matchPatch) {
          const fileId = matchPatch[1]!;
          const existing = driveFiles.get(fileId)!;
          existing.content = bodyRaw;
          existing.modifiedTime = new Date(Date.UTC(2026, 10, 28, 12, 0, ++driveSeq)).toISOString();
          return new Response(
            JSON.stringify({
              id: existing.id,
              name: existing.name,
              mimeType: existing.mimeType,
              modifiedTime: existing.modifiedTime,
            }),
            { status: 200 }
          );
        }

        const contentType = new Headers(init?.headers).get("content-type") ?? "";
        const boundaryMatch = contentType.match(/boundary=([^\s;]+)/);
        const boundary = boundaryMatch?.[1] ?? "";
        const sections = bodyRaw.split(`--${boundary}`);
        const metaPart = sections.find((s) => s.includes("application/json")) ?? "";
        const mediaPart = sections[sections.length - 2] ?? "";
        const metaSep = metaPart.indexOf("\r\n\r\n");
        const mediaSep = mediaPart.indexOf("\r\n\r\n");
        const metaJson = JSON.parse(metaPart.slice(metaSep + 4).trim()) as {
          name?: string;
          mimeType?: string;
          parents?: string[];
        };
        const mediaContent = mediaPart.slice(mediaSep + 4, -2);

        const newId = `drive-file-${++driveSeq}`;
        const rec = {
          id: newId,
          name: metaJson.name ?? "unnamed",
          mimeType: metaJson.mimeType ?? "text/plain",
          parents: metaJson.parents,
          content: mediaContent,
          modifiedTime: new Date(Date.UTC(2026, 10, 28, 12, 0, driveSeq)).toISOString(),
        };
        driveFiles.set(newId, rec);
        return new Response(JSON.stringify(rec), { status: 200 });
      }

      if (url.startsWith("https://www.googleapis.com/drive/v3/files")) {
        const u = new URL(url);
        const idMatch = u.pathname.match(/\/drive\/v3\/files\/([^/]+)$/);
        if (method === "GET" && idMatch) {
          const item = driveFiles.get(idMatch[1]!);
          if (!item) return new Response(JSON.stringify({ error: { message: "Not found" } }), { status: 404 });
          if (u.searchParams.get("alt") === "media") {
            return new Response(item.content ?? "", { status: 200 });
          }
          return new Response(JSON.stringify(item), { status: 200 });
        }
        if (method === "GET" && !idMatch) {
          const q = u.searchParams.get("q") ?? "";
          const parentMatch = q.match(/'([^']+)'\s+in\s+parents/);
          const files = Array.from(driveFiles.values()).filter((f) => {
            if (f.trashed) return false;
            if (parentMatch && !f.parents?.includes(parentMatch[1]!)) return false;
            return true;
          });
          return new Response(JSON.stringify({ files }), { status: 200 });
        }
        if (method === "PATCH" && idMatch) {
          const item = driveFiles.get(idMatch[1]!)!;
          const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
          if (typeof body.name === "string") item.name = body.name;
          if (body.trashed === true) item.trashed = true;
          item.modifiedTime = new Date(Date.UTC(2026, 10, 28, 12, 0, ++driveSeq)).toISOString();
          return new Response(JSON.stringify(item), { status: 200 });
        }
        if (method === "DELETE" && idMatch) {
          driveFiles.delete(idMatch[1]!);
          return new Response(null, { status: 204 });
        }
        if (method === "POST") {
          const body = JSON.parse(String(init?.body ?? "{}")) as {
            name: string;
            mimeType: string;
            parents?: string[];
          };
          const newId = `drive-item-${++driveSeq}`;
          const rec = {
            id: newId,
            name: body.name,
            mimeType: body.mimeType,
            parents: body.parents,
            modifiedTime: new Date(Date.UTC(2026, 10, 28, 12, 0, driveSeq)).toISOString(),
          };
          driveFiles.set(newId, rec);
          return new Response(JSON.stringify(rec), { status: 200 });
        }
      }

      throw new Error(`Unhandled mock fetch: ${method} ${url}`);
    },
  });

  let activeUserId = "admin-1";
  const yjs = new YjsCollaborationServer();
  const fakeSessions = {
    emitTreeUpdated: () => undefined,
    emitCommentsUpdated: () => undefined,
    schedulePreviewReload: () => undefined,
    emitMembersUpdated: () => undefined,
    disconnectUserFromProject: () => undefined,
    getProjectPresence: () => [],
  } as unknown as SessionManager;

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const u = users.get(activeUserId)!;
    req.dbUser = u;
    req.auth = { uid: u.id, email: u.email, emailVerified: true };
    next();
  });
  app.use("/api/google-drive", createGoogleDriveRouter(driveService));
  app.use("/api/workspaces", createWorkspacesRouter(driveService));
  app.use("/api/projects", createProjectsRouter(yjs, fakeSessions, {} as GitService, driveService));

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  // Test 1: Create a workspace named "Anvil Test Workspace" -> strictly ONE empty root Drive folder
  const wsRes = await fetch(`${baseUrl}/api/workspaces`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Anvil Test Workspace" }),
  });
  assert.equal(wsRes.status, 201);
  const { workspace } = (await wsRes.json()) as { workspace: DbWorkspace };
  assert.equal(workspace.name, "Anvil Test Workspace");
  assert.ok(workspace.googleDriveFolderId);
  assert.equal(driveFiles.size, 1);
  const rootDriveItem = driveFiles.get(workspace.googleDriveFolderId!)!;
  assert.equal(rootDriveItem.name, "Anvil Test Workspace");
  assert.equal(rootDriveItem.parents, undefined, "Workspace folder must sit directly in Drive root");

  // Reopening workspace never duplicates folders
  const reopenRes = await fetch(`${baseUrl}/api/workspaces/${workspace.id}`);
  assert.equal(reopenRes.status, 200);
  assert.equal(driveFiles.size, 1);

  // Test 2: Standalone /api/projects without workspaceId is rejected (every project must be in a Drive workspace)
  const standaloneProjRes = await fetch(`${baseUrl}/api/projects`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Standalone Should Fail", template: "canvas-game" }),
  });
  assert.equal(standaloneProjRes.status, 400);

  // Creating projects inside workspace via either route creates ZERO extra Drive folders or starter files in Drive
  const projRes = await fetch(`${baseUrl}/api/workspaces/${workspace.id}/projects`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Web Client", template: "canvas-game" }),
  });
  assert.equal(projRes.status, 201);
  const { project } = (await projRes.json()) as { project: DbProject };
  assert.equal(project.workspaceId, workspace.id);
  assert.equal(project.googleDriveFolderId, null);
  assert.equal(driveFiles.size, 1, "Creating a project must never create Drive folders or auto-upload files");

  const projViaRootRes = await fetch(`${baseUrl}/api/projects`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "API Client", workspaceId: workspace.id, template: "blank" }),
  });
  assert.equal(projViaRootRes.status, 201);
  assert.equal(driveFiles.size, 1);

  // Test 3: Explicitly creating a file through Anvil puts it directly inside "Anvil Test Workspace"
  const createFileRes = await fetch(`${baseUrl}/api/projects/${project.id}/nodes`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      parentId: null,
      name: "hello.txt",
      nodeType: "text_file",
      contentText: "v1 hello world",
    }),
  });
  assert.equal(createFileRes.status, 201);
  const { node: createdNode } = (await createFileRes.json()) as { node: DbProjectNode };
  assert.ok(createdNode.googleDriveFileId);
  assert.equal(driveFiles.size, 2);
  const driveHello = driveFiles.get(createdNode.googleDriveFileId!)!;
  assert.equal(driveHello.name, "hello.txt");
  assert.deepEqual(driveHello.parents, [workspace.googleDriveFolderId!]);
  assert.equal(driveHello.content, "v1 hello world");

  // Test 4: Edit and save the file -> updates Google Drive content in place
  await db.updateProjectNodeContent(createdNode.id, "v2 updated content from Anvil");
  const syncRes = await fetch(`${baseUrl}/api/projects/${project.id}/sync`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ nodeId: createdNode.id }),
  });
  assert.equal(syncRes.status, 200);
  const syncBody = (await syncRes.json()) as { synced: boolean; driveSyncedCount: number };
  assert.equal(syncBody.synced, true);
  assert.equal(syncBody.driveSyncedCount, 1);
  assert.equal(driveFiles.get(createdNode.googleDriveFileId!)!.content, "v2 updated content from Anvil");

  // Identical-content timestamp drift auto-recovers instead of trapping in conflict
  driveFiles.get(createdNode.googleDriveFileId!)!.modifiedTime = "2099-01-01T00:00:00.000Z";
  const recoveredSyncRes = await fetch(`${baseUrl}/api/projects/${project.id}/sync`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ nodeId: createdNode.id }),
  });
  const recoveredBody = (await recoveredSyncRes.json()) as {
    synced: boolean;
    conflicts: Array<{ nodeId: string; name: string }>;
  };
  assert.equal(recoveredBody.synced, true);
  assert.equal(recoveredBody.conflicts.length, 0);

  // Conflict detection when remote Drive content differs externally
  driveFiles.get(createdNode.googleDriveFileId!)!.content = "v2 remote external edit";
  driveFiles.get(createdNode.googleDriveFileId!)!.modifiedTime = "2099-01-02T00:00:00.000Z";
  const conflictSyncRes = await fetch(`${baseUrl}/api/projects/${project.id}/sync`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ nodeId: createdNode.id }),
  });
  const conflictBody = (await conflictSyncRes.json()) as {
    synced: boolean;
    conflicts: Array<{ nodeId: string; name: string }>;
  };
  assert.equal(conflictBody.synced, false);
  assert.equal(conflictBody.conflicts.length, 1);

  // Test 5: Team collaboration & workspace permissions (editor vs viewer)
  await fetch(`${baseUrl}/api/workspaces/${workspace.id}/members`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier: "teameditor", role: "editor" }),
  });
  await fetch(`${baseUrl}/api/workspaces/${workspace.id}/members`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier: "teamviewer", role: "viewer" }),
  });

  // Switch to editor -> can list & create files inside shared workspace
  activeUserId = "editor-2";
  const editorList = await fetch(`${baseUrl}/api/projects/${project.id}/nodes`);
  assert.equal(editorList.status, 200);
  const editorCreate = await fetch(`${baseUrl}/api/projects/${project.id}/nodes`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ parentId: null, name: "team-note.txt", nodeType: "text_file", contentText: "from editor" }),
  });
  assert.equal(editorCreate.status, 201);

  // Unauthenticated request to OAuth connect-url must fail 401; non-admin user fails 403 at requireAdminUser
  const unauthOAuth = await fetch(`${baseUrl}/api/google-drive/oauth/connect-url`, { method: "POST" });
  assert.equal(unauthOAuth.status, 401);

  assert.equal(isServerAdminUser(users.get("editor-2")!), false);
  const fakeAdminReq = {
    dbUser: { ...users.get("editor-2")!, planTier: "admin" },
    auth: { uid: "editor-2", email: "editor@example.com", emailVerified: true },
  } as unknown as express.Request;
  let adminBlockStatus = 0;
  const fakeRes = {
    status(code: number) {
      adminBlockStatus = code;
      return this;
    },
    json: () => undefined,
  } as unknown as express.Response;
  let nextCalled = false;
  requireAdminUser(fakeAdminReq, fakeRes, () => {
    nextCalled = true;
  });
  assert.equal(adminBlockStatus, 403);
  assert.equal(nextCalled, false);

  if (ADMIN_EMAILS.length > 0) {
    assert.equal(
      isServerAdminUser({
        username: "master",
        email: ADMIN_EMAILS[0]!,
        planTier: "free",
      }),
      true
    );
    assert.equal(
      isServerAdminUser(
        {
          username: "master",
          email: "stale-alias@example.com",
          planTier: "free",
        },
        ADMIN_EMAILS[0]!
      ),
      true
    );
  }

  // Saving an existing unlinked project template file (e.g. index.html / main.py) creates & syncs it to Drive
  const templateHtml = Array.from(nodes.values()).find(
    (n) => n.projectId === project.id && n.name === "index.html"
  );
  assert.ok(templateHtml);
  assert.equal(templateHtml.googleDriveFileId, null);
  await db.updateProjectNodeContent(templateHtml.id, "<html><body>Edited Starter</body></html>");
  const starterSyncRes = await fetch(`${baseUrl}/api/projects/${project.id}/sync`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ nodeId: templateHtml.id }),
  });
  assert.equal(starterSyncRes.status, 200);
  const starterSyncBody = (await starterSyncRes.json()) as { synced: boolean; driveSyncedCount: number };
  assert.equal(starterSyncBody.synced, true);
  assert.ok(templateHtml.googleDriveFileId);
  assert.equal(
    driveFiles.get(templateHtml.googleDriveFileId!)!.content,
    "<html><body>Edited Starter</body></html>"
  );

  // Rename and delete sync to Google Drive cleanly
  const renameFileRes = await fetch(`${baseUrl}/api/projects/${project.id}/nodes/${templateHtml.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "app.html" }),
  });
  assert.equal(renameFileRes.status, 200);
  assert.equal(driveFiles.get(templateHtml.googleDriveFileId!)!.name, "app.html");

  const deletedDriveId = templateHtml.googleDriveFileId!;
  const delFileRes = await fetch(`${baseUrl}/api/projects/${project.id}/nodes/${templateHtml.id}`, {
    method: "DELETE",
  });
  assert.equal(delFileRes.status, 200);
  assert.equal(driveFiles.has(deletedDriveId), false);

  // Switch to viewer -> can read files, blocked (403) from creating/modifying
  activeUserId = "viewer-3";
  const viewerRead = await fetch(`${baseUrl}/api/projects/${project.id}/nodes`);
  assert.equal(viewerRead.status, 200);
  const viewerWrite = await fetch(`${baseUrl}/api/projects/${project.id}/nodes`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ parentId: null, name: "blocked.txt", nodeType: "text_file", contentText: "nope" }),
  });
  assert.equal(viewerWrite.status, 403);

  // Conflict reconciliation via Drive Sync (push_local & pull_remote)
  activeUserId = "admin-1";
  const resolvePushRes = await fetch(`${baseUrl}/api/projects/${project.id}/drive/sync`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ resolution: "push_local" }),
  });
  assert.equal(resolvePushRes.status, 200);
  const resolvePushBody = (await resolvePushRes.json()) as {
    uploaded: number;
    imported: number;
    conflicts: Array<{ nodeId: string; path: string; reason: string }>;
  };
  assert.equal(resolvePushBody.conflicts.length, 0);
  assert.equal(resolvePushBody.uploaded >= 1, true);
  assert.equal(driveFiles.get(createdNode.googleDriveFileId!)!.content, "v2 updated content from Anvil");
  assert.equal((await db.getProjectNodeById(createdNode.id))!.syncStatus, "synced");

  driveFiles.get(createdNode.googleDriveFileId!)!.content = "v3 edited in Google Drive";
  driveFiles.get(createdNode.googleDriveFileId!)!.modifiedTime = "2099-02-01T00:00:00.000Z";
  const conflictSyncRes2 = await fetch(`${baseUrl}/api/projects/${project.id}/sync`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ nodeId: createdNode.id }),
  });
  const conflictBody2 = (await conflictSyncRes2.json()) as {
    synced: boolean;
    conflicts: Array<{ nodeId: string }>;
  };
  assert.equal(conflictBody2.synced, false);
  assert.equal(conflictBody2.conflicts.length, 1);

  const resolvePullRes = await fetch(`${baseUrl}/api/projects/${project.id}/drive/sync`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ resolution: "pull_remote" }),
  });
  assert.equal(resolvePullRes.status, 200);
  const resolvePullBody = (await resolvePullRes.json()) as {
    uploaded: number;
    imported: number;
    conflicts: Array<{ nodeId: string; path: string; reason: string }>;
  };
  assert.equal(resolvePullBody.conflicts.length, 0);
  assert.equal(resolvePullBody.imported >= 1, true);
  const updatedLocalNode = (await db.getProjectNodeById(createdNode.id))!;
  assert.equal(updatedLocalNode.contentText, "v3 edited in Google Drive");
  assert.equal(updatedLocalNode.syncStatus, "synced");
  assert.equal(updatedLocalNode.driveModifiedTime, "2099-02-01T00:00:00.000Z");

  // Rename workspace safely renames the Drive folder; deleting workspace preserves Drive contents
  const renameRes = await fetch(`${baseUrl}/api/workspaces/${workspace.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Renamed Workspace" }),
  });
  assert.equal(renameRes.status, 200);
  assert.equal(driveFiles.get(workspace.googleDriveFolderId!)!.name, "Renamed Workspace");

  const delWsRes = await fetch(`${baseUrl}/api/workspaces/${workspace.id}`, { method: "DELETE" });
  assert.equal(delWsRes.status, 200);
  assert.equal(workspaces.has(workspace.id), false);
  assert.equal(driveFiles.get(workspace.googleDriveFolderId!)!.trashed, undefined, "Drive folder must be preserved on workspace delete");
});
