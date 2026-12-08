/**
 * The `agenda` detail sheet (PRD §8): the timed events of the fragment's day,
 * the fragment's own marked, each with its calendar's colour. Params are
 * `{ dayOffset }`, relative to the fragment's day and clamped to the seven
 * days ending on it (the engine applies the same clamp to the `day`
 * `detailWindow`). "Previous day" and "Next day" are `setParams` presses,
 * disabled at the clamp; the engine re-resolves on each.
 */
import type { ExtensionDetailProps, ExtensionDetailSheet } from "@cadence-day/extensions-sdk";
import { agendaForDay, normalizeParams, stepDay, type AgendaData, type AgendaParams } from "./events.js";
import { agendaFixtures } from "./fixtures.js";
import { reasonKey } from "./i18n.js";
import { eventTime, eventTitle } from "./widget.js";

function AgendaSheet({ state, ui, format, t, params }: ExtensionDetailProps<AgendaData, AgendaParams | undefined>) {
  if (state.status !== "ready") {
    return <ui.Empty reasonKey={state.status === "empty" ? state.reason : reasonKey("detail.agenda.none")} />;
  }
  const { dayStartMs, events } = state.data;
  const date = format.date(dayStartMs);
  return (
    <ui.Card accessibilityLabel={t("detail.agenda.label", { date })}>
      <ui.Stack direction="row" gap={8}>
        <ui.Button label={t("detail.agenda.previous")} onPress={{ action: "setParams", params: stepDay(params, -1) }} disabled={!state.data.canStepBack} />
        <ui.Text role="title">{date}</ui.Text>
        <ui.Button label={t("detail.agenda.next")} onPress={{ action: "setParams", params: stepDay(params, 1) }} disabled={!state.data.canStepForward} />
      </ui.Stack>
      {events.length === 0 ? (
        <ui.Text color="muted">{t("detail.agenda.none")}</ui.Text>
      ) : (
        <ui.Section title={t("detail.agenda.title")}>
          <ui.List limit={events.length}>
            {events.map((e, i) => (
              <ui.Row
                key={i}
                title={eventTitle(e, t)}
                detail={e.inFragment ? `${eventTime(e, format, t)} · ${t("detail.agenda.thisHour")}` : eventTime(e, format, t)}
                color={e.inFragment ? "accent" : undefined}
                swatch={e.calendarColor}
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
