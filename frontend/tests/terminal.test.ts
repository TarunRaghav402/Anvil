import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TerminalView } from "../src/components/TerminalView";
import type { AnvilProjectNode } from "../src/types/anvil";
import {
  appendTerminalChunk,
  autocompleteTerminalInput,
  buildRunCommandForFile,
  parseAnsiSegments,
} from "../src/utils/terminalAnsi";

const sampleNodes: AnvilProjectNode[] = [
  {
    id: "n1",
    projectId: "p1",
    parentId: null,
    name: "main.py",
    relativePath: "main.py",
    nodeType: "text_file",
    storagePath: null,
    mimeType: "text/x-python",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "n2",
    projectId: "p1",
    parentId: null,
    name: "src",
    relativePath: "src",
    nodeType: "folder",
    storagePath: null,
    mimeType: "inode/directory",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "n3",
    projectId: "p1",
    parentId: "n2",
    name: "main.rs",
    relativePath: "src/main.rs",
    nodeType: "text_file",
    storagePath: null,
    mimeType: "text/x-rustsrc",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
];

describe("Workspace Integrated Terminal utilities & component", () => {
  it("parses ANSI SGR colors cleanly and strips cursor control sequences", () => {
    const segments = parseAnsiSegments("\x1b[1;32mPASS\x1b[0m \x1b[2Khello <script>");
    expect(segments[0]).toMatchObject({ text: "PASS", bold: true, color: "#34d399" });
    expect(segments[1]).toMatchObject({ text: " hello <script>" });
    expect(segments[1]?.bold).toBeUndefined();
    expect(segments[1]?.color).toBeUndefined();
  });

  it("handles carriage returns and caps terminal scrollback lines", () => {
    let lines = appendTerminalChunk([], "Step 1\rStep 2\nDone\n");
    expect(lines).toEqual(["Step 2", "Done", ""]);

    lines = appendTerminalChunk(["a", "b"], "c\nd\ne\nf", 3);
    expect(lines).toEqual(["d", "e", "f"]);
  });

  it("autocompletes commands and workspace file/folder paths", () => {
    const cmdComp = autocompleteTerminalInput("pyth", "", sampleNodes);
    expect(cmdComp.suggestions.length).toBeGreaterThanOrEqual(2);
    expect(cmdComp.nextInput).toBe("python");

    const fileComp = autocompleteTerminalInput("python3 ma", "", sampleNodes);
    expect(fileComp.nextInput).toBe("python3 main.py ");
    expect(fileComp.suggestions).toEqual([]);

    const nestedComp = autocompleteTerminalInput("cat src/m", "", sampleNodes);
    expect(nestedComp.nextInput).toBe("cat src/main.rs ");
  });

  it("maps runnable project files cleanly across languages", () => {
    expect(buildRunCommandForFile("main.py", sampleNodes)).toBe('python3 "main.py"');
    expect(buildRunCommandForFile("index.js", sampleNodes)).toBe('node "index.js"');
    expect(buildRunCommandForFile("index.ts", sampleNodes)).toBe('npx tsx "index.ts"');
    expect(buildRunCommandForFile("main.go", sampleNodes)).toBe('go run "main.go"');
    expect(buildRunCommandForFile("main.cpp", sampleNodes)).toContain("g++");
    expect(buildRunCommandForFile("Main.java", sampleNodes)).toContain("javac");
    expect(buildRunCommandForFile("src/main.rs", sampleNodes)).toContain("rustc");
    expect(buildRunCommandForFile("README.md", sampleNodes)).toBeNull();
  });

  it("renders TerminalView cleanly during SSR without browser globals", () => {
    const html = renderToStaticMarkup(
      React.createElement(TerminalView, {
        socket: null,
        socketConnected: false,
        projectId: "p1",
        projectName: "Pixel",
        username: "tarun",
        nodes: sampleNodes,
        activeNode: sampleNodes[0]!,
        focusSignal: 0,
        newTerminalSignal: 0,
        pendingRunCommand: null,
        isMaximized: false,
        onToggleMaximize: () => undefined,
      })
    );
    expect(html).toContain("Anvil Integrated Terminal");
    expect(html).toContain("tarun@anvil");
    expect(html).toContain("Run main.py");
    expect(html).toContain("sh #1");
  });
});
