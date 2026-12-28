import { expect, test } from "bun:test";
import { protectSecret } from "./protectSecret.ts";

(process.platform === "win32" ? test : test.skip)(
  "DPAPI round-trips a synthetic password including surrounding spaces",
  async () => {
    const secret = " synthetic test password äöü ";
    const protectedValue = await protectSecret(secret);
    expect(protectedValue).not.toContain(secret);
    expect(await protectSecret(protectedValue, true)).toBe(secret);
    await expect(
      protectSecret("bm90IGEgRFBBUEkgYmxvYg==", true),
    ).rejects.toThrow();
  },
  // Three PowerShell starts in a row; a cold Windows CI runner needs one to
  // two seconds each, which broke the default 5 s limit more than once.
  30_000,
);
