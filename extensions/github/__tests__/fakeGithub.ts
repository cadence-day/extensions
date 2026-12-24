/**
 * A fake GitHub: repositories, branches, commits and pull requests, answering
 * the extension's own documents the way GitHub's docs say. `history` filters
 * by commit date and author id, searches are inclusive, pages hold at most
 * 100. Every name and number is made up.
 */
import type { FakeProviderReply, FakeProviderRequest } from "@cadence-day/extensions-testing";
import { run, type Args, type Obj } from "./graphql";

export const MIN = 60_000;
export const DAY = 86_400_000;
export const START = Date.UTC(2026, 2, 10, 9);
export const END = START + 60 * MIN;
export const at = (min: number) => START + min * MIN;
const iso = (ms: number) => `${new Date(ms).toISOString().slice(0, 19)}Z`;

export interface C { oid: string; by: string; a: number; c: number; title: string }
export interface Branch { commits: C[] }
export interface R { id: string; owner: string; name: string; isPrivate: boolean; isFork: boolean; pushedAt: number; branches: Branch[] }
export interface P {
  id: string; number: number; title: string; url: string; repo: R; by: string; created: number; updated: number; merged: number | null; closed: number | null;
  head: string; commits: C[]; mergeOid: string | null; reviews: { by: string; at: number }[];
}

let next = 0;
/** 40 hex digits, as a commit id is. */
const oid = () => (++next).toString(16).padStart(40, "0");
/** A commit written `min` minutes into the fragment; `c`: when it was committed, if later (a rebase). */
export const commit = (min: number, o: Partial<C> = {}): C => ({ oid: oid(), by: "octo", a: at(min), c: at(min), title: `Work ${min}`, ...o });
/** The same work rewritten by a rebase: a new id, a later commit date, the same author date. */
export const rebased = (x: C, c: number, o: Partial<C> = {}): C => ({ ...x, oid: oid(), c, ...o });
/** Branches are lists of commits, newest first; the first is the default branch. */
export const repo = (path: string, branches: C[][], o: Partial<R> = {}): R => {
  const [owner, name] = path.split("/") as [string, string];
  return { id: `R_${++next}`, owner, name, isPrivate: false, isFork: false, pushedAt: at(90), branches: branches.map((commits) => ({ commits })), ...o };
};
export const pull = (r: R, number: number, o: Partial<P> = {}): P => {
  const p: P = {
    id: `PR_${++next}`, number, title: `Change ${number}`, url: `https://github.com/${r.owner}/${r.name}/pull/${number}`, repo: r, by: "octo", created: at(-600),
    updated: at(30), merged: null, closed: null, head: "", commits: [], mergeOid: null, reviews: [], ...o,
  };
  return { ...p, closed: p.closed ?? p.merged, head: p.head || (p.commits.at(-1)?.oid ?? "") };
};

export interface World { repos: R[]; pulls: P[]; login?: string; id?: string }

const page = (typename: string, all: unknown[], { first, last, after, before }: Args, extra: object = {}): Obj => {
  const size = (first ?? last) as number;
  if (typeof size !== "number" || size < 1 || size > 100) throw new Error("a page holds 1 to 100");
  const from = first !== undefined ? (after ? Number(after) + 1 : 0) : Math.max(0, (before ? Number(before) : all.length) - size);
  const to = first !== undefined ? Math.min(all.length, from + size) : before ? Number(before) : all.length;
  return {
    __typename: typename, totalCount: all.length, issueCount: all.length, nodes: all.slice(from, to),
    pageInfo: { __typename: "PageInfo", hasNextPage: to < all.length, endCursor: to > from ? String(to - 1) : null, startCursor: to > from ? String(from) : null }, ...extra,
  };
};

