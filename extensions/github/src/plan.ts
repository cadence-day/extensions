/**
 * What to ask GitHub for a fragment. Round one (`startQuery`) says who the
 * viewer is and what moved; round two (`followUpQueries`) is planned from
 * it. `planOf` is pure, so `select` rebuilds the same plan and knows which
 * answers to expect: one that is missing makes a count "At least".
 */
import type { CapabilityQuery, CapabilityResults } from "@cadence-day/extensions-sdk";
import {
  MERGED_DAYS, NEAR, PAGE, PULLS_QUERY, SOME_REFS, START_QUERY, TITLES_QUERY, branchesQuery, commitsQuery, laterQuery, post, type RefsPage,
} from "./queries.js";
import { answerOf, at, hasNext, nodes, num, rec, str, time } from "./read.js";

export interface Span {
  startMs: number;
  endMs: number;
}
const DAY = 86_400_000;
/** Full pages of 100 commits that fit 512 KB. A "cell" is one branch in one slice of time. */
export const CELLS = 48;
/** Round two makes at most this many requests of each kind; the hourly budget is 120. */
export const MAX_COMMIT_REQUESTS = 12;
export const MAX_BRANCH_REQUESTS = 5;
export const MAX_LATER_PARTS = 18;
const LATER_PER_REQUEST = 2;
/** A slice of time is cut to hold this many commits on average, so a busy one still fits a page of 100. */
const PER_SLICE = 50;
const MIN_SLICE = 3 * 3_600_000;

/** Whole seconds in UTC: GitHub's dates have no milliseconds. */
export const iso = (ms: number): string => `${new Date(Math.floor(ms / 1000) * 1000).toISOString().slice(0, 19)}Z`;
const ceil = (ms: number): number => Math.ceil(ms / 1000) * 1000;

/** The searches, for `@me` in round one and the viewer's login in round two. */
const searches = (who: string, { startMs, endMs }: Span) => {
  const [s, e] = [iso(startMs), iso(ceil(endMs))];
  return {
    near: `is:pr author:${who} created:<=${e} closed:>=${s}`,
    reviewed: `is:pr reviewed-by:${who} -author:${who} created:<=${e} updated:>=${s}`,
    later: `is:pr author:${who} created:>${e} closed:>${e}`,
    opened: `is:pr author:${who} created:${s}..${e}`,
  };
};

export const START_KEY = "start";
export const TITLES_KEY = "titles";

export function startQuery(span: Span): CapabilityQuery {
  const { near, reviewed, later } = searches("@me", span);
  const merged = MERGED_DAYS.map((d, i) => {
    const from = iso(span.startMs + d * DAY);
    const next = MERGED_DAYS[i + 1];
    return [`m${i}`, `is:pr is:merged author:@me merged:${next === undefined ? `>=${from}` : `${from}..${iso(span.startMs + next * DAY)}`}`] as const;
  });
  return post(START_KEY, START_QUERY, { since: iso(span.startMs), near, reviewed, later, ...Object.fromEntries(merged) });
}

export interface RepoInfo {
  id: string;
  owner: string;
  name: string;
  isPrivate: boolean;
  isFork: boolean;
}
export function repoInfo(v: unknown): RepoInfo | null {
  const r = rec(v);
  const [id, name, owner] = [str(r?.id), str(r?.name), str(at(r, "owner", "login"))];
  // Unless GitHub says it is public, a repository is private.
  return id && name && owner ? { id, name, owner, isPrivate: r!.isPrivate !== false, isFork: r!.isFork === true } : null;
}

/** `from`: where each slice of commit dates starts; the last one has no end. */
interface CommitRequest { key: string; tips: { id: string; repoId: string; isMain: boolean }[]; from: number[] }
interface BranchRequest { key: string; pages: RefsPage[]; commits: number }
interface LaterRequest { key: string; parts: string[] }
export interface Plan {
  me: string;
  login: string;
  repos: Map<string, RepoInfo>;
  commits: CommitRequest[];
  branches: BranchRequest[];
  /** One per page of 40 pull requests, at most two. */
  pulls: { key: string; nearAfter: string | null; reviewedAfter: string | null }[];
  later: LaterRequest[];
  /** Something could not be planned: too many repositories, branches or busy days, or a partial first answer. */
  cut: boolean;
}

/** GitHub logins: letters, digits, single hyphens, and `_` for managed users. */
const LOGIN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/;

