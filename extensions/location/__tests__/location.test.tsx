import { describe, expect, it } from "vitest";
import { act, create, type ReactTestRendererJSON } from "react-test-renderer";
import type { ReactElement } from "react";
import { mapFit, normalizeMapProps, startOfLocalDay, type WidgetState } from "@cadence-day/extensions-sdk";
import { createFakeFormat, createFakeHost, fakeFormat, type FakeHostOptions } from "@cadence-day/extensions-testing";
import location, {
  MAX_JOURNEYS, MAX_STAYS, MIN_DAY_OFFSET, emptyDayNav, journeyForDay, mapForHour, normalizeParams, pathLengthM, segmentDetail, stepDay,
  type JourneyData, type LatLng, type MapData,
} from "../src/index";
import {
  SAMPLE_ACTIVITIES, SAMPLE_PLACES, asCapabilityRows, journeyFixtures, localTime, mapFixtures, sampleDay, sampleDays, sampleFragment,
  sampleJourney, samplePath, sampleStay, type SampleSegment,
} from "../src/fixtures";

const HOUR = 3_600_000;
/** 09:00 to 10:00 local on 10 March 2026, two days after the US spring-forward. */
const START = new Date(2026, 2, 10, 9, 0).getTime();
const END = START + HOUR;
/** 15:00 the same day: anything later is not there yet. */
const NOW = new Date(2026, 2, 10, 15, 0).getTime();
/** A fragment with no activity: the engine does not filter by one. */
const ctx = { timesliceId: "t1", startMs: START, endMs: END, isCurrent: false, activityColor: "#3366cc", activityId: null };
/** Any instant on the day `d` days from 10 March. */
const day = (d: number) => new Date(2026, 2, 10 + d, 12).getTime();
const { home, work, lunch } = SAMPLE_PLACES;
const pt = (p: LatLng) => ({ lat: p.latitude, lng: p.longitude });

type Opts = Pick<FakeHostOptions, "preferences" | "granted" | "disabled" | "measurementSystem">;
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
const widget = (segments: SampleSegment[], o: Opts = {}, c = ctx) => render(host(segments, o).renderWidget("map", { ctx: c }));
const mapProps = async (segments: SampleSegment[], c = ctx) => all(await widget(segments, {}, c), "sdk-Map").map((m) => m.props);
const button = async (d: { element(): ReactElement }, label: string) =>
  all(await render(d.element()), "sdk-Button").find((b) => b.props.label === label)!.props as { onPress: unknown; disabled?: boolean };

