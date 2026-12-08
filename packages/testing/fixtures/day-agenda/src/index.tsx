/**
 * A synthetic fixture for SDK 1.1.0: a fragment widget that opens a `day`
 * detail sheet by press, steps the day with `setParams` presses, draws data
 * colours with `swatch` and strings with `t`.
 */
import {
  CAPABILITY_MAX_DAYS, clampDayOffset, defineExtension, startOfLocalDay,
  type ExtensionDetailProps, type ExtensionManifest, type ExtensionWidgetProps,
} from "@cadence-day/extensions-sdk";
import manifest from "../manifest.json";

interface Event {
  startMs: number;
  endMs: number;
  title: string | null;
  color: string | null;
}
interface Params {
  dayOffset: number;
}
interface Agenda {
  dayOffset: number;
  dayStartMs: number;
  events: Event[];
}

const MAX = CAPABILITY_MAX_DAYS["calendar.events"];
/** The same clamp the engine applies, so the sheet and the engine agree on the day. */
const offsetOf = (p: unknown) => clampDayOffset((p as Partial<Params> | undefined)?.dayOffset, MAX);

const events = (raw: unknown): Event[] =>
  (Array.isArray(raw) ? raw : []).map((r: { startMs: number; endMs: number; title?: string; calendarColor?: string | null }) => ({
    startMs: r.startMs,
    endMs: r.endMs,
    title: r.title ?? null,
    color: r.calendarColor ?? null,
  }));

function HourWidget({ state, ui, format, t }: ExtensionWidgetProps<Event[]>) {
  if (state.status !== "ready") return <ui.Empty reasonKey={state.status === "empty" ? state.reason : "loading"} />;
  return (
    <ui.Card accessibilityLabel={t("widget.hour.count", { count: state.data.length })} onPress={{ action: "openDetail", params: { dayOffset: 0 } }}>
      {state.data.map((e, i) => (
        <ui.Row key={i} title={e.title ?? t("event.untitled")} detail={format.time(e.startMs)} swatch={e.color} />
      ))}
    </ui.Card>
  );
}

function AgendaSheet({ state, ui, format, t, params }: ExtensionDetailProps<Agenda, Params | undefined>) {
  const offset = offsetOf(params);
  return (
    <ui.Stack>
      <ui.Stack direction="row">
        <ui.Button label={t("detail.previous")} onPress={{ action: "setParams", params: { dayOffset: offset - 1 } }} disabled={offset <= -(MAX - 1)} />
        <ui.Button label={t("detail.next")} onPress={{ action: "setParams", params: { dayOffset: offset + 1 } }} disabled={offset >= 0} />
      </ui.Stack>
      {state.status === "ready" ? (
        <ui.Section title={format.date(state.data.dayStartMs)}>
          {state.data.events.length === 0 ? <ui.Text color="muted">{t("detail.none")}</ui.Text> : null}
          {state.data.events.map((e, i) => (
            <ui.Row key={i} title={e.title ?? t("event.untitled")} detail={format.time(e.startMs)} swatch={e.color} />
          ))}
        </ui.Section>
      ) : (
        <ui.Empty reasonKey={state.status === "empty" ? state.reason : "loading"} />
      )}
    </ui.Stack>
  );
}

export default defineExtension({
  manifest: manifest as unknown as ExtensionManifest,
  widgets: [
    {
      key: "hour",
      request: () => [{ capability: "calendar.events" }],
      select: (results) => {
        const list = events(results["calendar.events"]);
        return list.length ? { status: "ready", data: list } : { status: "empty", reason: "ext.day-agenda.detail.none" };
      },
      fixtures: () => ({ status: "ready", data: [{ startMs: 0, endMs: 1_800_000, title: "Sample", color: "#4c8bf5" }] }),
      Component: HourWidget,
    },
  ],
  detailSheet: {
    key: "agenda",
    request: (params: Params | undefined) => [{ capability: "calendar.events", params: { dayOffset: offsetOf(params) } }],
    select: (results, ctx, params) => {
      const dayOffset = offsetOf(params);
      return { status: "ready", data: { dayOffset, dayStartMs: startOfLocalDay(ctx.windowStartMs, dayOffset), events: events(results["calendar.events"]) } };
    },
    fixtures: () => ({ status: "ready", data: { dayOffset: 0, dayStartMs: 0, events: [] } }),
    Component: AgendaSheet,
  },
});
