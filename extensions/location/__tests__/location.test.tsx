import { describe, expect, it } from "vitest";
import { act, create, type ReactTestRendererJSON } from "react-test-renderer";
import type { ReactElement } from "react";
import { startOfLocalDay, type WidgetState } from "@cadence-day/extensions-sdk";
import { createFakeHost, fakeFormat, type FakeHostOptions } from "@cadence-day/extensions-testing";
import location, {
  MAX_JOURNEYS, MAX_STAYS, MIN_DAY_OFFSET, daysFor, journeyForDay, mapForHour, normalizeParams, pathLengthM, stepDay,
  type JourneyData, type LatLng, type MapData,
} from "../src/index";
import {
  SAMPLE_PLACES, asCapabilityRows, journeyFixtures, localTime, mapFixtures, sampleDay, sampleDays, sampleFragment, sampleJourney,
  samplePath, sampleStay, type SampleSegment,
} from "../src/fixtures";

const HOUR = 3_600_000;
/** 09:00 to 10:00 local on 10 March 2026, two days after the US spring-forward. */
const START = new Date(2026, 2, 10, 9, 0).getTime();
const END = START + HOUR;
/** 15:00 the same day: anything later is not there yet. */
const NOW = new Date(2026, 2, 10, 15, 0).getTime();
const ctx = { timesliceId: "t1", startMs: START, endMs: END, isCurrent: false, activityColor: "#3366cc" };
/** Any instant on the day `d` days from 10 March. */
const day = (d: number) => new Date(2026, 2, 10 + d, 12).getTime();
const { home, work, lunch } = SAMPLE_PLACES;
const pt = (p: LatLng) => ({ lat: p.latitude, lng: p.longitude });

type Opts = Pick<FakeHostOptions, "preferences" | "granted" | "disabled">;
const host = (segments: SampleSegment[], o: Opts = {}) => createFakeHost(location, { now: NOW, sources: { locationSegments: segments }, ...o });
/** The sample days 7 to 10 March, with the night before (8 March is 23 hours long in New York). */
const DAYS = sampleDays(day(0), 4);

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
const ready = <T,>(s: WidgetState<unknown>) => {
  if (s.status !== "ready") throw new Error(`expected ready, got ${s.status}`);
  return s.data as T;
};
const widget = (segments: SampleSegment[], o: Opts = {}) => render(host(segments, o).renderWidget("map", { ctx }));
const mapOf = async (segments: SampleSegment[]) => all(await widget(segments), "sdk-Map").map((m) => m.props.points as { lat: number; lng: number }[]);
const button = async (d: { element(): ReactElement }, label: string) =>
  all(await render(d.element()), "sdk-Button").find((b) => b.props.label === label)!.props as { onPress: unknown; disabled?: boolean };

