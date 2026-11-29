import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { LocalAgentManager } from "../src/agent/localAgentManager";
import { LocalTerminalService } from "../src/agent/localTerminalService";

test("LocalTerminalService resolves cross-platform shells correctly", () => {
  const manager = new LocalAgentManager();
  const service = new LocalTerminalService(manager);

  // Custom shell
  const custom = service.resolveDefaultShell("/bin/custom-sh");
  assert.equal(custom.binary, "/bin/custom-sh");

  // Platform defaults
  const originalPlatform = process.platform;
  const originalShell = process.env.SHELL;
  try {
    delete process.env.SHELL;

    Object.defineProperty(process, "platform", { value: "win32" });
    const winShell = service.resolveDefaultShell();
    assert.match(winShell.binary, /(powershell\.exe|cmd\.exe)/i);

    Object.defineProperty(process, "platform", { value: "darwin" });
    const macShell = service.resolveDefaultShell();
    assert.match(macShell.binary, /\/(zsh|bash|sh)/);

    Object.defineProperty(process, "platform", { value: "linux" });
    const linuxShell = service.resolveDefaultShell();
    assert.match(linuxShell.binary, /\/(bash|sh)/);
    assert.ok(linuxShell.args.includes("-l"));
  } finally {
    Object.defineProperty(process, "platform", { value: originalPlatform });
    if (originalShell !== undefined) {
      process.env.SHELL = originalShell;
    }
  }
});

test("LocalTerminalService spawns, captures output, and terminates safely", async () => {
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "anvil-term-test-"));

  try {
    const manager = new LocalAgentManager(tmpRoot);
    await manager.start();
    await manager.initProject({ projectId: "p-term", projectName: "Terminal Test" });

    const service = new LocalTerminalService(manager);
    const outputs: string[] = [];

    service.setCallbacks(
      (out) => outputs.push(out.data),
      () => {}
    );

    const res = await service.startTerminal({
      termId: "t-1",
      projectId: "p-term",
    });

    assert.equal(res.ok, true);
    assert.equal(res.termId, "t-1");

    // Output should contain welcome banner
    assert.ok(outputs.some((line) => line.includes("Anvil Local Agent Terminal")));

    // Send input
    const sent = service.sendInput("t-1", "echo anvil_test_ok\n");
    assert.equal(sent, true);

    // Wait briefly for output
    await new Promise((resolve) => setTimeout(resolve, 300));

    // Kill terminal
    const killed = service.killTerminal("t-1");
    assert.equal(killed, true);
    assert.equal(manager.getStatus().activeTerminals, 0);
  } finally {
    // Ensure all processes cleaned up
    try {
      const activeManager = new LocalAgentManager(tmpRoot);
      const cleanupService = new LocalTerminalService(activeManager);
      cleanupService.killAll();
    } catch {
      // Ignored
    }
    await fs.rm(tmpRoot, { recursive: true, force: true }).catch(() => undefined);
  }
});
