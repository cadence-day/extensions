/**
 * Synthetic location data for sample mode (the gallery's preview, edit mode)
 * and tests. Every point is invented and sits within a few kilometres of
 * 0° N, 0° E, in the open sea of the Gulf of Guinea, where nobody lives:
 * nothing here is a real place or comes from a real device.
 */
import { startOfLocalDay, type WidgetSize, type WidgetState } from "@cadence-day/extensions-sdk";
import { journeyForDay, mapForHour, overlaps, pathLengthM, type JourneyData, type LatLng, type MapData, type Span } from "./segments.js";

const MIN = 60_000;
const HOUR = 60 * MIN;

/** An invented activity a segment is attributed to (the fake host's `activities`). */
export interface SampleActivity {
  activityId: string;
  color: string;
  overlapMs: number;
}
/** A stored segment as the engine keeps it (the fake host's `locationSegments`). */
export interface SampleSegment {
  kind: "stay" | "journey";
  startMs: number;
  /** Null while the segment is still open. */
  endMs: number | null;
  centroid: LatLng | null;
  path: LatLng[];
  /** Stays: the stored radius. */
  radiusM?: number | null;
  /** Journeys: the stored distance. */
  distanceM?: number | null;
  activities?: SampleActivity[];
}

/** Three invented activities, with made-up ids and colours. */
export const SAMPLE_ACTIVITIES = Object.freeze({
  home: { activityId: "sample-rest", color: "#6b8e5a" },
  work: { activityId: "sample-work", color: "#3366cc" },
  move: { activityId: "sample-commute", color: "#cc7a29" },
  lunch: { activityId: "sample-lunch", color: "#b34d80" },
});
type SampleKind = keyof typeof SAMPLE_ACTIVITIES;
const attributed = (kind: SampleKind, startMs: number, endMs: number): SampleActivity[] => [
  { ...SAMPLE_ACTIVITIES[kind], overlapMs: endMs - startMs },
];
const placeKind = (p: LatLng): SampleKind => (p === SAMPLE_PLACES.home ? "home" : p === SAMPLE_PLACES.lunch ? "lunch" : "work");

/** Three invented places near 0° N, 0° E. */
export const SAMPLE_PLACES: Readonly<Record<"home" | "work" | "lunch", LatLng>> = Object.freeze({
  home: { latitude: 0.0112, longitude: 0.0087 },
  work: { latitude: 0.0391, longitude: 0.0462 },
  lunch: { latitude: 0.0428, longitude: 0.0519 },
});

/** `n + 1` points from `a` to `b`, bent a little so the route is not a ruler line. */
export function samplePath(a: LatLng, b: LatLng, n = 12): LatLng[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const f = i / n;
    const bend = Math.sin(f * Math.PI) * 0.004;
    return {
      latitude: Math.round((a.latitude + (b.latitude - a.latitude) * f + bend) * 1e6) / 1e6,
      longitude: Math.round((a.longitude + (b.longitude - a.longitude) * f - bend) * 1e6) / 1e6,
    };
  });
}

/** Local time `hours` (fractional, up to 24) into the day of `dayMs`, DST-safe: built from the date. */
export function localTime(dayMs: number, hours: number): number {
  const d = new Date(dayMs);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, Math.round(hours * 60)).getTime();
}

/** A stay at `place` from local `from` to `to` (hours, fractional) on the day of `dayMs`, 60 m across, attributed to the place's activity. */
export const sampleStay = (dayMs: number, from: number, to: number, place: LatLng): SampleSegment => {
  const startMs = localTime(dayMs, from);
  const endMs = localTime(dayMs, to);
  return { kind: "stay", startMs, endMs, centroid: place, path: [place], radiusM: 60, activities: attributed(placeKind(place), startMs, endMs) };
};
/** A journey from `a` to `b` between local `from` and `to` (hours) on the day of `dayMs`, with its stored distance, attributed to the commute. */
export const sampleJourney = (dayMs: number, from: number, to: number, a: LatLng, b: LatLng): SampleSegment => {
  const startMs = localTime(dayMs, from);
  const endMs = localTime(dayMs, to);
  const path = samplePath(a, b);
  return { kind: "journey", startMs, endMs, centroid: null, path, distanceM: Math.round(pathLengthM(path)), activities: attributed("move", startMs, endMs) };
};

