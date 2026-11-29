import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";

vi.mock("../src/config/firebase", () => ({
  auth: { currentUser: null },
  IS_EMULATOR_MODE: false,
}));

import { Lobby } from "../src/components/Lobby";

describe("Lobby interactive controls", () => {
  test("primary action buttons and refresh controls are not disabled on initial Lobby render", () => {
    const html = renderToStaticMarkup(
      React.createElement(Lobby, {
        user: {
          id: "u1",
          username: "tarunraghav",
          usernameLower: "tarunraghav",
          email: "tarunraghav.in@gmail.com",
          planTier: "admin",
          createdAt: "2026-01-01T00:00:00.000Z",
        },
        initialInviteCode: null,
        bannerNotice: null,
        onClearNotice: () => undefined,
        onOpenProject: () => undefined,
        onSignOut: async () => undefined,
      })
    );

    const buttonOpeningTag = (label: string): string => {
      const chunk = html
        .split("<button")
        .slice(1)
        .map((part) => part.split("</button>")[0] ?? "")
        .find((part) => part.includes(label));
      expect(chunk, `Expected button containing "${label}"`).toBeTruthy();
      return `<button${chunk!.split(">")[0]}>`;
    };

    expect(buttonOpeningTag("Join Session")).not.toMatch(/\sdisabled(?:=|\s|>)/);
    expect(buttonOpeningTag("Create Workspace")).not.toMatch(/\sdisabled(?:=|\s|>)/);
    expect(buttonOpeningTag("Create &amp; Open Project")).not.toMatch(/\sdisabled(?:=|\s|>)/);
    expect(buttonOpeningTag("Refresh")).not.toMatch(/\sdisabled(?:=|\s|>)/);
  });
});
