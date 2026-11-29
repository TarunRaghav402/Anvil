import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { execFile } from "child_process";
import { promisify } from "util";
import { LocalAgentManager } from "../src/agent/localAgentManager";
import { LocalGitService } from "../src/agent/localGitService";

const execFileAsync = promisify(execFile);

test("LocalGitService identifies non-git folder and git repository status", async () => {
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "anvil-git-test-"));

  try {
    const manager = new LocalAgentManager(tmpRoot);
    await manager.start();
    const info = await manager.initProject({ projectId: "p-git", projectName: "Git Test" });

    const gitService = new LocalGitService(manager);

    // 1. Initial non-git state
    const initialStatus = await gitService.getStatus("p-git");
    assert.equal(initialStatus.isRepo, false);
    assert.equal(initialStatus.clean, true);

    // 2. Initialize git repo in project directory
    await execFileAsync("git", ["init"], { cwd: info.localPath });
    await execFileAsync("git", ["config", "user.name", "AnvilTester"], { cwd: info.localPath });
    await execFileAsync("git", ["config", "user.email", "tester@anvil.dev"], { cwd: info.localPath });

    // 3. Add an untracked file
    await fs.writeFile(path.join(info.localPath, "main.ts"), "console.log('hello');", "utf-8");

    const statusAfterFile = await gitService.getStatus("p-git");
    assert.equal(statusAfterFile.isRepo, true);
    assert.equal(statusAfterFile.clean, false);
    assert.ok(statusAfterFile.untracked.includes("main.ts"));

    // 4. Commit via gitService
    const commitRes = await gitService.commit("p-git", "Initial commit from Anvil Local Agent");
    assert.equal(commitRes.ok, true);
    assert.ok(commitRes.sha && commitRes.sha.length > 5);

    // 5. Verify status is clean after commit
    const statusAfterCommit = await gitService.getStatus("p-git");
    assert.equal(statusAfterCommit.clean, true);
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true }).catch(() => undefined);
  }
});
