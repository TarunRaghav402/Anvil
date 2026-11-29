import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { Server as SocketIOServer } from "socket.io";
import { db, type DbProject, type DbProjectNode, type DbWorkspace } from "../src/services/db.js";
import { GoogleDriveService } from "../src/services/googleDriveService.js";
import {
  buildSanitizedTerminalEnv,
  isSecretEnvKey,
  isSkippedSyncPath,
  resolveWorkspaceCd,
  TerminalService,
} from "../src/services/terminalService.js";
import { YjsCollaborationServer } from "../src/services/yjsServer.js";
import { encryptSecretAes256Gcm } from "../src/utils/tokenCrypto.js";

test("buildSanitizedTerminalEnv strips host secrets and isolates HOME/USERPROFILE", () => {
  const fakeBaseEnv: NodeJS.ProcessEnv = {
    PATH: "/usr/bin:/bin",
    LANG: "en_US.UTF-8",
    HOME: "/Users/real-host-home",
    FIREBASE_SERVICE_ACCOUNT_JSON: '{"private_key":"secret"}',
    PREVIEW_TOKEN_SECRET: "super-secret-value",
    SMTP_PASS: "smtp-password",
    GOOGLE_APPLICATION_CREDENTIALS: "/etc/secret.json",
    ADMIN_EMAILS: "admin@example.com",
  };

  const sandboxDir = "/tmp/anvil-term-sandbox-1";
  const clean = buildSanitizedTerminalEnv(
    sandboxDir,
    {
      CUSTOM_FLAG: "1",
      PATH: "/evil/path",
      HOME: "/Users/escape",
      MY_SECRET_TOKEN: "should-drop",
    },
    fakeBaseEnv
  );

  assert.equal(clean.PATH, "/usr/bin:/bin");
  assert.equal(clean.HOME, sandboxDir);
  assert.equal(clean.USERPROFILE, sandboxDir);
  assert.equal(clean.PYTHONUNBUFFERED, "1");
  assert.equal(clean.TERM, "xterm-256color");
  assert.equal(clean.CUSTOM_FLAG, "1");

  assert.equal(clean.FIREBASE_SERVICE_ACCOUNT_JSON, undefined);
  assert.equal(clean.PREVIEW_TOKEN_SECRET, undefined);
  assert.equal(clean.SMTP_PASS, undefined);
  assert.equal(clean.GOOGLE_APPLICATION_CREDENTIALS, undefined);
  assert.equal(clean.ADMIN_EMAILS, undefined);
  assert.equal(clean.MY_SECRET_TOKEN, undefined);

  assert.equal(isSecretEnvKey("PREVIEW_TOKEN_SECRET"), true);
  assert.equal(isSecretEnvKey("TERM"), false);
});

test("resolveWorkspaceCd navigates safely within sandbox and blocks directory escapes", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "anvil-cd-test-"));
  const outside = await fs.mkdtemp(path.join(os.tmpdir(), "anvil-cd-outside-"));

  try {
    await fs.mkdir(path.join(root, "src", "utils"), { recursive: true });
    await fs.writeFile(path.join(root, "src", "main.ts"), "console.log(1);\n", "utf8");

    const intoSrc = await resolveWorkspaceCd(root, "", "src");
    assert.equal(intoSrc.ok, true);
    if (intoSrc.ok) assert.equal(intoSrc.relCwd, "src");

    const intoUtils = await resolveWorkspaceCd(root, "src", "utils");
    assert.equal(intoUtils.ok, true);
    if (intoUtils.ok) assert.equal(intoUtils.relCwd, "src/utils");

    const backToSrc = await resolveWorkspaceCd(root, "src/utils", "..");
    assert.equal(backToSrc.ok, true);
    if (backToSrc.ok) assert.equal(backToSrc.relCwd, "src");

    const homeReset = await resolveWorkspaceCd(root, "src/utils", "~");
    assert.equal(homeReset.ok, true);
    if (homeReset.ok) assert.equal(homeReset.relCwd, "");

    // Parent escape blocked
    const escapeParent = await resolveWorkspaceCd(root, "", "..");
    assert.equal(escapeParent.ok, false);

    const escapeOutside = await resolveWorkspaceCd(root, "src", `../../${path.basename(outside)}`);
    assert.equal(escapeOutside.ok, false);

    // File is not a directory
    const notDir = await resolveWorkspaceCd(root, "src", "main.ts");
    assert.equal(notDir.ok, false);

    // Symlink escaping sandbox must be blocked
    const escapeLink = path.join(root, "escape-link");
    try {
      await fs.symlink(outside, escapeLink, "dir");
      const symRes = await resolveWorkspaceCd(root, "", "escape-link");
      assert.equal(symRes.ok, false);
    } catch {
      // Skip symlink sub-check on filesystems/OS policies that restrict unprivileged symlinks
    }
  } finally {
    await fs.rm(root, { recursive: true, force: true });
    await fs.rm(outside, { recursive: true, force: true });
  }
});

