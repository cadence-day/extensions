import { CAPABILITY_MAX_DAYS, clampDayOffset as sdkClampDayOffset, startOfLocalDay } from "@cadence-day/extensions-sdk";

/**
 * Pure helpers for the Location extension: reading `location.segments` rows,
 * the map thumbnail's caps (today's `toTimesliceMapData`), and the journey
 * sheet's day, focus and stepping. No I/O and no clock: every function is a
 * function of its arguments.
 */

export interface LatLng {
  latitude: number;
  longitude: number;
}
/** What the SDK `Map` primitive takes. */
export interface MapPoint {
  lat: number;
  lng: number;
}
export interface Span {
  startMs: number;
  endMs: number;
}

/**
 * One `location.segments` row as the engine hands it over with
 * `precision: "path"`: kind, times cut to the window, the stay's centroid and
 * the capped path. Plain frozen copies; never an id, a geohash or a raw fix.
 */
export interface SegmentRow {
  kind: "stay" | "journey";
  startMs: number;
  endMs: number;
  centroid: LatLng | null;
  path: LatLng[];
}

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const latLng = (v: unknown): LatLng | null => {
  if (!v || typeof v !== "object") return null;
  const { latitude, longitude } = v as Record<string, unknown>;
  if (!finite(latitude) || !finite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude, longitude };
};

/** The rows `select` received, kept only if well-formed, in start order. Unknown input yields []. */
export function segmentRows(raw: unknown): SegmentRow[] {
  if (!Array.isArray(raw)) return [];
  const out: SegmentRow[] = [];
  for (const r of raw as unknown[]) {
    if (!r || typeof r !== "object") continue;
    const row = r as Record<string, unknown>;
    if (row.kind !== "stay" && row.kind !== "journey") continue;
    if (!finite(row.startMs) || !finite(row.endMs) || row.endMs < row.startMs) continue;
    const path = Array.isArray(row.path) ? row.path.map(latLng).filter((p): p is LatLng => p !== null) : [];
    out.push({ kind: row.kind, startMs: row.startMs, endMs: row.endMs, centroid: latLng(row.centroid), path });
  }
  return out.sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
}

/** Half-open overlap: a segment ending at the start, or starting at the end, is outside. */
export const overlaps = (s: Span, w: Span): boolean => s.startMs < w.endMs && s.endMs > w.startMs;

const EARTH_RADIUS_M = 6_371_000;
const rad = (deg: number) => (deg * Math.PI) / 180;
/** Great-circle distance between two points, in metres (haversine). */
export function distanceM(a: LatLng, b: LatLng): number {
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}
/** The length of a path, in metres. */
export const pathLengthM = (path: readonly LatLng[]): number =>
  path.reduce((sum, p, i) => (i === 0 ? 0 : sum + distanceM(path[i - 1]!, p)), 0);

const toMap = (p: LatLng): MapPoint => ({ lat: p.latitude, lng: p.longitude });

/** What a segment puts on the map: a stay its centroid, a journey its path. Empty when it has nothing drawable. */
export function segmentPoints(s: SegmentRow): MapPoint[] {
  if (s.kind === "stay") return s.centroid ? [toMap(s.centroid)] : [];
  return s.path.map(toMap);
}

/* ---------- the map widget (today's TimesliceMap thumbnail) ---------- */

/** A thumbnail can't say more than this (today's `MAX_STAYS`, `MAX_JOURNEYS`). */
export const MAX_STAYS = 6;
export const MAX_JOURNEYS = 6;

export interface MapStay {
  startMs: number;
  endMs: number;
  centroid: LatLng;
}
export interface MapJourney {
  startMs: number;
  endMs: number;
  distanceM: number;
  path: LatLng[];
}
export interface MapData {
  /** The longest stays first, at most {@link MAX_STAYS}. */
  stays: MapStay[];
  /** The longest journeys first, at most {@link MAX_JOURNEYS}. */
  journeys: MapJourney[];
  /** What `ui.Map` draws: the kept stays' centroids and journeys' paths, in time order. */
  points: MapPoint[];
}

