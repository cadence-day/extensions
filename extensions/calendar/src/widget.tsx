/**
 * The `calendar` flow widget (Tier 2, PRD §8): the timed events that overlap
 * the fragment, at most three, then "+N more", each with its calendar's
 * colour. It never fetches: `request` asks for `calendar.events`, the engine
 * resolves it on the `fragment` window, and `select` keeps what overlaps the
 * fragment. A tap on the card opens the agenda.
 */
import type { ExtensionWidget, ExtensionWidgetProps, SdkFormat, SdkTranslate } from "@cadence-day/extensions-sdk";
import { eventsInFragment, type AgendaEvent, type WidgetData } from "./events.js";
import { widgetFixtures } from "./fixtures.js";
import { reasonKey } from "./i18n.js";

export const eventTitle = (e: AgendaEvent, t: SdkTranslate): string => e.title ?? t("event.untitled");
export const eventTime = (e: AgendaEvent, format: SdkFormat, t: SdkTranslate): string =>
  t("event.time", { start: format.time(e.startMs), end: format.time(e.endMs) });

function CalendarWidget({ state, ui, format, t }: ExtensionWidgetProps<WidgetData>) {
  if (state.status !== "ready") {
    return <ui.Empty reasonKey={state.status === "empty" ? state.reason : reasonKey("empty.noEvents")} />;
  }
  const { events, more } = state.data;
  return (
    <ui.Card accessibilityLabel={t("widget.calendar.label")} onPress={{ action: "openDetail" }}>
      <ui.List limit={events.length}>
        {events.map((e, i) => (
          <ui.Row key={i} title={eventTitle(e, t)} detail={eventTime(e, format, t)} swatch={e.calendarColor} />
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
