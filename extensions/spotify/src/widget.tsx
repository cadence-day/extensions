/**
 * The `tracks` flow widget: how many tracks were played in the fragment and
 * about how long they are, then at most two of them with their artist and
 * "×n" for repeats, then "+N more" plays. A tap on a track opens it in
 * Spotify; a tap on the rest of the card opens the sheet (innermost press
 * wins).
 */
import type { ExtensionWidget, ExtensionWidgetProps } from "@cadence-day/extensions-sdk";
import { widgetFixtures } from "./fixtures.js";
import { emptyReason, reasonKey, summary, trackArtist, trackTitle } from "./i18n.js";
import { WIDGET_CAP, fetched, playsQuery, readAnswer, type Answer, type Fragment } from "./tracks.js";

function TracksWidget({ state, ui, format, t }: ExtensionWidgetProps<Fragment>) {
  if (state.status !== "ready") return <ui.Empty reasonKey={emptyReason(state)} />;
  const shown = state.data.tracks.slice(0, WIDGET_CAP);
  const more = state.data.count - shown.reduce((s, track) => s + track.plays, 0);
  return (
    <ui.Card accessibilityLabel={t("widget.tracks.label")} onPress={{ action: "openDetail" }}>
      <ui.Stack direction="row" gap={8}>
        <ui.Text>{summary(state.data, format, t)}</ui.Text>
        <ui.Text role="caption" color="muted">{t("attribution")}</ui.Text>
      </ui.Stack>
      <ui.List limit={shown.length}>
        {shown.map((track) => {
          const title = trackTitle(track, t);
          const row = <ui.Row key={track.key} title={title} detail={trackArtist(track, t)} />;
          if (!track.url) return row;
          return (
            <ui.Card key={track.key} accessibilityLabel={t("track.openLabel", { title, artist: trackArtist(track, t) })} onPress={{ action: "openLink", params: { url: track.url } }}>
              {row}
            </ui.Card>
          );
        })}
      </ui.List>
      {more > 0 ? <ui.Text role="caption" color="muted">{t("widget.tracks.more", { count: more })}</ui.Text> : null}
      {state.data.partial ? <ui.Text role="caption" color="muted">{t("partial")}</ui.Text> : null}
    </ui.Card>
  );
}

/** The widget's and the sheet's state for an answer. */
export function stateOf(answer: Answer) {
  switch (answer.kind) {
    case "tracks":
      return { status: "ready", data: answer.fragment } as const;
    case "noData":
      return { status: "empty", reason: "no-data" } as const;
    default:
      return { status: "empty", reason: reasonKey(`empty.${answer.kind}`) } as const;
  }
}

export const tracksWidget: ExtensionWidget<Fragment> = {
  key: "tracks",
  request: () => [playsQuery()],
  select: (results, ctx) => stateOf(readAnswer(fetched(results), { startMs: ctx.startMs, endMs: ctx.endMs })),
  fixtures: widgetFixtures,
  Component: TracksWidget,
};
