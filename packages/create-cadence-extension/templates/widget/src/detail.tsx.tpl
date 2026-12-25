/**
 * The `hour` detail sheet: opened from the widget. It sees each capability's
 * `detailWindow` (manifest.json) instead of its `window`, so it can show more
 * than the hour, never more than the user granted. `ctx.windowStartMs` and
 * `ctx.windowEndMs` are the hour the sheet was opened from.
 */
/*TS*/import type { ExtensionDetailProps, ExtensionDetailSheet } from "@cadence-day/extensions-sdk";
/*/TS*/import { hourQueries, summarize/*TS*/, type HourSummary/*/TS*/ } from "./summary.js";
import { sampleSummary } from "./fixtures.js";

function HourSheet({ state, ui, format, t }/*TS*/: ExtensionDetailProps<HourSummary>/*/TS*/) {
  if (state.status !== "ready") {
    return <ui.Empty reasonKey={state.status === "empty" ? state.reason : "no-data"} />;
  }
  const { startMs, endMs, reads } = state.data;
  return (
    <ui.Card accessibilityLabel={t("detail.hour.label")}>
      <ui.Text role="title">{t("detail.hour.title")}</ui.Text>
      <ui.Text color="muted">{t("widget.main.hour", { start: format.time(startMs), end: format.time(endMs) })}</ui.Text>
      <ui.Section title={t("detail.hour.reads")}>
        {reads.length > 0 ? (
          <ui.List limit={reads.length}>
            {reads.map((r) => (
              <ui.Row key={r.capability} title={r.capability} detail={t("widget.main.rows", { count: r.rows })} />
            ))}
          </ui.List>
        ) : (
          <ui.Text color="muted">{t("detail.hour.nothing")}</ui.Text>
        )}
      </ui.Section>
    </ui.Card>
  );
}

export const hourSheet/*TS*/: ExtensionDetailSheet<HourSummary>/*/TS*/ = {
  key: "hour",
  request: () => hourQueries(),
  select: (results, ctx) => ({ status: "ready", data: summarize(results, { startMs: ctx.windowStartMs, endMs: ctx.windowEndMs }) }),
  fixtures: (seed) => ({ status: "ready", data: sampleSummary(seed) }),
  Component: HourSheet,
};
