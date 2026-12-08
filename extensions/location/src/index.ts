/**
 * The Location reference extension (`@cadence-day/ext-location`, PRD §8), SDK
 * 1.4.0: the `map` widget (half, Tier 2, the SDK `Map` primitive with
 * markers, routes and a still, fitted camera; a tap opens the engine's
 * fullscreen map) and the `journey` detail sheet (one `day` window at a
 * time), over `location.segments` with `precision: "path"` and the
 * `radius`, `distance`, `activity` and `segmentTimes` fields. The "Show the
 * map on a fragment" preference gates the widget. Capture, its permission
 * and the fullscreen map stay the engine's. No native import: SDK primitives
 * draw everything.
 */
import { defineExtension, type ExtensionManifest } from "@cadence-day/extensions-sdk";
import manifest from "../manifest.json";
import { journeySheet } from "./detail.js";
import { mapWidget } from "./widget.js";

export type {
  JourneyData, JourneyNav, JourneyParams, JourneySegment, LatLng, MapData, MapJourney, MapPoint, MapStay, SegmentRow, SegmentShapes,
} from "./segments.js";
export {
  JOURNEY_DAYS, MAX_DAY_OFFSET, MAX_JOURNEYS, MAX_STAYS, MIN_DAY_OFFSET, distanceM, emptyDayNav, fullscreenParams, journeyDistanceM, journeyForDay,
  mapForHour, normalizeParams, pathLengthM, segmentRows, segmentShapes, stepDay, trueDurationMs,
} from "./segments.js";
export { segmentDetail } from "./detail.js";

export default defineExtension({
  // JSON imports widen literal types; `cadence-ext-check manifest` validates the file itself.
  manifest: manifest as unknown as ExtensionManifest,
  widgets: [mapWidget],
  detailSheet: journeySheet,
});
