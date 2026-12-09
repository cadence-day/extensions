/**
 * The `activities` flow widget (Tier 2, #2447): the Strava activities that
 * started in the fragment, at most three, then "+N more", each with its
 * sport, moving time and distance. It never fetches: `request` declares one
 * GET, the engine checks it against the grant, attaches the token and makes
 * it, and `select` keeps what started in the fragment. A tap opens the
 * seven-day sheet.
 */
import type { ExtensionWidget, ExtensionWidgetProps } from "@cadence-day/extensions-sdk";
import { WIDGET_KEY, WIDGET_PER_PAGE, activitiesInFragment, activitiesQuery, fetched, readAnswer, type WidgetData } from "./activities.js";
import { widgetFixtures } from "./fixtures.js";
import { activityDetail, activityTitle, emptyReason, reasonKey } from "./i18n.js";

function ActivitiesWidget({ state, ui, format, t }: ExtensionWidgetProps<WidgetData>) {
  if (state.status !== "ready") return <ui.Empty reasonKey={emptyReason(state.status === "empty" ? state.reason : undefined, "empty.none")} />;
  const { activities, more } = state.data;
  return (
    <ui.Card accessibilityLabel={t("widget.activities.label")} onPress={{ action: "openDetail" }}>
      <ui.List limit={activities.length}>
        {activities.map((a, i) => (
          <ui.Row key={i} title={activityTitle(a, t)} detail={activityDetail(a, format, t)} />
        ))}
      </ui.List>
      {more > 0 ? <ui.Text role="caption" color="muted">{t("widget.activities.more", { count: more })}</ui.Text> : null}
    </ui.Card>
  );
}

export const activitiesWidget: ExtensionWidget<WidgetData> = {
  key: "activities",
  request: (ctx) => [activitiesQuery(WIDGET_KEY, { startMs: ctx.startMs, endMs: ctx.endMs }, WIDGET_PER_PAGE)],
  select: (results, ctx) => {
    const answer = readAnswer(fetched(results, WIDGET_KEY));
    if (answer.kind === "rateLimited") return { status: "empty", reason: reasonKey("empty.rateLimited") };
    if (answer.kind === "noData") return { status: "empty", reason: "no-data" };
    const data = activitiesInFragment(answer.rows, { startMs: ctx.startMs, endMs: ctx.endMs });
    return data.activities.length > 0 ? { status: "ready", data } : { status: "empty", reason: reasonKey("empty.none") };
  },
  fixtures: widgetFixtures,
  Component: ActivitiesWidget,
};
