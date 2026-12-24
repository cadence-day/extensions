import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import * as sdk from "@cadence-day/extensions-sdk";
import { CAPABILITY_MAX_DAYS, OAUTH_PROVIDERS, SDK_VERSION } from "@cadence-day/extensions-sdk";
import {
  capabilityWidenings, checkPackage, checkPackageJson, scanSources, sdkSatisfies, validateManifest, windowWidens, CAPABILITY_IDS,
  AUTHOR_REFERENCE_SDK, PROVIDER_CLIENT_SDK, CERTIFICATION_KEYS, LOCATION_DAY_SDK, LOCATION_FIELDS, MANIFEST_KEYS, isPlainEmail, referenceProblem, METRIC_KEY, METRIC_LEGALITY, METRIC_LIMITS, METRIC_UNITS, PRESS_LIMITS, TIER1_PREFS_SDK, UNIT_PAIRS,
} from "../src/index";

const FIXTURES = join(__dirname, "../../testing/fixtures");
const GOOD = join(FIXTURES, "day-peek");
const SDK_DIR = join(__dirname, "../../sdk");
const json = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const manifest = json(join(GOOD, "manifest.json"));
const clone = () => JSON.parse(JSON.stringify(manifest));
const codes = (f: { code: string }[]) => f.map((x) => x.code);
const PROVIDER = json(join(FIXTURES, "strava-peek", "manifest.json"));
/** The strava-peek fixture manifest, changed by `edit`. */
const provider = (edit: (m: any) => void = () => {}) => { // eslint-disable-line @typescript-eslint/no-explicit-any
  const m = JSON.parse(JSON.stringify(PROVIDER));
  edit(m);
  return m;
};
const TIER1 = json(join(FIXTURES, "hour-health", "manifest.json"));
/** The hour-health fixture manifest (SDK 1.3.0: cards, gates, detail, precision, a unit pair), changed by `edit`. */
const tier1 = (edit: (m: any) => void = () => {}) => { // eslint-disable-line @typescript-eslint/no-explicit-any
  const m = JSON.parse(JSON.stringify(TIER1));
  edit(m);
  return m;
};
const MAP = json(join(FIXTURES, "hour-map", "manifest.json"));
/** The hour-map fixture manifest (SDK 1.4.0: a location day window and fields), changed by `edit`. */
const hourMap = (edit: (m: any) => void = () => {}) => { // eslint-disable-line @typescript-eslint/no-explicit-any
  const m = JSON.parse(JSON.stringify(MAP));
  edit(m);
  return m;
};
const cap = (m: { capabilities: { id: string }[] }, id: string) => m.capabilities.find((c) => c.id === id) as any; // eslint-disable-line @typescript-eslint/no-explicit-any
const pcodes = (m: unknown) => codes(validateManifest(m, SDK_VERSION, { providers: OAUTH_PROVIDERS }));
const scan = (text: string, path = "src/index.ts") => codes(scanSources([{ path, text }]));

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
const SOURCE = /\.(tsx?|jsx?|mjs|fixture)$/;
function loadPackage(dir: string) {
  const own = existsSync(join(dir, "manifest.json")) ? dir : GOOD;
  const src = join(dir, "src");
  const sources = existsSync(src)
    ? walk(src).filter((f) => SOURCE.test(f)).map((f) => ({ path: relative(dir, f), text: readFileSync(f, "utf8") }))
    : [];
  const pkg = join(dir, "package.json");
  return {
    manifest: json(join(own, "manifest.json")), sources, packageJson: existsSync(pkg) ? json(pkg) : undefined, sdkVersion: SDK_VERSION,
    providers: OAUTH_PROVIDERS,
  };
}

describe("fixture extensions (ported from the app gate test)", () => {
  it("a well-formed extension passes the validator and the source scan", () => {
    expect(checkPackage(loadPackage(GOOD))).toEqual([]);
  });
  it("a well-formed SDK 1.1.0 extension (presses, detailWindow, swatch, t, a second locale) passes", () => {
    expect(checkPackage(loadPackage(join(FIXTURES, "day-agenda")))).toEqual([]);
  });
  it("a well-formed SDK 1.2.0 provider extension (auth.oauth, network.fetch, the token item) passes", () => {
    expect(checkPackage(loadPackage(join(FIXTURES, "strava-peek")))).toEqual([]);
  });
  it.each(["github-peek", "spotify-peek"])("the %s provider extension (its registry scopes, paths and links) passes", (name) => {
    expect(checkPackage(loadPackage(join(FIXTURES, name)))).toEqual([]);
  });
  it("a well-formed SDK 1.3.0 extension (Tier 1 cards with detail, precision and a unit pair; gates) passes", () => {
    expect(checkPackage(loadPackage(join(FIXTURES, "hour-health")))).toEqual([]);
  });
  it("a well-formed SDK 1.5.0 extension (author.email, reference, links.open, openLink) passes", () => {
    expect(checkPackage(loadPackage(join(FIXTURES, "links-peek")))).toEqual([]);
  });
  it("a well-formed SDK 1.4.0 extension (a location day window, location fields, Map markers and routes, openFullscreenMap) passes", () => {
    expect(checkPackage(loadPackage(join(FIXTURES, "hour-map")))).toEqual([]);
  });
  const bad = readdirSync(FIXTURES).filter((n) => n.startsWith("bad-"));
  it("has a bad fixture for each refusal the PRD names", () => {
    expect(bad.length).toBeGreaterThanOrEqual(7);
  });
  for (const name of bad) {
    it(`${name} is refused for its expected reasons`, () => {
      const dir = join(FIXTURES, name);
      const found = new Set(codes(checkPackage(loadPackage(dir))));
      expect([...found].sort()).toEqual([...json(join(dir, "expect.json")).codes].sort());
    });
  }
  it("the manifest JSON Schema lists exactly the capability catalogue", () => {
    const schema = json(join(SDK_DIR, "manifest.schema.json"));
    expect([...schema.$defs.capabilityId.enum].sort()).toEqual([...CAPABILITY_IDS].sort());
    for (const key of schema.required) expect(manifest).toHaveProperty(key);
  });
  it("the SDK itself imports no app code and no native module", () => {
    const files = walk(join(SDK_DIR, "src")).map((f) => ({ path: relative(SDK_DIR, f), text: readFileSync(f, "utf8") }));
    const leaks = scanSources(files).filter((f) => ["import-app-internal", "import-native", "import-escapes-package"].includes(f.code));
    expect(leaks).toEqual([]);
  });
});

describe("validateManifest", () => {
  it("accepts the fixture manifest", () => {
    expect(validateManifest(manifest, SDK_VERSION)).toEqual([]);
  });

  it.each([
    ["not an object", () => 7, "manifest-malformed"],
    ["a bad id", () => ({ ...clone(), id: "Day Peek" }), "manifest-malformed"],
    ["a reason over 120 characters", () => { const m = clone(); m.capabilities[0].reason = "x".repeat(121); return m; }, "manifest-malformed"],
    ["an unknown capability", () => { const m = clone(); m.capabilities[0].id = "net.fetch"; return m; }, "capability-unknown"],
    ["a widened window", () => { const m = clone(); m.capabilities[0].scope.window = { kind: "lastDays", max: 8 }; return m; }, "scope-invalid"],
    ["an unknown calendar field", () => { const m = clone(); m.capabilities[0].scope.fields = ["notes"]; return m; }, "scope-invalid"],
    ["a widget requiring an undeclared capability", () => { const m = clone(); m.widgets[0].requires = ["health.hourly"]; return m; }, "widget-invalid"],
    ["a server data item", () => { const m = clone(); m.data.items[0].sync = "server"; return m; }, "data-not-device-only"],
    ["an unsatisfied engine range", () => { const m = clone(); m.engine.sdk = "^2.0.0"; return m; }, "engine-unsatisfied"],
  ])("rejects %s", (_name, make, code) => {
    expect(validateManifest(make(), SDK_VERSION).map((f) => f.code)).toContain(code);
  });

  it("evaluates sdk ranges", () => {
    expect([sdkSatisfies("^1.0.0", "1.4.2"), sdkSatisfies("^1.2.0", "1.1.0"), sdkSatisfies("~1.0.0", "1.1.0"), sdkSatisfies(">=1", "1.0.0")]).toEqual([true, false, false, false]);
  });
});

