import { execFile } from "child_process";
import fsSync from "fs";
import path from "path";
import { promisify } from "util";
import { LocalAgentManager } from "./localAgentManager";
import { LocalGitStatus } from "../shared/desktopTypes";

const execFileAsync = promisify(execFile);

export class LocalGitService {
  private agentManager: LocalAgentManager;

  constructor(agentManager: LocalAgentManager) {
    this.agentManager = agentManager;
  }

  private async runGit(
    projectDir: string,
    args: string[]
  ): Promise<{ stdout: string; stderr: string }> {
    this.agentManager.assertWithinRoot(projectDir);

    return execFileAsync("git", args, {
      cwd: projectDir,
      timeout: 30_000,
      maxBuffer: 5 * 1024 * 1024,
      windowsHide: true,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: "0",
      },
    });
  }

  public async getStatus(projectId: string): Promise<LocalGitStatus> {
    const projectDir = this.agentManager.getProjectDir(projectId);
    const gitDir = path.join(projectDir, ".git");

    if (!fsSync.existsSync(gitDir)) {
      return {
        isRepo: false,
        branch: "",
        clean: true,
        ahead: 0,
        behind: 0,
        modified: [],
        untracked: [],
        staged: [],
      };
    }

    try {
      // Get branch
      const branchRes = await this.runGit(projectDir, ["rev-parse", "--abbrev-ref", "HEAD"]).catch(
        () => ({ stdout: "main", stderr: "" })
      );
      const branch = branchRes.stdout.trim() || "main";

      // Get status porcelain
      const statusRes = await this.runGit(projectDir, ["status", "--porcelain=v1"]);
      const lines = statusRes.stdout.split("\n").filter((l) => l.trim().length > 0);

      const modified: string[] = [];
      const untracked: string[] = [];
      const staged: string[] = [];

      for (const line of lines) {
        const x = line[0];
        const y = line[1];
        const filePath = line.slice(3).trim();

        if (x === "?" && y === "?") {
          untracked.push(filePath);
        } else {
          if (x !== " " && x !== "?") {
            staged.push(filePath);
          }
          if (y !== " " && y !== "?") {
            modified.push(filePath);
          }
        }
      }

      // Check ahead / behind
      let ahead = 0;
      let behind = 0;
      try {
        const revListRes = await this.runGit(projectDir, [
          "rev-list",
          "--left-right",
          "--count",
          "HEAD...@{upstream}",
        ]);
        const counts = revListRes.stdout.trim().split(/\s+/);
        ahead = parseInt(counts[0] || "0", 10) || 0;
        behind = parseInt(counts[1] || "0", 10) || 0;
      } catch {
        // No upstream configured, default 0
      }

      return {
        isRepo: true,
        branch,
        clean: lines.length === 0,
        ahead,
        behind,
        modified,
        untracked,
        staged,
      };
    } catch {
      return {
        isRepo: true,
        branch: "unknown",
        clean: true,
        ahead: 0,
        behind: 0,
        modified: [],
        untracked: [],
        staged: [],
      };
    }
  }

  public async commit(
    projectId: string,
    message: string
  ): Promise<{ ok: boolean; sha?: string; error?: string }> {
    const projectDir = this.agentManager.getProjectDir(projectId);
    const cleanMsg = message.trim();

    if (!cleanMsg) {
      return { ok: false, error: "Commit message cannot be empty." };
    }

    try {
      await this.runGit(projectDir, ["add", "-A"]);
      await this.runGit(projectDir, ["commit", "-m", cleanMsg]);

      const revRes = await this.runGit(projectDir, ["rev-parse", "HEAD"]);
      const sha = revRes.stdout.trim();

      return { ok: true, sha };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, error: msg };
    }
  }

  public async push(
    projectId: string,
    remote = "origin",
    branch?: string
  ): Promise<{ ok: boolean; output?: string; error?: string }> {
    const projectDir = this.agentManager.getProjectDir(projectId);

    try {
      const args = ["push", remote];
      if (branch) {
        args.push(branch);
      }
      const res = await this.runGit(projectDir, args);
      return { ok: true, output: res.stdout || res.stderr };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, error: msg };
    }
  }

  public async pull(
    projectId: string,
    remote = "origin",
    branch?: string
  ): Promise<{ ok: boolean; output?: string; error?: string }> {
    const projectDir = this.agentManager.getProjectDir(projectId);

    try {
      const args = ["pull", remote];
      if (branch) {
        args.push(branch);
      }
      const res = await this.runGit(projectDir, args);
      return { ok: true, output: res.stdout || res.stderr };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, error: msg };
    }
  }
}
