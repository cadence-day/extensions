import { describe, expect, it } from "vitest";
import { act, create, type ReactTestRendererJSON } from "react-test-renderer";
import type { ReactElement } from "react";
import { startOfLocalDay, type HealthMetric, type WidgetState } from "@cadence-day/extensions-sdk";
import hourHealth from "../fixtures/hour-health/src/index";
import { NO_DATA, createFakeHost, type FakeHealthRow } from "../src/index";

const H = 3_600_000;
/** 8 March 2026, 09:00 local; "now" is 12 March, 15:00. */
const START = new Date(2026, 2, 8, 9, 0).getTime();
const NOW = new Date(2026, 2, 12, 15, 0).getTime();
const ctx = { timesliceId: "t1", startMs: START, endMs: START + H, isCurrent: false, activityColor: null };
const METRICS: HealthMetric[] = ["steps", "heartRate", "distanceWalkingRunning"];
/** One row per metric at 09:00 every day from 1 to 12 March. */
const ROWS: FakeHealthRow[] = Array.from({ length: 12 }, (_, d) => new Date(2026, 2, d + 1, 9, 0).getTime()).flatMap((hourStartMs) =>
  METRICS.map((metric) => ({ metric, hourStartMs, value: 10, min: null, max: null, unit: metric === "heartRate" ? "bpm" : "count" })),
);
const host = (o: Parameters<typeof createFakeHost>[1] = {}) => createFakeHost(hourHealth, { now: NOW, sources: { healthHours: ROWS }, ...o });

type Node = ReactTestRendererJSON;
const render = async (el: ReactElement | null): Promise<Node | null> => {
  if (!el) return null;
  let r!: ReturnType<typeof create>;
  await act(async () => { r = create(el); });
  return r.toJSON() as Node | null;
};
const all = (n: Node | null, type: string): Node[] =>
  !n ? [] : [...(n.type === type ? [n] : []), ...(n.children ?? []).flatMap((c) => (typeof c === "string" ? [] : all(c, type)))];
const rowTitles = (n: Node | null) => all(n, "sdk-Row").map((r) => (r.props as { title: string }).title);
const ready = <T,>(s: WidgetState<T>): T => {
  if (s.status !== "ready") throw new Error(`expected ready, got ${s.status}`);
  return s.data;
};

describe("preferences (SDK 1.3.0)", () => {
  it("components receive the effective values, read-only: defaults, stored values, dependsOn", async () => {
    const h = host();
    expect(h.preferences).toEqual({ steps: true, heartRate: true, distanceCard: true, summary: true, summaryCount: false });
    expect(Object.isFrozen(h.preferences)).toBe(true);
    const el = h.renderWidget("summary", { ctx })!;
    expect((el.props as { preferences: unknown }).preferences).toBe(h.preferences);
    expect(all(await render(el), "sdk-Text")).toHaveLength(0);
    h.setPreference("summaryCount", true);
    expect(all(await render(h.renderWidget("summary", { ctx })), "sdk-Text")).toHaveLength(1);
    const sheet = h.openDetail({ context: ctx });
    expect((sheet.element().props as { preferences: unknown }).preferences).toEqual(h.preferences);
  });

  it("a widget gate hides the widget and ignores presses on it; its dependent preference counts as off", async () => {
    const h = host({ preferences: { summary: false, summaryCount: true } });
    expect(h.preferences.summaryCount).toBe(false);
    expect(h.renderWidget("summary", { ctx })).toBeNull();
    expect(h.pressWidget("summary", ctx).outcome).toEqual({ kind: "ignored" });
    expect(h.details).toHaveLength(0);
    h.setPreference("summary", true);
    expect(rowTitles(await render(h.renderWidget("summary", { ctx })))).toEqual(["distanceWalkingRunning", "heartRate", "steps"]);
  });

  it("a metric gate leaves the metric out of every query (widget and sheet) and hides its card", async () => {
    const h = host({ preferences: { steps: false } });
    expect(rowTitles(await render(h.renderWidget("summary", { ctx })))).toEqual(["distanceWalkingRunning", "heartRate"]);
    expect(ready(h.openDetail({ context: ctx }).state as WidgetState<{ metrics: string[] }>).metrics).toEqual(["distanceWalkingRunning", "heartRate"]);
    expect(h.metricCards()).toEqual(["heartRate", "distance"]);
    expect(h.resolve([{ capability: "health.hourly" }], { anchor: { startMs: START, endMs: START + H } })["health.hourly"])
      .toEqual(expect.not.arrayContaining([expect.objectContaining({ metric: "steps" })]));
  });

  it("with every metric gated the capability answers no-data", async () => {
    const h = host({ preferences: { steps: false, heartRate: false } });
    h.setPreference("distanceCard", false);
    expect(h.metricCards()).toEqual([]);
    expect(rowTitles(await render(h.renderWidget("summary", { ctx })))).toEqual(["distanceWalkingRunning"]);
    const none = createFakeHost(
      { ...hourHealth, manifest: { ...hourHealth.manifest, preferences: [{ key: "all", type: "boolean", default: false, labelKey: "preference.steps", gates: METRICS.map((metric) => ({ metric })) }] } },
      { now: NOW, sources: { healthHours: ROWS } },
    );
    expect(none.openDetail({ context: ctx }).state).toEqual(NO_DATA);
  });

  it("a card gate hides only the card: the metric still reaches queries", async () => {
    const h = host({ preferences: { distanceCard: false } });
    expect(h.metricCards()).toEqual(["steps", "heartRate"]);
    expect(rowTitles(await render(h.renderWidget("summary", { ctx })))).toContain("distanceWalkingRunning");
  });

  it("an ungranted source capability hides every card", () => {
    expect(host({ granted: [] }).metricCards()).toEqual([]);
  });
});

