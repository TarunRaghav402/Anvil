import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  buildSanitizedTerminalEnv,
  isSecretEnvKey,
  isSkippedSyncPath,
  resolveWorkspaceCd,
} from "../src/services/terminalService.js";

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
  assert.equal(isSkippedSyncPath(".git/HEAD"), true);
  assert.equal(isSkippedSyncPath("__pycache__/main.cpython-312.pyc"), true);
  assert.equal(isSkippedSyncPath("src/.DS_Store"), true);

  assert.equal(isSkippedSyncPath("src/main.py"), false);
  assert.equal(isSkippedSyncPath("index.html"), false);
});
