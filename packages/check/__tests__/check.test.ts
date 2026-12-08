import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { CAPABILITY_MAX_DAYS, OAUTH_PROVIDERS, SDK_VERSION } from "@cadence-day/extensions-sdk";
import {
  capabilityWidenings, checkPackage, checkPackageJson, scanSources, sdkSatisfies, validateManifest, windowWidens, CAPABILITY_IDS,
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
    ["oauth-flow-mismatch", "direct flow for a broker provider", () => provider((m) => { cap(m, "auth.oauth").scope.flow = "direct"; })],
    ["fetch-needs-oauth", "network.fetch without auth.oauth (rule 1)", () => provider((m) => { m.capabilities = m.capabilities.filter((c: { id: string }) => c.id !== "auth.oauth"); m.widgets[0].requires = ["network.fetch"]; })],
    ["fetch-outside-registry", "a host outside the provider's registry entry (rule 2)", () => provider((m) => { cap(m, "network.fetch").scope.hosts[0].host = "api.example.com"; })],
    ["fetch-with-sensor-data", "network.fetch beside calendar.events (rule 3)", () => provider((m) => { m.capabilities.push({ id: "calendar.events", scope: { fields: ["time"], window: { kind: "fragment" } }, reason: "x" }); })],
    ["provider-platform", "a provider extension on web (rule 5)", () => provider((m) => { m.platforms = ["ios", "web"]; })],
    ["oauth-token-undeclared", "no Keychain token item", () => provider((m) => { m.data.items = m.data.items.slice(1); })],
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
    const emitted = new Set([...src.matchAll(/"((?:manifest|engine|capability|scope|widget|data|import|dynamic|network|banned|runtime|host|provider|oauth|fetch)-[a-z-]+)"/g)].map((m) => m[1]));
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
});

describe("provider extensions (SDK 1.2.0, PRD §11.1 rules 1 to 6)", () => {
  it("the fixture passes, and fails closed (provider-unknown) when no registry is given", () => {
    expect(pcodes(provider())).toEqual([]);
    expect(codes(validateManifest(provider(), SDK_VERSION))).toEqual(["provider-unknown"]);
  });

  it("an app registry can be passed instead of the SDK's", () => {
    const linear = { linear: { flow: "direct" as const, scopes: ["read"], hosts: [{ host: "api.linear.app", pathPrefix: "/graphql", methods: ["POST" as const], graphql: "query-only" as const }] } };
    const m = provider((x) => {
      cap(x, "auth.oauth").scope = { provider: "linear", scopes: ["read"], pkce: "S256", flow: "direct" };
      cap(x, "network.fetch").scope.hosts = [{ host: "api.linear.app", pathPrefix: "/graphql", methods: ["POST"], graphql: "query-only" }];
    });
    expect(codes(validateManifest(m, SDK_VERSION, { providers: linear }))).toEqual([]);
    expect(pcodes(m)).toEqual(["provider-unknown"]);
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
        cap(x, "auth.oauth").scope.provider = "linear";
        cap(x, "auth.oauth").scope.scopes = ["read"];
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
    ["pkce other than S256", (m: any) => { cap(m, "auth.oauth").scope.pkce = "plain"; }, "auth.oauth: pkce must be \"S256\""], // eslint-disable-line @typescript-eslint/no-explicit-any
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