/** One failing case per rule (PRD section 5): each must emit its code, and the table must cover every code the checker can emit. */
describe("every rule has a failing case", () => {
  const manifestCases: [string, string, () => unknown][] = [
    ["manifest-malformed", "a bad id", () => ({ ...clone(), id: "Day Peek" })],
    ["engine-unsatisfied", "an unsatisfied engine range", () => { const m = clone(); m.engine.sdk = "^2.0.0"; return m; }],
    ["capability-unknown", "an unknown capability (a network one)", () => { const m = clone(); m.capabilities[0].id = "net.fetch"; return m; }],
    ["scope-invalid", "a window wider than the catalogue allows", () => { const m = clone(); m.capabilities[0].scope.window = { kind: "lastDays", max: 99 }; return m; }],
    ["widget-invalid", "a widget requiring an undeclared capability", () => { const m = clone(); m.widgets[0].requires = ["health.hourly"]; return m; }],
    ["data-not-device-only", "a server-synced data item", () => { const m = clone(); m.data.items[0].sync = "server"; return m; }],
    ["host-invalid", "a wildcard host", () => provider((m) => { cap(m, "network.fetch").scope.hosts[0].host = "*.strava.com"; })],
    ["provider-unknown", "a provider the registry lacks", () => provider((m) => { cap(m, "auth.oauth").scope.provider = "dropbox"; })],
    ["oauth-scope-not-allowed", "a write scope", () => provider((m) => { cap(m, "auth.oauth").scope.scopes = ["activity:write"]; })],
    ["oauth-flow-mismatch", "broker flow for a direct provider", () => provider((m) => { cap(m, "auth.oauth").scope.flow = "broker"; })],
    ["fetch-needs-oauth", "network.fetch without auth.oauth (rule 1)", () => provider((m) => { m.capabilities = m.capabilities.filter((c: { id: string }) => c.id !== "auth.oauth"); m.widgets[0].requires = ["network.fetch"]; })],
    ["fetch-outside-registry", "a host outside the provider's registry entry (rule 2)", () => provider((m) => { cap(m, "network.fetch").scope.hosts[0].host = "api.example.com"; })],
    ["fetch-with-sensor-data", "network.fetch beside calendar.events (rule 3)", () => provider((m) => { m.capabilities.push({ id: "calendar.events", scope: { fields: ["time"], window: { kind: "fragment" } }, reason: "x" }); })],
    ["provider-platform", "a provider extension on web (rule 5)", () => provider((m) => { m.platforms = ["ios", "web"]; })],
    ["oauth-pkce-mismatch", "pkce none for a provider that has PKCE", () => { const m = json(join(FIXTURES, "spotify-peek", "manifest.json")); cap(m, "auth.oauth").scope.pkce = "none"; return m; }],
    ["oauth-client-undeclared", "no Keychain item for the client id the user enters", () => { const m = json(join(FIXTURES, "spotify-peek", "manifest.json")); m.data.items = m.data.items.filter((i: { key: string }) => i.key !== "oauth.client"); return m; }],
    ["oauth-token-undeclared", "no Keychain token item", () => provider((m) => { m.data.items = m.data.items.slice(1); })],
    ["manifest-unknown-key", "an unknown top-level key", () => ({ ...clone(), permissions: ["camera"] })],
    ["engine-too-old", "gates on an engine range below 1.3.0", () => tier1((m) => { m.engine.sdk = "^1.2.0"; })],
    ["engine-too-old", "a location day window on an engine range below 1.4.0", () => hourMap((m) => { m.engine.sdk = "^1.3.0"; delete m.capabilities[0].scope.fields; })],
    ["scope-invalid", "a location field off the list", () => hourMap((m) => { m.capabilities[0].scope.fields = ["radius", "geohash"]; })],
    ["metric-invalid", "a card label over 24 characters", () => tier1((m) => { m.timesliceMetrics[0].label = "x".repeat(25); })],
    ["metric-illegal", "a count card with a mean aggregate", () => tier1((m) => { m.timesliceMetrics[0].aggregate = "mean"; })],
    ["metric-outside-scope", "a card on an undeclared metric", () => tier1((m) => { m.timesliceMetrics[0].source.metric = "sleep"; })],
    ["metric-unit-invalid", "a unit off the list", () => tier1((m) => { m.timesliceMetrics[0].unit = "furlongs"; })],
    ["metric-detail-invalid", "detail without a detail sheet", () => tier1((m) => { delete m.detailSheet; m.widgets[0].hasDetail = false; })],
    ["preference-gate-invalid", "a gate naming two targets", () => tier1((m) => { m.preferences[0].gates = [{ metric: "steps", card: "steps" }]; })],
    ["preference-gate-unknown", "a gate on an undeclared widget", () => tier1((m) => { m.preferences[3].gates = [{ widget: "map" }]; })],
    ["author-email-invalid", "an author email with a display name", () => ({ ...clone(), engine: { sdk: "^1.5.0" }, author: { name: "x", kind: "community", email: "X <x@example.com>" } })],
    ["reference-invalid", "an http: reference", () => ({ ...clone(), engine: { sdk: "^1.5.0" }, reference: "http://developers.example.com" })],
    ["manifest-certification", "a manifest that certifies itself", () => ({ ...clone(), certified: true })],
    ["engine-too-old", "a reference on an engine range below 1.5.0", () => ({ ...clone(), reference: "https://developers.example.com" })],
    ["links-with-sensor-data", "links.open beside calendar.events", () => { const m = clone(); m.engine.sdk = "^1.5.0"; m.capabilities.push({ id: "links.open", scope: { hosts: [{ host: "www.example.com", pathPrefix: "/" }] }, reason: "x" }); return m; }],
  ];
  it.each(manifestCases)("%s: %s", (code, _name, make) => {
    expect(codes(validateManifest(make(), SDK_VERSION, { providers: OAUTH_PROVIDERS }))).toContain(code);
  });

  const sourceCases: [string, string, string][] = [
    ["import-escapes-package", "a relative import above the package", 'import x from "../../outside";'],
    ["import-app-internal", "an app alias import", 'import x from "@/features/timeline/store";'],
    ["import-app-internal", "an app folder import", 'import x from "shared/secrets";'],
    ["import-native", "a native module", 'import { View } from "react-native";'],
    ["import-native", "an expo module", 'import * as x from "expo-location";'],
    ["import-not-allowed", "a package off the allow-list", 'import axios from "axios";'],
    ["dynamic-import", "a dynamic import()", 'const m = import("./other");'],
    ["network-api", "fetch", 'fetch("https://example.com");'],
    ["network-api", "XMLHttpRequest", "new XMLHttpRequest();"],
    ["network-api", "WebSocket", 'new WebSocket("wss://example.com");'],
    ["banned-token", "require", 'const x = require("react");'],
    ["banned-token", "eval", 'eval("1");'],
    ["banned-token", "Function", 'new Function("return 1");'],
    ["banned-token", "globalThis", "const g = globalThis;"],
    ["banned-token", "window", "const w = window;"],
    ["banned-token", "global", "const g = global;"],
    ["banned-token", "process", "const e = process.env;"],
  ];
  it.each(sourceCases)("%s: %s", (code, _name, text) => {
    expect(scan(text)).toContain(code);
  });

  it("runtime-dependency: a runtime dependency beyond the SDK", () => {
    expect(codes(checkPackageJson({ dependencies: { axios: "1.0.0" } }))).toEqual(["runtime-dependency"]);
    expect(checkPackageJson({ dependencies: { "@cadence-day/extensions-sdk": "^1.0.0" } })).toEqual([]);
  });

  it("does not match banned words inside comments, strings or member names", () => {
    expect(scan('// fetch\nconst a = "window"; const b = x.process; const c = `eval`;')).toEqual([]);
  });

  it("the table covers every code the checker source can emit", () => {
    const src = readFileSync(join(__dirname, "../src/index.ts"), "utf8");
    const emitted = new Set([...src.matchAll(/"((?:manifest|engine|capability|scope|widget|data|import|dynamic|network|banned|runtime|host|provider|oauth|fetch|metric|preference|author|reference|links)-[a-z-]+)"/g)].map((m) => m[1]));
    const covered = new Set([...manifestCases.map((c) => c[0]), ...sourceCases.map((c) => c[0]), "runtime-dependency"]);
    expect([...emitted].filter((c) => !covered.has(c))).toEqual([]);
  });
});

describe("detailWindow (SDK 1.1.0)", () => {
  const withScope = (id: string, scope: object) => {
    const m = clone();
    m.capabilities = [{ id, scope, reason: "Test." }];
    m.widgets[0].requires = [id];
    return m;
  };
  const cal = (window: object, detailWindow?: unknown) =>
    withScope("calendar.events", { fields: ["time"], window, ...(detailWindow ? { detailWindow } : {}) });
  const errs = (m: unknown) => validateManifest(m, SDK_VERSION).map((f) => `${f.code}: ${f.message}`);

  it("accepts a detail window at least as wide as the widget window, and none at all", () => {
    expect(errs(cal({ kind: "fragment" }, { kind: "day" }))).toEqual([]);
    expect(errs(cal({ kind: "fragment" }, { kind: "fragment" }))).toEqual([]);
    expect(errs(cal({ kind: "day" }, { kind: "lastDays", max: 7 }))).toEqual([]);
    expect(errs(cal({ kind: "fragment" }))).toEqual([]);
    expect(errs(withScope("health.hourly", { metrics: ["steps"], window: { kind: "fragment" }, detailWindow: { kind: "lastDays", max: 7 } }))).toEqual([]);
    expect(errs(withScope("location.segments", { precision: "path", window: { kind: "fragment" }, detailWindow: { kind: "lastDays", max: 7 } }))).toEqual([]);
  });

  it("refuses a detail window narrower than the widget window", () => {
    expect(errs(cal({ kind: "day" }, { kind: "fragment" }))).toEqual(["scope-invalid: calendar.events: detailWindow must be at least as wide as window"]);
    expect(errs(cal({ kind: "lastDays", max: 3 }, { kind: "lastDays", max: 2 }))).toHaveLength(1);
  });

  it("validates the detail window like the widget window: kinds and the catalogue maximum", () => {
    expect(errs(cal({ kind: "fragment" }, { kind: "lastDays", max: 8 }))).toEqual(["scope-invalid: calendar.events: detailWindow: lastDays.max must be an integer 1..7"]);
    expect(errs(withScope("health.hourly", { metrics: ["steps"], window: { kind: "fragment" }, detailWindow: { kind: "day" } }))).toEqual([
      'scope-invalid: health.hourly: detailWindow.kind "day" is not allowed',
    ]);
    expect(errs(cal({ kind: "fragment" }, "day"))).toEqual(["scope-invalid: calendar.events: detailWindow missing"]);
    expect(errs(withScope("storage.kv", { quotaKb: 1, detailWindow: { kind: "day" } }))).toEqual(['scope-invalid: storage.kv: unknown scope key "detailWindow"']);
  });

  it("uses the SDK's catalogue maximum for every windowed capability", () => {
    for (const [id, max] of Object.entries(CAPABILITY_MAX_DAYS)) {
      const base = id === "calendar.events" ? { fields: ["time"] } : id === "health.hourly" ? { metrics: ["steps"] } : { precision: "place" };
      expect(errs(withScope(id, { ...base, window: { kind: "lastDays", max } }))).toEqual([]);
      expect(errs(withScope(id, { ...base, window: { kind: "fragment" }, detailWindow: { kind: "lastDays", max: max + 1 } }))).toHaveLength(1);
    }
  });
});

describe("location.segments (SDK 1.4.0: a day window and fields)", () => {
  const errs = (edit: (m: any) => void) => validateManifest(hourMap(edit), SDK_VERSION).map((f) => `${f.code}: ${f.message}`); // eslint-disable-line @typescript-eslint/no-explicit-any
  const scope = (s: object) => (m: { capabilities: { scope: object }[] }) => { m.capabilities[0]!.scope = s; };
  it("accepts a day window on either surface, and every field, or none", () => {
    expect(errs(() => {})).toEqual([]);
    expect(errs(scope({ precision: "place", window: { kind: "day" } }))).toEqual([]);
    expect(errs(scope({ precision: "place", window: { kind: "fragment" }, fields: [...LOCATION_FIELDS] }))).toEqual([]);
    expect(errs(scope({ precision: "path", window: { kind: "day" }, detailWindow: { kind: "lastDays", max: 7 } }))).toEqual([]);
  });
  it("refuses an empty, unknown or repeated field, and a narrower detail window", () => {
    const msg = "scope-invalid: location.segments: fields must be a non-empty list of distinct radius, distance, activity, segmentTimes";
    for (const fields of [[], ["radius", "radius"], ["path"], "radius"]) expect(errs(scope({ precision: "path", window: { kind: "fragment" }, fields }))).toEqual([msg]);
    expect(errs(scope({ precision: "path", window: { kind: "day" }, detailWindow: { kind: "fragment" } }))).toEqual([
      "scope-invalid: location.segments: detailWindow must be at least as wide as window",
    ]);
  });
  it("a day window or fields need engine.sdk 1.4.0; the 1.3.0 scope does not", () => {
    const old = (s: object) => errs((m) => { m.engine.sdk = "^1.3.0"; m.capabilities[0].scope = s; });
    const tooOld = `engine-too-old: a location.segments day window or fields need engine.sdk ^${LOCATION_DAY_SDK} or later`;
    expect(old({ precision: "path", window: { kind: "fragment" }, detailWindow: { kind: "day" } })).toEqual([tooOld]);
    expect(old({ precision: "path", window: { kind: "day" } })).toEqual([tooOld]);
    expect(old({ precision: "path", window: { kind: "fragment" }, fields: ["radius"] })).toEqual([tooOld]);
    expect(old({ precision: "path", window: { kind: "fragment" }, detailWindow: { kind: "lastDays", max: 7 } })).toEqual([]);
    expect(sdkSatisfies(`^${LOCATION_DAY_SDK}`, SDK_VERSION)).toBe(true);
  });
  it("the checker's field list equals the SDK's and the schema's", () => {
    expect(LOCATION_FIELDS).toEqual([...sdk.LOCATION_FIELDS]);
    expect(json(join(SDK_DIR, "manifest.schema.json")).$defs.locationField.enum).toEqual(LOCATION_FIELDS);
  });
});

