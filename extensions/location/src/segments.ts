import {
  CAPABILITY_MAX_DAYS, clampDayOffset as sdkClampDayOffset, startOfLocalDay,
  type FullscreenMapParams, type MapMarker, type MapRoute, type SwatchValue,
} from "@cadence-day/extensions-sdk";

/**
 * Pure helpers for the Location extension: reading `location.segments` rows
 * (SDK 1.4.0 fields), the map thumbnail's caps (today's `toTimesliceMapData`),
 * what each segment puts on the `Map`, and the journey sheet's day, focus and
 * stepping. No I/O and no clock: every function is a function of its
 * arguments.
 */

export interface LatLng {
  latitude: number;
  longitude: number;
}
/** A point as the SDK `Map` primitive takes it. */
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
 * `precision: "path"` and the fields this manifest declares: kind, times cut
 * to the window, the segment's own times, the stay's centroid and radius, the
 * capped path, the stored distance and the attributed activity. Plain frozen
 * copies; never an id, a geohash or a raw fix.
 */
export interface SegmentRow {
  kind: "stay" | "journey";
  /** Cut to the window. */
  startMs: number;
  endMs: number;
  /** The segment's own start (field `segmentTimes`); `startMs` when absent. */
  startedAt: number;
  /** The segment's own end; null while it is open (field `segmentTimes`). */
  endedAt: number | null;
  centroid: LatLng | null;
  path: LatLng[];
  /** Stays: the stored radius in metres (field `radius`). */
  radiusM: number | null;
  /** Journeys: the stored distance in metres (field `distance`). */
  distanceM: number | null;
  /** The attributed activity's colour, as stored (field `activity`). */
  activityColor: string | null;
}

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const positive = (v: unknown): number | null => (finite(v) && v > 0 ? v : null);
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
    // The true times may only widen the cut span, never contradict it.
    const startedAt = finite(row.startedAt) && row.startedAt <= row.startMs ? row.startedAt : row.startMs;
    const endedAt = row.endedAt === null ? null : finite(row.endedAt) && row.endedAt >= row.endMs ? row.endedAt : row.endMs;
    out.push({
      kind: row.kind,
      startMs: row.startMs,
      endMs: row.endMs,
      startedAt,
      endedAt,
      centroid: latLng(row.centroid),
      path,
      radiusM: positive(row.radiusM),
      distanceM: finite(row.distanceM) && row.distanceM >= 0 ? row.distanceM : null,
      activityColor: typeof row.activityColor === "string" ? row.activityColor : null,
    });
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

/** A journey's distance: the stored one, else the length of its (capped) path; null for a stay or a pointless journey. */
export function journeyDistanceM(s: SegmentRow): number | null {
  if (s.kind !== "journey") return null;
  if (s.distanceM !== null) return s.distanceM;
  return s.path.length > 1 ? pathLengthM(s.path) : null;
}

/** How long a segment lasted, by its own times; an open one up to the end of what the engine returned. */
export const trueDurationMs = (s: Pick<SegmentRow, "startedAt" | "endedAt" | "endMs">): number => (s.endedAt ?? s.endMs) - s.startedAt;

const toMap = (p: LatLng): MapPoint => ({ lat: p.latitude, lng: p.longitude });

/** What one segment puts on the map, in `color`. */
export interface SegmentShapes {
  markers: MapMarker[];
  routes: MapRoute[];
}

/**
 * A segment on the `Map`, as today's thumbnail draws it: a stay is a marker
 * at its centroid with its radius (the circle, which the camera fit
 * includes); a journey is a route along its path with a marker at its end.
 * Nothing for a stay with no centroid or a journey with no point.
 */
export function segmentShapes(s: SegmentRow, color: SwatchValue): SegmentShapes {
  if (s.kind === "stay") {
    if (!s.centroid) return { markers: [], routes: [] };
    return { markers: [{ ...toMap(s.centroid), ...(s.radiusM !== null ? { radiusM: s.radiusM } : {}), color }], routes: [] };
  }
  if (s.path.length === 0) return { markers: [], routes: [] };
  const end = { ...toMap(s.path[s.path.length - 1]!), color };
  return { markers: [end], routes: s.path.length > 1 ? [{ points: s.path.map(toMap), color }] : [] };
}

