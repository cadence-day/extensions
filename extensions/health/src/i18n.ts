/**
 * Strings come from the engine's `t` prop (SDK 1.1.0), which reads the
 * manifest's `locales` tables. The extension builds two kinds of key itself:
 * an `Empty` reason, which the engine resolves under `ext.health.*`, and the
 * per-metric and per-workout-type keys below.
 */
import type { HealthMetric, SdkTranslate } from "@cadence-day/extensions-sdk";
import type en from "../locales/en.json";

export type MessageKey = keyof typeof en;

/** The full key the engine resolves for an `Empty` reason. */
export const reasonKey = (key: MessageKey): string => `ext.health.${key}`;

export const metricTitle = (metric: HealthMetric, t: SdkTranslate): string => t(`metrics.${metric}.title`);

/** A workout's type: Health's activity-type number, named where the table has it, else "Workout". */
export function workoutName(type: string, t: SdkTranslate): string {
  const key = `workout.type.${type}`;
  const name = t(key);
  return name === key ? t("workout.other") : name;
}
