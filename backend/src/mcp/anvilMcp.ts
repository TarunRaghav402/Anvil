import crypto from "crypto";
import type { IncomingMessage } from "http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { Router, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import { APP_NAME, APP_VERSION } from "../../../appConfig.js";
import { env } from "../config/env.js";
import {
  extractBearerToken,
  verifyVerifiedRegisteredUser,
  type AuthContext,
} from "../middleware/auth.js";
import {
  db,
  type DbProject,
  type DbSession,
  type DbSessionMember,
  type DbUser,
} from "../services/db.js";

export interface McpProjectSummary {
  id: string;
  name: string;
  isOwner: boolean;
  membership: "owner" | "permanent_member" | "session_guest";
  defaultBranch: string;
  entryFile: string;
  githubOriginUrl: string | null;
  googleDriveFolderId: string | null;
  updatedAt: string;
  owner: { id: string; username: string } | null;
  activeSession: {
    id: string;
    sessionCode: string;
    status: "active" | "ended";
    isPersistent: boolean;
    createdAt: string;
  } | null;
}

export interface AnvilMcpDependencies {
  verifyFirebaseTokenUser: (token: string) => Promise<{ auth: AuthContext; user: DbUser }>;
  getUserById: (id: string) => Promise<DbUser | null>;
  getUserByEmail: (email: string) => Promise<DbUser | null>;
  listProjectsForUser: (userId: string) => Promise<Array<DbProject & { permanent: boolean }>>;
  getActiveSessionForProject: (projectId: string) => Promise<DbSession | null>;
  listSessionMembers: (sessionId: string) => Promise<DbSessionMember[]>;
  staticTokenConfig?: {
    token?: string;
    userEmail?: string;
    userId?: string;
  };
  maxSessions?: number;
  sessionIdleTtlMs?: number;
}

interface ManagedMcpSession {
  sessionId: string;
  userId: string;
  server: McpServer;
  transport: StreamableHTTPServerTransport;
  lastUsedAt: number;
}

class McpAuthError extends Error {
  statusCode: number;
  constructor(message: string, statusCode: number) {
    super(message);
    this.statusCode = statusCode;
  }
}

const DEFAULT_MAX_SESSIONS = 100;
const DEFAULT_SESSION_IDLE_TTL_MS = 30 * 60 * 1000;

function timingSafeTokenMatch(presented: string, expected: string): boolean {
  const a = crypto.createHash("sha256").update(presented, "utf8").digest();
  const b = crypto.createHash("sha256").update(expected, "utf8").digest();
  return crypto.timingSafeEqual(a, b);
}

function sendJsonRpcError(
  res: Response,
  status: number,
  code: number,
  message: string,
  extraHeaders?: Record<string, string>
): void {
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) {
      res.setHeader(k, v);
    }
  }
  res.status(status).json({
    jsonrpc: "2.0",
    error: { code, message },
    id: null,
  });
}

function getDefaultDependencies(): AnvilMcpDependencies {
  return {
    verifyFirebaseTokenUser: verifyVerifiedRegisteredUser,
    getUserById: (id) => db.getUserById(id),
    getUserByEmail: (email) => db.getUserByEmail(email),
    listProjectsForUser: (userId) => db.listProjectsForUser(userId),
    getActiveSessionForProject: (projectId) => db.getActiveSessionForProject(projectId),
    listSessionMembers: (sessionId) => db.listSessionMembers(sessionId),
    staticTokenConfig: {
      token: env.ANVIL_MCP_TOKEN,
      userEmail: env.ANVIL_MCP_USER_EMAIL,
      userId: env.ANVIL_MCP_USER_ID,
    },
  };
}

/**
 * Resolves the authenticated, verified, and registered Anvil user from a Bearer token.
 */
