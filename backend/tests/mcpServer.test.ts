import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import test from "node:test";
import express from "express";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createMcpRouter, type AnvilMcpDependencies } from "../src/mcp/anvilMcp.js";
import type { DbProject, DbSession, DbSessionMember, DbUser } from "../src/services/db.js";

const ALICE: DbUser = {
  id: "user-alice",
  username: "alice",
  usernameLower: "alice",
  email: "alice@example.com",
  planTier: "pro",
  createdAt: "2026-01-01T00:00:00.000Z",
};

const BOB: DbUser = {
  id: "user-bob",
  username: "bob",
  usernameLower: "bob",
  email: "bob@example.com",
  planTier: "free",
  createdAt: "2026-01-02T00:00:00.000Z",
};

const PROJECT_ALICE_OWNED: DbProject & { permanent: boolean } = {
  id: "11111111-1111-4111-8111-111111111111",
  ownerId: ALICE.id,
  name: "Space Dodge",
  githubOriginUrl: "https://github.com/acme/space-dodge.git",
  googleDriveFolderId: null,
  defaultBranch: "main",
  entryFile: "index.html",
  updatedAt: "2026-11-28T10:00:00.000Z",
  owner: { id: ALICE.id, username: ALICE.username },
  permanent: true,
};

const PROJECT_SHARED_PERM: DbProject & { permanent: boolean } = {
  id: "22222222-2222-4222-8222-222222222222",
  ownerId: BOB.id,
  name: "Shared Engine",
  githubOriginUrl: null,
  googleDriveFolderId: null,
  defaultBranch: "dev",
  entryFile: "main.ts",
  updatedAt: "2026-11-28T11:00:00.000Z",
  owner: { id: BOB.id, username: BOB.username },
  permanent: true,
};

const PROJECT_ACTIVE_GUEST: DbProject & { permanent: boolean } = {
  id: "33333333-3333-4333-8333-333333333333",
  ownerId: BOB.id,
  name: "Live Collab Room",
  githubOriginUrl: null,
  googleDriveFolderId: null,
  defaultBranch: "main",
  entryFile: "index.html",
  updatedAt: "2026-11-28T09:00:00.000Z",
  owner: { id: BOB.id, username: BOB.username },
  permanent: false,
};

const PROJECT_STALE_GUEST: DbProject & { permanent: boolean } = {
  id: "44444444-4444-4444-8444-444444444444",
  ownerId: BOB.id,
  name: "Ended Session Project",
  githubOriginUrl: null,
  googleDriveFolderId: null,
  defaultBranch: "main",
  entryFile: "index.html",
  updatedAt: "2026-11-28T12:00:00.000Z",
  owner: { id: BOB.id, username: BOB.username },
  permanent: false,
};

const PROJECT_BOB_PRIVATE: DbProject & { permanent: boolean } = {
  id: "55555555-5555-4555-8555-555555555555",
  ownerId: BOB.id,
  name: "Bob Secret Game",
  githubOriginUrl: null,
  googleDriveFolderId: null,
  defaultBranch: "main",
  entryFile: "main.py",
  updatedAt: "2026-11-28T13:00:00.000Z",
  owner: { id: BOB.id, username: BOB.username },
  permanent: true,
};

const ACTIVE_SESSION_GUEST: DbSession = {
  id: "aaaaaaa1-1111-4111-8111-111111111111",
  projectId: PROJECT_ACTIVE_GUEST.id,
  hostId: BOB.id,
  sessionCode: "K7M9P2",
  status: "active",
  isPersistent: false,
  createdAt: "2026-11-28T08:50:00.000Z",
  endedAt: null,
};