describe("map widget", () => {
  it("is quiet when the hour has no location", async () => {
    // Nothing came back: the engine's own quiet state, select is never called.
    expect(await widget([])).toMatchObject({ type: "sdk-Empty", props: { reasonKey: "no-data" } });
    // Segments before and after the hour are outside the fragment window.
    const around = [sampleStay(day(0), 6, 9, home), sampleStay(day(0), 10, 11, work), sampleStay(day(-1), 9, 10, work)];
    expect(await widget(around)).toMatchObject({ type: "sdk-Empty", props: { reasonKey: "no-data" } });
    // Rows with nothing drawable: the extension's reason, which the sheet shows as nothing.
    const select = location.widgets[0]!.select;
    expect(select({ "location.segments": [] }, ctx)).toEqual({ status: "empty", reason: "ext.location.empty.noLocation" });
    const undrawable = [{ kind: "stay", startMs: START, endMs: END, centroid: null, path: [] }, { kind: "journey", startMs: START, endMs: END, centroid: null, path: [] }];
    expect(select({ "location.segments": undrawable }, ctx)).toEqual({ status: "empty", reason: "ext.location.empty.noLocation" });
  });

  it("draws one stay as its centroid, and the card opens the day's journey", async () => {
    const tree = await widget([sampleStay(day(0), 8, 11, work)]);
    expect(tree).toMatchObject({ type: "sdk-Card", props: { onPress: { action: "openDetail" }, accessibilityLabel: "Map of where you were in this hour. Opens the day's journey" } });
    expect(all(tree, "sdk-Map").map((m) => m.props.points)).toEqual([[pt(work)]]);
  });

  it("draws one journey as its path", async () => {
    const j = sampleJourney(day(0), 9.25, 9.75, home, work);
    expect(await mapOf([j])).toEqual([j.path.map(pt)]);
  });

  it("draws a stay, a journey and a stay in time order", async () => {
    // 08:00 to 09:00 on the sample day: home until 08:10, the commute, work from 08:40.
    const fragment = sampleFragment(8);
    const data = ready<MapData>(location.widgets[0]!.select({ "location.segments": asCapabilityRows(sampleDays(fragment.startMs), fragment) }, { ...ctx, ...fragment }));
    expect(data.stays.map((s) => s.centroid)).toEqual([work, home]); // longest first: 20 min at work, 10 at home
    expect(data.journeys).toHaveLength(1);
    expect(data.points).toEqual([pt(home), ...samplePath(home, work).map(pt), pt(work)]);
  });

  it("keeps the six longest stays and the six longest journeys, as today's thumbnail does", () => {
    const stays = Array.from({ length: 8 }, (_, i) => ({
      kind: "stay", startMs: START + i * 60_000, endMs: START + i * 60_000 + (i + 1) * 30_000,
      centroid: { latitude: 0.001 * i, longitude: 0.002 }, path: [],
    }));
    const journeys = Array.from({ length: 8 }, (_, i) => ({
      kind: "journey", startMs: START + 30 * 60_000 + i * 60_000, endMs: START + 31 * 60_000 + i * 60_000,
      centroid: null, path: [{ latitude: 0, longitude: 0 }, { latitude: 0.001 * (i + 1), longitude: 0 }],
    }));
    const data = mapForHour([...stays, ...journeys], { startMs: START, endMs: END })!;
    expect(MAX_STAYS).toBe(6);
    expect(MAX_JOURNEYS).toBe(6);
    expect(data.stays.map((s) => s.centroid.latitude)).toEqual([7, 6, 5, 4, 3, 2].map((i) => 0.001 * i));
    expect(data.journeys.map((j) => j.path[1]!.latitude)).toEqual([8, 7, 6, 5, 4, 3].map((i) => 0.001 * i));
    expect(data.journeys[0]!.distanceM).toBeCloseTo(pathLengthM(journeys[7]!.path), 6);
    expect(data.journeys[0]!.distanceM).toBeGreaterThan(880);
    // The map draws exactly what was kept: 6 centroids and 6 two-point paths, in time order.
    expect(data.points).toHaveLength(6 + 12);
    expect(data.points[0]).toEqual({ lat: 0.002, lng: 0.002 });
  });

  it("ignores malformed rows rather than drawing a wrong place", () => {
    const raw = [
      null, 4, { kind: "visit", startMs: START, endMs: END },
      { kind: "stay", startMs: START, endMs: START - 1, centroid: home },
      { kind: "stay", startMs: START, endMs: END, centroid: { latitude: 91, longitude: 0 } },
      { kind: "journey", startMs: START, endMs: END, path: [{ latitude: "0", longitude: 0 }, { latitude: Number.NaN, longitude: 0 }] },
    ];
    expect(mapForHour(raw, { startMs: START, endMs: END })).toBeNull();
  });

  it("a tap on the card, or on the engine's chrome, opens the journey sheet on the fragment's day", async () => {
    const h = host(DAYS);
    const card = (await render(h.renderWidget("map", { ctx })))!;
    const { outcome, detail } = h.pressWidget("map", ctx, card.props.onPress);
    expect(outcome).toEqual({ kind: "openDetail", params: undefined });
    expect(detail!.context).toMatchObject({ timesliceId: "t1", windowStartMs: START, windowEndMs: END });
    expect(ready<JourneyData>(detail!.state).dayOffset).toBe(0);
    expect(h.pressWidget("map", ctx).outcome).toEqual({ kind: "openDetail", params: undefined });
    expect(h.issues).toEqual([]);
  });

  it("is absent while 'Show the map on a fragment' is off, and back when it is on", async () => {
    const h = host(DAYS);
    expect(h.preferences).toEqual({ showMap: true });
    h.setPreference("showMap", false);
    expect(h.gates.widgets.has("map")).toBe(true);
    expect(h.renderWidget("map", { ctx })).toBeNull();
    expect(h.renderWidget("map", { ctx, mode: "sample" })).toBeNull();
    expect(h.pressWidget("map", ctx).outcome).toEqual({ kind: "ignored" });
    h.setPreference("showMap", true);
    expect(await render(h.renderWidget("map", { ctx }))).toMatchObject({ type: "sdk-Card" });
    expect(await widget(DAYS, { preferences: { showMap: false } })).toBeNull();
  });

  it("is absent without the location grant, and quiet with the engine's reason when Cadence turns it off", async () => {
    expect(await widget(DAYS, { granted: [] })).toBeNull();
    expect(await widget(DAYS, { disabled: true })).toMatchObject({ type: "sdk-Empty", props: { reasonKey: "unavailable.disabled" } });
  });

  it("draws sample mode from synthetic fixtures, and a tap there does nothing", async () => {
    const h = host([]);
    const tree = await render(h.renderWidget("map", { ctx, mode: "sample", seed: 0 }));
    expect(all(tree, "sdk-Map")[0]!.props.points).toEqual(ready<MapData>(mapFixtures(0, "half")).points);
    expect(h.pressWidget("map", ctx, { action: "openDetail" }, "sample").outcome).toEqual({ kind: "ignored" });
    expect(h.details).toEqual([]);
  });
});

