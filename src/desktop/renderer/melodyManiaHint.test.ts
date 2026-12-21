import { describe, expect, test } from "bun:test";
import { installHint } from "./melodyManiaHint.ts";

describe("installHint", () => {
  test("enabledWhileClosedIsDone", () => {
    expect(installHint({ enabled: true, gameRunning: false })).toBe("done");
  });

  test("notEnabledWhileClosedNeedsTheGame", () => {
    // No EnabledMods key or a failed write: the user must switch it on in game.
    expect(installHint({ enabled: false, gameRunning: false })).toBe("manual");
  });

  test("gameRunning", () => {
    expect(installHint({ enabled: false, gameRunning: true })).toBe("gameRunning");
  });
});
