/**
 * Synthetic Health data for sample mode (the gallery's preview) and tests.
 * Invented numbers on a fixed synthetic week: nothing here comes from a real
 * Health store. The Tier 1 cards need no fixture from here: the app
 * generates their samples from `kind` and `unit` (PRD timeslice-sheet-widgets §6).
 */
import { startOfLocalDay, type HealthMetric, type WidgetState } from "@cadence-day/extensions-sdk";
import { historyFor, type HistoryData } from "./history.js";
import { HOUR_MS, METRICS } from "./metrics.js";

/** A `health.hourly` row as the engine stores it (the fake host's `healthHours`). */
export interface SampleHealthRow {
  metric: HealthMetric;
  hourStartMs: number;
  value: number;
  min: number | null;
  max: number | null;
  unit: string;
  /** Workouts rows: `{"items":[{type, minutes, km?, mi?, kcal?}]}`. */
  detail?: string | null;
}

/** 09:00 to 10:00 local on a fixed synthetic day (15 January 2026). */
export function sampleFragment(): { startMs: number; endMs: number } {
  const startMs = new Date(2026, 0, 15, 9, 0).getTime();
  return { startMs, endMs: startMs + HOUR_MS };
}

/** A deterministic 0..1 from integers, so samples are stable across runs and machines. */
const wave = (a: number, b: number) => ((Math.sin(a * 12.9898 + b * 78.233) * 43758.5453) % 1 + 1) % 1;

/** One plausible hourly value per metric for local hour `h` (0..23) of day `d`. */
function sampleRow(metric: HealthMetric, hourStartMs: number, h: number, d: number): SampleHealthRow | null {
  const r = wave(h + 1, d + 1);
  const awake = h >= 7 && h <= 22;
  const row = (value: number, unit: string, min: number | null = null, max: number | null = null): SampleHealthRow => ({
    metric, hourStartMs, value: Math.round(value * 100) / 100, min, max, unit,
  });
  switch (metric) {
    case "heartRate": {
      const mean = Math.round((awake ? 68 : 54) + r * 20);
      return row(mean, "count/min", mean - 8, mean + 14);
    }
    case "steps": return awake ? row(Math.round(200 + r * 1800), "count") : null;
    case "activeEnergy": return awake ? row(10 + r * 60, "kcal") : null;
    case "sleep": return h < 7 ? row(h === 0 ? 30 : 60, "min") : h === 23 ? row(20, "min") : null;
    case "workouts":
      return h === 7
        ? { ...row(40, "min"), detail: JSON.stringify({ count: 1, types: ["37"], items: [{ type: "37", minutes: 40, km: 6.2, kcal: 380 }] }) }
        : null;
    case "mindfulMinutes": return h === 8 ? row(10, "min") : null;
    case "distanceWalkingRunning": return awake ? row(0.1 + r * 1.4, "km") : null;
    case "distanceCycling": return h === 18 ? row(8 + r * 6, "km") : null;
    case "flightsClimbed": return awake && r > 0.6 ? row(Math.round(r * 5), "count") : null;
    case "exerciseMinutes": return awake && r > 0.5 ? row(Math.round(r * 30), "min") : null;
    case "standHours": return awake ? row(r > 0.3 ? 1 : 0, "h") : null;
    case "restingHeartRate": return h === 6 ? row(52 + Math.round(r * 6), "count/min") : null;
    case "heartRateVariability": return h === 6 ? row(35 + Math.round(r * 25), "ms") : null;
  }
}

/**
 * Seven synthetic days of every metric, ending on the anchor's day (the
 * sample fragment's by default). Distance rows say `km`; pass `"mi"` to get
 * what the engine hands over in a miles region.
 */
export function sampleWeek(anchorMs: number = sampleFragment().startMs, distance: "km" | "mi" = "km"): SampleHealthRow[] {
  const rows: SampleHealthRow[] = [];
  for (let d = -6; d <= 0; d++) {
    const dayStart = startOfLocalDay(anchorMs, d);
    const dayEnd = startOfLocalDay(anchorMs, d + 1);
    for (let t = dayStart, h = 0; t < dayEnd; t += HOUR_MS, h++) {
      for (const m of METRICS) {
        const row = sampleRow(m, t, h, d);
        if (!row) continue;
        if (distance === "mi" && row.unit === "km") rows.push({ ...row, value: Math.round(row.value * 0.621371 * 100) / 100, unit: "mi" });
        else rows.push(row);
      }
    }
  }
  return rows;
}

/** Sample rows as `health.hourly` returns them: `detail` becomes `workouts`. */
export function asCapabilityRows(rows: SampleHealthRow[]): unknown[] {
  return rows.map(({ detail, ...r }) => {
    const items = detail ? (JSON.parse(detail) as { items?: unknown }).items : undefined;
    return Array.isArray(items) ? { ...r, workouts: items } : r;
  });
}

/** The detail sheet in sample mode: a synthetic week of the metric the seed picks. */
export function historyFixtures(seed: number): WidgetState<HistoryData> {
  const metric = METRICS[Math.abs(Math.trunc(seed)) % METRICS.length]!;
  const data = historyFor(asCapabilityRows(sampleWeek()), sampleFragment().startMs, { metric, dayOffset: 0 });
  return data ? { status: "ready", data } : { status: "empty", reason: "no-data" };
}
