import { protocol, net } from "electron";
import path from "path";
import fs from "fs";
import { pathToFileURL } from "url";

const MIME_MAP: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
};

export function registerCustomProtocol(rendererDistDir: string): void {
  // Register anvil:// protocol privileged scheme must happen before app ready (handled in main.ts)
  protocol.handle("anvil", async (request) => {
    try {
      const parsedUrl = new URL(request.url);
      let pathname = decodeURIComponent(parsedUrl.pathname);

      if (!pathname || pathname === "/") {
        pathname = "/index.html";
      }

      // Strip leading slash
      const cleanPath = pathname.replace(/^\/+/, "");
      const resolvedFile = path.resolve(rendererDistDir, cleanPath);
      const resolvedDist = path.resolve(rendererDistDir);

      // Guard against traversal
      const rel = path.relative(resolvedDist, resolvedFile);
      if (rel.startsWith("..") || path.isAbsolute(rel)) {
        return new Response("Forbidden", { status: 403 });
      }

      // Check if file exists, if not fall back to index.html (SPA routing)
      let targetFile = resolvedFile;
      if (!fs.existsSync(targetFile)) {
        targetFile = path.join(resolvedDist, "index.html");
      }

      if (!fs.existsSync(targetFile)) {
        return new Response("Not Found", { status: 404 });
      }

      const ext = path.extname(targetFile).toLowerCase();
      const contentType = MIME_MAP[ext] || "application/octet-stream";

      // Use Electron's net.fetch with file:// URL for high performance streaming
      const fileUrl = pathToFileURL(targetFile).toString();
      const response = await net.fetch(fileUrl);

      const headers = new Headers(response.headers);
      headers.set("Content-Type", contentType);

      // Strict Content Security Policy
      headers.set(
        "Content-Security-Policy",
        "default-src 'self' anvil:; " +
          "script-src 'self' 'unsafe-eval' 'unsafe-inline' anvil:; " +
          "style-src 'self' 'unsafe-inline' anvil:; " +
          "img-src 'self' data: blob: anvil: https:; " +
          "font-src 'self' data: anvil:; " +
          "connect-src 'self' anvil: https: wss: " +
            "https://*.googleapis.com https://*.firebaseio.com https://*.firebaseapp.com " +
            "https://identitytoolkit.googleapis.com https://securetoken.googleapis.com " +
            "https://firebasestorage.googleapis.com wss://*.firebaseio.com " +
            "http://localhost:* ws://localhost:* http://127.0.0.1:* ws://127.0.0.1:*; " +
          "frame-src 'self' anvil: http://localhost:* http://127.0.0.1:* https:; " +
          "media-src 'self' data: blob: anvil:;"
      );

      return new Response(response.body, {
        status: 200,
        headers,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return new Response(`Protocol Error: ${msg}`, { status: 500 });
    }
  });
}
