/**
 * The Strava extension (`@cadence-day/ext-strava`, #2447, PRD §11.6): the
 * `activities` flow widget and the `activities` detail sheet, over
 * `auth.oauth` (Strava, `activity:read`, direct flow with the user's own Strava app), `network.fetch`
 * (`www.strava.com/api/v3/`, GET) and `links.open`
 * (`www.strava.com/activities/`, "View on Strava"). The engine signs in,
 * holds the token and the user's client id and secret, and makes every request; this code only declares them.
 */
import { defineExtension, type ExtensionManifest } from "@cadence-day/extensions-sdk";
import manifest from "../manifest.json";
import { activitiesSheet } from "./detail.js";
import { activitiesWidget } from "./widget.js";

export type { Activity, DayTotals, SheetData, SheetParams, Span, WidgetData } from "./activities.js";
export {
  ACTIVITIES_PATH, ACTIVITY_URL, MAX_DAY_OFFSET, MIN_DAY_OFFSET, STRAVA_HOST, WEEK_DAYS, WEEK_PER_PAGE, WIDGET_CAP, WIDGET_PER_PAGE,
  activityUrl, parseActivities, stepDay, weekSpan,
} from "./activities.js";

export default defineExtension({
  // JSON imports widen literal types; `cadence-ext-check manifest` validates the file itself.
  manifest: manifest as unknown as ExtensionManifest,
  widgets: [activitiesWidget],
  detailSheet: activitiesSheet,
});
