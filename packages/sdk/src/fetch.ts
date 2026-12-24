/**
 * `network.fetch` rules as pure functions (SDK 1.2.0, PRD §11.1, §11.2 step
 * 7). The engine and `@cadence-day/extensions-testing` both call these, so an
 * extension's tests see what the app does. No I/O, no clock, no token: the
 * engine makes the request and attaches the token; an extension only declares
 * and asks.
 */
import { deepFreeze, jsonCopy } from "./json.js";
import type { CapabilityQuery, FetchHostGrant, FetchMethod, FetchResponse, FetchScope } from "./types.js";

/** Catalogue limits for `network.fetch` (PRD §11.1, §11.2). */
export const FETCH_LIMITS = Object.freeze({
  /** `maxResponseKb` may be 1..512. */
  maxResponseKb: 512,
  /** `perHour` may be 1..120 requests per extension per device. */
  perHour: 120,
  /** The engine gives up after 10 s; the query answers `no-data`. */
  timeoutMs: 10_000,
  /** A POST body, as JSON, is at most this many characters. */
  bodyMaxChars: 8192,
  /** Plain JSON bodies nest at most this deep. */
  bodyMaxDepth: 16,
  /** The full URL, query string included. */
  urlMaxChars: 2048,
  /** Entries in `params.query`. */
  queryMaxEntries: 32,
});

export const FETCH_METHODS = ["GET", "POST"] as const satisfies readonly FetchMethod[];
/** A `network.fetch` query's `key`. */
export const FETCH_KEY = /^[A-Za-z0-9._-]{1,64}$/;

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * Why `host` is not an exact HTTPS host, or null when it is: a lower-case DNS
 * name of at least two labels, at most 253 characters, whose last label is
 * not all digits. That refuses schemes, ports, paths, user info, wildcards,
 * IPv4 and IPv6 literals, `localhost` and upper case.
 */
