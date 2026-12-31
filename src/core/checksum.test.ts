import { expect, test } from "bun:test";
import { checksumFor } from "./checksum.ts";
test("selects the exact release asset and rejects missing or malformed checksums", () => {
  const hash = "a".repeat(64);
  expect(
    checksumFor(`${"b".repeat(64)}  other.zip\n${hash} *uv.zip\n`, "uv.zip"),
  ).toBe(hash);
  expect(checksumFor(hash, "uv.zip")).toBe(hash);
  expect(() => checksumFor(`${hash}  other.zip`, "uv.zip")).toThrow();
  expect(() => checksumFor("abcd  uv.zip", "uv.zip")).toThrow();
});

test("reads the PowerShell format of Deno's Windows checksums", () => {
  const name = "deno-x86_64-pc-windows-msvc.zip";
  const hash =
    "A450F28DE01BCAD49005EB4A1963883E871C19A0A1F642292882E5D079F3482D";
  // The published file, blank lines and CRLF included.
  const manifest = (algorithm = "SHA256", digest = hash) =>
    `\r\nAlgorithm : ${algorithm}\r\nHash      : ${digest}\r\nPath      : C:\\a\\deno\\deno\\target\\release\\${name}\r\n\r\n`;
  expect(checksumFor(manifest(), name)).toBe(hash.toLowerCase());
  expect(() => checksumFor(manifest(), "other.zip")).toThrow();
  expect(() => checksumFor(manifest("MD5"), name)).toThrow();
  expect(() => checksumFor(manifest("SHA256", "abcd"), name)).toThrow();
});
