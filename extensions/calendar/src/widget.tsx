/**
 * The `calendar` flow widget (Tier 2, PRD §8): the timed events that overlap
 * the fragment, at most three, then "+N more". It never fetches: `request`
 * asks for `calendar.events`, the engine resolves it inside the grant, and
 * `select` keeps what overlaps the fragment.
 */
import type { ExtensionWidget, ExtensionWidgetProps, SdkFormat } from "@cadence-day/extensions-sdk";
import { eventsInFragment, type AgendaEvent, type WidgetData } from "./events.js";
import { widgetFixtures } from "./fixtures.js";
import { reasonKey, t } from "./i18n.js";

export const eventTitle = (e: AgendaEvent): string => e.title ?? t("event.untitled");
export const eventTime = (e: AgendaEvent, format: SdkFormat): string =>
  t("event.time", { start: format.time(e.startMs), end: format.time(e.endMs) });

function CalendarWidget({ state, ui, format }: ExtensionWidgetProps<WidgetData>) {
  if (state.status !== "ready") {
    return <ui.Empty reasonKey={state.status === "empty" ? state.reason : reasonKey("empty.noEvents")} />;
  }
  const { events, more } = state.data;
  return (
    <ui.Card accessibilityLabel={t("widget.calendar.label")}>
      <ui.List limit={events.length}>
        {events.map((e, i) => (
          <ui.Row key={i} title={eventTitle(e)} detail={eventTime(e, format)} />
        ))}
      </ui.List>
      {more > 0 ? <ui.Text role="caption" color="muted">{t("widget.calendar.more", { count: more })}</ui.Text> : null}
    </ui.Card>
  );
}

export const calendarWidget: ExtensionWidget<WidgetData> = {
  key: "calendar",
  request: () => [{ capability: "calendar.events" }],
  select: (results, ctx) => {
    const data = eventsInFragment(results["calendar.events"], { startMs: ctx.startMs, endMs: ctx.endMs });
    return data.events.length > 0 ? { status: "ready", data } : { status: "empty", reason: reasonKey("empty.noEvents") };
  },
  fixtures: widgetFixtures,
  Component: CalendarWidget,
};
