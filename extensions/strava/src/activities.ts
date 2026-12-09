/**
 * Pure logic for the Strava extension: the requests it declares, how it reads
 * Strava's answer, the fragment filter, the widget cap, the seven days of the
 * detail sheet and their totals. No I/O, no clock, no token: the engine makes
 * the request, attaches the token and hands back `{ status, json }`.
 */
import {
  CAPABILITY_MAX_DAYS, clampDayOffset, startOfLocalDay, type CapabilityQuery, type CapabilityResults, type FetchResponse,
} from "@cadence-day/extensions-sdk";

/** The host and API prefix the manifest declares (`network.fetch`), the registry's Strava entry. */
export const STRAVA_HOST = "www.strava.com";
export const ACTIVITIES_PATH = "/api/v3/athlete/activities";
/** Where "View on Strava" points (`links.open`, prefix `/activities/`). */
export const ACTIVITY_URL = "https://www.strava.com/activities/";

/** Widget cap (#2447): at most three, then "+N more". */
export const WIDGET_CAP = 3;
/** Activities asked for per fragment; a fragment never holds more. */
export const WIDGET_PER_PAGE = 30;
/** Activities asked for per seven days (Strava answers oldest first, so a busier week shows its first 60). */
export const WEEK_PER_PAGE = 60;
/**
 * The detail sheet's days: the seven days ending on the fragment's day, the
 * same clamp the engine applies to a seven-day `day` window
 * (`CAPABILITY_MAX_DAYS["calendar.events"]`).
 */
export const WEEK_DAYS = CAPABILITY_MAX_DAYS["calendar.events"];
export const MIN_DAY_OFFSET = -(WEEK_DAYS - 1);
export const MAX_DAY_OFFSET = 0;

/** `network.fetch` result keys. */
export const WIDGET_KEY = "activities";
export const WEEK_KEY = "week";

export interface Span {
  startMs: number;
  endMs: number;
}

/** One Strava activity as the extension draws it. Display only: never stored, never reported. */
export interface Activity {
  /** Strava's activity id, for "View on Strava"; null when absent or not a safe positive integer. */
  id: number | null;
  /** Null when missing or blank: the component shows the untitled label. */
  name: string | null;
  /** Strava's `sport_type` (else `type`), such as "Ride" or "TrailRun". */
  sport: string;
  startMs: number;
  movingS: number;
  distanceM: number;
}

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/**
 * The GET the widget and the sheet declare: activities whose start is after
 * `after` and before `before`, both Unix seconds. `after` is one second
 * early so a start exactly on the boundary is never lost to an exclusive
 * bound; `select` cuts to the window again.
 */
export function activitiesQuery(key: string, span: Span, perPage: number): CapabilityQuery {
  return {
    capability: "network.fetch",
    key,
    params: {
      host: STRAVA_HOST,
      path: ACTIVITIES_PATH,
      method: "GET",
      query: { after: Math.floor(span.startMs / 1000) - 1, before: Math.ceil(span.endMs / 1000), per_page: perPage },
    },
  };
}

/** Strava's `SummaryActivity` rows, kept only if well formed, in start order. Unknown input yields []. */
export function parseActivities(json: unknown): Activity[] {
  if (!Array.isArray(json)) return [];
  const out: Activity[] = [];
  for (const r of json as unknown[]) {
    if (!r || typeof r !== "object") continue;
    const a = r as Record<string, unknown>;
    const startMs = typeof a.start_date === "string" ? Date.parse(a.start_date) : Number.NaN;
    if (!finite(startMs)) continue;
    const sport = typeof a.sport_type === "string" && a.sport_type !== "" ? a.sport_type : typeof a.type === "string" ? a.type : "";
    const name = typeof a.name === "string" && a.name.trim() !== "" ? a.name.trim() : null;
    const id = Number.isSafeInteger(a.id) && (a.id as number) > 0 ? (a.id as number) : null;
    out.push({
      id,
      name,
      sport,
      startMs,
      movingS: finite(a.moving_time) && a.moving_time > 0 ? a.moving_time : 0,
      distanceM: finite(a.distance) && a.distance > 0 ? a.distance : 0,
    });
  }
  return out.sort((x, y) => x.startMs - y.startMs);
}

/** Half-open: started at or after the start, before the end. */
export const startedIn = (a: Activity, span: Span): boolean => a.startMs >= span.startMs && a.startMs < span.endMs;

