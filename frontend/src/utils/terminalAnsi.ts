import type { AnvilProjectNode } from "../types/anvil";

export interface AnsiSegment {
  text: string;
  color?: string;
  bgColor?: string;
  bold?: boolean;
  dim?: boolean;
  italic?: boolean;
  underline?: boolean;
}

const STANDARD_FG: Record<number, string> = {
  30: "#475569",
  31: "#f87171",
  32: "#34d399",
  33: "#fbbf24",
  34: "#60a5fa",
  35: "#c084fc",
  36: "#38bdf8",
  37: "#e2e8f0",
  90: "#64748b",
  91: "#fca5a5",
  92: "#6ee7b7",
  93: "#fde68a",
  94: "#93c5fd",
  95: "#d8b4fe",
  96: "#7dd3fc",
  97: "#ffffff",
};

const STANDARD_BG: Record<number, string> = {
  40: "#0f172a",
  41: "#7f1d1d",
  42: "#064e3b",
  43: "#78350f",
  44: "#1e3a8a",
  45: "#581c87",
  46: "#164e63",
  47: "#cbd5e1",
  100: "#334155",
  101: "#991b1b",
  102: "#065f46",
  103: "#92400e",
  104: "#1d4ed8",
  105: "#6b21a8",
  106: "#0e7490",
  107: "#f8fafc",
};

function xterm256ToCss(n: number): string | undefined {
  if (n < 0 || n > 255) return undefined;
  if (n < 8) return STANDARD_FG[30 + n];
  if (n < 16) return STANDARD_FG[90 + (n - 8)];
  if (n < 232) {
    const idx = n - 16;
    const r = Math.floor(idx / 36);
    const g = Math.floor((idx % 36) / 6);
    const b = idx % 6;
    const toVal = (c: number) => (c === 0 ? 0 : 55 + c * 40);
    return `rgb(${toVal(r)}, ${toVal(g)}, ${toVal(b)})`;
  }
  const gray = 8 + (n - 232) * 10;
  return `rgb(${gray}, ${gray}, ${gray})`;
}

// Strip non-SGR ANSI control sequences (OSC, cursor moves, erase sequences) cleanly
const NON_SGR_ESCAPE_REGEX = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-9;?]*[A-LN-Za-ln-z]/g;
const SGR_REGEX = /\x1b\[([0-9;]*)m/g;

export function parseAnsiSegments(rawLine: string): AnsiSegment[] {
  const cleaned = rawLine.replace(NON_SGR_ESCAPE_REGEX, "");
  const segments: AnsiSegment[] = [];

  let state: Omit<AnsiSegment, "text"> = {};
  let lastIdx = 0;

  SGR_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = SGR_REGEX.exec(cleaned)) !== null) {
    if (match.index > lastIdx) {
      segments.push({ text: cleaned.slice(lastIdx, match.index), ...state });
    }
    lastIdx = match.index + match[0].length;

    const params = match[1] === "" ? [0] : match[1]!.split(";").map((p) => Number.parseInt(p || "0", 10));
    for (let i = 0; i < params.length; i++) {
      const code = params[i]!;
      if (code === 0) {
        state = {};
      } else if (code === 1) {
        state = { ...state, bold: true };
      } else if (code === 2) {
        state = { ...state, dim: true };
      } else if (code === 3) {
        state = { ...state, italic: true };
      } else if (code === 4) {
        state = { ...state, underline: true };
      } else if (code === 22) {
        state = { ...state, bold: false, dim: false };
      } else if (code === 23) {
        state = { ...state, italic: false };
      } else if (code === 24) {
        state = { ...state, underline: false };
      } else if (code === 39) {
        state = { ...state, color: undefined };
      } else if (code === 49) {
        state = { ...state, bgColor: undefined };
      } else if (STANDARD_FG[code]) {
        state = { ...state, color: STANDARD_FG[code] };
      } else if (STANDARD_BG[code]) {
        state = { ...state, bgColor: STANDARD_BG[code] };
      } else if (code === 38 || code === 48) {
        const mode = params[i + 1];
        if (mode === 5 && params[i + 2] !== undefined) {
          const css = xterm256ToCss(params[i + 2]!);
          if (css) {
            state = code === 38 ? { ...state, color: css } : { ...state, bgColor: css };
          }
          i += 2;
        } else if (mode === 2 && params[i + 4] !== undefined) {
          const css = `rgb(${params[i + 2]}, ${params[i + 3]}, ${params[i + 4]})`;
          state = code === 38 ? { ...state, color: css } : { ...state, bgColor: css };
          i += 4;
        }
      }
    }
  }

  if (lastIdx < cleaned.length) {
    segments.push({ text: cleaned.slice(lastIdx), ...state });
  }

  return segments.length > 0 ? segments : [{ text: "" }];
}

/**
 * Merges a streamed chunk into terminal scrollback lines while supporting \r line overwrites.
 */
