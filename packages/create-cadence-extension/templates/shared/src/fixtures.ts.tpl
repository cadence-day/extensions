/**
 * Synthetic data for sample mode (the gallery and edit mode previews) and
 * tests. Invented values only: nothing here comes from a real person.
 */
import { READS/*TS*/, type HourSummary, type Span/*/TS*/ } from "./summary.js";

/** 09:00 to 10:00 local on a fixed synthetic day (15 January 2026). */
export function sampleHour()/*TS*/: Span/*/TS*/ {
  const startMs = new Date(2026, 0, 15, 9, 0).getTime();
  return { startMs, endMs: startMs + 60 * 60_000 };
}

/** A sample summary; the seed picks the row counts, so previews differ. */
export function sampleSummary(seed/*TS*/: number/*/TS*/)/*TS*/: HourSummary/*/TS*/ {
  const n = Math.abs(Math.trunc(seed));
  return { ...sampleHour(), reads: READS.map((capability, i) => ({ capability, rows: (n + i) % 5 })) };
}
