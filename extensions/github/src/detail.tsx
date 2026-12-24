/**
 * The `work` detail sheet: the fragment's totals, then your work by
 * organization and repository, each with its pull requests (a tap opens one
 * on GitHub) and its commits, then what is counted and what can't be.
 */
import type { DetailContext, ExtensionDetailProps, ExtensionDetailSheet, SdkFormat, SdkTranslate, SdkUi } from "@cadence-day/extensions-sdk";
import { detailFixtures } from "./fixtures.js";
import { emptyReason, hidesSome, isHidden, repoCounts, stateAt, totalsText } from "./i18n.js";
import { followUpQueries, startQuery, type Span } from "./plan.js";
import { PullRow } from "./PullRow.js";
import { workOf, type Repo, type Work } from "./work.js";

/** Commits listed for one repository; the count above them is always all of them. */
export const COMMIT_ROWS = 30;

/** Repositories by owner, the owner with the most work first. Hidden ones share one group that names no owner. */
export function byOwner(repos: readonly Repo[], hide: boolean, t: SdkTranslate): [string, Repo[]][] {
  const groups = new Map<string, [string, Repo[]]>();
  for (const r of repos) {
    const hidden = isHidden(r, hide);
    const key = hidden ? "" : r.owner; // no login is empty
    const group = groups.get(key) ?? [hidden ? t("private.group") : r.owner, []];
    group[1].push(r);
    groups.set(key, group);
  }
  return [...groups.values()];
}

function Repository({ repo, hidden, ui, format, t }: { repo: Repo; hidden: boolean; ui: SdkUi; format: SdkFormat; t: SdkTranslate }) {
  const more = repo.commits.length - COMMIT_ROWS;
  return (
    <ui.Stack direction="column" gap={8}>
      <ui.Row title={hidden ? t("private.repo") : repo.name} detail={repoCounts(repo, t)} color="accent" />
      {repo.pulls.map((p) => <PullRow key={p.number} pull={p} hidden={hidden} line={stateAt(p, format, t)} ui={ui} t={t} />)}
      {repo.commits.length > 0 ? (
        <ui.List limit={COMMIT_ROWS}>
          {repo.commits.slice(0, COMMIT_ROWS).map((c, i) => (
            <ui.Row key={i} title={(hidden ? null : c.title) ?? t("commit.untitled")} detail={format.time(c.atMs)} />
          ))}
        </ui.List>
      ) : null}
      {more > 0 ? <ui.Text role="caption" color="muted">{t("more", { count: more })}</ui.Text> : null}
    </ui.Stack>
  );
}

function WorkSheet({ state, ui, format, t, preferences }: ExtensionDetailProps<Work>) {
  if (state.status !== "ready") return <ui.Empty reasonKey={emptyReason(state.status === "empty" ? state.reason : undefined)} />;
  const work = state.data;
  const hide = preferences?.hidePrivateNames === true;
  const note = (key: string) => <ui.Text role="caption" color="muted">{t(key)}</ui.Text>;
  return (
    <ui.Card accessibilityLabel={t("detail.label")}>
      <ui.Section title={t("detail.totals")}>
        <ui.Text role="title">{totalsText(work, t)}</ui.Text>
        {hidesSome(work) ? note("partial") : null}
      </ui.Section>
      {byOwner(work.repos, hide, t).map(([owner, repos], i) => (
        <ui.Section key={i} title={owner}>
          {repos.map((r) => <Repository key={`${r.owner}/${r.name}`} repo={r} hidden={isHidden(r, hide)} ui={ui} format={format} t={t} />)}
        </ui.Section>
      ))}
      {work.publicOnly ? note("detail.publicOnly") : null}
      <ui.Section title={t("detail.counted")}>
        {note("detail.countedText")}
        {note("detail.notCounted")}
        {note("detail.contents")}
      </ui.Section>
    </ui.Card>
  );
}

const spanOf = (ctx: DetailContext): Span => ({ startMs: ctx.windowStartMs, endMs: ctx.windowEndMs });

export const workSheet: ExtensionDetailSheet<Work> = {
  key: "work",
  request: (_params, ctx) => [startQuery(spanOf(ctx))],
  followUp: (results, ctx) => followUpQueries(results, spanOf(ctx), true),
  select: (results, ctx) => workOf(results, spanOf(ctx)),
  fixtures: detailFixtures,
  Component: WorkSheet,
};