export function appendTerminalChunk(prevLines: string[], chunk: string, maxLines = 1500): string[] {
  if (!chunk) return prevLines;
  const lines = prevLines.length > 0 ? [...prevLines] : [""];

  const normalized = chunk.replace(/\r\n/g, "\n");
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i]!;
    if (ch === "\n") {
      lines.push("");
    } else if (ch === "\r") {
      lines[lines.length - 1] = "";
    } else {
      lines[lines.length - 1] = (lines[lines.length - 1] ?? "") + ch;
    }
  }

  return lines.length > maxLines ? lines.slice(lines.length - maxLines) : lines;
}

const COMMON_COMMANDS = [
  "cd",
  "clear",
  "echo",
  "export",
  "git",
  "go",
  "g++",
  "gcc",
  "help",
  "java",
  "javac",
  "ls",
  "mkdir",
  "node",
  "npm",
  "npx",
  "pwd",
  "python",
  "python3",
  "rm",
  "rustc",
  "cargo",
  "sh",
  "touch",
  "tsc",
];

function longestCommonPrefix(values: string[]): string {
  if (values.length === 0) return "";
  let prefix = values[0]!;
  for (let i = 1; i < values.length; i++) {
    while (!values[i]!.startsWith(prefix) && prefix.length > 0) {
      prefix = prefix.slice(0, -1);
    }
  }
  return prefix;
}

export function autocompleteTerminalInput(
  input: string,
  cwd: string,
  nodes: AnvilProjectNode[]
): { nextInput: string; suggestions: string[] } {
  const parts = input.split(/(\s+)/);
  const lastToken = parts[parts.length - 1] ?? "";
  const isFirstToken = parts.filter((p) => p.trim().length > 0).length <= 1 && !/\s$/.test(input);

  const candidates = new Set<string>();
  const cleanCwd = cwd.replace(/^\/+|\/+$/g, "");

  for (const node of nodes) {
    let rel = node.relativePath;
    if (cleanCwd) {
      if (!rel.startsWith(`${cleanCwd}/`)) continue;
      rel = rel.slice(cleanCwd.length + 1);
    }
    const firstSeg = rel.split("/")[0];
    if (!firstSeg) continue;
    const isFolder = node.nodeType === "folder" || rel.includes("/");
    const entry = isFolder ? `${firstSeg}/` : firstSeg;

    if (!lastToken.includes("/")) {
      candidates.add(entry);
    } else if (rel.startsWith(lastToken) || `${rel}/`.startsWith(lastToken)) {
      candidates.add(node.nodeType === "folder" ? `${rel}/` : rel);
    }
  }

  if (isFirstToken && !lastToken.includes("/")) {
    for (const cmd of COMMON_COMMANDS) {
      candidates.add(cmd);
    }
  }

  const matches = Array.from(candidates)
    .filter((c) => c.startsWith(lastToken))
    .sort((a, b) => a.localeCompare(b));

  if (matches.length === 0) {
    return { nextInput: input, suggestions: [] };
  }
  if (matches.length === 1) {
    const match = matches[0]!;
    const completed = match.endsWith("/") ? match : `${match} `;
    parts[parts.length - 1] = completed;
    return { nextInput: parts.join(""), suggestions: [] };
  }

  const common = longestCommonPrefix(matches);
  if (common.length > lastToken.length) {
    parts[parts.length - 1] = common;
    return { nextInput: parts.join(""), suggestions: matches };
  }
  return { nextInput: input, suggestions: matches };
}

export function buildRunCommandForFile(
  relativePath: string,
  nodes: AnvilProjectNode[] = []
): string | null {
  const lower = relativePath.toLowerCase();
  const quoted = `"${relativePath.replace(/"/g, '\\"')}"`;

  if (lower.endsWith(".py")) return `python3 ${quoted}`;
  if (lower.endsWith(".js") || lower.endsWith(".mjs") || lower.endsWith(".cjs")) return `node ${quoted}`;
  if (lower.endsWith(".ts")) return `npx tsx ${quoted}`;
  if (lower.endsWith(".sh")) return `sh ${quoted}`;
  if (lower.endsWith(".go")) return `go run ${quoted}`;
  if (lower.endsWith(".cpp") || lower.endsWith(".cc") || lower.endsWith(".cxx")) {
    return `g++ ${quoted} -std=c++17 -o app_out && ./app_out`;
  }
  if (lower.endsWith(".c")) {
    return `gcc ${quoted} -o app_out && ./app_out`;
  }
  if (lower.endsWith(".java")) {
    const base = relativePath.split("/").pop()?.replace(/\.java$/i, "") || "Main";
    const dir = relativePath.includes("/") ? relativePath.slice(0, relativePath.lastIndexOf("/")) : "";
    return dir ? `javac ${quoted} && java -cp "${dir}" ${base}` : `javac ${quoted} && java ${base}`;
  }
  if (lower.endsWith(".rs")) {
    const hasCargo = nodes.some((n) => n.relativePath.toLowerCase() === "cargo.toml");
    return hasCargo ? "cargo run" : `rustc ${quoted} -o app_out && ./app_out`;
  }
  return null;
}
