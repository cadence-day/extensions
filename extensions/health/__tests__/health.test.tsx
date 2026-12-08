import { describe, expect, it } from "vitest";
import { act, create, type ReactTestRendererJSON } from "react-test-renderer";
import type { ReactElement } from "react";
import { startOfLocalDay, type HealthMetric, type WidgetState } from "@cadence-day/extensions-sdk";
import { createFakeHost, fakeFormat, type FakeHealthRow, type FakeHostOptions } from "@cadence-day/extensions-testing";
import health, {
  METRICS, MIN_DAY_OFFSET, detailParamsFor, formatMetric, historyFor, normalizeParams, readHour, stepDay, stepMetric,
  type HistoryData,
} from "../src/index";
import { workoutDetail } from "../src/detail";
import { asCapabilityRows, historyFixtures, sampleFragment, sampleWeek } from "../src/fixtures";

const HOUR = 3_600_000;
/** 09:00 to 10:00 local on 10 March 2026, two days after the US spring-forward. */
const START = new Date(2026, 2, 10, 9, 0).getTime();
const END = START + HOUR;
/** 15:00 the same day: the detail window is 4 March 00:00 to now. */
const NOW = new Date(2026, 2, 10, 15, 0).getTime();
const ctx = { timesliceId: "t1", startMs: START, endMs: END, isCurrent: false, activityColor: null };

/** A stored row for `metric` at local `hour` of the day `day` days from 10 March. */
const at = (metric: HealthMetric, day: number, hour: number, value: number, more: Partial<FakeHealthRow> = {}): FakeHealthRow => ({
  metric, hourStartMs: new Date(2026, 2, 10 + day, hour).getTime(), value, min: null, max: null, unit: "count", ...more,
});
const run = (minutes: number, km: number, kcal: number, type = "37") =>
  JSON.stringify({ count: 1, types: [type], items: [{ type, minutes, km, kcal }] });

/** One row of every metric in the fragment's hour, with today's units. */
const HOUR_ROWS: FakeHealthRow[] = [
  at("heartRate", 0, 9, 72.4, { min: 58, max: 96, unit: "count/min" }),
  at("steps", 0, 9, 1234),
  at("activeEnergy", 0, 9, 120.6, { unit: "kcal" }),
  at("sleep", 0, 9, 45, { unit: "min" }),
  at("workouts", 0, 9, 40, { unit: "min", detail: run(40, 6.2, 380.4) }),
  at("mindfulMinutes", 0, 9, 10.4, { unit: "min" }),
  at("distanceWalkingRunning", 0, 9, 2.46, { unit: "km" }),
  at("distanceCycling", 0, 9, 12.34, { unit: "km" }),
  at("flightsClimbed", 0, 9, 3),
  at("exerciseMinutes", 0, 9, 12, { unit: "min" }),
  at("standHours", 0, 9, 1, { unit: "h" }),
  at("restingHeartRate", 0, 9, 54.6, { unit: "count/min" }),
  at("heartRateVariability", 0, 9, 41.2, { unit: "ms" }),
];

/**
 * What each card writes for HOUR_ROWS (SDK `roundMetric` with the card's
 * precision, then `format.number` with its unit; the fake host's `format`,
 * the app's groups digits and localises). Units stay on every card,
 * heart rate, steps and floors included (orchestrator decision, 2026-12-08).
 */
const CARD_TEXT: Record<HealthMetric, string> = {
  heartRate: "72 bpm",
  steps: "1234 steps",
  activeEnergy: "121 kcal",
  sleep: "45 min",
  workouts: "40 min",
  mindfulMinutes: "10 min",
  distanceWalkingRunning: "2.5 km",
  distanceCycling: "12.3 km",
  flightsClimbed: "3 floors",
  exerciseMinutes: "12 min",
  standHours: "1 h",
  restingHeartRate: "55 bpm",
  heartRateVariability: "41 ms",
};

