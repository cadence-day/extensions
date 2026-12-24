/**
 * Synthetic plays for sample mode (gallery previews, edit mode) and tests.
 * Invented titles, artists, ids and times only: nothing here comes from a
 * real Spotify account or catalogue.
 */
import type { WidgetSize, WidgetState } from "@cadence-day/extensions-sdk";
import { groupPlays, parsePlay, type Fragment, type Span } from "./tracks.js";

const MIN = 60_000;
const SAMPLES = [
  { id: "synthetic01", name: "Example Song One", artists: ["Example Artist"], duration_ms: 4 * MIN },
  { id: "synthetic02", name: "Example Song Two", artists: ["Sample Band"], duration_ms: 3 * MIN },
  { id: "synthetic03", name: "Placeholder Tune", artists: ["Sample Band", "Example Artist"], duration_ms: 5 * MIN },
  { id: "synthetic04", name: "Test Track", artists: ["The Fixtures"], duration_ms: 4 * MIN },
];

/** 09:00 to 10:00 local on a fixed synthetic day (15 January 2026). */
export function sampleFragment(): Span {
  const startMs = new Date(2026, 0, 15, 9, 0).getTime();
  return { startMs, endMs: startMs + 60 * MIN };
}

/** One `PlayHistory` item as Spotify shapes it. */
export function sampleItem(sample: number, playedAtMs: number) {
  const { id, name, artists, duration_ms } = SAMPLES[sample % SAMPLES.length]!;
  return {
    played_at: new Date(playedAtMs).toISOString(),
    track: { id, name, duration_ms, artists: artists.map((a) => ({ name: a })), external_urls: { spotify: `https://open.spotify.com/track/${id}` } },
  };
}

function sample(seed: number): WidgetState<Fragment> {
  const count = 3 + (Math.abs(Math.trunc(seed)) % 5);
  const { startMs } = sampleFragment();
  const plays = Array.from({ length: count }, (_, i) => parsePlay(sampleItem(i, startMs + i * 5 * MIN))!);
  return { status: "ready", data: groupPlays(plays, false) };
}

export function widgetFixtures(seed: number, _size: WidgetSize): WidgetState<Fragment> {
  void _size; // one layout: the widget is flow only
  return sample(seed);
}

export const sheetFixtures = (seed: number): WidgetState<Fragment> => sample(seed);
