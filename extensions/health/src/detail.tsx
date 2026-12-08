/**
 * The `history` detail sheet (PRD §8): the last seven days of one Health
 * metric, opened from any health card with `{ metric }`. The week draws as
 * `Bars` for totals (steps, minutes, distance) and as a `Sparkline` for
 * averages (heart rate, resting heart rate, HRV); one day is in focus, with
 * its hours and, for workouts, each workout. "Previous metric" and "Next
 * metric" step through the metrics that have data; "Previous day" and "Next
 * day" step the focus within the seven days ending on the fragment's day.
 * Every step is a `setParams` press, disabled at the clamp.
 */
import type { ExtensionDetailProps, ExtensionDetailSheet, SdkFormat, SdkTranslate } from "@cadence-day/extensions-sdk";
import { historyFor, stepDay, stepMetric, type DayValue, type HistoryData, type HistoryParams } from "./history.js";
import { historyFixtures } from "./fixtures.js";
import { metricTitle, reasonKey, workoutName } from "./i18n.js";
import { dayAggregate, formatDistance, formatMetric, type WorkoutView } from "./metrics.js";

const value = (d: HistoryData, v: number, format: SdkFormat) => formatMetric(d.metric, v, format, d.unit);

/** One workout's line, written like the cards: minutes, then distance and kcal when Health had them. */
export function workoutDetail(w: WorkoutView, format: SdkFormat): string {
  const parts = [formatMetric("workouts", w.minutes, format)];
  if (w.km !== undefined) parts.push(formatDistance(w.km, "km", format));
  else if (w.mi !== undefined) parts.push(formatDistance(w.mi, "mi", format));
  if (w.kcal !== undefined) parts.push(formatMetric("activeEnergy", w.kcal, format));
  return parts.join(" · ");
}

function Chart({ ui, d, values }: { ui: ExtensionDetailProps<HistoryData>["ui"]; d: HistoryData; values: (number | null)[] }) {
  return dayAggregate(d.metric) === "sum" ? (
    <ui.Bars values={values.map((v) => v ?? 0)} color="accent" />
  ) : (
    <ui.Sparkline values={values.filter((v): v is number => v !== null)} color="accent" />
  );
}

function DayStat({ ui, d, day, format, t }: { ui: ExtensionDetailProps<HistoryData>["ui"]; d: HistoryData; day: DayValue; format: SdkFormat; t: SdkTranslate }) {
  const label = format.date(day.dayStartMs);
  if (day.value === null) return <ui.Text color="muted">{t("detail.history.noData")}</ui.Text>;
  if (d.metric === "heartRate" && day.min !== null && day.max !== null) {
    return <ui.StatRange label={label} min={value(d, day.min, format)} mean={value(d, day.value, format)} max={value(d, day.max, format)} />;
  }
  return <ui.Stat label={label} value={value(d, day.value, format)} />;
}

function HistorySheet({ state, ui, format, t }: ExtensionDetailProps<HistoryData, HistoryParams | undefined>) {
  if (state.status !== "ready") {
    return <ui.Empty reasonKey={state.status === "empty" ? state.reason : reasonKey("empty.noData")} />;
  }
  const d = state.data;
  const title = metricTitle(d.metric, t);
  const { focus } = d;
  return (
    <ui.Card accessibilityLabel={t("detail.history.label", { metric: title })}>
      <ui.Stack direction="row" gap={8}>
        <ui.Button label={t("detail.history.previousMetric")} onPress={{ action: "setParams", params: stepMetric(d, -1) }} disabled={d.previousMetric === null} />
        <ui.Text role="title">{title}</ui.Text>
        <ui.Button label={t("detail.history.nextMetric")} onPress={{ action: "setParams", params: stepMetric(d, 1) }} disabled={d.nextMetric === null} />
      </ui.Stack>
      <ui.Section title={t("detail.history.title")}>
        <Chart ui={ui} d={d} values={d.days.map((x) => x.value)} />
        {d.dailyAverage === null ? null : <ui.Stat label={t("detail.history.dailyAverage")} value={value(d, d.dailyAverage, format)} />}
      </ui.Section>
      <ui.Stack direction="row" gap={8}>
        <ui.Button label={t("detail.history.previousDay")} onPress={{ action: "setParams", params: stepDay(d, -1) }} disabled={!d.canStepBack} />
        <ui.Text role="body">{format.date(focus.dayStartMs)}</ui.Text>
        <ui.Button label={t("detail.history.nextDay")} onPress={{ action: "setParams", params: stepDay(d, 1) }} disabled={!d.canStepForward} />
      </ui.Stack>
      <DayStat ui={ui} d={d} day={focus} format={format} t={t} />
      {focus.value === null ? null : (
        <ui.Section title={t("detail.history.byHour")}>
          <Chart ui={ui} d={d} values={focus.hours} />
        </ui.Section>
      )}
      {focus.workouts.length === 0 ? null : (
        <ui.Section title={t("detail.history.workouts")}>
          <ui.List limit={focus.workouts.length}>
            {focus.workouts.map((w, i) => (
              <ui.Row key={i} title={workoutName(w.type, t)} detail={workoutDetail(w, format)} />
            ))}
          </ui.List>
        </ui.Section>
      )}
    </ui.Card>
  );
}

export const historySheet: ExtensionDetailSheet<HistoryData, HistoryParams | undefined> = {
  key: "history",
  /**
   * The whole `lastDays` 7 detail window, every declared metric: the sheet
   * needs the other metrics to know which ones it can step to. The engine
   * clamps it to the grant and to now.
   */
  request: () => [{ capability: "health.hourly" }],
  select: (results, ctx, params) => {
    const rows = results["health.hourly"];
    const data = rows === undefined ? null : historyFor(rows, ctx.windowStartMs, params);
    return data ? { status: "ready", data } : { status: "empty", reason: reasonKey("empty.noData") };
  },
  fixtures: historyFixtures,
  Component: HistorySheet,
};
