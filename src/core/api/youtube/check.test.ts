import { expect, test } from "bun:test";
import { isSupportedDeno } from "./check.ts";

test("accepts Deno from 2.3.0 on, the oldest yt-dlp uses", () => {
  const output = (v: string) =>
    `deno ${v} (stable, release, x86_64-pc-windows-msvc)\r\nv8 15.8.62.23-rusty\r\ntypescript 6.0.3\r\n`;
  expect(isSupportedDeno(output("2.3.0"))).toBe(true);
  expect(isSupportedDeno(output("2.10.1"))).toBe(true);
  expect(isSupportedDeno(output("3.0.0"))).toBe(true);
  expect(isSupportedDeno(output("2.2.12"))).toBe(false);
  expect(isSupportedDeno(output("1.46.3"))).toBe(false);
  expect(isSupportedDeno("")).toBe(false);
});