/* ---------- the map widget (today's TimesliceMap thumbnail) ---------- */

/** A thumbnail can't say more than this (today's `MAX_STAYS`, `MAX_JOURNEYS`). */
export const MAX_STAYS = 6;
export const MAX_JOURNEYS = 6;

export interface MapStay {
  startedAt: number;
  durationMs: number;
  centroid: LatLng;
  radiusM: number | null;
}
export interface MapJourney {
  startedAt: number;
  distanceM: number;
  path: LatLng[];
}
export interface MapData {
  /** The longest stays first (by their own times), at most {@link MAX_STAYS}. */
  stays: MapStay[];
  /** The longest journeys first (by stored distance), at most {@link MAX_JOURNEYS}. */
  journeys: MapJourney[];
  /** What `ui.Map` draws: each stay's marker and circle, each journey's route and end marker, in the fragment's activity colour. */
  markers: MapMarker[];
  routes: MapRoute[];
}

/**
 * The fragment's map, as today's `toTimesliceMapData` builds it: stays
 * ranked by how long they lasted (their own start and end, not the part
 * inside the hour), journeys by stored distance, each capped at 6. A stay
 * with no centroid and a journey with no point are dropped. Every shape is
 * in the `activity` token, the fragment's activity colour, as today. Null
 * when nothing is left to draw: the widget is then absent, not an empty map.
 */
export function mapForHour(raw: unknown, fragment: Span): MapData | null {
  const rows = segmentRows(raw).filter((s) => overlaps(s, fragment));
  const stayRows = rows
    .filter((s): s is SegmentRow & { centroid: LatLng } => s.kind === "stay" && s.centroid !== null)
    .sort((a, b) => trueDurationMs(b) - trueDurationMs(a) || a.startedAt - b.startedAt)
    .slice(0, MAX_STAYS);
  const journeyRows = rows
    .filter((s) => s.kind === "journey" && s.path.length > 0)
    .sort((a, b) => (journeyDistanceM(b) ?? 0) - (journeyDistanceM(a) ?? 0) || a.startedAt - b.startedAt)
    .slice(0, MAX_JOURNEYS);
  if (stayRows.length === 0 && journeyRows.length === 0) return null;
  const shapes = [...stayRows, ...journeyRows].map((s) => segmentShapes(s, "activity"));
  return {
    stays: stayRows.map((s) => ({ startedAt: s.startedAt, durationMs: trueDurationMs(s), centroid: s.centroid, radiusM: s.radiusM })),
    journeys: journeyRows.map((s) => ({ startedAt: s.startedAt, distanceM: journeyDistanceM(s) ?? 0, path: s.path })),
    markers: shapes.flatMap((x) => x.markers),
    routes: shapes.flatMap((x) => x.routes),
  };
}

/* ---------- the journey sheet ---------- */

/**
 * How far the sheet may step, in days: the seven days ending on the
 * fragment's day, the `day` `detailWindow`'s `dayOffset` clamp. Never after
 * the fragment's day, so never past now.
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

export interface JourneySegment {
  kind: "stay" | "journey";
  /** Cut to the day. */
  startMs: number;
  endMs: number;
  /** The segment's own start, which may be on the day before. */
  startedAt: number;
  /** The segment's own end, which may be on the day after; null while it is open. */
  endedAt: number | null;
  /** Overlaps the fragment the sheet was opened from. */
  inFragment: boolean;
  /** Journeys only: the stored distance, in metres. */
  distanceM: number | null;
  /** The attributed activity's colour; null when the segment has none. */
  color: string | null;
  /** What it puts on the map, in its activity colour (`muted` without one). */
  shapes: SegmentShapes;
}

/** Where the sheet can go from a day: its buttons. */
export interface JourneyNav {
  dayOffset: number;
  /** Index into the day's segments; null when the day has none. */
  focus: number | null;
  canStepBack: boolean;
  canStepForward: boolean;
  /** The params of the segment before and after the focused one (across days, within the clamp); null at either end. */
  previousSegment: JourneyParams | null;
  nextSegment: JourneyParams | null;
}

export interface JourneyData extends JourneyNav {
  dayStartMs: number;
  /** The day's segments, in time order. */
  segments: JourneySegment[];
}

