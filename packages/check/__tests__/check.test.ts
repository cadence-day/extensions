import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { SDK_VERSION } from "@cadence-day/extensions-sdk";
import { checkPackage, checkPackageJson, scanSources, sdkSatisfies, validateManifest, CAPABILITY_IDS } from "../src/index";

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
