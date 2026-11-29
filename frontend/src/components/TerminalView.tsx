import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Ban,
  Maximize2,
  Minimize2,
  Play,
  Plus,
  Square,
  SquareTerminal,
  Terminal as TerminalIcon,
  Trash2,
} from "lucide-react";
import type { Socket } from "socket.io-client";
import type { AnvilProjectNode } from "../types/anvil";
import {
  appendTerminalChunk,
  autocompleteTerminalInput,
  buildRunCommandForFile,
  parseAnsiSegments,
} from "../utils/terminalAnsi";

interface TerminalTabState {
  id: string;
  label: string;
  kind?: "cloud" | "local";
  cwd: string;
  ready: boolean;
  running: boolean;
  lines: string[];
  history: string[];
  historyCursor: number;
  draft: string;
}

interface TerminalViewProps {
  socket: Socket | null;
  socketConnected: boolean;
  projectId: string;
  projectName: string;
  username: string;
  nodes: AnvilProjectNode[];
  activeNode: AnvilProjectNode | null;
  focusSignal: number;
  newTerminalSignal: number;
  pendingRunCommand: { command: string; seq: number } | null;
  isMaximized: boolean;
  onToggleMaximize: () => void;
}

const MAX_TABS = 4;

function makeWelcomeBanner(projectName: string): string[] {
  return [
    `\x1b[36mAnvil Integrated Terminal\x1b[0m \x1b[90m— ${projectName} (sandboxed workspace)\x1b[0m`,
    `\x1b[90mType \x1b[33mhelp\x1b[90m for built-ins • \x1b[33mTab\x1b[90m autocomplete • \x1b[33mCtrl+C\x1b[90m stop • \x1b[33mCtrl+L\x1b[90m clear\x1b[0m`,
    "",
  ];
}

function createTerminalTab(
  index: number,
  projectName: string,
  kind: "cloud" | "local" = "cloud"
): TerminalTabState {
  const isLocal = kind === "local";
  return {
    id: `term-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    label: isLocal ? `local #${index}` : `sh #${index}`,
    kind,
    cwd: "",
    ready: isLocal,
    running: false,
    lines: isLocal
      ? [
          `\x1b[32mAnvil Desktop Local Agent Terminal\x1b[0m \x1b[90m— Local Shell (${projectName})\x1b[0m`,
          `\x1b[90mDirect access to user OS shell, local compilers, and local git.\x1b[0m`,
          "",
        ]
      : makeWelcomeBanner(projectName),
    history: [],
    historyCursor: -1,
    draft: "",
  };
}

