/**
 * {{displayName}}: {{summary}}
 * A Tier 1 card has no code: manifest.json's `timesliceMetrics` says what to
 * read (a `health.hourly` metric) and how to draw it, and the app draws it.
 * This module only exports the definition, with no Tier 2 widget.
 */
import { defineExtension/*TS*/, type ExtensionManifest/*/TS*/ } from "@cadence-day/extensions-sdk";
import manifest from "../manifest.json";

export default defineExtension({
  // JSON imports widen literal types; `npm run validate` checks the file itself.
  manifest: manifest/*TS*/ as unknown as ExtensionManifest/*/TS*/,
  widgets: [],
});
