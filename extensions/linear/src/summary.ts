/**
 * Pure logic for the `summary` widget (cadence-day/cadence-app#3030): the
 * day's Linear stats on the Log's day-complete footer. Points completed (the
 * sum of the estimates of the issues completed in the span), issues
 * completed, issues started, and the projects and teams worked on. No I/O,
 * no clock, no token: the engine checks the query (`query-only`), makes the
 * POST and hands back `{ status, json }`. Works for any span; the app draws it
 * on the day surface only.
 */
import type { CapabilityQuery } from "@cadence-day/extensions-sdk";
import { GRAPHQL_PATH, LINEAR_HOST, PAGE_SIZE, within, type Span } from "./issues.js";

/** `network.fetch` result key. */
export const SUMMARY_KEY = "summary";
/** Names shown per list, then "+N more". */
export const NAMES_CAP = 3;

/**
 * The one query (Linear GraphQL schema: `Issue.estimate`, `Issue.project`,
 * `Issue.team`). No title, description or link: counts and names only. The
 * span's bounds are variables, so the document is a constant.
 */
export const SUMMARY_QUERY = `query DaySummary($start: DateTimeOrDuration!, $end: DateTimeOrDuration!, $first: Int!) {
  viewer {
    assignedIssues(
      first: $first
      filter: { or: [{ startedAt: { gte: $start, lt: $end } }, { completedAt: { gte: $start, lt: $end } }] }
    ) {
      nodes {
        identifier
        startedAt
        completedAt
        estimate
        project { name }
        team { name }
      }
    }
  }
}`;

export function summaryQuery(span: Span): CapabilityQuery {
  return {
    capability: "network.fetch",
    key: SUMMARY_KEY,
    params: {
      host: LINEAR_HOST,
      path: GRAPHQL_PATH,
      method: "POST",
      body: {
        query: SUMMARY_QUERY,
        operationName: "DaySummary",
        variables: { start: new Date(span.startMs).toISOString(), end: new Date(span.endMs).toISOString(), first: PAGE_SIZE },
      },
    },
  };
}

/** One issue as the summary counts it. Display only: never stored, never reported. */
export interface SummaryIssue {
  identifier: string;
  startedMs: number | null;
  completedMs: number | null;
  /** Null when the issue has no estimate. */
  estimate: number | null;
  project: string | null;
  team: string | null;
}

const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9_]*-\d+$/;
const MAX_NAME = 80;
const time = (v: unknown): number | null => {
  if (typeof v !== "string") return null;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? ms : null;
};
const name = (v: unknown): string | null => {
  const raw = v && typeof v === "object" ? (v as { name?: unknown }).name : undefined;
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  return s === "" ? null : s.slice(0, MAX_NAME);
};

/** Linear's `nodes`, kept only if well formed and unique. Unknown input yields []. */
export function parseSummaryIssues(nodes: unknown): SummaryIssue[] {
  if (!Array.isArray(nodes)) return [];
  const seen = new Set<string>();
  const out: SummaryIssue[] = [];
  for (const n of nodes as unknown[]) {
    if (!n || typeof n !== "object") continue;
    const r = n as Record<string, unknown>;
    if (typeof r.identifier !== "string" || r.identifier.length > 32 || !IDENTIFIER.test(r.identifier)) continue;
    if (seen.has(r.identifier)) continue;
    seen.add(r.identifier);
    const estimate = typeof r.estimate === "number" && Number.isFinite(r.estimate) && r.estimate >= 0 ? r.estimate : null;
    out.push({
      identifier: r.identifier,
      startedMs: time(r.startedAt),
      completedMs: time(r.completedAt),
      estimate,
      project: name(r.project),
      team: name(r.team),
    });
  }
  return out;
}

export interface Names {
  names: string[];
  /** Names past the cap, shown as "+N more". */
  more: number;
}

export interface Summary {
  /** Sum of the estimates of the issues completed in the span. */
  points: number;
  completed: number;
  /** Started in the span and not completed in it. */
  started: number;
  /** Completed issues with no estimate (they count as closed, add no points). */
  unestimated: number;
  projects: Names;
  teams: Names;
}

/** Most issues first, then by name; at most {@link NAMES_CAP}. */
function topNames(values: readonly (string | null)[]): Names {
  const counts = new Map<string, number>();
  for (const v of values) if (v !== null) counts.set(v, (counts.get(v) ?? 0) + 1);
  const all = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([k]) => k);
  return { names: all.slice(0, NAMES_CAP), more: Math.max(0, all.length - NAMES_CAP) };
}

/**
 * The span's stats, half-open like the `tasks` widget: an issue completed in
 * the span is Completed wherever it started; Started holds the rest whose
 * start falls in it. Projects and teams are those of every issue counted.
 */
export function summarize(issues: readonly SummaryIssue[], span: Span): Summary {
  const completed = issues.filter((i) => within(i.completedMs, span));
  const started = issues.filter((i) => !within(i.completedMs, span) && within(i.startedMs, span));
  const counted = [...completed, ...started];
  return {
    points: completed.reduce((sum, i) => sum + (i.estimate ?? 0), 0),
    completed: completed.length,
    started: started.length,
    unestimated: completed.filter((i) => i.estimate === null).length,
    projects: topNames(counted.map((i) => i.project)),
    teams: topNames(counted.map((i) => i.team)),
  };
}

export const isEmptySummary = (s: Summary): boolean => s.completed === 0 && s.started === 0;

/** "Sync, Web +1": the names, then how many more. */
export const joinNames = (n: Names, more: (count: number) => string): string =>
  [n.names.join(", "), n.more > 0 ? more(n.more) : null].filter(Boolean).join(" ");
