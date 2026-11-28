import { Router } from "express";
import rateLimit from "express-rate-limit";
import { env } from "../config/env.js";
import {
  isServerAdminUser,
  requireAdminUser,
  requireVerifiedUser,
  verifyFirebaseToken,
} from "../middleware/auth.js";
import {
  GoogleDriveError,
  googleDriveService,
  type GoogleDriveService,
} from "../services/googleDriveService.js";

export function createGoogleDriveRouter(
  driveService: GoogleDriveService = googleDriveService
): Router {
  const router = Router();

  const oauthLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many Google Drive OAuth requests. Please wait a minute." },
  });

  // Safe read-only status (never leaks tokens or client secrets)
  router.get("/status", verifyFirebaseToken, requireVerifiedUser, async (req, res, next) => {
    try {
      const isAdmin = isServerAdminUser(req.dbUser!, req.auth?.email);
      const status = await driveService.getPublicStatus(isAdmin);
      res.json({ ...status, isAdmin });
    } catch (err) {
      next(err);
    }
  });

  // Admin-only: start OAuth authorization URL generation
  router.post(
    "/oauth/connect-url",
    oauthLimiter,
    verifyFirebaseToken,
    requireVerifiedUser,
    requireAdminUser,
    (req, res, next) => {
      try {
        const result = driveService.createOAuthAuthorizeUrl(req.dbUser!.id);
        res.json(result);
      } catch (err) {
        if (err instanceof GoogleDriveError) {
          res.status(err.statusCode).json({ error: err.message });
          return;
        }
        next(err);
      }
    }
  );

  // Google OAuth callback endpoint: http://localhost:4001/api/google-drive/oauth/callback
  router.get("/oauth/callback", oauthLimiter, async (req, res) => {
    const redirectBase = env.FRONTEND_ORIGIN.replace(/\/+$/, "");

    const oauthError = typeof req.query.error === "string" ? req.query.error.trim() : "";
    if (oauthError) {
      res.redirect(`${redirectBase}/?driveOAuth=error&reason=${encodeURIComponent(oauthError)}`);
      return;
    }

    const code = typeof req.query.code === "string" ? req.query.code.trim() : "";
    const state = typeof req.query.state === "string" ? req.query.state.trim() : "";
    if (!code || !state) {
      res.redirect(
        `${redirectBase}/?driveOAuth=error&reason=${encodeURIComponent("Missing code or state parameter")}`
      );
      return;
    }

    try {
      const result = await driveService.handleOAuthCallback({ code, state });
      const emailParam = result.connectedEmail
        ? `&driveEmail=${encodeURIComponent(result.connectedEmail)}`
        : "";
      res.redirect(`${redirectBase}/?driveOAuth=connected${emailParam}`);
    } catch (err) {
      const safeReason =
        err instanceof GoogleDriveError
          ? err.message
          : "Google Drive authorization failed.";
      res.redirect(`${redirectBase}/?driveOAuth=error&reason=${encodeURIComponent(safeReason)}`);
    }
  });

  // Admin-only: disconnect stored Google Drive refresh token
  router.post(
    "/oauth/disconnect",
    oauthLimiter,
    verifyFirebaseToken,
    requireVerifiedUser,
    requireAdminUser,
    async (_req, res, next) => {
      try {
        await driveService.disconnect();
        res.json({ disconnected: true });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
