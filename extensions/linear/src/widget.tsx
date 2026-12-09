/**
 * The `tasks` flow widget (#2450): the Linear issues assigned to you that were
 * started or completed in the fragment, in two groups, Started and
 * Completed, at most five each, then "+N more". Each row shows only the
 * issue's title and identifier, and a tap opens the issue on linear.app (an
 * `openLink` press inside the `links.open` grant). It never fetches:
 * `request` declares one GraphQL POST, the engine checks it (`query-only`),
 * attaches the token and makes it, and `select` groups what came back.
 */
import type { ExtensionWidget, ExtensionWidgetProps, SdkTranslate, SdkUi } from "@cadence-day/extensions-sdk";
import { TASKS_KEY, fetched, groupIssues, isEmpty, readAnswer, tasksQuery, type Group, type WidgetData } from "./issues.js";
import { widgetFixtures } from "./fixtures.js";
import { emptyReason, issueLabel, issueTitle, reasonKey } from "./i18n.js";

function IssueGroup({ title, group, ui, t }: { title: string; group: Group; ui: SdkUi; t: SdkTranslate }) {
  if (group.issues.length === 0) return null;
  return (
    <ui.Section title={title}>
      <ui.List limit={group.issues.length}>
        {group.issues.map((i) =>
          i.url ? (
            <ui.Card key={i.identifier} accessibilityLabel={issueLabel(i, t)} onPress={{ action: "openLink", params: { url: i.url } }}>
              <ui.Row title={issueTitle(i, t)} detail={i.identifier} />
            </ui.Card>
          ) : (
            <ui.Row key={i.identifier} title={issueTitle(i, t)} detail={i.identifier} />
          ),
        )}
      </ui.List>
      {group.more > 0 ? <ui.Text role="caption" color="muted">{t("group.more", { count: group.more })}</ui.Text> : null}
    </ui.Section>
  );
}

function TasksWidget({ state, ui, t }: ExtensionWidgetProps<WidgetData>) {
  if (state.status !== "ready") return <ui.Empty reasonKey={emptyReason(state.status === "empty" ? state.reason : undefined, "empty.none")} />;
  const { started, completed } = state.data;
  return (
    <ui.Card accessibilityLabel={t("widget.tasks.label")}>
      <IssueGroup title={t("group.started")} group={started} ui={ui} t={t} />
      <IssueGroup title={t("group.completed")} group={completed} ui={ui} t={t} />
    </ui.Card>
  );
}

export const tasksWidget: ExtensionWidget<WidgetData> = {
  key: "tasks",
  request: (ctx) => [tasksQuery({ startMs: ctx.startMs, endMs: ctx.endMs })],
  select: (results, ctx) => {
    const answer = readAnswer(fetched(results, TASKS_KEY));
    if (answer.kind === "rateLimited") return { status: "empty", reason: reasonKey("empty.rateLimited") };
    if (answer.kind === "noData") return { status: "empty", reason: "no-data" };
    const data = groupIssues(answer.issues, { startMs: ctx.startMs, endMs: ctx.endMs });
    return isEmpty(data) ? { status: "empty", reason: reasonKey("empty.none") } : { status: "ready", data };
  },
  fixtures: widgetFixtures,
  Component: TasksWidget,
};