describe("locales (SDK 1.1.0)", () => {
  const withLocales = (extra: Record<string, unknown>) => {
    const m = clone();
    m.locales = { ...m.locales, ...extra };
    return validateManifest(m, SDK_VERSION).map((f) => `${f.code} (${f.path}): ${f.message}`);
  };
  it("accepts extra BCP 47 tables holding a subset of en's keys", () => {
    expect(withLocales({ fr: { "widget.nextEvent.title": "Prochain" }, "pt-BR": {} })).toEqual([]);
  });
  it("refuses a bad tag, a non-string, a key en lacks, and a non-object table", () => {
    expect(withLocales({ French: {} })).toEqual(['manifest-malformed (locales.French): locale "French" is not a BCP 47 tag']);
    expect(withLocales({ fr: { "widget.nextEvent.title": 3 } })).toEqual(['manifest-malformed (locales.fr): locales.fr["widget.nextEvent.title"] must be a string']);
    expect(withLocales({ fr: { "only.in.fr": "x" } })).toEqual(['manifest-malformed (locales.fr): locales.fr["only.in.fr"] has no locales.en entry']);
    expect(withLocales({ de: "Hallo" })).toEqual(["manifest-malformed (locales.de): locales.de must be an object"]);
  });
});

describe("capability diff (gate check 3, B3)", () => {
  const cal = (scope: object, extra: object = {}) => ({ id: "calendar", capabilities: [{ id: "calendar.events", scope, reason: "x", ...extra }] });
  const what = (a: unknown, b: unknown) => capabilityWidenings(a, b).map((w) => `${w.capability}:${w.what}`);
  const FRAG = { kind: "fragment" };
  const DAY = { kind: "day" };

  it("a new extension is a widening", () => {
    expect(what(null, cal({ fields: ["time"], window: FRAG }))).toEqual(["*:new-extension"]);
  });

  it("an unchanged or narrowed manifest is not", () => {
    const old = cal({ fields: ["time", "title"], window: DAY });
    expect(what(old, old)).toEqual([]);
    expect(what(old, cal({ fields: ["time"], window: FRAG }))).toEqual([]);
    expect(what(cal({ fields: ["time"], window: { kind: "lastDays", max: 7 } }), cal({ fields: ["time"], window: { kind: "lastDays", max: 3 } }))).toEqual([]);
  });

  it("counts both windows: adding a wider detailWindow widens even when window is unchanged", () => {
    expect(what(cal({ fields: ["time"], window: FRAG }), cal({ fields: ["time"], window: FRAG, detailWindow: DAY }))).toEqual(["calendar.events:detailWindow"]);
    // The E1 move: one `day` window becomes `fragment` for widgets plus a `day` detail window. Narrower, so no widening.
    expect(what(cal({ fields: ["time"], window: DAY }), cal({ fields: ["time"], window: FRAG, detailWindow: DAY }))).toEqual([]);
    expect(what(cal({ fields: ["time"], window: FRAG, detailWindow: DAY }), cal({ fields: ["time"], window: DAY }))).toEqual(["calendar.events:window"]);
  });

  it("flags every kind of widening it knows", () => {
    expect(what(cal({ fields: ["time"], window: FRAG }), { capabilities: [...cal({ fields: ["time"], window: FRAG }).capabilities, { id: "storage.kv", scope: { quotaKb: 1 } }] }))
      .toEqual(["storage.kv:new-capability"]);
    expect(what(cal({ fields: ["time"], window: FRAG }, { optional: true }), cal({ fields: ["time"], window: FRAG }))).toEqual(["calendar.events:now-required"]);
    expect(what(cal({ fields: ["time"], window: FRAG }), cal({ fields: ["time", "title"], window: FRAG }))).toEqual(["calendar.events:fields"]);
    const h = (scope: object) => ({ capabilities: [{ id: "health.hourly", scope }] });
    expect(what(h({ metrics: ["steps"], window: FRAG }), h({ metrics: ["steps", "sleep"], window: FRAG }))).toEqual(["health.hourly:metrics"]);
    const l = (precision: string) => ({ capabilities: [{ id: "location.segments", scope: { precision, window: FRAG } }] });
    expect(what(l("place"), l("path"))).toEqual(["location.segments:precision"]);
    const kv = (quotaKb: number) => ({ capabilities: [{ id: "storage.kv", scope: { quotaKb } }] });
    expect(what(kv(16), kv(32))).toEqual(["storage.kv:quotaKb"]);
  });

  it("treats a change of window kind as widening unless it is to fragment", () => {
    const L7 = { kind: "lastDays", max: 7 };
    expect([windowWidens(FRAG, DAY), windowWidens(DAY, L7), windowWidens(L7, DAY), windowWidens(DAY, DAY), windowWidens(L7, FRAG)]).toEqual([true, true, true, false, false]);
  });

  it("on the detail sheet, lastDays covering the catalogue maximum to day narrows (SDK 1.4.0); on widgets it still widens", () => {
    const L = (max: number) => ({ kind: "lastDays", max });
    expect([windowWidens(L(7), DAY, { maxDays: 7 }), windowWidens(L(6), DAY, { maxDays: 7 }), windowWidens(DAY, L(7), { maxDays: 7 })]).toEqual([false, true, true]);
    const loc = (scope: object) => ({ capabilities: [{ id: "location.segments", scope: { precision: "path", ...scope } }] });
    // The E3 move: the journey sheet's lastDays 7 becomes a day window, plus declared fields (which are reviewed).
    expect(what(loc({ window: FRAG, detailWindow: L(7) }), loc({ window: FRAG, detailWindow: DAY }))).toEqual([]);
    expect(what(loc({ window: FRAG, detailWindow: L(7) }), loc({ window: FRAG, detailWindow: DAY, fields: ["radius"] }))).toEqual(["location.segments:fields"]);
    expect(what(loc({ window: FRAG, detailWindow: L(3) }), loc({ window: FRAG, detailWindow: DAY }))).toEqual(["location.segments:detailWindow"]);
    expect(what(loc({ window: L(7) }), loc({ window: DAY }))).toEqual(["location.segments:window"]);
    expect(what(loc({ window: FRAG, fields: ["radius"] }), loc({ window: FRAG, fields: ["radius", "activity"] }))).toEqual(["location.segments:fields"]);
  });
});