/**
 * The hour's map, as today's `toTimesliceMapData` builds it: stays ranked by
 * how long they lasted, journeys by distance, each capped at 6. A stay with
 * no centroid and a journey with no point are dropped. Null when nothing is
 * left to draw: the widget is then absent, not an empty map.
 */
export function mapForHour(raw: unknown, fragment: Span): MapData | null {
  const rows = segmentRows(raw).filter((s) => overlaps(s, fragment));
  const stays = rows
    .filter((s): s is SegmentRow & { centroid: LatLng } => s.kind === "stay" && s.centroid !== null)
    .map((s) => ({ startMs: s.startMs, endMs: s.endMs, centroid: s.centroid }))
    .sort((a, b) => b.endMs - b.startMs - (a.endMs - a.startMs) || a.startMs - b.startMs)
    .slice(0, MAX_STAYS);
  const journeys = rows
    .filter((s) => s.kind === "journey" && s.path.length > 0)
    .map((s) => ({ startMs: s.startMs, endMs: s.endMs, distanceM: pathLengthM(s.path), path: s.path }))
    .sort((a, b) => b.distanceM - a.distanceM || a.startMs - b.startMs)
    .slice(0, MAX_JOURNEYS);
  if (stays.length === 0 && journeys.length === 0) return null;
  const drawn = [
    ...stays.map((s) => ({ startMs: s.startMs, points: [toMap(s.centroid)] })),
    ...journeys.map((j) => ({ startMs: j.startMs, points: j.path.map(toMap) })),
  ].sort((a, b) => a.startMs - b.startMs);
  return { stays, journeys, points: drawn.flatMap((d) => d.points) };
}

/* ---------- the journey sheet ---------- */

/**
 * How far the sheet may step, in days: the seven days ending on the
 * fragment's day (the `lastDays` 7 `detailWindow`, which SDK 1.3.0 anchors on
 * the detail day). Never after the fragment's day, so never past now.
 */
export const JOURNEY_DAYS = CAPABILITY_MAX_DAYS["location.segments"];
export const MIN_DAY_OFFSET = -(JOURNEY_DAYS - 1);
export const MAX_DAY_OFFSET = 0;

/**
 * The sheet's params. `dayOffset` is the day, relative to the fragment's day.
 * `segment` is the focused segment's place in that day's list, counted from
 * the end when negative (-1 is the last); absent, the sheet focuses the
 * fragment's own segment, or the day's first.
 */
export interface JourneyParams {
  dayOffset: number;
  segment?: number;
}

/** `dayOffset` clamped like the SDK clamps a day: an integer in [-6, 0], anything else 0. */
export const clampDayOffset = (v: unknown): number => sdkClampDayOffset(v, JOURNEY_DAYS);

/** Params from whatever the host stored (undefined on first open). */
export function normalizeParams(p: unknown): JourneyParams {
  const o = p && typeof p === "object" ? (p as Record<string, unknown>) : {};
  const dayOffset = clampDayOffset(o.dayOffset);
  return finite(o.segment) ? { dayOffset, segment: Math.trunc(o.segment) } : { dayOffset };
}

/**
 * The query's `days`: the `lastDays` window narrowed to start on the chosen
 * day. It still ends on the fragment's day, so the engine's row cap is spent
 * on the chosen day and the days after it, never on older ones.
 */
export const daysFor = (params: unknown): number => 1 - normalizeParams(params).dayOffset;

export interface JourneySegment {
  kind: "stay" | "journey";
  /** Cut to the day. */
  startMs: number;
  endMs: number;
  /** Overlaps the fragment the sheet was opened from. */
  inFragment: boolean;
  /** Journeys only: the length of the (capped) path, in metres. */
  distanceM: number | null;
  points: MapPoint[];
}

export interface JourneyData {
  dayStartMs: number;
  dayOffset: number;
  /** The day's segments, in time order. */
  segments: JourneySegment[];
  /** Index into `segments`; null when the day has none. */
  focus: number | null;
  canStepBack: boolean;
  canStepForward: boolean;
  /** The params of the segment before and after the focused one (across days, within the clamp); null at either end. */
  previousSegment: JourneyParams | null;
  nextSegment: JourneyParams | null;
}

