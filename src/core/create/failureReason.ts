// Sorts a failure's raw text (uv's stderr, a Python traceback line, a
// sidecar error detail) into a cause the UI can explain. The raw text stays
// what it is - English or German, from another program; the reason is what
// gets a translated "what you can do" next to it.

export type FailureReason =
  | "cancelled"
  | "vcRuntime"
  | "diskFull"
  | "gpuMemory"
  | "dllLoad"
  | "fileLocked"
  | "network"
  | "gpuDriver"
  | "jsRuntime";

// Order matters: the first match wins, the specific before the general.
// "network" comes late because words like "timed out" also appear in
// messages about locked files.
const RULES: readonly (readonly [FailureReason, RegExp])[] = [
  ["cancelled", /\bAbgebrochen\b|\bcancell?ed by user\b/i],
  [
    "diskFull",
    /No space left on device|ENOSPC|os error 112|not enough space on the disk|Es steht nicht gen(ü|ue)gend Speicherplatz|disk is full/i,
  ],
  ["gpuMemory", /out of memory|OutOfMemory|GPU-Speicher voll|Speicher voll/i],
  // A named runtime DLL is more telling than the general "DLL load failed".
  ["vcRuntime", /msvcp140|vcruntime140/i],
  [
    "dllLoad",
    /DLL load failed|WinError 126|WinError 127|WinError 193|error loading .*\.dll|specified module could not be found|cannot open shared object file/i,
  ],
  [
    "fileLocked",
    /Access is denied|Zugriff verweigert|PermissionError|EPERM|EBUSY|os error 5\b|os error 32\b|being used by another process|von einem anderen Prozess verwendet/i,
  ],
  [
    "jsRuntime",
    /JavaScript runtime|n challenge solving failed|Signature solving failed/i,
  ],
  [
    "network",
    /timed? ?out|ETIMEDOUT|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|getaddrinfo|ConnectionError|Connection (reset|refused|aborted)|ConnectTimeout|ReadTimeout|MaxRetryError|NameResolutionError|Temporary failure in name resolution|dns error|error sending request|Failed to (fetch|download)|fetch failed|LocalEntryNotFound|couldn't connect to|could not be found in huggingface|SSLError|CERTIFICATE_VERIFY_FAILED|certificate verify failed|ProxyError|HTTP (403|407|429|5\d\d)|status code:? (403|407|429|5\d\d)|Download\b.*fehlgeschlagen/i,
  ],
  // After "network": a failed download of the runtime is a network matter.
  ["vcRuntime", /Visual C\+\+ Runtime/i],
  [
    "gpuDriver",
    /CUDA error|CUDA driver|cudnn|no kernel image is available|NVIDIA driver|Found no NVIDIA driver/i,
  ],
];

/** The cause behind a failure text, or null when nothing recognizable is in it. */
export const failureReason = (
  detail: string | null | undefined,
): FailureReason | null => {
  if (!detail) return null;
  for (const [reason, pattern] of RULES) if (pattern.test(detail)) return reason;
  return null;
};
