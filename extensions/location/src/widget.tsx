/**
 * The `map` widget (half, Tier 2, PRD §8): today's timeslice map thumbnail,
 * drawn with the SDK `Map` primitive. Where the hour held a stay, its
 * centroid; where it held a journey, its path; both when it held both, the
 * longest six of each. It never fetches: `request` asks for
 * `location.segments`, the engine resolves it on the `fragment` window, and
 * `select` keeps what it can draw. With nothing to draw the state is empty,
 * which the sheet shows as nothing at all (today's "absent entirely"). A tap
 * opens the day's journey. The "Show the map on a fragment" preference gates
 * the whole widget (`gates: [{ widget: "map" }]`), so the engine hides it
 * before any request while that is off.
 */
import type { ExtensionWidget, ExtensionWidgetProps } from "@cadence-day/extensions-sdk";
import { mapFixtures } from "./fixtures.js";
import { reasonKey } from "./i18n.js";
import { mapForHour, type MapData } from "./segments.js";

function MapWidget({ state, ui, t }: ExtensionWidgetProps<MapData>) {
  if (state.status !== "ready") {
    return <ui.Empty reasonKey={state.status === "empty" ? state.reason : reasonKey("empty.noLocation")} />;
  }
  return (
    <ui.Card accessibilityLabel={t("widget.map.label")} onPress={{ action: "openDetail" }}>
      <ui.Map points={state.data.points} />
    </ui.Card>
  );
}

export const mapWidget: ExtensionWidget<MapData> = {
  key: "map",
  request: () => [{ capability: "location.segments" }],
  select: (results, ctx) => {
    const data = mapForHour(results["location.segments"], { startMs: ctx.startMs, endMs: ctx.endMs });
    return data ? { status: "ready", data } : { status: "empty", reason: reasonKey("empty.noLocation") };
  },
  fixtures: mapFixtures,
  Component: MapWidget,
};