async function authenticateMcpRequest(
  req: Request,
  deps: AnvilMcpDependencies
): Promise<DbUser> {
  const token = extractBearerToken(req.headers.authorization);
  if (!token) {
    throw new McpAuthError("Missing Authorization Bearer token.", 401);
  }

  const staticCfg = deps.staticTokenConfig;
  if (staticCfg?.token && staticCfg.token.length >= 24 && timingSafeTokenMatch(token, staticCfg.token)) {
    const user = staticCfg.userId
      ? await deps.getUserById(staticCfg.userId)
      : staticCfg.userEmail
      ? await deps.getUserByEmail(staticCfg.userEmail)
      : null;

    if (!user) {
      throw new McpAuthError("Configured MCP user profile not found.", 403);
    }
    return user;
  }

  try {
    const { user } = await deps.verifyFirebaseTokenUser(token);
    return user;
  } catch (err: unknown) {
    const rawStatus =
      typeof err === "object" && err !== null && "statusCode" in err
        ? Number((err as { statusCode?: number }).statusCode)
        : 401;
    const status = rawStatus === 403 ? 403 : 401;
    const message =
      status === 403
        ? err instanceof Error
          ? err.message
          : "Forbidden."
        : "Invalid or expired authentication token.";
    throw new McpAuthError(message, status);
  }
}

/**
 * Lists and filters projects accessible to `user`, enforcing permanent/active-session membership.
 */