/** The sheet as a tap on the widget opens it, or with any params a `setParams` could set. */
const open = (params?: unknown, segments: SampleSegment[] = DAYS, o: Opts = {}, c = ctx) => host(segments, o).openDetail({ context: c, params });
const journey = (d: { state: WidgetState<unknown> }) => ready<JourneyData>(d.state);
const kinds = (j: JourneyData) => j.segments.map((s) => s.kind);
const hourOf = (ms: number) => new Date(ms).getHours() + new Date(ms).getMinutes() / 60;

describe("journey sheet", () => {
  it("opens on the fragment's day, with the fragment's segment in focus and on the map", async () => {
    const d = open();
    expect(d.queries).toEqual([{ capability: "location.segments", params: { days: 1 } }]);
    const j = journey(d);
    expect(j.dayStartMs).toBe(startOfLocalDay(START));
    // The night at home, the commute, work (09:00 is here), lunch and back, then work until now: 18:00 is not there yet.
    expect(kinds(j)).toEqual(["stay", "journey", "stay", "journey", "stay", "journey", "stay"]);
    expect(j.focus).toBe(2);
    expect(j.segments.map((s) => s.inFragment)).toEqual([false, false, true, false, false, false, false]);
    expect(j.segments.at(-1)!.endMs).toBe(NOW);
    const tree = await render(d.element());
    expect(all(tree, "sdk-Map").map((m) => m.props.points)).toEqual([[pt(work)]]);
    const rows = all(tree, "sdk-Row").map((r) => r.props as { title: string; detail: string; color?: string });
    expect(rows.map((r) => r.title)).toEqual(["Stay", "Journey", "Stay", "Journey", "Stay", "Journey", "Stay"]);
    expect(rows[2]).toEqual({
      title: "Stay",
      detail: `${fakeFormat.time(localTime(START, 8 + 40 / 60))} – ${fakeFormat.time(localTime(START, 12))} · 200 min · This hour`,
      color: "accent",
    });
    expect(rows.filter((r) => r.color === "accent")).toHaveLength(1);
    expect(texts(tree)).toEqual([fakeFormat.date(startOfLocalDay(START)), "Stay"]);
  });

  it("uses local days and hours, DST days included", () => {
    for (let o = -3; o <= -1; o++) {
      const j = journey(open({ dayOffset: o }));
      expect(j.dayStartMs).toBe(startOfLocalDay(START, o));
      expect(j.segments.map((s) => hourOf(s.startMs))).toEqual([0, 8 + 10 / 60, 8 + 40 / 60, 12, 12.25, 13, 13.25, 18, 18 + 40 / 60]);
      expect(j.segments.at(-1)!.endMs).toBe(startOfLocalDay(START, o + 1));
    }
    if (process.env.TZ === "America/New_York") expect(startOfLocalDay(START, -1) - startOfLocalDay(START, -2)).toBe(23 * HOUR);
  });

  it("steps through the segments of a day, then on to the next day, and stops at the last one before now", async () => {
    const d = open({ dayOffset: -1, segment: 0 });
    expect(d.queries).toEqual([{ capability: "location.segments", params: { days: 2 } }]);
    const seen: [number, number][] = [];
    for (;;) {
      const j = journey(d);
      seen.push([j.dayOffset, j.focus!]);
      const next = await button(d, "Next segment");
      if (next.disabled) break;
      expect(d.press(next.onPress).kind).toBe("setParams");
    }
    // The night at home ends 9 March and begins 10 March: it is stepped onto once.
    expect(seen).toEqual([...Array.from({ length: 9 }, (_, i) => [-1, i]), ...Array.from({ length: 6 }, (_, i) => [0, i + 1])]);
    expect(journey(d).nextSegment).toBeNull();
    // The focused segment is the one on the map: the last, work until now.
    expect(all(await render(d.element()), "sdk-Map")[0]!.props.points).toEqual([pt(work)]);
  });

  it("steps back from a day's first segment to the day before's last", async () => {
    // 10 March begins with the night that began on 9 March: back is 9 March's ride home.
    const d = open({ dayOffset: 0, segment: 0 });
    const prev = await button(d, "Previous segment");
    expect(d.press(prev.onPress)).toEqual({ kind: "setParams", params: { dayOffset: -1, segment: -2 } });
    const j = journey(d);
    expect([j.dayOffset, j.focus, j.segments[j.focus!]!.kind]).toEqual([-1, 7, "journey"]);
    expect(j.segments[j.focus!]!.points).toEqual(samplePath(work, home).map(pt));
    expect(d.press((await button(d, "Previous segment")).onPress)).toEqual({ kind: "setParams", params: { dayOffset: -1, segment: 6 } });
    // A day that begins with its own first segment: back is the whole last one of the day before.
    const own = [...sampleDay(day(-1)).slice(0, -1), sampleStay(day(-1), 18 + 40 / 60, 23, home), sampleStay(day(0), 6, 9, home)];
    expect(journey(open({ dayOffset: 0, segment: 0 }, own)).previousSegment).toEqual({ dayOffset: -1, segment: -1 });
    expect(journey(open({ dayOffset: -1, segment: -1 }, own)).segments.at(-1)!.kind).toBe("stay");
  });

  it("never lands on a segment across midnight twice", () => {
    const night = [sampleJourney(day(-1), 20, 21, work, home), sampleStay(day(-1), 21, 24 + 7, home), sampleJourney(day(0), 7, 7.5, home, lunch)];
    const today = journey(open({ dayOffset: 0, segment: 0 }, night));
    expect(kinds(today)).toEqual(["stay", "journey"]);
    expect(hourOf(today.segments[0]!.startMs)).toBe(0); // cut to the day
    expect(today.previousSegment).toEqual({ dayOffset: -1, segment: -2 });
    const yesterday = journey(open(today.previousSegment, night));
    expect([yesterday.focus, kinds(yesterday)]).toEqual([0, ["journey", "stay"]]);
    const last = journey(open({ dayOffset: -1, segment: -1 }, night));
    expect(last.nextSegment).toEqual({ dayOffset: 0, segment: 1 });
  });

  it("steps back one day at a time to six days before the fragment's day, then stops", async () => {
    const week = sampleDays(day(0), 7);
    const h = host(week);
    const d = h.pressWidget("map", ctx).detail!;
    expect((await button(d, "Next day")).disabled).toBe(true);
    for (let i = 1; i <= 6; i++) {
      const prev = await button(d, "Previous day");
      expect(prev.disabled).toBe(false);
      expect(d.press(prev.onPress)).toEqual({ kind: "setParams", params: { dayOffset: -i } });
      expect(d.queries).toEqual([{ capability: "location.segments", params: { days: i + 1 } }]);
      expect(journey(d)).toMatchObject({ dayOffset: -i, dayStartMs: startOfLocalDay(START, -i), focus: 0 });
      expect(journey(d).segments).toHaveLength(9);
    }
    const prev = await button(d, "Previous day");
    expect(prev.disabled).toBe(true);
    d.press(prev.onPress);
    expect(d.params).toEqual({ dayOffset: MIN_DAY_OFFSET });
    expect(MIN_DAY_OFFSET).toBe(-6);
    for (let i = 5; i >= 0; i--) d.press((await button(d, "Next day")).onPress);
    expect(d.params).toEqual({ dayOffset: 0 });
    expect(journey(d).focus).toBe(2); // back on the fragment's day: the fragment's segment again
    expect(h.issues).toEqual([]);
  });

  it("clamps any day it is given to the seven days, never after the fragment's day", () => {
    for (const [asked, got] of [[-50, -6], [-7, -6], [3, 0], [1, 0], [-2.7, -2], [Number.NaN, 0], ["-1", 0], [null, 0]] as const) {
      expect(normalizeParams({ dayOffset: asked }).dayOffset).toBe(got);
      expect(daysFor({ dayOffset: asked })).toBe(1 - got);
      expect(journey(open({ dayOffset: asked })).dayOffset).toBe(got);
    }
    expect(stepDay({ dayOffset: -6 }, -1)).toEqual({ dayOffset: -6 });
    expect(stepDay({ dayOffset: 0 }, 1)).toEqual({ dayOffset: 0 });
    expect(normalizeParams({ dayOffset: -1, segment: 2.9 })).toEqual({ dayOffset: -1, segment: 2 });
    expect(journey(open({ dayOffset: -1, segment: 99 })).focus).toBe(8);
    expect(journey(open({ dayOffset: -1, segment: -99 })).focus).toBe(0);
  });

  it("says so on a day with no location, and still steps from it", async () => {
    const sparse = [...sampleDay(day(-3)).slice(0, -1), ...sampleDay(day(0))];
    const d = open({ dayOffset: -1 }, sparse);
    const j = journey(d);
    expect([j.segments, j.focus]).toEqual([[], null]);
    expect(j.previousSegment).toEqual({ dayOffset: -2, segment: -1 });
    expect(j.nextSegment).toEqual({ dayOffset: 0, segment: 0 });
    const tree = await render(d.element());
    expect(texts(tree)).toContain("No location on this day");
    expect(all(tree, "sdk-Map")).toEqual([]);
    expect(all(tree, "sdk-Row")).toEqual([]);
    d.press((await button(d, "Previous segment")).onPress);
    expect(journey(d).segments).toEqual([]); // 8 March is empty too
    d.press((await button(d, "Previous segment")).onPress);
    expect(journey(d)).toMatchObject({ dayOffset: -3, focus: 6 });
    expect(journey(d).segments).toHaveLength(7);
  });

  it("opened from a fragment three days ago, shows that day and never a later one", () => {
    // 09:00 local on 7 March: across the US spring-forward, so not 72 hours before START.
    const old = { ...ctx, startMs: new Date(2026, 2, 7, 9).getTime(), endMs: new Date(2026, 2, 7, 10).getTime() };
    const segs = [...sampleDays(day(-3)), sampleStay(day(-2), 9, 10, lunch), sampleStay(day(0), 9, 10, lunch)];
    const j = journey(open(undefined, segs, {}, old));
    expect(j.dayStartMs).toBe(startOfLocalDay(START, -3));
    expect(j.segments).toHaveLength(9);
    expect(j.focus).toBe(2);
    expect(j.segments.every((s) => s.endMs <= startOfLocalDay(START, -2))).toBe(true);
    const last = journey(open({ dayOffset: 0, segment: -1 }, segs, {}, old));
    expect([last.focus, last.nextSegment, last.canStepForward]).toEqual([8, null, false]);
  });

  it("is the engine's quiet state when there is nothing at all", async () => {
    expect(open(undefined, []).state).toEqual({ status: "empty", reason: "no-data" });
    expect(await render(open(undefined, []).element())).toMatchObject({ type: "sdk-Empty", props: { reasonKey: "no-data" } });
    const sheet = location.detailSheet!;
    expect(sheet.select({}, open().context, undefined)).toEqual({ status: "empty", reason: "ext.location.detail.journey.none" });
    expect(journey({ state: sheet.select({ "location.segments": [] }, open().context, undefined) }).segments).toEqual([]);
  });

  it("renders sample mode from synthetic fixtures, and a press there does nothing", async () => {
    const d = host([]).openDetail({ context: ctx, mode: "sample", seed: 1 });
    const j = journey(d);
    expect(j.dayStartMs).toBe(startOfLocalDay(sampleFragment().startMs));
    expect(kinds(j)).toHaveLength(9);
    expect(j.segments[j.focus!]!.inFragment).toBe(true);
    expect(d.press((await button(d, "Previous day")).onPress)).toEqual({ kind: "ignored" });
    expect(d.params).toBeUndefined();
  });
});

