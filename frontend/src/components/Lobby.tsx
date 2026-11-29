import React, { useCallback, useEffect, useState } from "react";
import {
  FolderPlus,
  KeyRound,
  FolderOpen,
  Radio,
  AlertCircle,
  RefreshCw,
  HardDrive,
  Cloud,
  Pencil,
  Trash2,
  Users,
  UserPlus,
  CheckCircle2,
  Unplug,
  X,
} from "lucide-react";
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
import type {
  AnvilProject,
  AnvilUser,
  AnvilWorkspace,
  AnvilWorkspaceMember,
  GoogleDriveStatus,
} from "../types/anvil";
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
  const [workspaces, setWorkspaces] = useState<AnvilWorkspace[]>([]);
  const [driveStatus, setDriveStatus] = useState<GoogleDriveStatus | null>(null);
  const [driveBusy, setDriveBusy] = useState(false);
  const [driveBanner, setDriveBanner] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [newWorkspaceName, setNewWorkspaceName] = useState("");
  const [creatingWorkspace, setCreatingWorkspace] = useState(false);

  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string>("");
  const [newProjectName, setNewProjectName] = useState("");
  const [newTemplate, setNewTemplate] = useState<ProjectTemplate>("canvas-game");
  const [creating, setCreating] = useState(false);

  const [renamingWsId, setRenamingWsId] = useState<string | null>(null);
  const [renamingWsName, setRenamingWsName] = useState("");
  const [membersWsId, setMembersWsId] = useState<string | null>(null);
  const [wsMembers, setWsMembers] = useState<AnvilWorkspaceMember[]>([]);
  const [inviteId, setInviteId] = useState("");
  const [inviteRole, setInviteRole] = useState<"editor" | "viewer">("editor");
  const [memberBusy, setMemberBusy] = useState(false);

  const [sessionCode, setSessionCode] = useState(initialInviteCode ?? "");
  const [joinRole, setJoinRole] = useState<ProjectRole>("coder");
  const [joining, setJoining] = useState(false);

  const loadLobbyData = useCallback(async () => {
    setLoading(true);
    try {
      const [wsRes, projRes, driveRes] = await Promise.allSettled([
        api.listWorkspaces(),
        api.listProjects(),
        api.getGoogleDriveStatus(),
      ]);

      const errors: string[] = [];

      if (wsRes.status === "fulfilled") {
        const fetchedWs = wsRes.value.workspaces;
        setWorkspaces(fetchedWs);
        const firstWritable = fetchedWs.find((w) => w.role !== "viewer") ?? fetchedWs[0];
        setSelectedWorkspaceId((curr) =>
          curr && fetchedWs.some((w) => w.id === curr)
            ? curr
            : firstWritable?.id ?? ""
        );
      } else {
        errors.push(
          wsRes.reason instanceof Error ? wsRes.reason.message : "Failed to load workspaces."
        );
      }

      if (projRes.status === "fulfilled") {
        setProjects(projRes.value.projects);
      } else {
        errors.push(
          projRes.reason instanceof Error ? projRes.reason.message : "Failed to load projects."
        );
      }

      if (driveRes.status === "fulfilled") {
        setDriveStatus(driveRes.value);
      } else {
        errors.push(
          driveRes.reason instanceof Error
            ? driveRes.reason.message
            : "Failed to check Google Drive status."
        );
      }

      setError(errors.length > 0 ? errors[0]! : null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const oauthState = params.get("driveOAuth");
    if (oauthState === "connected") {
      const email = params.get("driveEmail");
      setDriveBanner({
        kind: "success",
        text: email
          ? `Central Google Drive connected cleanly (${email}).`
          : "Central Google Drive connected cleanly.",
      });
      params.delete("driveOAuth");
      params.delete("driveEmail");
      const nextSearch = params.toString();
      window.history.replaceState({}, "", `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}`);
    } else if (oauthState === "error") {
      const reason = params.get("reason") || "Authorization failed.";
      setDriveBanner({ kind: "error", text: `Google Drive OAuth error: ${reason}` });
      params.delete("driveOAuth");
      params.delete("reason");
      const nextSearch = params.toString();
      window.history.replaceState({}, "", `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}`);
    }
    void loadLobbyData();
  }, [loadLobbyData, user.id]);

  useEffect(() => {
    if (initialInviteCode) {
      setSessionCode(initialInviteCode.toUpperCase());
    }
  }, [initialInviteCode]);

  const handleConnectDrive = async () => {
    setError(null);
    setDriveBusy(true);
    try {
      const { authorizeUrl } = await api.getGoogleDriveConnectUrl();
      window.location.assign(authorizeUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start Google Drive OAuth.");
      setDriveBusy(false);
    }
  };

  const handleDisconnectDrive = async () => {
    if (!window.confirm("Disconnect central personal Google Drive from Anvil?")) return;
    setError(null);
    setDriveBusy(true);
    try {
      await api.disconnectGoogleDrive();
      setDriveBanner({ kind: "success", text: "Google Drive disconnected." });
      await loadLobbyData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to disconnect Google Drive.");
    } finally {
      setDriveBusy(false);
    }
  };

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (driveStatus && !driveStatus.connected) {
      setError("Connect central Google Drive first before creating a workspace.");
      return;
    }
    if (!newWorkspaceName.trim()) {
      setError("Please enter a workspace name.");
      return;
    }
    setError(null);
    setCreatingWorkspace(true);
    try {
      const res = await api.createWorkspace(newWorkspaceName.trim());
      setNewWorkspaceName("");
      setSelectedWorkspaceId(res.workspace.id);
      setDriveBanner({
        kind: "success",
        text: `Workspace "${res.workspace.name}" created with an empty Google Drive root folder.`,
      });
      await loadLobbyData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create workspace.");
    } finally {
      setCreatingWorkspace(false);
    }
  };

  const handleRenameWorkspace = async (workspaceId: string) => {
    if (!renamingWsName.trim()) return;
    setError(null);
    try {
      await api.renameWorkspace(workspaceId, renamingWsName.trim());
      setRenamingWsId(null);
      setRenamingWsName("");
      await loadLobbyData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to rename workspace.");
    }
  };

  const handleDeleteWorkspace = async (workspaceId: string, name: string) => {
    if (
      !window.confirm(
        `Delete workspace "${name}" from Anvil?\n\nYour Google Drive folder and its files will NOT be deleted.`
      )
    ) {
      return;
    }
    setError(null);
    try {
      await api.deleteWorkspace(workspaceId);
      if (membersWsId === workspaceId) setMembersWsId(null);
      await loadLobbyData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete workspace.");
    }
  };

  const handleToggleWorkspaceMembers = async (workspaceId: string) => {
    if (membersWsId === workspaceId) {
      setMembersWsId(null);
      return;
    }
    setMembersWsId(workspaceId);
    setMemberBusy(true);
    try {
      const overview = await api.getWorkspaceOverview(workspaceId);
      setWsMembers(overview.members);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load workspace members.");
    } finally {
      setMemberBusy(false);
    }
  };

  const handleAddWorkspaceMember = async (e: React.FormEvent, workspaceId: string) => {
    e.preventDefault();
    if (!inviteId.trim()) {
      setError("Enter a team member's username or email.");
      return;
    }
    setMemberBusy(true);
    setError(null);
    try {
      const res = await api.addWorkspaceMember(workspaceId, inviteId.trim(), inviteRole);
      setWsMembers(res.members);
      setInviteId("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to invite team member.");
    } finally {
      setMemberBusy(false);
    }
  };

  const handleRemoveWorkspaceMember = async (workspaceId: string, userId: string) => {
    setMemberBusy(true);
    setError(null);
    try {
      await api.removeWorkspaceMember(workspaceId, userId);
      const overview = await api.getWorkspaceOverview(workspaceId);
      setWsMembers(overview.members);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove workspace member.");
    } finally {
      setMemberBusy(false);
    }
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWorkspaceId) {
      setError("Create a Google Drive workspace first in the New Workspace card, then create your project inside it.");
      return;
    }
    if (!newProjectName.trim()) {
      setError("Please enter a project name.");
      return;
    }
    setError(null);
    setCreating(true);
    try {
      const { project } = await api.createProjectInWorkspace(selectedWorkspaceId, {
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
    if (code.length !== 6) {
      setError("Enter a valid 6-character session code to join a live session.");
      return;
    }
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
            Google Drive Workspace Lobby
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

        {driveBanner && (
          <div
            className={`mb-5 ide-card px-4 py-2.5 flex items-center justify-between text-[12px] ${
              driveBanner.kind === "success" ? "ide-card-success" : "ide-card-danger"
            }`}
          >
            <span className="flex items-center gap-2">
              {driveBanner.kind === "success" ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              {driveBanner.text}
            </span>
            <button
              type="button"
              onClick={() => setDriveBanner(null)}
              className="ide-btn ide-btn-ghost h-6 px-2 text-[11px] ml-4 cursor-pointer"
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

        {/* Central Google Drive Status & Admin OAuth Connection Bar */}
        <section className="mb-5 ide-window px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          {driveStatus ? (
            <>
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`w-8 h-8 flex items-center justify-center rounded-[5px] border shrink-0 ${
                    driveStatus.connected
                      ? "bg-[#30d158]/12 border-[#30d158]/30 text-[#6ee799]"
                      : "bg-[#23252c] border-[#323540] text-[#8b8f99]"
                  }`}
                >
                  <HardDrive className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[12.5px] font-semibold text-white">Central Google Drive Storage</span>
                    <span
                      className={`text-[10px] px-1.5 py-0.5 ide-badge font-medium ${
                        driveStatus.connected
                          ? "bg-[#30d158]/15 border border-[#30d158]/35 text-[#6ee799]"
                          : "bg-[#ff9f0a]/15 border border-[#ff9f0a]/35 text-[#ffd180]"
                      }`}
                    >
                      {driveStatus.connected ? "Connected" : driveStatus.configured ? "Not Connected" : "Setup Required"}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#8b8f99] truncate">
                    {driveStatus.connected
                      ? `Personal account: ${driveStatus.connectedEmail ?? "Connected Google Drive"} · Shared across all team workspaces via secure backend OAuth.`
                      : driveStatus.configured
                      ? driveStatus.isAdmin
                        ? "Click Connect Google Drive to authorize your personal Google account once for all workspaces."
                        : "Waiting for an Admin to connect the central Google Drive account."
                      : "Missing GOOGLE_DRIVE_CLIENT_ID / GOOGLE_DRIVE_CLIENT_SECRET in backend .env."}
                  </p>
                </div>
              </div>

              {driveStatus.isAdmin && (
                <div className="flex items-center gap-2 shrink-0">
                  {driveStatus.connected ? (
                    <>
                      <button
                        type="button"
                        disabled={driveBusy || !driveStatus.configured}
                        onClick={() => void handleConnectDrive()}
                        className="ide-btn ide-btn-secondary h-8 px-3 text-[11.5px] cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                        Reconnect Drive
                      </button>
                      <button
                        type="button"
                        disabled={driveBusy}
                        onClick={() => void handleDisconnectDrive()}
                        className="ide-btn ide-btn-ghost h-8 px-3 text-[11.5px] text-[#ff7b72] hover:bg-[#da3633]/20 cursor-pointer"
                      >
                        <Unplug className="w-3.5 h-3.5 shrink-0" />
                        Disconnect
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={driveBusy || !driveStatus.configured}
                      onClick={() => void handleConnectDrive()}
                      className="ide-btn ide-btn-primary disabled:opacity-50 h-8 px-3.5 text-[12px] cursor-pointer"
                    >
                      <Cloud className="w-3.5 h-3.5 shrink-0" />
                      {driveBusy ? "Redirecting..." : "Connect Google Drive"}
                    </button>
                  )}
                </div>
              )}
            </>
          ) : (
            <>
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 flex items-center justify-center rounded-[5px] border bg-[#23252c] border-[#323540] text-[#8b8f99] shrink-0">
                  <HardDrive className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-[12.5px] font-semibold text-white">Central Google Drive Storage</div>
                  <p className="text-[11px] text-[#8b8f99] truncate">
                    {loading ? "Checking Google Drive connection..." : "Unable to load Google Drive status."}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={loading}
                onClick={() => void loadLobbyData()}
                className="ide-btn ide-btn-secondary h-8 px-3 text-[11.5px] cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${loading ? "animate-spin text-[#0a84ff]" : ""}`} />
                {loading ? "Checking..." : "Retry"}
              </button>
            </>
          )}
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 mb-6">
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
                disabled={joining}
                className="w-full ide-btn ide-btn-primary disabled:opacity-50 h-9 px-4 text-[12.5px] cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5 shrink-0" />
                {joining ? "Joining..." : "Join Session"}
              </button>
            </form>
          </section>

          {/* Create Google Drive-Backed Workspace */}
          <section className="ide-window ide-window-hover p-5 flex flex-col justify-between group">
            <div>
              <div className="flex items-center gap-2.5 mb-2">
                <div className="w-7 h-7 flex items-center justify-center rounded-[5px] bg-[#0a84ff]/12 border border-[#0a84ff]/30 text-[#6cb6ff] shrink-0">
                  <HardDrive className="w-4 h-4" />
                </div>
                <h2 className="text-[13px] font-semibold text-white tracking-tight">New Workspace</h2>
              </div>
              <p className="text-[12px] text-[#8b8f99] leading-relaxed mb-4">
                Creates one empty root folder in central Google Drive named identically to the workspace.
              </p>
            </div>
            <form onSubmit={handleCreateWorkspace} className="space-y-3.5">
              <div>
                <label className="block text-[10px] uppercase tracking-wider font-semibold text-[#8b8f99] mb-1.5">
                  Workspace Name
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={newWorkspaceName}
                  onChange={(e) => setNewWorkspaceName(e.target.value)}
                  placeholder="e.g. Portfolio Website"
                  className="w-full ide-input h-9 px-3 text-[12.5px]"
                />
              </div>

              <button
                type="submit"
                disabled={creatingWorkspace || (driveStatus !== null && !driveStatus.connected)}
                title={
                  driveStatus && !driveStatus.connected
                    ? "Connect Google Drive first (Admin action)"
                    : "Create empty Google Drive workspace folder"
                }
                className="w-full ide-btn ide-btn-primary disabled:opacity-50 h-9 px-4 text-[12.5px] cursor-pointer"
              >
                <HardDrive className="w-3.5 h-3.5 shrink-0" />
                {creatingWorkspace
                  ? "Creating..."
                  : driveStatus && !driveStatus.connected
                  ? "Connect Drive First"
                  : "Create Workspace"}
              </button>
            </form>
          </section>

          {/* Create Project inside Drive-Backed Workspace */}
          <section className="ide-window ide-window-hover p-5 flex flex-col justify-between group">
            <div>
              <div className="flex items-center gap-2.5 mb-2">
                <div className="w-7 h-7 flex items-center justify-center rounded-[5px] bg-[#30d158]/12 border border-[#30d158]/30 text-[#6ee799] shrink-0">
                  <FolderPlus className="w-4 h-4" />
                </div>
                <h2 className="text-[13px] font-semibold text-white tracking-tight">New Project on Drive</h2>
              </div>
              <p className="text-[12px] text-[#8b8f99] leading-relaxed mb-4">
                Every {APP_NAME} project belongs to a Google Drive-backed workspace. Explicit files &amp; saves store directly in Drive.
              </p>
            </div>
            <form onSubmit={handleCreateProject} className="space-y-3">
              <div>
                <label className="block text-[10px] uppercase tracking-wider font-semibold text-[#8b8f99] mb-1">
                  Google Drive Workspace
                </label>
                <select
                  value={selectedWorkspaceId}
                  onChange={(e) => setSelectedWorkspaceId(e.target.value)}
                  className="w-full ide-input h-9 px-3 text-[12px] cursor-pointer"
                >
                  {workspaces.length === 0 ? (
                    <option value="">Create a Workspace first (Drive required)</option>
                  ) : (
                    workspaces.map((ws) => (
                      <option key={ws.id} value={ws.id}>
                        {ws.name} ({ws.role ?? "member"})
                      </option>
                    ))
                  )}
                </select>
                {workspaces.length === 0 && (
                  <p className="mt-1 text-[10.5px] text-[#ffd180]">
                    Create a workspace in the card to the left first.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-[10px] uppercase tracking-wider font-semibold text-[#8b8f99] mb-1">
                  Project Name
                </label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={newProjectName}
                  onChange={(e) => setNewProjectName(e.target.value)}
                  placeholder="e.g. Web Client"
                  className="w-full ide-input h-9 px-3 text-[12.5px]"
                />
              </div>

              <div>
                <label className="block text-[10px] uppercase tracking-wider font-semibold text-[#8b8f99] mb-1">
                  Starter Files
                </label>
                <select
                  value={newTemplate}
                  onChange={(e) => setNewTemplate(e.target.value as ProjectTemplate)}
                  className="w-full ide-input h-9 px-3 text-[12px] cursor-pointer"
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
                disabled={creating}
                className="w-full ide-btn ide-btn-primary disabled:opacity-50 h-9 px-4 text-[12.5px] cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5 shrink-0" />
                {creating ? "Creating..." : "Create & Open Project"}
              </button>
            </form>
          </section>
        </div>

        {/* Shared Google Drive Workspaces */}
        <section className="ide-window overflow-hidden mb-6">
          <div className="h-11 px-4 bg-[#18191d] border-b border-[#2b2d34] flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#d4d6dc] flex items-center gap-2">
              <HardDrive className="w-3.5 h-3.5 text-[#30d158]" />
              Team Workspaces
            </span>
            <button
              type="button"
              onClick={() => void loadLobbyData()}
              className="ide-btn ide-btn-secondary h-7 px-3 text-[11px] cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 shrink-0 ${loading ? "animate-spin text-[#0a84ff]" : ""}`} />
              Refresh
            </button>
          </div>

          {loading && workspaces.length === 0 ? (
            <div className="p-6 text-[12px] text-[#71747e] text-center flex items-center justify-center gap-2">
              <RefreshCw className="w-4 h-4 animate-spin text-[#0a84ff]" />
              Loading your workspaces...
            </div>
          ) : workspaces.length === 0 ? (
            <div className="p-6 text-[12px] text-[#71747e] text-center">
              No workspaces yet. Connect Google Drive (Admin) and create a workspace above.
            </div>
          ) : (
            <div className="divide-y divide-[#25272d]">
              {workspaces.map((ws) => {
                const wsProjects = projects.filter((p) => p.workspaceId === ws.id);
                const isWsOwner = ws.ownerId === user.id || ws.role === "owner";
                return (
                  <div key={ws.id} className="p-4 space-y-3 hover:bg-[#1c1e24] transition-colors">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        {renamingWsId === ws.id ? (
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={renamingWsName}
                              onChange={(e) => setRenamingWsName(e.target.value)}
                              className="ide-input h-7 px-2.5 text-[12.5px] max-w-xs"
                            />
                            <button
                              type="button"
                              onClick={() => void handleRenameWorkspace(ws.id)}
                              className="ide-btn ide-btn-primary h-7 px-2.5 text-[11px] cursor-pointer"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setRenamingWsId(null)}
                              className="ide-btn ide-btn-ghost h-7 px-2 text-[11px] cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[13.5px] font-semibold text-white">{ws.name}</span>
                            <span className="text-[10px] px-1.5 py-0.5 ide-badge bg-[#0a84ff]/12 border border-[#0a84ff]/35 text-[#6cb6ff] capitalize">
                              {ws.role ?? (isWsOwner ? "owner" : "member")}
                            </span>
                            {ws.googleDriveFolderId && (
                              <span className="text-[10px] px-1.5 py-0.5 ide-badge bg-[#30d158]/12 border border-[#30d158]/35 text-[#6ee799]">
                                Drive Root Linked
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      {isWsOwner && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingWsId(ws.id);
                              setRenamingWsName(ws.name);
                            }}
                            title="Rename Workspace & Drive Folder"
                            className="ide-btn ide-btn-secondary h-7 px-2.5 text-[11px] cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                            Rename
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleWorkspaceMembers(ws.id)}
                            title="Manage Team Access & Roles"
                            className="ide-btn ide-btn-secondary h-7 px-2.5 text-[11px] cursor-pointer"
                          >
                            <Users className="w-3 h-3" />
                            Team
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteWorkspace(ws.id, ws.name)}
                            title="Delete Workspace from Anvil (Preserves Drive contents)"
                            className="ide-btn ide-btn-ghost h-7 px-2 text-[11px] text-[#ff7b72] hover:bg-[#da3633]/20 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    {membersWsId === ws.id && (
                      <div className="ide-card p-3 space-y-2.5 bg-[#15161a]">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#8b8f99]">
                            Workspace Members
                          </span>
                          <button
                            type="button"
                            onClick={() => setMembersWsId(null)}
                            className="ide-btn ide-btn-ghost h-5 w-5 p-0 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                        <form
                          onSubmit={(e) => void handleAddWorkspaceMember(e, ws.id)}
                          className="flex flex-wrap items-center gap-2"
                        >
                          <input
                            type="text"
                            placeholder="Username or email"
                            value={inviteId}
                            onChange={(e) => setInviteId(e.target.value)}
                            className="ide-input h-7 px-2.5 text-[11.5px] flex-1 min-w-[160px]"
                          />
                          <select
                            value={inviteRole}
                            onChange={(e) => setInviteRole(e.target.value as "editor" | "viewer")}
                            className="ide-input h-7 px-2 text-[11.5px] cursor-pointer"
                          >
                            <option value="editor">Editor</option>
                            <option value="viewer">Viewer (Read-only)</option>
                          </select>
                          <button
                            type="submit"
                            disabled={memberBusy}
                            className="ide-btn ide-btn-primary disabled:opacity-50 h-7 px-2.5 text-[11px] cursor-pointer"
                          >
                            <UserPlus className="w-3 h-3" />
                            Invite
                          </button>
                        </form>
                        <div className="divide-y divide-[#25272d]">
                          {wsMembers.map((m) => (
                            <div key={m.userId} className="py-1.5 flex items-center justify-between text-[11.5px]">
                              <span>
                                <span className="text-white font-medium">{m.user?.username ?? m.userId}</span>{" "}
                                <span className="text-[#71747e]">({m.role})</span>
                              </span>
                              {m.userId !== ws.ownerId && (
                                <button
                                  type="button"
                                  onClick={() => void handleRemoveWorkspaceMember(ws.id, m.userId)}
                                  className="text-[11px] text-[#ff7b72] hover:underline cursor-pointer"
                                >
                                  Remove
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {wsProjects.length > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        {wsProjects.map((proj) => (
                          <button
                            key={proj.id}
                            type="button"
                            onClick={() => onOpenProject(proj.id, ws.role === "viewer" ? "tester" : "coder")}
                            className="ide-btn ide-btn-secondary h-7 px-3 text-[11.5px] cursor-pointer"
                          >
                            <FolderOpen className="w-3 h-3 text-[#6cb6ff]" />
                            {proj.name}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[11px] text-[#71747e]">
                        No projects in this workspace yet. Select "{ws.name}" under New Project on Drive above.
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Drive-Backed Projects */}
        <section className="ide-window overflow-hidden">
          <div className="h-11 px-4 bg-[#18191d] border-b border-[#2b2d34] flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#d4d6dc] flex items-center gap-2">
              <FolderOpen className="w-3.5 h-3.5 text-[#0a84ff]" />
              Your Drive Projects
            </span>
            <button
              type="button"
              onClick={() => void loadLobbyData()}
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
                      {p.workspaceId && (
                        <span className="text-[10px] px-1.5 py-0.5 ide-badge bg-[#30d158]/12 border border-[#30d158]/35 text-[#6ee799] font-medium">
                          {workspaces.find((w) => w.id === p.workspaceId)?.name ?? "Drive Workspace"}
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
