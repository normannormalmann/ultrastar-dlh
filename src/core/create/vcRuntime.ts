// The Microsoft Visual C++ runtime the AI packages need on Windows. torch,
// ctranslate2 and onnxruntime import MSVCP140.dll and friends, no wheel
// ships them, and a clean Windows does not have them: without this step
// the setup ends in "DLL load failed" on exactly the machines that never
// had a developer tool installed.
import { createWriteStream } from "node:fs";
import { access, mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type {
  CommandResult,
  InstallProgress,
  InstallRunner,
} from "./environment.ts";

/** Microsoft's permanent link to the current x64 redistributable. */
export const VC_REDIST_URL = "https://aka.ms/vs/17/release/vc_redist.x64.exe";

export const VC_RUNTIME_DLLS = [
  "msvcp140.dll",
  "msvcp140_1.dll",
  "vcruntime140.dll",
  "vcruntime140_1.dll",
] as const;

const MAX_BYTES = 100_000_000;

const exists = (path: string): Promise<boolean> =>
  access(path).then(
    () => true,
    () => false,
  );

/**
 * The runtime DLLs that System32 lacks. Empty on anything but a real
 * Windows: a test that only pretends to be win32 has no System32 to look at.
 */
export const missingVcRuntimeDlls = async (
  systemRoot: string | undefined = process.env.SystemRoot,
  fileExists: (path: string) => Promise<boolean> = exists,
  platform: NodeJS.Platform = process.platform,
): Promise<string[]> => {
  if (platform !== "win32") return [];
  const dir = join(systemRoot || "C:\\Windows", "System32");
  const found = await Promise.all(
    VC_RUNTIME_DLLS.map((dll) => fileExists(join(dir, dll))),
  );
  return VC_RUNTIME_DLLS.filter((_, i) => !found[i]);
};

/**
 * Whether the downloaded installer is Microsoft's: the link has no
 * published checksum, so its Authenticode signature is what is checked.
 * `output` is "<Status>|<signer subject>" as printed by signatureCommand.
 */
export const isMicrosoftSigned = (output: string): boolean => {
  const [status = "", subject = ""] = output.trim().split("|");
  return status === "Valid" && /(^|,\s*)O=Microsoft Corporation(,|$)/.test(subject);
};

/** PowerShell reads the path from a single-quoted literal: only ' needs care. */
export const signatureCommand = (path: string): string[] => [
  "-NoProfile",
  "-NonInteractive",
  "-Command",
  `$s = Get-AuthenticodeSignature -LiteralPath '${path.replaceAll("'", "''")}'; "$($s.Status)|$($s.SignerCertificate.Subject)"`,
];

/**
 * The installer's exit code as an outcome. 3010 asks for a restart that
 * the DLLs do not need to be loadable, 1638 means a newer version is there.
 */
export const vcRedistOutcome = (
  code: number,
): "installed" | "declined" | "failed" =>
  code === 0 || code === 3010 || code === 1638
    ? "installed"
    : code === 1602 || code === 1223
      ? "declined"
      : "failed";

type Fail = { schritt: "vcRuntime"; detail: string };
const fail = (detail: string): Fail => ({ schritt: "vcRuntime", detail });

const download = async (
  runner: InstallRunner,
  target: string,
  melde: (p: InstallProgress) => void,
): Promise<void> => {
  let antwort: Response;
  try {
    antwort = await runner.fetchFn(VC_REDIST_URL, {
      redirect: "follow",
      signal: AbortSignal.timeout(300_000),
    });
  } catch (error) {
    throw fail(
      `Download der Visual C++ Runtime fehlgeschlagen: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (!antwort.ok || !antwort.body)
    throw fail(
      `Download der Visual C++ Runtime fehlgeschlagen: HTTP ${antwort.status}`,
    );
  const gesamt = Number(antwort.headers.get("content-length") ?? 0);
  let empfangen = 0;
  const datei = createWriteStream(target);
  try {
    const reader = antwort.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      empfangen += value.byteLength;
      if (empfangen > MAX_BYTES) {
        await reader.cancel();
        throw fail("Download der Visual C++ Runtime ist unerwartet gross.");
      }
      if (!datei.write(value))
        await new Promise<void>((weiter) => datei.once("drain", weiter));
      if (gesamt > 0)
        melde({
          schritt: "vcRuntime",
          prozent: Math.min(1, empfangen / gesamt),
        });
    }
  } finally {
    await new Promise<void>((fertig) => datei.end(() => fertig()));
  }
};

/**
 * Makes sure the runtime is there: nothing to do when System32 has the
 * DLLs, otherwise Microsoft's installer is downloaded, its signature
 * checked and it is run. Windows asks for administrator rights at that
 * point; declining ends the setup with a message that says so.
 */
export const ensureVcRuntime = async (
  binDir: string,
  runner: InstallRunner,
  melde: (p: InstallProgress) => void,
): Promise<"present" | "installed"> => {
  const fehlend = await runner.missingVcRuntime();
  if (fehlend.length === 0) return "present";

  melde({ schritt: "vcRuntime", prozent: 0, detail: fehlend.join(", ") });
  await mkdir(binDir, { recursive: true });
  const installer = join(binDir, "vc_redist.x64.exe");
  try {
    await download(runner, installer, melde);

    const signatur: CommandResult = await runner.runCommand(
      "powershell.exe",
      signatureCommand(installer),
    );
    if (signatur.code !== 0 || !isMicrosoftSigned(signatur.stdout))
      throw fail(
        `Die heruntergeladene Visual C++ Runtime ist nicht von Microsoft signiert (${signatur.stdout.trim() || signatur.stderr.trim().slice(-200)}).`,
      );

    melde({ schritt: "vcRuntime", prozent: null });
    const lauf = await runner.runCommand(installer, [
      "/install",
      "/quiet",
      "/norestart",
    ]);
    const ausgang = vcRedistOutcome(lauf.code);
    if (ausgang === "declined")
      throw fail(
        "Die Installation der Visual C++ Runtime wurde abgelehnt (Administratorrechte nicht erteilt).",
      );
    if (ausgang === "failed")
      throw fail(
        `Die Installation der Visual C++ Runtime ist fehlgeschlagen (Code ${lauf.code}).`,
      );
  } finally {
    await rm(installer, { force: true }).catch(() => {});
  }

  const immerNoch = await runner.missingVcRuntime();
  if (immerNoch.length > 0)
    throw fail(
      `Nach der Installation der Visual C++ Runtime fehlen weiterhin: ${immerNoch.join(", ")}.`,
    );
  return "installed";
};