describe("fixtures", () => {
  const points = (segs: SampleSegment[]) => segs.flatMap((s) => [...(s.centroid ? [s.centroid] : []), ...s.path]);

  it("are synthetic: every point is open sea within 0.1 degree of 0° N, 0° E", () => {
    const all = points(sampleDays(sampleFragment().startMs, 2));
    expect(all.length).toBeGreaterThan(40);
    for (const p of all) {
      expect(Math.abs(p.latitude)).toBeLessThan(0.1);
      expect(Math.abs(p.longitude)).toBeLessThan(0.1);
    }
  });

  it("are deterministic and rotate through four hours", () => {
    expect(mapFixtures(3, "half")).toEqual(mapFixtures(3, "half"));
    const hours = [0, 1, 2, 3, 4].map((s) => ready<MapData>(mapFixtures(s, "half")).journeys.length);
    expect(hours).toEqual([1, 1, 1, 1, 1]);
    for (let s = 0; s < 4; s++) expect(ready<JourneyData>(journeyFixtures(s)).segments).toHaveLength(9);
  });

  it("feed the widget and the sheet through the same logic as live data", () => {
    const fragment = sampleFragment(12);
    const rows = asCapabilityRows(sampleDays(fragment.startMs), fragment);
    expect(mapForHour(rows, fragment)).toEqual(ready(mapFixtures(1, "half")));
    const live = journeyForDay(asCapabilityRows(sampleDays(fragment.startMs), { startMs: startOfLocalDay(fragment.startMs), endMs: startOfLocalDay(fragment.startMs, 1) }), fragment, { dayOffset: 0 });
    expect(live).toEqual(ready(journeyFixtures(1)));
  });
});