describe("provider extensions (SDK 1.2.0, PRD §11.1 rules 1 to 6)", () => {
  it("the fixture passes, and fails closed (provider-unknown) when no registry is given", () => {
    expect(pcodes(provider())).toEqual([]);
    expect(codes(validateManifest(provider(), SDK_VERSION))).toEqual(["provider-unknown"]);
  });

  it("an app registry can be passed instead of the SDK's", () => {
    // A provider only the app's registry knows (the SDK's has no "tasks").
    const app = { tasks: { flow: "direct" as const, scopes: ["read"], hosts: [{ host: "api.tasks.example", pathPrefix: "/graphql", methods: ["POST" as const], graphql: "query-only" as const }] } };
    const m = provider((x) => {
      cap(x, "auth.oauth").scope = { provider: "tasks", scopes: ["read"], pkce: "S256", flow: "direct" };
      cap(x, "network.fetch").scope.hosts = [{ host: "api.tasks.example", pathPrefix: "/graphql", methods: ["POST"], graphql: "query-only" }];
    });
    expect(codes(validateManifest(m, SDK_VERSION, { providers: app }))).toEqual([]);
    expect(pcodes(m)).toEqual(["provider-unknown"]);
  });

  it("the SDK's registry names Linear: broker flow, read, a query-only POST to /graphql", () => {
    const m = provider((x) => {
      cap(x, "auth.oauth").scope = { provider: "linear", scopes: ["read"], pkce: "S256", flow: "broker" };
      cap(x, "network.fetch").scope.hosts = [{ host: "api.linear.app", pathPrefix: "/graphql", methods: ["POST"], graphql: "query-only" }];
    });
    expect(pcodes(m)).toEqual([]);
    expect(pcodes(provider((x) => { cap(x, "auth.oauth").scope = { provider: "linear", scopes: ["read"], pkce: "S256", flow: "direct" }; cap(x, "network.fetch").scope.hosts = [{ host: "api.linear.app", pathPrefix: "/graphql", methods: ["POST"], graphql: "query-only" }]; })))
      .toEqual(["oauth-flow-mismatch"]);
    expect(pcodes(provider((x) => { cap(x, "auth.oauth").scope = { provider: "linear", scopes: ["read", "write"], pkce: "S256", flow: "broker" }; cap(x, "network.fetch").scope.hosts = [{ host: "api.linear.app", pathPrefix: "/graphql", methods: ["POST"] }]; })))
      .toEqual(["oauth-scope-not-allowed", "fetch-outside-registry"]);
  });

  describe("github and spotify", () => {
    const peek = (id: "github" | "spotify", edit: (m: any) => void = () => {}) => { const m = json(join(FIXTURES, `${id}-peek`, "manifest.json")); edit(m); return m; }; // eslint-disable-line @typescript-eslint/no-explicit-any
    /** auth.oauth alone, for `provider` with `scopes`; its pkce and client item as the registry wants them. */
    const signIn = (provider: string, flow: string, scopes: unknown) => peek("github", (m) => {
      const entry = OAUTH_PROVIDERS[provider];
      const fields = [...(entry?.clientId ? ["client_id"] : []), ...(entry?.clientSecret ? ["client_secret"] : [])];
      cap(m, "auth.oauth").scope = { provider, scopes, pkce: entry?.pkce ?? "S256", flow };
      m.capabilities = m.capabilities.filter((c: { id: string }) => c.id !== "network.fetch");
      m.widgets[0].requires = ["auth.oauth"];
      if (fields.length) m.data.items.push({ ...m.data.items[0], key: "oauth.client", fields });
    });
    const PLAYED = "user-read-recently-played";

    it("an empty scope list passes only for a provider whose registry entry has none", () => {
      expect(pcodes(signIn("github", "broker", []))).toEqual([]);
      for (const [p, flow] of [["strava", "direct"], ["linear", "broker"], ["spotify", "direct"]] as const) expect([p, pcodes(signIn(p, flow, []))]).toEqual([p, ["scope-invalid"]]);
      // Unknown provider, or no registry: no exception to claim.
      expect(pcodes(signIn("tasks", "broker", [])).sort()).toEqual(["provider-unknown", "scope-invalid"]);
      expect(codes(validateManifest(signIn("github", "broker", []), SDK_VERSION)).sort()).toEqual(["provider-unknown", "scope-invalid"]);
      for (const bad of [undefined, null, "", {}, [""]]) expect(pcodes(signIn("github", "broker", bad))).toContain("scope-invalid");
    });

    it("github takes no scope at all, and says to declare []", () => {
      const found = validateManifest(signIn("github", "broker", ["repo"]), SDK_VERSION, { providers: OAUTH_PROVIDERS });
      expect(found.map((f) => [f.code, f.message])).toEqual([["oauth-scope-not-allowed", 'auth.oauth: scope "repo" is not a registered read-only scope of github (it has none: declare [])']]);
    });

    it("spotify signs in direct, with its one scope; a manifest can't carry a client id or a secret", () => {
      expect(pcodes(signIn("spotify", "direct", [PLAYED]))).toEqual([]);
      expect(pcodes(signIn("spotify", "broker", [PLAYED]))).toEqual(["oauth-flow-mismatch"]);
      expect(pcodes(signIn("github", "direct", []))).toEqual(["oauth-flow-mismatch"]);
      expect(pcodes(signIn("spotify", "direct", [PLAYED, "user-modify-playback-state"]))).toEqual(["oauth-scope-not-allowed"]);
      for (const key of ["clientId", "clientSecret"]) expect(pcodes(peek("spotify", (m) => { cap(m, "auth.oauth").scope[key] = "x"; }))).toEqual(["scope-invalid"]);
    });

    it("refuses a sibling path, a wider prefix, another method and a dropped query-only", () => {
      const host = (id: "github" | "spotify", h: object) => pcodes(peek(id, (m) => { cap(m, "network.fetch").scope.hosts = [h]; }));
      const api = "api.github.com";
      for (const pathPrefix of ["/", "/search/commits", "/graphqlx", "/repos", "/user"]) expect([pathPrefix, host("github", { host: api, pathPrefix, methods: ["GET"] })]).toEqual([pathPrefix, ["fetch-outside-registry"]]);
      expect(host("spotify", { host: "api.spotify.com", pathPrefix: "/v1/me/player/recently-played", methods: ["GET", "POST"] })).toEqual(["fetch-outside-registry"]);
      expect(host("github", { host: api, pathPrefix: "/graphql", methods: ["POST"] })).toEqual(["fetch-outside-registry"]);
      for (const pathPrefix of ["/v1/me/player", "/v1/me/player/currently-playing", "/v1/me/top"]) expect([pathPrefix, host("spotify", { host: "api.spotify.com", pathPrefix, methods: ["GET"] })]).toEqual([pathPrefix, ["fetch-outside-registry"]]);
    });

    it("the JSON Schema exempts exactly the registry's providers without scopes, and knows both flows", () => {
      const s = json(join(SDK_DIR, "manifest.schema.json")).$defs.oauthScope;
      expect(s.if.properties.provider.enum).toEqual(Object.keys(OAUTH_PROVIDERS).filter((id) => OAUTH_PROVIDERS[id]!.scopes.length === 0));
      expect([s.then.properties.scopes, s.else.properties.scopes, s.properties.scopes.minItems]).toEqual([{ maxItems: 0 }, { minItems: 1 }, undefined]);
      expect(s.properties.flow.enum).toEqual(["broker", "direct"]);
    });

    it("capabilityWidenings: an empty scope list asks for nothing; direct to broker is still a widening", () => {
      const what = (a: unknown, b: unknown) => capabilityWidenings(a, b).map((w) => `${w.capability}:${w.what}`);
      const none = signIn("github", "broker", []);
      const music = signIn("spotify", "direct", [PLAYED]);
      expect(what(none, none)).toEqual([]);
      expect(capabilityWidenings(none, signIn("github", "broker", ["repo"]))).toEqual([{ capability: "auth.oauth", what: "scopes", from: [], to: ["repo"] }]);
      expect(what(signIn("github", "broker", ["repo"]), none)).toEqual([]);
      expect(what(signIn("strava", "direct", ["activity:read"]), none)).toEqual(["auth.oauth:provider", "auth.oauth:flow"]);
      expect(what(none, music)).toEqual(["auth.oauth:provider", "auth.oauth:scopes"]);
      expect(capabilityWidenings(music, signIn("spotify", "broker", [PLAYED]))).toEqual([{ capability: "auth.oauth", what: "flow", from: "direct", to: "broker" }]);
      expect(what(signIn("spotify", "broker", [PLAYED]), music)).toEqual([]);
      const plain = peek("spotify", (m) => { cap(m, "auth.oauth").scope.pkce = "none"; });
      expect([what(peek("spotify"), plain), what(plain, peek("spotify"))]).toEqual([["auth.oauth:pkce"], []]);
    });
  });

  describe("SDK 1.6.0: a provider without PKCE, and the user's own OAuth client", () => {
    const hosts = [{ host: "www.strava.com", pathPrefix: "/api/v3/", methods: ["GET" as const] }];
    /** A provider that asks the user for an id and a secret, and has no PKCE. */
    const reg = { tasks: { flow: "direct" as const, clientId: "user" as const, clientSecret: "user" as const, pkce: "none" as const, scopes: ["read"], hosts } };
    const CLIENT = ["client_id", "client_secret"];
    const own = (edit: (m: any) => void = () => {}) => provider((m) => { // eslint-disable-line @typescript-eslint/no-explicit-any
      m.engine.sdk = "^1.6.0";
      cap(m, "auth.oauth").scope = { provider: "tasks", scopes: ["read"], pkce: "none", flow: "direct" };
      const token = { ...m.data.items[0], key: "oauth.token", fields: ["access_token"] };
      m.data.items = [token, { ...token, key: "oauth.client", fields: CLIENT }];
      edit(m);
    });
    const found = (m: unknown) => codes(validateManifest(m, SDK_VERSION, { providers: reg }));

    it("passes when the manifest says so and declares the id and the secret in the Keychain, in their own item or the token's", () => {
      expect(found(own())).toEqual([]);
      expect(found(own((m) => { m.data.items = [{ ...m.data.items[0], fields: ["access_token", ...CLIENT] }]; }))).toEqual([]);
    });

    it("refuses a manifest that claims PKCE where there is none, and one that drops it where there is", () => {
      expect(found(own((m) => { cap(m, "auth.oauth").scope.pkce = "S256"; }))).toEqual(["oauth-pkce-mismatch"]);
      expect(pcodes(json(join(FIXTURES, "spotify-peek", "manifest.json")))).toEqual([]);
      const plain = json(join(FIXTURES, "spotify-peek", "manifest.json"));
      cap(plain, "auth.oauth").scope.pkce = "none";
      expect(pcodes(plain)).toEqual(["oauth-pkce-mismatch"]);
    });

    it("refuses an id or a secret that is not declared, or not in the Keychain; they never stand in for the token", () => {
      const client = (edit: (i: any, m: any) => void) => found(own((m) => edit(m.data.items[1], m))); // eslint-disable-line @typescript-eslint/no-explicit-any
      expect(client((_i, m) => { m.data.items.pop(); })).toEqual(["oauth-client-undeclared"]);
      for (const f of CLIENT) expect(client((i) => { i.fields = [f]; })).toEqual(["oauth-client-undeclared"]);
      expect(client((i) => { i.store = "device-memory"; })).toEqual(["oauth-client-undeclared"]);
      expect(client((i) => { i.backup = "included"; })).toEqual(["oauth-client-undeclared"]);
      expect(client((_i, m) => { m.data.items.shift(); })).toEqual(["oauth-token-undeclared"]);
      const music = json(join(FIXTURES, "spotify-peek", "manifest.json"));
      music.data.items.splice(1, 1);
      expect(pcodes(music)).toEqual(["oauth-client-undeclared"]);
    });

    it("needs engine.sdk ^1.6.0: an older engine would refuse the provider", () => {
      expect(PROVIDER_CLIENT_SDK).toBe("1.6.0");
      expect(found(own((m) => { m.engine.sdk = "^1.5.0"; }))).toEqual(["engine-too-old"]);
      for (const name of ["github-peek", "spotify-peek"]) {
        const m = json(join(FIXTURES, name, "manifest.json"));
        m.engine.sdk = "^1.5.0";
        expect([name, pcodes(m)]).toEqual([name, ["engine-too-old"]]);
      }
    });

    it("the JSON Schema knows both pkce values", () => {
      expect(json(join(SDK_DIR, "manifest.schema.json")).$defs.oauthScope.properties.pkce.enum).toEqual(["S256", "none"]);
    });
  });

  it("rule 1: network.fetch needs auth.oauth; auth.oauth alone is fine", () => {
    expect(pcodes(provider((m) => { m.capabilities = m.capabilities.filter((c: { id: string }) => c.id !== "auth.oauth"); m.widgets[0].requires = ["network.fetch"]; m.data.items = m.data.items.slice(1); })))
      .toEqual(["fetch-needs-oauth"]);
    expect(pcodes(provider((m) => { m.capabilities = m.capabilities.filter((c: { id: string }) => c.id !== "network.fetch"); m.widgets[0].requires = ["auth.oauth"]; }))).toEqual([]);
  });

  describe("rule 2: hosts, prefixes and methods inside the registry entry", () => {
    const withHost = (h: object) => provider((m) => { cap(m, "network.fetch").scope.hosts = [h]; });
    it("accepts the registry's grant and a narrower prefix", () => {
      expect(pcodes(withHost({ host: "www.strava.com", pathPrefix: "/api/v3/athlete/", methods: ["GET"] }))).toEqual([]);
    });
    it.each([
      ["another host", { host: "strava.com", pathPrefix: "/api/v3/", methods: ["GET"] }],
      ["a prefix outside the registry's", { host: "www.strava.com", pathPrefix: "/oauth/", methods: ["GET"] }],
      ["a prefix wider than the registry's", { host: "www.strava.com", pathPrefix: "/api/", methods: ["GET"] }],
      ["a method the registry lacks", { host: "www.strava.com", pathPrefix: "/api/v3/", methods: ["GET", "POST"] }],
    ])("refuses %s", (_name, h) => {
      expect(pcodes(withHost(h))).toEqual(["fetch-outside-registry"]);
    });
    it("refuses dropping query-only where the registry has it", () => {
      const reg = { linear: { flow: "broker" as const, scopes: ["read"], hosts: [{ host: "api.linear.app", pathPrefix: "/graphql", methods: ["POST" as const], graphql: "query-only" as const }] } };
      const m = (graphql?: string) => provider((x) => {
        cap(x, "auth.oauth").scope = { provider: "linear", scopes: ["read"], pkce: "S256", flow: "broker" };
        cap(x, "network.fetch").scope.hosts = [{ host: "api.linear.app", pathPrefix: "/graphql", methods: ["POST"], ...(graphql ? { graphql } : {}) }];
      });
      expect(codes(validateManifest(m(), SDK_VERSION, { providers: reg }))).toEqual(["fetch-outside-registry"]);
      expect(codes(validateManifest(m("query-only"), SDK_VERSION, { providers: reg }))).toEqual([]);
    });
  });

  it("rule 3: network.fetch never sits beside health, location or calendar; timeslice.context and storage.kv are fine", () => {
    const add = (c: object) => provider((m) => { m.capabilities.push(c); });
    expect(pcodes(add({ id: "health.hourly", scope: { metrics: ["steps"], window: { kind: "fragment" } }, reason: "x" }))).toEqual(["fetch-with-sensor-data"]);
    expect(pcodes(add({ id: "location.segments", scope: { precision: "place", window: { kind: "fragment" } }, reason: "x" }))).toEqual(["fetch-with-sensor-data"]);
    expect(pcodes(add({ id: "calendar.events", scope: { fields: ["time"], window: { kind: "fragment" } }, reason: "x", optional: true }))).toEqual(["fetch-with-sensor-data"]);
    expect(pcodes(add({ id: "storage.kv", scope: { quotaKb: 64 }, reason: "x" }))).toEqual([]);
    // auth.oauth without network.fetch is not banned beside sensors: it cannot send anything.
    expect(pcodes(provider((m) => {
      m.capabilities = m.capabilities.filter((c: { id: string }) => c.id !== "network.fetch");
      m.capabilities.push({ id: "calendar.events", scope: { fields: ["time"], window: { kind: "fragment" } }, reason: "x" });
      m.widgets[0].requires = ["auth.oauth"];
    }))).toEqual([]);
  });

  it("rule 4: only the registry's read-only scopes", () => {
    expect(pcodes(provider((m) => { cap(m, "auth.oauth").scope.scopes = ["activity:read", "activity:read_all"]; }))).toEqual(["oauth-scope-not-allowed"]);
  });

  it("rule 5: platforms must be exactly [\"ios\"], for auth.oauth alone too", () => {
    for (const platforms of [["ios", "web"], ["web"], ["android"], ["ios", "android"]]) {
      expect(pcodes(provider((m) => { m.platforms = platforms; }))).toEqual(["provider-platform"]);
    }
    expect(pcodes(provider((m) => {
      m.capabilities = m.capabilities.filter((c: { id: string }) => c.id !== "network.fetch");
      m.widgets[0].requires = ["auth.oauth"];
      m.platforms = ["ios", "web"];
    }))).toEqual(["provider-platform"]);
  });

  it("rule 6: the fetch token ban stays for provider extensions", () => {
    const found = codes(checkPackage(loadPackage(join(FIXTURES, "bad-provider-fetch-call"))));
    expect(found).toEqual(["network-api"]);
    // SDK 1.6.0: a follow-up is extension code like any other.
    expect(scan('export const w = { request: () => [], followUp: () => [fetch("https://example.com")] };')).toEqual(["network-api"]);
  });

  it("the token is one declared Keychain item with the PRD's values", () => {
    const token = (edit: (t: Record<string, unknown>) => void) => provider((m) => edit(m.data.items[0]));
    expect(pcodes(token((t) => { t.encrypted = "file-protection"; }))).toEqual(["oauth-token-undeclared"]);
    expect(pcodes(token((t) => { t.backup = "included"; }))).toEqual(["oauth-token-undeclared"]);
    expect(pcodes(token((t) => { t.exportable = true; }))).toEqual(["oauth-token-undeclared"]);
    expect(pcodes(token((t) => { t.retention = { kind: "rolling", hours: 1 }; }))).toEqual(["oauth-token-undeclared"]);
    expect(pcodes(token((t) => { t.store = "device-sqlite"; }))).toEqual(["oauth-token-undeclared"]);
  });

  it.each([
    ["pkce other than S256", (m: any) => { cap(m, "auth.oauth").scope.pkce = "plain"; }, "auth.oauth: pkce must be \"S256\" or \"none\""], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["an unknown flow", (m: any) => { cap(m, "auth.oauth").scope.flow = "implicit"; }, "auth.oauth: flow must be \"broker\" or \"direct\""], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["no scopes", (m: any) => { cap(m, "auth.oauth").scope.scopes = []; }, "auth.oauth: scopes must be a non-empty list of distinct strings"], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["a repeated scope", (m: any) => { cap(m, "auth.oauth").scope.scopes = ["activity:read", "activity:read"]; }, "auth.oauth: scopes must be a non-empty list of distinct strings"], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["an unknown oauth key", (m: any) => { cap(m, "auth.oauth").scope.clientSecret = "x"; }, 'auth.oauth: unknown scope key "clientSecret"'], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["optional auth.oauth", (m: any) => { cap(m, "auth.oauth").optional = true; }, "auth.oauth: may not be optional"], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["no hosts", (m: any) => { cap(m, "network.fetch").scope.hosts = []; }, "network.fetch: hosts must be a non-empty list"], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["maxResponseKb over 512", (m: any) => { cap(m, "network.fetch").scope.maxResponseKb = 513; }, "network.fetch: maxResponseKb must be an integer 1..512"], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["perHour over 120", (m: any) => { cap(m, "network.fetch").scope.perHour = 121; }, "network.fetch: perHour must be an integer 1..120"], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["perHour 0", (m: any) => { cap(m, "network.fetch").scope.perHour = 0; }, "network.fetch: perHour must be an integer 1..120"], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["a method outside GET and POST", (m: any) => { cap(m, "network.fetch").scope.hosts[0].methods = ["DELETE"]; }, "network.fetch: methods must be a non-empty list of distinct GET, POST"], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["a prefix that is not a clean path", (m: any) => { cap(m, "network.fetch").scope.hosts[0].pathPrefix = "/api/../"; }, expect.stringContaining("network.fetch: pathPrefix must be a clean absolute path")], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["query-only on GET", (m: any) => { cap(m, "network.fetch").scope.hosts[0].graphql = "query-only"; }, 'network.fetch: a "query-only" host takes methods ["POST"] only'], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["an unknown host key", (m: any) => { cap(m, "network.fetch").scope.hosts[0].headers = {}; }, 'network.fetch: unknown host key "headers"'], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["a host and prefix declared twice", (m: any) => { const h = cap(m, "network.fetch").scope.hosts; h.push({ ...h[0] }); }, "network.fetch: host www.strava.com with pathPrefix /api/v3/ declared twice"], // eslint-disable-line @typescript-eslint/no-explicit-any
  ])("scope-invalid: %s", (_name, edit, message) => {
    const found = validateManifest(provider(edit), SDK_VERSION, { providers: OAUTH_PROVIDERS }).filter((f) => f.code === "scope-invalid");
    expect(found.map((f) => f.message)).toEqual([message]);
  });

  it.each([
    "*.strava.com", "https://www.strava.com", "www.strava.com:443", "10.0.0.1", "[::1]", "localhost", "WWW.STRAVA.COM", "www.strava.com/api/",
  ])("host-invalid: %s (exact, HTTPS, no IP, no wildcard)", (host) => {
    const found = pcodes(provider((m) => { cap(m, "network.fetch").scope.hosts[0].host = host; }));
    expect(found).toContain("host-invalid");
  });

  it("refuses a top-level auth field: OAuth is the capability auth.oauth", () => {
    expect(pcodes(provider((m) => { m.auth = { oauth: cap(m, "auth.oauth").scope }; }))).toEqual(["manifest-malformed"]);
  });

  it("the copied host and path rules agree with the SDK's, case by case", async () => {
    const sdk = await import("@cadence-day/extensions-sdk");
    const local = await import("../src/index");
    const hosts = ["www.strava.com", "api.linear.app", "*.a.com", "https://a.com", "a.com:1", "1.2.3.4", "[::1]", "localhost", "A.com", "a.com/x", "a..com", "-a.com", "", 3, "x".repeat(250) + ".com"];
    for (const h of hosts) expect([h, local.hostProblem(h)]).toEqual([h, sdk.hostProblem(h)]);
    const paths = ["/", "/api/v3/", "/a/../b", "/a/./b", "/a//b", "/a%2e", "/a?x", "/a b", "a", "/a%zz", "/a:b@c"];
    for (const p of paths) expect([p, local.isCleanPath(p)]).toEqual([p, sdk.isCleanPath(p)]);
    const pairs: [string, string][] = [["/api/v3/x", "/api/v3/"], ["/graphqlx", "/graphql"], ["/graphql/x", "/graphql"], ["/api/v3", "/api/v3/"]];
    for (const [p, q] of pairs) expect(local.pathWithin(p, q)).toBe(sdk.pathWithin(p, q));
    expect(local.FETCH_MAX).toEqual({ maxResponseKb: sdk.FETCH_LIMITS.maxResponseKb, perHour: sdk.FETCH_LIMITS.perHour });
  });
});

