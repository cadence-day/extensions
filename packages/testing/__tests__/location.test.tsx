import { describe, expect, it } from "vitest";
import { act, create, type ReactTestRendererJSON } from "react-test-renderer";
import type { ReactElement } from "react";
import { normalizeMapProps, startOfLocalDay, type LocationSegment } from "@cadence-day/extensions-sdk";
import hourMap from "../fixtures/hour-map/src/index";
import {
  MAX_LOCATION_SEGMENTS, createFakeFormat, createFakeHost, dominantActivity, fakeFormat, projectLocationSegments,
  type FakeHostOptions, type FakeLocationSegment,
} from "../src/index";

const MIN = 60_000;
const HOUR = 60 * MIN;
/** 09:00 to 10:00 local on a synthetic day; now is 15:00 two days later. */
const START = new Date(2026, 2, 10, 9, 0).getTime();
const END = START + HOUR;
const NOW = new Date(2026, 2, 12, 15, 0).getTime();
const ctx = { timesliceId: "t1", startMs: START, endMs: END, isCurrent: false, activityColor: "#3366cc", activityId: "act-walk" };
const P = (latitude: number, longitude: number) => ({ latitude, longitude });

const stay = (from: number, to: number | null, extra: Partial<FakeLocationSegment> = {}): FakeLocationSegment => ({
  kind: "stay", startMs: START + from * MIN, endMs: to === null ? null : START + to * MIN, centroid: P(0.01, 0.02), path: [], radiusM: 60, ...extra,
});
const journey = (from: number, to: number, extra: Partial<FakeLocationSegment> = {}): FakeLocationSegment => ({
  kind: "journey", startMs: START + from * MIN, endMs: START + to * MIN, centroid: null, path: [P(0, 0), P(0.01, 0.01), P(0.02, 0.02)], distanceM: 3249, ...extra,
});
const walk = [{ activityId: "act-walk", color: "#3366cc", overlapMs: 20 * MIN }];
const work = [{ activityId: "act-work", color: "#aa5500", overlapMs: 40 * MIN }];

type Node = ReactTestRendererJSON;
const render = async (el: ReactElement | null): Promise<Node | null> => {
  if (!el) return null;
  let r!: ReturnType<typeof create>;
  await act(async () => { r = create(el); });
  return r.toJSON() as Node | null;
};
const all = (n: Node | null, type: string): Node[] =>
  !n ? [] : [...(n.type === type ? [n] : []), ...(n.children ?? []).flatMap((c) => (typeof c === "string" ? [] : all(c, type)))];
const host = (segments: FakeLocationSegment[], o: FakeHostOptions = {}) => createFakeHost(hourMap, { now: NOW, sources: { locationSegments: segments }, ...o });
const SPAN = { startMs: START, endMs: END };

