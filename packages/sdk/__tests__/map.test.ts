import { describe, expect, it } from "vitest";
import {
  CAPABILITY_MAX_DAYS, LOCATION_FIELDS, MAP_LIMITS, MAP_MIN_SPAN_M, PRESS_PARAMS_MAX_CHARS, checkFullscreenMapParams, checkPress, distanceParts,
  formatDistance, mapFit, normalizeMapProps, pickUnit, resolvePress, type SdkFormat,
} from "../src/index";

const P = (lat: number, lng: number) => ({ lat, lng });
const line = (n: number, lat = 0) => Array.from({ length: n }, (_, i) => P(lat, i * 0.001));

describe("Map props (SDK 1.4.0)", () => {
  it("draws markers and routes with their colours normalised like Swatch, absent or undrawable as the activity token", () => {
    const m = normalizeMapProps({
      markers: [{ lat: 1, lng: 2, radiusM: 40, color: "#ABC" }, { lat: 3, lng: 4, color: "success" }, { lat: 5, lng: 6, color: "red" }, { lat: 7, lng: 8 }],
      routes: [{ points: [P(0, 0), P(0, 1)], color: "#11223344" }, { points: [P(1, 1), P(1, 2)], color: "url(x)" }],
    });
    expect(m.markers.map((x) => [x.color, x.radiusM])).toEqual([["#aabbcc", 40], ["success", null], ["activity", null], ["activity", null]]);
    expect(m.routes.map((r) => r.color)).toEqual(["#112233", "activity"]);
    expect([m.interactive, m.fit]).toEqual([true, "all"]);
    expect(Object.isFrozen(m) && Object.isFrozen(m.markers[0]) && Object.isFrozen(m.routes[0]!.points)).toBe(true);
  });

  it("keeps 1.0.0's points: one is a marker, two or more one route, ignored beside markers or routes", () => {
    expect(normalizeMapProps({ points: [P(1, 2)] })).toMatchObject({ markers: [{ lat: 1, lng: 2, radiusM: null, color: "activity" }], routes: [] });
    expect(normalizeMapProps({ points: line(3) })).toMatchObject({ markers: [], routes: [{ points: line(3), color: "activity" }] });
    expect(normalizeMapProps({ points: line(3), markers: [] })).toMatchObject({ markers: [], routes: [] });
    expect(normalizeMapProps({ points: line(300) }).routes[0]!.points).toHaveLength(MAP_LIMITS.routePoints);
    expect(normalizeMapProps({ points: [] })).toMatchObject({ markers: [], routes: [] });
  });

  it("drops what it cannot draw: points off the globe or not finite, a route left with one point, a bad radius", () => {
    const m = normalizeMapProps({
      markers: [{ lat: 91, lng: 0 }, { lat: 0, lng: Number.NaN }, { lat: "1", lng: 0 }, null, { lat: 0, lng: 0, radiusM: -5 }, { lat: 0, lng: 0, radiusM: Infinity }],
      routes: [{ points: [P(0, 0), P(0, 181)] }, { points: "x" }, null, { points: [P(0, 0), P(1, 1), P(Number.NaN, 0)] }],
    });
    expect(m.markers).toEqual([{ lat: 0, lng: 0, radiusM: null, color: "activity" }, { lat: 0, lng: 0, radiusM: null, color: "activity" }]);
    expect(m.routes).toEqual([{ points: [P(0, 0), P(1, 1)], color: "activity" }]);
    expect(normalizeMapProps(null)).toEqual({ markers: [], routes: [], interactive: true, fit: "all" });
  });

  it("caps markers and routes at the engine's location caps, and spreads a long route evenly with both ends kept", () => {
    expect(MAP_LIMITS).toEqual({ markers: 24, routes: 24, routePoints: 100 });
    const m = normalizeMapProps({
      markers: Array.from({ length: 30 }, (_, i) => P(0, i * 0.01)),
      routes: [...Array.from({ length: 30 }, () => ({ points: line(2) })), { points: line(2) }],
    });
    expect(m.markers).toHaveLength(24);
    expect(m.markers.at(-1)!.lng).toBeCloseTo(0.23, 10);
    expect(m.routes).toHaveLength(24);
    const long = normalizeMapProps({ routes: [{ points: line(250) }] }).routes[0]!.points;
    expect(long).toHaveLength(100);
    expect([long[0], long.at(-1)]).toEqual([P(0, 0), P(0, 249 * 0.001)]);
  });

  it("is interactive unless it says false, and fits all unless it names markers or routes", () => {
    expect(normalizeMapProps({ interactive: false }).interactive).toBe(false);
    expect(normalizeMapProps({ interactive: "no" }).interactive).toBe(true);
    for (const fit of ["all", "markers", "routes"]) expect(normalizeMapProps({ fit }).fit).toBe(fit);
    expect(normalizeMapProps({ fit: "world" }).fit).toBe("all");
  });
});

