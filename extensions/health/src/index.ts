/**
 * The Health reference extension (`@cadence-day/ext-health`, PRD §8): 13
 * Tier 1 `timesliceMetrics` cards (declared in the manifest, drawn by the
 * app, no component) and the `history` detail sheet, over `health.hourly`
 * only. No native import: SDK primitives draw the sheet.
 */
import { defineExtension, type ExtensionManifest } from "@cadence-day/extensions-sdk";
import manifest from "../manifest.json";
import { historySheet } from "./detail.js";

export type { DayValue, FocusDay, HistoryData, HistoryParams } from "./history.js";
export type { HourRow, MetricSpec, MetricStyle, WorkoutView } from "./metrics.js";
export { HISTORY_DAYS, MAX_DAY_OFFSET, MIN_DAY_OFFSET, historyFor, metricsWithData, normalizeParams, stepDay, stepMetric } from "./history.js";
export { METRICS, METRIC_SPECS, detailParamsFor, formatMetric, hourRows, readHour } from "./metrics.js";

export default defineExtension({
  // JSON imports widen literal types; `cadence-ext-check manifest` validates the file itself.
  manifest: manifest as unknown as ExtensionManifest,
  widgets: [],
  detailSheet: historySheet,
});
