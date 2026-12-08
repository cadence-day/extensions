import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { capabilityWidenings, checkPackageJson, scanSources, validateManifest } from "@cadence-day/extensions-check";
import { SDK_VERSION } from "@cadence-day/extensions-sdk";
import location from "../src/index";
import en from "../locales/en.json";
import manifest from "../manifest.json";
import pkg from "../package.json";

const root = join(import.meta.dirname, "..");
const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));

describe("location manifest and package", () => {
  it("passes cadence-ext-check: manifest, source scan and dependencies", () => {
    expect(validateManifest(manifest, SDK_VERSION)).toEqual([]);
    const sources = walk(join(root, "src")).map((f) => ({ path: relative(root, f), text: readFileSync(f, "utf8") }));
    expect(sources.length).toBeGreaterThan(0);
    expect(scanSources(sources)).toEqual([]);
    expect(checkPackageJson(pkg)).toEqual([]);
  });

  it("asks for location.segments with path, the fragment, a day detail window and four fields, behind the map flag, iOS only", () => {
    expect(manifest.capabilities).toEqual([
      {
        id: "location.segments",
        scope: {
          precision: "path", window: { kind: "fragment" }, detailWindow: { kind: "day" }, fields: ["radius", "distance", "activity", "segmentTimes"],
        },
        reason: expect.any(String),
      },
    ]);
    expect(manifest.capabilities[0]!.reason.length).toBeLessThanOrEqual(120);
    expect(manifest.flag).toBe("map");
    expect(manifest.platforms).toEqual(["ios"]);
    expect(manifest.engine.sdk).toBe("^1.4.0");
  });

  it("over the 1.3.0 manifest, widens only by the declared fields: a day window reaches no day lastDays 7 did not", () => {
    const before = { ...manifest, capabilities: [{ ...manifest.capabilities[0]!, scope: { precision: "path", window: { kind: "fragment" }, detailWindow: { kind: "lastDays", max: 7 } } }] };
    expect(capabilityWidenings(before, manifest).map((w) => `${w.capability}:${w.what}`)).toEqual(["location.segments:fields"]);
  });

  it("declares today's storage: device-only, outside backup, deletable; segments exportable, raw fixes not", () => {
    const common = { store: "device-sqlite", encrypted: "file-protection", sync: "device-only", backup: "excluded", retention: { kind: "until-deleted" }, deletable: true, appPrivacy: [] };
    expect(manifest.data.items).toEqual([
      expect.objectContaining({ key: "location.segments", ...common, exportable: true }),
      expect.objectContaining({ key: "location.fixes", ...common, exportable: false }),
    ]);
  });

  it("has one preference, 'Show the map on a fragment' (today's Settings row, key kept), on by default, gating the map widget", () => {
    expect(manifest.preferences).toEqual([
      { key: "showMap", type: "boolean", default: true, labelKey: "preference.showMap", gates: [{ widget: "map" }] },
    ]);
    expect(en["preference.showMap"]).toBe("Show the map on a fragment");
  });

  it("calls the logged unit a fragment everywhere the user reads it, as the preference does", () => {
    const strings = [...Object.values(en), manifest.summary, manifest.capabilities[0]!.reason, ...manifest.data.items.map((i) => i.plain)];
    for (const s of strings) expect(s).not.toMatch(/timeslice|hour/i);
    expect(Object.values(en).filter((s) => /fragment/.test(s))).toHaveLength(5);
  });

  it("declares one half-size map widget with a detail sheet, and the code defines both", () => {
    expect(manifest.widgets).toEqual([
      { key: "map", titleKey: "widget.map.title", descriptionKey: "widget.map.description", sizes: ["half"], defaultSize: "half", requires: ["location.segments"], hasDetail: true },
    ]);
    expect(location.widgets.map((w) => w.key)).toEqual(["map"]);
    expect(manifest.detailSheet).toEqual({ key: "journey" });
    expect(location.detailSheet?.key).toBe("journey");
    expect(manifest).not.toHaveProperty("timesliceMetrics");
  });

  it("carries locales/en.json as locales.en, and the package version as its own", () => {
    expect(manifest.locales.en).toEqual(en);
    expect(manifest.version).toBe(pkg.version);
    expect(pkg.name).toBe(`@cadence-day/ext-${manifest.id}`);
    expect(pkg.publishConfig).toEqual({ access: "public", provenance: true });
    expect(pkg.scripts.test).toContain("TZ=America/New_York");
  });
});
