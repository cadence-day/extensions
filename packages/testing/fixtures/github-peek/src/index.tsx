/**
 * A synthetic fixture for the `github` provider and for `followUp` (SDK
 * 1.6.0): `scopes: []`, and two rounds of GraphQL. The first asks who the
 * viewer is and which repositories were pushed to; the second, built from it,
 * asks for the viewer's own commits on their branches and for pull requests.
 * `select` keeps the fragment's commits by author date, each once. A page
 * that was not the last makes the count "At least". A preference hides
 * private names. None, refused and unread never look alike.
 */
import {
  checkLinkUrl, defineExtension, type CapabilityQuery, type CapabilityResults, type ExtensionDetailProps, type ExtensionManifest,
  type ExtensionWidgetProps, type WidgetState,
} from "@cadence-day/extensions-sdk";
import manifest from "../manifest.json";

const AFFILIATIONS = "affiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER], ownerAffiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER]";
const START = `query Start($repos: Int!) {
  viewer { id login repositories(first: $repos, ${AFFILIATIONS}, orderBy: { field: PUSHED_AT, direction: DESC }) { pageInfo { hasNextPage } nodes { id pushedAt } } }
}`;
/** Commit ids and times, never a file or a diff. `since` filters by commit date, so there is no end: a rebase only moves it later. */
const WORK = `query Work($me: ID!, $repos: [ID!]!, $since: GitTimestamp!, $pulls: String!, $branches: Int!, $commits: Int!) {
  repos: nodes(ids: $repos) { ...Repo ... on Repository { refs(refPrefix: "refs/heads/", first: $branches) {
    pageInfo { hasNextPage }
    nodes { target { ... on Commit { history(first: $commits, since: $since, author: { id: $me }) { pageInfo { hasNextPage } nodes { oid authoredDate } } } } }
  } } }
  pulls: search(type: ISSUE, query: $pulls, first: 20) { nodes { ... on PullRequest { number title url repository { ...Repo } } } }
}
fragment Repo on Repository { name isPrivate owner { login } }`;

interface Pull { number: number; title: string; url: string | null }
interface Repo { owner: string; name: string; isPrivate: boolean; commits: number; pulls: Pull[] }
interface Work { repos: Repo[]; commits: number; atLeast: boolean; partial: boolean }

/* eslint-disable @typescript-eslint/no-explicit-any -- a fixture: a real extension parses each field */
const post = (key: string, query: string, operationName: string, variables: Record<string, unknown>): CapabilityQuery => ({
  capability: "network.fetch", key, params: { host: "api.github.com", path: "/graphql", method: "POST", body: { query, operationName, variables } },
});
const answer = (results: CapabilityResults, key: string) => results["network.fetch"]?.[key] as { status: number; json: any } | undefined;
const request = () => [post("start", START, "Start", { repos: 10 })];
/** Repositories pushed to since the fragment began: nothing else can hold its commits. */
function followUp(results: CapabilityResults, startMs: number, endMs: number): CapabilityQuery[] {
  const viewer = answer(results, "start")?.json?.data?.viewer;
  if (!viewer?.repositories) return [];
  const [since, until] = [new Date(startMs).toISOString(), new Date(endMs).toISOString()];
  const repos = viewer.repositories.nodes.filter((r: any) => Date.parse(r.pushedAt) >= startMs).map((r: any) => r.id);
  const pulls = `is:pr author:${viewer.login} updated:${since}..${until}`;
  return [post("work", WORK, "Work", { me: viewer.id, repos, since, pulls, branches: 20, commits: 50 })];
}

const empty = (key: string): WidgetState<never> => ({ status: "empty", reason: `ext.github-peek.${key}` });
function select(results: CapabilityResults, startMs: number, endMs: number): WidgetState<Work> {
  const start = answer(results, "start");
  const refused = (json: any) => json?.errors?.some((e: any) => e.type === "FORBIDDEN" || e.type === "INSUFFICIENT_SCOPES");
  if (start?.status === 403) return empty(/rate limit/i.test(start.json?.message ?? "") ? "empty.unread" : "empty.refused");
  if (start?.status !== 200) return empty("empty.unread");
  const viewer = start.json?.data?.viewer;
  if (!viewer?.repositories) return empty(refused(start.json) ? "empty.refused" : "empty.unread");
  // The second round can be missing (skipped, failed, over the budget) while the first is there.
  const work = answer(results, "work")?.json;
  if (!work?.data) return empty(refused(work) ? "empty.refused" : "empty.unread");

  const repos = new Map<string, Repo>();
  const repoOf = (r: any): Repo => {
    const id = `${r.owner.login}/${r.name}`;
    if (!repos.has(id)) repos.set(id, { owner: r.owner.login, name: r.name, isPrivate: r.isPrivate, commits: 0, pulls: [] });
    return repos.get(id)!;
  };
  const seen = new Set<string>();
  let atLeast = viewer.repositories.pageInfo.hasNextPage && Date.parse(viewer.repositories.nodes.at(-1)?.pushedAt) >= startMs;
  for (const r of work.data.repos ?? []) {
    if (!r?.refs) continue; // a refused repository is null, and named in `errors`
    if (r.refs.pageInfo.hasNextPage) atLeast = true;
    for (const { target: { history } } of r.refs.nodes) {
      if (history.pageInfo.hasNextPage) atLeast = true;
      for (const c of history.nodes) {
        const at = Date.parse(c.authoredDate);
        if (at < startMs || at >= endMs || seen.has(c.oid)) continue;
        seen.add(c.oid);
        repoOf(r).commits++;
      }
    }
  }
  for (const p of work.data.pulls?.nodes ?? []) {
    repoOf(p.repository).pulls.push({ number: p.number, title: p.title, url: checkLinkUrl(p.url, [{ host: "github.com", pathPrefix: "/" }]) });
  }
  const partial = work.errors !== undefined;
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
  widgets: [{ key: "work", request, followUp: (r, c) => followUp(r, c.startMs, c.endMs), select: (r, c) => select(r, c.startMs, c.endMs), fixtures, Component: WorkWidget }],
  detailSheet: { key: "work", request, followUp: (r, c) => followUp(r, c.windowStartMs, c.windowEndMs), select: (r, c) => select(r, c.windowStartMs, c.windowEndMs), fixtures, Component: WorkSheet },
});