describe("capability diff for provider capabilities (PRD §11.1 widening, §12.1)", () => {
  const what = (a: unknown, b: unknown) => capabilityWidenings(a, b).map((w) => `${w.capability}:${w.what}`);
  const oauth = (scope: object) => ({ capabilities: [{ id: "auth.oauth", scope: { provider: "strava", scopes: ["activity:read"], pkce: "S256", flow: "broker", ...scope } }] });
  const H = { host: "www.strava.com", pathPrefix: "/api/v3/", methods: ["GET"] };
  const fetchCap = (hosts: object[], extra: object = {}) => ({ capabilities: [{ id: "network.fetch", scope: { hosts, maxResponseKb: 256, perHour: 60, ...extra } }] });

  it("adding auth.oauth or network.fetch to an approved extension is a new capability", () => {
    expect(what({ capabilities: [] }, oauth({}))).toEqual(["auth.oauth:new-capability"]);
    expect(what({ capabilities: [] }, fetchCap([H]))).toEqual(["network.fetch:new-capability"]);
  });

  it("auth.oauth: another provider, a new scope, direct becoming broker", () => {
    expect(what(oauth({}), oauth({}))).toEqual([]);
    expect(what(oauth({}), oauth({ provider: "linear", scopes: ["read"] }))).toEqual(["auth.oauth:provider", "auth.oauth:scopes"]);
    expect(what(oauth({}), oauth({ scopes: ["activity:read", "activity:read_all"] }))).toEqual(["auth.oauth:scopes"]);
    expect(what(oauth({ flow: "direct" }), oauth({ flow: "broker" }))).toEqual(["auth.oauth:flow"]);
  });

  it("auth.oauth: broker becoming direct and dropping a scope narrow", () => {
    expect(what(oauth({ scopes: ["a", "b"] }), oauth({ scopes: ["a"], flow: "direct" }))).toEqual([]);
  });

  it("network.fetch: a new host, a prefix outside an approved one, a new method, query-only dropped, higher caps", () => {
    expect(what(fetchCap([H]), fetchCap([H, { ...H, host: "api.strava.com" }]))).toEqual(["network.fetch:hosts"]);
    expect(what(fetchCap([H]), fetchCap([{ ...H, pathPrefix: "/oauth/" }]))).toEqual(["network.fetch:pathPrefix"]);
    expect(what(fetchCap([H]), fetchCap([{ ...H, pathPrefix: "/api/" }]))).toEqual(["network.fetch:pathPrefix"]);
    expect(what(fetchCap([H]), fetchCap([{ ...H, methods: ["GET", "POST"] }]))).toEqual(["network.fetch:methods"]);
    const Q = { host: "api.linear.app", pathPrefix: "/graphql", methods: ["POST"], graphql: "query-only" };
    expect(what(fetchCap([Q]), fetchCap([{ ...Q, graphql: undefined }]))).toEqual(["network.fetch:graphql"]);
    expect(what(fetchCap([H]), fetchCap([H], { maxResponseKb: 512 }))).toEqual(["network.fetch:maxResponseKb"]);
    expect(what(fetchCap([H]), fetchCap([H], { perHour: 120 }))).toEqual(["network.fetch:perHour"]);
  });

  it("network.fetch: a narrower prefix, fewer methods, adding query-only and lower caps narrow", () => {
    const both = { ...H, methods: ["GET", "POST"] };
    expect(what(fetchCap([both]), fetchCap([{ ...H, pathPrefix: "/api/v3/athlete/" }], { maxResponseKb: 64, perHour: 10 }))).toEqual([]);
    expect(what(fetchCap([{ ...H, methods: ["POST"] }]), fetchCap([{ ...H, methods: ["POST"], graphql: "query-only" }]))).toEqual([]);
    expect(what(fetchCap([H]), fetchCap([]))).toEqual([]);
  });
});

