/**
 * Strings come from the engine's `t` prop (SDK 1.1.0), which reads the
 * manifest's `locales` tables. The one key the extension builds itself is an
 * `Empty` reason, which the engine resolves under `ext.strava.*`.
 */
import type { SdkFormat, SdkTranslate } from "@cadence-day/extensions-sdk";
import type en from "../locales/en.json";
import type { Activity } from "./activities.js";

export type MessageKey = keyof typeof en;

/** The full key the engine resolves for an `Empty` reason. */
export const reasonKey = (key: MessageKey): string => `ext.strava.${key}`;

/**
 * What a not-ready state draws. Not connected, or no client
 * id and secret entered yet (both `unavailable.permission`), is
 * the extension's own quiet line pointing to Settings, never a sign-in
 * prompt. Every other engine reason (`unavailable.reconnect`,
 * `unavailable.disabled`, `no-data` for offline or a timeout) is passed
 * through: the engine owns those words.
 */
export function emptyReason(reason: string | undefined, fallback: MessageKey): string {
  if (reason === "unavailable.permission") return reasonKey("empty.notConnected");
  return reason ?? reasonKey(fallback);
}

/** "TrailRun" -> "Trail Run", for a sport type the locale table lacks. */
const words = (type: string) => type.replace(/([a-z0-9])([A-Z])/g, "$1 $2");

/** The sport's label: the locale's, else Strava's type split into words. */
export function sportLabel(sport: string, t: SdkTranslate): string {
  if (sport === "") return t("sport.Workout");
  const key = `sport.${sport}`;
  const label = t(key);
  return label === key ? words(sport) : label;
}

/** A distance in the user's measurement system (`format.distance`, SDK 1.4.0), metric km before 1.4. */
export function distanceText(meters: number, format: SdkFormat): string {
  return format.distance ? format.distance(meters) : format.number(meters / 1000, { unit: "km", digits: 1 });
}

/** "Ride · 45 min · 18.2 km"; without a distance (weight training, yoga) "Yoga · 30 min". */
export function activityDetail(a: Activity, format: SdkFormat, t: SdkTranslate): string {
  const vars = { sport: sportLabel(a.sport, t), time: format.duration(a.movingS * 1000) };
  return a.distanceM > 0 ? t("activity.detailDistance", { ...vars, distance: distanceText(a.distanceM, format) }) : t("activity.detail", vars);
}

export const activityTitle = (a: Activity, t: SdkTranslate): string => a.name ?? t("activity.untitled");
