/**
 * `packages/check` for the extension library (PRD §5, §6): the manifest
 * validator and the source scan. One file with erasable TypeScript only and
 * no runtime import, so `node --test` can load it without a build step
 * (scripts/ci/extension-sdk-gate.test.mjs) and the public repo can ship it as is.
 */
import type { CapabilityId, OAuthProviderRegistry } from "@cadence-day/extensions-sdk";

export interface Finding {
  code: string;
  message: string;
  path?: string;
}

const CAPABILITIES = {
  "timeslice.context": {},
  "health.hourly": { maxDays: 30 },
  "location.segments": { maxDays: 7 },
  "calendar.events": { maxDays: 7 },
  "storage.kv": {},
  "auth.oauth": {},
  "network.fetch": {},
  "links.open": {},
} satisfies Record<CapabilityId, { maxDays?: number }>;
export const CAPABILITY_IDS = Object.keys(CAPABILITIES);
const HEALTH_METRICS = [
  "heartRate", "steps", "activeEnergy", "sleep", "workouts", "mindfulMinutes",
  "distanceWalkingRunning", "distanceCycling", "flightsClimbed", "exerciseMinutes",
  "standHours", "restingHeartRate", "heartRateVariability",
];
const CALENDAR_FIELDS = ["time", "title", "calendarColor"];
/** The SDK's `LOCATION_FIELDS` (1.4.0), copied; `__tests__` checks they are equal. */
export const LOCATION_FIELDS = ["radius", "distance", "activity", "segmentTimes"];
const SIZES = ["square", "half", "flow"];
const PLATFORMS = ["ios", "web", "android"];
const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
const KEBAB = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const LOCALE_TAG = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
/** The SDK's `FETCH_LIMITS` catalogue maxima, for untrusted input (a test keeps them equal). */
export const FETCH_MAX = { maxResponseKb: 512, perHour: 120 } as const;

/**
 * SDK 1.3.0's Tier 1 rules (`METRIC_LEGALITY`, `METRIC_UNITS`, `UNIT_PAIRS`,
 * `METRIC_KEY`, the limits), copied so this file keeps no runtime import;
 * `__tests__` checks they equal the SDK's.
 */
export const METRIC_LEGALITY: Record<string, { aggregates: readonly string[]; renderers: readonly string[] }> = {
  count: { aggregates: ["sum", "count"], renderers: ["stat"] },
  quantity: { aggregates: ["sum", "count"], renderers: ["stat"] },
  duration: { aggregates: ["sum", "count"], renderers: ["stat"] },
  level: { aggregates: ["latest", "mean"], renderers: ["stat"] },
  range: { aggregates: ["min", "mean", "max"], renderers: ["stat-range"] },
};
export const METRIC_UNITS = ["steps", "bpm", "kcal", "min", "h", "ms", "km", "mi", "m", "ft", "floors", "%"];
export const UNIT_PAIRS = [{ metric: "km", imperial: "mi" }, { metric: "m", imperial: "ft" }];
export const METRIC_KEY = /^[A-Za-z][A-Za-z0-9._-]{0,63}$/;
export const METRIC_LIMITS = { label: 24, description: 120, decimals: 3 } as const;
const METRIC_ROUNDINGS = ["half-up", "half-even", "floor", "ceil", "trunc"];
const METRIC_FIELDS = [
  "key", "label", "description", "kind", "unit", "source", "aggregate", "renderer", "sizes", "icon", "goodDirection", "precision", "detail",
];
/** The SDK's press limits (`PRESS_PARAMS_MAX_DEPTH`, `PRESS_PARAMS_MAX_CHARS`), for a card's `detail.params`. */
export const PRESS_LIMITS = { depth: 4, chars: 1024 } as const;
/** The first SDK contract with `detail`, `precision`, a locale-dependent unit and `gates`. */
export const TIER1_PREFS_SDK = "1.3.0";
/** The first SDK contract with a `location.segments` `day` window and location `fields`. */
export const LOCATION_DAY_SDK = "1.4.0";
/** The first SDK contract with `author.email`, `reference` and `links.open`. */
export const AUTHOR_REFERENCE_SDK = "1.5.0";
/** The SDK that added providers without scopes or PKCE, and the user's own OAuth client. */
export const PROVIDER_CLIENT_SDK = "1.6.0";
/**
 * Keys a manifest may never hold, anywhere outside `locales` (SDK 1.5.0): a
 * manifest can't certify itself. Certification is granted by Cadence in the
 * app (`extensions/certified-extensions.json`, a reviewed file).
 */
export const CERTIFICATION_KEYS = ["certified", "certifiedBy", "verified"];

/** The manifest's top-level keys (the JSON Schema's `properties`, `additionalProperties: false`). */
export const MANIFEST_KEYS = [
  "contractVersion", "id", "name", "summary", "icon", "version", "author", "reference", "engine", "platforms", "flag", "capabilities",
  "preferences", "widgets", "detailSheet", "timesliceMetrics", "data", "locales",
];

