/**
 * The `map` widget (half, Tier 2, PRD §8): today's timeslice map thumbnail,
 * drawn with the SDK `Map` primitive (1.4.0). Each stay is a marker with its
 * radius, each journey a route with a marker at its end, all in the
 * fragment's activity colour, still (`interactive: false`) and framed to fit
 * every stay's circle and route; the six longest of each. It never fetches:
 * `request` asks for `location.segments` on the `fragment` window, filtered
 * to the fragment's activity as today's thumbnail is, and `select` keeps
 * what it can draw. With nothing to draw the state is empty, which the sheet
 * shows as nothing at all (today's "absent entirely").
 *
 * A tap on the map opens the engine's fullscreen map (`openFullscreenMap`),
 * as a tap on today's thumbnail does. "Journey" below it opens the journey
 * sheet. The "Show the map on a fragment" preference gates the whole widget
 * (`gates: [{ widget: "map" }]`), so the engine hides it before any request
 * while that is off.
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
    <ui.Stack direction="column" gap={8}>
      <ui.Card accessibilityLabel={t("widget.map.label")} onPress={{ action: "openFullscreenMap" }}>
        <ui.Map markers={state.data.markers} routes={state.data.routes} interactive={false} fit="all" />
      </ui.Card>
      <ui.Button label={t("widget.map.journey")} onPress={{ action: "openDetail" }} />
    </ui.Stack>
  );
}

export const mapWidget: ExtensionWidget<MapData> = {
  key: "map",
  // Today's thumbnail shows only the segments attributed to the fragment's own activity.
  request: (ctx) => [{ capability: "location.segments", ...(ctx.activityId ? { params: { activityId: ctx.activityId } } : {}) }],
  select: (results, ctx) => {
    const data = mapForHour(results["location.segments"], { startMs: ctx.startMs, endMs: ctx.endMs });
    return data ? { status: "ready", data } : { status: "empty", reason: reasonKey("empty.noLocation") };
  },
  fixtures: mapFixtures,
  Component: MapWidget,
};
