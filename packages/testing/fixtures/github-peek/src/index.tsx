/**
 * A synthetic fixture for the `github` provider: `scopes: []`, two requests to
 * two paths of one host, a preference that hides private names, a count that
 * says "At least" when a page was not the last, a sheet with one section per
 * owner, and three ways to have nothing (none, refused, unread) that never
 * look alike. Deliberately thin: it does not de-duplicate commits.
 */
import {
  checkLinkUrl, defineExtension, type CapabilityQuery, type CapabilityResults, type ExtensionDetailProps, type ExtensionManifest,
  type ExtensionWidgetProps, type FetchResponse, type WidgetState,
} from "@cadence-day/extensions-sdk";
import manifest from "../manifest.json";

const HOST = "api.github.com";
const PER_PAGE = 40;
const PULLS = `query Pulls($q: String!) {
  search(type: ISSUE, query: $q, first: 20) {
    nodes { ... on PullRequest { number title url repository { name isPrivate owner { login } } } }
  }
}`;
interface Pull { number: number; title: string; url: string | null; repo: string; owner: string; isPrivate: boolean }
interface Work { pulls: Pull[]; commits: number; atLeast: boolean; partial: boolean }

const request = (startMs: number, endMs: number): CapabilityQuery[] => {
  const range = `${new Date(startMs).toISOString()}..${new Date(endMs).toISOString()}`;
  return [
    { capability: "network.fetch", key: "pulls", params: { host: HOST, path: "/graphql", method: "POST", body: { query: PULLS, variables: { q: `is:pr author:@me updated:${range}` } } } },
    { capability: "network.fetch", key: "commits", params: { host: HOST, path: "/search/commits", method: "GET", query: { q: `author:@me author-date:${range}`, per_page: PER_PAGE } } },
  ];
};

type Answer = { data: any } | "refused" | "unread"; // eslint-disable-line @typescript-eslint/no-explicit-any
/** A refusal is an answer (a 403, or a 200 whose error says so); a rate limit is not one, though REST sends it as a 403 too. */
function read(res: FetchResponse | undefined): Answer {
  const json = res?.json as { data?: unknown; message?: unknown; errors?: { type?: unknown }[] } | null | undefined;
  if (!res || !json) return "unread";
  if (res.status === 403 && !/rate limit/i.test(String(json.message))) return "refused";
  if (json.errors?.some((e) => e.type === "FORBIDDEN" || e.type === "INSUFFICIENT_SCOPES")) return "refused";
  return res.status === 200 && !json.errors ? { data: json.data ?? json } : "unread";
}

const empty = (key: string): WidgetState<never> => ({ status: "empty", reason: `ext.github-peek.${key}` });
function select(results: CapabilityResults): WidgetState<Work> {
  const pulls = read(results["network.fetch"]?.pulls);
  const commits = read(results["network.fetch"]?.commits);
  const failed = [pulls, commits].filter((a) => typeof a === "string");
  if (failed.length === 2) return empty(failed.includes("refused") ? "empty.refused" : "empty.unread");
  const nodes: any[] = typeof pulls === "string" ? [] : pulls.data.search.nodes; // eslint-disable-line @typescript-eslint/no-explicit-any
  const count = typeof commits === "string" ? 0 : commits.data.items.length;
  if (nodes.length + count === 0) return empty(failed.length ? "empty.unread" : "empty.none");
  return {
    status: "ready",
    data: {
      pulls: nodes.map((n) => ({
        number: n.number, title: n.title, url: checkLinkUrl(n.url, [{ host: "github.com", pathPrefix: "/" }]),
        repo: n.repository.name, owner: n.repository.owner.login, isPrivate: n.repository.isPrivate,
      })),
      commits: count,
      atLeast: typeof commits !== "string" && (commits.data.total_count > count || commits.data.incomplete_results),
      partial: failed.length > 0,
    },
  };
}
const fixtures = (): WidgetState<Work> => ({
  status: "ready",
  data: { pulls: [{ number: 1, title: "Example change", url: "https://github.com/example/app/pull/1", repo: "app", owner: "example", isPrivate: false }], commits: 2, atLeast: false, partial: false },
});
const reasonOf = (s: WidgetState<Work>) => (s.status !== "empty" ? "loading" : s.reason === "no-data" ? "ext.github-peek.empty.unread" : s.reason);

function WorkWidget({ state, ui, t }: ExtensionWidgetProps<Work>) {
  if (state.status !== "ready") return <ui.Empty reasonKey={reasonOf(state)} />;
  const { commits, atLeast } = state.data;
  return <ui.Card onPress={{ action: "openDetail" }}><ui.Text>{t(atLeast ? "commits.atLeast" : "commits", { count: commits })}</ui.Text></ui.Card>;
}
function WorkSheet({ state, ui, t, preferences }: ExtensionDetailProps<Work>) {
  if (state.status !== "ready") return <ui.Empty reasonKey={reasonOf(state)} />;
  const { pulls, partial } = state.data;
  const hide = (p: Pull) => p.isPrivate && preferences?.hidePrivateNames === true;
  const section = (p: Pull) => (hide(p) ? t("private.repo") : p.owner);
  return (
    <ui.Stack gap={12}>
      {[...new Set(pulls.map(section))].map((title) => (
        <ui.Section key={title} title={title}>
          {pulls.filter((p) => section(p) === title).map((p) => (
            <ui.Stack key={`${p.repo}#${p.number}`}>
              <ui.Row title={hide(p) ? t("private.pull") : `${p.title} #${p.number}`} detail={hide(p) ? t("private.repo") : p.repo} />
              {p.url ? <ui.Button label={t("open")} onPress={{ action: "openLink", params: { url: p.url } }} /> : null}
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
  widgets: [{ key: "work", request: (c) => request(c.startMs, c.endMs), select, fixtures, Component: WorkWidget }],
  detailSheet: { key: "work", request: (_p, c) => request(c.windowStartMs, c.windowEndMs), select, fixtures, Component: WorkSheet },
});