/**
 * The SDK's `hostProblem`, `isCleanPath` and `pathWithin`, copied so this file
 * keeps no runtime import; `__tests__` checks they agree case by case.
 */
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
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
  if (/^\d+$/.test(labels[labels.length - 1])) return "must not be an IP address";
  return null;
}
const PATH_CHARS = /^(?:[A-Za-z0-9\-._~!$&'()*+,;=:@/]|%[0-9A-Fa-f]{2})*$/;
export function isCleanPath(path: unknown): path is string {
  if (typeof path !== "string" || !path.startsWith("/") || !PATH_CHARS.test(path)) return false;
  if (path.includes("//") || /%(2e|2f|5c)/i.test(path)) return false;
  return !path.split("/").some((seg) => seg === "." || seg === "..");
}
export function pathWithin(path: string, prefix: string): boolean {
  if (path === prefix) return true;
  if (!path.startsWith(prefix)) return false;
  return prefix.endsWith("/") || path[prefix.length] === "/";
}

/**
 * The SDK's `isPlainEmail`, `referenceProblem` and their limits (1.5.0),
 * copied so this file keeps no runtime import; `__tests__` checks they agree
 * case by case.
 */
export const LINK_URL_MAX_CHARS = 2048;
export const AUTHOR_EMAIL_MAX_CHARS = 254;
const EMAIL_LOCAL = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
export function isPlainEmail(value: unknown): value is string {
  if (typeof value !== "string" || value.length > AUTHOR_EMAIL_MAX_CHARS) return false;
  const at = value.lastIndexOf("@");
  if (at <= 0 || at !== value.indexOf("@")) return false;
  const local = value.slice(0, at);
  const domain = value.slice(at + 1).toLowerCase();
  return local.length <= 64 && EMAIL_LOCAL.test(local) && hostProblem(domain) === null;
}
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

/** The provider capabilities (SDK 1.2.0, PRD §11.1). */
export const PROVIDER_CAPABILITIES = ["auth.oauth", "network.fetch"] as const;
/** Sensor capabilities `network.fetch` may never sit beside in v1 (rule 3, owner decision 15). */
export const SENSOR_CAPABILITIES = ["health.hourly", "location.segments", "calendar.events"] as const;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const arr = (v: unknown): v is unknown[] => Array.isArray(v);

/** `^x.y.z`, `~x.y.z` or exact; anything else is refused as unsupported. */
export function sdkSatisfies(range: string, version: string): boolean {
  const m = /^([\^~]?)(\d+)\.(\d+)\.(\d+)$/.exec(range);
  const v = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  if (!m || !v) return false;
  const [r, c] = [m.slice(2).map(Number), v.slice(1).map(Number)];
  const i = [0, 1, 2].find((k) => c[k] !== r[k]);
  const ge = i === undefined || c[i] > r[i];
  if (m[1] === "^") return c[0] === r[0] && ge;
  if (m[1] === "~") return c[0] === r[0] && c[1] === r[1] && ge;
  return c.join() === r.join();
}

type Win = { kind: "fragment" } | { kind: "day" } | { kind: "lastDays"; max: number };

/** fragment 0, day 1, lastDays its max: the SDK's `windowWidth`, for untrusted input. */
function width(w: Win): number {
  return w.kind === "fragment" ? 0 : w.kind === "day" ? 1 : w.max;
}

function windowFindings(id: string, w: unknown, allowDay: boolean, maxDays: number, at: string, name = "window"): Finding[] {
  const bad = (message: string): Finding[] => [{ code: "scope-invalid", message: `${id}: ${message}`, path: at }];
  if (!isObj(w)) return bad(`${name} missing`);
  if (w.kind === "fragment" || (allowDay && w.kind === "day")) return [];
  if (w.kind === "lastDays") {
    return Number.isInteger(w.max) && (w.max as number) >= 1 && (w.max as number) <= maxDays
      ? []
      : bad(`${name}: lastDays.max must be an integer 1..${maxDays}`);
  }
  return bad(`${name}.kind "${String(w.kind)}" is not allowed`);
}

/**
 * `window` (widgets) and the optional `detailWindow` (the detail sheet, SDK
 * 1.1.0): each valid on its own, and the detail window at least as wide as
 * the widget window.
 */
function windowsFindings(id: string, scope: Obj, allowDay: boolean, maxDays: number, at: string): Finding[] {
  const own = windowFindings(id, scope.window, allowDay, maxDays, at);
  if (scope.detailWindow === undefined) return own;
  const detail = windowFindings(id, scope.detailWindow, allowDay, maxDays, at, "detailWindow");
  if (own.length || detail.length) return [...own, ...detail];
  return width(scope.detailWindow as Win) >= width(scope.window as Win)
    ? []
    : [{ code: "scope-invalid", message: `${id}: detailWindow must be at least as wide as window`, path: at }];
}

const KEYCHAIN_ITEM = 'store "device-keychain", encrypted "keychain", sync "device-only", backup "excluded", retention until-deleted, deletable true, exportable false, appPrivacy []';
const SCOPES_SHAPE = "scopes must be a non-empty list of distinct strings";

function scopeFindings(id: string, scope: unknown, at: string): Finding[] {
  const bad = (message: string): Finding[] => [{ code: "scope-invalid", message: `${id}: ${message}`, path: at }];
  if (!isObj(scope)) return bad("scope must be an object");
  const known = Object.keys(scope);
  const only = (...keys: string[]) => known.filter((k) => !keys.includes(k));
  const extra = (...keys: string[]): Finding[] =>
    only(...keys).map((k) => ({ code: "scope-invalid", message: `${id}: unknown scope key "${k}"`, path: at }));
  const subset = (v: unknown, allowed: string[]) =>
    arr(v) && v.length > 0 && v.every((x) => allowed.includes(x as string));
  const maxDays = (CAPABILITIES as Record<string, { maxDays?: number }>)[id].maxDays ?? 0;
  switch (id) {
    case "health.hourly":
      return [
        ...extra("metrics", "window", "detailWindow"),
        ...(subset(scope.metrics, HEALTH_METRICS) ? [] : bad("metrics must be a non-empty subset of the catalogue")),
        ...windowsFindings(id, scope, false, maxDays, at),
      ];
    case "location.segments":
      return [
        ...extra("precision", "window", "detailWindow", "fields"),
        ...(scope.precision === "place" || scope.precision === "path" ? [] : bad('precision must be "place" or "path"')),
        ...(scope.fields === undefined || (subset(scope.fields, LOCATION_FIELDS) && new Set(scope.fields as unknown[]).size === (scope.fields as unknown[]).length)
          ? []
          : bad(`fields must be a non-empty list of distinct ${LOCATION_FIELDS.join(", ")}`)),
        ...windowsFindings(id, scope, true, maxDays, at),
      ];
    case "calendar.events":
      return [
        ...extra("fields", "window", "detailWindow"),
        ...(subset(scope.fields, CALENDAR_FIELDS) ? [] : bad("fields must be a non-empty subset of time, title, calendarColor")),
        ...windowsFindings(id, scope, true, maxDays, at),
      ];
    case "storage.kv":
      return [
        ...extra("quotaKb"),
        ...(Number.isInteger(scope.quotaKb) && (scope.quotaKb as number) >= 1 && (scope.quotaKb as number) <= 256
          ? []
          : bad("quotaKb must be an integer 1..256")),
      ];
    case "auth.oauth":
      return [
        ...extra("provider", "scopes", "pkce", "flow"),
        ...(str(scope.provider) ? [] : bad("provider must be a registry provider id")),
        // An empty list is a shape `providerFindings` judges: legal only when the registry entry has no scope.
        ...(arr(scope.scopes) && scope.scopes.every(str) && new Set(scope.scopes).size === scope.scopes.length ? [] : bad(SCOPES_SHAPE)),
        ...(scope.pkce === "S256" || scope.pkce === "none" ? [] : bad('pkce must be "S256" or "none"')),
        ...(scope.flow === "broker" || scope.flow === "direct" ? [] : bad('flow must be "broker" or "direct"')),
      ];
    case "links.open":
      return [
        ...extra("hosts"),
        ...(arr(scope.hosts) && scope.hosts.length > 0 ? scope.hosts.flatMap((h, i) => linkGrantFindings(h, `${at}.scope.hosts[${i}]`)) : bad("hosts must be a non-empty list")),
        ...(arr(scope.hosts) ? duplicateGrantFindings(scope.hosts, at, "links.open") : []),
      ];
    case "network.fetch":
      return [
        ...extra("hosts", "maxResponseKb", "perHour"),
        ...(arr(scope.hosts) && scope.hosts.length > 0 ? scope.hosts.flatMap((h, i) => hostGrantFindings(h, `${at}.scope.hosts[${i}]`)) : bad("hosts must be a non-empty list")),
        ...(arr(scope.hosts) ? duplicateGrantFindings(scope.hosts, at) : []),
        ...intRange(scope.maxResponseKb, FETCH_MAX.maxResponseKb) ? [] : bad(`maxResponseKb must be an integer 1..${FETCH_MAX.maxResponseKb}`),
        ...intRange(scope.perHour, FETCH_MAX.perHour) ? [] : bad(`perHour must be an integer 1..${FETCH_MAX.perHour}`),
      ];
    default:
      return extra();
  }
}

const intRange = (v: unknown, max: number) => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= max;

/** One `network.fetch` host grant, on its own: exact HTTPS host, clean prefix, methods, `query-only` on POST only. */
function hostGrantFindings(h: unknown, at: string): Finding[] {
  const bad = (message: string): Finding[] => [{ code: "scope-invalid", message: `network.fetch: ${message}`, path: at }];
  if (!isObj(h)) return bad("each host must be an object");
  const out: Finding[] = Object.keys(h)
    .filter((k) => !["host", "pathPrefix", "methods", "graphql"].includes(k))
    .map((k) => ({ code: "scope-invalid", message: `network.fetch: unknown host key "${k}"`, path: at }));
  const problem = hostProblem(h.host);
  if (problem) out.push({ code: "host-invalid", message: `network.fetch: host ${JSON.stringify(h.host)} ${problem}`, path: at });
  if (!isCleanPath(h.pathPrefix)) out.push(...bad('pathPrefix must be a clean absolute path ("/api/v3/"): no query, fragment, "." or ".." segment, or "//"'));
  const methods = arr(h.methods) ? h.methods : [];
  if (methods.length === 0 || !methods.every((m) => m === "GET" || m === "POST") || new Set(methods).size !== methods.length) {
    out.push(...bad("methods must be a non-empty list of distinct GET, POST"));
  }
  if (h.graphql !== undefined) {
    if (h.graphql !== "query-only") out.push(...bad('graphql must be "query-only" when present'));
    else if (methods.length !== 1 || methods[0] !== "POST") out.push(...bad('a "query-only" host takes methods ["POST"] only'));
  }
  return out;
}

/** One `links.open` host grant (SDK 1.5.0): exact HTTPS host and a clean prefix, like a `network.fetch` grant without methods. */
function linkGrantFindings(h: unknown, at: string): Finding[] {
  const bad = (message: string): Finding[] => [{ code: "scope-invalid", message: `links.open: ${message}`, path: at }];
  if (!isObj(h)) return bad("each host must be an object");
  const out: Finding[] = Object.keys(h)
    .filter((k) => !["host", "pathPrefix"].includes(k))
    .map((k) => ({ code: "scope-invalid", message: `links.open: unknown host key "${k}"`, path: at }));
  const problem = hostProblem(h.host);
  if (problem) out.push({ code: "host-invalid", message: `links.open: host ${JSON.stringify(h.host)} ${problem}`, path: at });
  if (!isCleanPath(h.pathPrefix)) out.push(...bad('pathPrefix must be a clean absolute path ("/activities/"): no query, fragment, "." or ".." segment, or "//"'));
  return out;
}

function duplicateGrantFindings(hosts: unknown[], at: string, id = "network.fetch"): Finding[] {
  const seen = new Set<string>();
  const out: Finding[] = [];
  for (const h of hosts) {
    if (!isObj(h)) continue;
    const k = `${String(h.host)} ${String(h.pathPrefix)}`;
    if (seen.has(k)) out.push({ code: "scope-invalid", message: `${id}: host ${String(h.host)} with pathPrefix ${String(h.pathPrefix)} declared twice`, path: at });
    seen.add(k);
  }
  return out;
}

/** Plain JSON (as the SDK's `jsonCopy` accepts it), nesting at most `maxDepth` levels: the value itself is level 1. */
function plainJson(v: unknown, maxDepth: number, depth = 0): boolean {
  if (v === null || typeof v === "string" || typeof v === "boolean") return true;
  if (typeof v === "number") return Number.isFinite(v);
  if (typeof v !== "object" || depth >= maxDepth) return false;
  if (Array.isArray(v)) return v.every((x) => plainJson(x, maxDepth, depth + 1));
  const proto = Object.getPrototypeOf(v);
  if (proto !== Object.prototype && proto !== null) return false;
  return Object.values(v).every((x) => plainJson(x, maxDepth, depth + 1));
}

/** The lowest SDK version a `^x.y.z`, `~x.y.z` or exact range accepts, as [major, minor, patch]; null when unparseable. */
function rangeFloor(range: unknown): number[] | null {
  const m = typeof range === "string" ? /^[\^~]?(\d+)\.(\d+)\.(\d+)$/.exec(range) : null;
  return m ? m.slice(1).map(Number) : null;
}
const atLeast = (v: number[], min: string): boolean => {
  const w = min.split(".").map(Number);
  const i = [0, 1, 2].find((k) => v[k] !== w[k]);
  return i === undefined || v[i]! > w[i]!;
};

const unknownKeys = (o: Obj, allowed: readonly string[], at: string, what: string): Finding[] =>
  Object.keys(o).filter((k) => !allowed.includes(k)).map((k) => ({ code: "manifest-unknown-key", message: `${what}: unknown key "${k}"`, path: at }));

/**
 * The Tier 1 cards (SDK 1.3.0, PRD timeslice-sheet-widgets.md §6): shape,
 * legality, the source inside the declared scope, the unit, precision and
 * `detail`. Returns whether a 1.3.0-only field is used, for the engine floor.
 */
function metricFindings(m: Obj, caps: Map<string, Obj>, widgetKeys: Set<string>, hasDetailSheet: boolean): { out: Finding[]; uses13: boolean } {
  const out: Finding[] = [];
  let uses13 = false;
  if (m.timesliceMetrics === undefined) return { out, uses13 };
  if (!arr(m.timesliceMetrics)) return { out: [{ code: "metric-invalid", message: "timesliceMetrics must be an array", path: "timesliceMetrics" }], uses13 };
  const keys = new Set<string>();
  m.timesliceMetrics.forEach((c, i) => {
    const at = `timesliceMetrics[${i}]`;
    const add = (code: string, message: string) => out.push({ code, message, path: at });
    if (!isObj(c)) return add("metric-invalid", "a card must be an object");
    for (const k of Object.keys(c)) if (!METRIC_FIELDS.includes(k)) add("metric-invalid", `unknown key "${k}"`);
    if (!str(c.key) || !METRIC_KEY.test(c.key)) add("metric-invalid", "key must be 1..64 letters, digits, '.', '_' or '-', starting with a letter");
    else {
      if (keys.has(c.key)) add("metric-invalid", `key "${c.key}" repeated`);
      if (widgetKeys.has(c.key)) add("metric-invalid", `key "${c.key}" is also a widget key: both become ext.<id>.${c.key}`);
      keys.add(c.key);
    }
    if (!str(c.label) || c.label.length > METRIC_LIMITS.label) add("metric-invalid", `label must be 1..${METRIC_LIMITS.label} characters`);
    if (!str(c.description) || c.description.length > METRIC_LIMITS.description) add("metric-invalid", `description must be 1..${METRIC_LIMITS.description} characters`);
    if (!str(c.icon)) add("metric-invalid", "icon must be a non-empty string");
    const sizes = arr(c.sizes) ? c.sizes : [];
    if (sizes.length === 0 || !sizes.every((x) => SIZES.includes(x as string)) || new Set(sizes).size !== sizes.length) {
      add("metric-invalid", "sizes must be a non-empty list of distinct square, half, flow");
    }
    if (c.goodDirection !== undefined && !["up", "down", "neutral"].includes(c.goodDirection as string)) add("metric-invalid", "goodDirection must be up, down or neutral");
    // Legality: kind decides aggregate and renderer.
    const legal = typeof c.kind === "string" && Object.prototype.hasOwnProperty.call(METRIC_LEGALITY, c.kind) ? METRIC_LEGALITY[c.kind] : undefined;
    if (!legal) add("metric-illegal", `kind must be one of ${Object.keys(METRIC_LEGALITY).join(", ")}`);
    else {
      if (!legal.aggregates.includes(c.aggregate as string)) add("metric-illegal", `aggregate "${String(c.aggregate)}" is not legal for kind ${String(c.kind)} (${legal.aggregates.join(", ")})`);
      if (!legal.renderers.includes(c.renderer as string)) add("metric-illegal", `renderer "${String(c.renderer)}" is not legal for kind ${String(c.kind)} (${legal.renderers.join(", ")})`);
    }
    // Source: a declared capability with metrics, and a metric its scope lists.
    const src = c.source;
    if (!isObj(src) || src.type !== "capability" || Object.keys(src).some((k) => !["type", "id", "metric"].includes(k))) {
      add("metric-outside-scope", 'source must be { type: "capability", id, metric }');
    } else if (src.id !== "health.hourly") {
      add("metric-outside-scope", `source.id "${String(src.id)}" has no metrics: only health.hourly can feed a card`);
    } else {
      const capReq = caps.get("health.hourly");
      const scope = capReq && isObj(capReq.scope) ? capReq.scope : undefined;
      if (!scope) add("metric-outside-scope", "source.id health.hourly is not declared in capabilities");
      else if (!(arr(scope.metrics) && scope.metrics.includes(src.metric))) {
        add("metric-outside-scope", `source.metric "${String(src.metric)}" is not in the declared health.hourly metrics`);
      }
    }
    // Unit: absent, one of the list, or a known metric/imperial pair.
    if (c.unit !== undefined) {
      if (isObj(c.unit)) {
        uses13 = true;
        const u = c.unit;
        const pair = Object.keys(u).length === 2 && UNIT_PAIRS.some((p) => p.metric === u.metric && p.imperial === u.imperial);
        if (!pair) add("metric-unit-invalid", `a locale-dependent unit must be one of ${UNIT_PAIRS.map((p) => `{ metric: "${p.metric}", imperial: "${p.imperial}" }`).join(", ")}`);
      } else if (!METRIC_UNITS.includes(c.unit as string)) add("metric-unit-invalid", `unit "${String(c.unit)}" is not in the unit list (${METRIC_UNITS.join(", ")})`);
    }
    // Precision (1.3.0).
    if (c.precision !== undefined) {
      uses13 = true;
      const p = c.precision;
      const digits = (v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= METRIC_LIMITS.decimals;
      const ok = isObj(p) && Object.keys(p).every((k) => ["decimals", "decimalsBelowOne", "rounding"].includes(k)) && digits(p.decimals) &&
        (p.decimalsBelowOne === undefined || digits(p.decimalsBelowOne)) && (p.rounding === undefined || METRIC_ROUNDINGS.includes(p.rounding as string));
      if (!ok) add("metric-invalid", `precision must be { decimals: 0..${METRIC_LIMITS.decimals}, decimalsBelowOne?: 0..${METRIC_LIMITS.decimals}, rounding?: ${METRIC_ROUNDINGS.join(" | ")} }`);
    }
    // Detail (1.3.0): needs the sheet; params are a press's params.
    if (c.detail !== undefined) {
      uses13 = true;
      const d = c.detail;
      if (!isObj(d) || Object.keys(d).some((k) => k !== "params")) add("metric-detail-invalid", "detail must be { params? }");
      else if (d.params !== undefined && (!plainJson(d.params, PRESS_LIMITS.depth) || JSON.stringify(d.params).length > PRESS_LIMITS.chars)) {
        add("metric-detail-invalid", `detail.params must be plain JSON, at most ${PRESS_LIMITS.depth} levels deep and ${PRESS_LIMITS.chars} characters`);
      }
      if (!hasDetailSheet) add("metric-detail-invalid", "detail needs manifest.detailSheet");
    }
  });
  return { out, uses13 };
}

/** Preferences: shape, unique keys, a known and acyclic `dependsOn`, and (SDK 1.3.0) `gates` naming declared targets. */
function preferenceFindings(m: Obj, caps: Map<string, Obj>, widgetKeys: Set<string>): { out: Finding[]; uses13: boolean } {
  const out: Finding[] = [];
  let uses13 = false;
  if (m.preferences === undefined) return { out, uses13 };
  if (!arr(m.preferences)) return { out: [{ code: "manifest-malformed", message: "preferences must be an array", path: "preferences" }], uses13 };
  const prefs = m.preferences;
  const keys = prefs.map((p) => (isObj(p) ? p.key : undefined));
  const parent = new Map<unknown, unknown>(prefs.filter(isObj).map((p) => [p.key, p.dependsOn]));
  const health = caps.get("health.hourly");
  const metrics = health && isObj(health.scope) && arr(health.scope.metrics) ? health.scope.metrics : [];
  const cardKeys = arr(m.timesliceMetrics) ? m.timesliceMetrics.filter(isObj).map((c) => c.key) : [];
  prefs.forEach((p, i) => {
    const at = `preferences[${i}]`;
    const add = (code: string, message: string) => out.push({ code, message, path: at });
    const ok = isObj(p) && str(p.key) && p.type === "boolean" && typeof p.default === "boolean" && str(p.labelKey) &&
      (p.dependsOn === undefined || (keys.includes(p.dependsOn) && p.dependsOn !== p.key));
    if (!ok) add("manifest-malformed", "preference needs key, boolean type and default, labelKey, and a known dependsOn");
    if (!isObj(p)) return;
    out.push(...unknownKeys(p, ["key", "type", "default", "labelKey", "dependsOn", "gates"], at, "preference"));
    if (str(p.key) && keys.indexOf(p.key) !== i) add("manifest-malformed", `preference key "${p.key}" repeated`);
    // dependsOn must not loop back (a -> b -> a).
    const seen = new Set<unknown>();
    for (let k = p.dependsOn; k !== undefined && !seen.has(k); k = parent.get(k)) {
      if (k === p.key && p.dependsOn !== p.key) {
        add("manifest-malformed", `dependsOn of "${String(p.key)}" loops back to itself`);
        break;
      }
      seen.add(k);
    }
    if (p.gates === undefined) return;
    uses13 = true;
    if (!arr(p.gates) || p.gates.length === 0) return add("preference-gate-invalid", "gates must be a non-empty list");
    const targets = new Set<string>();
    p.gates.forEach((g, j) => {
      const where = `${at}.gates[${j}]`;
      const kind = isObj(g) && Object.keys(g).length === 1 ? Object.keys(g)[0] : undefined;
      if (!isObj(g) || !kind || !["metric", "widget", "card"].includes(kind) || !str(g[kind])) {
        return out.push({ code: "preference-gate-invalid", message: "each gate is exactly one of { metric }, { widget }, { card }", path: where });
      }
      const target = g[kind] as string;
      const id = `${kind}:${target}`;
      if (targets.has(id)) out.push({ code: "preference-gate-invalid", message: `${kind} "${target}" gated twice`, path: where });
      targets.add(id);
      const known = kind === "metric" ? metrics.includes(target) : kind === "widget" ? widgetKeys.has(target) : cardKeys.includes(target);
      if (!known) {
        const what = kind === "metric" ? "a metric of the declared health.hourly scope" : kind === "widget" ? "a widget key" : "a timesliceMetrics key";
        out.push({ code: "preference-gate-unknown", message: `gate ${kind} "${target}" is not ${what}`, path: where });
      }
    });
  });
  return { out, uses13 };
}

/**
 * `certified`, `certifiedBy` or `verified` anywhere in the manifest except
 * inside `locales` (whose keys are the extension's own strings). SDK 1.5.0:
 * a manifest can't certify itself.
 */
function certificationFindings(m: Obj): Finding[] {
  const out: Finding[] = [];
  const walk = (v: unknown, at: string, depth: number) => {
    if (depth > 16 || typeof v !== "object" || v === null) return;
    if (Array.isArray(v)) return v.forEach((x, i) => walk(x, `${at}[${i}]`, depth + 1));
    for (const [k, x] of Object.entries(v)) {
      const here = at ? `${at}.${k}` : k;
      if (CERTIFICATION_KEYS.includes(k)) {
        out.push({ code: "manifest-certification", message: `"${k}": a manifest can't certify itself; certification is granted by Cadence in the app`, path: here });
      }
      if (!(at === "" && k === "locales")) walk(x, here, depth + 1);
    }
  };
  walk(m, "", 0);
  return out;
}

export interface ValidateOptions {
  /**
   * The provider registry to check `auth.oauth` and `network.fetch` against:
   * the SDK's `OAUTH_PROVIDERS` (the CLI passes it) or the app engine's. When
   * absent no provider is known, so a provider extension fails closed with
   * `provider-unknown`.
   */
  providers?: OAuthProviderRegistry;
}

/**
 * The provider rules (SDK 1.2.0, PRD §11.1 rules 1 to 5, plus the token's
 * data item). Rule 6, the `fetch` token ban, stays in `scanSources`.
 */
function providerFindings(m: Obj, caps: Map<string, Obj>, registry: OAuthProviderRegistry): Finding[] {
  const out: Finding[] = [];
  const add = (code: string, message: string, path?: string) => out.push({ code, message, path });
  const oauth = caps.get("auth.oauth");
  const fetch = caps.get("network.fetch");
  if (!oauth && !fetch) return out;
  const index = (id: string) => `capabilities[${(m.capabilities as unknown[]).indexOf(caps.get(id))}]`;

  // Rule 1: no unauthenticated fetch.
  if (fetch && !oauth) add("fetch-needs-oauth", "network.fetch needs auth.oauth in the same manifest: there is no unauthenticated fetch", index("network.fetch"));
  // Rule 3: no sensor data beside network.fetch (v1, owner decision 15).
  if (fetch) {
    for (const id of SENSOR_CAPABILITIES) {
      if (caps.has(id)) add("fetch-with-sensor-data", `network.fetch may not be combined with ${id} in v1 (only timeslice.context, storage.kv and links.open)`, index(id));
    }
  }
  // Rule 5: provider extensions are iOS only (Keychain; owner decision 12).
  if (!(arr(m.platforms) && m.platforms.length === 1 && m.platforms[0] === "ios")) {
    add("provider-platform", 'an extension with auth.oauth or network.fetch must declare platforms ["ios"]', "platforms");
  }
  if (oauth) {
    const at = index("auth.oauth");
    if (oauth.optional === true) add("scope-invalid", "auth.oauth: may not be optional", at);
    const scope = isObj(oauth.scope) ? oauth.scope : {};
    const entry = str(scope.provider) && Object.prototype.hasOwnProperty.call(registry, scope.provider) ? registry[scope.provider] : undefined;
    if (str(scope.provider) && !entry) add("provider-unknown", `auth.oauth: provider "${scope.provider}" is not in the provider registry`, at);
    // An empty scope list: only for a provider whose registry entry has none. No entry, no exception.
    if (arr(scope.scopes) && scope.scopes.length === 0 && entry?.scopes.length !== 0) add("scope-invalid", `auth.oauth: ${SCOPES_SHAPE}`, at);
    if (entry) {
      // Rule 4: read-only scopes, i.e. the registry's.
      const extraScopes = (arr(scope.scopes) ? scope.scopes : []).filter((x) => !entry.scopes.includes(x as string));
      if (extraScopes.length) add("oauth-scope-not-allowed", `auth.oauth: scope ${extraScopes.map((x) => JSON.stringify(x)).join(", ")} is not a registered read-only scope of ${String(scope.provider)} (${entry.scopes.join(", ") || "it has none: declare []"})`, at);
      if ((scope.flow === "broker" || scope.flow === "direct") && scope.flow !== entry.flow) {
        add("oauth-flow-mismatch", `auth.oauth: flow must be "${entry.flow}" for ${String(scope.provider)}`, at);
      }
      const pkce = entry.pkce ?? "S256";
      if ((scope.pkce === "S256" || scope.pkce === "none") && scope.pkce !== pkce) add("oauth-pkce-mismatch", `auth.oauth: pkce must be "${pkce}" for ${String(scope.provider)}`, at);
      const floor = rangeFloor(isObj(m.engine) ? m.engine.sdk : undefined);
      if ((entry.scopes.length === 0 || entry.pkce || entry.clientId || entry.clientSecret) && floor && !atLeast(floor, PROVIDER_CLIENT_SDK)) {
        add("engine-too-old", `the provider ${String(scope.provider)} needs engine.sdk ^${PROVIDER_CLIENT_SDK} or later`, "engine.sdk");
      }
      // Rule 2: every host, prefix and method inside the provider's registry entry.
      const fscope = fetch && isObj(fetch.scope) ? fetch.scope : {};
      (arr(fscope.hosts) ? fscope.hosts : []).forEach((h, i) => {
        if (!isObj(h)) return;
        const where = `${index("network.fetch")}.scope.hosts[${i}]`;
        const covering = entry.hosts.filter((g) => g.host === h.host && typeof h.pathPrefix === "string" && pathWithin(h.pathPrefix, g.pathPrefix));
        if (covering.length === 0) {
          return add("fetch-outside-registry", `network.fetch: ${String(h.host)}${String(h.pathPrefix)} is not a host and path prefix of ${String(scope.provider)} in the registry`, where);
        }
        const methods = arr(h.methods) ? h.methods : [];
        const allowed = methods.filter((x) => covering.some((g) => g.methods.includes(x as "GET" | "POST")));
        if (allowed.length !== methods.length) add("fetch-outside-registry", `network.fetch: method ${methods.filter((x) => !allowed.includes(x)).join(", ")} on ${String(h.host)}${String(h.pathPrefix)} is not in the registry`, where);
        if (h.graphql !== "query-only" && covering.every((g) => g.graphql === "query-only")) {
          add("fetch-outside-registry", `network.fetch: ${String(h.host)}${String(h.pathPrefix)} is "query-only" in the registry and must say so`, where);
        }
      });
    }
    // The token is one declared data item (PRD §11.1, "Data declaration").
    const items = isObj(m.data) && arr(m.data.items) ? m.data.items : [];
    const keychain = items.filter((it): it is Obj => isObj(it) && it.store === "device-keychain" && it.encrypted === "keychain" && it.sync === "device-only" &&
      it.backup === "excluded" && isObj(it.retention) && it.retention.kind === "until-deleted" && it.deletable === true && it.exportable === false &&
      arr(it.appPrivacy) && it.appPrivacy.length === 0);
    // An item holding only the user's client is not the token's.
    const token = keychain.some((it) => !(arr(it.fields) && it.fields.length > 0 && it.fields.every((f) => f === "client_id" || f === "client_secret")));
    if (!token) add("oauth-token-undeclared", `auth.oauth: declare the token as a data item: ${KEYCHAIN_ITEM}`, "data");
    // The user's own OAuth client (SDK 1.6.0) is kept, and declared, the same way.
    const client = [...(entry?.clientId ? ["client_id"] : []), ...(entry?.clientSecret ? ["client_secret"] : [])];
    const missing = client.filter((f) => !keychain.some((it) => arr(it.fields) && it.fields.includes(f)));
    if (missing.length) add("oauth-client-undeclared", `auth.oauth: declare ${missing.join(" and ")}, which the user enters for ${String(scope.provider)}, in a data item: ${KEYCHAIN_ITEM}`, "data");
  }
  return out;
}

/** Manifest validator. `sdkVersion` is the SDK the host pins (the gate passes SDK_VERSION). */
export function validateManifest(input: unknown, sdkVersion: string, options: ValidateOptions = {}): Finding[] {
  const out: Finding[] = [];
  const add = (code: string, message: string, path?: string) => out.push({ code, message, path });
  if (!isObj(input)) return [{ code: "manifest-malformed", message: "manifest must be an object" }];
  const m = input;

  if (m.contractVersion !== 1) add("manifest-malformed", "contractVersion must be 1", "contractVersion");
  if (!str(m.id) || !KEBAB.test(m.id)) add("manifest-malformed", "id must be kebab-case", "id");
  for (const k of ["name", "summary", "icon"]) if (!str(m[k])) add("manifest-malformed", `${k} must be a non-empty string`, k);
  if (!str(m.version) || !SEMVER.test(m.version)) add("manifest-malformed", "version must be semver", "version");
  const author = m.author;
  if (!isObj(author) || !str(author.name) || !["cadence", "community"].includes(author.kind as string)) {
    add("manifest-malformed", "author needs a name and kind cadence|community", "author");
  }
  const sdk = isObj(m.engine) ? m.engine.sdk : undefined;
  if (!str(sdk) || !sdkSatisfies(sdk, sdkVersion)) add("engine-unsatisfied", `engine.sdk must be ^, ~ or exact and satisfied by SDK ${sdkVersion}`, "engine.sdk");
  if (!arr(m.platforms) || m.platforms.length === 0 || !m.platforms.every((p) => PLATFORMS.includes(p as string))) {
    add("manifest-malformed", "platforms must be a non-empty subset of ios, web, android", "platforms");
  }

  if (m.auth !== undefined) add("manifest-malformed", 'declare OAuth as the capability "auth.oauth" in capabilities, not as a top-level auth field', "auth");
  // The JSON Schema's additionalProperties: false, at the top and in the closed objects (SDK 1.3.0).
  for (const k of Object.keys(m)) if (k !== "auth" && !MANIFEST_KEYS.includes(k)) add("manifest-unknown-key", `unknown top-level key "${k}"`, k);
  if (isObj(author)) out.push(...unknownKeys(author, ["name", "kind", "url", "email"], "author", "author"));
  // SDK 1.5.0: author.email and reference; a manifest never certifies itself.
  if (isObj(author) && author.email !== undefined && !isPlainEmail(author.email)) {
    add("author-email-invalid", "author.email must be one plain address (name@example.com): no display name, no mailto:, at most 254 characters", "author.email");
  }
  if (m.reference !== undefined) {
    const problem = referenceProblem(m.reference);
    if (problem) add("reference-invalid", `reference ${problem}`, "reference");
  }
  out.push(...certificationFindings(m));
  if (isObj(m.engine)) out.push(...unknownKeys(m.engine, ["sdk"], "engine", "engine"));
  if (isObj(m.detailSheet)) out.push(...unknownKeys(m.detailSheet, ["key"], "detailSheet", "detailSheet"));
  const declared = new Set<string>();
  if (!arr(m.capabilities)) add("manifest-malformed", "capabilities must be an array", "capabilities");
  else {
    m.capabilities.forEach((c, i) => {
      const at = `capabilities[${i}]`;
      if (!isObj(c) || !str(c.id)) return add("manifest-malformed", "capability needs an id", at);
      if (!(c.id in CAPABILITIES)) return add("capability-unknown", `unknown capability "${c.id}"`, at);
      out.push(...unknownKeys(c, ["id", "scope", "reason", "optional"], at, "capability"));
      if (declared.has(c.id)) add("manifest-malformed", `capability "${c.id}" declared twice`, at);
      declared.add(c.id);
      if (!str(c.reason) || c.reason.length > 120) add("manifest-malformed", "reason must be 1..120 characters", at);
      for (const f of scopeFindings(c.id, c.scope, at)) out.push(f);
    });
  }

  const en = isObj(m.locales) && isObj(m.locales.en) ? m.locales.en : undefined;
  if (!en) add("manifest-malformed", "locales.en must be an object", "locales");
  else {
    // Other tables (SDK 1.1.0): a BCP 47 tag, strings only, and only keys `en` has (en is the fallback).
    for (const [tag, table] of Object.entries(m.locales as Obj)) {
      if (tag === "en") continue;
      const at = `locales.${tag}`;
      if (!LOCALE_TAG.test(tag)) add("manifest-malformed", `locale "${tag}" is not a BCP 47 tag`, at);
      if (!isObj(table)) add("manifest-malformed", `${at} must be an object`, at);
      else {
        for (const [k, v] of Object.entries(table)) {
          if (typeof v !== "string") add("manifest-malformed", `${at}["${k}"] must be a string`, at);
          else if (!(k in en)) add("manifest-malformed", `${at}["${k}"] has no locales.en entry`, at);
        }
      }
    }
  }
  const hasDetail = isObj(m.detailSheet) && str(m.detailSheet.key);
  if (!arr(m.widgets)) add("manifest-malformed", "widgets must be an array", "widgets");
  else {
    const keys = new Set<string>();
    m.widgets.forEach((w, i) => {
      const at = `widgets[${i}]`;
      if (!isObj(w) || !str(w.key)) return add("manifest-malformed", "widget needs a key", at);
      out.push(...unknownKeys(w, ["key", "titleKey", "descriptionKey", "sizes", "defaultSize", "requires", "hasDetail"], at, "widget"));
      if (keys.has(w.key)) add("manifest-malformed", `widget key "${w.key}" repeated`, at);
      keys.add(w.key);
      const sizes = arr(w.sizes) ? w.sizes : [];
      if (sizes.length === 0 || !sizes.every((s) => SIZES.includes(s as string))) add("widget-invalid", "sizes must be a non-empty subset of square, half, flow", at);
      if (!sizes.includes(w.defaultSize)) add("widget-invalid", "defaultSize must be one of sizes", at);
      if (!arr(w.requires) || !w.requires.every((r) => declared.has(r as string))) add("widget-invalid", "requires must list only declared capabilities", at);
      for (const k of ["titleKey", "descriptionKey"]) if (en && !str(en[w[k] as string])) add("widget-invalid", `${k} has no locales.en entry`, at);
      if (w.hasDetail === true && !hasDetail) add("widget-invalid", "hasDetail needs manifest.detailSheet", at);
    });
  }

  const caps = capsOf(m);
  const widgetKeys = new Set(arr(m.widgets) ? m.widgets.filter(isObj).map((w) => w.key).filter(str) : []);
  const prefs = preferenceFindings(m, caps, widgetKeys);
  const cards = metricFindings(m, caps, widgetKeys, hasDetail);
  out.push(...prefs.out, ...cards.out);
  // A 1.3.0 field on an older engine would be ignored (a toggle that does nothing, a card that never opens): refuse a lower floor.
  const floor = rangeFloor(sdk);
  if ((prefs.uses13 || cards.uses13) && floor && !atLeast(floor, TIER1_PREFS_SDK)) {
    add("engine-too-old", `gates, detail, precision and a locale-dependent unit need engine.sdk ^${TIER1_PREFS_SDK} or later`, "engine.sdk");
  }
  // A 1.4.0 location scope on an older engine would be refused (a day window) or come back without the fields.
  const loc = caps.get("location.segments");
  const lscope = loc && isObj(loc.scope) ? loc.scope : {};
  const dayWindow = [lscope.window, lscope.detailWindow].some((w) => isObj(w) && w.kind === "day");
  if ((dayWindow || lscope.fields !== undefined) && floor && !atLeast(floor, LOCATION_DAY_SDK)) {
    add("engine-too-old", `a location.segments day window or fields need engine.sdk ^${LOCATION_DAY_SDK} or later`, "engine.sdk");
  }
  // A 1.5.0 field on an older engine would be refused as an unknown key, and links.open as an unknown capability.
  const uses15 = (isObj(author) && author.email !== undefined) || m.reference !== undefined || caps.has("links.open");
  if (uses15 && floor && !atLeast(floor, AUTHOR_REFERENCE_SDK)) {
    add("engine-too-old", `author.email, reference and links.open need engine.sdk ^${AUTHOR_REFERENCE_SDK} or later`, "engine.sdk");
  }
  // links.open (1.5.0) beside sensor data would let a tapped link's path carry it out: refused, as for network.fetch.
  if (caps.has("links.open")) {
    for (const id of SENSOR_CAPABILITIES) {
      if (caps.has(id)) add("links-with-sensor-data", `links.open may not be combined with ${id} (a link's path could carry its data out)`, `capabilities[${(m.capabilities as unknown[]).indexOf(caps.get(id))}]`);
    }
  }

  const items = isObj(m.data) && arr(m.data.items) ? m.data.items : undefined;
  if (!items) add("manifest-malformed", "data.items must be an array", "data");
  else {
    items.forEach((it, i) => {
      const at = `data.items[${i}]`;
      if (!isObj(it) || !str(it.key) || !str(it.plain) || !arr(it.fields)) return add("manifest-malformed", "data item needs key, plain, fields", at);
      if (String(it.store).startsWith("supabase") || it.sync === "server") add("data-not-device-only", "v1 extensions keep no data on a server: every data item must be device-only", at);
      if (!arr(it.appPrivacy) || it.appPrivacy.length > 0) add("data-not-device-only", "appPrivacy must be [] for device-only items", at);
    });
  }
  if (arr(m.capabilities)) out.push(...providerFindings(m, caps, options.providers ?? {}));
  return out;
}

const ALLOWED_IMPORTS = ["react", "@cadence-day/extensions-sdk"];
const NATIVE = /^(react-native|expo|@expo|@react-native|react-native-)/;
const BANNED_TOKENS = ["require", "eval", "Function", "globalThis", "window", "global", "process", "fetch", "XMLHttpRequest", "WebSocket"];

/** Blanks comments and string/template contents (keeping length), so tokens inside text never match. */
function blank(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g, (s) => s[0] === "/" ? s.replace(/[^\n]/g, " ") : s[0] + " ".repeat(s.length - 2) + s[0]);
}

/** Source scan (PRD §5 layer 2). `files` are the package's published sources. */
export function scanSources(files: { path: string; text: string }[]): Finding[] {
  const out: Finding[] = [];
  for (const { path, text } of files) {
    const add = (code: string, message: string) => out.push({ code, message, path });
    const specs = [...text.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)(["'])([^"']+)\1/g)].map((x) => x[2]);
    for (const s of specs) {
      const root = s.startsWith("@") ? s.split("/").slice(0, 2).join("/") : s.split("/")[0];
      if (s.startsWith(".")) {
        const ups = s.split("/").filter((q) => q === "..").length;
        if (ups > path.split("/").length - 1) add("import-escapes-package", `relative import "${s}" leaves the package`);
      } else if (s.startsWith("@/") || /^(app|features|shared|extensions)(\/|$)/.test(s)) add("import-app-internal", `import of app internals "${s}"`);
      else if (NATIVE.test(s)) add("import-native", `import of native module "${s}"`);
      else if (!ALLOWED_IMPORTS.includes(root)) add("import-not-allowed", `import "${s}" is not on the allow-list (react, the SDK, relative files)`);
    }
    if (/\bimport\s*\(/.test(blank(text))) add("dynamic-import", "dynamic import() is not allowed");
    const code = blank(text);
    for (const t of BANNED_TOKENS) if (new RegExp(`(?<![\\w$.])${t}(?![\\w$])`).test(code)) add(t === "fetch" || t === "XMLHttpRequest" || t === "WebSocket" ? "network-api" : "banned-token", `"${t}" is not allowed in extension code`);
  }
  return out;
}

/** Runtime dependencies beyond the SDK and React peers are refused (PRD §5). */
export function checkPackageJson(pkg: unknown): Finding[] {
  const deps = isObj(pkg) && isObj(pkg.dependencies) ? Object.keys(pkg.dependencies) : [];
  return deps.filter((d) => d !== "@cadence-day/extensions-sdk").map((d) => ({ code: "runtime-dependency", message: `runtime dependency "${d}" is not allowed`, path: "package.json" }));
}

export function checkPackage(p: { manifest: unknown; sources: { path: string; text: string }[]; packageJson?: unknown; sdkVersion: string; providers?: OAuthProviderRegistry }): Finding[] {
  return [...validateManifest(p.manifest, p.sdkVersion, { providers: p.providers }), ...scanSources(p.sources), ...checkPackageJson(p.packageJson ?? {})];
}

/* ---------- capability diff (gate check 3, B3) ---------- */

export interface Widening {
  /** The capability, or "*" for a new extension. */
  capability: string;
  what:
    | "new-extension" | "new-capability" | "now-required" | "window" | "detailWindow" | "metrics" | "fields" | "precision" | "quotaKb"
    /** `auth.oauth` (SDK 1.2.0, PRD §11.1): another provider, an added scope, `direct` becoming `broker`, PKCE dropped (1.6.0). */
    | "provider" | "scopes" | "flow" | "pkce"
    /** `network.fetch`: a new host, a prefix outside an approved one, a new method, `query-only` dropped, higher caps. `links.open` (1.5.0): `hosts` and `pathPrefix` alike. */
    | "hosts" | "pathPrefix" | "methods" | "graphql" | "maxResponseKb" | "perHour";
  from: unknown;
  to: unknown;
}

const capsOf = (m: unknown): Map<string, Obj> => {
  const out = new Map<string, Obj>();
  const caps = isObj(m) && arr(m.capabilities) ? m.capabilities : [];
  for (const c of caps) if (isObj(c) && str(c.id)) out.set(c.id, c);
  return out;
};
const scopeOf = (c: Obj): Obj => (isObj(c.scope) ? c.scope : {});

/**
 * Whether `next` lets an extension see more than `prev`. Narrowing is only:
 * any window to `fragment`, the same kind with a smaller or equal `lastDays`
 * max, or `day` to `day`. Every other change of kind is reviewed as widening,
 * with one exception (SDK 1.4.0, `detail`): on the detail sheet a `day`
 * window reaches the `maxDays` days ending on the detail day (`dayOffset`),
 * one at a time, which a `lastDays` window with `max >= maxDays` already
 * covers whole, so that change narrows. On the widget surface it does not: a
 * widget's `day` is the fragment's day, which `lastDays` (ending today) may
 * not reach.
 */
export function windowWidens(prev: unknown, next: unknown, detail?: { maxDays: number }): boolean {
  if (!isObj(next)) return false;
  if (next.kind === "fragment") return false;
  if (!isObj(prev)) return true;
  if (prev.kind === "lastDays" && next.kind === "lastDays") return Number(next.max) > Number(prev.max);
  if (detail && prev.kind === "lastDays" && next.kind === "day") return !(Number(prev.max) >= detail.maxDays);
  return !(prev.kind === "day" && next.kind === "day");
}

/**
 * Everything `next` asks for beyond `prev` (null: the extension is new).
 * The detail window counts on its own: an absent `detailWindow` is the
 * `window`, so adding one wider than the old window is a widening even when
 * `window` is unchanged.
 */
export function capabilityWidenings(prev: unknown, next: unknown): Widening[] {
  if (prev === null || prev === undefined) return [{ capability: "*", what: "new-extension", from: null, to: isObj(next) ? next.id : null }];
  const before = capsOf(prev);
  const out: Widening[] = [];
  for (const [id, c] of capsOf(next)) {
    const old = before.get(id);
    if (!old) {
      out.push({ capability: id, what: "new-capability", from: null, to: c.scope });
      continue;
    }
    if (old.optional === true && c.optional !== true) out.push({ capability: id, what: "now-required", from: true, to: false });
    const [a, b] = [scopeOf(old), scopeOf(c)];
    if (windowWidens(a.window, b.window)) out.push({ capability: id, what: "window", from: a.window, to: b.window });
    const [da, db] = [a.detailWindow ?? a.window, b.detailWindow ?? b.window];
    const maxDays = (CAPABILITIES as Record<string, { maxDays?: number }>)[id]?.maxDays;
    if (windowWidens(da, db, maxDays ? { maxDays } : undefined)) out.push({ capability: id, what: "detailWindow", from: da, to: db });
    for (const list of ["metrics", "fields"] as const) {
      const was = new Set(arr(a[list]) ? a[list] : []);
      const added = (arr(b[list]) ? b[list] : []).filter((x) => !was.has(x));
      if (added.length) out.push({ capability: id, what: list, from: a[list], to: b[list] });
    }
    if (a.precision === "place" && b.precision === "path") out.push({ capability: id, what: "precision", from: a.precision, to: b.precision });
    if (Number(b.quotaKb) > Number(a.quotaKb)) out.push({ capability: id, what: "quotaKb", from: a.quotaKb, to: b.quotaKb });
    if (id === "auth.oauth") out.push(...oauthWidenings(a, b));
    if (id === "network.fetch") out.push(...fetchWidenings(a, b));
    if (id === "links.open") out.push(...linkWidenings(a, b));
  }
  return out;
}

/** `links.open` (1.5.0): per new grant, a host not approved before is `hosts`; a prefix outside every approved prefix of that host is `pathPrefix`. */
function linkWidenings(a: Obj, b: Obj): Widening[] {
  const out: Widening[] = [];
  const before = (arr(a.hosts) ? a.hosts : []).filter(isObj);
  for (const h of (arr(b.hosts) ? b.hosts : []).filter(isObj)) {
    const same = before.filter((g) => g.host === h.host);
    if (same.length === 0) out.push({ capability: "links.open", what: "hosts", from: null, to: h.host });
    else if (!same.some((g) => typeof g.pathPrefix === "string" && typeof h.pathPrefix === "string" && pathWithin(h.pathPrefix, g.pathPrefix))) {
      out.push({ capability: "links.open", what: "pathPrefix", from: same.map((g) => `${String(g.host)}${String(g.pathPrefix)}`), to: `${String(h.host)}${String(h.pathPrefix)}` });
    }
  }
  return out;
}

/** Another provider, any scope not approved before, or `direct` becoming `broker` (`broker` to `direct` narrows), or PKCE dropped. */
function oauthWidenings(a: Obj, b: Obj): Widening[] {
  const out: Widening[] = [];
  const w = (what: Widening["what"], from: unknown, to: unknown) => out.push({ capability: "auth.oauth", what, from, to });
  if (a.provider !== b.provider) w("provider", a.provider, b.provider);
  const was = new Set(arr(a.scopes) ? a.scopes : []);
  if ((arr(b.scopes) ? b.scopes : []).some((x) => !was.has(x))) w("scopes", a.scopes, b.scopes);
  if (b.flow === "broker" && a.flow !== "broker") w("flow", a.flow, b.flow);
  if (b.pkce === "none" && a.pkce !== "none") w("pkce", a.pkce, b.pkce);
  return out;
}

/**
 * Per new host grant, against the approved grants for the same host: none is
 * `hosts`; no approved prefix covering the new one is `pathPrefix`; a method
 * no covering grant allowed is `methods`; no `query-only` where every
 * covering grant had it is `graphql`. Then a higher `maxResponseKb` or
 * `perHour`.
 */
function fetchWidenings(a: Obj, b: Obj): Widening[] {
  const out: Widening[] = [];
  const w = (what: Widening["what"], from: unknown, to: unknown) => out.push({ capability: "network.fetch", what, from, to });
  const before = (arr(a.hosts) ? a.hosts : []).filter(isObj);
  for (const h of (arr(b.hosts) ? b.hosts : []).filter(isObj)) {
    const same = before.filter((g) => g.host === h.host);
    if (same.length === 0) {
      w("hosts", null, h.host);
      continue;
    }
    const covering = same.filter((g) => typeof g.pathPrefix === "string" && typeof h.pathPrefix === "string" && pathWithin(h.pathPrefix, g.pathPrefix));
    if (covering.length === 0) {
      w("pathPrefix", same.map((g) => `${String(g.host)}${String(g.pathPrefix)}`), `${String(h.host)}${String(h.pathPrefix)}`);
      continue;
    }
    const allowed = new Set(covering.flatMap((g) => (arr(g.methods) ? g.methods : [])));
    const methods = arr(h.methods) ? h.methods : [];
    if (methods.some((x) => !allowed.has(x))) w("methods", [...allowed], methods);
    if (h.graphql !== "query-only" && covering.every((g) => g.graphql === "query-only")) w("graphql", "query-only", h.graphql ?? null);
  }
  for (const cap of ["maxResponseKb", "perHour"] as const) {
    if (Number(b[cap]) > Number(a[cap])) w(cap, a[cap], b[cap]);
  }
  return out;
}
