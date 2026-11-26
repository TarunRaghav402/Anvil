import { describe, expect, it } from "vitest";
import { detectMonacoLanguage, formatLanguageLabel } from "../src/utils/languages";

describe("Multi-language Monaco detection & labels", () => {
  it("maps major programming, scripting, DevOps, and query languages accurately", () => {
    expect(detectMonacoLanguage("main.py")).toBe("python");
    expect(detectMonacoLanguage("Main.java")).toBe("java");
    expect(detectMonacoLanguage("solver.cpp")).toBe("cpp");
    expect(detectMonacoLanguage("Program.cs")).toBe("csharp");
    expect(detectMonacoLanguage("server.go")).toBe("go");
    expect(detectMonacoLanguage("lib.rs")).toBe("rust");
    expect(detectMonacoLanguage("App.swift")).toBe("swift");
    expect(detectMonacoLanguage("MainActivity.kt")).toBe("kotlin");
    expect(detectMonacoLanguage("main.dart")).toBe("dart");
    expect(detectMonacoLanguage("Gemfile")).toBe("ruby");
    expect(detectMonacoLanguage("index.php")).toBe("php");
    expect(detectMonacoLanguage("deploy.sh")).toBe("shell");
    expect(detectMonacoLanguage("schema.sql")).toBe("sql");
    expect(detectMonacoLanguage("Dockerfile")).toBe("dockerfile");
    expect(detectMonacoLanguage("main.tf")).toBe("hcl");
    expect(detectMonacoLanguage("token.sol")).toBe("solidity");
  });

  it("formats readable labels cleanly", () => {
    expect(formatLanguageLabel("python", "main.py")).toBe("Python");
    expect(formatLanguageLabel("cpp", "engine.cpp")).toBe("C++");
    expect(formatLanguageLabel("cpp", "kernel.c")).toBe("C");
    expect(formatLanguageLabel("rust", "lib.rs")).toBe("Rust");
    expect(formatLanguageLabel("typescript", "App.tsx")).toBe("TypeScript React");
  });
});
