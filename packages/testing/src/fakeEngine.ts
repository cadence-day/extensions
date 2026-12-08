/**
 * What the app engine's providers do to source rows before an extension sees
 * them (PRD §4 clamps), mirrored for tests: the window, all-day exclusion,
 * field and metric projection, the row caps, frozen copies. Mirrors
 * cadence-app `extensions/_engine/host/providers/*` (epic/1659); a change
 * there is a change here.
 */
import type { CapabilityScope, HealthMetric, LocationField, LocationSegment } from "@cadence-day/extensions-sdk";
import type { Span } from "@cadence-day/extensions-sdk";

export const MAX_CALENDAR_EVENTS = 50;
export const MAX_LOCATION_SEGMENTS = 24;
export const MAX_PATH_POINTS = 100;
export const MAX_WORKOUTS = 12;
/** 30 days of every metric in the catalogue (13). */
export const MAX_HEALTH_ROWS = 30 * 24 * 13;
const HOUR_MS = 3_600_000;

/** A device calendar event as the engine reads it. Synthetic in tests. */
export interface FakeCalendarEvent {
  title: string;
  startMs: number;
  endMs: number;
  allDay?: boolean;
  calendarColor?: string | null;
}
export interface CalendarEventView {
  startMs?: number;
  endMs?: number;
  title?: string;
  calendarColor?: string | null;
}

/** Timed events overlapping the span (half-open), times cut to it, declared fields only, at most 50. */
export function projectCalendarEvents(
  events: readonly FakeCalendarEvent[],
  span: Span,
  scope: Pick<CapabilityScope["calendar.events"], "fields">,
): CalendarEventView[] {
  const fields = new Set(scope.fields);
  return events
    .filter((e) => e.allDay !== true && e.startMs < span.endMs && e.endMs > span.startMs)
    .sort((a, b) => a.startMs - b.startMs)
    .slice(0, MAX_CALENDAR_EVENTS)
    .map((e) => {
      const view: CalendarEventView = {};
      if (fields.has("time")) {
        view.startMs = Math.max(e.startMs, span.startMs);
        view.endMs = Math.min(e.endMs, span.endMs);
      }
      if (fields.has("title")) view.title = e.title;
      if (fields.has("calendarColor")) view.calendarColor = e.calendarColor ?? null;
      return Object.freeze(view);
    });
}

/** One hour's aggregate for one metric, as the engine stores it. */
export interface FakeHealthRow {
  metric: HealthMetric;
  hourStartMs: number;
  value: number;
  min: number | null;
  max: number | null;
  unit: string;
  /** Workouts rows: `{"items":[{type, minutes, km?, mi?, kcal?}]}`. */
  detail?: string | null;
}
export interface HealthWorkoutView {
  type: string;
  minutes: number;
  km?: number;
  mi?: number;
  kcal?: number;
}
export interface HealthHourlyView {
  metric: HealthMetric;
  hourStartMs: number;
  value: number;
  min: number | null;
  max: number | null;
  unit: string;
  workouts?: readonly HealthWorkoutView[];
}

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

function workoutsOf(detail: string | null | undefined): readonly HealthWorkoutView[] | undefined {
  if (!detail) return undefined;
  let items: unknown;
  try {
    items = (JSON.parse(detail) as { items?: unknown }).items;
  } catch {
    return undefined;
  }
  if (!Array.isArray(items)) return undefined;
  const out = items
    .filter((i): i is Record<string, unknown> => !!i && typeof i === "object" && typeof i.type === "string" && finite(i.minutes))
    .slice(0, MAX_WORKOUTS)
    .map((i) =>
      Object.freeze({
        type: i.type as string,
        minutes: i.minutes as number,
        ...(finite(i.km) ? { km: i.km } : {}),
        ...(finite(i.mi) ? { mi: i.mi } : {}),
        ...(finite(i.kcal) ? { kcal: i.kcal } : {}),
      }),
    );
  return out.length ? Object.freeze(out) : undefined;
}

/** Declared metrics, hours overlapping the span, one row per metric and hour, newest kept at the cap. */
export function projectHealthHours(
  rows: readonly FakeHealthRow[],
  span: Span,
  scope: Pick<CapabilityScope["health.hourly"], "metrics">,
): HealthHourlyView[] {
  const declared = new Set<string>(scope.metrics);
  const seen = new Set<string>();
  return rows
    .filter((r) => declared.has(r.metric) && r.hourStartMs < span.endMs && r.hourStartMs + HOUR_MS > span.startMs)
    .sort((a, b) => a.hourStartMs - b.hourStartMs || a.metric.localeCompare(b.metric))
    .filter((r) => {
      const key = `${r.metric}@${r.hourStartMs}`;
      return seen.has(key) ? false : (seen.add(key), true);
    })
    .slice(-MAX_HEALTH_ROWS)
    .map((r) => {
      const workouts = r.metric === "workouts" ? workoutsOf(r.detail) : undefined;
      return Object.freeze({
        metric: r.metric, hourStartMs: r.hourStartMs, value: r.value, min: r.min, max: r.max, unit: r.unit,
        ...(workouts ? { workouts } : {}),
      });
    });
}