type Opts = Pick<FakeHostOptions, "preferences" | "measurementSystem">;
const hostFor = (rows: FakeHealthRow[], o: Opts = {}) => createFakeHost(health, { now: NOW, sources: { healthHours: rows }, ...o });
/** What a card's query returns: `health.hourly` on the fragment, with the host's preference gates applied. */
const hourOf = (rows: FakeHealthRow[], o: Opts = {}) =>
  hostFor(rows, o).resolve([{ capability: "health.hourly" }], { surface: "widget", anchor: { startMs: START, endMs: END } })["health.hourly"];

type Node = ReactTestRendererJSON;
const render = async (el: ReactElement | null): Promise<Node | null> => {
  if (!el) return null;
  let r!: ReturnType<typeof create>;
  await act(async () => {
    r = create(el);
  });
  return r.toJSON() as Node | null;
};
const all = (n: Node | null, type: string): Node[] =>
  !n ? [] : [...(n.type === type ? [n] : []), ...(n.children ?? []).flatMap((c) => (typeof c === "string" ? [] : all(c, type)))];
const text = (n: Node) => (n.children ?? []).filter((c): c is string => typeof c === "string").join("");
const texts = (n: Node | null) => all(n, "sdk-Text").map(text);
const ready = (s: WidgetState<unknown>) => {
  if (s.status !== "ready") throw new Error(`expected ready, got ${s.status}`);
  return s.data as HistoryData;
};
const button = async (d: { element(): ReactElement }, label: string) =>
  all(await render(d.element()), "sdk-Button").find((b) => b.props.label === label)!.props as { onPress: unknown; disabled?: boolean };

