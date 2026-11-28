import crypto from "node:crypto";
import { env } from "../config/env.js";

const AES_ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;
const CIPHERTEXT_PREFIX = "v1";
const TOKEN_AAD = Buffer.from("anvil:google-drive-oauth:refresh-token:v1", "utf8");

/**
 * Derives a deterministic 32-byte encryption key from `rawKey` when provided,
 * or falls back in non-production to a domain-separated HKDF key from `PREVIEW_TOKEN_SECRET`.
 */
export function deriveAes256Key(rawKey?: string, fallbackSecret = env.PREVIEW_TOKEN_SECRET): Buffer {
  const clean = rawKey?.trim();
  if (clean) {
    if (/^[0-9a-f]{64}$/i.test(clean)) {
      return Buffer.from(clean, "hex");
    }
    return crypto.createHash("sha256").update(clean, "utf8").digest();
  }

  if (env.NODE_ENV === "production") {
    throw new Error(
      "GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY is required in production to encrypt OAuth refresh tokens."
    );
  }

  return Buffer.from(
    crypto.hkdfSync(
      "sha256",
      Buffer.from(fallbackSecret, "utf8"),
      Buffer.from("anvil-google-drive-salt-v1", "utf8"),
      Buffer.from("aes-256-gcm-refresh-token", "utf8"),
      32
    )
  );
}

/**
 * Encrypts a plaintext secret using AES-256-GCM with a fresh random 96-bit IV and AAD.
 */
export function encryptSecretAes256Gcm(plaintext: string, keyOverride?: Buffer): string {
  if (!plaintext) {
    throw new Error("Cannot encrypt empty secret value.");
  }
  const key = keyOverride ?? deriveAes256Key(env.GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY);
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(AES_ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_BYTES,
  });
  cipher.setAAD(TOKEN_AAD);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return [
    CIPHERTEXT_PREFIX,
    iv.toString("base64url"),
    authTag.toString("base64url"),
    encrypted.toString("base64url"),
  ].join(":");
}

/**
 * Decrypts a `v1:<iv>:<tag>:<ciphertext>` secret produced by `encryptSecretAes256Gcm`.
 */
export function decryptSecretAes256Gcm(payload: string, keyOverride?: Buffer): string {
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== CIPHERTEXT_PREFIX) {
    throw new Error("Encrypted token payload format is invalid.");
  }

  const [, ivB64, tagB64, cipherB64] = parts as [string, string, string, string];
  const iv = Buffer.from(ivB64, "base64url");
  const authTag = Buffer.from(tagB64, "base64url");
  const ciphertext = Buffer.from(cipherB64, "base64url");

  if (iv.length !== IV_BYTES || authTag.length !== AUTH_TAG_BYTES) {
    throw new Error("Encrypted token IV or authentication tag length is invalid.");
  }

  const key = keyOverride ?? deriveAes256Key(env.GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY);
  const decipher = crypto.createDecipheriv(AES_ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_BYTES,
  });
  decipher.setAAD(TOKEN_AAD);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString("utf8");
}
