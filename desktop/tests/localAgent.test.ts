import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { LocalAgentManager } from "../src/agent/localAgentManager";

test("LocalAgentManager enforces root boundary and rejects path traversal", async () => {
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "anvil-agent-test-"));

  try {
    const manager = new LocalAgentManager(tmpRoot);
    await manager.start();

    // Valid project folder
    const safeDir = manager.getProjectDir("proj-123", "Game App");
    assert.match(safeDir, /Game_App_proj123/);
    assert.doesNotThrow(() => manager.assertWithinRoot(safeDir));

    // Path traversal rejection
    assert.throws(
      () => manager.assertWithinRoot(path.join(tmpRoot, "..", "escaped")),
      /Security Violation/
    );

    assert.throws(
      () => manager.assertWithinProject("proj-123", "/etc/passwd"),
      /Security Violation/
    );

    assert.throws(
      () => manager.assertWithinProject("proj-123", path.join(safeDir, "..", "..", "system")),
      /Security Violation/
    );
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true }).catch(() => undefined);
  }
});

test("LocalAgentManager initializes project metadata in authorized root", async () => {
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "anvil-agent-init-"));

  try {
    const manager = new LocalAgentManager(tmpRoot);
    await manager.start();

    const info = await manager.initProject({
      projectId: "p-abc",
      projectName: "My Cloud Game",
    });

    assert.equal(info.projectId, "p-abc");
    assert.equal(info.exists, true);
    assert.equal(info.isGitRepo, false);

    const metaFile = path.join(info.localPath, ".anvil", "metadata.json");
    const rawMeta = await fs.readFile(metaFile, "utf-8");
    const parsed = JSON.parse(rawMeta);
    assert.equal(parsed.projectId, "p-abc");
    assert.equal(parsed.projectName, "My Cloud Game");

    const retrieved = await manager.getProjectInfo("p-abc");
    assert.equal(retrieved.exists, true);
    assert.equal(retrieved.localPath, info.localPath);
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true }).catch(() => undefined);
  }
});
