import crypto from "node:crypto";
import { env } from "../config/env.js";
import { decryptSecretAes256Gcm, encryptSecretAes256Gcm } from "../utils/tokenCrypto.js";
import { db, type DbGoogleDriveConnection } from "./db.js";

const DRIVE_FOLDER_MIME_TYPE = "application/vnd.google-apps.folder";
const DRIVE_FILES_API_URL = "https://www.googleapis.com/drive/v3/files";
const DRIVE_UPLOAD_API_URL = "https://www.googleapis.com/upload/drive/v3/files";
const DRIVE_ABOUT_API_URL =
  "https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName)";
const GOOGLE_OAUTH_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_DRIVE_SCOPE = "https://www.googleapis.com/auth/drive";
const TOKEN_EXPIRY_SAFETY_BUFFER_MS = 60_000;
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

export class GoogleDriveError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 502) {
    super(message);
    this.name = "GoogleDriveError";
    this.statusCode = statusCode;
  }
}

export interface GoogleDriveConfig {
  enabledMode: "auto" | "true" | "false";
  useEmulators: boolean;
  clientId?: string;
  clientSecret?: string;
  redirectUri: string;
  envRefreshToken?: string;
  encryptionKeyRaw?: string;
  timeoutMs: number;
}

export interface CreateWorkspaceFolderResult {
  folderId: string | null;
  folderName: string;
  connectedEmail: string | null;
  skipped: boolean;
}

export interface DriveFileMetadata {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  headRevisionId?: string;
  size?: string;
  trashed?: boolean;
}

export interface DriveRevisionEntry {
  id: string;
  modifiedTime?: string;
  size?: string;
  lastModifyingUser?: {
    displayName?: string;
    emailAddress?: string;
  };
}

export interface GoogleDrivePublicStatus {
  enabled: boolean;
  configured: boolean;
  connected: boolean;
  connectedEmail: string | null;
  scope: string | null;
  updatedAt: string | null;
  redirectUri?: string;
}

export interface GoogleDriveServiceDependencies {
  fetchImpl?: typeof fetch;
  nowMs?: () => number;
  connectionStore?: {
    getConnection: () => Promise<DbGoogleDriveConnection | null>;
    upsertConnection: (input: {
      connectedEmail: string | null;
      scope: string;
      encryptedRefreshToken: string;
      connectedByUserId: string;
    }) => Promise<void>;
    deleteConnection: () => Promise<void>;
  };
}

interface PendingOAuthState {
  adminUserId: string;
  codeVerifier: string;
  redirectUri: string;
  expiresAtMs: number;
}

function sha256Hex(parts: Array<string | undefined>): string {
  return crypto
    .createHash("sha256")
    .update(parts.map((p) => p ?? "").join("\0"))
    .digest("hex");
}

function scrubDriveSecrets(text: string, secrets: Array<string | undefined>): string {
  let out = text;
  for (const s of secrets) {
    if (s && s.length >= 6) {
      out = out.split(s).join("[REDACTED]");
    }
  }
  return out;
}

