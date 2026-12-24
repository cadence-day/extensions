/**
 * A synthetic fixture for the `github` provider: `scopes: []` and one GraphQL
 * query for a fragment's commits on every branch and its pull requests, by
 * organization and repository. A widget has one round of requests, so the
 * query can't filter by the viewer's id: `select` keeps the viewer's commits
 * by login, the fragment's by author date, and each commit once. A page that
 * was not the last makes the count "At least". A preference hides private
 * names. None, refused and unread never look alike.
 */
import {
  checkLinkUrl, defineExtension, type CapabilityQuery, type CapabilityResults, type ExtensionDetailProps, type ExtensionManifest,
  type ExtensionWidgetProps, type WidgetState,
} from "@cadence-day/extensions-sdk";
import manifest from "../manifest.json";

/** Commit ids, times and authors, never a file or a diff. `since` filters by commit date, so there is no end: a rebase only moves it later. */
const WORK = `query Work($since: GitTimestamp!, $pulls: String!, $repos: Int!, $branches: Int!, $commits: Int!) {
  viewer {
    login
    repositories(first: $repos, affiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER], ownerAffiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER], orderBy: { field: PUSHED_AT, direction: DESC }) {
      pageInfo { hasNextPage }
      nodes {
        ...Repo
        pushedAt
        refs(refPrefix: "refs/heads/", first: $branches, orderBy: { field: TAG_COMMIT_DATE, direction: DESC }) {
          pageInfo { hasNextPage }
          nodes { target { ... on Commit { history(first: $commits, since: $since) { pageInfo { hasNextPage } nodes { oid authoredDate author { user { login } } } } } } }
        }
      }
    }
  }
  pulls: search(type: ISSUE, query: $pulls, first: 20) { nodes { ... on PullRequest { number title url repository { ...Repo } } } }
}
fragment Repo on Repository { name isPrivate owner { login } }`;

interface Pull { number: number; title: string; url: string | null }
interface Repo { owner: string; name: string; isPrivate: boolean; commits: number; pulls: Pull[] }
interface Work { repos: Repo[]; commits: number; atLeast: boolean; partial: boolean }

const request = (startMs: number, endMs: number): CapabilityQuery[] => {
  const [since, until] = [new Date(startMs).toISOString(), new Date(endMs).toISOString()];
  const variables = { since, pulls: `is:pr author:@me updated:${since}..${until}`, repos: 10, branches: 10, commits: 20 };
  return [{ capability: "network.fetch", key: "work", params: { host: "api.github.com", path: "/graphql", method: "POST", body: { query: WORK, operationName: "Work", variables } } }];
};

