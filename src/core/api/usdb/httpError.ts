// src/core/api/usdb/httpError.ts
// A failed USDB HTTP response as a typed error, so a rate limit is told by
// its status (and Retry-After), not by searching messages for "429".

import { Cause, Runtime } from "effect";

/** A non-OK USDB response. The message keeps "<what>: <status> <text>". */
export class UsdbHttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** Milliseconds the server asks to wait (Retry-After), if it said so. */
    readonly retryAfterMs: number | null,
  ) {
    super(message);
    this.name = "UsdbHttpError";
  }
}

/** Retry-After as milliseconds from `nowMs`: delta seconds or an HTTP date; null if absent, broken or past. */
export const parseRetryAfter = (value: string | null, nowMs = Date.now()): number | null => {
  if (value === null) return null;
  const text = value.trim();
  if (/^\d+$/.test(text)) return Number(text) * 1000;
  const at = Date.parse(text);
  if (Number.isNaN(at) || at <= nowMs) return null;
  return at - nowMs;
};

export const httpErrorOf = (
  response: Response,
  what: string,
  nowMs = Date.now(),
): UsdbHttpError =>
  new UsdbHttpError(
    `${what}: ${response.status} ${response.statusText}`,
    response.status,
    parseRetryAfter(response.headers.get("retry-after"), nowMs),
  );

/** The error itself, or the one inside a FiberFailure (Effect.runPromise wraps failures). */
const unwrap = (error: unknown): unknown =>
  Runtime.isFiberFailure(error) ? Cause.squash(error[Runtime.FiberFailureCauseId]) : error;

/**
 * HTTP 429 or 503, from a status field (UsdbHttpError or any error that
 * carries one), with the wait the server asked for; null otherwise.
 */
export const rateLimitOf = (error: unknown): { retryAfterMs: number | null } | null => {
  const inner = unwrap(error);
  if (typeof inner !== "object" || inner === null || !("status" in inner)) return null;
  const { status } = inner as { status: unknown };
  if (status !== 429 && status !== 503) return null;
  const wait = inner instanceof UsdbHttpError ? inner.retryAfterMs : null;
  return { retryAfterMs: wait };
};
