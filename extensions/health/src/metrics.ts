import {
  pickUnit, roundMetric, type ExtensionManifest, type HealthMetric, type MetricUnit, type SdkFormat, type TimesliceMetricDefinition,
} from "@cadence-day/extensions-sdk";
import manifest from "../manifest.json";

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
 * How a day is made of hours: `sum` adds them (steps, minutes, distance);
 * `mean` averages the hours that have a value (heart rate, resting heart rate,
 * HRV). Sums draw as `Bars`, means as a `Sparkline`. It follows the card's
 * `aggregate` (the manifest test checks it).
 */
export type DayAggregate = "sum" | "mean";

/** The manifest's Tier 1 card for each metric: its unit and precision are how every value is written. */
export const CARDS: Readonly<Record<HealthMetric, TimesliceMetricDefinition>> = Object.fromEntries(
  ((manifest as unknown as ExtensionManifest).timesliceMetrics ?? []).map((c) => [c.source.metric, c]),
) as Record<HealthMetric, TimesliceMetricDefinition>;

export const dayAggregate = (metric: HealthMetric): DayAggregate => (CARDS[metric].aggregate === "sum" ? "sum" : "mean");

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
      unit: typeof row.unit === "string" ? row.unit : "",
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

/**
 * The unit a value is written with: the card's, except where the card's unit
 * depends on the measurement system (distance), where the row's own `km` or
 * `mi` decides, since the engine converted the number by the same switch.
 */
export function unitFor(metric: HealthMetric, rowUnit?: string): MetricUnit | undefined {
  const unit = CARDS[metric].unit;
  if (unit !== undefined && typeof unit === "object") return rowUnit === unit.imperial ? unit.imperial : unit.metric;
  return pickUnit(unit, "metric");
}

/**
 * A metric's value written exactly as its Tier 1 card writes it (SDK
 * `roundMetric` with the card's `precision`, then the engine's
 * `format.number` with the card's unit): "72 bpm", "1234 steps", "45 min",
 * "2.5 km", "0.04 km". The detail sheet uses it for days, averages and hours.
 */
export function formatMetric(metric: HealthMetric, value: number, format: SdkFormat, rowUnit?: string): string {
  const r = roundMetric(value, CARDS[metric].precision);
  if (!r) return "";
  const unit = unitFor(metric, rowUnit);
  return format.number(r.value, { digits: r.digits, ...(unit ? { unit } : {}) });
}

/** A workout's distance, written like the distance cards ("6.2 km", "10.0 mi"). */
export const formatDistance = (value: number, unit: "km" | "mi", format: SdkFormat): string =>
  formatMetric("distanceWalkingRunning", value, format, unit);

/** The params a health card opens the detail sheet with (its manifest `detail.params`): the card's metric. */
export const detailParamsFor = (metric: HealthMetric): { metric: HealthMetric } => ({ metric });
