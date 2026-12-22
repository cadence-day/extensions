/**
 * The Linear extension (`@cadence-day/ext-linear`, #2450, PRD §11.6): the
 * `tasks` flow widget, over `auth.oauth` (Linear, `read`, broker flow),
 * `network.fetch` (`api.linear.app/graphql`, POST, `query-only`) and
 * `links.open` (`linear.app`, a tap on an issue), and (cadence-app#3030) the
 * `summary` flow widget: points, issues closed and started, projects and
 * teams for a span, which the app draws for the day on Log. The engine signs in, holds
 * the token and makes every request; this code only declares them.
 */
import { defineExtension, type ExtensionManifest } from "@cadence-day/extensions-sdk";
import manifest from "../manifest.json";
import { tasksWidget } from "./widget.js";
import { summaryWidget } from "./summaryWidget.js";

export type { Group, Issue, Span, WidgetData } from "./issues.js";
export type { Names, Summary, SummaryIssue } from "./summary.js";
export { NAMES_CAP, SUMMARY_KEY, SUMMARY_QUERY, parseSummaryIssues, summarize, summaryQuery } from "./summary.js";
export {
  GRAPHQL_PATH, GROUP_CAP, LINEAR_HOST, LINK_HOSTS, PAGE_SIZE, TASKS_KEY, TASKS_QUERY, groupIssues, parseIssues, readAnswer, tasksQuery,
} from "./issues.js";

export default defineExtension({
  // JSON imports widen literal types; `cadence-ext-check manifest` validates the file itself.
  manifest: manifest as unknown as ExtensionManifest,
  widgets: [tasksWidget, summaryWidget],
});
