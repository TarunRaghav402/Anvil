import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  Check,
  Cloud,
  Copy,
  Files,
  Folder,
  GitBranch,
  History,
  MessageSquare,
  PanelRight,
  Play,
  Radio,
  RefreshCw,
  Save,
  Search,
  Square,
  SquareTerminal,
  Terminal,
  Users,
  X,
} from "lucide-react";
import { APP_NAME, ROLE_LABELS, type ProjectRole } from "../../../appConfig";
import { API_BASE, api, getIdToken } from "../services/api";
import type {
  AnvilComment,
  AnvilProject,
  AnvilProjectMember,
  AnvilProjectNode,
  AnvilSession,
  AnvilUser,
  AnvilWorkspace,
  DriveRevision,
  GitLogEntry,
  OnlinePresenceEntry,
  ProblemEntry,
} from "../types/anvil";
import { AnvilWordmark } from "./AnvilLogo";
import { CollaborativeEditor } from "./CollaborativeEditor";
import { CollaboratorsSidebar } from "./CollaboratorsSidebar";
import { CommentsView } from "./CommentsView";
import { ExplorerSidebar } from "./ExplorerSidebar";
import { GitSidebar } from "./GitSidebar";
import { LivePreviewPane } from "./LivePreviewPane";
import { QuickOpenModal } from "./QuickOpenModal";
import { TerminalView } from "./TerminalView";
import { UserProfileMenu } from "./UserProfileMenu";
import { buildRunCommandForFile } from "../utils/terminalAnsi";

interface WorkspaceProps {
  projectId: string;
  initialRole: ProjectRole;
  user: AnvilUser;
  onExitToLobby: (notice?: string) => void;
  onSignOut: () => Promise<void>;
  onUserUpdated?: (updated: AnvilUser) => void;
}

type SidebarTab = "explorer" | "git" | "comments" | "collaborators";
type BottomTab = "terminal" | "output" | "comments" | "problems";

