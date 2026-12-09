/**
 * Pure logic for the Linear extension: the GraphQL query it declares, how it
 * reads Linear's answer, and how an issue is put under Started or Completed
 * for a fragment. No I/O, no clock, no token: the engine checks the query
 * (`query-only`), makes the POST, attaches the token and hands back
 * `{ status, json }`.
 */
import { checkLinkUrl, type CapabilityQuery, type CapabilityResults, type FetchResponse, type LinkHostGrant } from "@cadence-day/extensions-sdk";

/** The host and path the manifest declares (`network.fetch`), the registry's Linear entry. */
export const LINEAR_HOST = "api.linear.app";
export const GRAPHQL_PATH = "/graphql";
/** Where a row's link may point (`links.open`): any page on linear.app, since the workspace is part of the path. */
export const LINK_HOSTS: readonly LinkHostGrant[] = Object.freeze([Object.freeze({ host: "linear.app", pathPrefix: "/" })]);

/** Rows per group (#2450): at most five, then "+N more". */
export const GROUP_CAP = 5;
/**
 * Issues asked for per fragment: Linear's own default page (50). A fragment
 * with more than 50 of your issues started or completed shows the first 50.
 * Complexity: 1 + 50 + 50 x 5 x 0.1, about 76 of Linear's 10,000 per query.
 */
export const PAGE_SIZE = 50;

/** `network.fetch` result key. */
export const TASKS_KEY = "tasks";

/**
 * The one query (Linear GraphQL schema: `Query.viewer`, `User.assignedIssues`,
 * `IssueFilter.or`, `NullableDateComparator.gte/lt`). Only the five fields the
 * widget draws or sorts by. The fragment's bounds are variables, never
 * spliced into the document, so the document is a constant the engine's
 * `query-only` check always sees whole.
 */
export const TASKS_QUERY = `query FragmentTasks($start: DateTimeOrDuration!, $end: DateTimeOrDuration!, $first: Int!) {
  viewer {
    assignedIssues(
      first: $first
      filter: { or: [{ startedAt: { gte: $start, lt: $end } }, { completedAt: { gte: $start, lt: $end } }] }
    ) {
      nodes {
        identifier
        title
        url
        startedAt
        completedAt
      }
    }
  }
}`;

export interface Span {
  startMs: number;
  endMs: number;
}

/** One Linear issue as the extension draws it. Display only: never stored, never reported. */
export interface Issue {
  /** "CAD-123". */
  identifier: string;
  /** Null when blank: the component shows the untitled label. */
  title: string | null;
  /** The issue's page, only when `checkLinkUrl` accepts it against {@link LINK_HOSTS}; otherwise the row is not pressable. */
  url: string | null;
  startedMs: number | null;
  completedMs: number | null;
}

/** The POST the widget declares: the fragment as ISO instants (UTC), half-open `[start, end)`. */
export function tasksQuery(fragment: Span): CapabilityQuery {
  return {
    capability: "network.fetch",
    key: TASKS_KEY,
    params: {
      host: LINEAR_HOST,
      path: GRAPHQL_PATH,
      method: "POST",
      body: {
        query: TASKS_QUERY,
        operationName: "FragmentTasks",
        variables: { start: new Date(fragment.startMs).toISOString(), end: new Date(fragment.endMs).toISOString(), first: PAGE_SIZE },
      },
    },
  };
}

const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9_]*-\d+$/;
const time = (v: unknown): number | null => {
  if (typeof v !== "string") return null;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? ms : null;
};

/** Linear's `nodes`, kept only if well formed (an identifier like "CAD-123"). Unknown input yields []. */
export function parseIssues(nodes: unknown): Issue[] {
  if (!Array.isArray(nodes)) return [];
  const out: Issue[] = [];
  for (const n of nodes as unknown[]) {
    if (!n || typeof n !== "object") continue;
    const r = n as Record<string, unknown>;
    if (typeof r.identifier !== "string" || r.identifier.length > 32 || !IDENTIFIER.test(r.identifier)) continue;
    const title = typeof r.title === "string" && r.title.trim() !== "" ? r.title.trim() : null;
    out.push({ identifier: r.identifier, title, url: checkLinkUrl(r.url, LINK_HOSTS), startedMs: time(r.startedAt), completedMs: time(r.completedAt) });
  }
  return out;
}

