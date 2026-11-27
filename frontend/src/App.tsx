import React, { Component, useCallback, useEffect, useRef, useState } from "react";
import { onIdTokenChanged, signOut, type User } from "firebase/auth";
import { AlertCircle, LogOut, RefreshCw } from "lucide-react";
import { APP_NAME, type ProjectRole } from "../../appConfig";
import { AnvilStudioBackdrop, AnvilWordmark } from "./components/AnvilLogo";
import { AuthGate } from "./components/AuthGate";
import { DesktopOnlyGate } from "./components/DesktopOnlyGate";
import { IntroSplash } from "./components/IntroSplash";
import { Lobby } from "./components/Lobby";
import { Workspace } from "./components/Workspace";
import { auth } from "./config/firebase";
import { api } from "./services/api";
import type { AnvilUser } from "./types/anvil";

interface ErrorBoundaryState {
  error: Error | null;
}

class AppErrorBoundary extends Component<
  { children: React.ReactNode; onReset: () => void },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error(`[${APP_NAME}] UI render error:`, error, info);
  }

  override render() {
    if (this.state.error) {
      return (
        <div className="relative h-screen w-screen bg-[#141518] text-[#ededef] flex items-center justify-center p-6 overflow-hidden">
          <AnvilStudioBackdrop />
          <div className="relative z-10 w-full max-w-md ide-window ide-sheet-enter p-6 space-y-4">
            <AnvilWordmark size="md" />
            <div className="ide-card ide-card-danger px-4 py-3 flex items-start gap-2.5 text-[12px]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-semibold text-white">Something went wrong loading the view</div>
                <div className="text-[#ffa198]/90 break-words">
                  {this.state.error.message || "Unexpected rendering error."}
                </div>
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  this.setState({ error: null });
                  this.props.onReset();
                }}
                className="flex-1 ide-btn ide-btn-primary py-2 px-4 text-[12px] font-medium flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Return to Lobby
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="ide-btn ide-btn-secondary py-2 px-4 text-[12px] font-medium cursor-pointer"
              >
                Reload Page
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const STARTUP_AUTH_WATCHDOG_MS = 5500;

export const App: React.FC = () => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(auth.currentUser);
  const [authReady, setAuthReady] = useState(false);
  const [showIntro, setShowIntro] = useState(true);
  const [dbUser, setDbUser] = useState<AnvilUser | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [retryingSync, setRetryingSync] = useState(false);
  const [activeProject, setActiveProject] = useState<{
    projectId: string;
    role: ProjectRole;
  } | null>(null);
  const [lobbyNotice, setLobbyNotice] = useState<string | null>(null);
  const syncSeqRef = useRef(0);

  const initialInviteCode = React.useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("session");
    return code ? code.trim().toUpperCase() : null;
  }, []);

  useEffect(() => {
    document.title = APP_NAME;
  }, []);

  const syncMe = useCallback(async (fbUser: User | null) => {
    const seq = ++syncSeqRef.current;
    if (!fbUser || !fbUser.emailVerified) {
      setDbUser(null);
      setSyncError(null);
      setActiveProject(null);
      return;
    }
    try {
      const me = await api.getMe();
      if (syncSeqRef.current !== seq) return;
      setDbUser(me.user);
      setSyncError(null);
    } catch (err) {
      if (syncSeqRef.current !== seq) return;
      setDbUser(null);
      const status =
        typeof err === "object" && err !== null && "status" in err
          ? Number((err as { status?: unknown }).status)
          : undefined;
      if (status === 401 || status === 403) {
        setSyncError(null);
      } else {
        setSyncError(
          err instanceof Error
            ? err.message
            : "Unable to reach the Anvil backend or database."
        );
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    const watchdog = window.setTimeout(() => {
      if (active) {
        setAuthReady(true);
      }
    }, STARTUP_AUTH_WATCHDOG_MS);

    const unsub = onIdTokenChanged(auth, (fbUser) => {
      if (!active) return;
      setFirebaseUser(fbUser);
      void syncMe(fbUser).finally(() => {
        if (active) {
          window.clearTimeout(watchdog);
          setAuthReady(true);
        }
      });
    });

    if (typeof auth.authStateReady === "function") {
      void auth.authStateReady().catch(() => undefined);
    }

    return () => {
      active = false;
      window.clearTimeout(watchdog);
      unsub();
    };
  }, [syncMe]);

  const handleRetrySync = async () => {
    setRetryingSync(true);
    try {
      await syncMe(auth.currentUser ?? firebaseUser);
    } finally {
      setAuthReady(true);
      setRetryingSync(false);
    }
  };

  const handleSignOut = async () => {
    setActiveProject(null);
    setDbUser(null);
    setSyncError(null);
    await signOut(auth);
  };

  const renderContent = () => {
    if (!authReady) {
      return (
        <div className="relative h-screen w-screen bg-[#141518] text-[#ededef] ide-canvas flex flex-col items-center justify-center gap-3 text-[13px]">
          <AnvilWordmark size="md" />
          <div className="text-[#8b8f99]">Connecting to {APP_NAME} workspace...</div>
          <button
            type="button"
            onClick={() => setAuthReady(true)}
            className="mt-1 ide-btn ide-btn-secondary px-3.5 py-1.5 text-[11px] cursor-pointer"
          >
            Continue to Sign In
          </button>
        </div>
      );
    }

    if (firebaseUser && firebaseUser.emailVerified && !dbUser && syncError) {
      return (
        <div className="relative h-screen w-screen bg-[#141518] text-[#ededef] flex items-center justify-center p-4 overflow-hidden">
          <AnvilStudioBackdrop />
          <div className="relative z-10 w-full max-w-md ide-window ide-sheet-enter p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-[#2b2d34] pb-3.5">
              <AnvilWordmark size="md" />
              <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 ide-badge bg-[#23252c] border border-[#323540] text-[#8b8f99]">
                Offline
              </span>
            </div>

            <div className="ide-card ide-card-danger px-4 py-3 flex items-start gap-2.5 text-[12px]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-semibold text-white">Could not load your workspace profile</div>
                <div className="text-[#ffa198]/90">{syncError}</div>
              </div>
            </div>

            <p className="text-[12px] text-[#8b8f99] leading-relaxed">
              Signed in as <span className="text-white font-mono">{firebaseUser.email}</span>. Make sure the Anvil backend and database emulator are running, then retry or switch accounts.
            </p>

            <div className="flex gap-2">
              <button
                type="button"
                disabled={retryingSync}
                onClick={() => void handleRetrySync()}
                className="flex-1 ide-btn ide-btn-primary disabled:opacity-50 py-2 px-4 text-[12px] font-medium flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${retryingSync ? "animate-spin" : ""}`} />
                {retryingSync ? "Retrying..." : "Retry Connection"}
              </button>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="ide-btn ide-btn-secondary py-2 px-4 text-[12px] font-medium flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          </div>
        </div>
      );
    }

    if (!firebaseUser || !firebaseUser.emailVerified || !dbUser) {
      return (
        <AuthGate
          firebaseUser={firebaseUser}
          onVerified={async () => {
            if (auth.currentUser) {
              setFirebaseUser(auth.currentUser);
              await syncMe(auth.currentUser);
            }
          }}
        />
      );
    }

    if (!activeProject) {
      return (
        <Lobby
          user={dbUser}
          initialInviteCode={initialInviteCode}
          bannerNotice={lobbyNotice}
          onClearNotice={() => setLobbyNotice(null)}
          onOpenProject={(projectId, role) => {
            setLobbyNotice(null);
            setActiveProject({ projectId, role });
          }}
          onSignOut={handleSignOut}
          onUserUpdated={(updated) => setDbUser(updated)}
        />
      );
    }

    return (
      <Workspace
        projectId={activeProject.projectId}
        initialRole={activeProject.role}
        user={dbUser}
        onExitToLobby={(notice) => {
          setActiveProject(null);
          if (notice) setLobbyNotice(notice);
        }}
        onSignOut={handleSignOut}
        onUserUpdated={(updated) => setDbUser(updated)}
      />
    );
  };

  return (
    <DesktopOnlyGate>
      <>
        <AppErrorBoundary onReset={() => setActiveProject(null)}>
          {renderContent()}
        </AppErrorBoundary>
        {showIntro && (
          <IntroSplash authReady={authReady} onFinish={() => setShowIntro(false)} />
        )}
      </>
    </DesktopOnlyGate>
  );
};

export default App;
