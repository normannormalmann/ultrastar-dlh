import { describe, expect, test } from "bun:test";
import { failureReason } from "./failureReason.ts";

describe("failureReason", () => {
  test.each([
    ["Abgebrochen.", "cancelled"],
    [
      "error: Failed to install: torch-2.15.0.whl\n  Caused by: No space left on device (os error 112)",
      "diskFull",
    ],
    ["CUDA out of memory. Tried to allocate 2.00 GiB", "gpuMemory"],
    ["GPU-Speicher voll. Mit --device cpu erneut versuchen.", "gpuMemory"],
    [
      "ImportError: DLL load failed while importing _C: The specified module could not be found.",
      "dllLoad",
    ],
    [
      "OSError: [WinError 126] error loading c10.dll or one of its dependencies",
      "dllLoad",
    ],
    ["OSError: cannot load MSVCP140.dll", "vcRuntime"],
    [
      "Die Installation der Visual C++ Runtime wurde abgelehnt (Administratorrechte nicht erteilt).",
      "vcRuntime",
    ],
    [
      "Download der Visual C++ Runtime fehlgeschlagen: HTTP 503",
      "network",
    ],
    [
      "error: failed to remove file: Access is denied. (os error 5)",
      "fileLocked",
    ],
    [
      "The process cannot access the file because it is being used by another process. (os error 32)",
      "fileLocked",
    ],
    [
      "transcribe: ValueError: could not be found in huggingface | ConnectionError: HTTPSConnectionPool: Max retries exceeded",
      "network",
    ],
    ["error sending request for url (https://download.pytorch.org/whl/cu132/torch/)", "network"],
    ["uv-Download fehlgeschlagen: 502", "network"],
    ["getaddrinfo ENOTFOUND github.com", "network"],
    ["RuntimeError: CUDA error: no kernel image is available for execution on the device", "gpuDriver"],
    [
      "WARNING: [youtube] n challenge solving failed: Ensure you have a supported JavaScript runtime",
      "jsRuntime",
    ],
  ] as const)("%s -> %s", (detail, reason) => {
    expect(failureReason(detail)).toBe(reason);
  });

  test("an unknown or empty text has no reason: no guessed advice", () => {
    expect(failureReason("ValueError: invalid literal for int()")).toBeNull();
    expect(failureReason("")).toBeNull();
    expect(failureReason(undefined)).toBeNull();
    expect(failureReason(null)).toBeNull();
  });

  test("a full disk during a download is the disk, not the network", () => {
    expect(
      failureReason(
        "Failed to download torch: No space left on device (os error 112)",
      ),
    ).toBe("diskFull");
  });
});
