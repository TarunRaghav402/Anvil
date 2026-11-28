import React, { useEffect, useState } from "react";
import { GitBranch, UploadCloud, Download, RefreshCw, ShieldAlert, CheckCircle2, AlertCircle } from "lucide-react";
import { api } from "../services/api";
import type { AnvilProject, GitStatusResult } from "../types/anvil";

interface GitSidebarProps {
  project: AnvilProject;
  pushing: boolean;
  isReadOnly?: boolean;
  onPushed: (branch: string, originUrl: string) => void;
  onPulled?: (branch: string, originUrl: string) => void;
  onOpenOutput: () => void;
}

export const GitSidebar: React.FC<GitSidebarProps> = ({
  project,
  pushing,
  isReadOnly = false,
  onPushed,
  onPulled,
  onOpenOutput,
}) => {
  const [originUrl, setOriginUrl] = useState(project.githubOriginUrl ?? "");
  const [branch, setBranch] = useState(project.defaultBranch || "main");
  // PAT is kept strictly in component runtime memory only — never persisted
  const [pat, setPat] = useState("");
  const [commitMessage, setCommitMessage] = useState("");
  const [localBusy, setLocalBusy] = useState(false);
  const [statusResult, setStatusResult] = useState<GitStatusResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    setOriginUrl(project.githubOriginUrl ?? "");
    setBranch(project.defaultBranch || "main");
  }, [project.id, project.githubOriginUrl, project.defaultBranch]);

  const busy = pushing || localBusy;

  const handleCheckStatus = async () => {
    if (!originUrl.trim()) return;
    setError(null);
    setSuccess(null);
    setLocalBusy(true);
    try {
      const res = await api.getGitStatus(project.id, {
        originUrl: originUrl.trim(),
        branch: branch.trim() || "main",
        pat: pat.trim() || undefined,
      });
      setStatusResult(res);
      setSuccess(res.summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to fetch Git status.");
    } finally {
      setLocalBusy(false);
    }
  };

  const handlePull = async () => {
    if (!originUrl.trim()) return;
    setError(null);
    setSuccess(null);
    onOpenOutput();
    setLocalBusy(true);
    try {
      const res = await api.pullFromGit(project.id, {
        originUrl: originUrl.trim(),
        branch: branch.trim() || "main",
        pat: pat.trim() || undefined,
      });
      setSuccess(res.message);
      setStatusResult(null);
      onPulled?.(res.branch, res.originUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Git pull failed.");
    } finally {
      setLocalBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    onOpenOutput();
    setLocalBusy(true);
    try {
      const res = await api.commitAndPush(project.id, {
        originUrl: originUrl.trim(),
        branch: branch.trim() || "main",
        pat: pat.trim(),
        commitMessage: commitMessage.trim(),
      });
      setSuccess(res.message);
      setCommitMessage("");
      setStatusResult(null);
      onPushed(res.branch, res.originUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Commit & Push failed.");
    } finally {
      setLocalBusy(false);
    }
  };

  return (
    <div className="h-full flex flex-col bg-[#1c1d21] ide-panel-enter">
      <div className="h-9 px-3 flex items-center justify-between border-b border-[#2b2d34] shrink-0">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#8b8f99]">
          Source Control · GitHub
        </span>
        <GitBranch className="w-3.5 h-3.5 text-[#0a84ff] shrink-0" />
      </div>

      <form onSubmit={handleSubmit} className="p-3.5 space-y-3 overflow-y-auto flex-1">
        <div>
          <label className="block text-[10px] uppercase tracking-wider font-semibold text-[#8b8f99] mb-1">
            GitHub Origin URL
          </label>
          <input
            type="url"
            required
            value={originUrl}
            onChange={(e) => setOriginUrl(e.target.value)}
            placeholder="https://github.com/org/repo.git"
            className="w-full ide-input h-8 px-2.5 text-[12px] font-mono"
          />
        </div>

        <div>
          <label className="block text-[10px] uppercase tracking-wider font-semibold text-[#8b8f99] mb-1">
            Branch
          </label>
          <input
            type="text"
            required
            value={branch}
            onChange={(e) => setBranch(e.target.value)}
            placeholder="main"
            className="w-full ide-input h-8 px-2.5 text-[12px] font-mono"
          />
        </div>

        <div>
          <label className="block text-[10px] uppercase tracking-wider font-semibold text-[#8b8f99] mb-1">
            Personal Access Token (PAT)
          </label>
          <input
            type="password"
            required
            autoComplete="off"
            value={pat}
            onChange={(e) => setPat(e.target.value)}
            placeholder="ghp_... or github_pat_..."
            className="w-full ide-input h-8 px-2.5 text-[12px] font-mono"
          />
          <p className="mt-1.5 text-[10px] text-[#71747e] flex items-start gap-1 leading-snug">
            <ShieldAlert className="w-3 h-3 shrink-0 mt-0.5 text-[#ff9f0a]" />
            <span>
              Kept in browser memory only for this push. Never saved to SQL, disk, or logs.
            </span>
          </p>
        </div>

        <div>
          <label className="block text-[10px] uppercase tracking-wider font-semibold text-[#8b8f99] mb-1">
            Commit Message
          </label>
          <textarea
            required
            rows={3}
            value={commitMessage}
            onChange={(e) => setCommitMessage(e.target.value)}
            placeholder="Describe your team's changes..."
            className="w-full ide-input px-2.5 py-2 text-[12px] min-h-[76px] resize-y"
          />
        </div>

        {error && (
          <div className="flex items-start gap-2 ide-card ide-card-danger px-3 py-2 text-[11px] leading-snug">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {success && (
          <div className="flex items-start gap-2 ide-card ide-card-success px-3 py-2 text-[11px] leading-snug">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{success}</span>
          </div>
        )}

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={busy || !originUrl.trim()}
            onClick={() => void handleCheckStatus()}
            className="flex-1 ide-btn ide-btn-secondary disabled:opacity-50 h-7 px-2.5 text-[11px] cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 shrink-0 ${localBusy ? "animate-spin" : ""}`} />
            Git Status
          </button>
          <button
            type="button"
            disabled={busy || isReadOnly || !originUrl.trim()}
            onClick={() => void handlePull()}
            className="flex-1 ide-btn ide-btn-secondary disabled:opacity-50 h-7 px-2.5 text-[11px] cursor-pointer"
          >
            <Download className="w-3 h-3 shrink-0" />
            Git Pull
          </button>
        </div>

        {statusResult && statusResult.changes.length > 0 && (
          <div className="ide-card px-2.5 py-2 space-y-1 max-h-32 overflow-y-auto text-[11px] font-mono">
            {statusResult.changes.slice(0, 20).map((c) => (
              <div key={`${c.status}-${c.path}`} className="flex items-center gap-2 truncate">
                <span className="text-[#ffd180] w-5 shrink-0">{c.status}</span>
                <span className="text-[#d4d6dc] truncate">{c.path}</span>
              </div>
            ))}
          </div>
        )}

        <button
          type="submit"
          disabled={busy || isReadOnly || !originUrl.trim() || !pat.trim() || !commitMessage.trim()}
          className="w-full ide-btn ide-btn-primary disabled:opacity-50 h-8 px-3 text-[12px] cursor-pointer"
        >
          <UploadCloud className="w-3.5 h-3.5 shrink-0" />
          {busy ? "Working..." : isReadOnly ? "Read-Only Viewer" : "Git Add, Commit & Push"}
        </button>
      </form>
    </div>
  );
};
