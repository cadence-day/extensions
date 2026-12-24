/**
 * The `tracks` detail sheet: every track played in the fragment, in the order
 * first played, with that time, its title, artist and "×n" for repeats, and
 * "Open in Spotify". No album art, no totals across fragments, nothing kept.
 */
import type { ExtensionDetailProps, ExtensionDetailSheet } from "@cadence-day/extensions-sdk";
import { sheetFixtures } from "./fixtures.js";
import { emptyReason, summary, trackArtist, trackTitle } from "./i18n.js";
import { fetched, playsQuery, readAnswer, type Fragment } from "./tracks.js";
import { stateOf } from "./widget.js";

function TracksSheet({ state, ui, format, t }: ExtensionDetailProps<Fragment>) {
  if (state.status !== "ready") return <ui.Empty reasonKey={emptyReason(state)} />;
  return (
    <ui.Card accessibilityLabel={t("detail.tracks.label")}>
      <ui.Text role="title">{summary(state.data, format, t)}</ui.Text>
      {state.data.partial ? <ui.Text role="caption" color="muted">{t("partial")}</ui.Text> : null}
      <ui.Stack direction="column" gap={8}>
        {state.data.tracks.map((track) => (
          <ui.Stack key={track.key} direction="column" gap={4}>
            <ui.Row title={trackTitle(track, t)} detail={t("track.detail", { time: format.time(track.startMs), artist: trackArtist(track, t) })} />
            {track.url ? <ui.Button label={t("track.open")} onPress={{ action: "openLink", params: { url: track.url } }} /> : null}
          </ui.Stack>
        ))}
      </ui.Stack>
      <ui.Text role="caption" color="muted">{t("attribution")}</ui.Text>
    </ui.Card>
  );
}

export const tracksSheet: ExtensionDetailSheet<Fragment> = {
  key: "tracks",
  request: () => [playsQuery()],
  select: (results, ctx) => stateOf(readAnswer(fetched(results), { startMs: ctx.windowStartMs, endMs: ctx.windowEndMs })),
  fixtures: sheetFixtures,
  Component: TracksSheet,
};
