/**
 * {{displayName}}: {{summary}}
 * One widget, `main`, declared in manifest.json and defined here.
 * defineExtension checks that the two agree when this file is imported.
 */
import { defineExtension/*TS*/, type ExtensionManifest/*/TS*/ } from "@cadence-day/extensions-sdk";
import manifest from "../manifest.json";
import { mainWidget } from "./widget{{jsx}}";

export default defineExtension({
  // JSON imports widen literal types; `npm run validate` checks the file itself.
  manifest: manifest/*TS*/ as unknown as ExtensionManifest/*/TS*/,
  widgets: [mainWidget],
});