async function startTestMcpServer(staticToken?: string) {
  const deps: Partial<AnvilMcpDependencies> = {
    verifyFirebaseTokenUser: async (token) => {
      if (token === "firebase-alice-token") {
        return {
          auth: { uid: ALICE.id, email: ALICE.email, emailVerified: true },
          user: ALICE,
        };
      }
      if (token === "firebase-bob-token") {
        return {
          auth: { uid: BOB.id, email: BOB.email, emailVerified: true },
          user: BOB,
        };
      }
      if (token === "unverified-token") {
        throw Object.assign(new Error("Email verification required."), { statusCode: 403 });
      }
      throw Object.assign(new Error("Invalid token"), { statusCode: 401 });
    },
    getUserById: async (id) => {
      if (id === ALICE.id) return ALICE;
      if (id === BOB.id) return BOB;
      return null;
    },
    getUserByEmail: async (email) => {
      if (email === ALICE.email) return ALICE;
      if (email === BOB.email) return BOB;
      return null;
    },
    listProjectsForUser: async (userId) => {
      if (userId === ALICE.id) {
        return [
          PROJECT_ALICE_OWNED,
          PROJECT_SHARED_PERM,
          PROJECT_ACTIVE_GUEST,
          PROJECT_STALE_GUEST,
        ];
      }
      if (userId === BOB.id) {
        return [
          { ...PROJECT_SHARED_PERM, permanent: true },
          { ...PROJECT_ACTIVE_GUEST, permanent: true },
          PROJECT_BOB_PRIVATE,
        ];
      }
      return [];
    },
    getActiveSessionForProject: async (projectId) => {
      if (projectId === PROJECT_ACTIVE_GUEST.id) return ACTIVE_SESSION_GUEST;
      return null;
    },
    listSessionMembers: async (sessionId): Promise<DbSessionMember[]> => {
      if (sessionId === ACTIVE_SESSION_GUEST.id) {
        return [
          { sessionId, userId: BOB.id, role: "coder", joinedAt: "2026-11-28T08:50:00.000Z" },
          { sessionId, userId: ALICE.id, role: "tester", joinedAt: "2026-11-28T08:51:00.000Z" },
        ];
      }
      return [];
    },
    staticTokenConfig: staticToken
      ? { token: staticToken, userEmail: ALICE.email }
      : undefined,
  };

  const app = express();
  app.use(express.json({ limit: "2mb" }));
  const mcpRouter = createMcpRouter(deps);
  app.use("/mcp", mcpRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert(address && typeof address !== "string");

  const baseUrl = `http://127.0.0.1:${address.port}/mcp`;
  return {
    baseUrl,
    close: async () => {
      await mcpRouter.closeAllSessions();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

test("MCP /mcp endpoint enforces authentication on all requests", async () => {
  const srv = await startTestMcpServer();
  try {
    const noAuthRes = await fetch(srv.baseUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
    });
    assert.equal(noAuthRes.status, 401);
    assert.ok(noAuthRes.headers.get("www-authenticate"));

    const badTokenRes = await fetch(srv.baseUrl, {
      method: "POST",
      headers: {
        Authorization: "Bearer bogus-token",
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
    });
    assert.equal(badTokenRes.status, 401);

    const unverifiedRes = await fetch(srv.baseUrl, {
      method: "POST",
      headers: {
        Authorization: "Bearer unverified-token",
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
    });
    assert.equal(unverifiedRes.status, 403);
  } finally {
    await srv.close();
  }
});

test("MCP /mcp serves anvil_list_projects with Streamable HTTP and isolates users & sessions", async () => {
  const staticToken = crypto.randomBytes(24).toString("hex");
  const srv = await startTestMcpServer(staticToken);

  const aliceTransport = new StreamableHTTPClientTransport(new URL(srv.baseUrl), {
    requestInit: {
      headers: { Authorization: "Bearer firebase-alice-token" },
    },
  });
  const aliceClient = new Client({ name: "test-alice-client", version: "1.0.0" });

  const bobTransport = new StreamableHTTPClientTransport(new URL(srv.baseUrl), {
    requestInit: {
      headers: { Authorization: "Bearer firebase-bob-token" },
    },
  });
  const bobClient = new Client({ name: "test-bob-client", version: "1.0.0" });

  const staticTransport = new StreamableHTTPClientTransport(new URL(srv.baseUrl), {
    requestInit: {
      headers: { Authorization: `Bearer ${staticToken}` },
    },
  });
  const staticClient = new Client({ name: "test-static-client", version: "1.0.0" });

  try {
    await aliceClient.connect(aliceTransport);
    const { tools } = await aliceClient.listTools();
    assert.deepEqual(
      tools.map((t) => t.name),
      ["anvil_list_projects"]
    );

    const aliceResult = await aliceClient.callTool({
      name: "anvil_list_projects",
      arguments: {},
    });
    const structured = aliceResult.structuredContent as {
      user: { id: string; username: string };
      count: number;
      projects: Array<{ id: string; name: string; membership: string; isOwner: boolean }>;
    };
    assert.equal(structured.user.id, ALICE.id);
    assert.equal(structured.count, 3);
    // Ordered most recently updated first; excludes stale ended session project and Bob's private project
    assert.deepEqual(
      structured.projects.map((p) => p.name),
      ["Shared Engine", "Space Dodge", "Live Collab Room"]
    );
    assert.equal(structured.projects[0]?.membership, "permanent_member");
    assert.equal(structured.projects[1]?.isOwner, true);
    assert.equal(structured.projects[2]?.membership, "session_guest");

    // Verify Bob sees only Bob's projects
    await bobClient.connect(bobTransport);
    const bobResult = await bobClient.callTool({
      name: "anvil_list_projects",
      arguments: {},
    });
    const bobStructured = bobResult.structuredContent as {
      user: { id: string };
      projects: Array<{ name: string }>;
    };
    assert.equal(bobStructured.user.id, BOB.id);
    assert.equal(
      bobStructured.projects.some((p) => p.name === "Bob Secret Game"),
      true
    );
    assert.equal(
      bobStructured.projects.some((p) => p.name === "Space Dodge"),
      false
    );

    // Cross-user session hijack attempt must be rejected with 403
    assert.ok(aliceTransport.sessionId);
    const hijackRes = await fetch(srv.baseUrl, {
      method: "POST",
      headers: {
        Authorization: "Bearer firebase-bob-token",
        "Mcp-Session-Id": aliceTransport.sessionId,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 99, method: "tools/list", params: {} }),
    });
    assert.equal(hijackRes.status, 403);

    // Unknown session ID must return 404; missing session ID on non-initialize returns 400
    const unknownSessionRes = await fetch(srv.baseUrl, {
      method: "POST",
      headers: {
        Authorization: "Bearer firebase-alice-token",
        "Mcp-Session-Id": "non-existent-session",
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 100, method: "tools/list", params: {} }),
    });
    assert.equal(unknownSessionRes.status, 404);

    const missingSessionRes = await fetch(srv.baseUrl, {
      method: "POST",
      headers: {
        Authorization: "Bearer firebase-alice-token",
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 101, method: "tools/list", params: {} }),
    });
    assert.equal(missingSessionRes.status, 400);

    // Static token authenticates Alice cleanly
    await staticClient.connect(staticTransport);
    const staticRes = await staticClient.callTool({
      name: "anvil_list_projects",
      arguments: {},
    });
    assert.equal(
      (staticRes.structuredContent as { user: { id: string } }).user.id,
      ALICE.id
    );
  } finally {
    await Promise.all([
      aliceClient.close().catch(() => undefined),
      bobClient.close().catch(() => undefined),
      staticClient.close().catch(() => undefined),
    ]);
    await srv.close();
  }
});