describe("mapFit (SDK 1.4.0)", () => {
  it("frames a lone stay by its radius, never closer than 300 m", () => {
    const tight = mapFit(normalizeMapProps({ markers: [{ lat: 0, lng: 0, radiusM: 50 }] }))!;
    expect(tight.center).toEqual({ lat: 0, lng: 0 });
    expect(tight.spanM).toBe(MAP_MIN_SPAN_M);
    const wide = mapFit(normalizeMapProps({ markers: [{ lat: 0, lng: 0, radiusM: 400 }] }))!;
    expect(wide.spanM).toBeCloseTo(800, 6);
    expect(wide.north).toBeCloseTo(400 / 111_320, 12);
  });

  it("frames a route by its points, and a radius where it is, not only the largest", () => {
    const r = mapFit(normalizeMapProps({ routes: [{ points: [P(0, 0), P(0.02, 0)] }] }))!;
    expect(r.spanM).toBeCloseTo(0.02 * 111_320, 6);
    expect(r.center.lat).toBeCloseTo(0.01, 12);
    const both = mapFit(normalizeMapProps({ markers: [{ lat: 0.02, lng: 0, radiusM: 1000 }], routes: [{ points: [P(0, 0), P(0.02, 0)] }] }))!;
    expect(both.north).toBeCloseTo(0.02 + 1000 / 111_320, 12);
    expect(both.south).toBe(0);
  });

  it("fits only markers or only routes when asked, everything when that set is empty, nothing when there is nothing", () => {
    const props = { markers: [{ lat: 0, lng: 0 }], routes: [{ points: [P(1, 0), P(1.1, 0)] }] };
    expect(mapFit(normalizeMapProps({ ...props, fit: "markers" }))!.center).toEqual({ lat: 0, lng: 0 });
    expect(mapFit(normalizeMapProps({ ...props, fit: "routes" }))!.south).toBe(1);
    expect(mapFit(normalizeMapProps({ ...props, fit: "all" }))!.south).toBe(0);
    expect(mapFit(normalizeMapProps({ markers: [{ lat: 0, lng: 0 }], fit: "routes" }))!.center).toEqual({ lat: 0, lng: 0 });
    expect(mapFit(normalizeMapProps({}))).toBeNull();
  });
});

describe("distance (SDK 1.4.0)", () => {
  const number: SdkFormat["number"] = (n, o) => `${n.toFixed(o?.digits ?? 0)}${o?.unit ? ` ${o.unit}` : ""}`;
  const fmt = (m: unknown, system?: string) => formatDistance(m, system, number);

  it("writes metric distances in m, then km with one decimal below 10, then whole km", () => {
    expect([0, 12.4, 849.5, 999.4, 999.6, 1000, 3249, 9_949, 9_950, 12_400, 152_600].map((m) => fmt(m, "metric")))
      .toEqual(["0 m", "12 m", "850 m", "999 m", "1.0 km", "1.0 km", "3.2 km", "9.9 km", "10 km", "12 km", "153 km"]);
  });

  it("writes US and UK distances in ft below 0.1 mi, then mi like km", () => {
    for (const system of ["us", "uk"]) {
      expect([10, 100, 150, 161, 3218.688, 20_000].map((m) => fmt(m, system))).toEqual(["33 ft", "328 ft", "492 ft", "0.1 mi", "2.0 mi", "12 mi"]);
    }
  });

  it("uses the same switch and unit pairs as pickUnit, and is empty for a negative or non-finite value", () => {
    for (const system of ["metric", "us", "uk", undefined, "xx"]) {
      expect(distanceParts(5, system)!.unit).toBe(pickUnit({ metric: "m", imperial: "ft" }, system));
      expect(distanceParts(50_000, system)!.unit).toBe(pickUnit({ metric: "km", imperial: "mi" }, system));
    }
    for (const bad of [-1, Number.NaN, Infinity, "5", null]) expect(fmt(bad, "metric")).toBe("");
  });
});

