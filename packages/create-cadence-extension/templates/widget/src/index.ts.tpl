/**
 * {{displayName}}: {{summary}}
 * One widget, `main`, that opens the detail sheet `hour` on a tap. Both are
 * declared in manifest.json; defineExtension checks that they agree.
 */
import { defineExtension/*TS*/, type ExtensionManifest/*/TS*/ } from "@cadence-day/extensions-sdk";
import manifest from "../manifest.json";
import { hourSheet } from "./detail{{jsx}}";
import { mainWidget } from "./widget{{jsx}}";

export default defineExtension({
  // JSON imports widen literal types; `npm run validate` checks the file itself.
  manifest: manifest/*TS*/ as unknown as ExtensionManifest/*/TS*/,
  widgets: [mainWidget],
  detailSheet: hourSheet,
});
