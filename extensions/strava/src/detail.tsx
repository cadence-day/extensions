/**
 * The `activities` detail sheet (#2447): the seven days ending on the
 * fragment's day, with each day's count, moving time and distance, and the
 * open day's activities, each with "View on Strava" (an `openLink` press
 * inside the `links.open` grant, `www.strava.com/activities/`). Params are
 * `{ dayOffset }`, clamped to those seven days; "Previous day" and "Next day"
 * are `setParams` presses, disabled at the clamp. "Powered by Strava" closes
 * the sheet, as plain text (Strava's brand guidelines, section 4).
 */
import type { ExtensionDetailProps, ExtensionDetailSheet, SdkFormat, SdkTranslate } from "@cadence-day/extensions-sdk";
import {
  WEEK_KEY, WEEK_PER_PAGE, activitiesQuery, activityUrl, fetched, readAnswer, stepDay, weekOf, weekSpan, type DayTotals, type SheetData,
  type SheetParams,
} from "./activities.js";
import { sheetFixtures } from "./fixtures.js";
import { activityDetail, activityTitle, distanceText, emptyReason, reasonKey } from "./i18n.js";

export function dayTotals(d: DayTotals, format: SdkFormat, t: SdkTranslate): string {
  if (d.count === 0) return t("detail.activities.rest");
  const count = d.count === 1 ? t("detail.activities.count.one") : t("detail.activities.count.other", { count: d.count });
  const time = format.duration(d.movingS * 1000);
  return d.distanceM > 0
    ? t("detail.activities.totalsDistance", { count, time, distance: distanceText(d.distanceM, format) })
    : t("detail.activities.totals", { count, time });
}

function ActivitiesSheet({ state, ui, format, t, params }: ExtensionDetailProps<SheetData, SheetParams | undefined>) {
  if (state.status !== "ready") return <ui.Empty reasonKey={emptyReason(state.status === "empty" ? state.reason : undefined, "detail.activities.dayNone")} />;
  const { days, dayOffset, dayStartMs, activities } = state.data;
  const date = format.date(dayStartMs);
  const last = days[days.length - 1];
  return (
    <ui.Card accessibilityLabel={t("detail.activities.label", { date: format.date(last ? last.dayStartMs : dayStartMs) })}>
      <ui.Section title={t("detail.activities.week")}>
        <ui.List limit={days.length}>
          {days.map((d) => (
            <ui.Row key={d.dayOffset} title={format.date(d.dayStartMs)} detail={dayTotals(d, format, t)} color={d.dayOffset === dayOffset ? "accent" : undefined} />
          ))}
        </ui.List>
      </ui.Section>
      <ui.Stack direction="row" gap={8}>
        <ui.Button label={t("detail.activities.previous")} onPress={{ action: "setParams", params: stepDay(params, -1) }} disabled={!state.data.canStepBack} />
        <ui.Text role="title">{t("detail.activities.day", { date })}</ui.Text>
        <ui.Button label={t("detail.activities.next")} onPress={{ action: "setParams", params: stepDay(params, 1) }} disabled={!state.data.canStepForward} />
      </ui.Stack>
      {activities.length === 0 ? (
        <ui.Text color="muted">{t("detail.activities.dayNone")}</ui.Text>
      ) : (
        <ui.Stack direction="column" gap={8}>
          {activities.map((a, i) => {
            const url = activityUrl(a);
            return (
              <ui.Stack key={i} direction="column" gap={4}>
                <ui.Row title={activityTitle(a, t)} detail={`${format.time(a.startMs)} · ${activityDetail(a, format, t)}`} />
                {url ? <ui.Button label={t("activity.view")} onPress={{ action: "openLink", params: { url } }} /> : null}
              </ui.Stack>
            );
          })}
        </ui.Stack>
      )}
      <ui.Text role="caption" color="muted">{t("attribution")}</ui.Text>
    </ui.Card>
  );
}

export const activitiesSheet: ExtensionDetailSheet<SheetData, SheetParams | undefined> = {
  key: "activities",
  /** One GET for the seven days ending on the fragment's day; `dayOffset` only picks the open day. */
  request: (_params, ctx) => [activitiesQuery(WEEK_KEY, weekSpan(ctx.windowStartMs), WEEK_PER_PAGE)],
  select: (results, ctx, params) => {
    const answer = readAnswer(fetched(results, WEEK_KEY));
    if (answer.kind === "rateLimited") return { status: "empty", reason: reasonKey("empty.rateLimited") };
    if (answer.kind === "noData") return { status: "empty", reason: "no-data" };
    return { status: "ready", data: weekOf(answer.rows, ctx.windowStartMs, params) };
  },
  fixtures: sheetFixtures,
  Component: ActivitiesSheet,
};
