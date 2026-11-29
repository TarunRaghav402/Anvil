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
      className="fixed inset-0 z-[100] bg-black/55 ide-backdrop-enter flex items-start justify-center pt-16 px-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl ide-window ide-sheet-enter overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-10 flex items-center gap-2.5 px-3.5 border-b border-[#2b2d34] bg-[#18191d]">
          <Search className="w-4 h-4 text-[#0a84ff] shrink-0" />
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
            className="flex-1 bg-transparent focus:outline-none text-[13px] text-white font-mono placeholder:text-[#6d707a]"
          />
          <kbd className="h-5 inline-flex items-center text-[10px] font-mono px-1.5 ide-badge bg-[#23252c] border border-[#323540] text-[#8b8f99] shrink-0">
            ESC
          </kbd>
        </div>

        <div className="max-h-72 overflow-y-auto py-1">
          {filtered.length === 0 ? (
            <div className="px-4 py-4 text-[12px] text-[#71747e] text-center">No matching files.</div>
          ) : (
            filtered.map((file, idx) => (
              <button
                key={file.id}
                type="button"
                onClick={() => {
                  onSelect(file);
                  onClose();
                }}
                className={`w-full h-8 text-left px-3.5 flex items-center gap-2 text-[12px] font-mono cursor-pointer border-l-2 transition-colors ${
                  idx === selectedIdx
                    ? "bg-[#232732] border-l-[#0a84ff] text-white"
                    : "hover:bg-[#23252c] border-l-transparent text-[#d4d6dc]"
                }`}
              >
                <FileCode2 className="w-3.5 h-3.5 text-[#6cb6ff] shrink-0" />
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