export function hostProblem(host: unknown): string | null {
  if (typeof host !== "string" || host === "") return "must be a non-empty string";
  if (host.includes("*")) return "must be exact: no wildcard";
  if (host.includes("://")) return "must be a host name, not a URL: the engine always uses https";
  if (host.includes(":") || host.startsWith("[")) return "must not carry a port or be an IPv6 address";
  if (/[/?#@\\\s]/.test(host)) return "must be a host name only: no path, query, user info or space";
  if (host !== host.toLowerCase()) return "must be lower case";
  if (host.length > 253) return "must be at most 253 characters";
  const labels = host.split(".");
  if (labels.length < 2) return "must be a fully qualified name (no localhost or single label)";
  if (!labels.every((l) => LABEL.test(l))) return "must be a DNS name (letters, digits, hyphens, dots)";
  if (/^\d+$/.test(labels[labels.length - 1]!)) return "must not be an IP address";
  return null;
}

/** Path characters (RFC 3986 pchar and "/"), with `%XX` escapes. */
const PATH_CHARS = /^(?:[A-Za-z0-9\-._~!$&'()*+,;=:@/]|%[0-9A-Fa-f]{2})*$/;

/**
 * Whether `path` is a clean absolute path: starts with "/", RFC 3986 path
 * characters only (no "?", "#", "\\" or space), no "." or ".." segment, no
 * "//", and no percent-encoded ".", "/" or "\\" that would smuggle one in.
 */
export function isCleanPath(path: unknown): path is string {
  if (typeof path !== "string" || !path.startsWith("/") || !PATH_CHARS.test(path)) return false;
  if (path.includes("//") || /%(2e|2f|5c)/i.test(path)) return false;
  return !path.split("/").some((seg) => seg === "." || seg === "..");
}

/**
 * Whether `path` is inside `prefix`, at a segment boundary: equal, or `prefix`
 * ends with "/" and `path` continues it, or `path` continues it with "/".
 * "/graphql" covers "/graphql" and "/graphql/x", never "/graphqlx".
 */
export function pathWithin(path: string, prefix: string): boolean {
  if (path === prefix) return true;
  if (!path.startsWith(prefix)) return false;
  return prefix.endsWith("/") || path[prefix.length] === "/";
}

/**
 * Whether a GraphQL document holds only queries (and fragments): every
 * top-level definition starts with `query`, `fragment` or `{`, at least one
 * is an operation, brackets balance, and strings and comments are closed. A
 * `mutation`, a `subscription`, a type-system definition or anything that
 * does not parse that far is refused. Not a full parser: the provider parses
 * it again, and the registry grants only read-only scopes.
 */
export function isGraphqlQueryOnly(doc: unknown): boolean {
  if (typeof doc !== "string" || doc.trim() === "" || doc.length > FETCH_LIMITS.bodyMaxChars) return false;
  const src = doc.replace(/"""(?:[^"\\]|\\[\s\S]|"(?!""))*"""|"(?:[^"\\\n\r]|\\.)*"|#[^\n\r]*/g, " ");
  if (/["#]/.test(src)) return false; // an unterminated string
  const close: Record<string, string> = { "{": "}", "(": ")", "[": "]" };
  const stack: string[] = [];
  let expectDefinition = true;
  let operations = 0;
  const token = /[{}()[\]]|[_A-Za-z][_0-9A-Za-z]*|[^\s,{}()[\]_A-Za-z]+/g;
  for (const [t] of src.replace(/^\uFEFF/, "").matchAll(token)) {
    if (t === "{" || t === "(" || t === "[") {
      if (stack.length === 0 && expectDefinition) {
        if (t !== "{") return false;
        operations++; // the `{ ... }` shorthand query
        expectDefinition = false;
      }
      stack.push(close[t]!);
      continue;
    }
    if (t === "}" || t === ")" || t === "]") {
      if (stack.pop() !== t) return false;
      if (stack.length === 0 && t === "}") expectDefinition = true;
      continue;
    }
    if (stack.length > 0 || !expectDefinition) continue;
    if (t === "query") operations++;
    else if (t !== "fragment") return false;
    expectDefinition = false;
  }
  return stack.length === 0 && expectDefinition && operations > 0;
}

/** A GraphQL request body on a `query-only` host: `{ query, variables?, operationName? }`, nothing else. */
function isQueryOnlyBody(body: unknown): boolean {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return false;
  const b = body as Record<string, unknown>;
  if (!Object.keys(b).every((k) => k === "query" || k === "variables" || k === "operationName")) return false;
  if (b.variables !== undefined && (typeof b.variables !== "object" || b.variables === null || Array.isArray(b.variables))) return false;
  if (b.operationName !== undefined && typeof b.operationName !== "string") return false;
  return isGraphqlQueryOnly(b.query);
}

/** The request the engine makes for a valid query. The token is not part of it: the engine adds `Authorization`. */
export interface FetchRequest {
  /** `https://<host><path>` plus the encoded query string. */
  url: string;
  host: string;
  path: string;
  method: FetchMethod;
  /** POST: the JSON body as sent (`Content-Type: application/json`); GET: null. */
  body: string | null;
}

const enc = (v: string) => encodeURIComponent(v);

/**
 * A `network.fetch` query's `params` checked against the granted scope, or
 * null (the engine then answers `no-data` and makes no request). Passes only
 * when: the host is declared; the path is clean and inside a declared
 * `pathPrefix` for that host whose `methods` include the method; `query` is a
 * flat record of strings, finite numbers and booleans (at most 32); a GET has
 * no body; a POST body is plain JSON of at most 8192 characters and, when
 * every matching grant is `query-only`, a GraphQL query; the URL is at most
 * 2048 characters; no other key is present.
 */
export function checkFetchRequest(scope: Pick<FetchScope, "hosts">, params: unknown): Readonly<FetchRequest> | null {
  if (typeof params !== "object" || params === null || Array.isArray(params)) return null;
  const p = params as Record<string, unknown>;
  if (!Object.keys(p).every((k) => ["host", "path", "method", "query", "body"].includes(k))) return null;
  const { host, path, method } = p;
  if (typeof host !== "string" || !isCleanPath(path) || (method !== "GET" && method !== "POST")) return null;
  const matching = (Array.isArray(scope.hosts) ? scope.hosts : []).filter(
    (g: FetchHostGrant) => g.host === host && Array.isArray(g.methods) && g.methods.includes(method) && pathWithin(path, g.pathPrefix),
  );
  if (matching.length === 0) return null;

  let search = "";
  if (p.query !== undefined) {
    if (typeof p.query !== "object" || p.query === null || Array.isArray(p.query)) return null;
    const proto = Object.getPrototypeOf(p.query);
    if (proto !== Object.prototype && proto !== null) return null;
    const entries = Object.entries(p.query as Record<string, unknown>);
    if (entries.length > FETCH_LIMITS.queryMaxEntries) return null;
    const parts: string[] = [];
    for (const [k, v] of entries) {
      const ok = typeof v === "string" || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v));
      if (k === "" || !ok) return null;
      parts.push(`${enc(k)}=${enc(String(v))}`);
    }
    if (parts.length) search = `?${parts.join("&")}`;
  }

  let body: string | null = null;
  if (method === "GET") {
    if (p.body !== undefined) return null;
  } else {
    if (p.body === undefined) return null;
    const copy = jsonCopy(p.body, FETCH_LIMITS.bodyMaxDepth);
    if (!copy.ok) return null;
    body = JSON.stringify(copy.value);
    if (body.length > FETCH_LIMITS.bodyMaxChars) return null;
    if (matching.every((g) => g.graphql === "query-only") && !isQueryOnlyBody(copy.value)) return null;
  }
  const url = `https://${host}${path}${search}`;
  if (url.length > FETCH_LIMITS.urlMaxChars) return null;
  return Object.freeze({ url, host, path, method, body });
}

/** Whether a query's `key` is usable for `network.fetch`. */
export function isFetchKey(key: unknown): key is string {
  return typeof key === "string" && FETCH_KEY.test(key);
}

/** UTF-8 byte length, without TextEncoder (not in every JS engine the app runs). */
function utf8Length(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}

/**
 * What the extension gets from the provider's final answer, or null
 * (`no-data`): only a status of 200..299 or 400..499 (except 401, which the
 * engine answers with one refresh and one retry, and 407), with a
 * body of at most `maxResponseKb` KB that parses as JSON. The engine calls it
 * after it refused any redirect (`redirect: "manual"`), so a 3xx never
 * reaches here as a success. The result is deep-frozen: `{ status, json }`
 * and nothing else.
 */
export function acceptFetchResponse(status: number, bodyText: string | null, maxResponseKb: number): FetchResponse | null {
  const okStatus = (status >= 200 && status <= 299) || (status >= 400 && status <= 499 && status !== 401 && status !== 407);
  if (!Number.isInteger(status) || !okStatus || typeof bodyText !== "string") return null;
  const limit = Math.min(Math.max(0, Math.floor(maxResponseKb)), FETCH_LIMITS.maxResponseKb) * 1024;
  if (bodyText.length > limit || utf8Length(bodyText) > limit) return null;
  let json: unknown;
  try {
    json = JSON.parse(bodyText);
  } catch {
    return null;
  }
  return Object.freeze({ status, json: deepFreeze(json) });
}

/**
 * The queries a `followUp` may run (SDK 1.6.0), or null: the engine then
 * skips the whole follow-up and `select` runs with the first round's results.
 * All or nothing: `next` must be an array in which every entry is a
 * `network.fetch` query with a valid `key` that neither `first` (the first
 * round's queries) nor another entry uses, and `params` that
 * `checkFetchRequest` accepts for the granted scope. An empty array is a
 * valid "nothing more to ask".
 */
export function checkFollowUp(
  scope: Pick<FetchScope, "hosts"> | null | undefined, first: readonly CapabilityQuery[], next: unknown,
): readonly CapabilityQuery[] | null {
  if (!Array.isArray(next)) return null;
  const used = new Set<unknown>(first.filter((q) => q.capability === "network.fetch").map((q) => q.key));
  for (const q of next as unknown[]) {
    if (typeof q !== "object" || q === null) return null;
    const { capability, key, params } = q as Record<string, unknown>;
    if (capability !== "network.fetch" || !isFetchKey(key) || used.has(key)) return null;
    if (!scope || !checkFetchRequest(scope, params)) return null;
    used.add(key);
  }
  return next as CapabilityQuery[];
}
