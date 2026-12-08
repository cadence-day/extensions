/**
 * The Location reference extension (`@cadence-day/ext-location`, PRD §8), SDK
 * 1.3.0: the `map` widget (half, Tier 2, the SDK `Map` primitive) and the
 * `journey` detail sheet, over `location.segments` with `precision: "path"`
 * only. The "Show the map on a fragment" preference gates the widget.
 * Capture, its permission and the fullscreen map stay the engine's. No
 * native import: SDK primitives draw everything.
 */
import { defineExtension, type ExtensionManifest } from "@cadence-day/extensions-sdk";
import manifest from "../manifest.json";
import { journeySheet } from "./detail.js";
import { mapWidget } from "./widget.js";

export type { JourneyData, JourneyParams, JourneySegment, LatLng, MapData, MapJourney, MapPoint, MapStay, SegmentRow } from "./segments.js";
export {
  JOURNEY_DAYS, MAX_DAY_OFFSET, MAX_JOURNEYS, MAX_STAYS, MIN_DAY_OFFSET, daysFor, distanceM, journeyForDay, mapForHour, normalizeParams,
  pathLengthM, segmentPoints, segmentRows, stepDay,
} from "./segments.js";

export default defineExtension({
  // JSON imports widen literal types; `cadence-ext-check manifest` validates the file itself.
  manifest: manifest as unknown as ExtensionManifest,
  widgets: [mapWidget],
  detailSheet: journeySheet,
});
