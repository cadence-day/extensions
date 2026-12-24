/**
 * Pure logic for the Spotify extension: the one request it declares, how it
 * reads Spotify's answer, which plays belong to the fragment, repeats, and
 * what Spotify's limited history does and does not tell. No I/O, no clock, no
 * token: the engine makes the request, attaches the token and hands back
 * `{ status, json }`.
 */
import { checkLinkUrl, type CapabilityQuery, type CapabilityResults, type FetchResponse, type LinkHostGrant } from "@cadence-day/extensions-sdk";

export const SPOTIFY_HOST = "api.spotify.com";
export const RECENTLY_PLAYED_PATH = "/v1/me/player/recently-played";
/** Where "Open in Spotify" may point (`links.open`). */
export const TRACK_LINKS: readonly LinkHostGrant[] = [{ host: "open.spotify.com", pathPrefix: "/track/" }];
/** The most plays one request asks for (README). */
export const HISTORY_LIMIT = 50;
/** Tracks the widget draws before "+N more". */
export const WIDGET_CAP = 2;
/** `network.fetch` result key. */
export const PLAYS_KEY = "plays";

export interface Span {
  startMs: number;
  endMs: number;
}

/** One play of one track. Display only: never stored. */
export interface Play {
  /** Spotify's track id, else title and artist: what counts as "the same track". */
  key: string;
  /** Null when missing or blank: the component shows the untitled label. */
  title: string | null;
  artist: string | null;
  /** Null without a link inside {@link TRACK_LINKS}: the track is drawn without one. */
  url: string | null;
  startMs: number;
  /** The track's length, not how long it was played: Spotify does not say that. */
  durationMs: number;
}

/** A track in the fragment: its first play there, and how often it was played. */
export interface Track extends Play {
  plays: number;
}

export interface Fragment {
  /** In the order first played. */
  tracks: Track[];
  /** All plays, repeats included. */
  count: number;
  /** The summed track lengths. */
  durationMs: number;
  /** The fragment starts before the oldest play returned: earlier music may be missing. */
  partial: boolean;
}

/**
 * When a play started, from Spotify's `played_at`. Spotify does not say
 * whether that instant is the start or the end of the play, and reports
 * disagree. This takes it as the start, which shows Spotify's own time
 * unchanged. If it proves to be the end, return `playedAtMs - durationMs`
 * here: nothing else reads `played_at`.
 */
export function playStartMs(playedAtMs: number, _durationMs: number): number {
  void _durationMs;
  return playedAtMs;
}

/** The one GET: the newest plays, with no `before` or `after` cursor. */
export const playsQuery = (): CapabilityQuery => ({
  capability: "network.fetch",
  key: PLAYS_KEY,
  params: { host: SPOTIFY_HOST, path: RECENTLY_PLAYED_PATH, method: "GET", query: { limit: HISTORY_LIMIT } },
});

type Json = Record<string, unknown>;
const object = (v: unknown): Json | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : null);
const string = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);

/** One `PlayHistory` item, or null when it has no track or no readable time. */
export function parsePlay(item: unknown): Play | null {
  const track = object(object(item)?.track);
  const playedAt = string(object(item)?.played_at);
  const playedAtMs = playedAt ? Date.parse(playedAt) : Number.NaN;
  if (!track || !Number.isFinite(playedAtMs)) return null;
  const durationMs = typeof track.duration_ms === "number" && track.duration_ms > 0 ? track.duration_ms : 0;
  const title = string(track.name);
  const artists = Array.isArray(track.artists) ? track.artists.map((a) => string(object(a)?.name)).filter((n) => n !== null) : [];
  const artist = artists.length > 0 ? artists.join(", ") : null;
  return {
    key: string(track.id) ?? JSON.stringify([title, artist]),
    title,
    artist,
    url: checkLinkUrl(object(track.external_urls)?.spotify, TRACK_LINKS),
    startMs: playStartMs(playedAtMs, durationMs),
    durationMs,
  };
}

/** What Spotify's answer means for a fragment. */
export type Answer =
  | { kind: "tracks"; fragment: Fragment }
  /** Nothing played in the fragment, and the history reaches back far enough to say so. */
  | { kind: "none" }
  /** Nothing matched, and the fragment starts before the oldest play returned. */
  | { kind: "tooOld" }
  | { kind: "rateLimited" }
  | { kind: "refused" }
  | { kind: "noData" };

/**
 * Reads the answer for a half-open fragment. Anything before the oldest play
 * returned is unknown, however many came back: a short list does not prove
 * that nothing older exists. So "none" needs the oldest play at or before the
 * fragment's start, or an empty list. A 401 never reaches here: the engine refreshes once, retries once,
 * then answers `unavailable.reconnect` without calling `select`. A list none
 * of whose items can be read is `noData`, never "no music".
 */
export function readAnswer(res: FetchResponse | undefined, span: Span): Answer {
  if (!res) return { kind: "noData" };
  if (res.status === 429) return { kind: "rateLimited" };
  if (res.status === 403) return { kind: "refused" };
  const items = object(res.json)?.items;
  if (res.status !== 200 || !Array.isArray(items)) return { kind: "noData" };
  const plays = (items as unknown[]).map(parsePlay).filter((p) => p !== null);
  if (plays.length === 0 && items.length > 0) return { kind: "noData" };
  const partial = plays.length > 0 && span.startMs < Math.min(...plays.map((p) => p.startMs));
  const inside = plays.filter((p) => p.startMs >= span.startMs && p.startMs < span.endMs).sort((a, b) => a.startMs - b.startMs);
  if (inside.length === 0) return { kind: partial ? "tooOld" : "none" };
  return { kind: "tracks", fragment: groupPlays(inside, partial) };
}

/** Repeats folded into their first play. `plays` must be in time order. */
export function groupPlays(plays: readonly Play[], partial: boolean): Fragment {
  const tracks = new Map<string, Track>();
  for (const p of plays) {
    const seen = tracks.get(p.key);
    if (seen) seen.plays++;
    else tracks.set(p.key, { ...p, plays: 1 });
  }
  return { tracks: [...tracks.values()], count: plays.length, durationMs: plays.reduce((s, p) => s + p.durationMs, 0), partial };
}

export const fetched = (results: CapabilityResults): FetchResponse | undefined => results["network.fetch"]?.[PLAYS_KEY];
