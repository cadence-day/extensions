/**
 * Synthetic calendar data for sample mode (gallery previews, edit mode) and
 * tests. Invented titles and times only: nothing here comes from a real
 * calendar.
 */
import type { WidgetSize, WidgetState } from "@cadence-day/extensions-sdk";
import { agendaForDay, eventsInFragment, type AgendaData, type CalendarEventRow, type Span, type WidgetData } from "./events.js";

const MIN = 60_000;
const TITLES = ["Team stand-up", "Design review", "Focus block", "Lunch", "Planning", "Gym", "Reading"];
const COLORS = ["#4C8BF5", "#34A853", "#F4B400", "#DB4437"];

/** 09:00 to 10:00 local on a fixed synthetic day (15 January 2026). */
export function sampleFragment(): Span {
  const startMs = new Date(2026, 0, 15, 9, 0).getTime();
  return { startMs, endMs: startMs + 60 * MIN };
}

/**
 * A day of synthetic events around {@link sampleFragment}: `inFragment` of
 * them overlap 09:00 to 10:00, plus one before and one after it.
 */
export function sampleEvents(inFragment: number, fragment: Span = sampleFragment()): CalendarEventRow[] {
  const at = (minutes: number, length: number, i: number): CalendarEventRow => ({
    startMs: fragment.startMs + minutes * MIN,
    endMs: fragment.startMs + (minutes + length) * MIN,
    title: TITLES[i % TITLES.length],
    calendarColor: COLORS[i % COLORS.length],
  });
  const inside = Array.from({ length: inFragment }, (_, i) => at(i * 10, 25, i + 1));
  return [at(-90, 30, 0), ...inside, at(180, 60, inFragment + 1)];
}

/** One to five events in the hour, chosen by the seed, so some samples show "+N more". */
const countFor = (seed: number) => 1 + (Math.abs(Math.trunc(seed)) % 5);

export function widgetFixtures(seed: number, _size: WidgetSize): WidgetState<WidgetData> {
  void _size; // one layout: the widget is flow only
  return { status: "ready", data: eventsInFragment(sampleEvents(countFor(seed)), sampleFragment()) };
}

export function agendaFixtures(seed: number): WidgetState<AgendaData> {
  return { status: "ready", data: agendaForDay(sampleEvents(countFor(seed)), sampleFragment(), { dayOffset: 0 }) };
}