export function root(w: World): Obj {
  const login = w.login ?? "octo";
  const me = w.id ?? "U_octo";
  const user = (l: string): Obj => ({ __typename: "User", login: l });
  const repos = new Map<string, Obj>();
  const tips = new Map<string, Obj>();
  const commitObj = (c: C, ancestry: C[]): Obj => {
    const o: Obj = {
      __typename: "Commit", id: `C_${c.oid.padStart(66, "0")}`, oid: c.oid, authoredDate: iso(c.a), committedDate: iso(c.c), messageHeadline: c.title,
      author: { __typename: "GitActor", user: c.by ? user(c.by) : null },
      history: (args: Args) => {
        const { since, until, author } = args as { since?: string; until?: string; author?: { id: string } };
        const hit = ancestry.filter((x) => (!since || x.c >= Date.parse(since)) && (!until || x.c <= Date.parse(until)) && (!author || (author.id === me && x.by === login)));
        return page("CommitHistoryConnection", hit.map((x) => commitObj(x, [])), args);
      },
    };
    return o;
  };
  for (const r of w.repos) {
    const refs = r.branches.filter((b) => b.commits.length).map((b) => {
      const tip = commitObj(b.commits[0]!, b.commits);
      tips.set(tip.id as string, tip);
      return { __typename: "Ref", target: tip };
    });
    repos.set(r.id, {
      __typename: "Repository", id: r.id, name: r.name, isPrivate: r.isPrivate, isFork: r.isFork, owner: user(r.owner), pushedAt: iso(r.pushedAt),
      defaultBranchRef: refs[0] ?? null, refs: (a: Args) => page("RefConnection", refs, a),
    });
  }
  for (const { repo: r } of w.pulls) {
    if (!repos.has(r.id)) repos.set(r.id, { __typename: "Repository", id: r.id, name: r.name, isPrivate: r.isPrivate, isFork: r.isFork, owner: user(r.owner) });
  }
  const pulls = w.pulls.map((p): Obj => ({
    __typename: "PullRequest", id: p.id, number: p.number, title: p.title, url: p.url, createdAt: iso(p.created), mergedAt: p.merged === null ? null : iso(p.merged),
    headRefOid: p.head, repository: repos.get(p.repo.id)!, mergeCommit: p.mergeOid ? { __typename: "Commit", oid: p.mergeOid } : null,
    commits: (a: Args) => page("PullRequestCommitConnection", p.commits.map((c) => ({ __typename: "PullRequestCommit", commit: commitObj(c, []) })), a),
    reviews: (a: Args) => page("PullRequestReviewConnection", p.reviews.filter((r) => r.by === a.author).map((r) => ({ __typename: "PullRequestReview", submittedAt: iso(r.at) })), a),
  }));
  const search = (a: Args): Obj => {
    const terms = (a.query as string).split(" ").map((t) => [t.slice(0, t.indexOf(":")), t.slice(t.indexOf(":") + 1)] as const);
    const who = (v: string) => (v === "@me" ? login : v);
    const inRange = (v: string, ms: number | null) => {
      if (ms === null) return false;
      const [from, to] = v.split("..");
      if (to) return ms >= Date.parse(from!) && ms <= Date.parse(to);
      const [, op, d] = /^([<>]=?)(.+)$/.exec(v)!;
      const x = Date.parse(d!);
      return op === ">" ? ms > x : op === ">=" ? ms >= x : op === "<" ? ms < x : ms <= x;
    };
    const keep = (p: P) => terms.every(([k, v]) => {
      switch (k) {
        case "is": return v === "pr" || (v === "merged" && p.merged !== null);
        case "author": return p.by === who(v);
        case "-author": return p.by !== who(v);
        case "reviewed-by": return p.reviews.some((r) => r.by === who(v));
        case "created": return inRange(v, p.created);
        case "updated": return inRange(v, p.updated);
        case "merged": return inRange(v, p.merged);
        case "closed": return inRange(v, p.closed);
        default: throw new Error(`no search term ${k}`);
      }
    });
    return page("SearchResultItemConnection", pulls.filter((_, i) => keep(w.pulls[i]!)), a);
  };
  const node = (id: string) => repos.get(id) ?? tips.get(id) ?? null;
  return {
    __typename: "Query", search, node: (a: Args) => node(a.id as string),
    nodes: (a: Args) => { const ids = a.ids as string[]; if (ids.length > 100) throw new Error("at most 100 ids"); return ids.map(node); },
    viewer: {
      __typename: "User", id: me, login,
      repositories: (a: Args) => page("RepositoryConnection", [...w.repos].sort((x, y) => y.pushedAt - x.pushedAt).map((r) => repos.get(r.id)), a),
    },
  };
}

export interface Sent { query: string; variables: Args }
export const sent = (r: Pick<FakeProviderRequest, "body">): Sent => JSON.parse(r.body!) as Sent;
/** "Start", "Commits", "Branches", "Pulls", "Later" or "Titles". */
export const nameOf = (r: Pick<FakeProviderRequest, "body">): string => /^query (\w+)/.exec(sent(r).query)![1]!;
export const reply = (w: World, r: Pick<FakeProviderRequest, "body">): FakeProviderReply => {
  const { query, variables } = sent(r);
  return { status: 200, json: { data: run(query, variables, root(w)) } };
};
