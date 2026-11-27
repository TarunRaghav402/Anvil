import React, { useEffect, useState } from "react";
import { GitBranch, UploadCloud, ShieldAlert, CheckCircle2, AlertCircle } from "lucide-react";
import { api } from "../services/api";
import type { AnvilProject } from "../types/anvil";

interface GitSidebarProps {
  project: AnvilProject;
  pushing: boolean;
  onPushed: (branch: string, originUrl: string) => void;
  onOpenOutput: () => void;
}

export const GitSidebar: React.FC<GitSidebarProps> = ({
  project,
  pushing,
  onPushed,
  onOpenOutput,
}) => {
  const [originUrl, setOriginUrl] = useState(project.githubOriginUrl ?? "");
  const [branch, setBranch] = useState(project.defaultBranch || "main");
  // PAT is kept strictly in component runtime memory only — never persisted
  const [pat, setPat] = useState("");
  const [commitMessage, setCommitMessage] = useState("");
  const [localBusy, setLocalBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    setOriginUrl(project.githubOriginUrl ?? "");
    setBranch(project.defaultBranch || "main");
  }, [project.id, project.githubOriginUrl, project.defaultBranch]);

  const busy = pushing || localBusy;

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
      onPushed(res.branch, res.originUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Commit & Push failed.");
    } finally {
      setLocalBusy(false);
    }
  };

  return (
    <div className="h-full flex flex-col bg-[#1c1d21] ide-panel-enter">
      <div className="h-8 px-3 flex items-center justify-between border-b border-[#2b2d34] shrink-0">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#8b8f99]">
          Source Control · GitHub
        </span>
        <GitBranch className="w-3.5 h-3.5 text-[#0a84ff]" />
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
            className="w-full ide-input px-2.5 py-1.5 text-[12px] font-mono"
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
            className="w-full ide-input px-2.5 py-1.5 text-[12px] font-mono"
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
            className="w-full ide-input px-2.5 py-1.5 text-[12px] font-mono"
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
            className="w-full ide-input px-2.5 py-1.5 text-[12px] resize-y"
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

        <button
          type="submit"
          disabled={busy || !originUrl.trim() || !pat.trim() || !commitMessage.trim()}
          className="w-full ide-btn ide-btn-primary disabled:opacity-50 py-1.5 px-3 text-[12px] font-medium flex items-center justify-center gap-2 cursor-pointer"
        >
          <UploadCloud className="w-3.5 h-3.5" />
          {busy ? "Pushing to GitHub..." : "Commit & Push"}
        </button>
      </form>
    </div>
  );
};