interface Tip { id: string; oid: string; atMs: number }
const tipOf = (target: unknown): Tip[] => {
  const [id, oid, atMs] = [str(at(target, "id")), str(at(target, "oid")), time(at(target, "committedDate"))];
  return id && oid && atMs !== null ? [{ id, oid, atMs }] : [];
};
const tipsOf = (refs: unknown): Tip[] => nodes(refs).flatMap((r) => tipOf(r.target));
const chunk = <T>(xs: readonly T[], n: number): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, (i + 1) * n));

/**
 * A branch to walk. `width`: how long a slice may be. One slice is enough for
 * a quiet repository. In a busy one the default branch gets thin slices; any
 * other branch gets two, the fragment and the time since, because what its
 * second page would hold is the default branch's again (`work.ts` checks).
 */
interface Branch extends Tip { repoId: string; isMain: boolean; width: number | null }

/**
 * Requests of `CELLS` branch-slices each. The first slice is the fragment
 * itself, where all work that was not rewritten later is; the rest run to the
 * newest tip in the request, since a branch holds nothing newer.
 */
function pack(tips: readonly Branch[], scale: number, { startMs, endMs }: Span): Omit<CommitRequest, "key">[] {
  const slicesOf = (b: Branch) => (b.width === null ? 1 : b.isMain ? Math.min(CELLS, Math.max(2, 1 + Math.ceil((b.atMs - endMs) / (b.width * scale)))) : 2);
  const sorted = tips.map((b) => ({ b, slices: slicesOf(b) })).sort((x, y) => y.slices - x.slices);
  const out: Omit<CommitRequest, "key">[] = [];
  for (let i = 0; i < sorted.length;) {
    const { slices } = sorted[i]!;
    const size = Math.floor(CELLS / slices);
    const some = sorted.slice(i, i + size).map((x) => x.b);
    const after = Math.max(0, ...some.map((b) => b.atMs - endMs));
    const from = [startMs, ...Array.from({ length: slices - 1 }, (_, j) => ceil(endMs) + (after * j) / (slices - 1))];
    out.push({ tips: some.map(({ id, repoId, isMain }) => ({ id, repoId, isMain })), from });
    i += size;
  }
  return out;
}

