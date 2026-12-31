import { describe, expect, test } from "bun:test";
import { bugReportUrl } from "./bugReport.ts";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) ultrastar/1.10.1 Chrome/140.0.0.0 Electron/45.0.0 Safari/537.36";

const bodyOf = (url: string): string =>
  new URL(url).searchParams.get("body") ?? "";

describe("bugReportUrl", () => {
  test("opens a new issue in the app's repository, labelled as bug", () => {
    const url = new URL(
      bugReportUrl({
        version: "1.10.1",
        userAgent: UA,
        uiLanguage: "de",
        binaries: null,
        env: null,
      }),
    );
    expect(url.origin + url.pathname).toBe(
      "https://github.com/normannormalmann/ultrastar-dlh/issues/new",
    );
    expect(url.searchParams.get("labels")).toBe("bug");
  });

  test("fills in version, system, tools and the AI environment", () => {
    const body = bodyOf(
      bugReportUrl({
        version: "1.10.1",
        userAgent: UA,
        uiLanguage: "es",
        binaries: { ytDlp: "managed", ffmpeg: "system", deno: "missing" },
        env: { state: "ready", torchVariante: "cu132" },
      }),
    );
    expect(body).toContain("- App: 1.10.1");
    expect(body).toContain("- System: Windows NT 10.0; Win64; x64");
    expect(body).toContain("- Electron: 45.0.0");
    expect(body).toContain("- Language: es");
    expect(body).toContain(
      "- Tools: yt-dlp managed, ffmpeg system, Deno missing",
    );
    expect(body).toContain("- AI environment: ready (cu132)");
  });

  test("leaves the failure detail out: it can contain the user's paths", () => {
    const body = bodyOf(
      bugReportUrl({
        version: "1.10.1",
        userAgent: UA,
        uiLanguage: "de",
        binaries: null,
        env: {
          state: "broken",
          fehler: { schritt: "torch", detail: "C:\\Users\\erika\\x failed" },
        },
      }),
    );
    expect(body).toContain("- AI environment: broken");
    expect(body).not.toContain("erika");
  });

  test("states that are not known yet show as a question mark", () => {
    const body = bodyOf(
      bugReportUrl({
        version: "1.10.1",
        userAgent: "something else",
        uiLanguage: "en",
        binaries: null,
        env: null,
      }),
    );
    expect(body).toContain("- System: unknown");
    expect(body).toContain("- Tools: yt-dlp ?, ffmpeg ?, Deno ?");
    expect(body).toContain("- AI environment: ?");
  });
});