describe("location.segments in the fake engine (SDK 1.4.0)", () => {
  it("keeps the newest 24 segments, as the engine does, in start order", () => {
    const many = Array.from({ length: 30 }, (_, i) => stay(i, i + 1));
    const rows = projectLocationSegments(many, { startMs: START, endMs: START + 2 * HOUR }, { precision: "place" });
    expect(MAX_LOCATION_SEGMENTS).toBe(24);
    expect(rows).toHaveLength(24);
    expect(rows[0]!.startMs).toBe(START + 6 * MIN);
    expect(rows.at(-1)!.startMs).toBe(START + 29 * MIN);
  });

  it("adds only the declared fields; segmentTimes keeps the true start and the open end beside the cut span", () => {
    const night = stay(-600, null, { activities: [...walk, ...work] });
    expect(projectLocationSegments([night], SPAN, { precision: "place" })[0]).toEqual({ kind: "stay", startMs: START, endMs: END, centroid: P(0.01, 0.02) });
    const full = projectLocationSegments([night, journey(10, 20, { activities: walk })], SPAN, { precision: "place", fields: ["radius", "distance", "activity", "segmentTimes"] });
    expect(full[0]).toEqual({
      kind: "stay", startMs: START, endMs: END, centroid: P(0.01, 0.02),
      radiusM: 60, distanceM: null, activityId: "act-work", activityColor: "#aa5500", startedAt: START - 600 * MIN, endedAt: null,
    });
    expect(full[1]).toMatchObject({ kind: "journey", radiusM: null, distanceM: 3249, activityId: "act-walk", startedAt: START + 10 * MIN, endedAt: START + 20 * MIN });
    expect(full[1]).not.toHaveProperty("path");
    expect(projectLocationSegments([stay(0, 10)], SPAN, { precision: "path", fields: ["activity"] })[0]).toMatchObject({ path: [], activityId: null, activityColor: null });
    expect(Object.isFrozen(full[0])).toBe(true);
  });

  it("picks the activity with the most overlap, ties to the smaller id", () => {
    expect(dominantActivity([...walk, ...work])!.activityId).toBe("act-work");
    expect(dominantActivity([{ activityId: "b", overlapMs: 5 }, { activityId: "a", overlapMs: 5 }])!.activityId).toBe("a");
    expect(dominantActivity(undefined)).toBeNull();
  });

  it("filters by params.activityId before the cap, only with the activity field declared", () => {
    const segs = [stay(0, 10, { activities: work }), journey(10, 20, { activities: [...work, ...walk] }), stay(20, 30)];
    const scope = { precision: "place" as const, fields: ["activity" as const] };
    expect(projectLocationSegments(segs, SPAN, scope, { activityId: "act-walk" }).map((r) => r.kind)).toEqual(["journey"]);
    expect(projectLocationSegments(segs, SPAN, scope, { activityId: "" })).toHaveLength(3);
    expect(projectLocationSegments(segs, SPAN, { precision: "place" }, { activityId: "act-walk" })).toHaveLength(3);
    const busy = [...Array.from({ length: 30 }, (_, i) => stay(i, i + 1, { activities: work })), stay(0, 1, { activities: walk })];
    expect(projectLocationSegments(busy, SPAN, scope, { activityId: "act-walk" })).toHaveLength(1);
  });
});

