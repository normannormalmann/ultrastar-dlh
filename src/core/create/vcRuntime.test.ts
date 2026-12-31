import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  CommandResult,
  InstallProgress,
  InstallRunner,
} from "./environment.ts";
import {
  ensureVcRuntime,
  isMicrosoftSigned,
  missingVcRuntimeDlls,
  signatureCommand,
  VC_REDIST_URL,
  vcRedistOutcome,
} from "./vcRuntime.ts";

const SUBJECT =
  "CN=Microsoft Corporation, O=Microsoft Corporation, L=Redmond, S=Washington, C=US";

describe("missingVcRuntimeDlls", () => {
  test("names exactly the DLLs System32 lacks", async () => {
    const present = new Set(["msvcp140.dll", "vcruntime140.dll"]);
    const missing = await missingVcRuntimeDlls(
      "C:\\Windows",
      async (p) => present.has(p.split(/[\\/]/).at(-1) ?? ""),
      "win32",
    );
    expect(missing).toEqual(["msvcp140_1.dll", "vcruntime140_1.dll"]);
  });

  test("looks in System32 of the given system root", async () => {
    const asked: string[] = [];
    await missingVcRuntimeDlls(
      "D:\\Win",
      async (p) => {
        asked.push(p);
        return true;
      },
      "win32",
    );
    expect(asked[0]).toBe(join("D:\\Win", "System32", "msvcp140.dll"));
  });

  test("nothing is missing where there is no Windows", async () => {
    expect(
      await missingVcRuntimeDlls("C:\\Windows", async () => false, "linux"),
    ).toEqual([]);
  });
});

describe("isMicrosoftSigned", () => {
  test("a valid Microsoft signature passes", () => {
    expect(isMicrosoftSigned(`Valid|${SUBJECT}\r\n`)).toBe(true);
  });
  test("an unsigned or tampered file does not", () => {
    expect(isMicrosoftSigned("NotSigned|")).toBe(false);
    expect(isMicrosoftSigned(`HashMismatch|${SUBJECT}`)).toBe(false);
  });
  test("a valid signature of someone else does not", () => {
    expect(isMicrosoftSigned("Valid|CN=Evil, O=Evil Corp, C=US")).toBe(false);
    expect(
      isMicrosoftSigned("Valid|CN=x, O=Not Microsoft Corporation, C=US"),
    ).toBe(false);
  });
  test("a quote in the path cannot end the PowerShell literal", () => {
    expect(signatureCommand("C:\\a'b\\x.exe").at(-1)).toContain(
      "'C:\\a''b\\x.exe'",
    );
  });
});

describe("vcRedistOutcome", () => {
  test("success, restart wanted and newer-already-there count as installed", () => {
    expect(vcRedistOutcome(0)).toBe("installed");
    expect(vcRedistOutcome(3010)).toBe("installed");
    expect(vcRedistOutcome(1638)).toBe("installed");
  });
  test("a refused administrator prompt is declined, the rest failed", () => {
    expect(vcRedistOutcome(1602)).toBe("declined");
    expect(vcRedistOutcome(1223)).toBe("declined");
    expect(vcRedistOutcome(1603)).toBe("failed");
  });
});

describe("ensureVcRuntime", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "us-vcrt-"));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const ok: CommandResult = { code: 0, stdout: "", stderr: "" };
  const runnerWith = (o: {
    missing: string[][];
    signature?: string;
    installCode?: number;
    fetchStatus?: number;
    calls?: { cmd: string; args: string[] }[];
    fetched?: string[];
  }): InstallRunner => {
    let check = 0;
    return {
      fetchFn: (async (url: string) => {
        o.fetched?.push(String(url));
        return new Response(new Uint8Array([77, 90, 1, 2]), {
          status: o.fetchStatus ?? 200,
        });
      }) as unknown as typeof fetch,
      runCommand: async (cmd, args) => {
        o.calls?.push({ cmd, args });
        if (cmd === "powershell.exe")
          return { ...ok, stdout: o.signature ?? `Valid|${SUBJECT}` };
        return { ...ok, code: o.installCode ?? 0 };
      },
      freeDiskBytes: async () => null,
      missingVcRuntime: async () =>
        o.missing[Math.min(check++, o.missing.length - 1)] ?? [],
      platform: "win32",
    };
  };
  const quiet = (_: InstallProgress): void => {};

  test("does nothing when the runtime is there", async () => {
    const calls: { cmd: string; args: string[] }[] = [];
    const fetched: string[] = [];
    const result = await ensureVcRuntime(
      dir,
      runnerWith({ missing: [[]], calls, fetched }),
      quiet,
    );
    expect(result).toBe("present");
    expect(calls).toEqual([]);
    expect(fetched).toEqual([]);
  });

  test("downloads, checks the signature, installs quietly and cleans up", async () => {
    const calls: { cmd: string; args: string[] }[] = [];
    const fetched: string[] = [];
    const result = await ensureVcRuntime(
      dir,
      runnerWith({ missing: [["msvcp140.dll"], []], calls, fetched }),
      quiet,
    );
    expect(result).toBe("installed");
    expect(fetched).toEqual([VC_REDIST_URL]);
    expect(calls.map((c) => c.cmd)).toEqual([
      "powershell.exe",
      join(dir, "vc_redist.x64.exe"),
    ]);
    expect(calls[1]?.args).toEqual(["/install", "/quiet", "/norestart"]);
    expect(existsSync(join(dir, "vc_redist.x64.exe"))).toBe(false);
  });

  test("a file that is not Microsoft's is never run", async () => {
    const calls: { cmd: string; args: string[] }[] = [];
    await expect(
      ensureVcRuntime(
        dir,
        runnerWith({
          missing: [["msvcp140.dll"]],
          signature: "NotSigned|",
          calls,
        }),
        quiet,
      ),
    ).rejects.toMatchObject({ schritt: "vcRuntime" });
    expect(calls.map((c) => c.cmd)).toEqual(["powershell.exe"]);
    expect(existsSync(join(dir, "vc_redist.x64.exe"))).toBe(false);
  });

  test("a refused administrator prompt says so", async () => {
    await expect(
      ensureVcRuntime(
        dir,
        runnerWith({ missing: [["msvcp140.dll"]], installCode: 1602 }),
        quiet,
      ),
    ).rejects.toMatchObject({
      schritt: "vcRuntime",
      detail: expect.stringContaining("abgelehnt"),
    });
  });

  test("a failed download names the status", async () => {
    await expect(
      ensureVcRuntime(
        dir,
        runnerWith({ missing: [["msvcp140.dll"]], fetchStatus: 503 }),
        quiet,
      ),
    ).rejects.toMatchObject({
      schritt: "vcRuntime",
      detail: expect.stringContaining("HTTP 503"),
    });
  });

  test("DLLs still missing after a 'successful' install are an error", async () => {
    await expect(
      ensureVcRuntime(
        dir,
        runnerWith({ missing: [["msvcp140.dll"], ["msvcp140.dll"]] }),
        quiet,
      ),
    ).rejects.toMatchObject({
      schritt: "vcRuntime",
      detail: expect.stringContaining("msvcp140.dll"),
    });
  });
});