describe("location fields (SDK 1.4.0)", () => {
  it("are radius, distance, activity and segmentTimes, over a 7-day catalogue limit", () => {
    expect([...LOCATION_FIELDS]).toEqual(["radius", "distance", "activity", "segmentTimes"]);
    expect(CAPABILITY_MAX_DAYS["location.segments"]).toBe(7);
  });
});

describe("openFullscreenMap (SDK 1.4.0)", () => {
  const site = { mode: "live" as const, hasDetail: false, hasMap: true };

  it("is a press with optional { dayOffset, segment }, clamped like a location day window", () => {
    expect(checkPress({ action: "openFullscreenMap" })).toEqual({ action: "openFullscreenMap", params: {} });
    expect(checkPress({ action: "openFullscreenMap", params: { dayOffset: -2.7, segment: -1.5 } })).toEqual({ action: "openFullscreenMap", params: { dayOffset: -2, segment: -1 } });
    expect(checkPress({ action: "openFullscreenMap", params: { dayOffset: -50 } })).toEqual({ action: "openFullscreenMap", params: { dayOffset: -6 } });
    expect(checkPress({ action: "openFullscreenMap", params: { dayOffset: 3, segment: 0.5 } })).toEqual({ action: "openFullscreenMap", params: { dayOffset: 0, segment: 0 } });
    expect(Object.isFrozen(checkFullscreenMapParams({ dayOffset: -1 }))).toBe(true);
  });

  it("refuses params that are not that shape, or that break the press limits", () => {
    const bad = [
      { dayOffset: "-1" }, { segment: Number.NaN }, { dayOffset: -1, extra: 1 }, [1], "day", null, { segment: Infinity },
      { dayOffset: () => 1 }, new (class X { dayOffset = 1; })(),
    ];
    for (const params of bad) expect(checkPress({ action: "openFullscreenMap", params })).toBeNull();
    expect(checkPress({ action: "openFullscreenMap", params: {}, other: 1 })).toBeNull();
    expect(checkFullscreenMapParams({ segment: 1, dayOffset: -1 })).toEqual({ dayOffset: -1, segment: 1 });
    expect(JSON.stringify({ dayOffset: -1 }).length).toBeLessThan(PRESS_PARAMS_MAX_CHARS);
  });

  it("works on the widget and detail surfaces, only for an extension with the map, and does nothing in sample mode", () => {
    const press = { action: "openFullscreenMap", params: { dayOffset: -1, segment: 2 } };
    expect(resolvePress(press, { ...site, surface: "widget" })).toEqual({ kind: "openFullscreenMap", params: { dayOffset: -1, segment: 2 } });
    expect(resolvePress(press, { ...site, surface: "detail" })).toEqual({ kind: "openFullscreenMap", params: { dayOffset: -1, segment: 2 } });
    expect(resolvePress({ action: "openFullscreenMap" }, { ...site, surface: "widget" })).toEqual({ kind: "openFullscreenMap", params: {} });
    expect(resolvePress(press, { ...site, surface: "widget", hasMap: false })).toEqual({ kind: "invalid" });
    expect(resolvePress(press, { surface: "detail", mode: "live", hasDetail: true })).toEqual({ kind: "invalid" });
    expect(resolvePress(press, { ...site, surface: "widget", mode: "sample" })).toEqual({ kind: "ignored" });
    expect(resolvePress({ action: "openFullscreenMap", params: { dayOffset: "x" } }, { ...site, surface: "widget" })).toEqual({ kind: "invalid" });
  });
});
