import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { capabilityWidenings, checkPackageJson, scanSources, validateManifest } from "@cadence-day/extensions-check";
import { OAUTH_PROVIDERS, SDK_VERSION, isGraphqlQueryOnly } from "@cadence-day/extensions-sdk";
import linear, { TASKS_QUERY } from "../src/index";
import en from "../locales/en.json";
import manifest from "../manifest.json";
import pkg from "../package.json";

const root = join(import.meta.dirname, "..");
const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
const cap = (id: string) => manifest.capabilities.find((c) => c.id === id);

describe("linear manifest and package", () => {
  it("passes cadence-ext-check against the SDK's provider registry: manifest, source scan and dependencies", () => {
    expect(validateManifest(manifest, SDK_VERSION, { providers: OAUTH_PROVIDERS })).toEqual([]);
    const sources = walk(join(root, "src")).map((f) => ({ path: relative(root, f), text: readFileSync(f, "utf8") }));
    expect(sources.length).toBeGreaterThan(0);
    expect(scanSources(sources)).toEqual([]);
    expect(checkPackageJson(pkg)).toEqual([]);
  });

  it("fails closed without Linear in the registry", () => {
    expect(validateManifest(manifest, SDK_VERSION, { providers: { strava: OAUTH_PROVIDERS.strava! } }).map((f) => f.code)).toContain("provider-unknown");
  });

  it("names the owner's developer, email and reference, and certifies nothing itself", () => {
    expect(manifest.id).toBe("linear");
    expect(manifest.name).toBe("Linear");
    expect(manifest.author).toEqual({ name: "Bruno Adam", email: "bruno@cadence.day", kind: "community" });
    expect(manifest.reference).toBe("https://linear.app/developers");
    expect(JSON.stringify({ ...manifest, locales: undefined })).not.toMatch(/"(certified|certifiedBy|verified)"/);
    expect(manifest.engine.sdk).toBe("^1.5.0");
    expect(manifest.platforms).toEqual(["ios"]);
    expect(manifest.flag).toBe("extensions");
  });

  it("asks for the narrowest grants that work: read by the broker, a query-only POST to /graphql, links on linear.app", () => {
    expect(manifest.capabilities.map((c) => c.id)).toEqual(["auth.oauth", "network.fetch", "links.open"]);
    expect(cap("auth.oauth")!.scope).toEqual({ provider: "linear", scopes: ["read"], pkce: "S256", flow: "broker" });
    expect(cap("network.fetch")!.scope).toEqual({
      hosts: [{ host: "api.linear.app", pathPrefix: "/graphql", methods: ["POST"], graphql: "query-only" }],
      maxResponseKb: 64,
      perHour: 60,
    });
    expect(cap("links.open")!.scope).toEqual({ hosts: [{ host: "linear.app", pathPrefix: "/" }] });
    for (const c of manifest.capabilities) {
      expect(c.reason.length).toBeLessThanOrEqual(120);
      expect(c).not.toHaveProperty("optional");
    }
    // The fragment is in the widget's context: no timeslice.context, no storage.kv.
    expect(cap("timeslice.context")).toBeUndefined();
    expect(cap("storage.kv")).toBeUndefined();
  });

  it("is a new extension for the bump workflow (a widening the owner reviews), and narrower than the registry", () => {
    expect(capabilityWidenings(null, manifest)).toEqual([{ capability: "*", what: "new-extension", from: null, to: "linear" }]);
    const registry = { capabilities: [
      { id: "auth.oauth", scope: { provider: "linear", scopes: [...OAUTH_PROVIDERS.linear!.scopes], pkce: "S256", flow: "broker" } },
      { id: "network.fetch", scope: { hosts: OAUTH_PROVIDERS.linear!.hosts, maxResponseKb: 512, perHour: 120 } },
      { id: "links.open", scope: { hosts: [{ host: "linear.app", pathPrefix: "/" }] } },
    ] };
    expect(capabilityWidenings(registry, manifest)).toEqual([]);
  });

  it("declares a query-only document asking for five issue fields and nothing else", () => {
    expect(isGraphqlQueryOnly(TASKS_QUERY)).toBe(true);
    const fields = /nodes\s*\{([^}]*)\}/.exec(TASKS_QUERY)![1]!.trim().split(/\s+/);
    expect(fields).toEqual(["identifier", "title", "url", "startedAt", "completedAt"]);
    expect(TASKS_QUERY).not.toMatch(/mutation|subscription|description|assignee|email/);
  });

  it("declares the Keychain token and live, never-stored issues", () => {
    expect(manifest.data.items.map((i) => i.key)).toEqual(["oauth.token", "linear.issues"]);
    expect(manifest.data.items[0]).toMatchObject({ store: "device-keychain", encrypted: "keychain", sync: "device-only", backup: "excluded", retention: { kind: "until-deleted" }, deletable: true, exportable: false, appPrivacy: [] });
    expect(manifest.data.items[1]).toMatchObject({ store: "device-memory", sync: "device-only", retention: { kind: "not-stored" }, appPrivacy: [] });
    // cadence-app#3030: the summary also reads points, project and team names, still never stored.
    expect(manifest.data.items[1]!.fields).toEqual(["identifier", "title", "url", "startedAt", "completedAt", "estimate", "project", "team"]);
  });

  it("declares two flow widgets and no detail sheet, and the code defines exactly that", () => {
    expect(manifest.widgets).toEqual([
      { key: "tasks", titleKey: "widget.tasks.title", descriptionKey: "widget.tasks.description", sizes: ["flow"], defaultSize: "flow", requires: ["auth.oauth", "network.fetch"] },
      { key: "summary", titleKey: "widget.summary.title", descriptionKey: "widget.summary.description", sizes: ["flow"], defaultSize: "flow", requires: ["auth.oauth", "network.fetch"] },
    ]);
    expect(linear.widgets.map((w) => w.key)).toEqual(["tasks", "summary"]);
    expect(manifest).not.toHaveProperty("detailSheet");
    expect(linear.detailSheet).toBeUndefined();
  });

  it("writes Linear as one word with a capital L, uses no Linear logo, and says fragment", () => {
    expect(manifest.icon).toBe("list-checks");
    const strings = [...Object.values(en), manifest.summary, ...manifest.capabilities.map((c) => c.reason)];
    for (const s of strings) {
      expect(s).not.toMatch(/timeslice|\bhour\b/i);
      expect(s).not.toMatch(/\blinear app\b|\bLINEAR\b|(?<![./])\blinear\b(?!\.app)/);
    }
  });

  it("carries locales/en.json as locales.en, and the package version as its own", () => {
    expect(manifest.locales.en).toEqual(en);
    expect(manifest.version).toBe(pkg.version);
    expect(pkg.name).toBe(`@cadence-day/ext-${manifest.id}`);
    expect(pkg.publishConfig).toEqual({ access: "public", provenance: true });
    expect(pkg.scripts.test).toContain("TZ=America/New_York");
  });
});
