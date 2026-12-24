import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { checkPackageJson, scanSources, validateManifest } from "@cadence-day/extensions-check";
import { SDK_VERSION, type HealthMetric } from "@cadence-day/extensions-sdk";
import health, { CARDS, METRICS, dayAggregate } from "../src/index";
import en from "../locales/en.json";
import manifest from "../manifest.json";
import pkg from "../package.json";

const root = join(import.meta.dirname, "..");
const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));

/** The SDK's `HealthMetric` union, spelled out: a new metric in the SDK fails here until the extension declares it. */
const CATALOGUE: HealthMetric[] = [
  "heartRate", "steps", "activeEnergy", "sleep", "workouts", "mindfulMinutes", "distanceWalkingRunning",
  "distanceCycling", "flightsClimbed", "exerciseMinutes", "standHours", "restingHeartRate", "heartRateVariability",
];

describe("health manifest and package", () => {
  it("passes cadence-ext-check: manifest, source scan and dependencies", () => {
    expect(validateManifest(manifest, SDK_VERSION)).toEqual([]);
    const sources = walk(join(root, "src")).map((f) => ({ path: relative(root, f), text: readFileSync(f, "utf8") }));
    expect(sources.length).toBeGreaterThan(0);
    expect(scanSources(sources)).toEqual([]);
    expect(checkPackageJson(pkg)).toEqual([]);
  });

  it("asks for health.hourly with all 13 metrics, the fragment, and a 7-day detail window, behind the healthKit flag", () => {
    expect(manifest.capabilities).toHaveLength(1);
    const [cap] = manifest.capabilities;
    expect(cap).toMatchObject({ id: "health.hourly", scope: { window: { kind: "fragment" }, detailWindow: { kind: "lastDays", max: 7 } } });
    expect(cap!.scope.metrics).toEqual(CATALOGUE);
    expect([...METRICS]).toEqual(CATALOGUE);
    expect(cap!.reason.length).toBeLessThanOrEqual(120);
    expect(cap!.reason).toContain("for the hour you open and nearby hours");
    expect(manifest.flag).toBe("healthKit");
    expect(manifest.platforms).toEqual(["ios"]);
    expect(manifest.engine.sdk).toBe("^1.3.0");
  });

  it("declares today's storage: device-only, outside backup, kept until deleted, deletable and exportable", () => {
    expect(manifest.data.items).toEqual([
      expect.objectContaining({
        key: "health.hourly",
        store: "device-sqlite",
        encrypted: "file-protection",
        sync: "device-only",
        backup: "excluded",
        retention: { kind: "until-deleted" },
        deletable: true,
        exportable: true,
        appPrivacy: [],
      }),
    ]);
  });

  it("has one toggle per metric, gating that metric, on by default, labelled in en", () => {
    expect(manifest.preferences.map((p) => p.key)).toEqual(CATALOGUE);
    for (const p of manifest.preferences) {
      expect(p).toEqual({ key: p.key, type: "boolean", default: true, labelKey: `preference.${p.key}`, gates: [{ metric: p.key }] });
      expect(en[p.labelKey as keyof typeof en]).toBe(en[`metrics.${p.key}.title` as keyof typeof en]);
      expect(p).not.toHaveProperty("dependsOn");
    }
  });

  it("has one Tier 1 card per metric, no component, each opening the sheet on its metric", () => {
    // Kind, aggregate and renderer legality, the unit list, label length and
    // source.metric inside the scope are the checker's (validateManifest, above).
    expect(manifest.widgets).toEqual([]);
    expect(health.widgets).toEqual([]);
    expect(manifest.timesliceMetrics.map((m) => m.key)).toEqual(CATALOGUE);
    for (const m of manifest.timesliceMetrics) {
      expect(m.source).toEqual({ type: "capability", id: "health.hourly", metric: m.key });
      expect(m.detail).toEqual({ params: { metric: m.key } });
      expect(m.sizes).toEqual(["square"]);
      expect(m.label).toBe(en[`metrics.${m.key}.title` as keyof typeof en]);
      expect(m.description).toBe(en[`metrics.${m.key}.description` as keyof typeof en]);
      expect(CARDS[m.key as HealthMetric]).toEqual(m);
      // A day of a metric is made the way the card aggregates: totals sum, levels average.
      expect(dayAggregate(m.key as HealthMetric)).toBe(m.aggregate === "sum" ? "sum" : "mean");
    }
    expect(manifest.timesliceMetrics.find((m) => m.key === "heartRate")).toMatchObject({ kind: "range", renderer: "stat-range", unit: "bpm" });
  });

  it("writes units on every card, distance by measurement system with decimals, everything else whole", () => {
    const units = Object.fromEntries(manifest.timesliceMetrics.map((m) => [m.key, m.unit]));
    expect(units).toEqual({
      heartRate: "bpm", steps: "steps", activeEnergy: "kcal", sleep: "min", workouts: "min", mindfulMinutes: "min",
      distanceWalkingRunning: { metric: "km", imperial: "mi" }, distanceCycling: { metric: "km", imperial: "mi" },
      flightsClimbed: "floors", exerciseMinutes: "min", standHours: "h", restingHeartRate: "bpm", heartRateVariability: "ms",
    });
    for (const m of manifest.timesliceMetrics) {
      if (m.key.startsWith("distance")) expect(m.precision).toEqual({ decimals: 1, decimalsBelowOne: 2 });
      else expect(m).not.toHaveProperty("precision");
    }
  });

  it("carries locales/en.json as locales.en, and the package version as its own", () => {
    expect(manifest.locales.en).toEqual(en);
    expect(manifest.version).toBe(pkg.version);
    expect(pkg.name).toBe(`@cadence-day/ext-${manifest.id}`);
    expect(pkg.publishConfig).toEqual({ access: "public", provenance: true });
  });

  it("defines the detail sheet the manifest declares", () => {
    expect(manifest.detailSheet).toEqual({ key: "history" });
    expect(health.detailSheet?.key).toBe("history");
  });
});