const empty = (key: string): WidgetState<never> => ({ status: "empty", reason: `ext.github-peek.${key}` });
/* eslint-disable @typescript-eslint/no-explicit-any -- a fixture: a real extension parses each field */
function select(results: CapabilityResults, startMs: number, endMs: number): WidgetState<Work> {
  const res = results["network.fetch"]?.work;
  const json = (res?.json ?? {}) as { data?: any; errors?: { type?: string }[]; message?: string };
  if (res?.status === 403) return empty(/rate limit/i.test(json.message ?? "") ? "empty.unread" : "empty.refused");
  if (res?.status !== 200) return empty("empty.unread");
  const viewer = json.data?.viewer;
  if (!viewer?.repositories) return empty(json.errors?.some((e) => e.type === "FORBIDDEN" || e.type === "INSUFFICIENT_SCOPES") ? "empty.refused" : "empty.unread");

  const repos = new Map<string, Repo>();
  const repoOf = (r: any): Repo => {
    const id = `${r.owner.login}/${r.name}`;
    if (!repos.has(id)) repos.set(id, { owner: r.owner.login, name: r.name, isPrivate: r.isPrivate, commits: 0, pulls: [] });
    return repos.get(id)!;
  };
  const seen = new Set<string>();
  let atLeast = viewer.repositories.pageInfo.hasNextPage && Date.parse(viewer.repositories.nodes.at(-1)?.pushedAt) >= startMs;
  for (const r of viewer.repositories.nodes) {
    // Branches come newest first only by commit date, so a second page may always hold more.
    if (Date.parse(r.pushedAt) >= startMs && r.refs.pageInfo.hasNextPage) atLeast = true;
    for (const { target: { history } } of r.refs.nodes) {
      if (history.pageInfo.hasNextPage) atLeast = true;
      for (const c of history.nodes) {
        const at = Date.parse(c.authoredDate);
        if (c.author?.user?.login !== viewer.login || at < startMs || at >= endMs || seen.has(c.oid)) continue;
        seen.add(c.oid);
        repoOf(r).commits++;
      }
    }
  }
  for (const p of json.data.pulls?.nodes ?? []) {
    repoOf(p.repository).pulls.push({ number: p.number, title: p.title, url: checkLinkUrl(p.url, [{ host: "github.com", pathPrefix: "/" }]) });
  }
  const partial = json.errors !== undefined;
  if (repos.size === 0 && !atLeast) return empty(partial ? "empty.unread" : "empty.none");
  return { status: "ready", data: { repos: [...repos.values()], commits: seen.size, atLeast, partial } };
}
/* eslint-enable @typescript-eslint/no-explicit-any */
const fixtures = (): WidgetState<Work> => ({
  status: "ready",
  data: { repos: [{ owner: "example", name: "app", isPrivate: false, commits: 2, pulls: [{ number: 1, title: "Example change", url: "https://github.com/example/app/pull/1" }] }], commits: 2, atLeast: false, partial: false },
});
const reasonOf = (s: WidgetState<Work>) => (s.status !== "empty" ? "loading" : s.reason === "no-data" ? "ext.github-peek.empty.unread" : s.reason);

function WorkWidget({ state, ui, t }: ExtensionWidgetProps<Work>) {
  if (state.status !== "ready") return <ui.Empty reasonKey={reasonOf(state)} />;
  const { commits, atLeast } = state.data;
  return <ui.Card onPress={{ action: "openDetail" }}><ui.Text>{t(atLeast ? "commits.atLeast" : "commits", { count: commits })}</ui.Text></ui.Card>;
}
function WorkSheet({ state, ui, t, preferences }: ExtensionDetailProps<Work>) {
  if (state.status !== "ready") return <ui.Empty reasonKey={reasonOf(state)} />;
  const { repos, partial } = state.data;
  const hide = (r: Repo) => r.isPrivate && preferences?.hidePrivateNames === true;
  const section = (r: Repo) => (hide(r) ? t("private.repo") : r.owner);
  return (
    <ui.Stack gap={12}>
      {[...new Set(repos.map(section))].map((title) => (
        <ui.Section key={title} title={title}>
          {repos.filter((r) => section(r) === title).map((r, i) => (
            <ui.Stack key={i}>
              <ui.Row title={hide(r) ? t("private.repo") : r.name} detail={t("commits", { count: r.commits })} />
              {r.pulls.map((p) => (
                <ui.Stack key={p.number}>
                  <ui.Row title={hide(r) ? t("private.pull") : `${p.title} #${p.number}`} />
                  {p.url ? <ui.Button label={t("open")} onPress={{ action: "openLink", params: { url: p.url } }} /> : null}
                </ui.Stack>
              ))}
            </ui.Stack>
          ))}
        </ui.Section>
      ))}
      {partial ? <ui.Text role="caption">{t("partial")}</ui.Text> : null}
    </ui.Stack>
  );
}

export default defineExtension({
  manifest: manifest as unknown as ExtensionManifest,
  widgets: [{ key: "work", request: (c) => request(c.startMs, c.endMs), select: (r, c) => select(r, c.startMs, c.endMs), fixtures, Component: WorkWidget }],
  detailSheet: { key: "work", request: (_p, c) => request(c.windowStartMs, c.windowEndMs), select: (r, c) => select(r, c.windowStartMs, c.windowEndMs), fixtures, Component: WorkSheet },
});
