/**
 * From GitHub's answers to what a fragment shows: your commits and pull
 * requests in it, by organization and repository. No I/O and no clock.
 *
 * A commit is in the fragment when its author date is: that is when the work
 * was first committed, and a rebase keeps it. Each counts once:
 * - by id, on however many branches it is;
 * - a rewritten copy (a rebase, an amend: same author date, later commit date)
 *   is not counted beside its original;
 * - the merge or squash commit GitHub makes for your pull request is left out
 *   when the pull request has commits of yours, which count when you wrote them.
 */
import { checkLinkUrl, type CapabilityResults, type LinkHostGrant, type WidgetState } from "@cadence-day/extensions-sdk";
import { reasonKey } from "./i18n.js";
import { START_KEY, TITLES_KEY, planOf, repoInfo, type RepoInfo, type Span } from "./plan.js";
import { answerOf, at, hasNext, list, nodes, num, rec, str, time, type Rec } from "./read.js";

/** Where a row may lead (`links.open`): github.com, and only a pull request's page. */
export const LINK_HOSTS: readonly LinkHostGrant[] = Object.freeze([Object.freeze({ host: "github.com", pathPrefix: "/" })]);
const PULL_URL = /^https:\/\/github\.com\/[^/]+\/[^/]+\/pull\/\d+$/;
export const pullUrl = (url: unknown): string | null => (typeof url === "string" && PULL_URL.test(url) ? checkLinkUrl(url, LINK_HOSTS) : null);

export type PullState = "merged" | "opened" | "reviewed";
export interface Pull {
  number: number;
  title: string | null;
  url: string | null;
  /** The latest thing that happened to it in the fragment, and when. */
  state: PullState;
  atMs: number;
}
export interface Commit {
  atMs: number;
  /** The first line of its message; null when it was not read. */
  title: string | null;
}
export interface Repo {
  owner: string;
  name: string;
  isPrivate: boolean;
  /** In time order. */
  commits: Commit[];
  /** Merged, then opened, then reviewed; each in time order. */
  pulls: Pull[];
}
export interface Work {
  /** Most activity first. */
  repos: Repo[];
  commits: number;
  opened: number;
  merged: number;
  reviewed: number;
  /** The count is a lower bound: a page or size limit was hit, or an answer is missing. */
  atLeast: { commits: boolean; opened: boolean; merged: boolean; reviewed: boolean };
  /** GitHub listed no private repository: Cadence may not have been given any. */
  publicOnly: boolean;
}

interface Raw { oid: string; atMs: number; committedMs: number; rewritten: boolean }
const commitOf = (v: unknown): Raw | null => {
  const [oid, atMs, committedMs] = [str(at(v, "oid")), time(at(v, "a")), time(at(v, "c"))];
  return oid && atMs !== null && committedMs !== null ? { oid, atMs, committedMs, rewritten: committedMs !== atMs } : null;
};
const commitsOf = (vs: readonly unknown[]): Raw[] => vs.map(commitOf).filter((c): c is Raw => c !== null);

/** The commits of one branch, or of one pull request. */
interface Source { repoId: string; isPull: boolean; commits: Raw[] }

/** One of each piece of work, with the repository it is shown under. */
function countOnce(sources: readonly Source[], repos: ReadonlyMap<string, RepoInfo>, skip: ReadonlySet<string>, inside: (ms: number) => boolean) {
  const rank = (s: Source) => (s.isPull ? 0 : repos.get(s.repoId)?.isFork ? 2 : 1);
  /** A commit in a fork and in the repository it came from is shown under the latter. */
  const home = new Map<string, { repoId: string; rank: number }>();
  const kept = sources.map((s) => ({ ...s, commits: s.commits.filter((c) => inside(c.atMs) && !skip.has(c.oid)) }));
  for (const s of kept) {
    for (const c of s.commits) {
      const h = home.get(c.oid);
      if (!h || rank(s) < h.rank) home.set(c.oid, { repoId: s.repoId, rank: rank(s) });
    }
  }
  const originals = new Map<string, Raw>();
  /** Copies by repository and author date; from one branch at a time, since copies of one commit are on different ones. */
  const copies = new Map<string, Map<string, Raw>>();
  for (const s of kept) {
    const here = new Map<string, Map<string, Raw>>();
    for (const c of s.commits) {
      if (!c.rewritten) originals.set(c.oid, c);
      else {
        const k = `${home.get(c.oid)!.repoId} ${c.atMs}`;
        here.set(k, (here.get(k) ?? new Map<string, Raw>()).set(c.oid, c));
      }
    }
    for (const [k, m] of here) if (m.size > (copies.get(k)?.size ?? 0)) copies.set(k, m);
  }
  for (const c of originals.values()) copies.delete(`${home.get(c.oid)!.repoId} ${c.atMs}`);
  return [...originals.values(), ...[...copies.values()].flatMap((m) => [...m.values()])].map((c) => ({ ...c, repoId: home.get(c.oid)!.repoId }));
}

