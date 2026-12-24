/**
 * Synthetic answers of the `github` and `spotify` providers, for
 * `FakeProviderOptions.respond`. Shapes follow the providers' public API
 * docs; every value is made up. The refusals matter most: a missing
 * permission is an answer the extension reads (`{ status, json }`), so the
 * account stays connected. Only a 401 can end a sign-in.
 */
import type { FakeProviderReply } from "./fakeHost.js";

const reply = (status: number, json: unknown): FakeProviderReply => ({ status, json });
const REFUSED = "Resource not accessible by integration";

export const githubReplies = Object.freeze({
  /** `POST /graphql`: a 200 with `data`. */
  graphql: (data: unknown): FakeProviderReply => reply(200, { data }),
  /**
   * `POST /graphql`, a permission refused: still a 200. `FORBIDDEN` nulls the
   * field at `path` and may leave other fields in `data`; `INSUFFICIENT_SCOPES`
   * refuses the whole query, with no `data`.
   */
  graphqlRefused: (type: "FORBIDDEN" | "INSUFFICIENT_SCOPES" = "FORBIDDEN", o: { data?: unknown; path?: string[] } = {}): FakeProviderReply =>
    type === "FORBIDDEN"
      ? reply(200, { data: o.data ?? null, errors: [{ type, path: o.path ?? [], message: REFUSED }] })
      : reply(200, { errors: [{ type, message: "Your token has not been granted the required scopes to execute this query." }] }),
  /** `POST /graphql`, out of points: a 200 with a `RATE_LIMITED` error. */
  graphqlRateLimited: (): FakeProviderReply => reply(200, { errors: [{ type: "RATE_LIMITED", message: "API rate limit exceeded for user ID 1." }] }),
  /** `GET /search/commits`. `total` over the items' count means more pages; `incomplete` that GitHub's search timed out. */
  commits: (items: readonly unknown[], o: { total?: number; incomplete?: boolean } = {}): FakeProviderReply =>
    reply(200, { total_count: o.total ?? items.length, incomplete_results: o.incomplete ?? false, items }),
  /** REST, a permission refused: a 403. */
  forbidden: (): FakeProviderReply => reply(403, { message: REFUSED, status: "403" }),
  /** REST, a rate limit: a 403 too. The engine passes no header on, so only `message` tells it from `forbidden`. */
  rateLimited: (): FakeProviderReply => reply(403, { message: "You have exceeded a secondary rate limit. Please wait a few minutes before you try again." }),
});

export const spotifyReplies = Object.freeze({
  /** `GET /v1/me/player/recently-played`: at most 50 plays, newest first. */
  recentlyPlayed: (items: readonly unknown[]): FakeProviderReply => reply(200, { items, limit: 50, next: null }),
  /** A permission refused: a 403. */
  forbidden: (message = "Insufficient client scope"): FakeProviderReply => reply(403, { error: { status: 403, message } }),
  rateLimited: (): FakeProviderReply => reply(429, { error: { status: 429, message: "API rate limit exceeded" } }),
});