describe("unknown keys (SDK 1.3.0: the checker matches the schema's additionalProperties: false)", () => {
  const unknown = (m: unknown) => validateManifest(m, SDK_VERSION).filter((f) => f.code === "manifest-unknown-key");
  it("refuses unknown keys at the top and in author, engine, capabilities, widgets, detailSheet and preferences", () => {
    expect(unknown({ ...clone(), extra: 1 })).toEqual([{ code: "manifest-unknown-key", message: 'unknown top-level key "extra"', path: "extra" }]);
    const cases: ((m: any) => void)[] = [ // eslint-disable-line @typescript-eslint/no-explicit-any
      (m) => { m.author.twitter = "x"; },
      (m) => { m.engine.node = ">=22"; },
      (m) => { m.capabilities[0].why = "x"; },
      (m) => { m.widgets[0].component = "X"; },
      (m) => { m.detailSheet.title = "x"; },
      (m) => { m.preferences[0].hidden = true; },
    ];
    for (const edit of cases) expect(unknown(tier1(edit))).toHaveLength(1);
  });
  it("keeps its own message for a top-level auth field, without a second finding", () => {
    expect(codes(validateManifest({ ...clone(), auth: {} }, SDK_VERSION))).toEqual(["manifest-malformed"]);
  });
  it("the list equals the JSON Schema's top-level properties", () => {
    const schema = json(join(SDK_DIR, "manifest.schema.json"));
    expect([...MANIFEST_KEYS].sort()).toEqual(Object.keys(schema.properties).sort());
    expect(schema.additionalProperties).toBe(false);
  });
});

