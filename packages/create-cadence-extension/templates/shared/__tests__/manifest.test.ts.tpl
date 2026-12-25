import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { checkPackageJson, scanSources, validateManifest } from "@cadence-day/extensions-check";
import { OAUTH_PROVIDERS, SDK_VERSION } from "@cadence-day/extensions-sdk";
import extension from "../src/index";
import en from "../locales/en.json";
import manifest from "../manifest.json";
import pkg from "../package.json";

const root = join(import.meta.dirname, "..");
const walk = (dir/*TS*/: string/*/TS*/)/*TS*/: string[]/*/TS*/ =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));

describe("{{id}}: manifest and package", () => {
  it("passes the checker: manifest, source scan and dependencies", () => {
    expect(validateManifest(manifest, SDK_VERSION, { providers: OAUTH_PROVIDERS })).toEqual([]);
    const sources = walk(join(root, "src")).map((f) => ({ path: relative(root, f), text: readFileSync(f, "utf8") }));
    expect(sources.length).toBeGreaterThan(0);
    expect(scanSources(sources)).toEqual([]);
    expect(checkPackageJson(pkg)).toEqual([]);
  });

  it("keeps locales/en.json as locales.en, and the package version as the manifest's", () => {
    expect(manifest.locales.en).toEqual(en);
    expect(manifest.version).toBe(pkg.version);
  });

  it("defines in code what the manifest declares", () => {
    expect(extension.manifest.id).toBe("{{id}}");
    expect(extension.widgets.map((w) => w.key)).toEqual(extension.manifest.widgets.map((w) => w.key));
  });
});
