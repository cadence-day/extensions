/**
 * The GitHub extension (`@cadence-day/ext-github`): the `work` flow widget and
 * the `work` detail sheet, over `auth.oauth` (GitHub, no scopes: a GitHub App
 * carries its own read permissions), `network.fetch` (`api.github.com/graphql`,
 * POST, `query-only`) and `links.open` (`github.com`, a tap on a pull
 * request). The engine signs in, holds the token and makes every request.
 */
import { defineExtension, type ExtensionManifest } from "@cadence-day/extensions-sdk";
import manifest from "../manifest.json";
import { workSheet } from "./detail.js";
import { workWidget } from "./widget.js";

export type { Commit, Pull, PullState, Repo, Work } from "./work.js";
export type { Span } from "./plan.js";

export default defineExtension({
  // JSON imports widen literal types; `cadence-ext-check manifest` validates the file itself.
  manifest: manifest as unknown as ExtensionManifest,
  widgets: [workWidget],
  detailSheet: workSheet,
});
