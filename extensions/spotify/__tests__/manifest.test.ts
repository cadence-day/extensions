import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { capabilityWidenings, checkPackageJson, scanSources, validateManifest } from "@cadence-day/extensions-check";
import { OAUTH_PROVIDERS, SDK_VERSION } from "@cadence-day/extensions-sdk";
import spotify, { RECENTLY_PLAYED_PATH, SPOTIFY_HOST, TRACK_LINKS } from "../src/index";
import en from "../locales/en.json";
import manifest from "../manifest.json";
import pkg from "../package.json";

const root = join(import.meta.dirname, "..");
const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
const cap = (id: string) => manifest.capabilities.find((c) => c.id === id);

describe("spotify manifest and package", () => {
  it("passes cadence-ext-check against the SDK's provider registry: manifest, source scan and dependencies", () => {
    expect(validateManifest(manifest, SDK_VERSION, { providers: OAUTH_PROVIDERS })).toEqual([]);
    const sources = walk(join(root, "src")).map((f) => ({ path: relative(root, f), text: readFileSync(f, "utf8") }));
    expect(sources.length).toBeGreaterThan(0);
    expect(scanSources(sources)).toEqual([]);
    expect(checkPackageJson(pkg)).toEqual([]);
  });

  it("asks for the narrowest grants that work: one scope, one GET, track links only", () => {
    expect(manifest.capabilities.map((c) => c.id)).toEqual(["auth.oauth", "network.fetch", "links.open"]);
    expect(cap("auth.oauth")!.scope).toEqual({ provider: "spotify", scopes: ["user-read-recently-played"], pkce: "S256", flow: "direct" });
    expect(cap("network.fetch")!.scope).toEqual({
      hosts: [{ host: SPOTIFY_HOST, pathPrefix: RECENTLY_PLAYED_PATH, methods: ["GET"] }],
      maxResponseKb: 512,
      perHour: 60,
    });
    expect(cap("links.open")!.scope).toEqual({ hosts: TRACK_LINKS });
    for (const c of manifest.capabilities) {
      expect(c.reason.length).toBeLessThanOrEqual(120);
      expect(c).not.toHaveProperty("optional");
    }
    expect(capabilityWidenings(null, manifest)).toEqual([{ capability: "*", what: "new-extension", from: null, to: "spotify" }]);
  });

  it("declares the token and the client id in the Keychain, no secret, and tracks that are never stored", () => {
    expect(manifest.data.items.map((i) => i.key)).toEqual(["oauth.token", "oauth.client", "spotify.tracks"]);
    expect(manifest.data.items[1]!.fields).toEqual(["client_id"]);
    for (const item of manifest.data.items.slice(0, 2)) expect(item).toMatchObject({ store: "device-keychain", encrypted: "keychain", sync: "device-only", backup: "excluded", retention: { kind: "until-deleted" }, deletable: true, exportable: false, appPrivacy: [] });
    expect(manifest.data.items[2]).toMatchObject({ store: "device-memory", sync: "device-only", retention: { kind: "not-stored" }, appPrivacy: [] });
    expect(JSON.stringify(manifest)).not.toContain("client_secret");
    expect(cap("storage.kv")).toBeUndefined();
  });

  it("is iOS only, behind its own flag, with a flow widget and a detail sheet the code defines", () => {
    expect(manifest.id).toBe("spotify");
    expect(manifest.engine.sdk).toBe("^1.6.0");
    expect(manifest.platforms).toEqual(["ios"]);
    expect(manifest.flag).toBe("spotify");
    expect(spotify.widgets.map((w) => w.key)).toEqual(["tracks"]);
    expect(manifest.detailSheet).toEqual({ key: "tracks" });
    expect(spotify.detailSheet?.key).toBe("tracks");
  });

  it("attributes in text, with no image", () => {
    expect(en.attribution).toBe("Spotify");
    expect(en["track.open"]).toBe("Open in Spotify");
    expect(manifest.icon).toBe("music");
  });

  it("carries locales/en.json as locales.en, and the package version as its own", () => {
    expect(manifest.locales.en).toEqual(en);
    expect(manifest.version).toBe(pkg.version);
    expect(pkg.name).toBe(`@cadence-day/ext-${manifest.id}`);
    expect(pkg.publishConfig).toEqual({ access: "public", provenance: true });
  });
});
