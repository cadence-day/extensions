/**
 * Synthetic Strava activities for sample mode (gallery previews, edit mode)
 * and tests. Invented names, ids and times only: nothing here comes from a
 * real Strava account.
 */
import type { WidgetSize, WidgetState } from "@cadence-day/extensions-sdk";
import { activitiesInFragment, parseActivities, weekOf, type SheetData, type Span, type WidgetData } from "./activities.js";

const MIN = 60_000;
const SAMPLES = [
  { name: "Morning ride", sport_type: "Ride", moving_time: 2700, distance: 18_200 },
  { name: "Easy run", sport_type: "Run", moving_time: 1800, distance: 5_100 },
  { name: "Lunch walk", sport_type: "Walk", moving_time: 1200, distance: 1_600 },
  { name: "Strength", sport_type: "WeightTraining", moving_time: 2400, distance: 0 },
  { name: "Trail loop", sport_type: "TrailRun", moving_time: 3300, distance: 9_800 },
];

/** 07:00 to 08:00 local on a fixed synthetic day (15 January 2026). */
export function sampleFragment(): Span {
  const startMs = new Date(2026, 0, 15, 7, 0).getTime();
  return { startMs, endMs: startMs + 60 * MIN };
}

/** Strava's JSON for `count` activities starting in the fragment, ten minutes apart. Ids are invented. */
export function sampleJson(count: number, fragment: Span = sampleFragment()): Record<string, unknown>[] {
  return Array.from({ length: count }, (_, i) => ({
    id: 1000 + i,
    ...SAMPLES[i % SAMPLES.length],
    start_date: new Date(fragment.startMs + i * 10 * MIN).toISOString(),
  }));
}

/** A synthetic week: one to three activities on most of the seven days ending on the fragment's day. */
export function sampleWeekJson(fragment: Span = sampleFragment()): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (let d = 0; d < 7; d++) {
    const n = [1, 0, 2, 1, 0, 3, 2][d]!;
    for (let i = 0; i < n; i++) {
      const start = new Date(fragment.startMs);
      start.setDate(start.getDate() - 6 + d);
      start.setHours(7 + i * 5);
      out.push({ id: 2000 + d * 10 + i, ...SAMPLES[(d + i) % SAMPLES.length], start_date: start.toISOString() });
    }
  }
  return out;
}

/** One to five activities, chosen by the seed, so some samples show "+N more". */
const countFor = (seed: number) => 1 + (Math.abs(Math.trunc(seed)) % 5);

export function widgetFixtures(seed: number, _size: WidgetSize): WidgetState<WidgetData> {
  void _size; // one layout: the widget is flow only
  return { status: "ready", data: activitiesInFragment(parseActivities(sampleJson(countFor(seed))), sampleFragment()) };
}

export function sheetFixtures(_seed: number): WidgetState<SheetData> {
  void _seed;
  return { status: "ready", data: weekOf(parseActivities(sampleWeekJson()), sampleFragment().startMs, { dayOffset: 0 }) };
}
