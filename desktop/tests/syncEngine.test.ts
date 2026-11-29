import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { LocalAgentManager } from "../src/agent/localAgentManager";
import { ProjectSyncEngine } from "../src/agent/projectSyncEngine";
import { CloudNodePayload } from "../src/shared/desktopTypes";

test("ProjectSyncEngine builds path maps and performs initial syncPull", async () => {
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "anvil-sync-test-"));

  try {
    const manager = new LocalAgentManager(tmpRoot);
    await manager.start();
    await manager.initProject({ projectId: "p-sync", projectName: "Sync Test" });

    const syncEngine = new ProjectSyncEngine(manager);

    const cloudNodes: CloudNodePayload[] = [
      { id: "node-f1", name: "src", nodeType: "folder", parentId: null },
      { id: "node-f2", name: "index.html", nodeType: "text_file", parentId: null, contentText: "<h1>Hello Anvil</h1>" },
      { id: "node-f3", name: "game.ts", nodeType: "text_file", parentId: "node-f1", contentText: "export const score = 100;" },
    ];

    const pathMap = syncEngine.buildNodePathMap(cloudNodes);
    assert.equal(pathMap.get("node-f1"), "src");
    assert.equal(pathMap.get("node-f2"), "index.html");
    assert.equal(pathMap.get("node-f3"), "src/game.ts");

    // Initial pull
    const pullResult = await syncEngine.syncPull("p-sync", cloudNodes);
    assert.equal(pullResult.createdFiles, 2);
    assert.equal(pullResult.updatedFiles, 0);
    assert.equal(pullResult.conflicts.length, 0);

    const projectDir = manager.getProjectDir("p-sync");
    const htmlContent = await fs.readFile(path.join(projectDir, "index.html"), "utf-8");
    assert.equal(htmlContent, "<h1>Hello Anvil</h1>");

    const tsContent = await fs.readFile(path.join(projectDir, "src", "game.ts"), "utf-8");
    assert.equal(tsContent, "export const score = 100;");

    // Second pull with no changes -> 0 updates, 0 creations
    const secondPull = await syncEngine.syncPull("p-sync", cloudNodes);
    assert.equal(secondPull.createdFiles, 0);
    assert.equal(secondPull.updatedFiles, 0);
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true }).catch(() => undefined);
  }
});

test("ProjectSyncEngine handles concurrent edits and creates safe conflict backup", async () => {
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "anvil-sync-conflict-"));

  try {
    const manager = new LocalAgentManager(tmpRoot);
    await manager.start();
    await manager.initProject({ projectId: "p-conf", projectName: "Conflict Test" });

    const syncEngine = new ProjectSyncEngine(manager);

    const initialNodes: CloudNodePayload[] = [
      { id: "n-1", name: "app.ts", nodeType: "text_file", parentId: null, contentText: "console.log('v1');" },
    ];

    // 1. Initial pull
    await syncEngine.syncPull("p-conf", initialNodes);

    const projectDir = manager.getProjectDir("p-conf");
    const filePath = path.join(projectDir, "app.ts");

    // 2. User edits locally
    await fs.writeFile(filePath, "console.log('local edit');", "utf-8");

    // 3. Cloud simultaneously has an edit from a teammate
    const remoteEditNodes: CloudNodePayload[] = [
      { id: "n-1", name: "app.ts", nodeType: "text_file", parentId: null, contentText: "console.log('cloud edit');" },
    ];

    const pullWithConflict = await syncEngine.syncPull("p-conf", remoteEditNodes);

    // Conflict should be reported
    assert.equal(pullWithConflict.conflicts.length, 1);
    assert.match(pullWithConflict.conflicts[0]!.reason, /unsaved changes/i);

    // Main file has the cloud version
    const updatedContent = await fs.readFile(filePath, "utf-8");
    assert.equal(updatedContent, "console.log('cloud edit');");

    // Local edit preserved as .conflict.* file
    const dirEntries = await fs.readdir(projectDir);
    const conflictFile = dirEntries.find((f) => f.startsWith("app.ts.conflict."));
    assert.ok(conflictFile, "Conflict backup file should exist");

    const conflictContent = await fs.readFile(path.join(projectDir, conflictFile), "utf-8");
    assert.equal(conflictContent, "console.log('local edit');");
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true }).catch(() => undefined);
  }
});

test("ProjectSyncEngine syncPush detects local creations, updates, and deletions", async () => {
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "anvil-push-test-"));

  try {
    const manager = new LocalAgentManager(tmpRoot);
    await manager.start();
    await manager.initProject({ projectId: "p-push", projectName: "Push Test" });

    const syncEngine = new ProjectSyncEngine(manager);

    const initialNodes: CloudNodePayload[] = [
      { id: "n-keep", name: "keep.txt", nodeType: "text_file", parentId: null, contentText: "keep" },
      { id: "n-mod", name: "modify.txt", nodeType: "text_file", parentId: null, contentText: "original" },
      { id: "n-del", name: "delete.txt", nodeType: "text_file", parentId: null, contentText: "to delete" },
    ];

    await syncEngine.syncPull("p-push", initialNodes);

    const projectDir = manager.getProjectDir("p-push");

    // Create a new local file
    await fs.writeFile(path.join(projectDir, "new_file.js"), "const x = 42;", "utf-8");

    // Modify existing file
    await fs.writeFile(path.join(projectDir, "modify.txt"), "modified locally", "utf-8");

    // Delete existing file locally
    await fs.rm(path.join(projectDir, "delete.txt"));

    const pushResult = await syncEngine.syncPush("p-push");

    assert.equal(pushResult.createdNodes.length, 1);
    assert.equal(pushResult.createdNodes[0]?.name, "new_file.js");

    assert.equal(pushResult.updatedNodes.length, 1);
    assert.equal(pushResult.updatedNodes[0]?.nodeId, "n-mod");

    assert.equal(pushResult.deletedNodes.length, 1);
    assert.equal(pushResult.deletedNodes[0]?.nodeId, "n-del");
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true }).catch(() => undefined);
  }
});
