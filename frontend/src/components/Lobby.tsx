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
    <div className="relative h-screen w-screen bg-[#141518] text-[#ededef] flex flex-col font-sans select-none overflow-hidden">
      <AnvilStudioBackdrop />

      {/* Top IDE Toolbar */}
      <header className="relative z-20 h-11 bg-[#18191d] border-b border-[#2b2d34] px-5 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <AnvilWordmark size="sm" />
          <div className="h-4 w-px bg-[#2b2d34]" />
          <span className="text-[11px] uppercase tracking-wider text-[#8b8f99] font-medium">
            Cloud Workspace Lobby
          </span>
        </div>
        <div className="flex items-center gap-3">
          <UserProfileMenu user={user} onSignOut={onSignOut} onUserUpdated={onUserUpdated} />
        </div>
      </header>

      <main className="relative z-10 flex-1 overflow-y-auto p-6 md:p-8 max-w-5xl w-full mx-auto ide-panel-enter">
        {bannerNotice && (
          <div className="mb-5 ide-card ide-card-warning px-4 py-2.5 flex items-center justify-between text-[12px]">
            <span>{bannerNotice}</span>
            <button
              type="button"
              onClick={onClearNotice}
              className="ide-btn ide-btn-ghost h-6 px-2.5 text-[11px] text-[#ffd180] ml-4 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {error && (
          <div className="mb-5 ide-card ide-card-danger px-4 py-2.5 flex items-center gap-2 text-[12px]">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mb-6">
          {/* Join Active Session */}
          <section className="ide-window ide-window-hover p-5 flex flex-col justify-between group">
            <div>
              <div className="flex items-center gap-2.5 mb-2">
                <div className="w-7 h-7 flex items-center justify-center rounded-[5px] bg-[#0a84ff]/12 border border-[#0a84ff]/30 text-[#6cb6ff] shrink-0">
                  <KeyRound className="w-4 h-4" />
                </div>
                <h2 className="text-[13px] font-semibold text-white tracking-tight">Join Live Session</h2>
              </div>
              <p className="text-[12px] text-[#8b8f99] leading-relaxed mb-4 md:min-h-[38px]">
                Enter a 6-character session code from your host and select your collaboration role tag.
              </p>
            </div>
            <form onSubmit={handleJoinSession} className="space-y-3.5">
              <div>
                <label className="block text-[10px] uppercase tracking-wider font-semibold text-[#8b8f99] mb-1.5">
                  Session Code
                </label>
                <input
                  type="text"
                  maxLength={6}
                  required
                  value={sessionCode}
                  onChange={(e) => setSessionCode(e.target.value.toUpperCase())}
                  placeholder="e.g. K7M9P2"
                  className="w-full ide-input h-9 px-3 text-[12.5px] font-mono tracking-widest uppercase"
                />
              </div>

              <div>
                <label className="block text-[10px] uppercase tracking-wider font-semibold text-[#8b8f99] mb-1.5">
                  Your Role Tag
                </label>
                <select
                  value={joinRole}
                  onChange={(e) => setJoinRole(e.target.value as ProjectRole)}
                  className="w-full ide-input h-9 px-3 text-[12.5px] cursor-pointer"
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
                className="w-full ide-btn ide-btn-primary disabled:opacity-40 h-9 px-4 text-[12.5px] cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5 shrink-0" />
                {joining ? "Joining..." : "Join Session"}
              </button>
            </form>
          </section>

          {/* Create Cloud Project */}
          <section className="ide-window ide-window-hover p-5 flex flex-col justify-between group">
            <div>
              <div className="flex items-center gap-2.5 mb-2">
                <div className="w-7 h-7 flex items-center justify-center rounded-[5px] bg-[#30d158]/12 border border-[#30d158]/30 text-[#6ee799] shrink-0">
                  <FolderPlus className="w-4 h-4" />
                </div>
                <h2 className="text-[13px] font-semibold text-white tracking-tight">New Cloud Project</h2>
              </div>
              <p className="text-[12px] text-[#8b8f99] leading-relaxed mb-4 md:min-h-[38px]">
                Projects are stored entirely in {APP_NAME}&apos;s cloud SQL &amp; asset storage.
              </p>
            </div>
            <form onSubmit={handleCreateProject} className="space-y-3.5">
              <div>
                <label className="block text-[10px] uppercase tracking-wider font-semibold text-[#8b8f99] mb-1.5">
                  Project Name
                </label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={newProjectName}
                  onChange={(e) => setNewProjectName(e.target.value)}
                  placeholder="e.g. Pixel Platformer"
                  className="w-full ide-input h-9 px-3 text-[12.5px]"
                />
              </div>

              <div>
                <label className="block text-[10px] uppercase tracking-wider font-semibold text-[#8b8f99] mb-1.5">
                  Starter Files
                </label>
                <select
                  value={newTemplate}
                  onChange={(e) => setNewTemplate(e.target.value as ProjectTemplate)}
                  className="w-full ide-input h-9 px-3 text-[12.5px] cursor-pointer"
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
                className="w-full ide-btn ide-btn-primary disabled:opacity-40 h-9 px-4 text-[12.5px] cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5 shrink-0" />
                {creating ? "Creating..." : "Create & Open Project"}
              </button>
            </form>
          </section>
        </div>

        {/* Existing Cloud Projects */}
        <section className="ide-window overflow-hidden">
          <div className="h-11 px-4 bg-[#18191d] border-b border-[#2b2d34] flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#d4d6dc] flex items-center gap-2">
              <FolderOpen className="w-3.5 h-3.5 text-[#0a84ff]" />
              Your Cloud Projects
            </span>
            <button
              type="button"
              onClick={() => void loadProjects()}
              className="ide-btn ide-btn-secondary h-7 px-3 text-[11px] cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 shrink-0 ${loading ? "animate-spin text-[#0a84ff]" : ""}`} />
              Refresh
            </button>
          </div>

          {loading ? (
            <div className="p-8 text-[12px] text-[#71747e] text-center flex items-center justify-center gap-2">
              <RefreshCw className="w-4 h-4 animate-spin text-[#0a84ff]" />
              Loading your projects...
            </div>
          ) : projects.length === 0 ? (
            <div className="p-8 text-[12px] text-[#71747e] text-center">
              No projects yet. Create one above or join an active session with a 6-character code.
            </div>
          ) : (
            <div className="divide-y divide-[#25272d]">
              {projects.map((p) => (
                <div
                  key={p.id}
                  className="px-4 py-3 flex items-center justify-between gap-4 hover:bg-[#23252c] transition-colors duration-120 group"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[13px] font-semibold text-[#ededef] group-hover:text-[#6cb6ff] transition-colors truncate">
                        {p.name}
                      </span>
                      {p.ownerId === user.id ? (
                        <span className="text-[10px] px-1.5 py-0.5 ide-badge bg-[#0a84ff]/12 border border-[#0a84ff]/35 text-[#6cb6ff] font-medium">
                          Owner
                        </span>
                      ) : (
                        <span className="text-[10px] px-1.5 py-0.5 ide-badge bg-[#23252c] border border-[#323540] text-[#d4d6dc] font-medium">
                          Member
                        </span>
                      )}
                      {p.activeSession?.status === "active" && (
                        <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 ide-badge bg-[#30d158]/15 border border-[#30d158]/35 text-[#6ee799] font-mono">
                          <Radio className="w-3 h-3 animate-pulse" />
                          LIVE {p.activeSession.sessionCode}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#71747e] mt-0.5 font-mono flex items-center gap-2">
                      <span>Branch: <span className="text-[#6cb6ff]">{p.defaultBranch}</span></span>
                      <span>•</span>
                      <span>Entry: <span className="text-[#d4d6dc]">{p.entryFile}</span></span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenProject(p.id, "coder")}
                    className="shrink-0 ide-btn ide-btn-primary h-8 px-3.5 text-[12px] cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5 shrink-0" />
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