/**
 * The segments that start on one synthetic day: to work, work, out for lunch
 * and back, work, home, and the night at home until 08:10 the next morning.
 * Built from local hours, so it holds in any time zone, and days chain: the
 * night that starts on one day is the first segment of the next.
 */
export function sampleDay(dayMs: number): SampleSegment[] {
  const { home, work, lunch } = SAMPLE_PLACES;
  return [
    sampleJourney(dayMs, 8 + 10 / 60, 8 + 40 / 60, home, work),
    sampleStay(dayMs, 8 + 40 / 60, 12, work),
    sampleJourney(dayMs, 12, 12 + 15 / 60, work, lunch),
    sampleStay(dayMs, 12 + 15 / 60, 13, lunch),
    sampleJourney(dayMs, 13, 13 + 15 / 60, lunch, work),
    sampleStay(dayMs, 13 + 15 / 60, 18, work),
    sampleJourney(dayMs, 18, 18 + 40 / 60, work, home),
    sampleStay(dayMs, 18 + 40 / 60, 24 + 8 + 10 / 60, home),
  ];
}

/** `count` synthetic days ending on the day of `dayMs`, plus the night before them: every one of them a full day. */
export function sampleDays(dayMs: number, count = 1): SampleSegment[] {
  const nightBefore = sampleDay(startOfLocalDay(dayMs, -count)).slice(-1);
  return [...nightBefore, ...Array.from({ length: count }, (_, i) => sampleDay(startOfLocalDay(dayMs, i - count + 1))).flat()];
}

/** 08:00 to 09:00 local on a fixed synthetic day (15 January 2026): a stay, the commute, the next stay. */
export function sampleFragment(hour = 8): Span {
  const startMs = new Date(2026, 0, 15, hour, 0).getTime();
  return { startMs, endMs: startMs + HOUR };
}

/**
 * Segments as `location.segments` returns them for `span` with this
 * manifest's fields: overlapping ones, times cut to it, open ones closed at
 * its end, with their own times, radius, distance and activity.
 */
export function asCapabilityRows(segments: readonly SampleSegment[], span: Span): unknown[] {
  return segments
    .filter((s) => overlaps({ startMs: s.startMs, endMs: s.endMs ?? span.endMs }, span))
    .map((s) => {
      const a = s.activities?.[0];
      return {
        kind: s.kind,
        startMs: Math.max(s.startMs, span.startMs),
        endMs: Math.min(s.endMs ?? span.endMs, span.endMs),
        centroid: s.centroid,
        path: s.path,
        radiusM: s.kind === "stay" ? (s.radiusM ?? null) : null,
        distanceM: s.kind === "journey" ? (s.distanceM ?? null) : null,
        activityId: a ? a.activityId : null,
        activityColor: a ? a.color : null,
        startedAt: s.startMs,
        endedAt: s.endMs,
      };
    });
}

/** The hours the samples rotate through: the commute, lunch out, back from lunch, the commute home. */
const SAMPLE_HOURS = [8, 12, 13, 18] as const;
const hourFor = (seed: number) => SAMPLE_HOURS[Math.abs(Math.trunc(seed)) % SAMPLE_HOURS.length]!;

export function mapFixtures(seed: number, _size: WidgetSize): WidgetState<MapData> {
  void _size; // one layout: the widget is half only
  const fragment = sampleFragment(hourFor(seed));
  const data = mapForHour(asCapabilityRows(sampleDays(fragment.startMs), fragment), fragment);
  return data ? { status: "ready", data } : { status: "empty", reason: "no-data" };
}

export function journeyFixtures(seed: number): WidgetState<JourneyData> {
  const fragment = sampleFragment(hourFor(seed));
  const day = { startMs: startOfLocalDay(fragment.startMs), endMs: startOfLocalDay(fragment.startMs, 1) };
  return { status: "ready", data: journeyForDay(asCapabilityRows(sampleDays(fragment.startMs), day), fragment, { dayOffset: 0 }) };
}
