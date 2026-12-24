/**
 * The Spotify extension (`@cadence-day/ext-spotify`): the `tracks` flow widget
 * and the `tracks` detail sheet, over `auth.oauth` (Spotify,
 * `user-read-recently-played`, PKCE, direct, the user's own client id),
 * `network.fetch` (one GET, the recently played tracks) and `links.open`
 * (`open.spotify.com/track/`). The engine signs in, holds the token and makes
 * every request; this code only declares them.
 */
import { defineExtension, type ExtensionManifest } from "@cadence-day/extensions-sdk";
import manifest from "../manifest.json";
import { tracksSheet } from "./detail.js";
import { tracksWidget } from "./widget.js";

export {
  HISTORY_LIMIT, RECENTLY_PLAYED_PATH, SPOTIFY_HOST, TRACK_LINKS, WIDGET_CAP, groupPlays, parsePlay, playStartMs, readAnswer,
} from "./tracks.js";
export type { Answer, Fragment, Play, Span, Track } from "./tracks.js";

export default defineExtension({
  // JSON imports widen literal types; `cadence-ext-check manifest` validates the file itself.
  manifest: manifest as unknown as ExtensionManifest,
  widgets: [tracksWidget],
  detailSheet: tracksSheet,
});