const RANK: Record<PullState, number> = { merged: 0, opened: 1, reviewed: 2 };

/** Every pull request, merged first, then opened, then reviewed, each in time order. */
export const rankPulls = (w: Work): { pull: Pull; repo: Repo }[] =>
  w.repos.flatMap((repo) => repo.pulls.map((pull) => ({ pull, repo }))).sort((a, b) => RANK[a.pull.state] - RANK[b.pull.state] || a.pull.atMs - b.pull.atMs);

/** The state of the widget and of the sheet. */
export function workOf(results: CapabilityResults, span: Span): WidgetState<Work> {
  const empty = (key: Parameters<typeof reasonKey>[0]): WidgetState<never> => ({ status: "empty", reason: reasonKey(key) });
  const inside = (ms: number | null): ms is number => ms !== null && ms >= span.startMs && ms < span.endMs;
  const plan = planOf(results, span);
  if (!plan) return empty(answerOf(results, START_KEY).kind === "refused" ? "empty.noAccess" : "empty.unreachable");

  const least = { commits: plan.cut, opened: false, merged: false, reviewed: false };
  let unread = false;
  let refused = false;
  /** An answer round two was meant to bring; a gap makes `parts` lower bounds. */
  const read = (key: string, parts: (keyof typeof least)[]): Rec => {
    const a = answerOf(results, key);
    if (a.kind !== "data" || a.partial) for (const p of parts) least[p] = true;
    if (a.kind === "refused") refused = true;
    if (a.kind === "unread") unread = true;
    return a.kind === "data" ? a.data : {};
  };

  const repos = new Map(plan.repos);
  const sources: Source[] = [];
  /* ---------- branches ---------- */
  interface Slice { from: number; to: number; total: number | null; commits: Raw[] }
  interface Walked { repoId: string; isMain: boolean; slices: Slice[] }
  const walked: Walked[] = [];
  const walk = (repoId: string, isMain: boolean, tip: Rec, from: number[]) => {
    const slices = from.map((f, i) => ({ from: f, to: from[i + 1] ?? Infinity, total: num(at(tip[`h${i}`], "totalCount")), commits: commitsOf(nodes(tip[`h${i}`])) }));
    walked.push({ repoId, isMain, slices });
    sources.push({ repoId, isPull: false, commits: slices.flatMap((s) => s.commits) });
  };
  for (const r of plan.commits) {
    const tips = new Map(list(read(r.key, ["commits"]).tips).map((t) => [t.id, t]));
    for (const { id, repoId, isMain } of r.tips) {
      const tip = tips.get(id);
      if (tip) walk(repoId, isMain, tip, r.from);
      else least.commits = true;
    }
  }
  for (const r of plan.branches) {
    const data = read(r.key, ["commits"]);
    r.pages.forEach((page, i) => {
      const found = nodes(at(data[`b${i}`], "refs"));
      if (found.length < page.count) least.commits = true;
      for (const f of found) if (rec(f.target)) walk(page.repoId, false, f.target as Rec, [span.startMs]);
    });
  }
  const isFull = (s: Slice) => s.total === null || s.total > s.commits.length;
  /** Your commits on each default branch, when every page of it was read. */
  const mains = new Map(walked.filter((w) => w.isMain && !w.slices.some(isFull)).map((w) => [w.repoId, new Map(w.slices.flatMap((s) => s.commits).map((c) => [c.oid, c]))]));
  /**
   * Whether a full page may hide work. Pages are newest first, so when a
   * branch's page ends on a commit of the default branch, what follows is the
   * default branch's too, and is counted there. More hidden commits than the
   * default branch has left from there on means some are not.
   */
  const hidesWork = (w: Walked, s: Slice): boolean => {
    const main = mains.get(w.repoId);
    const last = s.commits.at(-1);
    if (s.total === null || !main || !last || !main.has(last.oid)) return true;
    const page = new Set(s.commits.map((c) => c.oid));
    const left = [...main.values()].filter((c) => c.committedMs >= s.from && c.committedMs <= Math.min(s.to, last.committedMs) && !page.has(c.oid)).length;
    return s.total - s.commits.length > left;
  };
  if (walked.some((w) => w.slices.some((s) => isFull(s) && hidesWork(w, s)))) least.commits = true;

  /* ---------- pull requests ---------- */
  const mergeCommits = new Set<string>();
  const pullCommits = (p: Rec) => {
    const info = repoInfo(p.repository);
    if (!info) return;
    if (!repos.has(info.id)) repos.set(info.id, info);
    const all = nodes(p.commits).map((n) => n.commit);
    // Oldest first: what a full page leaves out only matters when it could still be in the fragment.
    const last = commitsOf(all).at(-1);
    if (!rec(p.commits) || (hasNext(p.commits) && (!last || last.atMs < span.endMs))) least.commits = true;
    const mine = commitsOf(all.filter((c) => at(c, "author", "user", "login") === plan.login));
    sources.push({ repoId: info.id, isPull: true, commits: mine });
    const merge = str(at(p.mergeCommit, "oid"));
    if (merge && mine.length) mergeCommits.add(merge);
  };
  /** Every node of a search, once; fewer than GitHub counted means a page is missing. */
  const collect = (found: readonly unknown[], expected: number, parts: (keyof typeof least)[]): Rec[] => {
    const byId = new Map(found.flatMap(nodes).filter((p) => str(p.id)).map((p) => [p.id, p]));
    if (byId.size < expected) for (const p of parts) least[p] = true;
    return [...byId.values()];
  };
  const pages = plan.pulls.map((p) => read(p.key, ["commits", "opened", "merged", "reviewed"]));
  const expected = (key: string) => num(at(pages[0]![key], "issueCount")) ?? (pages[0]![key] === undefined ? 0 : Infinity);
  const near = collect(pages.map((p) => p.near), expected("near"), ["commits", "merged"]);
  const opened = collect(pages.map((p) => p.opened), expected("opened"), ["opened"]);
  const reviewed = collect(pages.map((p) => p.reviewed), expected("reviewed"), ["reviewed"]);
  const laterParts = plan.later.flatMap((l) => {
    const data = read(l.key, ["commits"]);
    return l.parts.map((_, i) => data[`q${i}`]);
  });
  for (const p of [...near, ...collect(laterParts, expected("later"), ["commits"])]) pullCommits(p);

  const pulls = new Map<string, Pull & { repo: RepoInfo }>();
  const counts = { opened: 0, merged: 0, reviewed: 0 };
  const happened = (p: Rec, state: PullState, atMs: number | null) => {
    const [repo, id, number] = [repoInfo(p.repository), str(p.id), num(p.number)];
    if (!repo || !id || number === null || !inside(atMs)) return;
    counts[state]++;
    const known = pulls.get(id);
    if (!known || RANK[state] < RANK[known.state]) pulls.set(id, { number, title: str(p.title)?.trim() || null, url: pullUrl(p.url), state, atMs, repo });
  };
  for (const p of near) happened(p, "merged", time(p.mergedAt));
  for (const p of opened) happened(p, "opened", time(p.createdAt));
  for (const p of reviewed) {
    const times = nodes(p.reviews).map((r) => time(r.submittedAt));
    if (hasNext(p.reviews) && !times.some(inside) && (times.at(-1) ?? 0) < span.endMs) least.reviewed = true;
    happened(p, "reviewed", times.filter(inside).at(-1) ?? null);
  }

  /* ---------- together ---------- */
  const titles = titlesOf(results);
  const out = new Map<string, Repo>();
  const repoOf = (r: RepoInfo): Repo => {
    const known = out.get(r.id);
    if (known) return known;
    const fresh: Repo = { owner: r.owner, name: r.name, isPrivate: r.isPrivate, commits: [], pulls: [] };
    out.set(r.id, fresh);
    return fresh;
  };
  const counted = countOnce(sources, repos, mergeCommits, inside);
  for (const c of counted.sort((a, b) => a.atMs - b.atMs)) repoOf(repos.get(c.repoId)!).commits.push({ atMs: c.atMs, title: titles.get(c.oid) ?? null });
  for (const { repo, ...pull } of [...pulls.values()].sort((a, b) => RANK[a.state] - RANK[b.state] || a.atMs - b.atMs)) repoOf(repo).pulls.push(pull);

  const publicOnly = ![...plan.repos.values()].some((r) => r.isPrivate);
  if (out.size === 0) {
    if (refused) return empty("empty.noAccess");
    if (unread) return empty("empty.unreachable");
    if (Object.values(least).some(Boolean)) return empty("empty.notAll");
    return empty(plan.repos.size === 0 ? "empty.noAccess" : publicOnly ? "empty.publicOnly" : "empty.none");
  }
  const size = (r: Repo) => r.commits.length + r.pulls.length;
  return {
    status: "ready",
    data: {
      repos: [...out.values()].sort((a, b) => size(b) - size(a) || `${a.owner}/${a.name}`.localeCompare(`${b.owner}/${b.name}`)),
      commits: counted.length, ...counts, atLeast: least, publicOnly,
    },
  };
}

function titlesOf(results: CapabilityResults): Map<string, string> {
  const a = answerOf(results, TITLES_KEY);
  if (a.kind !== "data") return new Map();
  const found = [...list(a.data.tips).flatMap((t) => nodes(t.history)), ...nodes(a.data.near).flatMap((p) => nodes(p.commits).map((n) => n.commit))];
  return new Map(found.flatMap((c) => {
    const [oid, title] = [str(at(c, "oid")), str(at(c, "messageHeadline"))?.trim()];
    return oid && title ? [[oid, title] as const] : [];
  }));
}
