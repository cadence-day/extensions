/**
 * The Calendar reference extension (`@cadence-day/ext-calendar`, PRD §8): the
 * `calendar` flow widget and the `agenda` detail sheet, over
 * `calendar.events` only. No native import: SDK primitives draw everything.
 */
import { defineExtension, type ExtensionManifest } from "@cadence-day/extensions-sdk";
import manifest from "../manifest.json";
import { agendaSheet } from "./detail.js";
import { calendarWidget } from "./widget.js";

export type { AgendaData, AgendaEntry, AgendaEvent, AgendaParams, CalendarEventRow, WidgetData } from "./events.js";
export { AGENDA_DAYS, MAX_DAY_OFFSET, MIN_DAY_OFFSET, WIDGET_EVENT_CAP, stepDay } from "./events.js";

export default defineExtension({
  // JSON imports widen literal types; `cadence-ext-check manifest` validates the file itself.
  manifest: manifest as unknown as ExtensionManifest,
  widgets: [calendarWidget],
  detailSheet: agendaSheet,
});