describe("a 1.4.0 location extension on the fake host", () => {
  const DAY_SEGS = [
    stay(-600, -60, { activities: work, centroid: P(0.03, 0.03), radiusM: 90 }),
    journey(-60, -30, { activities: work }),
    stay(-30, 30, { activities: walk }),
    journey(30, 50, { activities: walk, distanceM: 850 }),
    stay(24 * 60, 24 * 60 + 30, { activities: walk }),
  ];

  it("the widget asks for the fragment's activity, and draws markers, routes and colours from data", async () => {
    const withWork = [...DAY_SEGS, journey(50, 58, { activities: work })];
    const h = host(withWork);
    const tree = await render(h.renderWidget("map", { ctx }));
    const map = all(tree, "sdk-Map")[0]!.props;
    expect([map.interactive, map.fit]).toEqual([false, "all"]);
    const n = normalizeMapProps(map);
    expect(n.markers.map((m) => [m.radiusM, m.color])).toEqual([[60, "#3366cc"], [null, "#3366cc"]]);
    expect(n.routes).toHaveLength(1);
    // Without an activity on the fragment the engine does not filter: the work journey comes back too.
    const unfiltered = all(await render(host(withWork).renderWidget("map", { ctx: { ...ctx, activityId: null } })), "sdk-Map")[0]!.props;
    expect(normalizeMapProps(unfiltered).routes).toHaveLength(2);
  });

  it("a tap on the widget opens the fullscreen map on the fragment's day", async () => {
    const h = host(DAY_SEGS);
    const card = all(await render(h.renderWidget("map", { ctx })), "sdk-Card")[0]!.props;
    expect(h.pressWidget("map", ctx, card.onPress).outcome).toEqual({ kind: "openFullscreenMap", params: {} });
    expect(h.mapOpens).toEqual([{ surface: "widget", anchorDayMs: startOfLocalDay(START), params: {}, dayStartMs: startOfLocalDay(START) }]);
    expect(h.details).toEqual([]);
    // The chrome still opens the sheet.
    expect(h.pressWidget("map", ctx).outcome).toEqual({ kind: "openDetail", params: undefined });
    expect(h.issues).toEqual([]);
  });

  it("the day sheet gets that whole day, true times and distances; Open map closes it and pushes the map", async () => {
    const h = host(DAY_SEGS);
    const d = h.openDetail({ context: ctx, params: { dayOffset: 0 } });
    const rows = (d.state as { data: { rows: LocationSegment[] } }).data.rows;
    expect(rows.map((r) => r.kind)).toEqual(["stay", "journey", "stay", "journey"]);
    expect(rows[0]!.startMs).toBe(startOfLocalDay(START));
    expect(rows[0]!.startedAt).toBe(START - 600 * MIN);
    const tree = await render(d.element());
    expect(all(tree, "sdk-Row").map((r) => r.props.detail)).toEqual([
      fakeFormat.time(START - 600 * MIN), `${fakeFormat.time(START - 60 * MIN)} · 3.2 km`, fakeFormat.time(START - 30 * MIN), `${fakeFormat.time(START + 30 * MIN)} · 850 m`,
    ]);
    const open = all(tree, "sdk-Button")[0]!.props;
    expect(d.press(open.onPress)).toEqual({ kind: "openFullscreenMap", params: { dayOffset: 0 } });
    expect(d.closed).toBe(true);
    expect(h.mapOpens.at(-1)).toMatchObject({ surface: "detail", params: { dayOffset: 0 }, dayStartMs: startOfLocalDay(START) });
  });

  it("the day window moves with dayOffset and gets each day's own segments, never the newest 24 of the week", () => {
    const busyToday = Array.from({ length: 30 }, (_, i) => stay(24 * 60 + i, 24 * 60 + i + 1));
    const h = host([...DAY_SEGS.slice(0, 4), ...busyToday]);
    const d = h.openDetail({ context: { ...ctx, startMs: START + 24 * HOUR, endMs: END + 24 * HOUR }, params: { dayOffset: -1 } });
    expect(d.queries).toEqual([{ capability: "location.segments", params: { dayOffset: -1 } }]);
    expect((d.state as { data: { rows: unknown[] } }).data.rows).toHaveLength(4);
  });

  it("writes distances in the host's measurement system and passes it as a prop", async () => {
    const h = host(DAY_SEGS, { measurementSystem: "us" });
    expect(h.format.distance!(3249)).toBe("2.0 mi");
    expect(createFakeFormat("uk").distance!(100)).toBe("328 ft");
    const d = h.openDetail({ context: ctx, params: { dayOffset: 0 } });
    expect((d.element() as ReactElement<{ measurementSystem: string }>).props.measurementSystem).toBe("us");
    expect(all(await render(d.element()), "sdk-Row")[3]!.props.detail).toContain("0.5 mi");
    expect((h.renderWidget("map", { ctx }) as ReactElement<{ measurementSystem: string }>).props.measurementSystem).toBe("us");
  });

  it("openFullscreenMap is invalid without the location grant, and ignored in sample mode", async () => {
    const press = { action: "openFullscreenMap" };
    const h = host(DAY_SEGS, { granted: [] });
    expect(h.renderWidget("map", { ctx })).toBeNull();
    expect(h.pressWidget("map", ctx, press).outcome).toEqual({ kind: "invalid" });
    expect(h.issues).toEqual(["press-invalid"]);
    const s = host(DAY_SEGS);
    expect(s.pressWidget("map", ctx, press, "sample").outcome).toEqual({ kind: "ignored" });
    expect(s.mapOpens).toEqual([]);
  });
});
