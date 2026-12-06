/**
 * `packages/check` for the extension library (PRD §5, §6): the manifest
 * validator and the source scan. One file with erasable TypeScript only and
 * no runtime import, so `node --test` can load it without a build step
 * (scripts/ci/extension-sdk-gate.test.mjs) and the public repo can ship it as is.
 */
import type { CapabilityId } from "@cadence-day/extensions-sdk";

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
} satisfies Record<CapabilityId, { maxDays?: number }>;
export const CAPABILITY_IDS = Object.keys(CAPABILITIES);
const HEALTH_METRICS = [
  "heartRate", "steps", "activeEnergy", "sleep", "workouts", "mindfulMinutes",
  "distanceWalkingRunning", "distanceCycling", "flightsClimbed", "exerciseMinutes",
  "standHours", "restingHeartRate", "heartRateVariability",
];
const CALENDAR_FIELDS = ["time", "title", "calendarColor"];
const SIZES = ["square", "half", "flow"];
const PLATFORMS = ["ios", "web", "android"];
const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
const KEBAB = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const LOCALE_TAG = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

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
        ...extra("precision", "window", "detailWindow"),
        ...(scope.precision === "place" || scope.precision === "path" ? [] : bad('precision must be "place" or "path"')),
        ...windowsFindings(id, scope, false, maxDays, at),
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
    default:
      return extra();
  }
}

/** Manifest validator. `sdkVersion` is the SDK the host pins (the gate passes SDK_VERSION). */
export function validateManifest(input: unknown, sdkVersion: string): Finding[] {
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

  const declared = new Set<string>();
  if (!arr(m.capabilities)) add("manifest-malformed", "capabilities must be an array", "capabilities");
  else {
    m.capabilities.forEach((c, i) => {
      const at = `capabilities[${i}]`;
      if (!isObj(c) || !str(c.id)) return add("manifest-malformed", "capability needs an id", at);
      if (!(c.id in CAPABILITIES)) return add("capability-unknown", `unknown capability "${c.id}"`, at);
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

  if (m.preferences !== undefined) {
    const prefs = arr(m.preferences) ? m.preferences : [];
    const keys = prefs.map((p) => (isObj(p) ? p.key : undefined));
    prefs.forEach((p, i) => {
      const ok = isObj(p) && str(p.key) && p.type === "boolean" && typeof p.default === "boolean" && str(p.labelKey) &&
        (p.dependsOn === undefined || (keys.includes(p.dependsOn) && p.dependsOn !== p.key));
      if (!ok) add("manifest-malformed", "preference needs key, boolean type and default, labelKey, and a known dependsOn", `preferences[${i}]`);
    });
  }

  const items = isObj(m.data) && arr(m.data.items) ? m.data.items : undefined;
  if (!items) add("manifest-malformed", "data.items must be an array", "data");
  else {
    items.forEach((it, i) => {
      const at = `data.items[${i}]`;
      if (!isObj(it) || !str(it.key) || !str(it.plain) || !arr(it.fields)) return add("manifest-malformed", "data item needs key, plain, fields", at);
      if (String(it.store).startsWith("supabase") || it.sync === "server") add("data-not-device-only", "v1 extensions have no network: every data item must be device-only", at);
      if (!arr(it.appPrivacy) || it.appPrivacy.length > 0) add("data-not-device-only", "appPrivacy must be [] for device-only items", at);
    });
  }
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

export function checkPackage(p: { manifest: unknown; sources: { path: string; text: string }[]; packageJson?: unknown; sdkVersion: string }): Finding[] {
  return [...validateManifest(p.manifest, p.sdkVersion), ...scanSources(p.sources), ...checkPackageJson(p.packageJson ?? {})];
}

/* ---------- capability diff (gate check 3, B3) ---------- */

export interface Widening {
  /** The capability, or "*" for a new extension. */
  capability: string;
  what: "new-extension" | "new-capability" | "now-required" | "window" | "detailWindow" | "metrics" | "fields" | "precision" | "quotaKb";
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
 * max, or `day` to `day`. Every other change of kind is reviewed as widening.
 */
export function windowWidens(prev: unknown, next: unknown): boolean {
  if (!isObj(next)) return false;
  if (next.kind === "fragment") return false;
  if (!isObj(prev)) return true;
  if (prev.kind === "lastDays" && next.kind === "lastDays") return Number(next.max) > Number(prev.max);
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
    if (windowWidens(da, db)) out.push({ capability: id, what: "detailWindow", from: da, to: db });
    for (const list of ["metrics", "fields"] as const) {
      const was = new Set(arr(a[list]) ? a[list] : []);
      const added = (arr(b[list]) ? b[list] : []).filter((x) => !was.has(x));
      if (added.length) out.push({ capability: id, what: list, from: a[list], to: b[list] });
    }
    if (a.precision === "place" && b.precision === "path") out.push({ capability: id, what: "precision", from: a.precision, to: b.precision });
    if (Number(b.quotaKb) > Number(a.quotaKb)) out.push({ capability: id, what: "quotaKb", from: a.quotaKb, to: b.quotaKb });
  }
  return out;
}