describe("map widget", () => {
  it("is quiet when the fragment has no location", async () => {
    // Nothing came back: the engine's own quiet state, select is never called.
    expect(await widget([])).toMatchObject({ type: "sdk-Empty", props: { reasonKey: "no-data" } });
    // Segments before and after the fragment are outside its window.
    const around = [sampleStay(day(0), 6, 9, home), sampleStay(day(0), 10, 11, work), sampleStay(day(-1), 9, 10, work)];
    expect(await widget(around)).toMatchObject({ type: "sdk-Empty", props: { reasonKey: "no-data" } });
    // Rows with nothing drawable: the extension's reason, which the sheet shows as nothing.
    const select = location.widgets[0]!.select;
    expect(select({ "location.segments": [] }, ctx)).toEqual({ status: "empty", reason: "ext.location.empty.noLocation" });
    const undrawable = [{ kind: "stay", startMs: START, endMs: END, centroid: null, path: [] }, { kind: "journey", startMs: START, endMs: END, centroid: null, path: [] }];
    expect(select({ "location.segments": undrawable }, ctx)).toEqual({ status: "empty", reason: "ext.location.empty.noLocation" });
  });

  it("draws one stay as a marker with its radius, still and fitted, in the fragment's activity colour", async () => {
    const tree = await widget([sampleStay(day(0), 8, 11, work)]);
    expect(tree).toMatchObject({ type: "sdk-Stack" });
    const [map] = all(tree, "sdk-Map");
    expect(map!.props).toEqual({ markers: [{ ...pt(work), radiusM: 60, color: "activity" }], routes: [], interactive: false, fit: "all" });
    // The camera frames the stay's circle, never closer than 300 m, as today's thumbnail.
    const fit = mapFit(normalizeMapProps(map!.props))!;
    expect(fit.center.lat).toBeCloseTo(work.latitude, 9);
    expect(fit.spanM).toBe(300);
  });

  it("draws one journey as a route with a marker at its end", async () => {
    const j = sampleJourney(day(0), 9.25, 9.75, home, work);
    expect(await mapProps([j])).toEqual([{ markers: [{ ...pt(work), color: "activity" }], routes: [{ points: j.path.map(pt), color: "activity" }], interactive: false, fit: "all" }]);
  });

  it("ranks stays by their own length, not the part inside the fragment", () => {
    // 08:00 to 09:00 on the sample day: home since 18:40 the day before (13.5 h), the commute, work from 08:40 (3 h 20).
    const fragment = sampleFragment(8);
    const data = ready<MapData>(location.widgets[0]!.select({ "location.segments": asCapabilityRows(sampleDays(fragment.startMs), fragment) }, { ...ctx, ...fragment }));
    expect(data.stays.map((s) => s.centroid)).toEqual([home, work]);
    expect(data.stays[0]!.durationMs).toBe(localTime(fragment.startMs, 8 + 10 / 60) - localTime(startOfLocalDay(fragment.startMs, -1), 18 + 40 / 60));
    expect(data.journeys).toHaveLength(1);
    expect(data.markers).toEqual([
      { ...pt(home), radiusM: 60, color: "activity" }, { ...pt(work), radiusM: 60, color: "activity" }, { ...pt(work), color: "activity" },
    ]);
    expect(data.routes).toEqual([{ points: samplePath(home, work).map(pt), color: "activity" }]);
  });

  it("keeps the six longest stays and the six longest journeys by stored distance, as today's thumbnail does", () => {
    const stays = Array.from({ length: 8 }, (_, i) => ({
      kind: "stay", startMs: START + i * 60_000, endMs: START + i * 60_000 + (i + 1) * 30_000,
      centroid: { latitude: 0.001 * i, longitude: 0.002 }, path: [], radiusM: 40,
    }));
    // The stored distance wins over the capped path's length: the shortest path claims the longest distance.
    const journeys = Array.from({ length: 8 }, (_, i) => ({
      kind: "journey", startMs: START + 30 * 60_000 + i * 60_000, endMs: START + 31 * 60_000 + i * 60_000,
      centroid: null, path: [{ latitude: 0, longitude: 0 }, { latitude: 0.001 * (8 - i), longitude: 0 }], distanceM: 1000 * (i + 1),
    }));
    const data = mapForHour([...stays, ...journeys], { startMs: START, endMs: END })!;
    expect([MAX_STAYS, MAX_JOURNEYS]).toEqual([6, 6]);
    expect(data.stays.map((s) => s.centroid.latitude)).toEqual([7, 6, 5, 4, 3, 2].map((i) => 0.001 * i));
    expect(data.journeys.map((j) => j.distanceM)).toEqual([8000, 7000, 6000, 5000, 4000, 3000]);
    // Without a stored distance, the path's length.
    const { distanceM: _drop, ...noStored } = journeys[0]!;
    void _drop;
    expect(mapForHour([noStored], { startMs: START, endMs: END })!.journeys[0]!.distanceM).toBeCloseTo(pathLengthM(noStored.path), 6);
    // 6 markers with circles, 6 routes each with an end marker.
    expect(data.markers.filter((m) => m.radiusM === 40)).toHaveLength(6);
    expect([data.markers.length, data.routes.length]).toEqual([12, 6]);
  });

  it("ignores malformed rows rather than drawing a wrong place", () => {
    const raw = [
      null, 4, { kind: "visit", startMs: START, endMs: END },
      { kind: "stay", startMs: START, endMs: START - 1, centroid: home },
      { kind: "stay", startMs: START, endMs: END, centroid: { latitude: 91, longitude: 0 } },
      { kind: "journey", startMs: START, endMs: END, path: [{ latitude: "0", longitude: 0 }, { latitude: Number.NaN, longitude: 0 }] },
    ];
    expect(mapForHour(raw, { startMs: START, endMs: END })).toBeNull();
    // A radius or distance that is not a positive number is dropped, not drawn.
    const odd = mapForHour([{ kind: "stay", startMs: START, endMs: END, centroid: home, radiusM: -3, startedAt: END }], { startMs: START, endMs: END })!;
    expect(odd.markers).toEqual([{ ...pt(home), color: "activity" }]);
    expect(odd.stays[0]!.startedAt).toBe(START); // a true start after the cut one is ignored
  });

  it("asks for the fragment's own activity, as today's thumbnail filters to it", async () => {
    const fragment = sampleFragment(8);
    const withActivity = { ...ctx, ...fragment, activityId: SAMPLE_ACTIVITIES.move.activityId };
    expect(location.widgets[0]!.request(withActivity)).toEqual([{ capability: "location.segments", params: { activityId: "sample-commute" } }]);
    expect(location.widgets[0]!.request(ctx)).toEqual([{ capability: "location.segments" }]);
    const h = createFakeHost(location, { now: fragment.endMs + HOUR, sources: { locationSegments: sampleDays(fragment.startMs) } });
    const [map] = all(await render(h.renderWidget("map", { ctx: withActivity })), "sdk-Map");
    expect([map!.props.markers.length, map!.props.routes.length]).toEqual([1, 1]); // the commute only, not home or work
    const [both] = all(await render(h.renderWidget("map", { ctx: { ...withActivity, activityId: null } })), "sdk-Map");
    expect([both!.props.markers.length, both!.props.routes.length]).toEqual([3, 1]);
  });

  it("a tap on the map opens the fullscreen map, as today; Journey and the card chrome open the journey sheet", async () => {
    const h = host(DAYS);
    const tree = (await render(h.renderWidget("map", { ctx })))!;
    const card = all(tree, "sdk-Card")[0]!.props;
    expect(card).toMatchObject({ onPress: { action: "openFullscreenMap" }, accessibilityLabel: "Map of where you were during this fragment. Opens the full map" });
    expect(h.pressWidget("map", ctx, card.onPress)).toEqual({ outcome: { kind: "openFullscreenMap", params: {} } });
    expect(h.mapOpens).toEqual([{ surface: "widget", anchorDayMs: startOfLocalDay(START), params: {}, dayStartMs: startOfLocalDay(START) }]);
    expect(h.details).toEqual([]);
    const journeyButton = all(tree, "sdk-Button").find((b) => b.props.label === "Journey")!.props;
    const { outcome, detail } = h.pressWidget("map", ctx, journeyButton.onPress);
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
    expect(await render(h.renderWidget("map", { ctx }))).toMatchObject({ type: "sdk-Stack" });
    expect(await widget(DAYS, { preferences: { showMap: false } })).toBeNull();
  });

  it("is absent without the location grant, where the map press is refused, and quiet with the engine's reason when Cadence turns it off", async () => {
    expect(await widget(DAYS, { granted: [] })).toBeNull();
    const h = host(DAYS, { granted: [] });
    expect(h.pressWidget("map", ctx, { action: "openFullscreenMap" }).outcome).toEqual({ kind: "invalid" });
    expect(await widget(DAYS, { disabled: true })).toMatchObject({ type: "sdk-Empty", props: { reasonKey: "unavailable.disabled" } });
  });

  it("draws sample mode from synthetic fixtures, and a tap there does nothing", async () => {
    const h = host([]);
    const tree = await render(h.renderWidget("map", { ctx, mode: "sample", seed: 0 }));
    const fixture = ready<MapData>(mapFixtures(0, "half"));
    expect(all(tree, "sdk-Map")[0]!.props).toMatchObject({ markers: fixture.markers, routes: fixture.routes });
    expect(h.pressWidget("map", ctx, { action: "openFullscreenMap" }, "sample").outcome).toEqual({ kind: "ignored" });
    expect(h.pressWidget("map", ctx, { action: "openDetail" }, "sample").outcome).toEqual({ kind: "ignored" });
    expect([h.details, h.mapOpens]).toEqual([[], []]);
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
    expect(d.queries).toEqual([{ capability: "location.segments", params: { dayOffset: 0 } }]);
    const j = journey(d);
    expect(j.dayStartMs).toBe(startOfLocalDay(START));
    // The night at home, the commute, work (09:00 is here), lunch and back, then work until now: 18:00 is not there yet.
    expect(kinds(j)).toEqual(["stay", "journey", "stay", "journey", "stay", "journey", "stay"]);
    expect(j.focus).toBe(2);
    expect(j.segments.map((s) => s.inFragment)).toEqual([false, false, true, false, false, false, false]);
    expect(j.segments.at(-1)!.endMs).toBe(NOW);
    const tree = await render(d.element());
    expect(all(tree, "sdk-Map").map((m) => m.props)).toEqual([{ markers: [{ ...pt(work), radiusM: 60, color: SAMPLE_ACTIVITIES.work.color }], routes: [], fit: "all" }]);
    const rows = all(tree, "sdk-Row").map((r) => r.props as { title: string; detail: string; swatch: string | null; color?: string });
    expect(rows.map((r) => r.title)).toEqual(["Stay", "Journey", "Stay", "Journey", "Stay", "Journey", "Stay"]);
    expect(rows[2]).toEqual({
      title: "Stay",
      detail: `${fakeFormat.time(localTime(START, 8 + 40 / 60))} – ${fakeFormat.time(localTime(START, 12))} · 200 min · This fragment`,
      swatch: SAMPLE_ACTIVITIES.work.color,
      color: "accent",
    });
    expect(rows.filter((r) => r.color === "accent")).toHaveLength(1);
    expect(rows[1]!.swatch).toBe(SAMPLE_ACTIVITIES.move.color);
    expect(texts(tree)).toEqual([fakeFormat.date(startOfLocalDay(START)), "Stay"]);
  });

  it("shows each segment's own times and a journey's distance, never a start cut to midnight", async () => {
    const d = open();
    const j = journey(d);
    const night = j.segments[0]!;
    // Home since 18:40 the day before, until 08:10: on this day it starts at midnight, but it is not cut.
    expect(hourOf(night.startMs)).toBe(0);
    expect(night.startedAt).toBe(localTime(startOfLocalDay(START, -1), 18 + 40 / 60));
    const rows = all(await render(d.element()), "sdk-Row").map((r) => r.props.detail as string);
    expect(rows[0]).toBe(`${fakeFormat.time(night.startedAt)} – ${fakeFormat.time(night.endedAt!)} · ${fakeFormat.duration(night.endedAt! - night.startedAt)}`);
    const commute = j.segments[1]!;
    expect(commute.distanceM).toBe(Math.round(pathLengthM(samplePath(home, work))));
    expect(rows[1]).toBe(`${fakeFormat.time(commute.startedAt)} – ${fakeFormat.time(commute.endedAt!)} · 30 min · ${fakeFormat.distance!(commute.distanceM!)}`);
    expect(rows[1]).toMatch(/ · \d\.\d km$/);
    // A segment still open has no end of its own: the row ends at the cut, now.
    const openStay = { ...sampleStay(day(0), 13.25, 14, work), endMs: null };
    const live = journey(open(undefined, [...sampleDay(day(0)).slice(0, 5), openStay]));
    expect([live.segments.at(-1)!.endedAt, live.segments.at(-1)!.endMs]).toEqual([null, NOW]);
    expect(segmentDetail(live.segments.at(-1)!, fakeFormat, (k, v) => `${k}${JSON.stringify(v ?? {})}`)).toContain(fakeFormat.time(NOW));
  });

  it("writes distances in the user's units: miles in the US and the UK", async () => {
    for (const system of ["us", "uk"] as const) {
      const d = open(undefined, DAYS, { measurementSystem: system });
      const commute = journey(d).segments[1]!;
      const detail = all(await render(d.element()), "sdk-Row")[1]!.props.detail as string;
      expect(detail.endsWith(` · ${createFakeFormat(system).distance!(commute.distanceM!)}`)).toBe(true);
      expect(detail).toMatch(/ · \d\.\d mi$/);
    }
    // A host without format.distance (a 1.3 engine): the row leaves the distance out.
    const s = journey(open()).segments[1]!;
    expect(segmentDetail(s, { ...fakeFormat, distance: undefined }, (k) => k)).not.toContain("km");
  });

  it("uses local days and hours, DST days included", () => {
    for (let o = -3; o <= -1; o++) {
      const d = open({ dayOffset: o });
      expect(d.queries).toEqual([{ capability: "location.segments", params: { dayOffset: o } }]);
      const j = journey(d);
      expect(j.dayStartMs).toBe(startOfLocalDay(START, o));
      expect(j.segments.map((s) => hourOf(s.startMs))).toEqual([0, 8 + 10 / 60, 8 + 40 / 60, 12, 12.25, 13, 13.25, 18, 18 + 40 / 60]);
      expect(j.segments.at(-1)!.endMs).toBe(startOfLocalDay(START, o + 1));
      expect(hourOf(j.segments.at(-1)!.endedAt!)).toBe(8 + 10 / 60);
    }
    if (process.env.TZ === "America/New_York") expect(startOfLocalDay(START, -1) - startOfLocalDay(START, -2)).toBe(23 * HOUR);
  });

  it("gets each day whole, however busy the days after it were (the engine keeps the newest 24 per query)", () => {
    // 30 short stays on 10 March: a lastDays window from 7 March would have lost 7 March to the cap.
    const busy = Array.from({ length: 30 }, (_, i) => sampleStay(day(0), 9 + i / 10, 9 + (i + 1) / 10, i % 2 ? work : lunch));
    const segs = [...sampleDays(day(-3), 1), ...busy];
    const j = journey(open({ dayOffset: -3 }, segs));
    expect(j.segments).toHaveLength(9);
    expect(journey(open({ dayOffset: 0 }, segs)).segments).toHaveLength(24);
  });

  it("steps through the segments of a day, then on to the next day, and stops at the last one before now", async () => {
    const d = open({ dayOffset: -1, segment: 0 });
    const seen: [number, number][] = [];
    for (;;) {
      const j = journey(d);
      seen.push([j.dayOffset, j.focus!]);
      const next = await button(d, "Next segment");
      if (next.disabled) break;
      expect(d.press(next.onPress).kind).toBe("setParams");
    }
    // The night at home ends 10 March and begins 9 March: it is stepped onto once.
    expect(seen).toEqual([...Array.from({ length: 9 }, (_, i) => [-1, i]), ...Array.from({ length: 6 }, (_, i) => [0, i + 1])]);
    expect(journey(d).nextSegment).toBeNull();
    // The focused segment is the one on the map: the last, work until now.
    expect(all(await render(d.element()), "sdk-Map")[0]!.props.markers).toEqual([{ ...pt(work), radiusM: 60, color: SAMPLE_ACTIVITIES.work.color }]);
  });

  it("steps back from a day's first segment to the day before's last", async () => {
    // 10 March begins with the night that began on 9 March: back is 9 March's ride home.
    const d = open({ dayOffset: 0, segment: 0 });
    const prev = await button(d, "Previous segment");
    expect(d.press(prev.onPress)).toEqual({ kind: "setParams", params: { dayOffset: -1, segment: -2 } });
    const j = journey(d);
    expect([j.dayOffset, j.focus, j.segments[j.focus!]!.kind]).toEqual([-1, 7, "journey"]);
    expect(j.segments[j.focus!]!.shapes.routes).toEqual([{ points: samplePath(work, home).map(pt), color: SAMPLE_ACTIVITIES.move.color }]);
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
    expect(journey(open(last.nextSegment, night)).segments[1]!.kind).toBe("journey");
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
      expect(d.queries).toEqual([{ capability: "location.segments", params: { dayOffset: -i } }]);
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
      const d = open({ dayOffset: asked }, sampleDays(day(0), 7));
      expect(d.queries).toEqual([{ capability: "location.segments", params: { dayOffset: got } }]);
      expect(journey(d).dayOffset).toBe(got);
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
    // Nothing came back for 9 March: the engine's empty state, and select is never called.
    expect(d.state).toEqual({ status: "empty", reason: "no-data" });
    const tree = await render(d.element());
    expect(texts(tree)).toEqual(["This day", "No location on this day"]);
    expect(all(tree, "sdk-Empty").map((e) => e.props.reasonKey)).toEqual(["no-data"]);
    expect(all(tree, "sdk-Map")).toEqual([]);
    expect(all(tree, "sdk-Row")).toEqual([]);
    // The buttons come from the params: the same as journeyForDay gives for empty rows.
    const { segments: _s, dayStartMs: _d, ...nav } = journeyForDay([], ctx, { dayOffset: -1 });
    void _s; void _d;
    expect(emptyDayNav({ dayOffset: -1 })).toEqual(nav);
    expect(nav).toMatchObject({ previousSegment: { dayOffset: -2, segment: -1 }, nextSegment: { dayOffset: 0, segment: 0 }, focus: null });
    expect((await button(d, "Previous day")).onPress).toEqual({ action: "setParams", params: { dayOffset: -2 } });
    expect((await button(d, "Next segment")).onPress).toEqual({ action: "setParams", params: { dayOffset: 0, segment: 0 } });
    expect((await button(d, "Open map")).onPress).toEqual({ action: "openFullscreenMap", params: { dayOffset: -1 } });
    d.press((await button(d, "Previous segment")).onPress);
    expect(d.state).toEqual({ status: "empty", reason: "no-data" }); // 8 March is empty too
    d.press((await button(d, "Previous segment")).onPress);
    expect(journey(d)).toMatchObject({ dayOffset: -3, focus: 6 });
    expect(journey(d).segments).toHaveLength(7);
    // And forward again, across both empty days, to 10 March's first.
    d.press((await button(d, "Next segment")).onPress);
    d.press((await button(d, "Next segment")).onPress);
    d.press((await button(d, "Next segment")).onPress);
    expect(journey(d)).toMatchObject({ dayOffset: 0, focus: 0 });
    // At the clamp an empty day has nowhere further to go.
    expect(emptyDayNav({ dayOffset: -6 })).toMatchObject({ canStepBack: false, previousSegment: null });
    expect(emptyDayNav({ dayOffset: 0 })).toMatchObject({ canStepForward: false, nextSegment: null });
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

  it("Open map closes the sheet and opens the engine's fullscreen map on the sheet's day and segment", async () => {
    const h = host(DAYS);
    const d = h.openDetail({ context: ctx, params: { dayOffset: -2, segment: 3 } });
    const openMap = await button(d, "Open map");
    expect(openMap.onPress).toEqual({ action: "openFullscreenMap", params: { dayOffset: -2, segment: 3 } });
    expect(d.press(openMap.onPress)).toEqual({ kind: "openFullscreenMap", params: { dayOffset: -2, segment: 3 } });
    expect(d.closed).toBe(true);
    expect(h.mapOpens).toEqual([{ surface: "detail", anchorDayMs: startOfLocalDay(START), params: { dayOffset: -2, segment: 3 }, dayStartMs: startOfLocalDay(START, -2) }]);
    // On a day with nothing, the day alone.
    const h2 = host([]);
    const empty = h2.openDetail({ context: ctx, params: { dayOffset: -1 } });
    expect(empty.press((await button(empty, "Open map")).onPress)).toEqual({ kind: "openFullscreenMap", params: { dayOffset: -1 } });
    expect(h2.mapOpens[0]!.dayStartMs).toBe(startOfLocalDay(START, -1));
    expect(h.issues).toEqual([]);
  });

  it("is the engine's quiet state when there is nothing at all, with the reason the engine gives", async () => {
    expect(open(undefined, []).state).toEqual({ status: "empty", reason: "no-data" });
    expect(all(await render(open(undefined, []).element()), "sdk-Empty").map((e) => e.props.reasonKey)).toEqual(["no-data"]);
    const off = open(undefined, DAYS, { disabled: true });
    expect(all(await render(off.element()), "sdk-Empty").map((e) => e.props.reasonKey)).toEqual(["unavailable.disabled"]);
    const sheet = location.detailSheet!;
    expect(sheet.select({}, open().context, undefined)).toEqual({ status: "empty", reason: "ext.location.detail.journey.none" });
    expect(journey({ state: sheet.select({ "location.segments": [] }, open().context, undefined) }).segments).toEqual([]);
  });

  it("renders sample mode from synthetic fixtures, and a press there does nothing", async () => {
    const h = host([]);
    const d = h.openDetail({ context: ctx, mode: "sample", seed: 1 });
    const j = journey(d);
    expect(j.dayStartMs).toBe(startOfLocalDay(sampleFragment().startMs));
    expect(kinds(j)).toHaveLength(9);
    expect(j.segments[j.focus!]!.inFragment).toBe(true);
    expect(d.press((await button(d, "Previous day")).onPress)).toEqual({ kind: "ignored" });
    expect(d.press((await button(d, "Open map")).onPress)).toEqual({ kind: "ignored" });
    expect([d.params, d.closed, h.mapOpens]).toEqual([undefined, false, []]);
  });
});

describe("fixtures", () => {
  const points = (segs: SampleSegment[]) => segs.flatMap((s) => [...(s.centroid ? [s.centroid] : []), ...s.path]);

  it("are synthetic: every point is open sea within 0.1 degree of 0° N, 0° E, every activity invented", () => {
    const segs = sampleDays(sampleFragment().startMs, 2);
    const all = points(segs);
    expect(all.length).toBeGreaterThan(40);
    for (const p of all) {
      expect(Math.abs(p.latitude)).toBeLessThan(0.1);
      expect(Math.abs(p.longitude)).toBeLessThan(0.1);
    }
    expect(new Set(segs.flatMap((s) => s.activities!.map((a) => a.activityId)))).toEqual(new Set(Object.values(SAMPLE_ACTIVITIES).map((a) => a.activityId)));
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

  it("read like the fake engine's rows for the same day and fields", () => {
    const fragment = sampleFragment(12);
    const span = { startMs: startOfLocalDay(fragment.startMs), endMs: startOfLocalDay(fragment.startMs, 1) };
    const h = createFakeHost(location, { now: span.endMs + HOUR, sources: { locationSegments: sampleDays(fragment.startMs) } });
    const engine = h.resolve([{ capability: "location.segments", params: { dayOffset: 0 } }], { surface: "detail", anchor: fragment })["location.segments"];
    expect(asCapabilityRows(sampleDays(fragment.startMs), span)).toEqual(engine);
  });
});