/**
 * The buttons for a day with nothing on it, from the params alone. The engine
 * answers an empty `day` window with its own empty state and never calls
 * `select`, so the sheet still has to step off that day: back to the day
 * before's last segment, on to the next day's first. `journeyForDay` gives
 * the same for a day whose rows are empty.
 */
export function emptyDayNav(params: unknown): JourneyNav {
  const { dayOffset } = normalizeParams(params);
  return {
    dayOffset,
    focus: null,
    canStepBack: dayOffset > MIN_DAY_OFFSET,
    canStepForward: dayOffset < MAX_DAY_OFFSET,
    previousSegment: dayOffset > MIN_DAY_OFFSET ? { dayOffset: dayOffset - 1, segment: -1 } : null,
    nextSegment: dayOffset < MAX_DAY_OFFSET ? { dayOffset: dayOffset + 1, segment: 0 } : null,
  };
}

/**
 * The journey for one local day, seven days at most before the anchor's: its
 * segments, one in focus, and the params one segment and one day away.
 * `raw` is what the engine returned for the `day` window: that day's
 * segments, cut to it, with their own times. So a stay across midnight is
 * known for what it is: stepping back from a day that begins with one skips
 * it on the day before (it is that day's last), and stepping on from a day
 * that ends with one skips it on the next (it is that day's first).
 */
export function journeyForDay(raw: unknown, fragment: Span, params: unknown): JourneyData {
  const p = normalizeParams(params);
  const { dayOffset } = p;
  const anchorMs = fragment.startMs;
  const day = { startMs: startOfLocalDay(anchorMs, dayOffset), endMs: startOfLocalDay(anchorMs, dayOffset + 1) };
  const rows = segmentRows(raw).filter((s) => overlaps(s, day));

  let focus: number | null = null;
  if (rows.length > 0) {
    if (p.segment === undefined) {
      const hour = rows.findIndex((s) => overlaps(s, fragment));
      focus = hour >= 0 ? hour : 0;
    } else {
      const at = p.segment < 0 ? rows.length + p.segment : p.segment;
      focus = Math.min(rows.length - 1, Math.max(0, at));
    }
  }

  const segments = rows.map((s): JourneySegment => ({
    kind: s.kind,
    startMs: Math.max(s.startMs, day.startMs),
    endMs: Math.min(s.endMs, day.endMs),
    startedAt: s.startedAt,
    endedAt: s.endedAt,
    inFragment: overlaps(s, fragment),
    distanceM: journeyDistanceM(s),
    color: s.activityColor,
    shapes: segmentShapes(s, s.activityColor ?? "muted"),
  }));

  const first = rows[0];
  const last = rows[rows.length - 1];
  let previousSegment: JourneyParams | null = null;
  if (focus !== null && focus > 0) previousSegment = { dayOffset, segment: focus - 1 };
  else if (dayOffset > MIN_DAY_OFFSET) {
    // The day's first segment began the day before: it is that day's last, so the one before it is second to last.
    const continued = focus !== null && first !== undefined && first.startedAt < day.startMs;
    previousSegment = { dayOffset: dayOffset - 1, segment: continued ? -2 : -1 };
  }

  let nextSegment: JourneyParams | null = null;
  if (focus !== null && focus < rows.length - 1) nextSegment = { dayOffset, segment: focus + 1 };
  else if (dayOffset < MAX_DAY_OFFSET) {
    // The day's last segment runs past midnight: it is the next day's first, so the one after it is second.
    const continues = focus !== null && last !== undefined && (last.endedAt === null || last.endedAt > day.endMs);
    nextSegment = { dayOffset: dayOffset + 1, segment: continues ? 1 : 0 };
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
export function stepDay(data: Pick<JourneyNav, "dayOffset">, delta: -1 | 1): JourneyParams {
  return { dayOffset: clampDayOffset(data.dayOffset + delta) };
}

/** "Open map" from the sheet: the engine's fullscreen map on the sheet's day, on the focused segment. */
export function fullscreenParams(data: Pick<JourneyNav, "dayOffset" | "focus">): FullscreenMapParams {
  return data.focus === null ? { dayOffset: data.dayOffset } : { dayOffset: data.dayOffset, segment: data.focus };
}
