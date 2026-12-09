/**
 * SDK 1.5.0 rules as pure functions: the `openLink` URL check against a
 * `links.open` grant, and the manifest's `author.email` and `reference`.
 * The engine, `@cadence-day/extensions-testing` and `packages/check` (a
 * copy, kept equal by a test) all apply these. No I/O and no `URL` global:
 * the app's JavaScript engine does not implement every `URL` property, so
 * the parse is done by hand and stays strict.
 */
import { hostProblem, isCleanPath, pathWithin } from "./fetch.js";
import type { LinkHostGrant } from "./types.js";

/** A link, and a `reference`, is at most this many characters. */
export const LINK_URL_MAX_CHARS = 2048;
/** An `author.email` is at most this many characters (RFC 5321's path limit). */
export const AUTHOR_EMAIL_MAX_CHARS = 254;

/** `https://<host><path>`, nothing else: no user info, port, query or fragment. */
const LINK = /^https:\/\/([^/?#]*)(\/[^?#]*)?$/;

/**
 * The URL an `openLink` press may open, or null (the engine then ignores the
 * press). It must be a string of at most `LINK_URL_MAX_CHARS` characters,
 * start with `https://` (lower case), have no user info (`@`), port (`:`),
 * query string (`?`) or fragment (`#`), name a host exactly equal to a
 * declared host (lower case, `hostProblem` clean), and have a clean path
 * (`isCleanPath`) inside that host's `pathPrefix` at a segment boundary
 * (`pathWithin`). The URL comes back unchanged.
 */
export function checkLinkUrl(url: unknown, hosts: readonly LinkHostGrant[] | undefined): string | null {
  if (typeof url !== "string" || url.length > LINK_URL_MAX_CHARS) return null;
  const m = LINK.exec(url);
  if (!m) return null;
  const host = m[1]!;
  const path = m[2] ?? "";
  if (hostProblem(host) !== null) return null; // user info, port, IP, upper case, wildcard
  if (!isCleanPath(path)) return null;
  const ok = (Array.isArray(hosts) ? hosts : []).some(
    (g) => g && g.host === host && typeof g.pathPrefix === "string" && pathWithin(path, g.pathPrefix),
  );
  return ok ? url : null;
}

/** Local part: dot-atoms of the printable ASCII RFC 5322 allows, no quoting. */
const LOCAL = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;

/**
 * Whether `value` is one plain email address: `local@domain`, at most
 * `AUTHOR_EMAIL_MAX_CHARS` characters, no display name, no `mailto:`, no
 * quoted local part, no IP literal, a domain of at least two DNS labels
 * (any case) whose last label is not all digits.
 */
export function isPlainEmail(value: unknown): value is string {
  if (typeof value !== "string" || value.length > AUTHOR_EMAIL_MAX_CHARS) return false;
  const at = value.lastIndexOf("@");
  if (at <= 0 || at !== value.indexOf("@")) return false;
  const local = value.slice(0, at);
  const domain = value.slice(at + 1).toLowerCase();
  return local.length <= 64 && LOCAL.test(local) && hostProblem(domain) === null;
}

/**
 * Why `value` is not a usable `reference`, or null: a string of at most
 * `LINK_URL_MAX_CHARS` characters, `https://` (lower case), no user info or
 * port, a clean lower-case host (`hostProblem`), no whitespace, and an
 * optional path, query and fragment. It is only ever shown as a link.
 */
export function referenceProblem(value: unknown): string | null {
  if (typeof value !== "string" || value === "") return "must be a non-empty string";
  if (value.length > LINK_URL_MAX_CHARS) return `must be at most ${LINK_URL_MAX_CHARS} characters`;
  if (/\s/.test(value)) return "must not contain whitespace";
  const m = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(value);
  if (!m) return "must be an absolute https:// URL";
  if (m[1] !== "https") return `must use https:, not ${m[1]}:`;
  const rest = /^https:\/\/([^/?#]*)([/?#].*)?$/.exec(value);
  if (!rest) return "must be an absolute https:// URL";
  const authority = rest[1]!;
  if (authority.includes("@")) return "must not carry credentials (user info)";
  const problem = hostProblem(authority);
  return problem ? `host ${problem}` : null;
}
