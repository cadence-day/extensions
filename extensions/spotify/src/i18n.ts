/**
 * Strings come from the engine's `t` prop, which reads the manifest's
 * `locales` tables. The one key the extension builds itself is an `Empty`
 * reason, which the engine resolves under `ext.spotify.*`.
 */
import type { SdkFormat, SdkTranslate, WidgetState } from "@cadence-day/extensions-sdk";
import type en from "../locales/en.json";
import type { Fragment, Track } from "./tracks.js";

export type MessageKey = keyof typeof en;

/** The full key the engine resolves for an `Empty` reason. */
export const reasonKey = (key: MessageKey): string => `ext.spotify.${key}`;

/**
 * What a not-ready state draws. Not connected, or no client id yet
 * (`unavailable.permission`), points to Settings; offline or a timeout
 * (`no-data`) names Spotify. The other engine reasons
 * (`unavailable.reconnect`, `unavailable.disabled`) are the engine's words.
 */
export function emptyReason(state: WidgetState<unknown>): string {
  const reason = state.status === "empty" ? state.reason : undefined;
  if (reason === "unavailable.permission") return reasonKey("empty.setUp");
  if (reason === undefined || reason === "no-data") return reasonKey("empty.unread");
  return reason;
}

/** "7 tracks · about 26 min"; "About" because only the tracks' lengths are known. */
export function summary({ count, durationMs }: Fragment, format: SdkFormat, t: SdkTranslate): string {
  const tracks = count === 1 ? t("summary.count.one") : t("summary.count.other", { count });
  return durationMs > 0 ? t("summary.time", { count: tracks, time: format.duration(durationMs) }) : tracks;
}

export const trackTitle = (track: Track, t: SdkTranslate): string => track.title ?? t("track.untitled");

/** The artist, with "×n" when the track was played more than once. */
export function trackArtist(track: Track, t: SdkTranslate): string {
  const artist = track.artist ?? t("track.unknownArtist");
  return track.plays > 1 ? t("track.repeats", { artist, count: track.plays }) : artist;
}
