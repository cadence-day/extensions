import type { HealthMetric, SdkFormat } from "@cadence-day/extensions-sdk";

/**
 * Pure helpers for the Health extension: the 13 metrics, how a
 * `health.hourly` row is read, and how each metric's value is written. No
 * I/O and no clock.
 */

/** The `health.hourly` catalogue, in the order the detail sheet steps through it. */
export const METRICS = [
  "heartRate",
  "steps",
  "activeEnergy",
  "sleep",
  "workouts",
  "mindfulMinutes",
  "distanceWalkingRunning",
  "distanceCycling",
  "flightsClimbed",
  "exerciseMinutes",
  "standHours",
  "restingHeartRate",
  "heartRateVariability",
] as const satisfies readonly HealthMetric[];

/**
 * How a metric's values are written:
 * - `bpm`: rounded, no unit, as today's grid shows heart rate ("72");
 * - `count`: rounded, no unit ("1234"; the engine's `format.number` groups digits);
 * - `kcal`, `ms`, `h`: rounded, with that unit;
 * - `duration`: minutes, through the engine's `format.duration`;
 * - `distance`: km, or mi where the engine says so, 1 decimal (2 below 1).
 */
export type MetricStyle = "bpm" | "count" | "kcal" | "ms" | "h" | "duration" | "distance";

/**
 * How a day is made of hours: `sum` adds them (steps, minutes, distance);
 * `mean` averages the hours that have a value (heart rate, resting heart rate,
 * HRV). Sums draw as `Bars`, means as a `Sparkline`.
 */
export type DayAggregate = "sum" | "mean";

export interface MetricSpec {
  style: MetricStyle;
  day: DayAggregate;
  /** The unit stored for the metric; distance rows may say `mi` instead. */
  unit: string;
}

export const METRIC_SPECS: Readonly<Record<HealthMetric, MetricSpec>> = {
  heartRate: { style: "bpm", day: "mean", unit: "bpm" },
  steps: { style: "count", day: "sum", unit: "steps" },
  activeEnergy: { style: "kcal", day: "sum", unit: "kcal" },
  sleep: { style: "duration", day: "sum", unit: "min" },
  workouts: { style: "duration", day: "sum", unit: "min" },
  mindfulMinutes: { style: "duration", day: "sum", unit: "min" },
  distanceWalkingRunning: { style: "distance", day: "sum", unit: "km" },
  distanceCycling: { style: "distance", day: "sum", unit: "km" },
  flightsClimbed: { style: "count", day: "sum", unit: "floors" },
  exerciseMinutes: { style: "duration", day: "sum", unit: "min" },
  standHours: { style: "h", day: "sum", unit: "h" },
  restingHeartRate: { style: "bpm", day: "mean", unit: "bpm" },
  heartRateVariability: { style: "ms", day: "mean", unit: "ms" },
};

export const isMetric = (v: unknown): v is HealthMetric => typeof v === "string" && (METRICS as readonly string[]).includes(v);

/** One workout that started in the hour, as the engine hands it over. Distance is `km` or `mi`, never both. */
export interface WorkoutView {
  type: string;
  minutes: number;
  km?: number;
  mi?: number;
  kcal?: number;
}

/** One `health.hourly` row, kept only when it is well formed. */
export interface HourRow {
  metric: HealthMetric;
  hourStartMs: number;
  value: number;
  min: number | null;
  max: number | null;
  unit: string;
  workouts?: WorkoutView[];
}

export const HOUR_MS = 3_600_000;
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const finiteOrNull = (v: unknown): number | null => (finite(v) ? v : null);

function workoutsOf(raw: unknown): WorkoutView[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: WorkoutView[] = [];
  for (const w of raw as unknown[]) {
    if (!w || typeof w !== "object") continue;
    const i = w as Record<string, unknown>;
    if (typeof i.type !== "string" || !finite(i.minutes)) continue;
    out.push({
      type: i.type,
      minutes: i.minutes,
      ...(finite(i.km) ? { km: i.km } : finite(i.mi) ? { mi: i.mi } : {}),
      ...(finite(i.kcal) ? { kcal: i.kcal } : {}),
    });
  }
  return out.length ? out : undefined;
}

/** The rows `select` received, well-formed ones only, oldest first. Unknown input yields []. */
export function hourRows(raw: unknown): HourRow[] {
  if (!Array.isArray(raw)) return [];
  const out: HourRow[] = [];
  for (const r of raw as unknown[]) {
    if (!r || typeof r !== "object") continue;
    const row = r as Record<string, unknown>;
    if (!isMetric(row.metric) || !finite(row.hourStartMs) || !finite(row.value)) continue;
    const workouts = row.metric === "workouts" ? workoutsOf(row.workouts) : undefined;
    out.push({
      metric: row.metric,
      hourStartMs: row.hourStartMs,
      value: row.value,
      min: finiteOrNull(row.min),
      max: finiteOrNull(row.max),
      unit: typeof row.unit === "string" && row.unit !== "" ? row.unit : METRIC_SPECS[row.metric].unit,
      ...(workouts ? { workouts } : {}),
    });
  }
  return out.sort((a, b) => a.hourStartMs - b.hourStartMs || a.metric.localeCompare(b.metric));
}

/**
 * What a Tier 1 card shows for one metric in one hour: the row of the hour
 * the fragment starts in, or null (absence is silent, #776). This is the
 * projection the app's Tier 1 adapter needs for `health.hourly`, whose
 * result is a list of rows, not a map by metric.
 */
export function readHour(raw: unknown, metric: HealthMetric, fragmentStartMs: number): HourRow | null {
  return (
    hourRows(raw).find(
      (r) => r.metric === metric && r.hourStartMs <= fragmentStartMs && fragmentStartMs < r.hourStartMs + HOUR_MS,
    ) ?? null
  );
}

/** The distance unit a row or workout carries: `mi` only when the engine converted it. */
export const distanceUnit = (unit: string | undefined): "km" | "mi" => (unit === "mi" ? "mi" : "km");

/** A distance, 1 decimal, 2 below 1 ("0.04 km", "2.5 km", "12.4 mi"). */
export function formatDistance(value: number, unit: string, format: SdkFormat): string {
  return format.number(value, { unit: distanceUnit(unit), digits: Math.abs(value) < 1 ? 2 : 1 });
}

/** A metric's value as the card and the detail sheet write it. `unit` is the row's (it matters for distance). */
export function formatMetric(metric: HealthMetric, value: number, format: SdkFormat, unit?: string): string {
  const style = METRIC_SPECS[metric].style;
  switch (style) {
    case "bpm":
    case "count":
      return format.number(Math.round(value));
    case "kcal":
    case "ms":
    case "h":
      return format.number(Math.round(value), { unit: style });
    case "duration":
      return format.duration(Math.round(value) * 60_000);
    case "distance":
      return formatDistance(value, unit ?? METRIC_SPECS[metric].unit, format);
  }
}

/**
 * The params a health card opens the detail sheet with: the card's metric.
 * The engine passes them when a Tier 1 card of this extension is tapped
 * (see the README: an engine behaviour, not a manifest field).
 */
export const detailParamsFor = (metric: HealthMetric): { metric: HealthMetric } => ({ metric });
