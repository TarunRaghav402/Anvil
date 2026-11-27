import React, { useEffect, useState } from "react";
import { FolderPlus, KeyRound, FolderOpen, Radio, AlertCircle, RefreshCw } from "lucide-react";
import {
  APP_NAME,
  PROJECT_ROLES,
  PROJECT_TEMPLATES,
  PROJECT_TEMPLATE_META,
  ROLE_LABELS,
  type ProjectRole,
  type ProjectTemplate,
} from "../../../appConfig";
import { api } from "../services/api";
import type { AnvilProject, AnvilUser } from "../types/anvil";
import { AnvilStudioBackdrop, AnvilWordmark } from "./AnvilLogo";
import { UserProfileMenu } from "./UserProfileMenu";

interface LobbyProps {
  user: AnvilUser;
  initialInviteCode: string | null;
  bannerNotice: string | null;
  onClearNotice: () => void;
  onOpenProject: (projectId: string, role: ProjectRole) => void;
  onSignOut: () => Promise<void>;
  onUserUpdated?: (updated: AnvilUser) => void;
}

export const Lobby: React.FC<LobbyProps> = ({
  user,
  initialInviteCode,
  bannerNotice,
  onClearNotice,
  onOpenProject,
  onSignOut,
  onUserUpdated,
}) => {
  const [projects, setProjects] = useState<AnvilProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [newProjectName, setNewProjectName] = useState("");
  const [newTemplate, setNewTemplate] = useState<ProjectTemplate>("canvas-game");
  const [creating, setCreating] = useState(false);

  const [sessionCode, setSessionCode] = useState(initialInviteCode ?? "");
  const [joinRole, setJoinRole] = useState<ProjectRole>("coder");
  const [joining, setJoining] = useState(false);

  const loadProjects = async () => {
    setLoading(true);
    try {
      const res = await api.listProjects();
      setProjects(res.projects);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load projects.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadProjects();
  }, []);

  useEffect(() => {
    if (initialInviteCode) {
      setSessionCode(initialInviteCode.toUpperCase());
    }
  }, [initialInviteCode]);

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjectName.trim()) return;
    setError(null);
    setCreating(true);
    try {
      const { project } = await api.createProject({
        name: newProjectName.trim(),
        template: newTemplate,
      });
      setNewProjectName("");
      onOpenProject(project.id, "coder");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create project.");
    } finally {
      setCreating(false);
    }
  };

  const handleJoinSession = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = sessionCode.trim().toUpperCase();
    if (!code) return;
    setError(null);
    setJoining(true);
    try {
      const res = await api.joinSession(code, joinRole);
      onOpenProject(res.projectId, res.role);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to join session.");
    } finally {
      setJoining(false);
    }
  };

  return (
    <div className="relative h-screen w-screen bg-[#101217] text-[#e2e8f0] flex flex-col font-sans select-none overflow-hidden">
      <AnvilStudioBackdrop />

      {/* Top Navbar */}
      <header className="relative z-20 h-12 bg-[#14171f]/85 backdrop-blur-md border-b border-[#252a35] px-5 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <AnvilWordmark size="sm" />
          <div className="h-4 w-px bg-[#282e3b]" />
          <span className="text-[11px] uppercase tracking-wider text-[#7b8799] font-medium">
            Cloud Studio Lobby
          </span>
        </div>
        <div className="flex items-center gap-3">
          <UserProfileMenu user={user} onSignOut={onSignOut} onUserUpdated={onUserUpdated} />
        </div>
      </header>

      <main className="relative z-10 flex-1 overflow-y-auto p-6 md:p-9 max-w-5xl w-full mx-auto">
        {bannerNotice && (
          <div className="mb-6 d2-card d2-card-warning px-4 py-3 flex items-center justify-between text-[12px] shadow-sm animate-in fade-in duration-200">
            <span>{bannerNotice}</span>
            <button
              type="button"
              onClick={onClearNotice}
              className="d2-pill d2-pill-ghost text-xs text-[#fde68a] px-2.5 py-0.5 ml-4 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {error && (
          <div className="mb-6 d2-card d2-card-danger px-4 py-3 flex items-center gap-2 text-[12px] shadow-sm animate-in fade-in duration-200">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
          {/* Join Active Session */}
          <section className="d2-panel d2-panel-hover p-6 flex flex-col justify-between group">
            <div>
              <div className="flex items-center gap-3 mb-2.5">
                <div className="p-2 rounded-xl bg-[#0ea5e9]/10 border border-[#0ea5e9]/25 text-[#38bdf8] group-hover:bg-[#0ea5e9]/18 transition-colors">
                  <KeyRound className="w-4 h-4" />
                </div>
                <h2 className="text-[14px] font-semibold text-white tracking-tight">Join Live Session</h2>
              </div>
              <p className="text-[12px] text-[#94a3b8] leading-relaxed mb-5">
                Enter a 6-character session code from your host and select your collaboration role tag.
              </p>
            </div>
            <form onSubmit={handleJoinSession} className="space-y-4">
              <div>
                <label className="block text-[11px] uppercase tracking-wider font-medium text-[#94a3b8] mb-1.5">
                  Session Code
                </label>
                <input
                  type="text"
                  maxLength={6}
                  required
                  value={sessionCode}
                  onChange={(e) => setSessionCode(e.target.value.toUpperCase())}
                  placeholder="e.g. K7M9P2"
                  className="w-full d2-input px-3.5 py-2.5 text-[14px] font-mono tracking-widest uppercase"
                />
              </div>

              <div>
                <label className="block text-[11px] uppercase tracking-wider font-medium text-[#94a3b8] mb-1.5">
                  Your Role Tag
                </label>
                <select
                  value={joinRole}
                  onChange={(e) => setJoinRole(e.target.value as ProjectRole)}
                  className="w-full d2-input px-3.5 py-2.5 text-[13px] cursor-pointer"
                >
                  {PROJECT_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                disabled={joining || sessionCode.trim().length !== 6}
                className="w-full d2-pill d2-pill-primary disabled:opacity-40 py-2.5 px-4 text-[13px] font-medium cursor-pointer"
              >
                {joining ? "Joining..." : "Join Session"}
              </button>
            </form>
          </section>

          {/* Create Cloud Project */}
          <section className="d2-panel d2-panel-hover p-6 flex flex-col justify-between group">
            <div>
              <div className="flex items-center gap-3 mb-2.5">
                <div className="p-2 rounded-xl bg-[#10b981]/10 border border-[#10b981]/25 text-[#34d399] group-hover:bg-[#10b981]/18 transition-colors">
                  <FolderPlus className="w-4 h-4" />
                </div>
                <h2 className="text-[14px] font-semibold text-white tracking-tight">New Cloud Project</h2>
              </div>
              <p className="text-[12px] text-[#94a3b8] leading-relaxed mb-5">
                Projects are stored entirely in {APP_NAME}&apos;s cloud SQL &amp; asset storage.
              </p>
            </div>
            <form onSubmit={handleCreateProject} className="space-y-4">
              <div>
                <label className="block text-[11px] uppercase tracking-wider font-medium text-[#94a3b8] mb-1.5">
                  Project Name
                </label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={newProjectName}
                  onChange={(e) => setNewProjectName(e.target.value)}
                  placeholder="e.g. Pixel Platformer"
                  className="w-full d2-input px-3.5 py-2.5 text-[13px]"
                />
              </div>

              <div>
                <label className="block text-[11px] uppercase tracking-wider font-medium text-[#94a3b8] mb-1.5">
                  Starter Files
                </label>
                <select
                  value={newTemplate}
                  onChange={(e) => setNewTemplate(e.target.value as ProjectTemplate)}
                  className="w-full d2-input px-3.5 py-2.5 text-[13px] cursor-pointer"
                >
                  {PROJECT_TEMPLATES.map((tpl) => (
                    <option key={tpl} value={tpl}>
                      {PROJECT_TEMPLATE_META[tpl].label}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                disabled={creating || !newProjectName.trim()}
                className="w-full d2-pill d2-pill-primary disabled:opacity-40 py-2.5 px-4 text-[13px] font-medium cursor-pointer"
              >
                {creating ? "Creating..." : "Create & Open Project"}
              </button>
            </form>
          </section>
        </div>

        {/* Existing Cloud Projects */}
        <section className="d2-panel overflow-hidden">
          <div className="px-5 py-3.5 bg-[#12151c]/70 border-b border-[#252a35] flex items-center justify-between">
            <span className="text-[12px] font-semibold uppercase tracking-wider text-[#cbd5e1] flex items-center gap-2">
              <FolderOpen className="w-3.5 h-3.5 text-[#38bdf8]" />
              Your Cloud Projects
            </span>
            <button
              type="button"
              onClick={() => void loadProjects()}
              className="d2-pill d2-pill-secondary text-[11px] flex items-center gap-1.5 px-3 py-1 cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${loading ? "animate-spin text-[#38bdf8]" : ""}`} />
              Refresh
            </button>
          </div>

          {loading ? (
            <div className="p-8 text-[12px] text-[#7b8799] text-center flex items-center justify-center gap-2">
              <RefreshCw className="w-4 h-4 animate-spin text-[#38bdf8]" />
              Loading your projects...
            </div>
          ) : projects.length === 0 ? (
            <div className="p-8 text-[12px] text-[#7b8799] text-center">
              No projects yet. Create one above or join an active session with a 6-character code.
            </div>
          ) : (
            <div className="divide-y divide-[#222731]">
              {projects.map((p) => (
                <div
                  key={p.id}
                  className="px-5 py-4 flex items-center justify-between gap-4 hover:bg-[#1a1f28]/80 transition-colors duration-150 group"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="text-[13px] font-semibold text-[#f1f5f9] group-hover:text-[#38bdf8] transition-colors truncate">
                        {p.name}
                      </span>
                      {p.ownerId === user.id ? (
                        <span className="text-[10px] px-2.5 py-0.5 rounded-full bg-[#0ea5e9]/12 border border-[#0ea5e9]/30 text-[#7dd3fc] font-medium">
                          Owner
                        </span>
                      ) : (
                        <span className="text-[10px] px-2.5 py-0.5 rounded-full bg-[#1e232d] border border-[#2d3340] text-[#cbd5e1] font-medium">
                          Member
                        </span>
                      )}
                      {p.activeSession?.status === "active" && (
                        <span className="inline-flex items-center gap-1.5 text-[10px] px-2.5 py-0.5 rounded-full bg-[#10b981]/15 border border-[#10b981]/35 text-[#34d399] font-mono">
                          <Radio className="w-3 h-3 animate-pulse" />
                          LIVE {p.activeSession.sessionCode}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#7b8799] mt-1 font-mono flex items-center gap-2">
                      <span>Branch: <span className="text-[#7dd3fc]">{p.defaultBranch}</span></span>
                      <span>•</span>
                      <span>Entry: <span className="text-[#cbd5e1]">{p.entryFile}</span></span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenProject(p.id, "coder")}
                    className="shrink-0 d2-pill d2-pill-primary px-4 py-1.5 text-[12px] font-medium flex items-center gap-1.5 cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    Open Workspace
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
};