describe("Tier 1 cards: one per metric, the fragment's hour only", () => {
  it("shows all 13 cards while every toggle is on", () => {
    expect(hostFor(HOUR_ROWS).metricCards()).toEqual([...METRICS]);
  });

  it.each(METRICS)("%s reads its own row and writes it as its card does", (metric) => {
    const row = readHour(hourOf(HOUR_ROWS), metric, START);
    expect(row).not.toBeNull();
    expect(row!.metric).toBe(metric);
    expect(hostFor(HOUR_ROWS).formatMetric(metric, row!.value)).toBe(CARD_TEXT[metric]);
    // The detail sheet writes values the same way.
    expect(formatMetric(metric, row!.value, fakeFormat, row!.unit)).toBe(CARD_TEXT[metric]);
  });

  it("heart rate carries its low and high for the stat-range card", () => {
    expect(readHour(hourOf(HOUR_ROWS), "heartRate", START)).toMatchObject({ value: 72.4, min: 58, max: 96 });
  });

  it("workouts keep each workout's type, minutes, distance and kcal", () => {
    const row = readHour(hourOf(HOUR_ROWS), "workouts", START)!;
    expect(row.workouts).toEqual([{ type: "37", minutes: 40, km: 6.2, kcal: 380.4 }]);
    expect(workoutDetail(row.workouts![0]!, fakeFormat)).toBe("40 min · 6.2 km · 380 kcal");
  });

  it("distance reads in miles where the measurement system says so, and keeps two decimals below one", () => {
    expect(hostFor([], { measurementSystem: "us" }).formatMetric("distanceWalkingRunning", 1.53)).toBe("1.5 mi");
    expect(hostFor([], { measurementSystem: "uk" }).formatMetric("distanceCycling", 0.043)).toBe("0.04 mi");
    expect(hostFor([]).formatMetric("distanceCycling", 2)).toBe("2.0 km");
    const mi = [at("distanceWalkingRunning", 0, 9, 1.53, { unit: "mi" }), at("workouts", 0, 9, 30, { unit: "min", detail: JSON.stringify({ items: [{ type: "13", minutes: 30, mi: 10 }] }) })];
    const rows = hourOf(mi);
    const d = readHour(rows, "distanceWalkingRunning", START)!;
    expect(formatMetric("distanceWalkingRunning", d.value, fakeFormat, d.unit)).toBe("1.5 mi");
    expect(workoutDetail(readHour(rows, "workouts", START)!.workouts![0]!, fakeFormat)).toBe("30 min · 10.0 mi");
    expect(formatMetric("distanceCycling", 0.04, fakeFormat, "km")).toBe("0.04 km");
    expect(formatMetric("distanceCycling", 0.04, fakeFormat)).toBe("0.04 km");
  });

  it("an empty hour has no card: nothing is resolved and every metric reads null", () => {
    const other = [at("steps", 0, 8, 500), at("steps", 0, 10, 700), at("heartRate", -1, 9, 70)];
    expect(hourOf(other)).toBeUndefined();
    expect(hourOf([])).toBeUndefined();
    for (const m of METRICS) expect(readHour(undefined, m, START)).toBeNull();
    // A wider result (the detail window) never lends a neighbouring hour to the card.
    expect(readHour(asCapabilityRows(other), "steps", START)).toBeNull();
  });

  it("a metric switched off loses its card and its data, the others stay", () => {
    const o = { preferences: { steps: false, heartRate: false } };
    expect(hostFor(HOUR_ROWS, o).metricCards()).toEqual(METRICS.filter((m) => m !== "steps" && m !== "heartRate"));
    const rows = hourOf(HOUR_ROWS, o);
    expect(readHour(rows, "steps", START)).toBeNull();
    expect(readHour(rows, "heartRate", START)).toBeNull();
    expect(readHour(rows, "activeEnergy", START)?.value).toBe(120.6);
    expect(hostFor(HOUR_ROWS, o).pressMetric("steps", ctx).outcome).toEqual({ kind: "ignored" });
    // Every toggle gates exactly the metric and card of the same key.
    for (const m of METRICS) {
      const h = hostFor(HOUR_ROWS, { preferences: { [m]: false } });
      expect(h.metricCards()).toEqual(METRICS.filter((x) => x !== m));
      expect(readHour(hourOf(HOUR_ROWS, { preferences: { [m]: false } }), m, START)).toBeNull();
    }
  });

  it("a toggle switched back on brings the card back", () => {
    const h = hostFor(HOUR_ROWS, { preferences: { sleep: false } });
    expect(h.metricCards()).not.toContain("sleep");
    h.setPreference("sleep", true);
    expect(h.metricCards()).toContain("sleep");
    expect(h.preferences.sleep).toBe(true);
  });

  it.each(METRICS)("a tap on the %s card opens the detail sheet on its metric", (metric) => {
    const { outcome, detail } = hostFor(WEEK).pressMetric(metric, ctx);
    expect(outcome).toEqual({ kind: "openDetail", params: detailParamsFor(metric) });
    expect(detail!.params).toEqual({ metric });
    expect(detail!.context).toMatchObject({ timesliceId: "t1", windowStartMs: START });
    if (detail!.state.status === "ready") expect(ready(detail!.state).metric).toBe(metric);
    expect(hostFor(WEEK).pressMetric(metric, ctx, "sample").outcome).toEqual({ kind: "ignored" });
  });

  it("ignores malformed rows rather than drawing a wrong number", () => {
    const raw = [{ metric: "steps", hourStartMs: START, value: "12" }, { metric: "bogus", hourStartMs: START, value: 1 }, null, 4];
    for (const m of METRICS) expect(readHour(raw, m, START)).toBeNull();
  });
});

/** A week of steps and heart rate, a run, and rows the engine must cut: before the window and after now. */
const WEEK: FakeHealthRow[] = [
  ...[-6, -5, -4, -3, -2, -1, 0].flatMap((d) => [at("steps", d, 8, 1000 + d), at("steps", d, 12, 500)]),
  at("steps", -7, 12, 99_999), // 3 March: older than the seven days
  at("steps", 0, 16, 88_888), // after now
  at("heartRate", 0, 9, 70, { min: 60, max: 110, unit: "count/min" }),
  at("heartRate", 0, 10, 80, { min: 55, max: 90, unit: "count/min" }),
  at("heartRate", -1, 10, 64, { min: 50, max: 80, unit: "count/min" }),
  at("workouts", -1, 7, 40, { unit: "min", detail: run(40, 6.2, 380) }),
  at("workouts", -1, 18, 25, { unit: "min", detail: JSON.stringify({ items: [{ type: "999", minutes: 25 }] }) }),
  at("heartRateVariability", -3, 6, 42, { unit: "ms" }),
];
const host = (rows: FakeHealthRow[] = WEEK, o: Opts = {}) => hostFor(rows, o);
/** The sheet as a card tap opens it (`pressMetric`), or with any params a `setParams` could set. */
const open = (params?: unknown, rows?: FakeHealthRow[], o?: Opts) => host(rows, o).openDetail({ context: ctx, params });
const tap = (metric: HealthMetric, rows?: FakeHealthRow[], o?: Opts) => host(rows, o).pressMetric(metric, ctx).detail!;

