import { spawn, ChildProcess } from "child_process";
import os from "os";
import { LocalAgentManager } from "./localAgentManager";
import {
  LocalTerminalExitEvent,
  LocalTerminalOutputEvent,
  LocalTerminalSpawnOptions,
} from "../shared/desktopTypes";

interface ActiveTerminal {
  id: string;
  projectId: string;
  process: ChildProcess;
  shell: string;
}

export class LocalTerminalService {
  private activeTerminals = new Map<string, ActiveTerminal>();
  private agentManager: LocalAgentManager;
  private onOutputCallback?: (event: LocalTerminalOutputEvent) => void;
  private onExitCallback?: (event: LocalTerminalExitEvent) => void;

  constructor(agentManager: LocalAgentManager) {
    this.agentManager = agentManager;
  }

  public setCallbacks(
    onOutput: (event: LocalTerminalOutputEvent) => void,
    onExit: (event: LocalTerminalExitEvent) => void
  ): void {
    this.onOutputCallback = onOutput;
    this.onExitCallback = onExit;
  }

  public resolveDefaultShell(requestedShell?: string): { binary: string; args: string[] } {
    if (requestedShell) {
      return { binary: requestedShell, args: [] };
    }

    if (process.platform === "win32") {
      const powershell = "powershell.exe";
      // Prefer powershell.exe if available, fallback to cmd.exe
      return { binary: powershell, args: ["-NoLogo"] };
    }

    if (process.platform === "darwin") {
      const shell = process.env.SHELL || "/bin/zsh";
      return { binary: shell, args: ["-l"] };
    }

    // Linux:
    // If a controlling TTY is available, use interactive login shell (-i -l).
    // In headless or non-interactive environments (CI pipes, tests), avoid standalone -i
    // because bash ignores SIGTERM and hangs waiting for job control without a TTY.
    const shell = process.env.SHELL || "/bin/bash";
    const hasTty = Boolean(process.stdout?.isTTY || process.stdin?.isTTY);
    return {
      binary: shell,
      args: hasTty ? ["-i", "-l"] : ["-l"],
    };
  }

  public async startTerminal(
    options: LocalTerminalSpawnOptions
  ): Promise<{ ok: boolean; termId: string; shell: string; error?: string }> {
    try {
      if (this.activeTerminals.has(options.termId)) {
        this.killTerminal(options.termId);
      }

      const projectDir = this.agentManager.getProjectDir(options.projectId);
      this.agentManager.assertWithinRoot(projectDir);

      const { binary, args } = this.resolveDefaultShell(options.shell);

      const env = {
        ...process.env,
        TERM: "xterm-256color",
        COLORTERM: "truecolor",
        ANVIL_DESKTOP: "1",
        ANVIL_PROJECT_ID: options.projectId,
      };

      const proc = spawn(binary, args, {
        cwd: projectDir,
        env,
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
      });

      const active: ActiveTerminal = {
        id: options.termId,
        projectId: options.projectId,
        process: proc,
        shell: binary,
      };

      this.activeTerminals.set(options.termId, active);
      this.agentManager.setTerminalCount(this.activeTerminals.size);

      // Welcome banner
      const banner = `\r\n\x1b[36m[Anvil Local Agent Terminal]\x1b[0m \x1b[90m— Running on ${os.platform()} (${binary})\x1b[0m\r\n` +
        `\x1b[90mDirectory: ${projectDir}\x1b[0m\r\n\r\n`;

      if (this.onOutputCallback) {
        this.onOutputCallback({ termId: options.termId, data: banner });
      }

      proc.stdout?.on("data", (chunk: Buffer) => {
        if (this.onOutputCallback) {
          this.onOutputCallback({
            termId: options.termId,
            data: chunk.toString("utf-8"),
          });
        }
      });

      proc.stderr?.on("data", (chunk: Buffer) => {
        if (this.onOutputCallback) {
          this.onOutputCallback({
            termId: options.termId,
            data: chunk.toString("utf-8"),
          });
        }
      });

      proc.on("exit", (code, signal) => {
        this.activeTerminals.delete(options.termId);
        this.agentManager.setTerminalCount(this.activeTerminals.size);
        if (this.onExitCallback) {
          this.onExitCallback({
            termId: options.termId,
            exitCode: code,
            signal: signal ? String(signal) : null,
          });
        }
      });

      proc.on("error", (err) => {
        if (this.onOutputCallback) {
          this.onOutputCallback({
            termId: options.termId,
            data: `\r\n\x1b[31m[Terminal Process Error]: ${err.message}\x1b[0m\r\n`,
          });
        }
      });

      return { ok: true, termId: options.termId, shell: binary };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, termId: options.termId, shell: "", error: msg };
    }
  }

  public sendInput(termId: string, input: string): boolean {
    const term = this.activeTerminals.get(termId);
    if (!term || !term.process.stdin || term.process.killed) {
      return false;
    }
    term.process.stdin.write(input);
    return true;
  }

  public resizeTerminal(termId: string, cols?: number, rows?: number): boolean {
    const term = this.activeTerminals.get(termId);
    if (term && cols && rows) {
      // Reserved for pty window resizing
    }
    return Boolean(term);
  }

  public killTerminal(termId: string): boolean {
    const term = this.activeTerminals.get(termId);
    if (!term) return false;

    try {
      if (term.process.stdin && !term.process.stdin.destroyed) {
        try {
          term.process.stdin.write("exit\n");
          term.process.stdin.end();
        } catch {
          // Ignore
        }
      }
      term.process.kill("SIGTERM");
      // Force kill immediately if process remains alive
      setTimeout(() => {
        try {
          if (!term.process.killed) {
            term.process.kill("SIGKILL");
          }
        } catch {
          // Ignore
        }
      }, 50).unref();
    } catch {
      try {
        term.process.kill("SIGKILL");
      } catch {
        // Ignored
      }
    }

    this.activeTerminals.delete(termId);
    this.agentManager.setTerminalCount(this.activeTerminals.size);
    return true;
  }

  public killAll(): void {
    for (const [id] of this.activeTerminals) {
      this.killTerminal(id);
    }
  }
}