/** The plan for round two, or null when the first answer does not say who the viewer is. */
export function planOf(results: CapabilityResults, span: Span): Plan | null {
  const answer = answerOf(results, START_KEY);
  const viewer = answer.kind === "data" ? rec(answer.data.viewer) : null;
  const [me, login] = [str(viewer?.id), str(viewer?.login)];
  if (answer.kind !== "data" || !viewer || !me || !login || !LOGIN.test(login)) return null;
  const { data } = answer;
  let cut = answer.partial;

  const repos = new Map<string, RepoInfo>();
  /** Pushed to since the fragment began: only these can hold its commits. */
  const active = new Set<string>();
  let latest = span.endMs;
  const listed = nodes(viewer.repositories);
  for (const r of listed) {
    const info = repoInfo(r);
    if (!info) continue;
    repos.set(info.id, info);
    const pushed = time(r.pushedAt);
    if (pushed === null || pushed < span.startMs) continue;
    active.add(info.id);
    latest = Math.max(latest, pushed);
  }
  const oldest = time(listed.at(-1)?.pushedAt);
  if (hasNext(viewer.repositories) && (oldest === null || oldest >= span.startMs)) cut = true;

  const byId = (v: unknown) => new Map(nodes(v).map((r) => [str(r.id), r] as const));
  const [counted, top] = [byId(viewer.counted), byId(viewer.top)];
  const merged = new Set(MERGED_DAYS.flatMap((_, i) => nodes(data[`m${i}`]).map((p) => str(p.headRefOid))));

  /* ---------- branches: tips to walk, and pages of branches still to list ---------- */
  const walk: Branch[] = [];
  const pages: RefsPage[] = [];
  for (const r of listed) {
    const repoId = str(r.id);
    if (!repoId || !active.has(repoId)) continue;
    const t = top.get(repoId);
    const seen = new Set<string>();
    const main = tipOf(at(r, "defaultBranchRef", "target"));
    // The more was committed since, the thinner the slices.
    const committed = num(at(counted.get(repoId), "defaultBranchRef", "target", "history", "totalCount")) ?? 0;
    const width = committed <= PER_SLICE ? null : Math.max(MIN_SLICE, ((latest - span.startMs) * PER_SLICE) / committed);
    for (const x of [...main, ...[r.refs, t?.refs, t?.tail].flatMap(tipsOf)]) {
      const isMain = x.oid === main[0]?.oid;
      if (x.atMs < span.startMs || (!isMain && merged.has(x.oid)) || seen.has(x.oid)) continue;
      seen.add(x.oid);
      walk.push({ ...x, repoId, isMain, width });
    }

    const total = num(at(r.refs, "totalCount")) ?? 0;
    const known = t ? 2 * PAGE : SOME_REFS;
    const rest = [total - known, total - known - PAGE];
    if (rest[0]! > 0) pages.push({ repoId, count: Math.min(PAGE, rest[0]!), cursor: str(at((t ?? r).refs, "pageInfo", "endCursor")), back: false });
    if (rest[1]! > 0) pages.push({ repoId, count: Math.min(PAGE, rest[1]!), cursor: str(at(t?.tail, "pageInfo", "startCursor")), back: true });
    if (rest[1]! > PAGE) cut = true;
  }

  let requests = pack(walk, 1, span);
  // Too many requests: thicker slices. A page that then overflows says so.
  for (let scale = 1.25; requests.length > MAX_COMMIT_REQUESTS && scale < 1000; scale *= 1.25) requests = pack(walk, scale, span);
  const commits = requests.map((r, i) => ({ key: `commits.${i}`, ...r }));

  const branches: BranchRequest[] = [];
  let room = 0;
  for (const p of pages.sort((a, b) => b.count - a.count)) {
    if (p.count > room) {
      branches.push({ key: `branches.${branches.length}`, pages: [], commits: PAGE });
      room = PAGE;
    }
    const b = branches.at(-1)!;
    b.pages.push(p);
    room -= p.count;
    b.commits = Math.min(PAGE, Math.floor((CELLS * PAGE) / (PAGE - room)));
  }
  if (commits.length > MAX_COMMIT_REQUESTS || branches.length > MAX_BRANCH_REQUESTS) cut = true;

  /* ---------- pull requests ---------- */
  const more = (key: "near" | "reviewed") => ((num(at(data[key], "issueCount")) ?? 0) > NEAR ? str(at(data[key], "pageInfo", "endCursor")) : null);
  const [nearAfter, reviewedAfter] = [more("near"), more("reviewed")];
  const pulls = [{ key: "pulls.0", nearAfter: null as string | null, reviewedAfter: null as string | null }];
  if (nearAfter || reviewedAfter) pulls.push({ key: "pulls.1", nearAfter, reviewedAfter });

  const count = Math.min(MAX_LATER_PARTS, Math.ceil((num(at(data.later, "issueCount")) ?? 0) / (PAGE / 2)));
  const bounds = Array.from({ length: count }, (_, i) => iso(ceil(span.endMs) + ((latest - ceil(span.endMs)) * i) / count));
  const who = `is:pr author:${login}`;
  const closed = `closed:>${iso(ceil(span.endMs))}`;
  const parts = bounds.map((b, i) => `${who} created:${i + 1 < count ? `${b}..${bounds[i + 1]}` : `>=${b}`} ${closed}`);
  const later = chunk(parts, LATER_PER_REQUEST).map((c, i) => ({ key: `later.${i}`, parts: c }));

  return { me, login, repos, commits: commits.slice(0, MAX_COMMIT_REQUESTS), branches: branches.slice(0, MAX_BRANCH_REQUESTS), pulls, later, cut };
}

/** Round two. `titles` (the sheet) adds one request for the titles of the fragment's commits. */
export function followUpQueries(results: CapabilityResults, span: Span, titles: boolean): CapabilityQuery[] {
  const p = planOf(results, span);
  if (!p) return [];
  const { near, reviewed, later, opened } = searches(p.login, span);
  const since = iso(span.startMs);
  const vars = <T>(prefix: string, xs: readonly T[], of: (x: T) => unknown) => Object.fromEntries(xs.map((x, i) => [`${prefix}${i}`, of(x)]));
  return [
    ...p.pulls.map((x) => post(x.key, PULLS_QUERY, { near, opened, reviewed, later, login: p.login, nearAfter: x.nearAfter, reviewedAfter: x.reviewedAfter })),
    ...p.commits.map((c) => post(c.key, commitsQuery(c.from.length), { me: p.me, tips: c.tips.map((t) => t.id), ...vars("t", c.from, iso) })),
    ...p.later.map((l) => post(l.key, laterQuery(l.parts.length), vars("q", l.parts, (q) => q))),
    ...p.branches.map((b) => post(b.key, branchesQuery(b.pages, b.commits), { me: p.me, t0: since, ...vars("r", b.pages, (x) => x.repoId), ...vars("c", b.pages, (x) => x.cursor) })),
    ...(titles ? [post(TITLES_KEY, TITLES_QUERY, { me: p.me, tips: p.commits.flatMap((c) => c.tips.map((t) => t.id)).slice(0, CELLS), since, until: iso(ceil(span.endMs)), near })] : []),
  ];
}


