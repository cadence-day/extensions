/**
 * A synthetic fixture for SDK 1.3.0: Tier 1 cards with `detail`, `precision`
 * and a locale-dependent unit, preferences that gate a metric, a card and a
 * widget, a widget that reads the read-only `preferences` prop, and a
 * `lastDays` detail sheet that ends on the detail day.
 */
import { defineExtension, type ExtensionDetailProps, type ExtensionManifest, type ExtensionWidgetProps } from "@cadence-day/extensions-sdk";
import manifest from "../manifest.json";

interface Row {
  metric: string;
  hourStartMs: number;
  value: number;
}
interface Week {
  metric: string | null;
  /** Every metric the engine returned, sorted. */
  metrics: string[];
  firstHourMs: number;
  lastHourMs: number;
}

const rows = (raw: unknown): Row[] => (Array.isArray(raw) ? (raw as Row[]) : []);
const metricOf = (p: unknown): string | null => {
  const m = (p as { metric?: unknown } | undefined)?.metric;
  return typeof m === "string" ? m : null;
};

function SummaryWidget({ state, ui, t, preferences }: ExtensionWidgetProps<string[]>) {
  if (state.status !== "ready") return <ui.Empty reasonKey={state.status === "empty" ? state.reason : "loading"} />;
  return (
    <ui.Card onPress={{ action: "openDetail" }}>
      {state.data.map((m) => <ui.Row key={m} title={m} />)}
      {preferences?.summaryCount ? <ui.Text role="caption">{t("widget.summary.count", { count: state.data.length })}</ui.Text> : null}
    </ui.Card>
  );
}

function WeekSheet({ state, ui, format }: ExtensionDetailProps<Week>) {
  if (state.status !== "ready") return <ui.Empty reasonKey={state.status === "empty" ? state.reason : "loading"} />;
  return <ui.Text>{`${state.data.metric ?? "all"} ${format.date(state.data.firstHourMs)}..${format.date(state.data.lastHourMs)}`}</ui.Text>;
}

export default defineExtension({
  manifest: manifest as unknown as ExtensionManifest,
  widgets: [
    {
      key: "summary",
      request: () => [{ capability: "health.hourly" }],
      select: (results) => {
        const present = [...new Set(rows(results["health.hourly"]).map((r) => r.metric))].sort();
        return present.length ? { status: "ready", data: present } : { status: "empty", reason: "no-data" };
      },
      fixtures: () => ({ status: "ready", data: ["steps"] }),
      Component: SummaryWidget,
    },
  ],
  detailSheet: {
    key: "week",
    request: () => [{ capability: "health.hourly" }],
    select: (results, _ctx, params) => {
      const metric = metricOf(params);
      const all = rows(results["health.hourly"]);
      const own = metric ? all.filter((r) => r.metric === metric) : all;
      if (own.length === 0) return { status: "empty", reason: "no-data" };
      const hours = own.map((r) => r.hourStartMs);
      return {
        status: "ready",
        data: { metric, metrics: [...new Set(all.map((r) => r.metric))].sort(), firstHourMs: Math.min(...hours), lastHourMs: Math.max(...hours) },
      };
    },
    fixtures: () => ({ status: "ready", data: { metric: "steps", metrics: ["steps"], firstHourMs: 0, lastHourMs: 0 } }),
    Component: WeekSheet,
  },
});
