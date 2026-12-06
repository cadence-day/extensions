import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { CAPABILITY_MAX_DAYS, SDK_VERSION } from "@cadence-day/extensions-sdk";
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
  return { manifest: json(join(own, "manifest.json")), sources, packageJson: existsSync(pkg) ? json(pkg) : undefined, sdkVersion: SDK_VERSION };
}

describe("fixture extensions (ported from the app gate test)", () => {
  it("a well-formed extension passes the validator and the source scan", () => {
    expect(checkPackage(loadPackage(GOOD))).toEqual([]);
  });
  it("a well-formed SDK 1.1.0 extension (presses, detailWindow, swatch, t, a second locale) passes", () => {
    expect(checkPackage(loadPackage(join(FIXTURES, "day-agenda")))).toEqual([]);
  });
  const bad = readdirSync(FIXTURES).filter((n) => n.startsWith("bad-"));
  it("has a bad fixture for each refusal the PRD names", () => {
    expect(bad.length).toBeGreaterThanOrEqual(5);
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
  ];
  it.each(manifestCases)("%s: %s", (code, _name, make) => {
    expect(codes(validateManifest(make(), SDK_VERSION))).toContain(code);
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
    const emitted = new Set([...src.matchAll(/"((?:manifest|engine|capability|scope|widget|data|import|dynamic|network|banned|runtime)-[a-z-]+)"/g)].map((m) => m[1]));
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