describe("Tier 1 cards (SDK 1.3.0)", () => {
  it("a tap on a card with detail opens the sheet with its params, which select receives", () => {
    const h = host();
    const r = h.pressMetric("heartRate", ctx);
    expect(r.outcome).toEqual({ kind: "openDetail", params: { metric: "heartRate" } });
    expect(r.detail!.params).toEqual({ metric: "heartRate" });
    expect(ready(r.detail!.state as WidgetState<{ metric: string }>).metric).toBe("heartRate");
    expect(h.issues).toEqual([]);
  });

  it("does nothing for a card without detail, a hidden card, or in sample mode; an unknown key throws", () => {
    const h = host({ preferences: { steps: false } });
    expect(h.pressMetric("distance", ctx).outcome).toEqual({ kind: "ignored" });
    expect(h.pressMetric("steps", ctx).outcome).toEqual({ kind: "ignored" });
    expect(h.pressMetric("heartRate", ctx, "sample").outcome).toEqual({ kind: "ignored" });
    expect(h.details).toHaveLength(0);
    expect(() => h.pressMetric("nope", ctx)).toThrow(/no timesliceMetrics card/);
  });

  it("formats with the card's precision and the measurement system's unit", () => {
    const h = host();
    expect([h.formatMetric("heartRate", 72.4), h.formatMetric("steps", 1234.6)]).toEqual(["72 bpm", "1235 steps"]);
    expect([h.formatMetric("distance", 12.44), h.formatMetric("distance", 0.043), h.formatMetric("distance", 0.96)]).toEqual(["12.4 km", "0.04 km", "1.0 km"]);
    expect(host({ measurementSystem: "us" }).formatMetric("distance", 12.44)).toBe("12.4 mi");
    expect(host({ measurementSystem: "uk" }).formatMetric("distance", 0.043)).toBe("0.04 mi");
    expect(h.formatMetric("steps", Number.NaN)).toBe("");
  });
});

describe("lastDays on the detail sheet ends on the detail day (SDK 1.3.0)", () => {
  it("opened from 8 March, the sheet sees 2 to 8 March, not 6 to 12 March", () => {
    const week = ready(host().pressMetric("steps", ctx).detail!.state as WidgetState<{ firstHourMs: number; lastHourMs: number }>);
    expect(week.firstHourMs).toBe(new Date(2026, 2, 2, 9, 0).getTime());
    expect(week.lastHourMs).toBe(new Date(2026, 2, 8, 9, 0).getTime());
  });

  it("opened from today, the 7 days up to now, as before", () => {
    const today = { ...ctx, startMs: NOW - H, endMs: NOW };
    const week = ready(host().openDetail({ context: today }).state as WidgetState<{ firstHourMs: number; lastHourMs: number }>);
    expect(week.firstHourMs).toBe(startOfLocalDay(NOW, -6) + 9 * H);
    expect(week.lastHourMs).toBe(new Date(2026, 2, 12, 9, 0).getTime());
  });
});
