import React, { useEffect, useMemo, useState } from "react";
import { ExternalLink, RefreshCw, Play } from "lucide-react";
import { api, apiUrl } from "../services/api";
import type { AnvilProjectNode } from "../types/anvil";

interface LivePreviewPaneProps {
  projectId: string;
  entryFile: string;
  nodes: AnvilProjectNode[];
  reloadSeq: number;
  onChangeEntryFile: (entryFile: string) => Promise<void>;
}

export const LivePreviewPane: React.FC<LivePreviewPaneProps> = ({
  projectId,
  entryFile,
  nodes,
  reloadSeq,
  onChangeEntryFile,
}) => {
  const [previewToken, setPreviewToken] = useState<string | null>(null);
  const [manualTick, setManualTick] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const htmlFiles = useMemo(
    () =>
      nodes
        .filter((n) => n.nodeType === "text_file" && /\.html?$/i.test(n.name))
        .map((n) => n.relativePath),
    [nodes]
  );

  useEffect(() => {
    let cancelled = false;
    setError(null);
    void (async () => {
      try {
        const res = await api.issuePreviewToken(projectId);
        if (!cancelled) setPreviewToken(res.token);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Could not initialize preview.");
        }
      }
    })();

    // Refresh short-lived capability token every 20 minutes
    const timer = setInterval(() => {
      void api
        .issuePreviewToken(projectId)
        .then((r) => {
          if (!cancelled) setPreviewToken(r.token);
        })
        .catch(() => undefined);
    }, 20 * 60 * 1000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [projectId]);

  const cleanEntry = (entryFile || "index.html").replace(/^\/+/, "");
  const hasHtmlEntry = htmlFiles.includes(cleanEntry) || htmlFiles.length > 0;
  const activeHtmlTarget = htmlFiles.includes(cleanEntry)
    ? cleanEntry
    : htmlFiles[0] ?? cleanEntry;
  const iframeSrc =
    previewToken && hasHtmlEntry
      ? apiUrl(`/api/preview/${projectId}/t/${previewToken}/${activeHtmlTarget}?v=${reloadSeq}_${manualTick}`)
      : "";

  const handleOpenInNewTab = async () => {
    if (!hasHtmlEntry) return;
    try {
      const { token } = await api.issuePreviewToken(projectId);
      const url = apiUrl(`/api/preview/${projectId}/t/${token}/${activeHtmlTarget}`);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open preview tab.");
    }
  };

  return (
    <div className="h-full flex flex-col bg-[#16171a] border-l border-[#2b2d34]">
      <div className="h-9 px-3 bg-[#1b1c20] border-b border-[#2b2d34] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Play className="w-3.5 h-3.5 text-[#30d158] shrink-0" />
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#8b8f99] shrink-0">
            Live Preview
          </span>
          <select
            value={cleanEntry}
            onChange={(e) => void onChangeEntryFile(e.target.value)}
            title="Preview Entry File"
            className="ide-input h-6 px-2 text-[11px] font-mono max-w-[140px] cursor-pointer"
          >
            {!htmlFiles.includes(cleanEntry) && <option value={cleanEntry}>{cleanEntry}</option>}
            {htmlFiles.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            title="Refresh Live Preview"
            onClick={() => setManualTick((t) => t + 1)}
            className="ide-btn ide-btn-ghost h-6 w-6 p-0 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Open Preview in New Tab"
            onClick={() => void handleOpenInNewTab()}
            className="ide-btn ide-btn-ghost h-6 w-6 p-0 cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="flex-1 bg-white relative min-h-0">
        {error ? (
          <div className="h-full w-full bg-[#16171a] text-[#ffa198] p-4 text-[12px]">{error}</div>
        ) : !hasHtmlEntry ? (
          <div className="h-full w-full bg-[#16171a] ide-canvas text-[#8b8f99] p-6 flex flex-col items-center justify-center text-center space-y-2.5 ide-panel-enter">
            <div className="p-2.5 rounded-[6px] bg-[#0a84ff]/10 border border-[#0a84ff]/30">
              <Play className="w-5 h-5 text-[#0a84ff]" />
            </div>
            <div className="text-[13px] font-semibold text-white">
              Multi-Language Code Workspace
            </div>
            <p className="text-[12px] text-[#71747e] max-w-xs leading-relaxed">
              Live browser preview activates automatically when an <code className="text-[#6cb6ff]">.html</code> file is present.
              Run compiled or scripted code anytime in the integrated <strong className="text-[#ededef]">Terminal</strong>.
            </p>
          </div>
        ) : iframeSrc ? (
          <iframe
            title="Anvil Live Preview"
            src={iframeSrc}
            sandbox="allow-scripts allow-forms allow-modals"
            className="w-full h-full border-0 bg-[#141416]"
          />
        ) : (
          <div className="h-full w-full bg-[#1e1e1e] text-[#858585] p-4 text-[12px]">
            Starting preview...
          </div>
        )}
      </div>
    </div>
  );
};