/** What Strava's answer means for a surface. */
export type Answer = { kind: "rows"; rows: Activity[] } | { kind: "rateLimited" } | { kind: "noData" };

/**
 * A 200 with a JSON array is rows; a 429 is Strava's rate limit (shared by
 * every Cadence user); anything else is nothing to show. A 401 never reaches
 * here: the engine refreshes once, retries once, then answers
 * `unavailable.reconnect` without calling `select`.
 */
export function readAnswer(res: FetchResponse | undefined): Answer {
  if (!res) return { kind: "noData" };
  if (res.status === 429) return { kind: "rateLimited" };
  if (res.status !== 200 || !Array.isArray(res.json)) return { kind: "noData" };
  return { kind: "rows", rows: parseActivities(res.json) };
}

export const fetched = (results: CapabilityResults, key: string): FetchResponse | undefined => results["network.fetch"]?.[key];

export interface WidgetData {
  activities: Activity[];
  /** Activities past the cap, shown as "+N more". */
  more: number;
}

/** The activities that started in the fragment, in start order, capped at {@link WIDGET_CAP}. */
export function activitiesInFragment(rows: readonly Activity[], fragment: Span): WidgetData {
  const all = rows.filter((a) => startedIn(a, fragment));
  return { activities: all.slice(0, WIDGET_CAP), more: Math.max(0, all.length - WIDGET_CAP) };
}

/* ---------- the detail sheet ---------- */

/** The sheet's params: which of the seven days is open, relative to the fragment's day. */
export interface SheetParams {
  dayOffset: number;
}

/** Params from whatever the host stored (undefined on first open), clamped like the engine clamps a seven-day `day` window. */
export function normalizeParams(p: unknown): SheetParams {
  const offset = p && typeof p === "object" ? (p as { dayOffset?: unknown }).dayOffset : undefined;
  return { dayOffset: clampDayOffset(offset, WEEK_DAYS) };
}

/** The params one day away, clamped; the same params at the clamp. */
export function stepDay(p: unknown, delta: -1 | 1): SheetParams {
  return { dayOffset: clampDayOffset(normalizeParams(p).dayOffset + delta, WEEK_DAYS) };
}

/** The seven local days ending on the anchor's day (DST-safe: built from dates). */
export function weekSpan(anchorMs: number): Span {
  return { startMs: startOfLocalDay(anchorMs, MIN_DAY_OFFSET), endMs: startOfLocalDay(anchorMs, 1) };
}

export interface DayTotals {
  dayStartMs: number;
  dayOffset: number;
  count: number;
  movingS: number;
  distanceM: number;
}

export interface SheetData {
  /** Oldest first, the anchor day last. */
  days: DayTotals[];
  /** The open day (`dayOffset`). */
  dayOffset: number;
  dayStartMs: number;
  /** The open day's activities, in start order. */
  activities: Activity[];
  canStepBack: boolean;
  canStepForward: boolean;
}

/** Totals per local day for the seven days, and the open day's activities. */
export function weekOf(rows: readonly Activity[], anchorMs: number, params: unknown): SheetData {
  const { dayOffset } = normalizeParams(params);
  const days: DayTotals[] = [];
  for (let o = MIN_DAY_OFFSET; o <= MAX_DAY_OFFSET; o++) {
    const span = { startMs: startOfLocalDay(anchorMs, o), endMs: startOfLocalDay(anchorMs, o + 1) };
    const own = rows.filter((a) => startedIn(a, span));
    days.push({
      dayStartMs: span.startMs,
      dayOffset: o,
      count: own.length,
      movingS: own.reduce((s, a) => s + a.movingS, 0),
      distanceM: own.reduce((s, a) => s + a.distanceM, 0),
    });
  }
  const open = { startMs: startOfLocalDay(anchorMs, dayOffset), endMs: startOfLocalDay(anchorMs, dayOffset + 1) };
  return {
    days,
    dayOffset,
    dayStartMs: open.startMs,
    activities: rows.filter((a) => startedIn(a, open)),
    canStepBack: dayOffset > MIN_DAY_OFFSET,
    canStepForward: dayOffset < MAX_DAY_OFFSET,
  };
}

/** "View on Strava" for an activity with an id; null without one (the link is not drawn). */
export const activityUrl = (a: Pick<Activity, "id">): string | null => (a.id === null ? null : `${ACTIVITY_URL}${a.id}`);
