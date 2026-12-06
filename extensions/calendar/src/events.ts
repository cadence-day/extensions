import { CAPABILITY_MAX_DAYS, clampDayOffset as sdkClampDayOffset } from "@cadence-day/extensions-sdk";

/**
 * Pure helpers for the Calendar extension: what counts as an event in a
 * window, the widget's cap, and the detail sheet's day clamp. No I/O, no
 * clock: every function is a function of its arguments.
 */

/** Widget cap (PRD §8): at most this many events, then "+N more". */
export const WIDGET_EVENT_CAP = 3;

/**
 * How far the agenda may step, in days: the seven days ending on the
 * fragment's day (`calendar.events` allows at most 7 days, PRD §4). Never
 * after the fragment's day, so never past now.
 */
export const AGENDA_DAYS = CAPABILITY_MAX_DAYS["calendar.events"];
export const MIN_DAY_OFFSET = -(AGENDA_DAYS - 1);
export const MAX_DAY_OFFSET = 0;

/**
 * One `calendar.events` row as the engine hands it over: declared fields only
 * (`time` gives `startMs`/`endMs`), plain frozen copies. The engine already
 * drops all-day events; `allDay` is read only to drop one defensively.
 */
export interface CalendarEventRow {
  startMs?: number;
  endMs?: number;
  /** Sensitive: display only, never stored, never reported. */
  title?: string;
  calendarColor?: string | null;
  allDay?: boolean;
}

/** An event the widget or the agenda draws. */
export interface AgendaEvent {
  startMs: number;
  endMs: number;
  /** Null when the title is missing or blank: the component shows the untitled label. */
  title: string | null;
  calendarColor: string | null;
}

export interface Span {
  startMs: number;
  endMs: number;
}

const isFiniteNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** The rows `select` received, kept only if they are well-formed timed events. Unknown input yields []. */
export function timedEvents(raw: unknown): AgendaEvent[] {
  if (!Array.isArray(raw)) return [];
  const out: AgendaEvent[] = [];
  for (const r of raw as unknown[]) {
    if (!r || typeof r !== "object") continue;
    const row = r as CalendarEventRow;
    if (row.allDay === true) continue;
    if (!isFiniteNumber(row.startMs) || !isFiniteNumber(row.endMs) || row.endMs < row.startMs) continue;
    const title = typeof row.title === "string" && row.title.trim() !== "" ? row.title.trim() : null;
    const calendarColor = typeof row.calendarColor === "string" ? row.calendarColor : null;
    out.push({ startMs: row.startMs, endMs: row.endMs, title, calendarColor });
  }
  return out.sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
}

/** Half-open overlap, as the app's hour rows count it: an event ending at the start, or starting at the end, is outside. */
export const overlaps = (e: Span, w: Span): boolean => e.startMs < w.endMs && e.endMs > w.startMs;

export interface WidgetData {
  events: AgendaEvent[];
  /** Events past the cap, shown as "+N more". */
  more: number;
}

/** Timed events overlapping the fragment, sorted, capped at {@link WIDGET_EVENT_CAP}. */
export function eventsInFragment(raw: unknown, fragment: Span): WidgetData {
  const all = timedEvents(raw).filter((e) => overlaps(e, fragment));
  return { events: all.slice(0, WIDGET_EVENT_CAP), more: Math.max(0, all.length - WIDGET_EVENT_CAP) };
}

/** Local midnight of the day `ms` falls in, moved by `offset` days (DST-safe: built from the date, not by adding hours). */
export function startOfDay(ms: number, offset = 0): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + offset).getTime();
}

/** The agenda's params: which day, relative to the fragment's day. */
export interface AgendaParams {
  dayOffset: number;
}

/** The engine's own clamp (SDK `clampDayOffset`), so the sheet and the engine agree on the day. */
export function clampDayOffset(v: unknown): number {
  return sdkClampDayOffset(v, CAPABILITY_MAX_DAYS["calendar.events"]);
}

/** Params from whatever the host stored (undefined on first open). */
export function normalizeParams(p: unknown): AgendaParams {
  const offset = p && typeof p === "object" ? (p as { dayOffset?: unknown }).dayOffset : undefined;
  return { dayOffset: clampDayOffset(offset) };
}

/** The params one step away, clamped; the same params when the step would leave the clamp. */
export function stepDay(p: unknown, delta: -1 | 1): AgendaParams {
  return { dayOffset: clampDayOffset(normalizeParams(p).dayOffset + delta) };
}

export interface AgendaEntry extends AgendaEvent {
  /** Overlaps the fragment the sheet was opened from. */
  inFragment: boolean;
}

export interface AgendaData {
  dayStartMs: number;
  dayOffset: number;
  canStepBack: boolean;
  canStepForward: boolean;
  events: AgendaEntry[];
}

/** The day agenda: timed events overlapping the chosen local day, the fragment's own marked. */
export function agendaForDay(raw: unknown, fragment: Span, params: unknown): AgendaData {
  const { dayOffset } = normalizeParams(params);
  const day = { startMs: startOfDay(fragment.startMs, dayOffset), endMs: startOfDay(fragment.startMs, dayOffset + 1) };
  const events = timedEvents(raw)
    .filter((e) => overlaps(e, day))
    .map((e) => ({ ...e, inFragment: overlaps(e, fragment) }));
  return {
    dayStartMs: day.startMs,
    dayOffset,
    canStepBack: dayOffset > MIN_DAY_OFFSET,
    canStepForward: dayOffset < MAX_DAY_OFFSET,
    events,
  };
}