type Point = { latitude: number; longitude: number };
/** One `segment_timeslices` attribution, summed per activity: how long the segment overlaps that activity's fragments. */
export interface FakeSegmentActivity {
  activityId: string;
  /** The activity's colour as stored. */
  color?: string | null;
  overlapMs: number;
}
/** A stored location segment with its simplified geometry. */
export interface FakeLocationSegment {
  kind: "stay" | "journey";
  startMs: number;
  /** Null while the segment is still open. */
  endMs: number | null;
  centroid: Point | null;
  path: Point[];
  /** Stays: the stored radius in metres (SDK 1.4.0 field `radius`). */
  radiusM?: number | null;
  /** Journeys: the stored distance in metres (SDK 1.4.0 field `distance`). */
  distanceM?: number | null;
  /** The activities it is attributed to (SDK 1.4.0 field `activity`, the `activityId` filter). */
  activities?: FakeSegmentActivity[];
}
/** The row an extension receives (the SDK's `LocationSegment`). */
export type LocationSegmentView = LocationSegment;

const pt = (p: Point): Point => Object.freeze({ latitude: p.latitude, longitude: p.longitude });
function cappedPath(points: readonly Point[]): Point[] {
  if (points.length <= MAX_PATH_POINTS) return points.map(pt);
  const step = (points.length - 1) / (MAX_PATH_POINTS - 1);
  return Array.from({ length: MAX_PATH_POINTS }, (_, i) => pt(points[Math.round(i * step)]!));
}

/** The activity with the most overlap (ties: the smaller id), or null. */
export function dominantActivity(activities: readonly FakeSegmentActivity[] | undefined): FakeSegmentActivity | null {
  let best: FakeSegmentActivity | null = null;
  for (const a of activities ?? []) {
    if (!best || a.overlapMs > best.overlapMs || (a.overlapMs === best.overlapMs && a.activityId < best.activityId)) best = a;
  }
  return best;
}

const num = (v: number | null | undefined): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * Segments overlapping the span, filtered by `params.activityId` (only with
 * the `activity` field declared), the newest 24 by start kept (the engine's
 * `ORDER BY started_at DESC LIMIT 24`) and returned in start order; times cut
 * to the span; `path` only with `precision: "path"`, capped at 100 points;
 * the SDK 1.4.0 `fields` only when declared.
 */
export function projectLocationSegments(
  segments: readonly FakeLocationSegment[],
  span: Span,
  scope: Pick<CapabilityScope["location.segments"], "precision" | "fields">,
  params: Readonly<Record<string, unknown>> = {},
): LocationSegmentView[] {
  const fields = new Set<LocationField>(scope.fields ?? []);
  const activityId = fields.has("activity") && typeof params.activityId === "string" && params.activityId !== "" ? params.activityId : null;
  return segments
    .filter((s) => s.startMs < span.endMs && (s.endMs ?? span.endMs) > span.startMs)
    .filter((s) => activityId === null || (s.activities ?? []).some((a) => a.activityId === activityId))
    .sort((a, b) => a.startMs - b.startMs)
    .slice(-MAX_LOCATION_SEGMENTS)
    .map((s) => {
      const view: LocationSegmentView = {
        kind: s.kind,
        startMs: Math.max(s.startMs, span.startMs),
        endMs: Math.min(s.endMs ?? span.endMs, span.endMs),
        centroid: s.centroid ? pt(s.centroid) : null,
      };
      if (scope.precision === "path") view.path = Object.freeze(cappedPath(s.path)) as Point[];
      if (fields.has("radius")) view.radiusM = s.kind === "stay" ? num(s.radiusM) : null;
      if (fields.has("distance")) view.distanceM = s.kind === "journey" ? num(s.distanceM) : null;
      if (fields.has("activity")) {
        const a = dominantActivity(s.activities);
        view.activityId = a ? a.activityId : null;
        view.activityColor = a ? (a.color ?? null) : null;
      }
      if (fields.has("segmentTimes")) {
        view.startedAt = s.startMs;
        view.endedAt = s.endMs;
      }
      return Object.freeze(view);
    });
}