/** Indexes into `rows` of the segments that overlap local day `offset` (relative to the anchor). */
function dayIndexes(rows: SegmentRow[], anchorMs: number, offset: number): number[] {
  const day = { startMs: startOfLocalDay(anchorMs, offset), endMs: startOfLocalDay(anchorMs, offset + 1) };
  return rows.flatMap((s, i) => (overlaps(s, day) ? [i] : []));
}

/**
 * The journey for one local day, seven days at most before the anchor's: its
 * segments, one in focus, and the params one segment and one day away.
 * `rows` are what the engine returned for the narrowed window (`daysFor`):
 * the chosen day and the days after it, so the next segment is known even
 * on a later day; the previous one, on an earlier day, is that day's last.
 */
export function journeyForDay(raw: unknown, fragment: Span, params: unknown): JourneyData {
  const p = normalizeParams(params);
  const { dayOffset } = p;
  const anchorMs = fragment.startMs;
  const day = { startMs: startOfLocalDay(anchorMs, dayOffset), endMs: startOfLocalDay(anchorMs, dayOffset + 1) };
  const rows = segmentRows(raw);
  const own = dayIndexes(rows, anchorMs, dayOffset);

  let focus: number | null = null;
  if (own.length > 0) {
    if (p.segment === undefined) {
      const hour = own.findIndex((i) => overlaps(rows[i]!, fragment));
      focus = hour >= 0 ? hour : 0;
    } else {
      const at = p.segment < 0 ? own.length + p.segment : p.segment;
      focus = Math.min(own.length - 1, Math.max(0, at));
    }
  }

  const segments = own.map((i): JourneySegment => {
    const s = rows[i]!;
    return {
      kind: s.kind,
      startMs: Math.max(s.startMs, day.startMs),
      endMs: Math.min(s.endMs, day.endMs),
      inFragment: overlaps(s, fragment),
      distanceM: s.kind === "journey" && s.path.length > 1 ? pathLengthM(s.path) : null,
      points: segmentPoints(s),
    };
  });

  // Previous: the one before in this day, else the last of the day before;
  // the second to last when the focused one began that day, being its last too.
  // The engine cuts starts to the window, which begins on this day, so a
  // segment from the day before reads as starting at midnight.
  let previousSegment: JourneyParams | null = null;
  if (focus !== null && focus > 0) previousSegment = { dayOffset, segment: focus - 1 };
  else if (dayOffset > MIN_DAY_OFFSET) {
    const startedBefore = focus !== null && rows[own[focus]!]!.startMs <= day.startMs;
    previousSegment = { dayOffset: dayOffset - 1, segment: startedBefore ? -2 : -1 };
  }

  // Next: the one after in this day, else the first later segment on a later day, from the rows already here.
  let nextSegment: JourneyParams | null = null;
  if (focus !== null && focus < own.length - 1) nextSegment = { dayOffset, segment: focus + 1 };
  else {
    const after = focus === null ? -1 : own[focus]!;
    const lastOwn = own.length ? own[own.length - 1]! : -1;
    for (let d = dayOffset + 1; d <= MAX_DAY_OFFSET && nextSegment === null; d++) {
      const later = dayIndexes(rows, anchorMs, d);
      const at = later.findIndex((i) => i > Math.max(after, lastOwn));
      if (at >= 0) nextSegment = { dayOffset: d, segment: at };
    }
  }

  return {
    dayStartMs: day.startMs,
    dayOffset,
    segments,
    focus,
    canStepBack: dayOffset > MIN_DAY_OFFSET,
    canStepForward: dayOffset < MAX_DAY_OFFSET,
    previousSegment,
    nextSegment,
  };
}

/** The params one day away, clamped, focus reset to the fragment's segment or the first; the same day at the clamp. */
export function stepDay(data: Pick<JourneyData, "dayOffset">, delta: -1 | 1): JourneyParams {
  return { dayOffset: clampDayOffset(data.dayOffset + delta) };
}
