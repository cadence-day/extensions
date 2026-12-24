import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { capabilityWidenings, checkPackageJson, scanSources, validateManifest } from "@cadence-day/extensions-check";
import { OAUTH_PROVIDERS, SDK_VERSION } from "@cadence-day/extensions-sdk";
import github from "../src/index";
import en from "../locales/en.json";
import manifest from "../manifest.json";
import pkg from "../package.json";

const root = join(import.meta.dirname, "..");
const cap = (id: string) => manifest.capabilities.find((c) => c.id === id)!;

describe("github manifest and package", () => {
  it("passes cadence-ext-check: manifest, source scan and dependencies", () => {
    expect(validateManifest(manifest, SDK_VERSION, { providers: OAUTH_PROVIDERS })).toEqual([]);
    const sources = readdirSync(join(root, "src")).map((f) => join(root, "src", f)).map((f) => ({ path: relative(root, f), text: readFileSync(f, "utf8") }));
    expect(sources.length).toBeGreaterThan(5);
    expect(scanSources(sources)).toEqual([]);
    expect(checkPackageJson(pkg)).toEqual([]);
  });

  it("names its developer, email and reference, and certifies nothing itself", () => {
    expect(manifest).toMatchObject({
      id: "github", name: "GitHub", author: { name: "Bruno Adam", email: "bruno@cadence.day", kind: "community" },
      reference: "https://docs.github.com/en/graphql", engine: { sdk: "^1.6.0" }, platforms: ["ios"], flag: "extensions",
    });
    expect(JSON.stringify({ ...manifest, locales: undefined })).not.toMatch(/"(certified|certifiedBy|verified)"/);
  });

  it("asks for the narrowest grants that work: no scopes, a query-only POST to /graphql, links on github.com", () => {
    expect(manifest.capabilities.map((c) => c.id)).toEqual(["auth.oauth", "network.fetch", "links.open"]);
    expect(cap("auth.oauth").scope).toEqual({ provider: "github", scopes: [], pkce: "S256", flow: "broker" });
    expect(cap("network.fetch").scope).toEqual({ hosts: OAUTH_PROVIDERS.github!.hosts, maxResponseKb: 512, perHour: 120 });
    expect(OAUTH_PROVIDERS.github!.hosts).toEqual([{ host: "api.github.com", pathPrefix: "/graphql", methods: ["POST"], graphql: "query-only" }]);
    expect(cap("links.open").scope).toEqual({ hosts: [{ host: "github.com", pathPrefix: "/" }] });
    for (const c of manifest.capabilities) expect(c.reason.length).toBeLessThanOrEqual(120);
    expect(capabilityWidenings(null, manifest)).toEqual([{ capability: "*", what: "new-extension", from: null, to: "github" }]);
  });

  it("says plainly that it never asks for code, in the consent text and in the sheet", () => {
    expect(cap("network.fetch").reason).toBe("Asks GitHub for commit titles, times and counts, and your pull requests. It never asks for code.");
    expect(en["detail.contents"]).toBe('GitHub calls this permission "Contents". It would allow reading code. Cadence only asks for commit titles, times and counts.');
    expect(readFileSync(join(root, "README.md"), "utf8").replace(/\s+/g, " ")).toContain(en["detail.contents"]);
  });

  it("stores the sign-in in the Keychain and nothing else", () => {
    expect(manifest.data.items.map((i) => [i.key, i.store, i.retention.kind])).toEqual([
      ["oauth.token", "device-keychain", "until-deleted"], ["github.work", "device-memory", "not-stored"],
    ]);
  });

  it("declares one widget, one sheet and Hide private names (off, gating nothing), and the code defines exactly that", () => {
    expect(manifest.preferences).toEqual([{ key: "hidePrivateNames", type: "boolean", default: false, labelKey: "pref.hidePrivateNames" }]);
    expect(manifest.widgets.map((w) => [w.key, w.sizes, w.hasDetail])).toEqual([["work", ["flow"], true]]);
    expect(github.widgets.map((w) => w.key)).toEqual(["work"]);
    expect([manifest.detailSheet.key, github.detailSheet?.key]).toEqual(["work", "work"]);
  });

  it("writes GitHub with a capital H, uses no GitHub logo, and says fragment", () => {
    expect(manifest.icon).toBe("git-pull-request");
    for (const s of [...Object.values(en), manifest.summary, ...manifest.capabilities.map((c) => c.reason)]) {
      expect(s).not.toMatch(/timeslice|\bhour\b|Github|\bgithub\b/);
    }
  });

  it("carries locales/en.json as locales.en, and the package version as its own", () => {
    expect(manifest.locales.en).toEqual(en);
    expect(manifest.version).toBe(pkg.version);
    expect(pkg.name).toBe(`@cadence-day/ext-${manifest.id}`);
    expect(pkg.publishConfig).toEqual({ access: "public", provenance: true });
  });
});