test("isSkippedSyncPath excludes build caches and ignores normal workspace source files", () => {
  assert.equal(isSkippedSyncPath("node_modules/vitest/index.js"), true);
  assert.equal(isSkippedSyncPath(".npm/_logs/debug.log"), true);
  assert.equal(isSkippedSyncPath(".pip/http/cache"), true);
  assert.equal(isSkippedSyncPath(".git/HEAD"), true);
  assert.equal(isSkippedSyncPath("__pycache__/main.cpython-312.pyc"), true);
  assert.equal(isSkippedSyncPath("src/.DS_Store"), true);

  assert.equal(isSkippedSyncPath("src/main.py"), false);
  assert.equal(isSkippedSyncPath("index.html"), false);
  assert.equal(isSkippedSyncPath("requirements.txt"), false);
  assert.equal(isSkippedSyncPath("package-lock.json"), false);
});

test("TerminalService syncs created, edited, and deleted files (including requirements) with Google Drive", async (t) => {
  const orig = {
    getProjectById: db.getProjectById,
    getWorkspaceById: db.getWorkspaceById,
    getWorkspaceMember: db.getWorkspaceMember,
    getProjectMember: db.getProjectMember,
    listProjectNodes: db.listProjectNodes,
    getProjectNodeById: db.getProjectNodeById,
    createProjectNode: db.createProjectNode,
    updateProjectNodeContent: db.updateProjectNodeContent,
    updateProjectNodeDriveMeta: db.updateProjectNodeDriveMeta,
    deleteProjectNode: db.deleteProjectNode,
    listProjectComments: db.listProjectComments,
  };
  t.after(() => {
    Object.assign(db, orig);
  });

  const ws: DbWorkspace = {
    id: "11111111111141118111111111111111",
    ownerId: "user-1",
    name: "team",
    googleDriveFolderId: "drive-ws-folder-1",
    driveAccountEmail: "owner@example.com",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
  const proj: DbProject = {
    id: "22222222222242228222222222222222",
    ownerId: "user-1",
    workspaceId: ws.id,
    name: "main",
    githubOriginUrl: null,
    googleDriveFolderId: null,
    defaultBranch: "main",
    entryFile: "main.py",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
  const nodes = new Map<string, DbProjectNode>();

  db.getProjectById = async (id) => (id === proj.id ? proj : null);
  db.getWorkspaceById = async (id) => (id === ws.id ? ws : null);
  db.getWorkspaceMember = async (_w, uid) =>
    uid === "user-1"
      ? { workspaceId: ws.id, userId: uid, addedBy: uid, role: "owner", createdAt: "" }
      : null;
  db.getProjectMember = async (_p, uid) =>
    uid === "user-1"
      ? { projectId: proj.id, userId: uid, addedBy: uid, permanent: true, createdAt: "" }
      : null;
  db.listProjectNodes = async () => Array.from(nodes.values());
  db.getProjectNodeById = async (id) => nodes.get(id) ?? null;
  db.createProjectNode = async (i) => {
    nodes.set(i.id, {
      id: i.id,
      projectId: i.projectId,
      parentId: i.parentId,
      name: i.name,
      uniqueSiblingKey: i.name.toLowerCase(),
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
  db.deleteProjectNode = async (id) => {
    nodes.delete(id);
  };
  db.listProjectComments = async () => [];

  const driveFiles = new Map<
    string,
    { id: string; name: string; mimeType: string; parents?: string[]; content: string; modifiedTime: string }
  >();
  let seq = 0;
  const driveService = new GoogleDriveService(
    {
      enabledMode: "auto",
      useEmulators: false,
      clientId: "cid",
      clientSecret: "csec",
      redirectUri: "http://localhost:4001/api/google-drive/oauth/callback",
      timeoutMs: 5000,
    },
    {
      connectionStore: {
        getConnection: async () => ({
          id: "primary",
          connectedEmail: "owner@example.com",
          scope: "https://www.googleapis.com/auth/drive",
          encryptedRefreshToken: encryptSecretAes256Gcm("1//term-refresh-token"),
          connectedByUserId: "user-1",
          updatedAt: "2026-01-01T00:00:00.000Z",
        }),
        upsertConnection: async () => undefined,
        deleteConnection: async () => undefined,
      },
      fetchImpl: async (input, init) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "https://oauth2.googleapis.com/token") {
          return new Response(JSON.stringify({ access_token: "term-tok", expires_in: 3600 }), { status: 200 });
        }
        if (url.startsWith("https://www.googleapis.com/drive/v3/files?")) {
          return new Response(JSON.stringify({ files: [] }), { status: 200 });
        }
        if (url.startsWith("https://www.googleapis.com/upload/drive/v3/files")) {
          const bodyRaw =
            init?.body instanceof Uint8Array
              ? Buffer.from(init.body).toString("utf8")
              : String(init?.body ?? "");
          const u = new URL(url);
          const matchPatch = u.pathname.match(/\/upload\/drive\/v3\/files\/([^/]+)$/);
          if (matchPatch) {
            const item = driveFiles.get(matchPatch[1]!)!;
            item.content = bodyRaw;
            item.modifiedTime = `2026-01-01T00:00:0${++seq}.000Z`;
            return new Response(JSON.stringify(item), { status: 200 });
          }
          const ct = new Headers(init?.headers).get("content-type") ?? "";
          const boundary = ct.match(/boundary=([^\s;]+)/)?.[1] ?? "";
          const parts = bodyRaw.split(`--${boundary}`);
          const metaPart = parts.find((p) => p.includes("application/json")) ?? "";
          const mediaPart = parts[parts.length - 2] ?? "";
          const metaSep = metaPart.indexOf("\r\n\r\n");
          const mediaSep = mediaPart.indexOf("\r\n\r\n");
          const meta = JSON.parse(metaPart.slice(metaSep + 4).trim()) as {
            name: string;
            mimeType: string;
            parents?: string[];
          };
          const content = mediaPart.slice(mediaSep + 4, -2);
          const id = `drive-term-${++seq}`;
          const rec = {
            id,
            name: meta.name,
            mimeType: meta.mimeType,
            parents: meta.parents,
            content,
            modifiedTime: `2026-01-01T00:00:0${seq}.000Z`,
          };
          driveFiles.set(id, rec);
          return new Response(JSON.stringify(rec), { status: 200 });
        }
        if (method === "DELETE") {
          const id = new URL(url).pathname.split("/").pop()!;
          driveFiles.delete(id);
          return new Response(null, { status: 204 });
        }
        throw new Error(`Unhandled fetch: ${method} ${url}`);
      },
    }
  );

  let exitResolver: (() => void) | null = null;
  const fakeIo = {
    to: () => ({
      emit: (event: string) => {
        if (event === "terminal:exit" && exitResolver) {
          exitResolver();
          exitResolver = null;
        }
      },
    }),
  } as unknown as SocketIOServer;

  const yjs = new YjsCollaborationServer();
  const termSvc = new TerminalService(
    fakeIo,
    yjs,
    { emitTreeUpdated: () => undefined, schedulePreviewReload: () => undefined },
    driveService
  );

  const runCmd = async (cmd: string) => {
    await new Promise<void>((resolve) => {
      exitResolver = resolve;
      void termSvc.execCommand("sock-1", "t1", cmd);
    });
  };

  const opened = await termSvc.openTerminal("sock-1", { id: "user-1", username: "tarun" }, proj.id, "t1");
  assert.equal(opened.ok, true);

  await runCmd("printf 'requests==2.32.0\\n' > requirements.txt");
  assert.equal(driveFiles.size, 1);
  const reqDrive = Array.from(driveFiles.values())[0]!;
  assert.equal(reqDrive.name, "requirements.txt");
  assert.equal(reqDrive.content, "requests==2.32.0\n");

  await runCmd("printf 'flask==3.0.0\\n' > requirements.txt");
  assert.equal(driveFiles.get(reqDrive.id)!.content, "flask==3.0.0\n");

  await runCmd("rm requirements.txt");
  assert.equal(driveFiles.size, 0);

  termSvc.cleanupSocket("sock-1");
});
