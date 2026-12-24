/**
 * A synthetic fixture for the `spotify` provider: flow `direct`, one GET, a
 * link per track, and a fragment older than the last 50 plays that says so
 * instead of "No music". It takes `played_at` as the play's one time. The
 * user brings the client id, so "not connected" says "Set up": the same
 * words, and the same settings screen, with or without an id entered.
 */
import {
  checkLinkUrl, defineExtension, type CapabilityQuery, type CapabilityResults, type ExtensionDetailProps, type ExtensionManifest,
  type ExtensionWidgetProps, type WidgetState,
} from "@cadence-day/extensions-sdk";
import manifest from "../manifest.json";

const LIMIT = 50;
interface Track { title: string; artist: string; url: string | null; playedMs: number }

const request = (): CapabilityQuery[] => [
  { capability: "network.fetch", key: "plays", params: { host: "api.spotify.com", path: "/v1/me/player/recently-played", method: "GET", query: { limit: LIMIT } } },
];
const empty = (key: string): WidgetState<never> => ({ status: "empty", reason: `ext.spotify-peek.${key}` });
function select(results: CapabilityResults, startMs: number, endMs: number): WidgetState<Track[]> {
  const res = results["network.fetch"]?.plays;
  if (res?.status === 403) return empty("empty.refused");
  const items = (res?.json as { items?: any[] } | undefined)?.items; // eslint-disable-line @typescript-eslint/no-explicit-any
  if (res?.status !== 200 || !items) return empty("empty.unread");
  const all: Track[] = items.map((i) => ({
    title: i.track.name, artist: i.track.artists[0].name, playedMs: Date.parse(i.played_at),
    url: checkLinkUrl(i.track.external_urls.spotify, [{ host: "open.spotify.com", pathPrefix: "/track/" }]),
  }));
  const played = all.filter((p) => p.playedMs >= startMs && p.playedMs < endMs).reverse();
  if (played.length) return { status: "ready", data: played };
  const older = all.length >= LIMIT && startMs < Math.min(...all.map((p) => p.playedMs));
  return empty(older ? "empty.tooOld" : "empty.none");
}
const fixtures = (): WidgetState<Track[]> => ({ status: "ready", data: [{ title: "Example song", artist: "Example artist", url: "https://open.spotify.com/track/example1", playedMs: 0 }] });
const OWN_WORDS: Record<string, string> = { "no-data": "ext.spotify-peek.empty.unread", "unavailable.permission": "ext.spotify-peek.empty.setUp" };
const reasonOf = (s: WidgetState<Track[]>) => (s.status !== "empty" ? "loading" : (OWN_WORDS[s.reason] ?? s.reason));

function TracksWidget({ state, ui, t }: ExtensionWidgetProps<Track[]>) {
  if (state.status !== "ready") return <ui.Empty reasonKey={reasonOf(state)} />;
  return <ui.Card onPress={{ action: "openDetail" }}><ui.Text>{t("count", { count: state.data.length })}</ui.Text></ui.Card>;
}
function TracksSheet({ state, ui, format, t }: ExtensionDetailProps<Track[]>) {
  if (state.status !== "ready") return <ui.Empty reasonKey={reasonOf(state)} />;
  return (
    <ui.Stack>
      {state.data.map((p) => (
        <ui.Stack key={p.playedMs}>
          <ui.Row title={p.title} detail={`${format.time(p.playedMs)} ${p.artist}`} />
          {p.url ? <ui.Button label={t("open")} onPress={{ action: "openLink", params: { url: p.url } }} /> : null}
        </ui.Stack>
      ))}
    </ui.Stack>
  );
}

export default defineExtension({
  manifest: manifest as unknown as ExtensionManifest,
  widgets: [{ key: "tracks", request, select: (r, c) => select(r, c.startMs, c.endMs), fixtures, Component: TracksWidget }],
  detailSheet: { key: "tracks", request, select: (r, c) => select(r, c.windowStartMs, c.windowEndMs), fixtures, Component: TracksSheet },
});
