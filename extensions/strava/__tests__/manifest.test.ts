import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { capabilityWidenings, checkPackageJson, scanSources, validateManifest } from "@cadence-day/extensions-check";
import { OAUTH_PROVIDERS, SDK_VERSION } from "@cadence-day/extensions-sdk";
import strava from "../src/index";
import en from "../locales/en.json";
import manifest from "../manifest.json";
import pkg from "../package.json";

const root = join(import.meta.dirname, "..");
const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
const cap = (id: string) => manifest.capabilities.find((c) => c.id === id);

describe("strava manifest and package", () => {
  it("passes cadence-ext-check against the SDK's provider registry: manifest, source scan and dependencies", () => {
    expect(validateManifest(manifest, SDK_VERSION, { providers: OAUTH_PROVIDERS })).toEqual([]);
    const sources = walk(join(root, "src")).map((f) => ({ path: relative(root, f), text: readFileSync(f, "utf8") }));
    expect(sources.length).toBeGreaterThan(0);
    expect(scanSources(sources)).toEqual([]);
    expect(checkPackageJson(pkg)).toEqual([]);
  });

  it("names the owner's developer, email and reference, and certifies nothing itself", () => {
    expect(manifest.id).toBe("strava");
    expect(manifest.name).toBe("Strava");
    expect(manifest.author).toEqual({ name: "Bruno Adam", email: "bruno@cadence.day", kind: "community" });
    expect(manifest.reference).toBe("https://developers.strava.com");
    expect(JSON.stringify({ ...manifest, locales: undefined })).not.toMatch(/"(certified|certifiedBy|verified)"/);
    expect(manifest.engine.sdk).toBe("^1.6.0");
    expect(manifest.platforms).toEqual(["ios"]);
    expect(manifest.flag).toBe("strava");
  });

  it("asks for the narrowest grants that work: activity:read with the user's own app, GET under /api/v3/, links under /activities/", () => {
    expect(manifest.capabilities.map((c) => c.id)).toEqual(["auth.oauth", "network.fetch", "links.open"]);
    expect(cap("auth.oauth")!.scope).toEqual({ provider: "strava", scopes: ["activity:read"], pkce: "none", flow: "direct" });
    expect(cap("network.fetch")!.scope).toEqual({
      hosts: [{ host: "www.strava.com", pathPrefix: "/api/v3/", methods: ["GET"] }],
      maxResponseKb: 256,
      perHour: 30,
    });
    expect(cap("links.open")!.scope).toEqual({ hosts: [{ host: "www.strava.com", pathPrefix: "/activities/" }] });
    for (const c of manifest.capabilities) {
      expect(c.reason.length).toBeLessThanOrEqual(120);
      expect(c).not.toHaveProperty("optional");
    }
    // The reference grants nothing: no capability names developers.strava.com.
    expect(JSON.stringify(manifest.capabilities)).not.toContain("developers.strava.com");
  });

  it("is a new extension for the bump workflow (a widening the owner reviews), and narrower than the registry", () => {
    expect(capabilityWidenings(null, manifest)).toEqual([{ capability: "*", what: "new-extension", from: null, to: "strava" }]);
    const registry = { capabilities: [
      { id: "auth.oauth", scope: { provider: "strava", scopes: [...OAUTH_PROVIDERS.strava!.scopes], pkce: OAUTH_PROVIDERS.strava!.pkce, flow: OAUTH_PROVIDERS.strava!.flow } },
      { id: "network.fetch", scope: { hosts: OAUTH_PROVIDERS.strava!.hosts, maxResponseKb: 512, perHour: 120 } },
      { id: "links.open", scope: { hosts: [{ host: "www.strava.com", pathPrefix: "/activities/" }] } },
    ] };
    expect(capabilityWidenings(registry, manifest)).toEqual([]);
  });

  it("declares the Keychain token, the user's client id and secret beside it, and live, never-stored activities: no storage.kv, so no cache", () => {
    expect(manifest.data.items.map((i) => i.key)).toEqual(["oauth.token", "oauth.client", "strava.activities"]);
    expect(manifest.data.items[1]!.fields).toEqual(["client_id", "client_secret"]);
    for (const item of manifest.data.items.slice(0, 2)) expect(item).toMatchObject({ store: "device-keychain", encrypted: "keychain", sync: "device-only", backup: "excluded", retention: { kind: "until-deleted" }, deletable: true, exportable: false, appPrivacy: [] });
    expect(manifest.data.items[2]).toMatchObject({ store: "device-memory", sync: "device-only", retention: { kind: "not-stored" }, appPrivacy: [] });
    expect(cap("storage.kv")).toBeUndefined();
  });

  it("changes the sign-in from 0.1.0: no more broker, no PKCE, and no wider data", () => {
    const old = structuredClone(manifest) as typeof manifest;
    Object.assign(old.capabilities[0]!.scope, { pkce: "S256", flow: "broker" });
    expect(capabilityWidenings(old, manifest)).toEqual([{ capability: "auth.oauth", what: "pkce", from: "S256", to: "none" }]);
  });

  it("declares one flow widget with a detail sheet, and the code defines both", () => {
    expect(manifest.widgets).toEqual([
      { key: "activities", titleKey: "widget.activities.title", descriptionKey: "widget.activities.description", sizes: ["flow"], defaultSize: "flow", requires: ["auth.oauth", "network.fetch"], hasDetail: true },
    ]);
    expect(strava.widgets.map((w) => w.key)).toEqual(["activities"]);
    expect(manifest.detailSheet).toEqual({ key: "activities" });
    expect(strava.detailSheet?.key).toBe("activities");
  });

  it("uses Strava's required wording (brand guidelines 3 and 4) and no Strava logo", () => {
    expect(en["activity.view"]).toBe("View on Strava");
    expect(en.attribution).toBe("Powered by Strava");
    expect(manifest.icon).toBe("bicycle");
    // The widget's own title does not use the Strava name; strings say "fragment", never "timeslice" or "hour".
    expect(en["widget.activities.title"]).toBe("Activities");
    for (const s of [...Object.values(en), manifest.summary, ...manifest.capabilities.map((c) => c.reason)]) expect(s).not.toMatch(/timeslice|\bhour\b/i);
  });

  it("carries locales/en.json as locales.en, and the package version as its own", () => {
    expect(manifest.locales.en).toEqual(en);
    expect(manifest.version).toBe(pkg.version);
    expect(pkg.name).toBe(`@cadence-day/ext-${manifest.id}`);
    expect(pkg.publishConfig).toEqual({ access: "public", provenance: true });
    expect(pkg.scripts.test).toContain("TZ=America/New_York");
  });
});
