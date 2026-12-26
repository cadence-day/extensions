/**
 * Pure helpers: what to ask the engine for, and what to show from what it
 * returned. No I/O and no clock: every function is a function of its
 * arguments, so the tests can call them directly.
 */
/*TS*/import type { CapabilityId, CapabilityQuery, CapabilityResults } from "@cadence-day/extensions-sdk";

/*/TS*/
/**
 * The capabilities the widget queries besides `timeslice.context`. Each one
 * must be declared in manifest.json with a reason; the engine answers only
 * what the user granted.
 */
export const READS/*TS*/: readonly CapabilityId[]/*/TS*/ = {{readsJson}};

/*TS*/export interface Span {
  startMs: number;
  endMs: number;
}

/** How many rows one capability returned. */
export interface ReadCount {
  capability: CapabilityId;
  rows: number;
}

/** What the widget draws. */
export interface HourSummary {
  startMs: number;
  endMs: number;
  reads: ReadCount[];
}

/*/TS*/
/** The queries for one hour: the hour itself, then each declared read. */
export function hourQueries()/*TS*/: CapabilityQuery[]/*/TS*/ {
  return [{ capability: "timeslice.context" }, ...READS.map((capability) => ({ capability }))];
}

/** Rows in one answer: an array's length, 1 for any other value, 0 when absent. */
export function rowCount(value/*TS*/: unknown/*/TS*/)/*TS*/: number/*/TS*/ {
  if (Array.isArray(value)) return value.length;
  return value === undefined || value === null ? 0 : 1;
}

/** The summary of one window from the engine's answers. Absent means not granted or nothing there: 0 rows. */
export function summarize(results/*TS*/: CapabilityResults/*/TS*/, span/*TS*/: Span/*/TS*/)/*TS*/: HourSummary/*/TS*/ {
  return {
    startMs: span.startMs,
    endMs: span.endMs,
    reads: READS.map((capability) => ({ capability, rows: rowCount(results[capability]) })),
  };
}
