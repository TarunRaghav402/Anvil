import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { FileCode2, Search } from "lucide-react";
import type { AnvilProjectNode } from "../types/anvil";

interface QuickOpenModalProps {
  open: boolean;
  nodes: AnvilProjectNode[];
  onClose: () => void;
  onSelect: (node: AnvilProjectNode) => void;
}

export const QuickOpenModal: React.FC<QuickOpenModalProps> = ({
  open,
  nodes,
  onClose,
  onSelect,
}) => {
  const [query, setQuery] = useState("");
  const [selectedIdx, setSelectedIdx] = useState(0);

  const files = useMemo(
    () =>
      nodes
        .filter((n) => n.nodeType !== "folder")
        .sort((a, b) => a.relativePath.localeCompare(b.relativePath)),
    [nodes]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return files;
    return files.filter((f) => f.relativePath.toLowerCase().includes(q));
  }, [files, query]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setSelectedIdx(0);
    }
  }, [open]);

  useEffect(() => {
    if (selectedIdx >= filtered.length) {
      setSelectedIdx(Math.max(0, filtered.length - 1));
    }
  }, [filtered.length, selectedIdx]);

  if (!open) return null;

  const modalContent = (
    <div
      className="fixed inset-0 z-[100] bg-black/55 backdrop-blur-xs flex items-start justify-center pt-16 px-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl d2-panel overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-[#252a35] bg-[#12151c]/70">
          <Search className="w-4 h-4 text-[#38bdf8]" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                onClose();
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                setSelectedIdx((i) => Math.min(filtered.length - 1, i + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSelectedIdx((i) => Math.max(0, i - 1));
              } else if (e.key === "Enter" && filtered[selectedIdx]) {
                e.preventDefault();
                onSelect(filtered[selectedIdx]!);
                onClose();
              }
            }}
            placeholder="Quick Open file by name (Ctrl/Cmd+P)..."
            className="flex-1 bg-transparent focus:outline-none text-[13px] text-white font-mono placeholder:text-[#64748b]"
          />
          <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[#1d222c] border border-[#2a303d] text-[#7b8799]">
            ESC
          </span>
        </div>

        <div className="max-h-72 overflow-y-auto p-1.5 space-y-0.5">
          {filtered.length === 0 ? (
            <div className="px-4 py-4 text-[12px] text-[#7b8799] text-center">No matching files.</div>
          ) : (
            filtered.map((file, idx) => (
              <button
                key={file.id}
                type="button"
                onClick={() => {
                  onSelect(file);
                  onClose();
                }}
                className={`w-full text-left px-3 py-2 rounded-lg flex items-center gap-2 text-[12px] font-mono cursor-pointer transition-colors ${
                  idx === selectedIdx
                    ? "bg-[#0ea5e9]/15 border border-[#0ea5e9]/35 text-white"
                    : "hover:bg-[#1e2430] text-[#cbd5e1] border border-transparent"
                }`}
              >
                <FileCode2 className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" />
                <span className="truncate">{file.relativePath}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(modalContent, document.body) : modalContent;
};