describe("history detail sheet", () => {
  it("shows the card's metric over the seven days ending on the fragment's day", async () => {
    const d = tap("steps");
    expect(d.queries).toEqual([{ capability: "health.hourly" }]);
    const data = ready(d.state);
    expect(data.metric).toBe("steps");
    expect(data.days.map((x) => x.dayStartMs)).toEqual([-6, -5, -4, -3, -2, -1, 0].map((o) => startOfLocalDay(START, o)));
    expect(data.days.map((x) => x.value)).toEqual([-6, -5, -4, -3, -2, -1, 0].map((o) => 1500 + o));
    expect(data.focus).toMatchObject({ dayOffset: 0, value: 1500, dayStartMs: startOfLocalDay(START) });
    const tree = await render(d.element());
    const bars = all(tree, "sdk-Bars").map((b) => b.props.values as number[]);
    expect(bars[0]).toEqual([1494, 1495, 1496, 1497, 1498, 1499, 1500]);
    expect(bars[1]![8]).toBe(1000);
    expect(bars[1]![12]).toBe(500);
    expect(all(tree, "sdk-Stat").map((s) => s.props)).toEqual([
      { label: "Daily average", value: "1497 steps" },
      { label: fakeFormat.date(startOfLocalDay(START)), value: "1500 steps" },
    ]);
    expect(texts(tree)).toContain("Steps");
  });

  it("has one hour slot per local hour of the day, DST days included", () => {
    for (let o = MIN_DAY_OFFSET; o <= 0; o++) {
      const data = ready(open({ metric: "steps", dayOffset: o }).state);
      const expected = Math.round((startOfLocalDay(START, o + 1) - startOfLocalDay(START, o)) / HOUR);
      expect(data.focus.hours).toHaveLength(expected);
      if (process.env.TZ === "America/New_York" && o === -2) expect(expected).toBe(23); // 8 March 2026
      expect(data.focus.hours.filter((h) => h !== null)).toHaveLength(2);
    }
  });

  it("draws heart rate as a sparkline with the day's low, average and high", async () => {
    const d = tap("heartRate");
    const data = ready(d.state);
    expect(data.focus).toMatchObject({ value: 75, min: 55, max: 110 });
    expect(data.days.map((x) => x.value)).toEqual([null, null, null, null, null, 64, 75]);
    const tree = await render(d.element());
    expect(all(tree, "sdk-Bars")).toEqual([]);
    expect(all(tree, "sdk-Sparkline").map((s) => s.props.values)).toEqual([[64, 75], [70, 80]]);
    expect(all(tree, "sdk-StatRange")[0]!.props).toMatchObject({ min: "55 bpm", mean: "75 bpm", max: "110 bpm" });
    expect(all(tree, "sdk-Stat")[0]!.props).toEqual({ label: "Daily average", value: "70 bpm" });
  });

  it("lists the day's workouts with distance, naming unknown types 'Workout'", async () => {
    const d = open({ metric: "workouts", dayOffset: -1 });
    const tree = await render(d.element());
    expect(all(tree, "sdk-Row").map((r) => r.props)).toEqual([
      { title: "Running", detail: "40 min · 6.2 km · 380 kcal" },
      { title: "Workout", detail: "25 min" },
    ]);
    expect(all(tree, "sdk-Stat")[1]!.props).toMatchObject({ value: "65 min" });
  });

  it("says 'No data on this day' for an empty day, and stays quiet with nothing at all", async () => {
    const d = open({ metric: "heartRate", dayOffset: -4 });
    const tree = await render(d.element());
    expect(texts(tree)).toContain("No data on this day");
    expect(all(tree, "sdk-StatRange")).toEqual([]);
    // Nothing came back: the engine's own quiet state, select is not called.
    expect(tap("steps", []).state).toEqual({ status: "empty", reason: "no-data" });
    // A capability result with no usable row: the extension's reason.
    expect(health.detailSheet!.select({ "health.hourly": [] }, open(undefined).context, undefined)).toEqual({ status: "empty", reason: "ext.health.empty.noData" });
    expect(await render(open(undefined, []).element())).toMatchObject({ type: "sdk-Empty", props: { reasonKey: "no-data" } });
  });

  it("never shows a row from before the seven days or after now", () => {
    const data = ready(tap("steps").state);
    expect(data.days.every((x) => x.value! < 2000)).toBe(true);
    expect(data.focus.hours[16]).toBeNull();
  });

  it("opened from a fragment three days ago, shows the seven days ending on that day", () => {
    const old = { ...ctx, startMs: START - 3 * 24 * HOUR, endMs: END - 3 * 24 * HOUR };
    const rows = [at("steps", -9, 12, 900), at("steps", -3, 9, 300), at("steps", -2, 9, 77_777), at("steps", -10, 12, 66_666)];
    const d = host(rows).pressMetric("steps", old).detail!;
    const data = ready(d.state);
    expect(data.days.map((x) => x.dayStartMs)).toEqual([-9, -8, -7, -6, -5, -4, -3].map((o) => startOfLocalDay(START, o)));
    expect(data.days.map((x) => x.value)).toEqual([900, null, null, null, null, null, 300]);
    // Days after the fragment's day and before the seven are not in the window at all.
    expect(data.dailyAverage).toBe(600);
  });

  it("opens on the first metric with data when the params name none", () => {
    expect(ready(open(undefined).state).metric).toBe("heartRate");
    expect(ready(open(undefined, WEEK.filter((r) => r.metric === "steps")).state).metric).toBe("steps");
    expect(ready(open({ metric: "nope" }).state).metric).toBe("heartRate");
  });

  it("steps through the metrics that have data, keeping the day, and stops at both ends", async () => {
    const d = open({ metric: "heartRate", dayOffset: -1 });
    const prev = await button(d, "Previous metric");
    expect(prev.disabled).toBe(true);
    expect(d.press(prev.onPress)).toEqual({ kind: "setParams", params: { metric: "heartRate", dayOffset: -1 } });
    const seen = [ready(d.state).metric];
    for (;;) {
      const next = await button(d, "Next metric");
      if (next.disabled) break;
      d.press(next.onPress);
      seen.push(ready(d.state).metric);
      expect(ready(d.state).focus.dayOffset).toBe(-1);
    }
    expect(seen).toEqual(["heartRate", "steps", "workouts", "heartRateVariability"]);
    expect(d.queries).toEqual([{ capability: "health.hourly" }]);
    d.press((await button(d, "Previous metric")).onPress);
    expect(d.params).toEqual({ metric: "workouts", dayOffset: -1 });
  });

  it("skips a metric that is switched off", () => {
    const d = tap("heartRate", WEEK, { preferences: { steps: false } });
    expect(ready(d.state).nextMetric).toBe("workouts");
    expect(d.queries).toEqual([{ capability: "health.hourly" }]);
    // Opened on a metric that is off (params a setParams could carry): no data, the others still reachable.
    const off = ready(open(detailParamsFor("steps"), WEEK, { preferences: { steps: false } }).state);
    expect(off.days.every((x) => x.value === null)).toBe(true);
    expect([off.previousMetric, off.nextMetric]).toEqual(["heartRate", "workouts"]);
  });

  it("steps back one day at a time to six days before the fragment's day, then stops", async () => {
    const d = tap("steps");
    expect((await button(d, "Next day")).disabled).toBe(true);
    for (let i = 1; i <= 6; i++) {
      const prev = await button(d, "Previous day");
      expect(prev.disabled).toBe(false);
      expect(d.press(prev.onPress)).toEqual({ kind: "setParams", params: { metric: "steps", dayOffset: -i } });
      expect(ready(d.state).focus).toMatchObject({ dayOffset: -i, value: 1500 - i, dayStartMs: startOfLocalDay(START, -i) });
    }
    const prev = await button(d, "Previous day");
    expect(prev.disabled).toBe(true);
    d.press(prev.onPress);
    expect(d.params).toEqual({ metric: "steps", dayOffset: MIN_DAY_OFFSET });
    expect(MIN_DAY_OFFSET).toBe(-6);
    for (let i = 5; i >= 0; i--) d.press((await button(d, "Next day")).onPress);
    expect(d.params).toEqual({ metric: "steps", dayOffset: 0 });
    d.press((await button(d, "Next day")).onPress);
    expect(d.params).toEqual({ metric: "steps", dayOffset: 0 });
    expect(host().issues).toEqual([]);
  });

  it("clamps any day it is given to the seven days, never after the fragment's day", () => {
    for (const [asked, got] of [[-50, -6], [-7, -6], [3, 0], [1, 0], [-2.7, -2], [Number.NaN, 0], ["-1", 0], [null, 0]] as const) {
      expect(normalizeParams({ metric: "steps", dayOffset: asked }).dayOffset).toBe(got);
      expect(ready(open({ metric: "steps", dayOffset: asked }).state).focus.dayOffset).toBe(got);
    }
    const data = ready(open({ metric: "steps", dayOffset: -6 }).state);
    expect(stepDay(data, -1)).toEqual({ metric: "steps", dayOffset: -6 });
    expect(stepDay({ ...data, focus: { ...data.focus, dayOffset: 0 } }, 1)).toEqual({ metric: "steps", dayOffset: 0 });
    expect(stepMetric({ ...data, nextMetric: null }, 1)).toEqual({ metric: "steps", dayOffset: -6 });
  });

  it("reads distance in the unit the rows carry", () => {
    const rows = [at("distanceWalkingRunning", 0, 9, 1.2, { unit: "mi" }), at("distanceWalkingRunning", 0, 10, 0.3, { unit: "mi" })];
    const data = ready(tap("distanceWalkingRunning", rows).state);
    expect(data.unit).toBe("mi");
    expect(formatMetric(data.metric, data.focus.value!, fakeFormat, data.unit)).toBe("1.5 mi");
  });

  it("opened without a fragment, counts the days back from the hour before now", () => {
    const d = host().openDetail({ params: detailParamsFor("steps") });
    expect(ready(d.state).focus.dayStartMs).toBe(startOfLocalDay(NOW));
  });

  it("renders sample mode from synthetic fixtures, and a press there does nothing", async () => {
    const d = host([]).openDetail({ context: ctx, params: detailParamsFor("steps"), mode: "sample", seed: 4 });
    const data = ready(d.state);
    expect(data.metric).toBe(METRICS[4]);
    expect(data.days.map((x) => x.dayStartMs)[6]).toBe(startOfLocalDay(sampleFragment().startMs));
    expect(d.press((await button(d, "Previous day")).onPress)).toEqual({ kind: "ignored" });
    expect(d.params).toEqual(detailParamsFor("steps"));
  });
});

describe("fixtures", () => {
  it("are synthetic, deterministic and cover every metric", () => {
    expect(sampleWeek()).toEqual(sampleWeek());
    expect(new Set(sampleWeek().map((r) => r.metric))).toEqual(new Set(METRICS));
    for (let seed = 0; seed < METRICS.length; seed++) expect(ready(historyFixtures(seed)).metric).toBe(METRICS[seed]);
    const mi = sampleWeek(undefined, "mi").filter((r) => r.metric === "distanceCycling");
    expect(mi.every((r) => r.unit === "mi")).toBe(true);
  });

  it("feed the sheet through the same logic as live data", () => {
    const live = historyFor(asCapabilityRows(sampleWeek()), sampleFragment().startMs, { metric: "sleep", dayOffset: 0 });
    expect(live).toEqual(ready(historyFixtures(METRICS.indexOf("sleep"))));
  });
});
