/**
 * {{displayName}}: {{summary}}
 * One widget, `main`, and one preference, `showReads`, both declared in
 * manifest.json. The app's settings screen draws the switch; the widget only
 * reads its value.
 */
import { defineExtension/*TS*/, type ExtensionManifest/*/TS*/ } from "@cadence-day/extensions-sdk";
import manifest from "../manifest.json";
import { mainWidget } from "./widget{{jsx}}";

export default defineExtension({
  // JSON imports widen literal types; `npm run validate` checks the file itself.
  manifest: manifest/*TS*/ as unknown as ExtensionManifest/*/TS*/,
  widgets: [mainWidget],
});
