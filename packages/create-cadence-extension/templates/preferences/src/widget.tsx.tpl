/**
 * The `main` widget (Tier 2), with the `showReads` preference: drawn in the
 * hour sheet with SDK primitives only. It never fetches: `request` names
 * capabilities, the engine resolves them for the hour, and `select` turns the
 * answers into what the component draws.
 */
/*TS*/import type { ExtensionWidget, ExtensionWidgetProps } from "@cadence-day/extensions-sdk";
/*/TS*/import { hourQueries, summarize/*TS*/, type HourSummary/*/TS*/ } from "./summary.js";
import { sampleSummary } from "./fixtures.js";

function MainWidget({ state, ui, format, t, preferences }/*TS*/: ExtensionWidgetProps<HourSummary>/*/TS*/) {
  if (state.status !== "ready") {
    // The engine owns the words for "nothing here" and "not allowed".
    return <ui.Empty reasonKey={state.status === "empty" ? state.reason : "no-data"} />;
  }
  const { startMs, endMs, reads } = state.data;
  // Read-only: the app's settings screen changes it. Optional, so an older host still works.
  const showReads = preferences?.showReads !== false;
  return (
    <ui.Card accessibilityLabel={t("widget.main.label")}>
      <ui.Text role="title">{t("widget.main.hour", { start: format.time(startMs), end: format.time(endMs) })}</ui.Text>
      {showReads && reads.length > 0 ? (
        <ui.List limit={reads.length}>
          {reads.map((r) => (
            <ui.Row key={r.capability} title={r.capability} detail={t("widget.main.rows", { count: r.rows })} />
          ))}
        </ui.List>
      ) : null}
    </ui.Card>
  );
}

export const mainWidget/*TS*/: ExtensionWidget<HourSummary>/*/TS*/ = {
  key: "main",
  request: () => hourQueries(),
  select: (results, ctx) => ({ status: "ready", data: summarize(results, ctx) }),
  fixtures: (seed) => ({ status: "ready", data: sampleSummary(seed) }),
  Component: MainWidget,
};
