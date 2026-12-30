import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { httpErrorOf, parseRetryAfter, rateLimitOf, UsdbHttpError } from "./httpError.ts";

const NOW = Date.UTC(2026, 11, 30, 12, 0, 0);

const response = (status: number, headers: Record<string, string> = {}) =>
  new Response("", { status, statusText: "Status", headers });

describe("parseRetryAfter", () => {
  test("seconds and an HTTP date become milliseconds from now", () => {
    expect(parseRetryAfter("120", NOW)).toBe(120_000);
    expect(parseRetryAfter(new Date(NOW + 30_000).toUTCString(), NOW)).toBe(30_000);
  });

  test("missing, broken or past values are null", () => {
    expect(parseRetryAfter(null, NOW)).toBeNull();
    expect(parseRetryAfter("soon", NOW)).toBeNull();
    expect(parseRetryAfter(new Date(NOW - 5_000).toUTCString(), NOW)).toBeNull();
  });
});

describe("rateLimitOf", () => {
  test("429 and 503 responses are rate limits, with their Retry-After", () => {
    expect(rateLimitOf(httpErrorOf(response(429, { "Retry-After": "90" }), "x", NOW))).toEqual({
      retryAfterMs: 90_000,
    });
    expect(rateLimitOf(httpErrorOf(response(503), "x", NOW))).toEqual({ retryAfterMs: null });
  });

  test("other statuses and plain messages that merely contain 429 are not", () => {
    expect(rateLimitOf(httpErrorOf(response(500), "x", NOW))).toBeNull();
    expect(rateLimitOf(new Error("Lyrics request failed: 429 Too Many Requests"))).toBeNull();
    expect(rateLimitOf(new Error("song 4290 not found"))).toBeNull();
    expect(rateLimitOf(null)).toBeNull();
  });

  test("a status field counts (fakes, other clients)", () => {
    expect(rateLimitOf(Object.assign(new Error("busy"), { status: 503 }))).toEqual({
      retryAfterMs: null,
    });
  });

  test("an error that went through Effect.runPromise is still recognised", async () => {
    const failing = Effect.tryPromise({
      try: async () => {
        throw httpErrorOf(response(429, { "Retry-After": "5" }), "Lyrics request failed", NOW);
      },
      catch: (e) => e as Error,
    });
    const error = await Effect.runPromise(failing).catch((e: unknown) => e);
    expect(error).not.toBeInstanceOf(UsdbHttpError);
    expect(rateLimitOf(error)).toEqual({ retryAfterMs: 5_000 });
  });

  test("the message keeps the old wording", () => {
    expect(httpErrorOf(response(429), "Lyrics request failed", NOW).message).toBe(
      "Lyrics request failed: 429 Status",
    );
  });
});