export const TerminalView: React.FC<TerminalViewProps> = ({
  socket,
  socketConnected,
  projectId,
  projectName,
  username,
  nodes,
  activeNode,
  focusSignal,
  newTerminalSignal,
  pendingRunCommand,
  isMaximized,
  onToggleMaximize,
}) => {
  const [tabs, setTabs] = useState<TerminalTabState[]>(() => [createTerminalTab(1, projectName)]);
  const [activeTabId, setActiveTabId] = useState<string>(() => "");
  const tabCounterRef = useRef(1);
  const openedSocketsRef = useRef(new Map<string, string>()); // termId -> socketId opened on
  const lastHandledRunSeqRef = useRef(0);
  const lastNewSigRef = useRef(newTerminalSignal);
  const scrollEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const resolvedActiveId = tabs.some((t) => t.id === activeTabId) ? activeTabId : (tabs[0]?.id ?? "");
  const activeTab = tabs.find((t) => t.id === resolvedActiveId) ?? tabs[0];

  const openTermOnSocket = useCallback(
    (sock: Socket, termId: string) => {
      if (!sock.connected || !sock.id) return;
      if (openedSocketsRef.current.get(termId) === sock.id) return;
      openedSocketsRef.current.set(termId, sock.id);

      sock.emit(
        "terminal:open",
        { termId },
        (res: { ok: boolean; termId?: string; cwd?: string; error?: string }) => {
          if (!res?.ok) {
            openedSocketsRef.current.delete(termId);
            setTabs((prev) =>
              prev.map((t) =>
                t.id === termId
                  ? {
                      ...t,
                      ready: false,
                      lines: appendTerminalChunk(
                        t.lines,
                        `\n\x1b[31m[Terminal init error] ${res?.error || "Failed to start shell"}\x1b[0m\n`
                      ),
                    }
                  : t
              )
            );
            return;
          }
          setTabs((prev) =>
            prev.map((t) =>
              t.id === termId
                ? {
                    ...t,
                    ready: true,
                    running: false,
                    cwd: res.cwd ?? "",
                  }
                : t
            )
          );
        }
      );
    },
    []
  );

  const lastProjectIdRef = useRef(projectId);
  const projectNameRef = useRef(projectName);
  projectNameRef.current = projectName;

  // Reset cleanly only when switching projects (not when projectName metadata updates)
  useEffect(() => {
    if (lastProjectIdRef.current === projectId) return;
    lastProjectIdRef.current = projectId;
    openedSocketsRef.current.clear();
    tabCounterRef.current = 1;
    const fresh = createTerminalTab(1, projectNameRef.current);
    setTabs([fresh]);
    setActiveTabId(fresh.id);
  }, [projectId]);

  // Ensure every cloud tab opens on the active authenticated socket
  useEffect(() => {
    if (!socket || !socketConnected) return;
    for (const tab of tabs) {
      if (tab.kind !== "local") {
        openTermOnSocket(socket, tab.id);
      }
    }
  }, [socket, socketConnected, tabs, openTermOnSocket]);

  // Listen for local desktop agent terminal events
  useEffect(() => {
    if (typeof window === "undefined" || !window.anvilDesktop?.localAgent) return;
    const unsubData = window.anvilDesktop.localAgent.onTerminalData(
      (evt: { termId: string; data: string }) => {
        setTabs((prev) =>
          prev.map((t) =>
            t.id === evt.termId
              ? {
                  ...t,
                  running: false,
                  lines: appendTerminalChunk(t.lines, evt.data),
                }
              : t
          )
        );
      }
    );
    const unsubExit = window.anvilDesktop.localAgent.onTerminalExit(
      (evt: { termId: string }) => {
        setTabs((prev) =>
          prev.map((t) =>
            t.id === evt.termId
              ? {
                  ...t,
                  running: false,
                  lines: appendTerminalChunk(t.lines, "\r\n\x1b[90m[Local shell exited]\x1b[0m\r\n"),
                }
              : t
          )
        );
      }
    );
    return () => {
      unsubData?.();
      unsubExit?.();
    };
  }, []);

  // Listen to backend terminal streaming events
  useEffect(() => {
    if (!socket) return;

    const onOutput = (payload: { termId: string; data: string; stream?: string }) => {
      setTabs((prev) =>
        prev.map((t) =>
          t.id === payload.termId
            ? {
                ...t,
                lines: appendTerminalChunk(
                  t.lines,
                  payload.stream === "stderr" && !/\x1b\[/.test(payload.data)
                    ? `\x1b[31m${payload.data}\x1b[0m`
                    : payload.data
                ),
              }
            : t
        )
      );
    };

    const onCwd = (payload: { termId: string; cwd: string }) => {
      setTabs((prev) => prev.map((t) => (t.id === payload.termId ? { ...t, cwd: payload.cwd } : t)));
    };

    const onClear = (payload: { termId: string }) => {
      setTabs((prev) => prev.map((t) => (t.id === payload.termId ? { ...t, lines: [] } : t)));
    };

    const onExit = (payload: { termId: string; code: number | null; signal?: string | null; cwd?: string }) => {
      setTabs((prev) =>
        prev.map((t) => {
          if (t.id !== payload.termId) return t;
          const tailNote =
            payload.code !== null && payload.code !== 0
              ? `\x1b[90m[Exited with code ${payload.code}]\x1b[0m\n`
              : "";
          return {
            ...t,
            running: false,
            cwd: payload.cwd ?? t.cwd,
            lines: tailNote ? appendTerminalChunk(t.lines, tailNote) : t.lines,
          };
        })
      );
    };

    socket.on("terminal:output", onOutput);
    socket.on("terminal:cwd", onCwd);
    socket.on("terminal:clear", onClear);
    socket.on("terminal:exit", onExit);

    return () => {
      socket.off("terminal:output", onOutput);
      socket.off("terminal:cwd", onCwd);
      socket.off("terminal:clear", onClear);
      socket.off("terminal:exit", onExit);
    };
  }, [socket]);

  // Auto-scroll & focus management
  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ block: "end" });
  }, [activeTab?.lines.length, activeTab?.running, resolvedActiveId]);

  useEffect(() => {
    if (focusSignal > 0) {
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [focusSignal]);

  const handleAddTerminal = useCallback(
    (kind: "cloud" | "local" = "cloud") => {
      setTabs((prev) => {
        if (prev.length >= MAX_TABS) return prev;
        tabCounterRef.current += 1;
        const next = createTerminalTab(tabCounterRef.current, projectName, kind);
        if (kind === "local" && window.anvilDesktop?.localAgent) {
          window.anvilDesktop.localAgent.startTerminal({
            termId: next.id,
            projectId,
          });
        }
        setActiveTabId(next.id);
        return [...prev, next];
      });
      setTimeout(() => inputRef.current?.focus(), 20);
    },
    [projectName, projectId]
  );

  useEffect(() => {
    if (newTerminalSignal !== lastNewSigRef.current) {
      lastNewSigRef.current = newTerminalSignal;
      handleAddTerminal("cloud");
    }
  }, [newTerminalSignal, handleAddTerminal]);

  const handleKillTerminal = useCallback(
    (termId: string) => {
      const target = tabs.find((t) => t.id === termId);
      if (target?.kind === "local") {
        window.anvilDesktop?.localAgent?.killTerminal(termId);
      } else {
        socket?.emit("terminal:close", { termId });
        openedSocketsRef.current.delete(termId);
      }

      setTabs((prev) => {
        if (prev.length <= 1) {
          tabCounterRef.current += 1;
          const replacement = createTerminalTab(tabCounterRef.current, projectName);
          setActiveTabId(replacement.id);
          return [replacement];
        }
        const filtered = prev.filter((t) => t.id !== termId);
        if (resolvedActiveId === termId && filtered[0]) {
          setActiveTabId(filtered[filtered.length - 1]!.id);
        }
        return filtered;
      });
    },
    [socket, projectName, resolvedActiveId, tabs]
  );

  const executeCommandInTab = useCallback(
    (termId: string, rawCommand: string) => {
      const target = tabs.find((t) => t.id === termId);
      if (target?.kind === "local") {
        const cmdTrimmed = rawCommand.trim();
        setTabs((prev) =>
          prev.map((t) => {
            if (t.id !== termId) return t;
            const nextHistory =
              cmdTrimmed && t.history[0] !== rawCommand ? [rawCommand, ...t.history].slice(0, 100) : t.history;
            return {
              ...t,
              running: cmdTrimmed.length > 0,
              draft: "",
              history: nextHistory,
              historyCursor: -1,
              lines: appendTerminalChunk(t.lines, `\x1b[35mlocal@desktop\x1b[0m:$ ${rawCommand}\n`),
            };
          })
        );
        if (cmdTrimmed.length > 0 && window.anvilDesktop?.localAgent) {
          window.anvilDesktop.localAgent.sendTerminalInput(termId, rawCommand + "\n");
        }
        return;
      }

      if (!socket || !socketConnected) {
        setTabs((prev) =>
          prev.map((t) =>
            t.id === termId
              ? {
                  ...t,
                  lines: appendTerminalChunk(
                    t.lines,
                    "\n\x1b[33m[Not connected to backend server yet — waiting for socket...]\x1b[0m\n"
                  ),
                }
              : t
          )
        );
        return;
      }

      const cmdTrimmed = rawCommand.trim();
      setTabs((prev) =>
        prev.map((t) => {
          if (t.id !== termId) return t;
          const promptPath = t.cwd ? `~/${t.cwd}` : `~/${projectName}`;
          const promptEcho = `\x1b[32m${username}@anvil\x1b[0m:\x1b[36m${promptPath}\x1b[0m$ ${rawCommand}\n`;
          const nextHistory =
            cmdTrimmed && t.history[0] !== rawCommand ? [rawCommand, ...t.history].slice(0, 100) : t.history;
          return {
            ...t,
            running: cmdTrimmed.length > 0,
            draft: "",
            history: nextHistory,
            historyCursor: -1,
            lines: appendTerminalChunk(t.lines, promptEcho),
          };
        })
      );

      socket.emit("terminal:exec", { termId, command: rawCommand }, (ack?: { ok: boolean; error?: string }) => {
        if (ack && !ack.ok) {
          setTabs((prev) =>
            prev.map((t) =>
              t.id === termId
                ? {
                    ...t,
                    running: false,
                    lines: appendTerminalChunk(
                      t.lines,
                      `\x1b[31m${ack.error || "Command rejected."}\x1b[0m\n`
                    ),
                  }
                : t
            )
          );
        }
      });
    },
    [socket, socketConnected, projectName, username]
  );

  // Trigger "Run File" command once active terminal is connected & ready
  useEffect(() => {
    if (!pendingRunCommand || pendingRunCommand.seq === lastHandledRunSeqRef.current) return;
    if (!activeTab || !socketConnected || !activeTab.ready) return;

    if (activeTab.running && tabs.length < MAX_TABS) {
      // Open a clean dedicated tab when current terminal is busy
      lastHandledRunSeqRef.current = pendingRunCommand.seq;
      tabCounterRef.current += 1;
      const fresh = createTerminalTab(tabCounterRef.current, projectName);
      setTabs((prev) => [...prev, fresh]);
      setActiveTabId(fresh.id);
      if (socket?.connected && socket.id) {
        openedSocketsRef.current.set(fresh.id, socket.id);
        socket.emit("terminal:open", { termId: fresh.id }, (res: { ok: boolean; cwd?: string }) => {
          if (res?.ok) {
            setTabs((prev) =>
              prev.map((t) => (t.id === fresh.id ? { ...t, ready: true, cwd: res.cwd ?? "" } : t))
            );
            executeCommandInTab(fresh.id, pendingRunCommand.command);
          }
        });
      }
      return;
    }

    if (!activeTab.running) {
      lastHandledRunSeqRef.current = pendingRunCommand.seq;
      executeCommandInTab(activeTab.id, pendingRunCommand.command);
    }
  }, [pendingRunCommand, activeTab, tabs.length, socket, socketConnected, projectName, executeCommandInTab]);

  const runnableCommand = activeNode ? buildRunCommandForFile(activeNode.relativePath, nodes) : null;

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!activeTab) return;

    if (e.key === "Enter") {
      e.preventDefault();
      if (activeTab.running) {
        const lineToSend = activeTab.draft;
        setTabs((prev) =>
          prev.map((t) =>
            t.id === activeTab.id
              ? {
                  ...t,
                  draft: "",
                  lines: appendTerminalChunk(t.lines, `${lineToSend}\n`),
                }
              : t
          )
        );
        socket?.emit("terminal:input", { termId: activeTab.id, data: `${lineToSend}\n` });
        return;
      }
      executeCommandInTab(activeTab.id, activeTab.draft);
      return;
    }

    if (e.ctrlKey && e.key.toLowerCase() === "c") {
      const selectedText = typeof window !== "undefined" ? window.getSelection()?.toString() : "";
      if (selectedText) {
        return; // Allow browser copy when text is highlighted
      }
      e.preventDefault();
      if (activeTab.running) {
        socket?.emit("terminal:signal", { termId: activeTab.id, signal: "SIGINT" });
      } else {
        const promptPath = activeTab.cwd ? `~/${activeTab.cwd}` : `~/${projectName}`;
        const cancelled = `\x1b[32m${username}@anvil\x1b[0m:\x1b[36m${promptPath}\x1b[0m$ ${activeTab.draft}^C\n`;
        setTabs((prev) =>
          prev.map((t) =>
            t.id === activeTab.id
              ? { ...t, draft: "", historyCursor: -1, lines: appendTerminalChunk(t.lines, cancelled) }
              : t
          )
        );
      }
      return;
    }

    if ((e.ctrlKey && e.key.toLowerCase() === "l") || (e.metaKey && e.key.toLowerCase() === "k")) {
      e.preventDefault();
      setTabs((prev) => prev.map((t) => (t.id === activeTab.id ? { ...t, lines: [] } : t)));
      return;
    }

    if (activeTab.running) return;

    if (e.key === "ArrowUp") {
      e.preventDefault();
      setTabs((prev) =>
        prev.map((t) => {
          if (t.id !== activeTab.id || t.history.length === 0) return t;
          const nextIdx = Math.min(t.history.length - 1, t.historyCursor + 1);
          return {
            ...t,
            historyCursor: nextIdx,
            draft: t.history[nextIdx] ?? t.draft,
          };
        })
      );
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setTabs((prev) =>
        prev.map((t) => {
          if (t.id !== activeTab.id) return t;
          if (t.historyCursor <= 0) {
            return { ...t, historyCursor: -1, draft: "" };
          }
          const nextIdx = t.historyCursor - 1;
          return {
            ...t,
            historyCursor: nextIdx,
            draft: t.history[nextIdx] ?? "",
          };
        })
      );
      return;
    }

    if (e.key === "Tab") {
      e.preventDefault();
      const { nextInput, suggestions } = autocompleteTerminalInput(activeTab.draft, activeTab.cwd, nodes);
      setTabs((prev) =>
        prev.map((t) => {
          if (t.id !== activeTab.id) return t;
          const nextLines =
            suggestions.length > 1
              ? appendTerminalChunk(
                  t.lines,
                  `\x1b[36m${suggestions.join("   ")}\x1b[0m\n`
                )
              : t.lines;
          return { ...t, draft: nextInput, lines: nextLines };
        })
      );
    }
  };

  if (!activeTab) return null;
  const promptPath = activeTab.cwd ? `~/${activeTab.cwd}` : `~/${projectName}`;

  return (
    <div className="flex-1 min-h-0 h-full flex bg-[#131417] text-[#ededef] overflow-hidden">
      {/* Main Interactive Shell Viewport */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Compact Terminal Controls Bar */}
        <div className="h-8 px-3 bg-[#1b1c20] border-b border-[#2b2d34] flex items-center justify-between text-[11px] shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                activeTab.running
                  ? "bg-[#ff9f0a] animate-pulse"
                  : activeTab.ready && socketConnected
                  ? "bg-[#30d158]"
                  : "bg-[#6d707a]"
              }`}
            />
            <span className="font-mono text-[#d4d6dc] truncate">
              {activeTab.label} — {promptPath}
            </span>
            {activeTab.running && (
              <span className="h-5 inline-flex items-center text-[10px] font-mono text-[#ffd180] px-1.5 ide-badge bg-[#ff9f0a]/10 border border-[#ff9f0a]/30">
                Running
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {runnableCommand && activeNode && (
              <button
                type="button"
                onClick={() => executeCommandInTab(activeTab.id, runnableCommand)}
                title={`Run ${activeNode.name} in terminal`}
                className="ide-btn ide-btn-active h-6 px-2.5 text-[10.5px] cursor-pointer"
              >
                <Play className="w-3 h-3 shrink-0" />
                Run {activeNode.name}
              </button>
            )}

            {activeTab.running && (
              <button
                type="button"
                onClick={() => socket?.emit("terminal:signal", { termId: activeTab.id, signal: "SIGINT" })}
                title="Interrupt Running Process (Ctrl+C)"
                className="ide-btn ide-btn-danger h-6 px-2.5 text-[10.5px] cursor-pointer"
              >
                <Square className="w-3 h-3 shrink-0" />
                Stop (^C)
              </button>
            )}

            <button
              type="button"
              onClick={() => handleAddTerminal("cloud")}
              disabled={tabs.length >= MAX_TABS}
              title="New Terminal (Ctrl+Shift+`)"
              className="ide-btn ide-btn-ghost disabled:opacity-35 h-6 w-6 p-0 cursor-pointer sm:hidden"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() =>
                setTabs((prev) => prev.map((t) => (t.id === activeTab.id ? { ...t, lines: [] } : t)))
              }
              title="Clear Terminal (Ctrl+L)"
              className="ide-btn ide-btn-ghost h-6 w-6 p-0 cursor-pointer"
            >
              <Ban className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={onToggleMaximize}
              title={isMaximized ? "Restore Panel Size" : "Maximize Terminal Panel"}
              className="ide-btn ide-btn-ghost h-6 w-6 p-0 cursor-pointer"
            >
              {isMaximized ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        {/* Scrollback & Interactive Prompt */}
        <div
          className="flex-1 overflow-y-auto px-3.5 py-2.5 font-mono text-[12.5px] leading-[1.48] select-text cursor-text"
          onClick={() => {
            const sel = typeof window !== "undefined" ? window.getSelection() : null;
            if (!sel || sel.isCollapsed) {
              inputRef.current?.focus();
            }
          }}
        >
          {activeTab.lines.map((line, lineIdx) => (
            <div key={lineIdx} className="whitespace-pre-wrap break-all min-h-[1.2em]">
              {parseAnsiSegments(line).map((seg, segIdx) => (
                <span
                  key={segIdx}
                  style={{
                    color: seg.color,
                    backgroundColor: seg.bgColor,
                  }}
                  className={[
                    seg.bold ? "font-semibold" : "",
                    seg.dim ? "opacity-65" : "",
                    seg.italic ? "italic" : "",
                    seg.underline ? "underline" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                >
                  {seg.text}
                </span>
              ))}
            </div>
          ))}

          {/* Live Prompt / Stdin Input Row */}
          <div className="flex items-center gap-1.5 mt-0.5 leading-[1.48]">
            {activeTab.running ? (
              <span className="text-[#ffd180] shrink-0 text-[12px] font-semibold select-none">
                stdin &rsaquo;
              </span>
            ) : (
              <span className="shrink-0 select-none text-[12.5px] leading-[1.48]">
                <span className="text-[#30d158] font-semibold">{username}@anvil</span>
                <span className="text-[#6d707a]">:</span>
                <span className="text-[#6cb6ff]">{promptPath}</span>
                <span className="text-[#8b8f99] ml-1">$</span>
              </span>
            )}
            <input
              ref={inputRef}
              type="text"
              value={activeTab.draft}
              onChange={(e) => {
                const val = e.target.value;
                setTabs((prev) => prev.map((t) => (t.id === activeTab.id ? { ...t, draft: val } : t)));
              }}
              onKeyDown={handleInputKeyDown}
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              autoCorrect="off"
              aria-label="Workspace terminal command input"
              placeholder={
                activeTab.running
                  ? "Type stdin and press Enter (or Ctrl+C to interrupt)..."
                  : socketConnected
                  ? "Enter command (e.g. ls, python3 main.py, node main.js)..."
                  : "Connecting shell..."
              }
              className="flex-1 min-w-0 bg-transparent text-[#ffffff] placeholder:text-[#555863] focus:outline-none font-mono text-[12.5px] leading-[1.48] caret-[#0a84ff] p-0"
            />
          </div>
          <div ref={scrollEndRef} />
        </div>
      </div>

      {/* VS Code-style Right Terminal Instances Sidebar */}
      <aside className="w-44 shrink-0 border-l border-[#2b2d34] bg-[#18191d] hidden sm:flex flex-col">
        <div className="h-8 px-2 border-b border-[#2b2d34] flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[#8b8f99] shrink-0">
          <span className="flex items-center gap-1 min-w-0">
            <SquareTerminal className="w-3 h-3 text-[#0a84ff] shrink-0" />
            <span className="truncate">Shells ({tabs.length}/{MAX_TABS})</span>
          </span>
          <div className="flex items-center gap-1 shrink-0">
            {typeof window !== "undefined" && window.anvilDesktop?.localAgent && (
              <button
                type="button"
                onClick={() => handleAddTerminal("local")}
                disabled={tabs.length >= MAX_TABS}
                title="New Local Shell (Desktop Agent)"
                className="ide-btn ide-btn-ghost text-[9px] px-1.5 h-5 text-[#30d158] hover:bg-[#30d158]/10 cursor-pointer"
              >
                + Local
              </button>
            )}
            <button
              type="button"
              onClick={() => handleAddTerminal("cloud")}
              disabled={tabs.length >= MAX_TABS}
              title="New Cloud Terminal (Remote PTY)"
              className="ide-btn ide-btn-ghost disabled:opacity-35 h-5 w-5 p-0 cursor-pointer"
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto py-1 space-y-0.5">
          {tabs.map((tab) => {
            const isSelected = tab.id === activeTab.id;
            return (
              <div
                key={tab.id}
                onClick={() => {
                  setActiveTabId(tab.id);
                  setTimeout(() => inputRef.current?.focus(), 20);
                }}
                className={`group h-7 flex items-center justify-between gap-1.5 px-2.5 text-[11px] font-mono cursor-pointer border-l-2 transition-colors ${
                  isSelected
                    ? "bg-[#23262f] border-l-[#0a84ff] text-white"
                    : "hover:bg-[#1f2128] border-l-transparent text-[#8b8f99]"
                }`}
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <TerminalIcon
                    className={`w-3 h-3 shrink-0 ${
                      tab.running ? "text-[#ff9f0a]" : isSelected ? "text-[#6cb6ff]" : "text-[#6d707a]"
                    }`}
                  />
                  <span className="truncate">{tab.label}</span>
                  {tab.kind === "local" ? (
                    <span className="text-[8px] uppercase tracking-wider px-1 py-0.2 rounded bg-[#30d158]/15 text-[#30d158] border border-[#30d158]/30 shrink-0">
                      local
                    </span>
                  ) : (
                    <span className="text-[8px] uppercase tracking-wider px-1 py-0.2 rounded bg-[#0a84ff]/15 text-[#6cb6ff] border border-[#0a84ff]/30 shrink-0">
                      cloud
                    </span>
                  )}
                  {tab.cwd && (
                    <span className="text-[9px] text-[#6d707a] truncate">/{tab.cwd}</span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleKillTerminal(tab.id);
                  }}
                  title="Kill Terminal"
                  className="opacity-50 group-hover:opacity-100 ide-btn ide-btn-ghost h-5 w-5 p-0 hover:bg-[#3c1e1e] hover:text-[#ffa198] cursor-pointer shrink-0 transition-opacity"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            );
          })}
        </div>
      </aside>
    </div>
  );
};
