import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import {
  ANVIL_RING_PARTIALS,
  MINECRAFT_ANVIL_STRIKES,
  anvilSound,
  buildAnvilStrikeWavDataUri,
} from "../src/utils/anvilAudio";
import { DesktopOnlyGate } from "../src/components/DesktopOnlyGate";
import {
  ANVIL_INTRO_TIMING,
  IntroSplash,
  readHammerAnimationElapsedMs,
  shouldDismissIntro,
} from "../src/components/IntroSplash";
import { Lobby } from "../src/components/Lobby";
import { QuickOpenModal } from "../src/components/QuickOpenModal";
import { SubscriptionModal } from "../src/components/SubscriptionModal";

describe("Anvil intro strike audio synthesizer", () => {
  const originalWindow = (globalThis as Record<string, unknown>).window;

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = originalWindow;
    }
  });

  it("defines ascending inharmonic metallic ring partials", () => {
    expect(ANVIL_RING_PARTIALS.length).toBeGreaterThanOrEqual(4);
    for (let i = 1; i < ANVIL_RING_PARTIALS.length; i++) {
      expect(ANVIL_RING_PARTIALS[i]!.ratio).toBeGreaterThan(ANVIL_RING_PARTIALS[i - 1]!.ratio);
      expect(ANVIL_RING_PARTIALS[i]!.decaySec).toBeGreaterThan(0);
    }
  });

  it("degrades gracefully without throwing when Web Audio API is unavailable", async () => {
    expect(anvilSound.isRunning()).toBe(false);
    await expect(anvilSound.unlock()).resolves.toBe(false);
    await expect(anvilSound.playStrike({ intensity: 1.0, baseFreqHz: 660 })).resolves.toBe(false);
  });

  it("does not hang on suspended AudioContext.resume() when autoplay is blocked", async () => {
    class MockBlockedAudioContext {
      state = "suspended";
      resume() {
        // Simulates Chromium keeping resume() pending until a user gesture occurs
        return new Promise<void>(() => {});
      }
    }
    (globalThis as Record<string, unknown>).window = {
      AudioContext: MockBlockedAudioContext,
    };

    const result = await anvilSound.playStrike({ intensity: 1.0, baseFreqHz: 660 });
    expect(result).toBe(false);
  });

  it("encodes valid RIFF WAVE PCM fallback data URI", () => {
    const uri = buildAnvilStrikeWavDataUri(660, 0.2);
    expect(uri.startsWith("data:audio/wav;base64,")).toBe(true);
    const bytes = Buffer.from(uri.slice("data:audio/wav;base64,".length), "base64");
    expect(bytes.subarray(0, 4).toString("ascii")).toBe("RIFF");
    expect(bytes.subarray(8, 12).toString("ascii")).toBe("WAVE");
  });

  it("dismisses intro splash cleanly on skip, auth completion, or auth wait timeout", () => {
    // Still animating and not skipped: stay visible even if auth is ready
    expect(
      shouldDismissIntro({ animComplete: false, authReady: true, skipped: false, timedOut: false })
    ).toBe(false);

    // Animation completed while auth is still stalled and timeout hasn't fired yet
    expect(
      shouldDismissIntro({ animComplete: true, authReady: false, skipped: false, timedOut: false })
    ).toBe(false);

    // Normal completion: both animation and auth settled
    expect(
      shouldDismissIntro({ animComplete: true, authReady: true, skipped: false, timedOut: false })
    ).toBe(true);

    // User clicked Skip / pressed Escape even when authReady is false
    expect(
      shouldDismissIntro({ animComplete: false, authReady: false, skipped: true, timedOut: false })
    ).toBe(true);

    // Startup auth wait cap elapsed after animation completed so splash never hangs indefinitely
    expect(
      shouldDismissIntro({ animComplete: true, authReady: false, skipped: false, timedOut: true })
    ).toBe(true);
  });

  it("renders IntroSplash, DesktopOnlyGate, and Lobby cleanly without runtime exceptions", () => {
    const splashHtml = renderToStaticMarkup(
      React.createElement(IntroSplash, { authReady: false, onFinish: () => undefined })
    );
    expect(splashHtml).toContain("Skip");
    expect(splashHtml).toContain("ANVIL");

    const lobbyHtml = renderToStaticMarkup(
      React.createElement(
        DesktopOnlyGate,
        null,
        React.createElement(Lobby, {
          user: {
            id: "u1",
            username: "tarun",
            usernameLower: "tarun",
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
      )
    );
    expect(lobbyHtml).toContain("Join Live Session");
    expect(lobbyHtml).toContain("New Project on Drive");

    const subHtml = renderToStaticMarkup(
      React.createElement(SubscriptionModal, {
        user: {
          id: "u1",
          username: "tarun",
          usernameLower: "tarun",
          email: "tarunraghav.in@gmail.com",
          planTier: "admin",
          createdAt: "2026-01-01T00:00:00.000Z",
        },
        isOpen: true,
        onClose: () => undefined,
      })
    );
    expect(subHtml).toContain("Anvil Subscription &amp; Plans");
    expect(subHtml).toContain("Included with Admin Tier");
    expect(subHtml).toContain("min-h-full flex items-center justify-center");

    const quickOpenHtml = renderToStaticMarkup(
      React.createElement(QuickOpenModal, {
        open: true,
        nodes: [],
        onClose: () => undefined,
        onSelect: () => undefined,
      })
    );
    expect(quickOpenHtml).toContain("Quick Open file by name");
  });

  it("syncs Minecraft anvil strike timing constants and reads live CSS animation clock", () => {
    expect(ANVIL_INTRO_TIMING.strike1Ms).toBe(Math.round(ANVIL_INTRO_TIMING.hammerDurationMs * 0.3));
    expect(Math.floor(ANVIL_INTRO_TIMING.hammerDurationMs * 0.51)).toBe(ANVIL_INTRO_TIMING.strike2Ms);
    expect(MINECRAFT_ANVIL_STRIKES.second.baseFreqHz).toBeGreaterThan(
      MINECRAFT_ANVIL_STRIKES.first.baseFreqHz
    );
    expect(MINECRAFT_ANVIL_STRIKES.second.intensity).toBeGreaterThanOrEqual(
      MINECRAFT_ANVIL_STRIKES.first.intensity
    );

    expect(() => anvilSound.preloadStrikes()).not.toThrow();

    const mockEl = {
      getAnimations: () => [
        { animationName: "anvilHammerChoreography", currentTime: 765.4 },
      ],
    } as unknown as Element;
    expect(readHammerAnimationElapsedMs(mockEl, 500)).toBeCloseTo(765.4);
    expect(readHammerAnimationElapsedMs(null, 500)).toBe(500);
  });
});
