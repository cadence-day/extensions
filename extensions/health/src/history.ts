import { clampDayOffset as sdkClampDayOffset, startOfLocalDay, type HealthMetric } from "@cadence-day/extensions-sdk";
import { HOUR_MS, METRICS, METRIC_SPECS, hourRows, isMetric, type HourRow, type WorkoutView } from "./metrics.js";

/**
 * The detail sheet's logic: seven local days of one metric, one of them in
 * focus. Pure: the days are counted from the fragment's local day, never
 * from a clock.
 */

/** The detail window is `lastDays` 7 (manifest `detailWindow`): seven days, the anchor day and six before it. */
export const HISTORY_DAYS = 7;
export const MIN_DAY_OFFSET = -(HISTORY_DAYS - 1);
export const MAX_DAY_OFFSET = 0;

/** The sheet's params: which metric, and which day relative to the fragment's day. */
export interface HistoryParams {
  metric: HealthMetric;
  dayOffset: number;
}

/** `dayOffset` clamped like the SDK clamps a day: an integer in [-6, 0], anything else 0. */
export const clampDayOffset = (v: unknown): number => sdkClampDayOffset(v, HISTORY_DAYS);

/** Params from whatever the host stored: a metric only when it is one of the 13, the day clamped. */
export function normalizeParams(p: unknown): { metric: HealthMetric | null; dayOffset: number } {
  const o = p && typeof p === "object" ? (p as Record<string, unknown>) : {};
  return { metric: isMetric(o.metric) ? o.metric : null, dayOffset: clampDayOffset(o.dayOffset) };
}

export interface DayValue {
  dayStartMs: number;
  /** The day's sum, or mean for heart-rate-like metrics; null when no hour had a value. */
  value: number | null;
  /** Heart rate only: the lowest and highest of the day's hours. */
  min: number | null;
  max: number | null;
}

export interface FocusDay extends DayValue {
  dayOffset: number;
  /** One entry per local hour of the day (23 or 25 on a DST change), null where there is no row. */
  hours: (number | null)[];
  /** Workouts only: those that started on the day, oldest first. */
  workouts: WorkoutView[];
}

export interface HistoryData {
  metric: HealthMetric;
  /** `km` or `mi` for distance (as the rows say), otherwise the metric's unit. */
  unit: string;
  /** Seven days, oldest first; the last is the fragment's day. */
  days: DayValue[];
  /** The mean of the days that have a value, null when none has. */
  dailyAverage: number | null;
  focus: FocusDay;
  canStepBack: boolean;
  canStepForward: boolean;
  /** The metric before and after this one, among those with data in the window (plus this one); null at either end. */
  previousMetric: HealthMetric | null;
  nextMetric: HealthMetric | null;
}

const mean = (xs: number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

function dayOf(rows: HourRow[], metric: HealthMetric, dayStartMs: number, dayEndMs: number): DayValue & { rows: HourRow[] } {
  const own = rows.filter((r) => r.hourStartMs >= dayStartMs && r.hourStartMs < dayEndMs);
  if (own.length === 0) return { dayStartMs, value: null, min: null, max: null, rows: own };
  const values = own.map((r) => r.value);
  const value = METRIC_SPECS[metric].day === "sum" ? values.reduce((a, b) => a + b, 0) : mean(values);
  if (metric !== "heartRate") return { dayStartMs, value, min: null, max: null, rows: own };
  return {
    dayStartMs,
    value,
    min: Math.min(...own.map((r) => r.min ?? r.value)),
    max: Math.max(...own.map((r) => r.max ?? r.value)),
    rows: own,
  };
}

/** The metrics with at least one row, in catalogue order. */
export function metricsWithData(raw: unknown): HealthMetric[] {
  const seen = new Set(hourRows(raw).map((r) => r.metric));
  return METRICS.filter((m) => seen.has(m));
}

/**
 * Seven local days of one metric ending on the anchor's day, with the day
 * at `dayOffset` in focus. The metric is the params' one, else the first
 * with data. Null when no metric has a row at all.
 */
export function historyFor(raw: unknown, anchorMs: number, params: unknown): HistoryData | null {
  const rows = hourRows(raw);
  const withData = metricsWithData(rows);
  const asked = normalizeParams(params);
  const metric = asked.metric ?? withData[0];
  if (!metric) return null;
  const { dayOffset } = asked;
  const own = rows.filter((r) => r.metric === metric);

  const days = Array.from({ length: HISTORY_DAYS }, (_, i) => {
    const offset = MIN_DAY_OFFSET + i;
    return dayOf(own, metric, startOfLocalDay(anchorMs, offset), startOfLocalDay(anchorMs, offset + 1));
  });
  const focused = days[dayOffset - MIN_DAY_OFFSET]!;
  const dayEndMs = startOfLocalDay(anchorMs, dayOffset + 1);
  const hours: (number | null)[] = Array.from({ length: Math.round((dayEndMs - focused.dayStartMs) / HOUR_MS) }, () => null);
  for (const r of focused.rows) {
    const i = Math.floor((r.hourStartMs - focused.dayStartMs) / HOUR_MS);
    if (i >= 0 && i < hours.length) hours[i] = r.value;
  }

  const order = METRICS.filter((m) => m === metric || withData.includes(m));
  const at = order.indexOf(metric);
  const unitRow = own.find((r) => r.unit);
  return {
    metric,
    unit: unitRow ? unitRow.unit : METRIC_SPECS[metric].unit,
    days: days.map(({ dayStartMs, value, min, max }) => ({ dayStartMs, value, min, max })),
    dailyAverage: mean(days.flatMap((d) => (d.value === null ? [] : [d.value]))),
    focus: {
      dayStartMs: focused.dayStartMs,
      value: focused.value,
      min: focused.min,
      max: focused.max,
      dayOffset,
      hours,
      workouts: metric === "workouts" ? focused.rows.flatMap((r) => r.workouts ?? []) : [],
    },
    canStepBack: dayOffset > MIN_DAY_OFFSET,
    canStepForward: dayOffset < MAX_DAY_OFFSET,
    previousMetric: at > 0 ? order[at - 1]! : null,
    nextMetric: at >= 0 && at < order.length - 1 ? order[at + 1]! : null,
  };
}

/** The params one day away, clamped: the same day when the step would leave [-6, 0]. */
export function stepDay(data: Pick<HistoryData, "metric" | "focus">, delta: -1 | 1): HistoryParams {
  return { metric: data.metric, dayOffset: clampDayOffset(data.focus.dayOffset + delta) };
}

/** The params of the neighbouring metric, keeping the day: the same metric at either end. */
export function stepMetric(data: Pick<HistoryData, "metric" | "focus" | "previousMetric" | "nextMetric">, delta: -1 | 1): HistoryParams {
  const next = delta < 0 ? data.previousMetric : data.nextMetric;
  return { metric: next ?? data.metric, dayOffset: data.focus.dayOffset };
}