export async function listAuthorizedUserProjects(
  user: DbUser,
  deps: Pick<
    AnvilMcpDependencies,
    "listProjectsForUser" | "getActiveSessionForProject" | "listSessionMembers"
  >
): Promise<McpProjectSummary[]> {
  const memberships = await deps.listProjectsForUser(user.id);
  const resolved = await Promise.all(
    memberships.map(async (project): Promise<McpProjectSummary | null> => {
      const isOwner = project.ownerId === user.id;
      const activeSession = await deps.getActiveSessionForProject(project.id);

      if (!isOwner && !project.permanent) {
        if (!activeSession || activeSession.status !== "active") {
          return null;
        }
        const sessionMembers = await deps.listSessionMembers(activeSession.id);
        if (!sessionMembers.some((sm) => sm.userId === user.id)) {
          return null;
        }
      }

      return {
        id: project.id,
        name: project.name,
        isOwner,
        membership: isOwner ? "owner" : project.permanent ? "permanent_member" : "session_guest",
        defaultBranch: project.defaultBranch,
        entryFile: project.entryFile,
        githubOriginUrl: project.githubOriginUrl ?? null,
        googleDriveFolderId: project.googleDriveFolderId ?? null,
        updatedAt: project.updatedAt,
        owner: project.owner
          ? { id: project.owner.id, username: project.owner.username }
          : null,
        activeSession: activeSession
          ? {
              id: activeSession.id,
              sessionCode: activeSession.sessionCode,
              status: activeSession.status,
              isPersistent: activeSession.isPersistent,
              createdAt: activeSession.createdAt,
            }
          : null,
      };
    })
  );

  return resolved
    .filter((entry): entry is McpProjectSummary => entry !== null)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/**
 * Creates a per-session Anvil MCP server scoped strictly to `authenticatedUser`.
 */
export function createAnvilMcpServer(
  authenticatedUser: DbUser,
  deps: Pick<
    AnvilMcpDependencies,
    "listProjectsForUser" | "getActiveSessionForProject" | "listSessionMembers"
  >
): McpServer {
  const server = new McpServer(
    {
      name: `${APP_NAME.toLowerCase()}-mcp`,
      version: APP_VERSION,
    },
    {
      capabilities: {
        tools: {},
      },
    }
  );

  server.registerTool(
    "anvil_list_projects",
    {
      title: "List Anvil Projects",
      description:
        "Retrieve cloud projects owned by or shared with the authenticated Anvil user.",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      const projects = await listAuthorizedUserProjects(authenticatedUser, deps);
      const result = {
        user: {
          id: authenticatedUser.id,
          username: authenticatedUser.username,
          planTier: authenticatedUser.planTier,
        },
        count: projects.length,
        projects,
      };

      return {
        content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
        structuredContent: result,
      };
    }
  );

  return server;
}

export interface AnvilMcpRouter extends Router {
  closeAllSessions: () => Promise<void>;
}

/**
 * Express router serving Anvil's Streamable HTTP MCP transport on `/mcp`.
 */
export function createMcpRouter(overrides?: Partial<AnvilMcpDependencies>): AnvilMcpRouter {
  const deps: AnvilMcpDependencies = {
    ...getDefaultDependencies(),
    ...overrides,
  };
  const maxSessions = deps.maxSessions ?? DEFAULT_MAX_SESSIONS;
  const idleTtlMs = deps.sessionIdleTtlMs ?? DEFAULT_SESSION_IDLE_TTL_MS;

  const router = Router();
  const sessions = new Map<string, ManagedMcpSession>();

  const mcpLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => {
      sendJsonRpcError(res, 429, -32000, "Too many MCP requests. Please slow down.");
    },
  });

  const reaperTimer = setInterval(() => {
    const now = Date.now();
    for (const [id, session] of sessions.entries()) {
      if (now - session.lastUsedAt > idleTtlMs) {
        sessions.delete(id);
        void session.transport.close().catch(() => undefined);
      }
    }
  }, Math.min(60_000, Math.max(5_000, Math.floor(idleTtlMs / 2))));
  reaperTimer.unref();

  const evictIfAtCapacity = async (): Promise<boolean> => {
    if (sessions.size < maxSessions) return true;
    const now = Date.now();
    for (const [id, session] of sessions.entries()) {
      if (now - session.lastUsedAt > idleTtlMs) {
        sessions.delete(id);
        await session.transport.close().catch(() => undefined);
      }
    }
    return sessions.size < maxSessions;
  };

  const handleMcpHttp = async (req: Request, res: Response): Promise<void> => {
    let user: DbUser;
    try {
      user = await authenticateMcpRequest(req, deps);
    } catch (err) {
      if (err instanceof McpAuthError) {
        const headers =
          err.statusCode === 401 ? { "WWW-Authenticate": 'Bearer realm="Anvil MCP"' } : undefined;
        sendJsonRpcError(res, err.statusCode, -32000, err.message, headers);
        return;
      }
      throw err;
    }

    const sessionIdHeader = req.get("mcp-session-id")?.trim();
    const rawIncoming = req as unknown as IncomingMessage;

    if (sessionIdHeader) {
      const existing = sessions.get(sessionIdHeader);
      if (!existing) {
        sendJsonRpcError(res, 404, -32001, "MCP session not found.");
        return;
      }
      if (existing.userId !== user.id) {
        sendJsonRpcError(res, 403, -32000, "Forbidden: MCP session belongs to another user.");
        return;
      }

      existing.lastUsedAt = Date.now();
      await existing.transport.handleRequest(
        rawIncoming,
        res,
        req.method === "POST" ? req.body : undefined
      );
      return;
    }

    if (req.method !== "POST" || !isInitializeRequest(req.body)) {
      sendJsonRpcError(res, 400, -32000, "Bad Request: No valid Mcp-Session-Id provided.");
      return;
    }

    if (!(await evictIfAtCapacity())) {
      sendJsonRpcError(res, 503, -32000, "MCP server session capacity reached.");
      return;
    }

    const server = createAnvilMcpServer(user, deps);
    let managed: ManagedMcpSession | null = null;

    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => crypto.randomUUID(),
      onsessioninitialized: (sid) => {
        managed = {
          sessionId: sid,
          userId: user.id,
          server,
          transport,
          lastUsedAt: Date.now(),
        };
        sessions.set(sid, managed);
      },
      onsessionclosed: (sid) => {
        sessions.delete(sid);
      },
    });

    transport.onclose = () => {
      if (transport.sessionId) {
        sessions.delete(transport.sessionId);
      }
      void server.close().catch(() => undefined);
    };

    try {
      await server.connect(transport);
      await transport.handleRequest(rawIncoming, res, req.body);
    } catch (err) {
      if (managed) {
        sessions.delete((managed as ManagedMcpSession).sessionId);
      }
      await transport.close().catch(() => undefined);
      await server.close().catch(() => undefined);
      throw err;
    }
  };

  router.use(mcpLimiter);

  for (const method of ["post", "get", "delete"] as const) {
    router[method]("/", (req, res, next) => {
      void handleMcpHttp(req, res).catch((err) => {
        if (!res.headersSent) {
          next(err);
        }
      });
    });
  }

  router.all("/", (_req, res) => {
    res.setHeader("Allow", "GET, POST, DELETE");
    sendJsonRpcError(res, 405, -32000, "Method not allowed.");
  });

  const closeAllSessions = async (): Promise<void> => {
    clearInterval(reaperTimer);
    const active = Array.from(sessions.values());
    sessions.clear();
    await Promise.all(
      active.map(async (s) => {
        await s.transport.close().catch(() => undefined);
        await s.server.close().catch(() => undefined);
      })
    );
  };

  return Object.assign(router, { closeAllSessions });
}