export const Workspace: React.FC<WorkspaceProps> = ({
  projectId,
  initialRole,
  user,
  onExitToLobby,
  onSignOut,
  onUserUpdated,
}) => {
  const [loading, setLoading] = useState(true);
  const [project, setProject] = useState<AnvilProject | null>(null);
  const [workspace, setWorkspace] = useState<AnvilWorkspace | null>(null);
  const [workspaceRole, setWorkspaceRole] = useState<string | null>(null);
  const [isOwner, setIsOwner] = useState(false);
  const [driveSyncing, setDriveSyncing] = useState(false);
  const [resolvingConflict, setResolvingConflict] = useState<"push_local" | "pull_remote" | null>(null);
  const [driveConflicts, setDriveConflicts] = useState<Array<{
    nodeId: string;
    path: string;
    reason: string;
  }> | null>(null);
  const [revisionsModal, setRevisionsModal] = useState<{
    fileName: string;
    linkedToDrive: boolean;
    revisions: DriveRevision[];
  } | null>(null);
  const [members, setMembers] = useState<AnvilProjectMember[]>([]);
  const [activeSession, setActiveSession] = useState<AnvilSession | null>(null);
  const [presence, setPresence] = useState<OnlinePresenceEntry[]>([]);
  const [nodes, setNodes] = useState<AnvilProjectNode[]>([]);
  const [comments, setComments] = useState<AnvilComment[]>([]);
  const [role, setRole] = useState<ProjectRole>(initialRole);

  // Layout state (resizable panes)
  const [activeSidebar, setActiveSidebar] = useState<SidebarTab>("explorer");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarWidth, setSidebarWidth] = useState(260);
  const [previewOpen, setPreviewOpen] = useState(true);
  const [previewWidth, setPreviewWidth] = useState(420);
  const [bottomOpen, setBottomOpen] = useState(true);
  const [bottomHeight, setBottomHeight] = useState(235);
  const [bottomMaximized, setBottomMaximized] = useState(false);
  const [activeBottomTab, setActiveBottomTab] = useState<BottomTab>("terminal");
  const [resizingMode, setResizingMode] = useState<"sidebar" | "preview" | "bottom" | null>(null);
  const [terminalFocusSeq, setTerminalFocusSeq] = useState(0);
  const [newTerminalSeq, setNewTerminalSeq] = useState(0);
  const [pendingRunCmd, setPendingRunCmd] = useState<{ command: string; seq: number } | null>(null);
  const [socketState, setSocketState] = useState<Socket | null>(null);
  const [socketConnected, setSocketConnected] = useState(false);

  // Editor & preview state
  const [openTabs, setOpenTabs] = useState<string[]>([]);
  const [activeNodeId, setActiveNodeId] = useState<string | null>(null);
  const [cursorPos, setCursorPos] = useState<{ line: number; col: number }>({ line: 1, col: 1 });
  const [syncState, setSyncState] = useState<"synced" | "syncing" | "offline">("synced");
  const [previewReloadSeq, setPreviewReloadSeq] = useState(0);
  const [assetVersion, setAssetVersion] = useState(0);
  const [quickOpenVisible, setQuickOpenVisible] = useState(false);
  const [jumpRequest, setJumpRequest] = useState<{ nodeId: string; line: number; seq: number } | null>(null);
  const [pendingPinTarget, setPendingPinTarget] = useState<{ nodeId: string; lineNumber: number | null; seq: number } | null>(null);

  // Logs & Problems & Git push state
  const [gitLogs, setGitLogs] = useState<GitLogEntry[]>([]);
  const [gitPushing, setGitPushing] = useState(false);
  const [problemsByNode, setProblemsByNode] = useState<Record<string, ProblemEntry[]>>({});
  const [toast, setToast] = useState<{ kind: "info" | "error"; text: string } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [exportingZip, setExportingZip] = useState(false);
  const [localSyncing, setLocalSyncing] = useState(false);
  const [updateBanner, setUpdateBanner] = useState<{
    status: string;
    version?: string;
  } | null>(null);

  const showToast = useCallback((text: string, kind: "info" | "error" = "info") => {
    setToast({ text, kind });
    setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 3500);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || !window.anvilDesktop?.updates) return;
    const unsub = window.anvilDesktop.updates.onStatusChange(
      (status: string, info?: { version: string }) => {
        if (status === "available" || status === "downloaded") {
          setUpdateBanner({ status, version: info?.version });
        }
      }
    );
    return () => unsub?.();
  }, []);

  const handleLocalSync = useCallback(async () => {
    if (typeof window === "undefined" || !window.anvilDesktop?.localAgent) return;
    setLocalSyncing(true);
    try {
      await window.anvilDesktop.localAgent.initProject({
        projectId,
        projectName: project?.name || "project",
      });
      const res = await window.anvilDesktop.localAgent.syncPull(projectId, nodes as any);
      showToast(
        `Local sync complete (${res.createdFiles} added, ${res.updatedFiles} updated)`,
        "info"
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Local sync failed", "error");
    } finally {
      setLocalSyncing(false);
    }
  }, [projectId, project?.name, nodes, showToast]);

  const socketRef = useRef<Socket | null>(null);
  const roleRef = useRef<ProjectRole>(role);
  roleRef.current = role;
  const isOwnerRef = useRef<boolean>(isOwner);
  isOwnerRef.current = isOwner;
  const activeNodeRef = useRef<AnvilProjectNode | null>(null);

  const appendLog = useCallback((stream: GitLogEntry["stream"], line: string) => {
    setGitLogs((prev) => [
      ...prev.slice(-299),
      {
        id: `${Date.now()}-${Math.random()}`,
        timestamp: new Date().toLocaleTimeString(),
        stream,
        line,
      },
    ]);
  }, []);

  const refreshNodes = useCallback(async () => {
    const res = await api.listNodes(projectId);
    setNodes(res.nodes);
    setAssetVersion((v) => v + 1);
  }, [projectId]);

  const refreshComments = useCallback(async () => {
    const res = await api.listComments(projectId);
    setComments(res.comments);
  }, [projectId]);

  const refreshOverview = useCallback(async () => {
    const overview = await api.getProjectOverview(projectId);
    setProject(overview.project);
    setWorkspace(overview.workspace ?? null);
    setWorkspaceRole(overview.workspaceRole ?? null);
    setIsOwner(overview.isOwner);
    setMembers(overview.members);
    setActiveSession(overview.activeSession);
    setPresence(overview.presence);
    setNodes(overview.nodes);
    return overview;
  }, [projectId]);

  // Initial load of workspace data
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void (async () => {
      try {
        const [overview, commentsRes] = await Promise.all([
          refreshOverview(),
          api.listComments(projectId),
        ]);
        if (cancelled) return;
        setComments(commentsRes.comments);

        const preferred =
          overview.nodes.find((n) => n.relativePath === overview.project.entryFile) ??
          overview.nodes.find((n) => n.nodeType === "text_file") ??
          null;
        if (preferred) {
          setOpenTabs([preferred.id]);
          setActiveNodeId(preferred.id);
        }
      } catch (err) {
        if (!cancelled) {
          onExitToLobby(err instanceof Error ? err.message : "Unable to access project.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [projectId, refreshOverview, onExitToLobby]);

  // Socket.io connection for presence, tree updates, comments, live preview, git log, and session termination
  useEffect(() => {
    let disposed = false;
    let socket: Socket | null = null;

    void (async () => {
      const token = await getIdToken();
      if (disposed) return;

      socket = io(API_BASE || window.location.origin, {
        auth: { token },
        transports: ["websocket", "polling"],
      });
      socketRef.current = socket;
      setSocketState(socket);

      socket.on("connect", () => {
        setSocketConnected(true);
        socket?.emit(
          "project:join",
          { projectId, role: roleRef.current },
          (ack: { ok: boolean; error?: string; presence?: OnlinePresenceEntry[] }) => {
            if (!ack?.ok) {
              onExitToLobby(ack?.error || "Access denied.");
              return;
            }
            if (ack.presence) setPresence(ack.presence);
            if (activeNodeRef.current) {
              socket?.emit("presence:active-file", {
                nodeId: activeNodeRef.current.id,
                filePath: activeNodeRef.current.relativePath,
              });
            }
          }
        );
      });

      socket.on("disconnect", () => {
        setSocketConnected(false);
      });

      socket.on("presence:updated", (payload: { projectId: string; presence: OnlinePresenceEntry[] }) => {
        if (payload.projectId === projectId) {
          setPresence(payload.presence);
        }
      });

      socket.on("tree:updated", (payload: { projectId: string }) => {
        if (payload.projectId === projectId) {
          void refreshNodes();
        }
      });

      socket.on("members:updated", (payload: { projectId: string }) => {
        if (payload.projectId === projectId) {
          void refreshOverview().catch(() => undefined);
        }
      });

      socket.on("comments:updated", (payload: { projectId: string }) => {
        if (payload.projectId === projectId) {
          void refreshComments().catch(() => undefined);
        }
      });

      socket.on("preview:reload", (payload: { projectId: string }) => {
        if (payload.projectId === projectId) {
          setPreviewReloadSeq((s) => s + 1);
        }
      });

      socket.on("git:log", (payload: { projectId: string; stream: GitLogEntry["stream"]; line: string }) => {
        if (payload.projectId === projectId) {
          appendLog(payload.stream, payload.line);
        }
      });

      socket.on("git:status", (payload: { projectId: string; pushing: boolean }) => {
        if (payload.projectId === projectId) {
          setGitPushing(payload.pushing);
        }
      });

      socket.on("session:started", (payload: { session: AnvilSession }) => {
        if (payload.session.projectId === projectId) {
          setActiveSession(payload.session);
          appendLog("info", `Session ${payload.session.sessionCode} started.`);
        }
      });

      socket.on("session:ended", (payload: { projectId: string; reason: string }) => {
        if (payload.projectId === projectId) {
          setActiveSession(null);
          appendLog("info", payload.reason);
          if (!isOwnerRef.current) {
            onExitToLobby(payload.reason);
          } else {
            showToast(payload.reason, "info");
            void refreshOverview().catch(() => undefined);
          }
        }
      });

      socket.on("access:revoked", (payload: { projectId: string; reason: string }) => {
        if (payload.projectId === projectId) {
          onExitToLobby(payload.reason || "Your access to this project was revoked.");
        }
      });
    })();

    return () => {
      disposed = true;
      setSocketConnected(false);
      setSocketState(null);
      socket?.disconnect();
      socketRef.current = null;
    };
  }, [projectId, onExitToLobby, refreshNodes, refreshOverview, refreshComments, appendLog, showToast]);

  const activeNode = useMemo(
    () => nodes.find((n) => n.id === activeNodeId) ?? null,
    [nodes, activeNodeId]
  );
  activeNodeRef.current = activeNode;

  // Report active open file to presence
  useEffect(() => {
    const sock = socketRef.current;
    if (!sock?.connected) return;
    sock.emit("presence:active-file", {
      nodeId: activeNode?.id ?? null,
      filePath: activeNode?.relativePath ?? null,
    });
  }, [activeNode?.id, activeNode?.relativePath]);

  // Remove deleted files from openTabs and prune stale problems
  useEffect(() => {
    const validIds = new Set(nodes.map((n) => n.id));
    setOpenTabs((prev) => {
      const filtered = prev.filter((id) => validIds.has(id));
      setActiveNodeId((curr) => {
        if (!curr || validIds.has(curr)) return curr;
        return filtered[filtered.length - 1] ?? null;
      });
      return filtered.length === prev.length ? prev : filtered;
    });
    setProblemsByNode((prev) => {
      const nextEntries = Object.entries(prev).filter(([id]) => validIds.has(id));
      return nextEntries.length === Object.keys(prev).length ? prev : Object.fromEntries(nextEntries);
    });
  }, [nodes]);

  const toggleTerminalPanel = useCallback(() => {
    setBottomOpen((open) => {
      if (open && activeBottomTab === "terminal") {
        return false;
      }
      setActiveBottomTab("terminal");
      setTerminalFocusSeq((s) => s + 1);
      return true;
    });
  }, [activeBottomTab]);

  const runDriveSync = useCallback(
    async (resolution?: "push_local" | "pull_remote") => {
      if (workspaceRole === "viewer") {
        showToast("Workspace viewers have read-only access.", "error");
        return;
      }
      if (resolution) {
        setResolvingConflict(resolution);
      } else {
        setDriveSyncing(true);
      }
      try {
        const res = await api.syncProjectDrive(projectId, resolution);
        await refreshNodes();
        if (res.imported > 0 || resolution === "pull_remote") {
          setPreviewReloadSeq((s) => s + 1);
        }
        if (res.conflicts.length > 0) {
          setDriveConflicts(res.conflicts);
          showToast(
            `Drive sync finished with ${res.conflicts.length} conflict(s). Choose Push or Pull to resolve.`,
            "error"
          );
        } else {
          setDriveConflicts(null);
          setSyncState("synced");
          if (resolution === "push_local") {
            showToast(`Conflict resolved: pushed ${res.uploaded} file(s) from Anvil to Google Drive.`);
          } else if (resolution === "pull_remote") {
            showToast(`Conflict resolved: pulled ${res.imported} file(s) from Google Drive into Anvil.`);
          } else {
            showToast(`Drive synced: ${res.uploaded} pushed, ${res.imported} imported.`);
          }
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Google Drive sync failed.", "error");
      } finally {
        setDriveSyncing(false);
        setResolvingConflict(null);
      }
    },
    [projectId, workspaceRole, refreshNodes, showToast]
  );

  const handleManualSave = useCallback(() => {
    if (workspaceRole === "viewer") {
      showToast("Workspace viewers have read-only access.", "error");
      return;
    }
    setSyncState("syncing");
    void api
      .forceSync(projectId, { nodeId: activeNodeId ?? undefined })
      .then(async (res) => {
        setSyncState("synced");
        setPreviewReloadSeq((s) => s + 1);
        await refreshNodes().catch(() => undefined);
        if (res.conflicts && res.conflicts.length > 0) {
          setDriveConflicts(
            res.conflicts.map((c) => ({
              nodeId: c.nodeId,
              path: c.name,
              reason: c.error,
            }))
          );
          showToast(`Drive sync conflict on ${res.conflicts[0]!.name}. Choose Push or Pull to reconcile.`, "error");
        } else {
          setDriveConflicts(null);
          showToast(
            res.driveSyncedCount
              ? "Saved & synced directly to Google Drive."
              : workspace?.googleDriveFolderId
              ? "Saved in workspace."
              : "Saved to workspace."
          );
        }
      })
      .catch((err) => {
        setSyncState("offline");
        showToast(err instanceof Error ? err.message : "Sync failed.", "error");
      });
  }, [projectId, activeNodeId, workspaceRole, workspace?.googleDriveFolderId, refreshNodes, showToast]);

  // Global keyboard shortcuts: Ctrl/Cmd+S, Ctrl/Cmd+P, Ctrl/Cmd+B, Ctrl+` (VS Code terminal toggle)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.code === "Backquote") {
        e.preventDefault();
        if (e.shiftKey) {
          setBottomOpen(true);
          setActiveBottomTab("terminal");
          setNewTerminalSeq((s) => s + 1);
          setTerminalFocusSeq((s) => s + 1);
          return;
        }
        setBottomOpen((open) => {
          if (open && activeBottomTab === "terminal") {
            return false;
          }
          setActiveBottomTab("terminal");
          setTerminalFocusSeq((s) => s + 1);
          return true;
        });
        return;
      }

      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const key = e.key.toLowerCase();

      if (key === "s") {
        e.preventDefault();
        handleManualSave();
      } else if (key === "p") {
        e.preventDefault();
        setQuickOpenVisible(true);
      } else if (key === "b") {
        e.preventDefault();
        setSidebarOpen((o) => !o);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeBottomTab, handleManualSave]);

  // Pane drag resizing
  useEffect(() => {
    if (!resizingMode) return;
    const onMouseMove = (e: MouseEvent) => {
      if (resizingMode === "sidebar") {
        setSidebarWidth(Math.min(500, Math.max(180, e.clientX - 48)));
      } else if (resizingMode === "preview") {
        setPreviewWidth(Math.min(820, Math.max(260, window.innerWidth - e.clientX)));
      } else if (resizingMode === "bottom") {
        setBottomMaximized(false);
        setBottomHeight(Math.min(520, Math.max(140, window.innerHeight - 24 - e.clientY)));
      }
    };
    const onMouseUp = () => setResizingMode(null);
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, [resizingMode]);

  const openNode = (node: AnvilProjectNode) => {
    if (node.nodeType === "folder") return;
    setOpenTabs((prev) => (prev.includes(node.id) ? prev : [...prev, node.id]));
    setActiveNodeId(node.id);
  };

  const closeTab = (nodeId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setOpenTabs((prev) => {
      const next = prev.filter((id) => id !== nodeId);
      if (activeNodeId === nodeId) {
        setActiveNodeId(next[next.length - 1] ?? null);
      }
      return next;
    });
  };

  const handleToggleActivityIcon = (tab: SidebarTab) => {
    if (sidebarOpen && activeSidebar === tab) {
      setSidebarOpen(false);
    } else {
      setActiveSidebar(tab);
      setSidebarOpen(true);
    }
  };

  const handleRoleChange = async (nextRole: ProjectRole) => {
    setRole(nextRole);
    socketRef.current?.emit("presence:role", { role: nextRole });
    if (activeSession?.status === "active") {
      await api.updateSessionRole(activeSession.id, nextRole).catch(() => undefined);
    }
  };

  const handleStartSession = async () => {
    try {
      const res = await api.startSession(projectId, role);
      setActiveSession(res.session);
      showToast(`Live session started: ${res.session.sessionCode}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to start session.", "error");
    }
  };

  const handleEndSession = async () => {
    if (!activeSession) return;
    try {
      await api.endSession(activeSession.id);
      setActiveSession(null);
      showToast("Session ended.");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to end session.", "error");
    }
  };

  const handleExportZip = async () => {
    if (!project) return;
    setExportingZip(true);
    try {
      await api.downloadProjectZip(project.id, project.name);
      showToast("Project exported as .zip");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Zip export failed.", "error");
    } finally {
      setExportingZip(false);
    }
  };

  const handleProblemsChange = useCallback((nodeId: string, _filePath: string, list: ProblemEntry[]) => {
    setProblemsByNode((prev) => ({ ...prev, [nodeId]: list }));
  }, []);

  const allProblems = useMemo(() => Object.values(problemsByNode).flat(), [problemsByNode]);
  const unresolvedCommentsCount = useMemo(
    () => comments.filter((c) => !c.parentCommentId && !c.resolved).length,
    [comments]
  );

  const activeRunnableCmd = useMemo(
    () => (activeNode ? buildRunCommandForFile(activeNode.relativePath, nodes) : null),
    [activeNode, nodes]
  );

  const runActiveFileInTerminal = useCallback(() => {
    if (!activeRunnableCmd) return;
    setBottomOpen(true);
    setActiveBottomTab("terminal");
    setTerminalFocusSeq((s) => s + 1);
    setPendingRunCmd({ command: activeRunnableCmd, seq: Date.now() });
  }, [activeRunnableCmd]);

  const effectiveBottomHeight = bottomMaximized
    ? Math.max(320, Math.floor((typeof window !== "undefined" ? window.innerHeight : 900) * 0.6))
    : bottomHeight;

  const myUserColor = useMemo(
    () => presence.find((p) => p.userId === user.id)?.color ?? "#4ec9b0",
    [presence, user.id]
  );

  if (loading || !project) {
    return (
      <div className="h-screen w-screen bg-[#141518] text-[#ededef] flex items-center justify-center text-[13px] ide-canvas">
        Loading {APP_NAME} workspace...
      </div>
    );
  }

  return (
    <div className="h-screen w-screen flex flex-col bg-[#16171a] text-[#d4d6dc] overflow-hidden">
      {/* Prevent iframe / Monaco from capturing mouse events during divider drags */}
      {resizingMode && <div className="fixed inset-0 z-40 cursor-col-resize" />}

      {/* VS Code x Xcode Top Title Bar */}
      <header className="relative z-30 h-10 bg-[#18191d] border-b border-[#2b2d34] px-3 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => onExitToLobby()}
            title="Back to Projects Lobby"
            className="ide-btn ide-btn-ghost h-7 w-7 p-0 shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>
          <AnvilWordmark size="sm" />
          <div className="h-4 w-px bg-[#2b2d34] shrink-0" />
          <span className="text-[12.5px] text-[#ededef] font-medium truncate max-w-[180px]">
            {project.name}
          </span>

          <button
            type="button"
            onClick={() => setQuickOpenVisible(true)}
            className="hidden md:flex ide-btn ide-btn-secondary h-7 w-48 xl:w-64 justify-between px-2.5 ml-1 text-[11px] font-normal text-[#8b8f99] cursor-pointer"
          >
            <span className="flex items-center gap-1.5">
              <Search className="w-3.5 h-3.5 shrink-0" />
              <span>Quick Open</span>
            </span>
            <kbd className="font-mono text-[10px] text-[#71747e] pl-2 border-l border-[#393c47]">
              ⌘P
            </kbd>
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Session quick controls */}
          {activeSession?.status === "active" ? (
            <div className="flex items-center gap-1.5 h-7 rounded-[5px] bg-[#111215] border border-[#2e3038] pl-2.5 pr-1 text-[11px]">
              <Radio className="w-3 h-3 text-[#30d158] shrink-0" />
              <span className="font-mono text-[#ededef]">{activeSession.sessionCode}</span>
              <button
                type="button"
                title="Copy Invite Link"
                onClick={() => {
                  const link = `${window.location.origin}/?session=${activeSession.sessionCode}`;
                  void navigator.clipboard.writeText(link);
                  setCopiedCode(true);
                  setTimeout(() => setCopiedCode(false), 1500);
                }}
                className="ide-btn ide-btn-ghost h-5 w-5 p-0 text-[#6cb6ff] cursor-pointer"
              >
                {copiedCode ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              </button>
              {isOwner && (
                <button
                  type="button"
                  title="End Session"
                  onClick={() => void handleEndSession()}
                  className="ide-btn ide-btn-ghost h-5 w-5 p-0 text-[#ffa198] hover:bg-[#da3633]/30 cursor-pointer"
                >
                  <Square className="w-3 h-3" />
                </button>
              )}
            </div>
          ) : (
            isOwner && (
              <button
                type="button"
                onClick={() => void handleStartSession()}
                className="ide-btn ide-btn-primary h-7 px-2.5 text-[11.5px] cursor-pointer"
              >
                <Play className="w-3 h-3 shrink-0" />
                Start Session
              </button>
            )
          )}

          <button
            type="button"
            disabled={syncState === "syncing" || workspaceRole === "viewer"}
            onClick={handleManualSave}
            title="Save & Sync to Google Drive (Ctrl/Cmd+S)"
            className="ide-btn ide-btn-primary h-7 px-2.5 text-[11.5px] cursor-pointer"
          >
            <Save className="w-3 h-3 shrink-0" />
            {syncState === "syncing" ? "Saving..." : "Save"}
          </button>

          <button
            type="button"
            disabled={exportingZip}
            onClick={() => void handleExportZip()}
            title="Export project as .zip"
            className="ide-btn ide-btn-secondary h-7 px-2.5 text-[11.5px] cursor-pointer"
          >
            <Archive className="w-3 h-3 text-[#6cb6ff] shrink-0" />
            {exportingZip ? "Zipping..." : "Export"}
          </button>

          {workspace?.googleDriveFolderId && (
            <button
              type="button"
              disabled={driveSyncing || resolvingConflict !== null || workspaceRole === "viewer"}
              onClick={() => void runDriveSync()}
              title="Synchronize Workspace with Google Drive"
              className="ide-btn ide-btn-secondary h-7 px-2.5 text-[11.5px] cursor-pointer"
            >
              <Cloud className={`w-3 h-3 text-[#30d158] shrink-0 ${driveSyncing ? "animate-pulse" : ""}`} />
              {driveSyncing ? "Syncing..." : "Drive Sync"}
            </button>
          )}

          {activeNode?.googleDriveFileId && (
            <button
              type="button"
              onClick={() => {
                void api
                  .getNodeRevisions(projectId, activeNode.id)
                  .then((res) => {
                    setRevisionsModal({
                      fileName: activeNode.name,
                      linkedToDrive: res.linkedToDrive,
                      revisions: res.revisions,
                    });
                  })
                  .catch((err) => {
                    showToast(err instanceof Error ? err.message : "Could not load revisions.", "error");
                  });
              }}
              title="View Google Drive File Revisions"
              className="ide-btn ide-btn-secondary h-7 px-2.5 text-[11.5px] cursor-pointer"
            >
              <History className="w-3 h-3 text-[#6cb6ff] shrink-0" />
              Revisions
            </button>
          )}

          {typeof window !== "undefined" && window.anvilDesktop?.localAgent && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleLocalSync}
                disabled={localSyncing}
                title="Sync cloud project into local ~/AnvilProjects working copy"
                className="ide-btn ide-btn-secondary h-7 px-2 text-[11px] text-[#30d158] hover:text-[#52e87a] cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 shrink-0 ${localSyncing ? "animate-spin" : ""}`} />
                <span className="hidden md:inline">Sync Local</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  window.anvilDesktop?.localAgent?.openInFolder(projectId);
                }}
                title="Open working copy in OS file manager"
                className="ide-btn ide-btn-secondary h-7 px-2 text-[11px] cursor-pointer"
              >
                <Folder className="w-3 h-3 shrink-0 text-[#8b8f99]" />
              </button>
            </div>
          )}

          {updateBanner && (
            <button
              type="button"
              onClick={() => {
                if (updateBanner.status === "downloaded") {
                  window.anvilDesktop?.updates?.quitAndInstall();
                } else {
                  window.anvilDesktop?.updates?.downloadUpdate();
                  showToast("Downloading update in background...", "info");
                }
              }}
              title="Click to install application update"
              className="ide-btn ide-btn-success h-7 px-2.5 text-[11px] cursor-pointer animate-pulse"
            >
              {updateBanner.status === "downloaded"
                ? "Update Ready: Restart"
                : `Update ${updateBanner.version || ""} Ready`}
            </button>
          )}

          <button
            type="button"
            onClick={toggleTerminalPanel}
            title="Toggle Integrated Terminal (Ctrl+`)"
            className={`ide-btn h-7 px-2.5 text-[11.5px] cursor-pointer ${
              bottomOpen && activeBottomTab === "terminal"
                ? "ide-btn-active"
                : "ide-btn-secondary"
            }`}
          >
            <SquareTerminal className="w-3 h-3 shrink-0" />
            Terminal
          </button>

          <button
            type="button"
            onClick={() => setPreviewOpen((p) => !p)}
            title="Toggle Live Preview Pane"
            className={`ide-btn h-7 px-2.5 text-[11.5px] cursor-pointer ${
              previewOpen
                ? "ide-btn-active"
                : "ide-btn-secondary"
            }`}
          >
            <PanelRight className="w-3 h-3 shrink-0" />
            Preview
          </button>

          <div className="h-4 w-px bg-[#2b2d34] mx-0.5 shrink-0" />

          {/* User Profile Menu */}
          <UserProfileMenu user={user} onSignOut={onSignOut} onUserUpdated={onUserUpdated} compact />
        </div>
      </header>

      {toast && (
        <div
          className={`fixed top-12 right-4 z-50 px-3.5 py-2 text-[12px] shadow-xl ide-card ide-toast-enter ${
            toast.kind === "error"
              ? "ide-card-danger"
              : "ide-card-active text-white"
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* Main Workbench */}
      <div className="flex-1 flex min-h-0">
        {/* Far-left VS Code Activity Bar */}
        <aside className="w-12 bg-[#18191d] border-r border-[#2b2d34] flex flex-col items-center shrink-0">
          {(
            [
              ["explorer", Files, "Explorer", 0],
              ["git", GitBranch, "GitHub Commit & Push", 0],
              ["comments", MessageSquare, "Comments", unresolvedCommentsCount],
              ["collaborators", Users, "Collaborators & Session", presence.length],
            ] as const
          ).map(([id, Icon, title, badge]) => {
            const active = sidebarOpen && activeSidebar === id;
            return (
              <button
                key={id}
                type="button"
                title={title}
                onClick={() => handleToggleActivityIcon(id)}
                className={`relative w-full h-11 flex items-center justify-center cursor-pointer transition-colors border-l-2 ${
                  active
                    ? "border-l-[#0a84ff] text-[#ededef] bg-[#202229]/60"
                    : "border-l-transparent text-[#71747e] hover:text-[#d4d6dc]"
                }`}
              >
                <Icon className="w-[19px] h-[19px]" />
                {badge > 0 && (
                  <span className="absolute bottom-1.5 right-1.5 min-w-[15px] h-[15px] px-1 ide-badge bg-[#007acc] text-white text-[9px] font-semibold flex items-center justify-center">
                    {badge}
                  </span>
                )}
              </button>
            );
          })}

          <button
            type="button"
            title="Integrated Terminal (Ctrl+`)"
            onClick={toggleTerminalPanel}
            className={`mt-auto w-full h-11 flex items-center justify-center cursor-pointer transition-colors border-l-2 ${
              bottomOpen && activeBottomTab === "terminal"
                ? "border-l-[#0a84ff] text-[#ededef] bg-[#202229]/60"
                : "border-l-transparent text-[#71747e] hover:text-[#d4d6dc]"
            }`}
          >
            <SquareTerminal className="w-[19px] h-[19px]" />
          </button>
        </aside>

        {/* Side Bar */}
        {sidebarOpen && (
          <>
            <div style={{ width: sidebarWidth }} className="shrink-0 h-full overflow-hidden border-r border-[#2b2d34] bg-[#1c1d21]">
              {activeSidebar === "explorer" && (
                <ExplorerSidebar
                  projectId={projectId}
                  nodes={nodes}
                  activeNodeId={activeNodeId}
                  presence={presence}
                  onOpenNode={openNode}
                  onRefresh={refreshNodes}
                  onCreateNode={async (parentId, name, nodeType) => {
                    const res = await api.createNode(projectId, { parentId, name, nodeType });
                    await refreshNodes();
                    if (res.node && res.node.nodeType !== "folder") {
                      openNode(res.node);
                    }
                  }}
                  onRenameNode={async (nodeId, newName) => {
                    await api.renameOrMoveNode(projectId, nodeId, { name: newName });
                    await refreshNodes();
                  }}
                  onDeleteNode={async (nodeId) => {
                    await api.deleteNode(projectId, nodeId);
                    await refreshNodes();
                    await refreshComments();
                  }}
                  onUploadFiles={async (files, parentId) => {
                    try {
                      const res = await api.uploadFiles(projectId, files, parentId, true);
                      await refreshNodes();
                      if (res.uploaded[0]) openNode(res.uploaded[0]);
                      showToast(`Uploaded ${res.uploaded.length} file(s).`);
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : "Upload failed.", "error");
                    }
                  }}
                />
              )}

              {activeSidebar === "git" && (
                <GitSidebar
                  project={project}
                  pushing={gitPushing}
                  isReadOnly={workspaceRole === "viewer"}
                  onPushed={(branch, originUrl) => {
                    setProject((p) => (p ? { ...p, defaultBranch: branch, githubOriginUrl: originUrl } : p));
                  }}
                  onPulled={(branch, originUrl) => {
                    setProject((p) => (p ? { ...p, defaultBranch: branch, githubOriginUrl: originUrl } : p));
                    void refreshNodes();
                  }}
                  onOpenOutput={() => {
                    setBottomOpen(true);
                    setActiveBottomTab("output");
                  }}
                />
              )}

              {activeSidebar === "comments" && (
                <div className="h-full flex flex-col bg-[#1c1d21] ide-panel-enter">
                  <div className="h-9 px-3 flex items-center justify-between border-b border-[#2b2d34] shrink-0">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#8b8f99]">
                      Comments
                    </span>
                    <MessageSquare className="w-3.5 h-3.5 text-[#0a84ff] shrink-0" />
                  </div>
                  <div className="flex-1 min-h-0">
                    <CommentsView
                      compact
                      comments={comments}
                      activeNode={activeNode}
                      currentUserId={user.id}
                      isOwner={isOwner}
                      pendingPinTarget={pendingPinTarget}
                      onClearPendingPin={() => setPendingPinTarget(null)}
                      onJumpToComment={(nodeId, lineNumber) => {
                        const target = nodes.find((n) => n.id === nodeId);
                        if (target) {
                          openNode(target);
                          if (lineNumber) {
                            setJumpRequest((prev) => ({
                              nodeId,
                              line: lineNumber,
                              seq: (prev?.seq ?? 0) + 1,
                            }));
                          }
                        }
                      }}
                      onCreateComment={async (input) => {
                        await api.createComment(projectId, input);
                        await refreshComments();
                      }}
                      onToggleResolve={async (commentId, resolved) => {
                        await api.setCommentResolved(projectId, commentId, resolved);
                        await refreshComments();
                      }}
                      onDeleteComment={async (commentId) => {
                        await api.deleteComment(projectId, commentId);
                        await refreshComments();
                      }}
                    />
                  </div>
                </div>
              )}

              {activeSidebar === "collaborators" && (
                <CollaboratorsSidebar
                  projectId={projectId}
                  ownerId={project.ownerId}
                  currentUserId={user.id}
                  isOwner={isOwner}
                  role={role}
                  activeSession={activeSession}
                  members={members}
                  presence={presence}
                  onChangeRole={(r) => void handleRoleChange(r)}
                  onStartSession={handleStartSession}
                  onEndSession={handleEndSession}
                  onAddMember={async (identifier) => {
                    const res = await api.addProjectMember(projectId, identifier);
                    setMembers(res.members);
                    showToast(`Added ${identifier} to project.`);
                  }}
                  onRemoveMember={async (userId) => {
                    await api.removeProjectMember(projectId, userId);
                    await refreshOverview();
                    showToast("Member removed.");
                  }}
                />
              )}
            </div>

            <div
              onMouseDown={() => setResizingMode("sidebar")}
              className="w-[3px] bg-transparent hover:bg-[#0a84ff] cursor-col-resize shrink-0 -ml-[1px] z-10 transition-colors"
            />
          </>
        )}

        {/* Center Editor + Bottom Panel Column */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0">
          {/* Editor Tabs + Editor Area */}
          <div className="flex-1 flex flex-col min-h-0">
            {/* Authentic Flat VS Code Tab Bar */}
            <div className="h-9 bg-[#1b1c20] border-b border-[#2b2d34] flex items-stretch shrink-0">
              <div className="flex-1 flex items-stretch overflow-x-auto min-w-0">
                {openTabs.map((tabId) => {
                  const node = nodes.find((n) => n.id === tabId);
                  if (!node) return null;
                  const active = activeNodeId === node.id;
                  return (
                    <div
                      key={node.id}
                      onClick={() => setActiveNodeId(node.id)}
                      className={`group px-3 flex items-center gap-2 cursor-pointer text-[12px] shrink-0 border-r border-[#2b2d34] border-t-2 transition-colors ${
                        active
                          ? "bg-[#16171a] text-white border-t-[#0a84ff]"
                          : "bg-[#1b1c20] text-[#8b8f99] hover:text-[#ededef] hover:bg-[#1f2026] border-t-transparent"
                      }`}
                    >
                      <span className="truncate max-w-[160px]">{node.name}</span>
                      <button
                        type="button"
                        onClick={(e) => closeTab(node.id, e)}
                        className={`h-4 w-4 p-0 flex items-center justify-center rounded-[3px] hover:bg-[#2f323b] text-[#71747e] hover:text-white cursor-pointer transition-opacity ${
                          active ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                        }`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>

              {activeRunnableCmd && activeNode && (
                <div className="shrink-0 flex items-center px-2.5 border-l border-[#2b2d34]">
                  <button
                    type="button"
                    onClick={runActiveFileInTerminal}
                    title={`Run ${activeNode.relativePath} in Terminal`}
                    className="ide-btn ide-btn-active h-6 px-2.5 text-[11px] cursor-pointer"
                  >
                    <Play className="w-3 h-3 shrink-0" />
                    Run
                  </button>
                </div>
              )}
            </div>

            {/* Active Editor or Empty State */}
            <div className="flex-1 min-h-0 bg-[#16171a]">
              {activeNode ? (
                <CollaborativeEditor
                  key={activeNode.id}
                  projectId={projectId}
                  node={activeNode}
                  username={user.username}
                  role={role}
                  userColor={myUserColor}
                  comments={comments}
                  jumpToLineRequest={jumpRequest}
                  assetVersion={assetVersion}
                  onCursorChange={(line, col) => setCursorPos({ line, col })}
                  onSyncStateChange={setSyncState}
                  onProblemsChange={handleProblemsChange}
                  onRequestPinComment={(nodeId, lineNumber) => {
                    setBottomOpen(true);
                    setActiveBottomTab("comments");
                    setPendingPinTarget({ nodeId, lineNumber, seq: Date.now() });
                  }}
                />
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-[#71747e] p-6 text-center space-y-5 ide-canvas ide-panel-enter">
                  <AnvilWordmark size="lg" />
                  <div className="text-[12px] font-mono grid grid-cols-[auto_auto] gap-x-5 gap-y-2 items-center text-left">
                    <span className="text-[#8b8f99] text-right">Quick Open File</span>
                    <kbd className="px-2 py-0.5 rounded-[4px] bg-[#1e2025] border border-[#2f323b] text-[#ededef] text-[11px] text-center">
                      Ctrl/Cmd+P
                    </kbd>
                    <span className="text-[#8b8f99] text-right">Toggle Terminal</span>
                    <kbd className="px-2 py-0.5 rounded-[4px] bg-[#1e2025] border border-[#2f323b] text-[#ededef] text-[11px] text-center">
                      Ctrl+`
                    </kbd>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Bottom Panel (kept mounted so running terminals & history persist across toggles) */}
          <div className={bottomOpen ? "flex flex-col shrink-0" : "hidden"}>
            <div
              onMouseDown={() => setResizingMode("bottom")}
              className="h-[3px] bg-transparent hover:bg-[#0a84ff] cursor-row-resize shrink-0 -mt-[1px] z-10 transition-colors"
            />
            <div
              style={{ height: effectiveBottomHeight }}
              className="border-t border-[#2b2d34] bg-[#16171a] flex flex-col shrink-0"
            >
              <div className="h-8 px-3 bg-[#1b1c20] border-b border-[#2b2d34] flex items-center justify-between shrink-0">
                <div className="flex items-stretch h-full gap-4 text-[11px] font-medium uppercase tracking-wider">
                  <button
                    type="button"
                    onClick={() => setActiveBottomTab("problems")}
                    className={`flex items-center gap-1.5 border-b-2 cursor-pointer transition-colors ${
                      activeBottomTab === "problems"
                        ? "text-[#ededef] border-b-[#0a84ff]"
                        : "text-[#8b8f99] hover:text-[#ededef] border-b-transparent"
                    }`}
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    Problems
                    <span className="px-1.5 py-0 ide-badge bg-[#262830] text-[10px] font-mono text-[#d4d6dc]">
                      {allProblems.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveBottomTab("output")}
                    className={`flex items-center gap-1.5 border-b-2 cursor-pointer transition-colors ${
                      activeBottomTab === "output"
                        ? "text-[#ededef] border-b-[#0a84ff]"
                        : "text-[#8b8f99] hover:text-[#ededef] border-b-transparent"
                    }`}
                  >
                    <Terminal className="w-3.5 h-3.5" />
                    Output
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveBottomTab("terminal");
                      setTerminalFocusSeq((s) => s + 1);
                    }}
                    title="Integrated Terminal (Ctrl+`)"
                    className={`flex items-center gap-1.5 border-b-2 cursor-pointer transition-colors ${
                      activeBottomTab === "terminal"
                        ? "text-[#ededef] border-b-[#0a84ff]"
                        : "text-[#8b8f99] hover:text-[#ededef] border-b-transparent"
                    }`}
                  >
                    <SquareTerminal className="w-3.5 h-3.5" />
                    Terminal
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveBottomTab("comments")}
                    className={`flex items-center gap-1.5 border-b-2 cursor-pointer transition-colors ${
                      activeBottomTab === "comments"
                        ? "text-[#ededef] border-b-[#0a84ff]"
                        : "text-[#8b8f99] hover:text-[#ededef] border-b-transparent"
                    }`}
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    Comments
                    <span className="px-1.5 py-0 ide-badge bg-[#262830] text-[10px] font-mono text-[#d4d6dc]">
                      {unresolvedCommentsCount}
                    </span>
                  </button>
                </div>

                <div className="flex items-center gap-1">
                  {activeBottomTab === "output" && (
                    <button
                      type="button"
                      onClick={() => setGitLogs([])}
                      className="ide-btn ide-btn-ghost h-6 px-2.5 text-[11px] cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setBottomOpen(false)}
                    title="Hide Panel (Ctrl+`)"
                    className="ide-btn ide-btn-ghost h-6 w-6 p-0 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
                <div className={activeBottomTab === "terminal" ? "flex-1 min-h-0 flex flex-col ide-panel-enter" : "hidden"}>
                  <TerminalView
                    socket={socketState}
                    socketConnected={socketConnected}
                    projectId={projectId}
                    projectName={project.name}
                    username={user.username}
                    nodes={nodes}
                    activeNode={activeNode}
                    focusSignal={terminalFocusSeq}
                    newTerminalSignal={newTerminalSeq}
                    pendingRunCommand={pendingRunCmd}
                    isMaximized={bottomMaximized}
                    onToggleMaximize={() => setBottomMaximized((m) => !m)}
                  />
                </div>

                {activeBottomTab === "output" && (
                  <div className="h-full overflow-y-auto p-3 font-mono text-[12px] space-y-1 ide-panel-enter">
                    {gitLogs.length === 0 ? (
                      <div className="text-[#71747e]">
                        Git push output and session logs will stream here.
                      </div>
                    ) : (
                      gitLogs.map((entry) => (
                        <div
                          key={entry.id}
                          className={
                            entry.stream === "error"
                              ? "text-[#ff7b72]"
                              : entry.stream === "stderr"
                              ? "text-[#ffd180]"
                              : entry.stream === "info"
                              ? "text-[#6cb6ff]"
                              : "text-[#d4d6dc]"
                          }
                        >
                          <span className="text-[#71747e] mr-2">[{entry.timestamp}]</span>
                          {entry.line}
                        </div>
                      ))
                    )}
                  </div>
                )}

                {activeBottomTab === "comments" && (
                  <div className="h-full ide-panel-enter">
                    <CommentsView
                      comments={comments}
                      activeNode={activeNode}
                      currentUserId={user.id}
                      isOwner={isOwner}
                      pendingPinTarget={pendingPinTarget}
                      onClearPendingPin={() => setPendingPinTarget(null)}
                      onJumpToComment={(nodeId, lineNumber) => {
                        const target = nodes.find((n) => n.id === nodeId);
                        if (target) {
                          openNode(target);
                          if (lineNumber) {
                            setJumpRequest((prev) => ({
                              nodeId,
                              line: lineNumber,
                              seq: (prev?.seq ?? 0) + 1,
                            }));
                          }
                        }
                      }}
                      onCreateComment={async (input) => {
                        await api.createComment(projectId, input);
                        await refreshComments();
                      }}
                      onToggleResolve={async (commentId, resolved) => {
                        await api.setCommentResolved(projectId, commentId, resolved);
                        await refreshComments();
                      }}
                      onDeleteComment={async (commentId) => {
                        await api.deleteComment(projectId, commentId);
                        await refreshComments();
                      }}
                    />
                  </div>
                )}

                {activeBottomTab === "problems" && (
                  <div className="h-full overflow-y-auto p-2 text-[12px] ide-panel-enter">
                    {allProblems.length === 0 ? (
                      <div className="p-3 text-[#71747e]">No problems detected in open editors.</div>
                    ) : (
                      <div className="divide-y divide-[#25272d]">
                        {allProblems.map((prob, idx) => (
                          <button
                            key={`${prob.nodeId}-${prob.line}-${prob.column}-${idx}`}
                            type="button"
                            onClick={() => {
                              const target = nodes.find((n) => n.id === prob.nodeId);
                              if (target) {
                                openNode(target);
                                setJumpRequest((prev) => ({
                                  nodeId: prob.nodeId,
                                  line: prob.line,
                                  seq: (prev?.seq ?? 0) + 1,
                                }));
                              }
                            }}
                            className="w-full text-left px-3 py-1.5 hover:bg-[#23252c] flex items-center justify-between gap-4 cursor-pointer transition-colors"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <AlertTriangle
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  prob.severity === "error" ? "text-[#ff7b72]" : "text-[#ffd180]"
                                }`}
                              />
                              <span className="truncate text-[#d4d6dc]">{prob.message}</span>
                            </div>
                            <span className="font-mono text-[11px] text-[#71747e] shrink-0">
                              {prob.filePath}:{prob.line}:{prob.column}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Right-hand Live Preview Pane */}
        {previewOpen && (
          <>
            <div
              onMouseDown={() => setResizingMode("preview")}
              className="w-[3px] bg-transparent hover:bg-[#0a84ff] cursor-col-resize shrink-0 -mr-[1px] z-10 transition-colors"
            />
            <div style={{ width: previewWidth }} className="shrink-0 h-full overflow-hidden">
              <LivePreviewPane
                projectId={projectId}
                entryFile={project.entryFile}
                nodes={nodes}
                reloadSeq={previewReloadSeq}
                onChangeEntryFile={async (entryFile) => {
                  const res = await api.updateProjectSettings(projectId, { entryFile });
                  setProject(res.project);
                  setPreviewReloadSeq((s) => s + 1);
                }}
              />
            </div>
          </>
        )}
      </div>

      {/* VS Code Bottom Status Bar */}
      <footer className="h-[24px] bg-[#18191d] border-t border-[#2b2d34] text-[#8b8f99] pr-3 flex items-center justify-between text-[11px] shrink-0 select-none">
        <div className="flex items-center gap-3.5 h-full">
          <span className="h-full px-2.5 bg-[#007acc] text-white font-semibold tracking-wide flex items-center text-[10px]">
            {APP_NAME}
          </span>
          <span className="flex items-center gap-1 font-mono text-[#d4d6dc]">
            <GitBranch className="w-3 h-3 text-[#6cb6ff]" />
            {project.defaultBranch}
          </span>
          <span className="font-mono text-[#a1a4ad]">
            {activeSession?.status === "active"
              ? `Session: ${activeSession.sessionCode}`
              : "Solo Workspace"}
          </span>
          <span className="flex items-center gap-1">
            <Users className="w-3 h-3 text-[#6cb6ff]" />
            {presence.length} online
          </span>
          <span className="flex items-center gap-1.5">
            <RefreshCw
              className={`w-3 h-3 ${
                syncState === "syncing"
                  ? "animate-spin text-[#0a84ff]"
                  : syncState === "synced"
                  ? "text-[#30d158]"
                  : "text-[#ff9f0a]"
              }`}
            />
            <span className={syncState === "synced" ? "text-[#30d158]" : ""}>
              {syncState === "synced"
                ? "Synced"
                : syncState === "syncing"
                ? "Syncing..."
                : "Offline (queued)"}
            </span>
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          {!bottomOpen && (
            <button
              type="button"
              onClick={() => {
                setBottomOpen(true);
                setActiveBottomTab("terminal");
                setTerminalFocusSeq((s) => s + 1);
              }}
              title="Open Integrated Terminal (Ctrl+`)"
              className="ide-btn ide-btn-ghost h-[18px] px-2 text-[10px] hover:text-white cursor-pointer"
            >
              <SquareTerminal className="w-3 h-3 text-[#0a84ff] shrink-0" />
              Terminal
            </button>
          )}
          {activeNode?.nodeType === "text_file" && (
            <span className="font-mono tabular-nums">
              Ln {cursorPos.line}, Col {cursorPos.col}
            </span>
          )}
          <span className="h-[18px] px-2 inline-flex items-center ide-badge bg-[#23252c] border border-[#323540] text-[10px] text-[#d4d6dc]">
            {ROLE_LABELS[role]}
          </span>
        </div>
      </footer>

      <QuickOpenModal
        open={quickOpenVisible}
        nodes={nodes}
        onClose={() => setQuickOpenVisible(false)}
        onSelect={openNode}
      />

      {driveConflicts && driveConflicts.length > 0 && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => {
            if (!resolvingConflict) setDriveConflicts(null);
          }}
        >
          <div
            className="ide-window w-full max-w-lg p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#2b2d34] pb-2.5">
              <div className="flex items-center gap-2 text-[13px] font-semibold text-white">
                <AlertTriangle className="w-4 h-4 text-[#f59e0b] shrink-0" />
                <span>Resolve Google Drive Sync Conflict</span>
              </div>
              <button
                type="button"
                disabled={resolvingConflict !== null}
                onClick={() => setDriveConflicts(null)}
                className="ide-btn ide-btn-ghost h-6 w-6 p-0 cursor-pointer"
                title="Close"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="text-[12px] text-[#9ea3ae] leading-relaxed">
              Google Drive has a newer revision than Anvil&apos;s last synced snapshot. Choose which version to keep:
            </p>
            <div className="max-h-44 overflow-y-auto rounded border border-[#2b2d34] bg-[#14161b] divide-y divide-[#25272d]">
              {driveConflicts.map((c) => (
                <div key={c.nodeId || c.path} className="px-3 py-2 text-[11.5px] space-y-0.5">
                  <div className="font-mono text-white font-medium">{c.path}</div>
                  <div className="text-[#8b8f99]">{c.reason}</div>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={resolvingConflict !== null}
                onClick={() => setDriveConflicts(null)}
                className="ide-btn ide-btn-secondary h-8 px-3 text-[12px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={resolvingConflict !== null}
                onClick={() => void runDriveSync("pull_remote")}
                className="ide-btn ide-btn-secondary h-8 px-3 text-[12px] cursor-pointer"
              >
                {resolvingConflict === "pull_remote" ? "Pulling..." : "Use Google Drive Version (Pull to Anvil)"}
              </button>
              <button
                type="button"
                disabled={resolvingConflict !== null}
                onClick={() => void runDriveSync("push_local")}
                className="ide-btn ide-btn-primary h-8 px-3 text-[12px] cursor-pointer"
              >
                {resolvingConflict === "push_local" ? "Pushing..." : "Keep Anvil Code (Push to Drive)"}
              </button>
            </div>
          </div>
        </div>
      )}

      {revisionsModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setRevisionsModal(null)}
        >
          <div
            className="ide-window w-full max-w-md p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#2b2d34] pb-2">
              <div className="flex items-center gap-2 text-[13px] font-semibold text-white">
                <History className="w-4 h-4 text-[#6cb6ff]" />
                <span>Drive Revisions · {revisionsModal.fileName}</span>
              </div>
              <button
                type="button"
                onClick={() => setRevisionsModal(null)}
                className="ide-btn ide-btn-ghost h-6 w-6 p-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {revisionsModal.revisions.length === 0 ? (
              <p className="text-[12px] text-[#8b8f99]">
                No remote revisions recorded yet for this file.
              </p>
            ) : (
              <div className="max-h-64 overflow-y-auto divide-y divide-[#25272d]">
                {revisionsModal.revisions.map((rev) => (
                  <div key={rev.id} className="py-2 text-[11.5px] flex items-center justify-between gap-3">
                    <div>
                      <div className="font-mono text-white">Revision #{rev.id}</div>
                      <div className="text-[#8b8f99]">
                        {rev.lastModifyingUser?.displayName || rev.lastModifyingUser?.emailAddress || "Anvil Backend"}
                      </div>
                    </div>
                    <div className="text-right font-mono text-[11px] text-[#71747e]">
                      <div>{rev.modifiedTime ? new Date(rev.modifiedTime).toLocaleString() : "—"}</div>
                      {rev.size && <div>{rev.size} bytes</div>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
