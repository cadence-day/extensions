/**
 * The `work` flow widget: the fragment's totals, up to three pull requests
 * (each opens on GitHub), then the repositories you committed to, each with
 * its organization. A tap anywhere else opens the sheet. It makes no request:
 * `request` and `followUp` declare GraphQL queries, the engine makes them.
 */
import type { ExtensionWidget, ExtensionWidgetProps } from "@cadence-day/extensions-sdk";
import { widgetFixtures } from "./fixtures.js";
import { commitsText, emptyReason, hidesSome, isHidden, repoPath, totalsText } from "./i18n.js";
import { followUpQueries, startQuery, type Span } from "./plan.js";
import { PullRow } from "./PullRow.js";
import { rankPulls, workOf, type Work } from "./work.js";

export const WIDGET_ROWS = 3;

function WorkWidget({ state, ui, t, preferences }: ExtensionWidgetProps<Work>) {
  if (state.status !== "ready") return <ui.Empty reasonKey={emptyReason(state.status === "empty" ? state.reason : undefined)} />;
  const work = state.data;
  const hide = preferences?.hidePrivateNames === true;
  const pulls = rankPulls(work);
  const repos = work.repos.filter((r) => r.commits.length > 0).sort((a, b) => b.commits.length - a.commits.length);
  const more = (n: number) => (n > 0 ? <ui.Text role="caption" color="muted">{t("more", { count: n })}</ui.Text> : null);
  const totals = totalsText(work, t);
  return (
    <ui.Card accessibilityLabel={t("widget.work.label", { totals })} onPress={{ action: "openDetail" }}>
      <ui.Text role="title">{totals}</ui.Text>
      {hidesSome(work) ? <ui.Text role="caption" color="muted">{t("partial")}</ui.Text> : null}
      {pulls.slice(0, WIDGET_ROWS).map(({ pull, repo }) => (
        <PullRow key={`${repo.owner}/${repo.name}/${pull.number}`} pull={pull} hidden={isHidden(repo, hide)} line={`${t(`state.${pull.state}`)} · ${repoPath(repo, hide, t)}`} ui={ui} t={t} />
      ))}
      {more(pulls.length - WIDGET_ROWS)}
      {repos.length > 0 ? (
        <ui.List limit={WIDGET_ROWS}>
          {repos.slice(0, WIDGET_ROWS).map((r) => (
            <ui.Row key={`${r.owner}/${r.name}`} title={repoPath(r, hide, t)} detail={commitsText(r.commits.length, t)} />
          ))}
        </ui.List>
      ) : null}
      {more(repos.length - WIDGET_ROWS)}
    </ui.Card>
  );
}

export const workWidget: ExtensionWidget<Work> = {
  key: "work",
  request: (ctx) => [startQuery(spanOf(ctx))],
  followUp: (results, ctx) => followUpQueries(results, spanOf(ctx), false),
  select: (results, ctx) => workOf(results, spanOf(ctx)),
  fixtures: widgetFixtures,
  Component: WorkWidget,
};
const spanOf = (ctx: Span): Span => ({ startMs: ctx.startMs, endMs: ctx.endMs });