describe("timesliceMetrics (SDK 1.3.0: typed and validated)", () => {
  const mcodes = (edit: (m: any) => void) => codes(validateManifest(tier1(edit), SDK_VERSION)); // eslint-disable-line @typescript-eslint/no-explicit-any
  it("accepts every legal kind, aggregate and renderer, and no card at all", () => {
    for (const [kind, legal] of Object.entries(METRIC_LEGALITY)) {
      for (const aggregate of legal.aggregates) {
        for (const renderer of legal.renderers) {
          expect(mcodes((m) => Object.assign(m.timesliceMetrics[0], { kind, aggregate, renderer })), `${kind} ${aggregate} ${renderer}`).toEqual([]);
        }
      }
    }
    expect(mcodes((m) => { delete m.timesliceMetrics; m.preferences.splice(2, 1); })).toEqual([]);
  });
  it.each([
    ["an unknown kind", (m: any) => { m.timesliceMetrics[0].kind = "state"; }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["an events kind", (m: any) => { Object.assign(m.timesliceMetrics[0], { kind: "events", aggregate: "count", renderer: "event-list" }); }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["a level card with a sum", (m: any) => { Object.assign(m.timesliceMetrics[0], { kind: "level", aggregate: "sum" }); }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["a range card drawn as stat", (m: any) => { m.timesliceMetrics[1].renderer = "stat"; }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["a count card drawn as stat-range", (m: any) => { m.timesliceMetrics[0].renderer = "stat-range"; }], // eslint-disable-line @typescript-eslint/no-explicit-any
  ])("metric-illegal: %s", (_name, edit) => {
    expect(mcodes(edit)).toContain("metric-illegal");
  });
  it.each([
    ["a source metric the scope does not list", (m: any) => { m.timesliceMetrics[0].source.metric = "sleep"; }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["a source capability without metrics", (m: any) => { m.timesliceMetrics[0].source.id = "calendar.events"; }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["health.hourly not declared", (m: any) => { m.capabilities[0].id = "location.segments"; m.capabilities[0].scope = { precision: "place", window: { kind: "fragment" } }; m.widgets[0].requires = ["location.segments"]; m.preferences = m.preferences.slice(2, 4); }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["a bucket source", (m: any) => { m.timesliceMetrics[0].source = { type: "bucket", table: "counts", field: "steps" }; }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["a device store source", (m: any) => { m.timesliceMetrics[0].source = { type: "device", store: "health_samples", metric: "steps" }; }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["an extra source key", (m: any) => { m.timesliceMetrics[0].source.table = "x"; }], // eslint-disable-line @typescript-eslint/no-explicit-any
  ])("metric-outside-scope: %s", (_name, edit) => {
    expect(mcodes(edit)).toContain("metric-outside-scope");
  });
  it("an optional health.hourly still feeds cards (they are absent until granted)", () => {
    expect(mcodes((m) => { m.capabilities[0].optional = true; })).toEqual([]);
  });
  it.each([
    ["a unit off the list", "furlongs"],
    ["a pair the list does not know", { metric: "kcal", imperial: "mi" }],
    ["a pair the wrong way round", { metric: "mi", imperial: "km" }],
    ["a pair with an extra key", { metric: "km", imperial: "mi", nautical: "nmi" }],
    ["a pair missing a side", { metric: "km" }],
  ])("metric-unit-invalid: %s", (_name, unit) => {
    expect(mcodes((m) => { m.timesliceMetrics[2].unit = unit; })).toContain("metric-unit-invalid");
  });
  it("accepts every unit on the list, no unit, and both pairs", () => {
    for (const unit of [...METRIC_UNITS, ...UNIT_PAIRS]) expect(mcodes((m) => { m.timesliceMetrics[2].unit = unit; })).toEqual([]);
    expect(mcodes((m) => { delete m.timesliceMetrics[2].unit; })).toEqual([]);
  });
  it.each([
    ["a label over 24", (m: any) => { m.timesliceMetrics[0].label = "x".repeat(25); }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["an empty label", (m: any) => { m.timesliceMetrics[0].label = ""; }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["a description over 120", (m: any) => { m.timesliceMetrics[0].description = "x".repeat(121); }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["no icon", (m: any) => { delete m.timesliceMetrics[0].icon; }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["a repeated key", (m: any) => { m.timesliceMetrics[1].key = "steps"; m.timesliceMetrics[1].detail.params.metric = "steps"; }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["a key that is also a widget key", (m: any) => { m.timesliceMetrics[2].key = "summary"; m.preferences[2].gates = [{ card: "summary" }]; }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["a key with a space", (m: any) => { m.timesliceMetrics[2].key = "my card"; m.preferences[2].gates = [{ card: "my card" }]; }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["no sizes", (m: any) => { m.timesliceMetrics[0].sizes = []; }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["a repeated size", (m: any) => { m.timesliceMetrics[0].sizes = ["square", "square"]; }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["an unknown size", (m: any) => { m.timesliceMetrics[0].sizes = ["huge"]; }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["an unknown goodDirection", (m: any) => { m.timesliceMetrics[0].goodDirection = "sideways"; }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["an unknown card key", (m: any) => { m.timesliceMetrics[0].textField = "title"; }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["a card that is not an object", (m: any) => { m.timesliceMetrics.push("steps"); }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["precision with 4 decimals", (m: any) => { m.timesliceMetrics[2].precision = { decimals: 4 }; }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["precision without decimals", (m: any) => { m.timesliceMetrics[2].precision = { decimalsBelowOne: 2 }; }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["precision with a fractional decimalsBelowOne", (m: any) => { m.timesliceMetrics[2].precision = { decimals: 1, decimalsBelowOne: 1.5 }; }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["an unknown rounding", (m: any) => { m.timesliceMetrics[2].precision = { decimals: 1, rounding: "bankers" }; }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["an unknown precision key", (m: any) => { m.timesliceMetrics[2].precision = { decimals: 1, locale: "fr" }; }], // eslint-disable-line @typescript-eslint/no-explicit-any
  ])("metric-invalid: %s", (_name, edit) => {
    expect(mcodes(edit)).toContain("metric-invalid");
  });
  it("timesliceMetrics that is not an array", () => {
    expect(mcodes((m) => { m.timesliceMetrics = {}; m.preferences.splice(2, 1); })).toEqual(["metric-invalid"]);
  });
  it("accepts every rounding rule and decimals 0..3", () => {
    for (const rounding of ["half-up", "half-even", "floor", "ceil", "trunc"]) {
      for (const decimals of [0, 1, 2, 3]) expect(mcodes((m) => { m.timesliceMetrics[2].precision = { decimals, decimalsBelowOne: 3, rounding }; })).toEqual([]);
    }
  });
  it.each([
    ["no detail sheet", (m: any) => { delete m.detailSheet; m.widgets[0].hasDetail = false; }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["an unknown detail key", (m: any) => { m.timesliceMetrics[0].detail.sheet = "week"; }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["params nested 5 deep", (m: any) => { m.timesliceMetrics[0].detail.params = { a: { b: { c: { d: {} } } } }; }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["params over 1024 characters", (m: any) => { m.timesliceMetrics[0].detail.params = { s: "x".repeat(PRESS_LIMITS.chars) }; }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ["a detail that is not an object", (m: any) => { m.timesliceMetrics[0].detail = true; }], // eslint-disable-line @typescript-eslint/no-explicit-any
  ])("metric-detail-invalid: %s", (_name, edit) => {
    expect(mcodes(edit)).toContain("metric-detail-invalid");
  });
  it("accepts a detail without params, and params 4 levels deep", () => {
    expect(mcodes((m) => { m.timesliceMetrics[0].detail = {}; })).toEqual([]);
    expect(mcodes((m) => { m.timesliceMetrics[0].detail.params = { a: { b: { c: 1 } } }; })).toEqual([]);
  });
  it("detail, precision and a unit pair each need engine.sdk 1.3.0 or later", () => {
    const old = (edit: (m: any) => void) => mcodes((m) => { m.preferences.forEach((p: any) => delete p.gates); edit(m); m.engine.sdk = "^1.2.0"; }); // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(old(() => {})).toEqual(["engine-too-old"]);
    const strip = (m: any) => { for (const c of m.timesliceMetrics) { delete c.detail; delete c.precision; c.unit = "km"; } }; // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(old(strip)).toEqual([]);
    expect(old((m) => { strip(m); m.timesliceMetrics[0].detail = {}; })).toEqual(["engine-too-old"]);
    expect(old((m) => { strip(m); m.timesliceMetrics[0].precision = { decimals: 1 }; })).toEqual(["engine-too-old"]);
    expect(old((m) => { strip(m); m.timesliceMetrics[0].unit = { metric: "km", imperial: "mi" }; })).toEqual(["engine-too-old"]);
    for (const range of ["^1.3.0", "~1.3.2", "1.4.0", "^1.10.0"]) expect(mcodes((m) => { m.engine.sdk = range; }).filter((c) => c === "engine-too-old")).toEqual([]);
  });
  it("Health's 1.1.0-era cards (no 1.3.0 field) stay valid on ^1.1.0", () => {
    expect(mcodes((m) => {
      m.engine.sdk = "^1.1.0";
      m.preferences = [];
      for (const c of m.timesliceMetrics) { delete c.detail; delete c.precision; c.unit = "km"; }
    })).toEqual([]);
  });
});

describe("preferences (SDK 1.3.0: gates, unique keys, no dependsOn loop)", () => {
  const pcodes13 = (edit: (m: any) => void) => codes(validateManifest(tier1(edit), SDK_VERSION)); // eslint-disable-line @typescript-eslint/no-explicit-any
  it("accepts a metric, a widget and a card gate, several per preference", () => {
    expect(pcodes13((m) => { m.preferences[0].gates = [{ metric: "steps" }, { card: "steps" }, { widget: "summary" }]; })).toEqual([]);
  });
  it.each([
    ["a metric outside the declared scope", [{ metric: "sleep" }]],
    ["a metric that is not in the catalogue", [{ metric: "mood" }]],
    ["an undeclared widget", [{ widget: "map" }]],
    ["an undeclared card", [{ card: "sleep" }]],
  ])("preference-gate-unknown: %s", (_name, gates) => {
    expect(pcodes13((m) => { m.preferences[0].gates = gates; })).toContain("preference-gate-unknown");
  });
  it("a metric gate needs health.hourly declared", () => {
    expect(codes(validateManifest({ ...clone(), preferences: [{ key: "a", type: "boolean", default: true, labelKey: "x", gates: [{ metric: "steps" }] }] }, SDK_VERSION)))
      .toEqual(expect.arrayContaining(["preference-gate-unknown"]));
  });
  it.each([
    ["an empty list", []],
    ["not a list", { metric: "steps" }],
    ["two targets in one gate", [{ metric: "steps", widget: "summary" }]],
    ["an unknown target kind", [{ capability: "health.hourly" }]],
    ["an empty target", [{ card: "" }]],
    ["the same target twice", [{ metric: "steps" }, { metric: "steps" }]],
  ])("preference-gate-invalid: %s", (_name, gates) => {
    expect(pcodes13((m) => { m.preferences[0].gates = gates; })).toContain("preference-gate-invalid");
  });
  it("refuses a repeated key and a dependsOn loop", () => {
    expect(pcodes13((m) => { m.preferences[1].key = "steps"; })).toContain("manifest-malformed");
    expect(pcodes13((m) => { m.preferences[3].dependsOn = "summaryCount"; })).toContain("manifest-malformed");
    const loop = validateManifest(tier1((m) => { m.preferences[3].dependsOn = "summaryCount"; }), SDK_VERSION);
    expect(loop.filter((f) => /loops back/.test(f.message)).map((f) => f.path).sort()).toEqual(["preferences[3]", "preferences[4]"]);
    expect(pcodes13((m) => { m.preferences[0].dependsOn = "steps"; })).toEqual(["manifest-malformed"]);
  });
  it("a preference without gates is plain and needs no 1.3.0 engine", () => {
    expect(codes(validateManifest({ ...clone(), preferences: [{ key: "a", type: "boolean", default: true, labelKey: "x" }] }, SDK_VERSION))).toEqual([]);
  });
  it("gates need engine.sdk 1.3.0 or later", () => {
    expect(pcodes13((m) => { m.engine.sdk = "^1.0.0"; for (const c of m.timesliceMetrics) { delete c.detail; delete c.precision; c.unit = "km"; } })).toEqual(["engine-too-old"]);
  });
});

describe("the checker's copies of the SDK 1.3.0 rules agree with the SDK and the schema", () => {
  const schema = json(join(SDK_DIR, "manifest.schema.json"));
  const card = schema.$defs.timesliceMetric;
  it("legality, units, pairs, key pattern, limits and the press limits", () => {
    expect(METRIC_LEGALITY).toEqual(sdk.METRIC_LEGALITY);
    expect(METRIC_UNITS).toEqual([...sdk.METRIC_UNITS]);
    expect(UNIT_PAIRS).toEqual(sdk.UNIT_PAIRS);
    expect(METRIC_KEY.source).toBe(sdk.METRIC_KEY.source);
    expect(METRIC_LIMITS).toEqual({ label: sdk.METRIC_LABEL_MAX, description: sdk.METRIC_DESCRIPTION_MAX, decimals: sdk.METRIC_MAX_DECIMALS });
    expect(PRESS_LIMITS).toEqual({ depth: sdk.PRESS_PARAMS_MAX_DEPTH, chars: sdk.PRESS_PARAMS_MAX_CHARS });
    expect(sdkSatisfies(`^${TIER1_PREFS_SDK}`, SDK_VERSION)).toBe(true);
  });
  it("the schema's card definition lists the same kinds, aggregates, renderers, units, roundings and fields", () => {
    expect(card.properties.kind.enum).toEqual(Object.keys(METRIC_LEGALITY));
    expect([...card.properties.aggregate.enum].sort()).toEqual([...new Set(Object.values(METRIC_LEGALITY).flatMap((l) => l.aggregates))].sort());
    expect([...card.properties.renderer.enum].sort()).toEqual([...new Set(Object.values(METRIC_LEGALITY).flatMap((l) => l.renderers))].sort());
    expect(schema.$defs.metricUnit.enum).toEqual(METRIC_UNITS);
    expect(card.properties.precision.properties.rounding.enum).toEqual([...sdk.METRIC_ROUNDINGS]);
    expect(card.properties.key.pattern).toBe(METRIC_KEY.source);
    expect(card.properties.label.maxLength).toBe(METRIC_LIMITS.label);
    expect(Object.keys(card.properties).sort()).toEqual(Object.keys(TIER1.timesliceMetrics.reduce((a: object, c: object) => ({ ...a, ...c }), { goodDirection: 0, precision: 0, detail: 0, unit: 0 })).sort());
    // The schema's metric list is the checker's catalogue: all of it is accepted, nothing else is.
    const scoped = (metrics: string[]) => codes(validateManifest(tier1((m) => { cap(m, "health.hourly").scope.metrics = metrics; }), SDK_VERSION));
    expect(scoped(schema.$defs.healthMetric.enum)).toEqual([]);
    expect(scoped([...schema.$defs.healthMetric.enum, "mood"])).toEqual(["scope-invalid"]);
  });
});

describe("SDK 1.5.0: author.email, reference, no self-certification, links.open", () => {
  const LINKS = json(join(FIXTURES, "links-peek", "manifest.json"));
  /** The links-peek fixture manifest (SDK 1.5.0), changed by `edit`. */
  const links = (edit: (m: any) => void = () => {}) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const m = JSON.parse(JSON.stringify(LINKS));
    edit(m);
    return m;
  };
  const lcodes = (m: unknown) => codes(validateManifest(m, SDK_VERSION));

  it("accepts the fixture, and every field is optional", () => {
    expect(lcodes(links())).toEqual([]);
    expect(lcodes(links((m) => { delete m.author.email; delete m.reference; }))).toEqual([]);
  });

  describe("author.email: one plain address", () => {
    const good = ["dev@example.com", "bruno.adam+ext@cadence.day", "a_b-c@sub.Example.org", "x@a.io"];
    const bad = [
      "", "dev", "@example.com", "dev@", "dev@@example.com", "a@b@example.com", "Dev <dev@example.com>", "mailto:dev@example.com",
      "dev@example", "dev@localhost", "dev@192.168.0.1", "dev@[127.0.0.1]", "dev @example.com", "dev@exa mple.com", "\"dev\"@example.com",
      "dev..x@example.com", ".dev@example.com", "dev.@example.com", "dev@-example.com", "dev@example.com\n", `${"a".repeat(65)}@example.com`,
      `a@${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(63)}.${"e".repeat(60)}.com`, 42, null, ["dev@example.com"],
    ];
    it.each(good)("accepts %j", (email) => {
      expect(lcodes(links((m) => { m.author.email = email; }))).toEqual([]);
    });
    it.each(bad)("refuses %j", (email) => {
      expect(lcodes(links((m) => { m.author.email = email; }))).toEqual(["author-email-invalid"]);
    });
  });

  describe("reference: one https:// URL, a link only", () => {
    const good = ["https://developers.strava.com", "https://developers.strava.com/", "https://developers.strava.com/docs/reference/#api-Activities", "https://example.com/a?b=c"];
    const bad: [unknown, string][] = [
      ["http://developers.strava.com", "https:"],
      ["HTTPS://developers.strava.com", "https:"],
      ["ftp://developers.strava.com", "https:"],
      ["javascript:alert(1)", "https:"],
      ["data:text/html,hi", "https:"],
      ["developers.strava.com", "absolute"],
      ["//developers.strava.com", "absolute"],
      ["Strava docs", "whitespace"],
      ["https://me@developers.strava.com", "credentials"],
      ["https://me:pw@developers.strava.com/docs", "credentials"],
      ["https://developers.strava.com:8443/", "port"],
      ["https://localhost/docs", "fully qualified"],
      ["https://10.0.0.1/docs", "IP address"],
      ["https://Developers.Strava.com", "lower case"],
      ["https:developers.strava.com", "absolute"],
      ["https://", "non-empty"],
      ["https://developers.strava.com/ docs", "whitespace"],
      [`https://example.com/${"a".repeat(2048)}`, "2048"],
      ["", "non-empty"],
      [42, "non-empty"],
    ];
    it.each(good)("accepts %j", (url) => {
      expect(lcodes(links((m) => { m.reference = url; }))).toEqual([]);
    });
    it.each(bad)("refuses %j (%s)", (url, why) => {
      const f = validateManifest(links((m) => { m.reference = url; }), SDK_VERSION);
      expect(codes(f)).toEqual(["reference-invalid"]);
      expect(f[0]!.message).toContain(why);
    });
    it("grants no network.fetch host and no links.open host", () => {
      const m = links((x) => { x.reference = "https://developers.example.com/docs"; });
      expect(m.capabilities.some((c: { id: string }) => c.id === "network.fetch")).toBe(false);
      expect(cap(m, "links.open").scope.hosts.map((h: { host: string }) => h.host)).toEqual(["www.example.com"]);
    });
  });

  describe("a manifest can't certify itself", () => {
    it.each(CERTIFICATION_KEYS)("refuses %s at the top level, in author, and nested in a capability", (k) => {
      expect(lcodes(links((m) => { m[k] = true; }))).toEqual(["manifest-unknown-key", "manifest-certification"]);
      expect(lcodes(links((m) => { m.author[k] = "Cadence"; }))).toEqual(["manifest-unknown-key", "manifest-certification"]);
      const nested = validateManifest(links((m) => { m.data.items = [{ ...m.data.items[0], key: "x", plain: "x", fields: [], store: "device-memory", sync: "device-only", appPrivacy: [], [k]: true }]; }), SDK_VERSION);
      expect(nested.filter((f) => f.code === "manifest-certification").map((f) => f.path)).toEqual([`data.items[0].${k}`]);
    });
    it("leaves the extension's own locale keys alone", () => {
      expect(lcodes(links((m) => { m.locales.en.verified = "Verified"; m.locales.en.certified = "Certified"; }))).toEqual([]);
    });
    it("the JSON Schema has no certification field and refuses extra keys at the top and in author", () => {
      const schema = json(join(SDK_DIR, "manifest.schema.json"));
      expect(schema.additionalProperties).toBe(false);
      expect(schema.properties.author.additionalProperties).toBe(false);
      for (const k of CERTIFICATION_KEYS) {
        expect(schema.properties).not.toHaveProperty(k);
        expect(schema.properties.author.properties).not.toHaveProperty(k);
      }
      expect(Object.keys(schema.properties.author.properties).sort()).toEqual(["email", "kind", "name", "url"]);
      expect(schema.properties.reference.pattern.startsWith("^https://")).toBe(true);
    });
  });

  describe("links.open scope", () => {
    const withHosts = (hosts: unknown) => links((m) => { cap(m, "links.open").scope = { hosts }; });
    it("accepts exact hosts with clean prefixes", () => {
      expect(lcodes(withHosts([{ host: "www.example.com", pathPrefix: "/" }, { host: "linear.app", pathPrefix: "/issue" }]))).toEqual([]);
    });
    it.each([
      [{ host: "*.example.com", pathPrefix: "/" }, "host-invalid"],
      [{ host: "https://www.example.com", pathPrefix: "/" }, "host-invalid"],
      [{ host: "www.example.com:443", pathPrefix: "/" }, "host-invalid"],
      [{ host: "WWW.example.com", pathPrefix: "/" }, "host-invalid"],
      [{ host: "10.0.0.1", pathPrefix: "/" }, "host-invalid"],
      [{ host: "localhost", pathPrefix: "/" }, "host-invalid"],
      [{ host: "www.example.com", pathPrefix: "activities/" }, "scope-invalid"],
      [{ host: "www.example.com", pathPrefix: "/a/../b/" }, "scope-invalid"],
      [{ host: "www.example.com", pathPrefix: "/a?b" }, "scope-invalid"],
      [{ host: "www.example.com", pathPrefix: "/a#b" }, "scope-invalid"],
      [{ host: "www.example.com" }, "scope-invalid"],
      [{ host: "www.example.com", pathPrefix: "/", methods: ["GET"] }, "scope-invalid"],
      ["www.example.com", "scope-invalid"],
    ])("refuses %j", (h, code) => {
      expect(lcodes(withHosts([h]))).toEqual([code]);
    });
    it("refuses an empty list, a missing list, an extra scope key and a repeated grant", () => {
      expect(lcodes(withHosts([]))).toEqual(["scope-invalid"]);
      expect(lcodes(links((m) => { cap(m, "links.open").scope = {}; }))).toEqual(["scope-invalid"]);
      expect(lcodes(links((m) => { cap(m, "links.open").scope.query = true; }))).toEqual(["scope-invalid"]);
      const g = { host: "www.example.com", pathPrefix: "/a/" };
      expect(lcodes(withHosts([g, g]))).toEqual(["scope-invalid"]);
    });
    it.each(["health.hourly", "location.segments", "calendar.events"])("refuses links.open beside %s", (id) => {
      const scopes: Record<string, object> = {
        "health.hourly": { metrics: ["steps"], window: { kind: "fragment" } },
        "location.segments": { precision: "place", window: { kind: "fragment" } },
        "calendar.events": { fields: ["time"], window: { kind: "fragment" } },
      };
      expect(lcodes(links((m) => { m.capabilities.push({ id, scope: scopes[id], reason: "x" }); }))).toEqual(["links-with-sensor-data"]);
    });
    it("is allowed beside the provider capabilities (the Strava case)", () => {
      const m = provider((x) => {
        x.engine.sdk = "^1.6.0";
        x.capabilities.push({ id: "links.open", scope: { hosts: [{ host: "www.strava.com", pathPrefix: "/activities/" }] }, reason: "Opens an activity on Strava when you tap View on Strava." });
      });
      expect(pcodes(m)).toEqual([]);
    });
  });

  describe("engine floor", () => {
    it.each([
      ["author.email", (m: any) => { delete m.reference; m.capabilities = m.capabilities.filter((c: { id: string }) => c.id !== "links.open"); }], // eslint-disable-line @typescript-eslint/no-explicit-any
      ["reference", (m: any) => { delete m.author.email; m.capabilities = m.capabilities.filter((c: { id: string }) => c.id !== "links.open"); }], // eslint-disable-line @typescript-eslint/no-explicit-any
      ["links.open", (m: any) => { delete m.author.email; delete m.reference; }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ])("%s needs engine.sdk ^1.5.0", (_what, keep) => {
      expect(lcodes(links((m) => { keep(m); m.engine.sdk = "^1.4.0"; }))).toEqual(["engine-too-old"]);
      expect(lcodes(links((m) => { keep(m); m.engine.sdk = "^1.5.0"; }))).toEqual([]);
    });
    it("a manifest with none of them keeps its floor", () => {
      expect(lcodes(links((m) => { delete m.author.email; delete m.reference; m.capabilities = m.capabilities.filter((c: { id: string }) => c.id !== "links.open"); m.engine.sdk = "^1.0.0"; }))).toEqual([]);
    });
    it("names the 1.5.0 floor", () => {
      expect(AUTHOR_REFERENCE_SDK).toBe("1.5.0");
      expect(sdkSatisfies(`^${AUTHOR_REFERENCE_SDK}`, SDK_VERSION)).toBe(true);
    });
  });

  describe("capability diff", () => {
    const what = (a: unknown, b: unknown) => capabilityWidenings(a, b).map((w) => `${w.capability}:${w.what}`);
    const L = (...hosts: object[]) => ({ capabilities: [{ id: "links.open", scope: { hosts } }] });
    const A = { host: "www.strava.com", pathPrefix: "/activities/" };
    it("adding links.open is a new capability", () => {
      expect(what({ capabilities: [] }, L(A))).toEqual(["links.open:new-capability"]);
    });
    it("a new host or a wider prefix widens", () => {
      expect(what(L(A), L(A, { host: "linear.app", pathPrefix: "/" }))).toEqual(["links.open:hosts"]);
      expect(what(L(A), L({ ...A, pathPrefix: "/" }))).toEqual(["links.open:pathPrefix"]);
      expect(what(L(A), L({ ...A, pathPrefix: "/athletes/" }))).toEqual(["links.open:pathPrefix"]);
      expect(what(L(A), L({ ...A, pathPrefix: "/activitiesX/" }))).toEqual(["links.open:pathPrefix"]);
    });
    it("the same grant, a narrower prefix or fewer hosts narrow", () => {
      expect(what(L(A), L(A))).toEqual([]);
      expect(what(L(A), L({ ...A, pathPrefix: "/activities/123" }))).toEqual([]);
      expect(what(L(A, { host: "linear.app", pathPrefix: "/" }), L(A))).toEqual([]);
    });
  });

  describe("the checker's copies agree with the SDK", () => {
    const inputs: unknown[] = [
      "dev@example.com", "Dev <dev@example.com>", "dev@example", "dev@10.0.0.1", "bruno@cadence.day", "a..b@example.com", "", 1, null,
      "https://developers.strava.com", "http://developers.strava.com", "https://me@example.com", "https://example.com:1/", "example.com",
      "https://EXAMPLE.com", "https://example.com/a b", "javascript:x", `https://example.com/${"a".repeat(2100)}`,
    ];
    it.each(inputs)("%j", (v) => {
      expect(isPlainEmail(v)).toBe(sdk.isPlainEmail(v));
      expect(referenceProblem(v)).toBe(sdk.referenceProblem(v));
    });
  });
});