function escapeDriveQueryValue(val: string): string {
  return val.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

/**
 * Central backend-only Google OAuth 2.0 + Google Drive client using ONE connected
 * personal Google Drive account across all Anvil workspaces.
 */
export class GoogleDriveService {
  private readonly getConfig: () => GoogleDriveConfig;
  private readonly fetchImpl: typeof fetch;
  private readonly nowMs: () => number;
  private readonly store: NonNullable<GoogleDriveServiceDependencies["connectionStore"]>;
  private readonly pendingStates = new Map<string, PendingOAuthState>();
  private tokenCache: { cacheKey: string; accessToken: string; expiresAtMs: number } | null = null;

  constructor(
    configOrGetter: GoogleDriveConfig | (() => GoogleDriveConfig),
    deps: GoogleDriveServiceDependencies = {}
  ) {
    this.getConfig = typeof configOrGetter === "function" ? configOrGetter : () => configOrGetter;
    this.fetchImpl = deps.fetchImpl ?? fetch;
    this.nowMs = deps.nowMs ?? (() => Date.now());
    this.store = deps.connectionStore ?? {
      getConnection: () => db.getGoogleDriveConnection("primary"),
      upsertConnection: (input) =>
        db.upsertGoogleDriveConnection({
          id: "primary",
          ...input,
        }),
      deleteConnection: () => db.deleteGoogleDriveConnection("primary"),
    };
  }

  private pruneExpiredStates(): void {
    const now = this.nowMs();
    for (const [k, v] of this.pendingStates.entries()) {
      if (v.expiresAtMs <= now) {
        this.pendingStates.delete(k);
      }
    }
  }

  private assertOAuthClientConfigured(cfg: GoogleDriveConfig): {
    clientId: string;
    clientSecret: string;
    redirectUri: string;
  } {
    if (cfg.enabledMode === "false") {
      throw new GoogleDriveError("Google Drive integration is disabled by server configuration.", 503);
    }
    if (!cfg.clientId || !cfg.clientSecret) {
      throw new GoogleDriveError(
        "Google OAuth credentials are missing in the backend .env file (GOOGLE_DRIVE_CLIENT_ID and GOOGLE_DRIVE_CLIENT_SECRET).",
        503
      );
    }
    return {
      clientId: cfg.clientId,
      clientSecret: cfg.clientSecret,
      redirectUri: cfg.redirectUri,
    };
  }

  /**
   * Builds a single-use Google OAuth 2.0 Authorization URL (with CSRF state and PKCE)
   * exclusively for an authenticated Anvil Master Admin.
   */
  createOAuthAuthorizeUrl(adminUserId: string): { authorizeUrl: string; redirectUri: string } {
    this.pruneExpiredStates();
    const cfg = this.getConfig();
    const { clientId, redirectUri } = this.assertOAuthClientConfigured(cfg);

    const state = crypto.randomBytes(32).toString("base64url");
    const codeVerifier = crypto.randomBytes(48).toString("base64url");
    const codeChallenge = crypto
      .createHash("sha256")
      .update(codeVerifier, "utf8")
      .digest("base64url");

    this.pendingStates.set(state, {
      adminUserId,
      codeVerifier,
      redirectUri,
      expiresAtMs: this.nowMs() + OAUTH_STATE_TTL_MS,
    });

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: GOOGLE_DRIVE_SCOPE,
      access_type: "offline",
      prompt: "consent",
      include_granted_scopes: "true",
      state,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
    });

    return {
      authorizeUrl: `${GOOGLE_OAUTH_AUTH_URL}?${params.toString()}`,
      redirectUri,
    };
  }

  /**
   * Exchanges a Google OAuth callback authorization code for tokens, verifies the connected
   * Google Drive account email, and stores the refresh token encrypted with AES-256-GCM.
   */
  async handleOAuthCallback(input: {
    code: string;
    state: string;
  }): Promise<{ connectedEmail: string | null; scope: string }> {
    this.pruneExpiredStates();
    const pending = this.pendingStates.get(input.state);
    this.pendingStates.delete(input.state);

    if (!pending || pending.expiresAtMs <= this.nowMs()) {
      throw new GoogleDriveError("Invalid or expired Google OAuth authorization state.", 400);
    }

    const cfg = this.getConfig();
    const { clientId, clientSecret } = this.assertOAuthClientConfigured(cfg);

    const formParams = new URLSearchParams({
      code: input.code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: pending.redirectUri,
      grant_type: "authorization_code",
      code_verifier: pending.codeVerifier,
    });

    const tokenRes = await this.fetchImpl(GOOGLE_OAUTH_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formParams.toString(),
      signal: AbortSignal.timeout(cfg.timeoutMs),
    });

    const tokenText = await tokenRes.text();
    let tokenJson: {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
      error?: string;
      error_description?: string;
    } = {};
    try {
      tokenJson = JSON.parse(tokenText);
    } catch {
      // handled below
    }

    if (!tokenRes.ok || !tokenJson.access_token) {
      const reason =
        tokenJson.error_description || tokenJson.error || `HTTP ${tokenRes.status}`;
      throw new GoogleDriveError(
        `Google OAuth token exchange failed (${tokenRes.status}): ${scrubDriveSecrets(reason, [
          clientSecret,
          input.code,
          pending.codeVerifier,
        ])}`,
        502
      );
    }

    let refreshToken = tokenJson.refresh_token?.trim();
    if (!refreshToken) {
      // Preserve previously saved encrypted refresh token if Google omitted it during repeat auth
      const existing = await this.store.getConnection().catch(() => null);
      if (existing?.encryptedRefreshToken) {
        try {
          refreshToken = decryptSecretAes256Gcm(existing.encryptedRefreshToken);
        } catch {
          refreshToken = undefined;
        }
      }
    }

    if (!refreshToken) {
      throw new GoogleDriveError(
        "Google did not issue a refresh token. Ensure access_type=offline & prompt=consent and retry connecting.",
        400
      );
    }

    const aboutRes = await this.fetchImpl(DRIVE_ABOUT_API_URL, {
      method: "GET",
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      signal: AbortSignal.timeout(cfg.timeoutMs),
    });

    if (!aboutRes.ok) {
      const aboutErrText = await aboutRes.text().catch(() => "");
      throw new GoogleDriveError(
        `Connected Google Drive verification failed (${aboutRes.status}): ${scrubDriveSecrets(
          aboutErrText,
          [tokenJson.access_token, refreshToken]
        )}`,
        502
      );
    }

    const aboutData = (await aboutRes.json().catch(() => ({}))) as {
      user?: { emailAddress?: string };
    };
    const connectedEmail = aboutData.user?.emailAddress?.trim() || null;

    const scope = tokenJson.scope?.trim() || GOOGLE_DRIVE_SCOPE;
    const encryptedRefreshToken = encryptSecretAes256Gcm(refreshToken);

    await this.store.upsertConnection({
      connectedEmail,
      scope,
      encryptedRefreshToken,
      connectedByUserId: pending.adminUserId,
    });

    const expiresInSec =
      typeof tokenJson.expires_in === "number" && tokenJson.expires_in > 0
        ? tokenJson.expires_in
        : 3600;
    this.tokenCache = {
      cacheKey: sha256Hex([clientId, clientSecret, refreshToken]),
      accessToken: tokenJson.access_token,
      expiresAtMs: this.nowMs() + expiresInSec * 1000,
    };

    return { connectedEmail, scope };
  }

  async disconnect(): Promise<void> {
    this.tokenCache = null;
    await this.store.deleteConnection().catch(() => undefined);
  }

  private async resolveActiveRefreshCredentials(): Promise<{
    clientId: string;
    clientSecret: string;
    refreshToken: string;
    connectedEmail: string | null;
  } | null> {
    const cfg = this.getConfig();
    if (cfg.enabledMode === "false" || !cfg.clientId || !cfg.clientSecret) {
      return null;
    }

    const stored = await this.store.getConnection().catch(() => null);
    if (stored?.encryptedRefreshToken) {
      let refreshToken: string;
      try {
        refreshToken = decryptSecretAes256Gcm(stored.encryptedRefreshToken);
      } catch {
        throw new GoogleDriveError(
          "Stored Google Drive refresh token could not be decrypted. Verify GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY and reconnect.",
          500
        );
      }
      return {
        clientId: cfg.clientId,
        clientSecret: cfg.clientSecret,
        refreshToken,
        connectedEmail: stored.connectedEmail ?? null,
      };
    }

    if (cfg.envRefreshToken) {
      return {
        clientId: cfg.clientId,
        clientSecret: cfg.clientSecret,
        refreshToken: cfg.envRefreshToken,
        connectedEmail: null,
      };
    }

    return null;
  }

  async getPublicStatus(includeAdminMeta = false): Promise<GoogleDrivePublicStatus> {
    const cfg = this.getConfig();
    const configured = Boolean(cfg.clientId && cfg.clientSecret);
    const stored = await this.store.getConnection().catch((err) => {
      console.warn(
        "[Anvil GoogleDrive] Failed reading persisted Drive connection:",
        err instanceof Error ? err.message : err
      );
      return null;
    });
    const connected = Boolean(
      cfg.enabledMode !== "false" &&
        configured &&
        (stored?.encryptedRefreshToken || cfg.envRefreshToken)
    );

    return {
      enabled: cfg.enabledMode !== "false",
      configured,
      connected,
      connectedEmail: stored?.connectedEmail ?? null,
      scope: stored?.scope ?? (cfg.envRefreshToken ? GOOGLE_DRIVE_SCOPE : null),
      updatedAt: stored?.updatedAt ?? null,
      ...(includeAdminMeta ? { redirectUri: cfg.redirectUri } : {}),
    };
  }

  private async getAccessToken(creds: {
    clientId: string;
    clientSecret: string;
    refreshToken: string;
  }): Promise<string> {
    const cacheKey = sha256Hex([creds.clientId, creds.clientSecret, creds.refreshToken]);
    if (
      this.tokenCache &&
      this.tokenCache.cacheKey === cacheKey &&
      this.nowMs() < this.tokenCache.expiresAtMs - TOKEN_EXPIRY_SAFETY_BUFFER_MS
    ) {
      return this.tokenCache.accessToken;
    }

    const cfg = this.getConfig();
    const params = new URLSearchParams({
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      refresh_token: creds.refreshToken,
      grant_type: "refresh_token",
    });

    const res = await this.fetchImpl(GOOGLE_OAUTH_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
      signal: AbortSignal.timeout(cfg.timeoutMs),
    });

    const rawText = await res.text();
    let parsed: { access_token?: string; expires_in?: number; error?: string; error_description?: string } =
      {};
    try {
      parsed = JSON.parse(rawText);
    } catch {
      // handled below
    }

    if (!res.ok || !parsed.access_token) {
      const reason = parsed.error_description || parsed.error || rawText || `HTTP ${res.status}`;
      throw new GoogleDriveError(
        `Google Drive OAuth token refresh failed (${res.status}): ${scrubDriveSecrets(reason, [
          creds.clientSecret,
          creds.refreshToken,
        ])}`,
        502
      );
    }

    const expiresInSec =
      typeof parsed.expires_in === "number" && parsed.expires_in > 0 ? parsed.expires_in : 3600;
    this.tokenCache = {
      cacheKey,
      accessToken: parsed.access_token,
      expiresAtMs: this.nowMs() + expiresInSec * 1000,
    };

    return parsed.access_token;
  }

  private async authorizedDriveRequest(
    url: string,
    init: RequestInit,
    credsOverride?: { clientId: string; clientSecret: string; refreshToken: string }
  ): Promise<{ response: Response; creds: { clientId: string; clientSecret: string; refreshToken: string; connectedEmail: string | null } }> {
    const resolved = credsOverride
      ? { ...credsOverride, connectedEmail: null }
      : await this.resolveActiveRefreshCredentials();
    if (!resolved) {
      throw new GoogleDriveError(
        "Personal Google Drive is not connected yet. An admin must complete 'Connect Google Drive' first.",
        412
      );
    }

    const cfg = this.getConfig();
    for (let attempt = 0; attempt < 2; attempt++) {
      const accessToken = await this.getAccessToken(resolved);
      const headers = new Headers(init.headers);
      headers.set("Authorization", `Bearer ${accessToken}`);

      const response = await this.fetchImpl(url, {
        ...init,
        headers,
        signal: AbortSignal.timeout(cfg.timeoutMs),
      });

      if (response.status === 401 && attempt === 0) {
        this.tokenCache = null;
        continue;
      }

      if (!response.ok) {
        const rawErr = await response.text();
        let errMessage = rawErr || `HTTP ${response.status}`;
        try {
          const parsed = JSON.parse(rawErr) as { error?: { message?: string } };
          if (parsed.error?.message) errMessage = parsed.error.message;
        } catch {
          // use rawErr
        }
        throw new GoogleDriveError(
          `Google Drive request failed (${response.status}): ${scrubDriveSecrets(errMessage, [
            accessToken,
            resolved.clientSecret,
            resolved.refreshToken,
          ])}`,
          response.status === 404 ? 404 : 502
        );
      }

      return { response, creds: resolved };
    }

    throw new GoogleDriveError("Google Drive request failed after refreshing access token.", 502);
  }

  /**
   * Creates strictly ONE completely empty folder directly in the root of the connected
   * personal Google Drive, named identically to `workspaceName`.
   */
  async createEmptyWorkspaceFolder(workspaceName: string): Promise<CreateWorkspaceFolderResult> {
    if (!workspaceName || !workspaceName.trim()) {
      throw new GoogleDriveError("Workspace name is required to create a Google Drive folder.", 400);
    }

    const cfg = this.getConfig();
    if (cfg.enabledMode === "false") {
      return { folderId: null, folderName: workspaceName, connectedEmail: null, skipped: true };
    }

    const active = await this.resolveActiveRefreshCredentials();
    if (!active) {
      // Allow local offline emulator tests without OAuth credentials to create workspaces cleanly
      if (cfg.useEmulators && (!cfg.clientId || !cfg.clientSecret)) {
        return { folderId: null, folderName: workspaceName, connectedEmail: null, skipped: true };
      }
      if (!cfg.clientId || !cfg.clientSecret) {
        throw new GoogleDriveError(
          "Google OAuth credentials are missing in the backend .env file (GOOGLE_DRIVE_CLIENT_ID and GOOGLE_DRIVE_CLIENT_SECRET).",
          412
        );
      }
      throw new GoogleDriveError(
        "Personal Google Drive is not connected yet. An admin must click Connect Google Drive first.",
        412
      );
    }

    const { response } = await this.authorizedDriveRequest(
      `${DRIVE_FILES_API_URL}?fields=id,name,mimeType`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: workspaceName,
          mimeType: DRIVE_FOLDER_MIME_TYPE,
        }),
      },
      active
    );

    const parsed = (await response.json()) as Partial<DriveFileMetadata>;
    if (!parsed.id) {
      throw new GoogleDriveError("Google Drive did not return a folder ID.", 502);
    }

    return {
      folderId: parsed.id,
      folderName: parsed.name ?? workspaceName,
      connectedEmail: active.connectedEmail,
      skipped: false,
    };
  }

  async createExplicitFolder(name: string, parentFolderId: string): Promise<DriveFileMetadata> {
    const { response } = await this.authorizedDriveRequest(
      `${DRIVE_FILES_API_URL}?fields=id,name,mimeType,modifiedTime`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          mimeType: DRIVE_FOLDER_MIME_TYPE,
          parents: [parentFolderId],
        }),
      }
    );
    return (await response.json()) as DriveFileMetadata;
  }

  async uploadFileContent(input: {
    name: string;
    parentFolderId: string;
    mimeType: string;
    content: Buffer | string;
    existingFileId?: string | null;
    expectedModifiedTime?: string | null;
    forceOverwrite?: boolean;
  }): Promise<DriveFileMetadata> {
    const bodyBuffer =
      typeof input.content === "string" ? Buffer.from(input.content, "utf8") : input.content;

    if (input.existingFileId) {
      if (input.expectedModifiedTime && !input.forceOverwrite) {
        const currentMeta = await this.getFileMetadata(input.existingFileId);
        if (
          currentMeta.modifiedTime &&
          currentMeta.modifiedTime !== input.expectedModifiedTime
        ) {
          throw new GoogleDriveError(
            `Sync conflict: "${input.name}" was modified in Google Drive at ${currentMeta.modifiedTime}.`,
            409
          );
        }
      }

      const { response } = await this.authorizedDriveRequest(
        `${DRIVE_UPLOAD_API_URL}/${encodeURIComponent(
          input.existingFileId
        )}?uploadType=media&fields=id,name,mimeType,modifiedTime,headRevisionId,size`,
        {
          method: "PATCH",
          headers: { "Content-Type": input.mimeType || "application/octet-stream" },
          body: new Uint8Array(bodyBuffer),
        }
      );
      return (await response.json()) as DriveFileMetadata;
    }

    const boundary = `anvil-${crypto.randomBytes(12).toString("hex")}`;
    const metaJson = JSON.stringify({
      name: input.name,
      mimeType: input.mimeType || "application/octet-stream",
      parents: [input.parentFolderId],
    });
    const part1 = Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metaJson}\r\n` +
        `--${boundary}\r\nContent-Type: ${input.mimeType || "application/octet-stream"}\r\n\r\n`,
      "utf8"
    );
    const ending = Buffer.from(`\r\n--${boundary}--`, "utf8");
    const multipartBody = Buffer.concat([part1, bodyBuffer, ending]);

    const { response } = await this.authorizedDriveRequest(
      `${DRIVE_UPLOAD_API_URL}?uploadType=multipart&fields=id,name,mimeType,modifiedTime,headRevisionId,size`,
      {
        method: "POST",
        headers: {
          "Content-Type": `multipart/related; boundary=${boundary}`,
        },
        body: new Uint8Array(multipartBody),
      }
    );
    return (await response.json()) as DriveFileMetadata;
  }

  async getFileMetadata(fileId: string): Promise<DriveFileMetadata> {
    const { response } = await this.authorizedDriveRequest(
      `${DRIVE_FILES_API_URL}/${encodeURIComponent(
        fileId
      )}?fields=id,name,mimeType,modifiedTime,headRevisionId,size,trashed`,
      { method: "GET" }
    );
    return (await response.json()) as DriveFileMetadata;
  }

  async downloadFileContent(fileId: string): Promise<Buffer> {
    const { response } = await this.authorizedDriveRequest(
      `${DRIVE_FILES_API_URL}/${encodeURIComponent(fileId)}?alt=media`,
      { method: "GET" }
    );
    const arrayBuf = await response.arrayBuffer();
    return Buffer.from(arrayBuf);
  }

  async listFolderChildren(folderId: string): Promise<DriveFileMetadata[]> {
    const query = `'${escapeDriveQueryValue(folderId)}' in parents and trashed = false`;
    const url = `${DRIVE_FILES_API_URL}?q=${encodeURIComponent(
      query
    )}&fields=files(id,name,mimeType,modifiedTime,headRevisionId,size)&pageSize=200`;
    const { response } = await this.authorizedDriveRequest(url, { method: "GET" });
    const parsed = (await response.json()) as { files?: DriveFileMetadata[] };
    return parsed.files ?? [];
  }

  async listFileRevisions(fileId: string): Promise<DriveRevisionEntry[]> {
    const { response } = await this.authorizedDriveRequest(
      `${DRIVE_FILES_API_URL}/${encodeURIComponent(
        fileId
      )}/revisions?fields=revisions(id,modifiedTime,size,lastModifyingUser(displayName,emailAddress))`,
      { method: "GET" }
    );
    const parsed = (await response.json()) as { revisions?: DriveRevisionEntry[] };
    return parsed.revisions ?? [];
  }

  async renameOrMoveItem(
    fileId: string,
    patch: { name?: string; addParents?: string; removeParents?: string }
  ): Promise<DriveFileMetadata> {
    const queryParams = new URLSearchParams({
      fields: "id,name,mimeType,modifiedTime,headRevisionId",
    });
    if (patch.addParents) queryParams.set("addParents", patch.addParents);
    if (patch.removeParents) queryParams.set("removeParents", patch.removeParents);

    const body: Record<string, string> = {};
    if (patch.name !== undefined) body.name = patch.name;

    const { response } = await this.authorizedDriveRequest(
      `${DRIVE_FILES_API_URL}/${encodeURIComponent(fileId)}?${queryParams.toString()}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }
    );
    return (await response.json()) as DriveFileMetadata;
  }

  async deleteItem(fileId: string): Promise<void> {
    try {
      await this.authorizedDriveRequest(`${DRIVE_FILES_API_URL}/${encodeURIComponent(fileId)}`, {
        method: "DELETE",
      });
    } catch (err) {
      if (err instanceof GoogleDriveError && err.statusCode === 404) {
        return;
      }
      throw err;
    }
  }
}

export const googleDriveService = new GoogleDriveService(() => ({
  enabledMode: env.GOOGLE_DRIVE_ENABLED,
  useEmulators: env.USE_FIREBASE_EMULATORS,
  clientId: env.GOOGLE_DRIVE_CLIENT_ID,
  clientSecret: env.GOOGLE_DRIVE_CLIENT_SECRET,
  redirectUri:
    env.GOOGLE_DRIVE_REDIRECT_URI || `http://localhost:${env.PORT}/api/google-drive/oauth/callback`,
  envRefreshToken: env.GOOGLE_DRIVE_REFRESH_TOKEN,
  encryptionKeyRaw: env.GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY,
  timeoutMs: env.GOOGLE_DRIVE_TIMEOUT_MS,
}));
