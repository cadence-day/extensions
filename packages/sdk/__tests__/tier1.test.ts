import { describe, expect, it } from "vitest";
import {
  METRIC_LEGALITY, PRESS_PARAMS_MAX_CHARS, effectivePreferences, gateScope, isLegalMetric, metricPress, pickUnit, preferenceGates,
  resolvePress, roundMetric, roundTo, usesImperialUnits,
  type CapabilityScope, type ExtensionManifest, type PreferenceDeclaration, type TimesliceMetricDefinition,
} from "../src/index";

const card = (over: Partial<TimesliceMetricDefinition> = {}): TimesliceMetricDefinition => ({
  key: "steps", label: "Steps", description: "Steps in this hour", kind: "count", unit: "steps",
  source: { type: "capability", id: "health.hourly", metric: "steps" }, aggregate: "sum", renderer: "stat",
  sizes: ["square"], icon: "footprints", ...over,
});
const pref = (key: string, over: Partial<PreferenceDeclaration> = {}): PreferenceDeclaration => ({
  key, type: "boolean", default: true, labelKey: `preference.${key}`, ...over,
});

describe("legality (PRD timeslice-sheet-widgets.md §6)", () => {
  it("kind decides the aggregates and renderers", () => {
    const legal: [string, string, string][] = [
      ["count", "sum", "stat"], ["quantity", "count", "stat"], ["duration", "sum", "stat"],
      ["level", "latest", "stat"], ["level", "mean", "stat"], ["range", "mean", "stat-range"], ["range", "min", "stat-range"],
    ];
    for (const [k, a, r] of legal) expect(isLegalMetric(k, a, r), `${k} ${a} ${r}`).toBe(true);
    const illegal: [unknown, unknown, unknown][] = [
      ["count", "mean", "stat"], ["level", "sum", "stat"], ["range", "mean", "stat"], ["count", "sum", "stat-range"],
      ["state", "latest", "distribution"], ["events", "count", "event-list"], ["toString", "sum", "stat"], [undefined, "sum", "stat"],
    ];
    for (const [k, a, r] of illegal) expect(isLegalMetric(k, a, r), `${String(k)} ${String(a)} ${String(r)}`).toBe(false);
  });
  it("covers exactly the five numeric kinds v1 can source", () => {
    expect(Object.keys(METRIC_LEGALITY).sort()).toEqual(["count", "duration", "level", "quantity", "range"]);
  });
});

describe("units", () => {
  it("us and uk are imperial; metric, unknown and missing are not", () => {
    expect(["us", "uk", "metric", "UK", "", null, undefined].map(usesImperialUnits)).toEqual([true, true, false, false, false, false, false]);
  });
  it("a fixed unit is drawn as is; a pair by measurement system; none stays none", () => {
    const distance = { metric: "km", imperial: "mi" } as const;
    expect(pickUnit("bpm", "us")).toBe("bpm");
    expect(pickUnit(distance, "metric")).toBe("km");
    expect(pickUnit(distance, "us")).toBe("mi");
    expect(pickUnit(distance, "uk")).toBe("mi");
    expect(pickUnit(distance, undefined)).toBe("km");
    expect(pickUnit(undefined, "us")).toBeUndefined();
  });
});

describe("precision", () => {
  it("rounds through the decimal string (1.005 is 1.01 at 2 decimals)", () => {
    expect(roundTo(1.005, 2)).toBe(1.01);
    expect(roundTo(72.4, 0)).toBe(72);
    expect(roundTo(72.5, 0)).toBe(73);
  });
  it("each rounding rule, negatives included, and no -0", () => {
    const cases: [number, number, Parameters<typeof roundTo>[2], number][] = [
      [-2.5, 0, "half-up", -3], [2.5, 0, "half-even", 2], [3.5, 0, "half-even", 4], [0.125, 2, "half-even", 0.12],
      [2.7, 0, "floor", 2], [-2.2, 0, "floor", -3], [2.2, 0, "ceil", 3], [-2.7, 0, "ceil", -2], [2.79, 1, "trunc", 2.7], [-2.79, 1, "trunc", -2.7],
    ];
    for (const [v, d, r, want] of cases) expect(roundTo(v, d, r), `${v} ${d} ${r}`).toBe(want);
    expect(Object.is(roundTo(-0.2, 0), 0)).toBe(true);
    expect(Object.is(roundTo(-0.4, 0, "trunc"), 0)).toBe(true);
  });
  it("absent precision is 0 decimals, half-up: 72.4 bpm reads 72", () => {
    expect(roundMetric(72.4)).toEqual({ value: 72, digits: 0 });
  });
  it("decimals are kept as digits to show, and decimalsBelowOne applies when the rounded magnitude is below 1", () => {
    const distance = { decimals: 1, decimalsBelowOne: 2 };
    expect(roundMetric(2, distance)).toEqual({ value: 2, digits: 1 });
    expect(roundMetric(12.44, distance)).toEqual({ value: 12.4, digits: 1 });
    expect(roundMetric(0.043, distance)).toEqual({ value: 0.04, digits: 2 });
    expect(roundMetric(0.96, distance)).toEqual({ value: 1, digits: 1 });
    expect(roundMetric(-0.5, distance)).toEqual({ value: -0.5, digits: 2 });
    expect(roundMetric(2.25, { decimals: 1, rounding: "half-even" })).toEqual({ value: 2.2, digits: 1 });
  });
  it("malformed precision falls back to the default; a non-number reads nothing", () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const bad = [{ decimals: 9 }, { decimals: -1 }, { decimals: 1.5 }, { decimals: 1, rounding: "banker" }, null] as any[];
    expect(bad.map((p) => roundMetric(1.26, p)?.digits)).toEqual([0, 0, 0, 1, 0]);
    expect(roundMetric(1.26, { decimals: 1, rounding: "nope" } as never)).toEqual({ value: 1.3, digits: 1 });
    for (const v of [Number.NaN, Infinity, "3", null, undefined]) expect(roundMetric(v)).toBeNull();
  });
});

