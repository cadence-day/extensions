/**
 * The `summary` flow widget (cadence-day/cadence-app#3030): points
 * completed, issues closed and started, and the projects and teams worked
 * on, for the span the engine passes (the day, on the Log's day-complete
 * footer). It never fetches: `request` declares one GraphQL POST and
 * `select` summarises what came back.
 */
import type { ExtensionWidget, ExtensionWidgetProps } from "@cadence-day/extensions-sdk";
import { fetched, readAnswer } from "./issues.js";
import { isEmptySummary, joinNames, parseSummaryIssues, summarize, summaryQuery, SUMMARY_KEY, type Summary } from "./summary.js";
import { summaryFixtures } from "./fixtures.js";
import { emptyReason, reasonKey } from "./i18n.js";

function SummaryWidget({ state, ui, t, format }: ExtensionWidgetProps<Summary>) {
  if (state.status !== "ready") return <ui.Empty reasonKey={emptyReason(state.status === "empty" ? state.reason : undefined, "empty.noneDay")} />;
  const s = state.data;
  const more = (count: number) => t("group.more", { count });
  const num = (n: number) => format.number(n, { digits: Number.isInteger(n) ? 0 : 1 });
  return (
    <ui.Card accessibilityLabel={t("widget.summary.label")}>
      <ui.Stack direction="row" gap={16}>
        <ui.Stat label={t("summary.points")} value={num(s.points)} />
        <ui.Stat label={t("summary.closed")} value={num(s.completed)} />
        <ui.Stat label={t("summary.started")} value={num(s.started)} />
      </ui.Stack>
      {s.projects.names.length > 0 ? <ui.Row title={t("summary.projects")} detail={joinNames(s.projects, more)} /> : null}
      {s.teams.names.length > 0 ? <ui.Row title={t("summary.teams")} detail={joinNames(s.teams, more)} /> : null}
    </ui.Card>
  );
}

export const summaryWidget: ExtensionWidget<Summary> = {
  key: "summary",
  request: (ctx) => [summaryQuery({ startMs: ctx.startMs, endMs: ctx.endMs })],
  select: (results, ctx) => {
    const res = fetched(results, SUMMARY_KEY);
    const answer = readAnswer(res);
    if (answer.kind === "rateLimited") return { status: "empty", reason: reasonKey("empty.rateLimited") };
    if (answer.kind === "noData") return { status: "empty", reason: "no-data" };
    // `readAnswer` parses for the `tasks` fields; the summary reads its own from the same nodes.
    const nodes = (res!.json as { data: { viewer: { assignedIssues: { nodes: unknown } } } }).data.viewer.assignedIssues.nodes;
    const summary = summarize(parseSummaryIssues(nodes), { startMs: ctx.startMs, endMs: ctx.endMs });
    return isEmptySummary(summary) ? { status: "empty", reason: reasonKey("empty.noneDay") } : { status: "ready", data: summary };
  },
  fixtures: summaryFixtures,
  Component: SummaryWidget,
};
