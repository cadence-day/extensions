/**
 * The `agenda` detail sheet (PRD §8): the timed events of the fragment's day,
 * the fragment's own marked. Params are `{ dayOffset }`, relative to the
 * fragment's day and clamped to the seven days ending on it; `setParams`
 * steps them and the engine re-resolves.
 *
 * The SDK has no primitive that calls extension code (`Button` runs engine
 * actions only), so the component cannot draw its own previous and next day
 * controls yet. The stepping logic is `stepDay` in `events.ts`, ready for one.
 */
import type { ExtensionDetailProps, ExtensionDetailSheet } from "@cadence-day/extensions-sdk";
import { agendaForDay, normalizeParams, type AgendaData, type AgendaParams } from "./events.js";
import { agendaFixtures } from "./fixtures.js";
import { reasonKey, t } from "./i18n.js";
import { eventTime, eventTitle } from "./widget.js";

function AgendaSheet({ state, ui, format }: ExtensionDetailProps<AgendaData, AgendaParams | undefined>) {
  if (state.status !== "ready") {
    return <ui.Empty reasonKey={state.status === "empty" ? state.reason : reasonKey("detail.agenda.none")} />;
  }
  const { dayStartMs, events } = state.data;
  const date = format.date(dayStartMs);
  return (
    <ui.Card accessibilityLabel={t("detail.agenda.label", { date })}>
      <ui.Text role="title">{date}</ui.Text>
      {events.length === 0 ? (
        <ui.Text color="muted">{t("detail.agenda.none")}</ui.Text>
      ) : (
        <ui.Section title={t("detail.agenda.title")}>
          <ui.List limit={events.length}>
            {events.map((e, i) => (
              <ui.Row
                key={i}
                title={eventTitle(e)}
                detail={e.inFragment ? `${eventTime(e, format)} · ${t("detail.agenda.thisHour")}` : eventTime(e, format)}
                color={e.inFragment ? "accent" : undefined}
              />
            ))}
          </ui.List>
        </ui.Section>
      )}
    </ui.Card>
  );
}

export const agendaSheet: ExtensionDetailSheet<AgendaData, AgendaParams | undefined> = {
  key: "agenda",
  /** `dayOffset` tells the engine which day of the grant to read; it can only narrow. */
  request: (params) => [{ capability: "calendar.events", params: { dayOffset: normalizeParams(params).dayOffset } }],
  select: (results, ctx, params) => {
    // Absent means not granted or unavailable: say nothing rather than "no events".
    const rows = results["calendar.events"];
    if (rows === undefined) return { status: "empty", reason: reasonKey("detail.agenda.none") };
    return { status: "ready", data: agendaForDay(rows, { startMs: ctx.windowStartMs, endMs: ctx.windowEndMs }, params) };
  },
  fixtures: agendaFixtures,
  Component: AgendaSheet,
};
