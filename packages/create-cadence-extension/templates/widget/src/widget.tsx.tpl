/**
 * The `main` widget (Tier 2): drawn in the hour sheet with SDK primitives
 * only. A tap on the card opens the `hour` detail sheet: the press is data
 * (`{ action: "openDetail" }`), which the engine checks and runs, so none of
 * this code runs on a tap.
 */
/*TS*/import type { ExtensionWidget, ExtensionWidgetProps } from "@cadence-day/extensions-sdk";
/*/TS*/import { hourQueries, summarize/*TS*/, type HourSummary/*/TS*/ } from "./summary.js";
import { sampleSummary } from "./fixtures.js";

function MainWidget({ state, ui, format, t }/*TS*/: ExtensionWidgetProps<HourSummary>/*/TS*/) {
  if (state.status !== "ready") {
    // The engine owns the words for "nothing here" and "not allowed".
    return <ui.Empty reasonKey={state.status === "empty" ? state.reason : "no-data"} />;
  }
  const { startMs, endMs, reads } = state.data;
  return (
    <ui.Card accessibilityLabel={t("widget.main.label")} onPress={{ action: "openDetail" }}>
      <ui.Text role="title">{t("widget.main.hour", { start: format.time(startMs), end: format.time(endMs) })}</ui.Text>
      {reads.length > 0 ? (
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