describe("a Tier 1 card's tap", () => {
  it("no detail: no press", () => {
    expect(metricPress(card())).toBeNull();
  });
  it("detail opens the sheet with its params (copied and frozen), or none", () => {
    expect(metricPress(card({ detail: {} }))).toEqual({ action: "openDetail" });
    const params = { metric: "steps" };
    const p = metricPress(card({ detail: { params } }))!;
    expect(p).toEqual({ action: "openDetail", params: { metric: "steps" } });
    expect(Object.isFrozen((p as { params: object }).params)).toBe(true);
  });
  it("params outside the press rules make no press", () => {
    const deep = { a: { b: { c: { d: {} } } } };
    for (const params of [() => 1, deep, "x".repeat(PRESS_PARAMS_MAX_CHARS), new Date(0), { u: undefined }]) {
      expect(metricPress(card({ detail: { params } }))).toBeNull();
    }
  });
  it("goes through resolvePress like a Tier 2 press: sample ignored, no sheet invalid", () => {
    const press = metricPress(card({ detail: { params: { metric: "steps" } } }));
    expect(resolvePress(press, { surface: "widget", mode: "live", hasDetail: true })).toEqual({ kind: "openDetail", params: { metric: "steps" } });
    expect(resolvePress(press, { surface: "widget", mode: "sample", hasDetail: true })).toEqual({ kind: "ignored" });
    expect(resolvePress(press, { surface: "widget", mode: "live", hasDetail: false })).toEqual({ kind: "invalid" });
  });
});

describe("preferences", () => {
  const decls = [pref("steps"), pref("heartRate", { default: false }), pref("detailRows", { dependsOn: "steps" })];

  it("defaults, stored values, and every declared key present; frozen", () => {
    expect(effectivePreferences(decls)).toEqual({ steps: true, heartRate: false, detailRows: true });
    const v = effectivePreferences(decls, { heartRate: true });
    expect(v).toEqual({ steps: true, heartRate: true, detailRows: true });
    expect(Object.isFrozen(v)).toBe(true);
    expect(effectivePreferences(undefined)).toEqual({});
  });
  it("ignores undeclared keys and non-booleans, including inherited names", () => {
    const v = effectivePreferences(decls, { steps: "no", other: true, constructor: false } as never);
    expect(v).toEqual({ steps: true, heartRate: false, detailRows: true });
    expect(effectivePreferences([pref("constructor", { default: false })], {})).toEqual({ constructor: false });
  });
  it("a preference whose dependsOn parent is off counts as off; a cycle or unknown parent is off", () => {
    expect(effectivePreferences(decls, { steps: false })).toEqual({ steps: false, heartRate: false, detailRows: false });
    const cyclic = [pref("a", { dependsOn: "b" }), pref("b", { dependsOn: "a" }), pref("c", { dependsOn: "missing" })];
    expect(effectivePreferences(cyclic)).toEqual({ a: false, b: false, c: false });
  });

  const manifest: Pick<ExtensionManifest, "preferences" | "timesliceMetrics"> = {
    preferences: [
      pref("steps", { gates: [{ metric: "steps" }] }),
      pref("stepsCard", { gates: [{ card: "stepsToday" }] }),
      pref("map", { gates: [{ widget: "map" }, { widget: "route" }] }),
      pref("plain"),
    ],
    timesliceMetrics: [card(), card({ key: "stepsToday" }), card({ key: "hr", source: { type: "capability", id: "health.hourly", metric: "heartRate" } })],
  };
  it("gates follow only the preferences that are off; a metric gate hides its cards too", () => {
    const on = preferenceGates(manifest, effectivePreferences(manifest.preferences));
    expect([on.metrics.size, on.widgets.size, on.cards.size]).toEqual([0, 0, 0]);
    const off = preferenceGates(manifest, effectivePreferences(manifest.preferences, { steps: false, map: false, plain: false }));
    expect([...off.metrics]).toEqual(["steps"]);
    expect([...off.widgets]).toEqual(["map", "route"]);
    expect([...off.cards].sort()).toEqual(["steps", "stepsToday"]);
    const cardOnly = preferenceGates(manifest, effectivePreferences(manifest.preferences, { stepsCard: false }));
    expect([[...cardOnly.metrics], [...cardOnly.cards]]).toEqual([[], ["stepsToday"]]);
  });

  it("gateScope takes gated metrics out of health.hourly, null when none is left, and leaves other scopes alone", () => {
    const scope: CapabilityScope["health.hourly"] = { metrics: ["steps", "heartRate"], window: { kind: "fragment" } };
    expect(gateScope("health.hourly", scope, { metrics: new Set() })).toBe(scope);
    expect(gateScope("health.hourly", scope, { metrics: new Set(["steps"]) })).toEqual({ metrics: ["heartRate"], window: { kind: "fragment" } });
    expect(gateScope("health.hourly", scope, { metrics: new Set(["steps", "heartRate"]) })).toBeNull();
    expect(scope.metrics).toEqual(["steps", "heartRate"]);
    const cal: CapabilityScope["calendar.events"] = { fields: ["time"], window: { kind: "day" } };
    expect(gateScope("calendar.events", cal, { metrics: new Set(["steps"]) })).toBe(cal);
  });
});