/** Half-open: at or after the start, before the end. */
export const within = (ms: number | null, span: Span): boolean => ms !== null && ms >= span.startMs && ms < span.endMs;

/** What Linear's answer means for the widget. */
export type Answer = { kind: "issues"; issues: Issue[] } | { kind: "rateLimited" } | { kind: "noData" };

const isRateLimited = (errors: unknown): boolean =>
  Array.isArray(errors) && errors.some((e) => !!e && typeof e === "object" && (e as { extensions?: { code?: unknown } }).extensions?.code === "RATELIMITED");

/**
 * Linear's documented answers: a 429, or an `errors` entry with code
 * `RATELIMITED` (whatever the status), is its rate limit. Any other `errors`
 * array means nothing to show, even beside partial `data`: a list with a
 * failed field could be missing issues, so it is not drawn. A 200 with
 * `data.viewer.assignedIssues.nodes` is the issues. A 401 never reaches
 * here: the engine refreshes once, retries once, then answers
 * `unavailable.reconnect` without calling `select`.
 */
export function readAnswer(res: FetchResponse | undefined): Answer {
  if (!res) return { kind: "noData" };
  const body = res.json && typeof res.json === "object" ? (res.json as { data?: unknown; errors?: unknown }) : {};
  if (res.status === 429 || isRateLimited(body.errors)) return { kind: "rateLimited" };
  if (res.status !== 200 || body.errors !== undefined) return { kind: "noData" };
  const nodes = (body.data as { viewer?: { assignedIssues?: { nodes?: unknown } } } | null | undefined)?.viewer?.assignedIssues?.nodes;
  return Array.isArray(nodes) ? { kind: "issues", issues: parseIssues(nodes) } : { kind: "noData" };
}

export const fetched = (results: CapabilityResults, key: string): FetchResponse | undefined => results["network.fetch"]?.[key];

export interface Group {
  issues: Issue[];
  /** Issues past the cap, shown as "+N more". */
  more: number;
}

export interface WidgetData {
  started: Group;
  completed: Group;
}

const group = (all: Issue[]): Group => ({ issues: all.slice(0, GROUP_CAP), more: Math.max(0, all.length - GROUP_CAP) });

/**
 * Started and Completed for a fragment, from each issue's current
 * `startedAt` and `completedAt` (half-open, so an issue on the end instant
 * belongs to the next fragment). Completed wins: an issue completed in the
 * fragment is listed there once, wherever it started. Started holds the rest
 * whose start falls in the fragment. A reopened issue has no `completedAt`
 * (Linear clears it), so it is never Completed; it is Started only if its
 * current `startedAt` is in the fragment. Each group in time order, then by
 * identifier; at most {@link GROUP_CAP} each.
 */
export function groupIssues(issues: readonly Issue[], fragment: Span): WidgetData {
  const seen = new Set<string>();
  const unique = issues.filter((i) => !seen.has(i.identifier) && !!seen.add(i.identifier));
  const byTime = (pick: (i: Issue) => number | null) => (a: Issue, b: Issue) =>
    pick(a)! - pick(b)! || (a.identifier < b.identifier ? -1 : a.identifier > b.identifier ? 1 : 0);
  const completed = unique.filter((i) => within(i.completedMs, fragment)).sort(byTime((i) => i.completedMs));
  const started = unique.filter((i) => !within(i.completedMs, fragment) && within(i.startedMs, fragment)).sort(byTime((i) => i.startedMs));
  return { started: group(started), completed: group(completed) };
}

export const isEmpty = (d: WidgetData): boolean => d.started.issues.length === 0 && d.completed.issues.length === 0;
