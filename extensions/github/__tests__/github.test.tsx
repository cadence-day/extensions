import { describe, expect, it } from "vitest";
import { act, create, type ReactTestRendererJSON } from "react-test-renderer";
import type { ReactElement } from "react";
import { FETCH_LIMITS, checkFetchRequest, isGraphqlQueryOnly, type FetchScope } from "@cadence-day/extensions-sdk";
import { createFakeHost, githubReplies, type FakeHostOptions, type FakeProviderReply } from "@cadence-day/extensions-testing";
import github from "../src/index";
import { MAX_BRANCH_REQUESTS, MAX_COMMIT_REQUESTS, MAX_LATER_PARTS } from "../src/plan";
import { START_QUERY, PULLS_QUERY, TITLES_QUERY, branchesQuery, commitsQuery, laterQuery } from "../src/queries";
import type { Work } from "../src/work";
import { DAY, END, START, at, commit, nameOf, pull, rebased, repo, reply, sent, type C, type World } from "./fakeGithub";
import { fieldsOf } from "./graphql";

const ctx = { timesliceId: "t1", startMs: START, endMs: END, isCurrent: false, activityColor: null };
const NOW = START + 40 * DAY;
const scope = github.manifest.capabilities.find((c) => c.id === "network.fetch")!.scope as FetchScope;

/** The extension on a fake GitHub; `override` answers a named query instead. */
const host = (w: Partial<World>, o: FakeHostOptions = {}, override: (name: string) => FakeProviderReply | undefined = () => undefined) =>
  createFakeHost(github, { now: NOW, ...o, provider: { ...o.provider, respond: (r) => override(nameOf(r)) ?? reply({ repos: [], pulls: [], ...w }, r) } });
type H = ReturnType<typeof host>;
const names = (h: H) => h.provider.requests.map(nameOf);
const stateOf = (h: H) => (h.renderWidget("work", { ctx })!.props as { state: { status: string; reason?: string; data: Work } }).state;
const work = (h: H): Work => {
  const s = stateOf(h);
  expect(s).toMatchObject({ status: "ready" });
  return s.data;
};
const NEVER = { commits: false, opened: false, merged: false, reviewed: false };

type TNode = ReactTestRendererJSON;
const render = async (el: ReactElement | null): Promise<TNode> => {
  let r!: ReturnType<typeof create>;
  await act(async () => { r = create(el!); });
  return r.toJSON() as TNode;
};
const all = (n: TNode, type: string): TNode[] => [...(n.type === type ? [n] : []), ...(n.children ?? []).flatMap((c) => (typeof c === "string" ? [] : all(c, type)))];
const textOf = (n: TNode): string => (n.children ?? []).filter((c): c is string => typeof c === "string").join("");
const texts = (n: TNode) => all(n, "sdk-Text").map(textOf);
const rows = (n: TNode) => all(n, "sdk-Row").map((r) => [r.props.title, r.props.detail].filter(Boolean).join(" | "));
const cards = (n: TNode) => all(n, "sdk-Card").slice(1).map((c) => c.props as { accessibilityLabel: string; onPress?: { action: string; params: { url: string } } });
const widget = (h: H) => render(h.renderWidget("work", { ctx }));
const sheet = async (h: H, o: object = {}) => { const d = h.openDetail({ context: ctx, ...o }); return { d, tree: await render(d.element()) }; };
const reason = (n: TNode) => (n.type === "sdk-Empty" ? (n.props as { reasonKey: string }).reasonKey : n.type);

describe("counting commits: every one, once", () => {
  it("counts your commits in the fragment by author date, on any branch, and nobody else's", () => {
    const [before, first, last, after] = [commit(-1), commit(0), commit(59), commit(60)];
    const app = repo("acme/app", [[after, last, commit(30, { by: "hubot" }), commit(31, { by: "" }), first, before], [commit(20), first, before]], { isPrivate: true });
    const h = host({ repos: [app, repo("acme/old", [[commit(-2 * 1440)]], { pushedAt: at(-1440) })] });
    const w = work(h);
    expect(w.commits).toBe(3);
    expect(w.repos).toMatchObject([{ owner: "acme", name: "app", commits: [{ atMs: at(0) }, { atMs: at(20) }, { atMs: at(59) }] }]);
    expect(w.atLeast).toEqual(NEVER);
    expect(names(h)).toEqual(["Start", "Pulls", "Commits"]);
  });

  it("a squash: the pull request's commits count, the commit GitHub made does not, also after the branch is gone", () => {
    const [a, b] = [commit(5), commit(25)];
    const squash = commit(40, { title: "Change 7 (#7)" });
    const app = repo("acme/app", [[squash, commit(-100)]]);
    const p = pull(app, 7, { commits: [a, b], merged: at(40), mergeOid: squash.oid });
    expect(work(host({ repos: [app], pulls: [p] }))).toMatchObject({ commits: 2, merged: 1, atLeast: NEVER });
    // Opened and squashed days later: the work still counts when it was written.
    const later = commit(5 * 1440, { title: "Change 8 (#8)" });
    const lib = repo("acme/lib", [[later]], { pushedAt: later.c });
    const late = pull(lib, 8, { commits: [a, b], created: at(4 * 1440), merged: later.a, mergeOid: later.oid });
    const h = host({ repos: [lib], pulls: [late] });
    expect(work(h)).toMatchObject({ commits: 2, merged: 0, opened: 0, atLeast: NEVER });
    expect(names(h)).toContain("Later");
  });

  it("a merge commit you made for someone else's pull request is your commit", () => {
    const merge = commit(12, { title: "Merge pull request #9" });
    const app = repo("acme/app", [[merge]]);
    expect(work(host({ repos: [app], pulls: [pull(app, 9, { by: "hubot", commits: [commit(3, { by: "hubot" })], merged: at(12), mergeOid: merge.oid })] })).commits).toBe(1);
  });

  it("a rebase, days later: the copies and the originals are the same work", () => {
    const originals = [commit(10), commit(15)];
    const copies = originals.map((x) => rebased(x, at(3 * 1440)));
    const app = repo("acme/app", [[...copies].reverse()], { pushedAt: at(3 * 1440) });
    // Only the copies are left, committed long after the fragment.
    expect(work(host({ repos: [app] })).commits).toBe(2);
    // The originals are still on an old branch.
    app.branches.push({ commits: [...originals].reverse() });
    expect(work(host({ repos: [app] })).commits).toBe(2);
    // Merged with "rebase and merge": the pull request has the originals.
    const p = pull(app, 3, { commits: originals, merged: at(3 * 1440), mergeOid: copies.at(-1)!.oid });
    expect(work(host({ repos: [app], pulls: [p] })).commits).toBe(2);
  });

  it("two rewritten commits with one author date on one branch are two", () => {
    const [a, b] = [rebased(commit(10), at(20)), rebased(commit(10), at(20))];
    expect(work(host({ repos: [repo("acme/app", [[b, a], [a]])] })).commits).toBe(2);
  });

  it("a commit in a fork and in the repository it came from is shown once, under the latter", () => {
    const c = commit(10);
    const w = work(host({ repos: [repo("octo/app", [[c]], { isFork: true, pushedAt: at(95) }), repo("acme/app", [[c]])] }));
    expect(w.commits).toBe(1);
    expect(w.repos.map((r) => `${r.owner}/${r.name}`)).toEqual(["acme/app"]);
  });

  it("does not walk a branch that ended before the fragment, nor the head of a pull request it reads anyway", () => {
    const [mine, main] = [commit(10), commit(50)];
    const app = repo("acme/app", [[main], [mine], [commit(-500)]]);
    const h = host({ repos: [app], pulls: [pull(app, 1, { commits: [mine], merged: at(45) })] });
    expect(work(h).commits).toBe(2);
    expect(sent(h.provider.requests.find((r) => nameOf(r) === "Commits")!).variables.tips).toHaveLength(1);
  });

  it("stays exact in a busy repository: 300 live branches, 30 repositories more, 900 commits since", () => {
    const main = Array.from({ length: 900 }, (_, i) => commit(5 + (900 - i) * 12, { by: i % 3 ? "hubot" : "octo" }));
    const inside = [commit(3), commit(4)];
    const branches = Array.from({ length: 300 }, (_, i) => [commit(6 + (i % 50)), ...inside]);
    const busy = repo("acme/app", [[...main, ...inside], ...branches], { pushedAt: main[0]!.c });
    const small = Array.from({ length: 45 }, (_, i) => repo(`acme/s${i}`, [[commit(i)]]));
    const h = host({ repos: [busy, ...small] });
    const w = work(h);
    const expected = new Set([...main, ...inside, ...branches.flat()].filter((c) => c.by === "octo" && c.a < END).map((c) => c.oid)).size + 45;
    expect(w.commits).toBe(expected);
    expect(w.atLeast).toEqual(NEVER);
    expect(h.provider.requests.length).toBeLessThanOrEqual(20);
  });
});

describe("a very active account: 200 branches, 35 commits of its own a day on the default branch, 50 squashed pull requests a day", () => {
  /** Pushed until `days` after the fragment. */
  const world = (days: number) => {
    const end = days * 1440;
    const main = Array.from({ length: Math.ceil(days * 70) }, (_, i) => commit(end - i * (1440 / 70), { by: i % 2 ? "hubot" : "octo" })).filter((c) => c.a > START);
    const app = repo("acme/app", [main], { isPrivate: true, pushedAt: at(end) });
    const mine = [commit(5), commit(15)];
    // Branches with no pull request: 200, most of them old, each from a point of the default branch.
    for (let i = 0; i < 200; i++) {
      const age = Math.floor(i ** 2 / 25) * 60;
      const from = main.findIndex((c) => c.a <= at(end - age));
      app.branches.push({ commits: [commit(end - age, { a: at(end - age) }), ...(i === 3 ? mine : []), ...(from < 0 ? [] : main.slice(from))].sort((a, b) => b.c - a.c) });
    }
    const pulls = Array.from({ length: Math.min(900, days * 50) }, (_, i) => {
      const created = -60 + i * (1440 / 50);
      const c = [commit(created - 5), commit(created - 3)];
      return pull(app, i + 1, { created: at(created), merged: at(created + 50), commits: c, mergeOid: main[i % main.length]!.oid });
    });
    const skip = new Set(pulls.map((p) => p.mergeOid));
    const own = [...app.branches.flatMap((b) => b.commits), ...pulls.flatMap((p) => p.commits)].filter((c) => c.by === "octo" && c.a >= START && c.a < END && !skip.has(c.oid));
    return { w: { repos: [app], pulls }, expected: new Set(own.map((c) => c.oid)).size };
  };
  it.each([[1, 12], [7, 18], [30, 30]])("%i days later the count is exact, in at most %i requests", (days, most) => {
    const { w, expected } = world(days);
    const h = host(w);
    expect(work(h)).toMatchObject({ commits: expected, atLeast: NEVER });
    expect(h.provider.requests.length).toBeLessThanOrEqual(most);
  });
});

describe("At least, only when a limit was really hit", () => {
  it("a page of 100 commits that has more", () => {
    const many = Array.from({ length: 130 }, (_, i) => commit(59 - i * 0.4)); // one branch, all in the hour
    const app = repo("acme/app", [many]);
    const w = work(host({ repos: [app] }));
    // They are all in the fragment, which is one slice: its page is full.
    expect(w.commits).toBe(100);
    expect(w.atLeast).toEqual({ ...NEVER, commits: true });
  });

  it("a branch whose full page hides rebased work, not one whose hidden commits are the default branch's", () => {
    const main = Array.from({ length: 150 }, (_, i) => commit(3000 - i * 10)); // all after the fragment
    // Enough branches that the last one is read in two slices, not in the default branch's thin ones.
    const app = repo("acme/app", [main, ...Array.from({ length: 20 }, () => [commit(3010, { by: "hubot" }), ...main])], { pushedAt: at(3010) });
    const shown = repo("acme/lib", [[commit(1)]]);
    expect(work(host({ repos: [app, shown] }))).toMatchObject({ commits: 1, atLeast: NEVER });
    // Written in the fragment, rebased a day later, under more than a page of newer commits.
    app.branches.at(-1)!.commits.push(rebased(commit(30), at(1440)));
    expect(work(host({ repos: [app, shown] }))).toMatchObject({ commits: 1, atLeast: { ...NEVER, commits: true } });
  });

  it("a pull request with more commits than a page, only when the rest could be in the fragment", () => {
    const app = repo("acme/app", [[commit(-3000)]]);
    const p = (from: number) => pull(app, 2, { commits: Array.from({ length: 60 }, (_, i) => commit(from + i * 0.5)), merged: at(200) });
    expect(work(host({ repos: [app], pulls: [p(0)] }))).toMatchObject({ commits: 50, atLeast: { commits: true } });
    expect(work(host({ repos: [app], pulls: [p(36)] }))).toMatchObject({ commits: 48, atLeast: { commits: false } });
  });

  it("more pull requests than two pages", () => {
    const app = repo("acme/app", []);
    const merged = (n: number) => Array.from({ length: n }, (_, i) => pull(app, i + 1, { merged: at(20) }));
    expect(work(host({ repos: [app], pulls: merged(80) }))).toMatchObject({ merged: 80, atLeast: NEVER });
    expect(work(host({ repos: [app], pulls: merged(81) }))).toMatchObject({ merged: 80, atLeast: { ...NEVER, merged: true, commits: true } });
  });

  it("more branches than it asks for", () => {
    const app = repo("acme/app", Array.from({ length: 401 }, () => [commit(5)]));
    expect(work(host({ repos: [app] }))).toMatchObject({ commits: 400, atLeast: { commits: true } });
    app.branches.pop();
    expect(work(host({ repos: [app] }))).toMatchObject({ commits: 400, atLeast: { commits: false } });
  });

  it("more than 100 repositories pushed to since", () => {
    const repos = Array.from({ length: 101 }, (_, i) => repo(`acme/r${i}`, [[commit(5)]]));
    const w = work(host({ repos }));
    expect(w).toMatchObject({ commits: 100, atLeast: { commits: true } });
    // The 100th was pushed to before the fragment, so the rest were too.
    for (const r of repos.slice(0, 2)) r.pushedAt = at(-10);
    expect(work(host({ repos }))).toMatchObject({ commits: 99, atLeast: NEVER });
  });

  it("an answer that is missing: said, and never a zero", async () => {
    const app = repo("acme/app", [[commit(5)]]);
    const world = { repos: [app], pulls: [pull(app, 4, { merged: at(9) })] };
    const noPulls = host(world, {}, (n) => (n === "Pulls" ? "timeout" : undefined));
    const tree = await widget(noPulls);
    expect(texts(tree).slice(0, 2)).toEqual(["At least 1 commit", "Some of your work could not be read"]);
    const noCommits = host(world, {}, (n) => (n === "Commits" ? "timeout" : undefined));
    expect(work(noCommits)).toMatchObject({ commits: 0, merged: 1, atLeast: { ...NEVER, commits: true } });
    expect(texts(await widget(noCommits)).slice(0, 2)).toEqual(["1 merged", "Some of your work could not be read"]);
  });
});

describe("the requests", () => {
  const FORBIDDEN = /blob|tree|file|diff|patch|entries|text|body|content|additions|deletions|binary/i;
  const queries = [
    START_QUERY, PULLS_QUERY, TITLES_QUERY, commitsQuery(1), commitsQuery(48), laterQuery(1), laterQuery(2),
    branchesQuery([{ repoId: "R", count: 60, cursor: "1", back: false }, { repoId: "R", count: 40, cursor: null, back: true }], 45),
  ];
  it("name no blob, tree, file, diff or patch field, and nothing else that holds code", () => {
    const fields = new Set(queries.flatMap((q) => [...fieldsOf(q)]));
    expect([...fields].filter((f) => FORBIDDEN.test(f))).toEqual([]);
    expect([...fields].sort()).toEqual([
      "author", "authoredDate", "commit", "commits", "committedDate", "createdAt", "defaultBranchRef", "endCursor", "hasNextPage", "headRefOid", "history", "id", "isFork",
      "isPrivate", "issueCount", "login", "mergeCommit", "mergedAt", "messageHeadline", "name", "node", "nodes", "number", "oid", "owner", "pageInfo", "pushedAt", "refs",
      "repositories", "repository", "reviews", "search", "startCursor", "submittedAt", "target", "title", "totalCount", "url", "user", "viewer",
    ]);
  });
  it("are reads only, each accepted by the engine's rules", () => {
    for (const q of queries) expect(isGraphqlQueryOnly(q)).toBe(true);
    const params = { host: "api.github.com", path: "/graphql", method: "POST" };
    for (const q of queries) expect(checkFetchRequest(scope, { ...params, body: { query: q, variables: {} } })).toBeTruthy();
    expect(checkFetchRequest(scope, { ...params, body: { query: "mutation { x }" } })).toBeNull();
  });
  it("ask for the viewer by id and for the fragment's own times, and send nothing personal but the login GitHub gave", () => {
    const app = repo("acme/app", [[commit(5)]]);
    const h = host({ repos: [app] });
    work(h);
    const [start, pulls, commits] = h.provider.requests.map(sent);
    expect(start!.variables).toMatchObject({
      since: "2026-03-10T09:00:00Z", near: "is:pr author:@me created:<=2026-03-10T10:00:00Z closed:>=2026-03-10T09:00:00Z",
      later: "is:pr author:@me created:>2026-03-10T10:00:00Z closed:>2026-03-10T10:00:00Z", m0: "is:pr is:merged author:@me merged:2026-03-10T09:00:00Z..2026-03-11T09:00:00Z",
    });
    expect(pulls!.variables).toMatchObject({
      login: "octo", opened: "is:pr author:octo created:2026-03-10T09:00:00Z..2026-03-10T10:00:00Z",
      reviewed: "is:pr reviewed-by:octo -author:octo created:<=2026-03-10T10:00:00Z updated:>=2026-03-10T09:00:00Z",
    });
    expect(commits!.variables).toMatchObject({ me: "U_octo", t0: "2026-03-10T09:00:00Z" });
    for (const r of h.provider.requests) expect(r).toMatchObject({ method: "POST", url: "https://api.github.com/graphql" });
  });
  it("a login that is not one is never put in a search", () => {
    expect(stateOf(host({ login: "octo is:open" }))).toEqual({ status: "empty", reason: "ext.github.empty.unreachable" });
  });

  it("stay inside every limit at their largest: 8,192 characters out, 512 KB back, 30 requests", () => {
    // A month of a very busy account: long names, every page full.
    const long = "x".repeat(39);
    const all = (n: number, from: number, step: number): C[] => Array.from({ length: n }, (_, i) => commit(from + (n - i) * step, { by: long }));
    const span = 30 * 1440;
    const busy = Array.from({ length: 8 }, (_, r) => repo(`${long}/${"r".repeat(90)}${r}`, [all(1500, 0, span / 1500), ...Array.from({ length: 400 }, (_x, b) => [commit(b, { by: long })])], { pushedAt: at(span) }));
    const quiet = Array.from({ length: 92 }, (_, r) => repo(`${long}/${"q".repeat(90)}${r}`, [[commit(r % 60, { by: long })]], { pushedAt: at(span - r) }));
    const cs = () => Array.from({ length: 50 }, (_, i) => commit(i, { by: long }));
    const pulls = [
      ...Array.from({ length: 80 }, (_, i) => pull(busy[i % 8]!, 10_000 + i, { by: long, title: "t".repeat(250), commits: cs(), merged: at(30) })),
      ...Array.from({ length: 80 }, (_, i) => pull(busy[i % 8]!, 20_000 + i, { by: "hubot", title: "t".repeat(250), reviews: Array.from({ length: 30 }, (_x, j) => ({ by: long, at: at(j) })) })),
      ...Array.from({ length: 900 }, (_, i) => pull(busy[i % 8]!, 30_000 + i, { by: long, created: at(61 + i * 47), closed: at(span), commits: cs().slice(0, 20) })),
    ];
    const w: World = { repos: [...busy, ...quiet], pulls, login: long, id: "U_kgDOAAAAAA" };
    const sizes: [string, number, number][] = [];
    const h = createFakeHost(github, { now: NOW, provider: { respond: (r) => {
      const a = reply(w, r) as { status: number; json: unknown };
      sizes.push([nameOf(r), r.body!.length, JSON.stringify(a.json).length]);
      return a;
    } } });
    h.openDetail({ context: ctx });
    expect(h.issues).toEqual([]);
    expect(Math.max(...sizes.map((s) => s[1]))).toBeLessThanOrEqual(8192);
    expect(sizes.filter((s) => s[2] > FETCH_LIMITS.maxResponseKb * 1024)).toEqual([]);
    expect(sizes.length).toBeLessThanOrEqual(1 + 2 + MAX_COMMIT_REQUESTS + MAX_LATER_PARTS / 2 + MAX_BRANCH_REQUESTS + 1);
    expect(sizes.length).toBeLessThanOrEqual(30);
  }, 60_000);
});

describe("pull requests", () => {
  const app = repo("acme/app", [], { isPrivate: true });
  const two = [
    pull(app, 412, { title: "Fix sync on reconnect", created: at(2), merged: at(48) }),
    pull(app, 415, { title: "Add retry", by: "hubot", reviews: [{ by: "octo", at: at(-90) }, { by: "octo", at: at(55) }] }),
  ];
  it("counts opened, merged and reviewed; one row each, in its latest state, merged first", () => {
    const w = work(host({ repos: [app], pulls: [pull(app, 420, { created: at(50) }), ...two, pull(app, 9, { created: at(-5), reviews: [] }), pull(app, 8, { by: "hubot", reviews: [{ by: "octo", at: at(-9) }] })] }));
    expect(w).toMatchObject({ opened: 2, merged: 1, reviewed: 1, atLeast: NEVER });
    expect(w.repos[0]!.pulls.map((p) => [p.number, p.state, p.atMs])).toEqual([[412, "merged", at(48)], [420, "opened", at(50)], [415, "reviewed", at(55)]]);
  });

  it("a row opens its own page on GitHub, and that tap does not also open the sheet", async () => {
    const h = host({ repos: [app], pulls: two });
    const tree = await widget(h);
    expect(tree.props).toMatchObject({ onPress: { action: "openDetail" }, accessibilityLabel: "GitHub, 1 merged · 1 opened · 1 reviewed. Opens the details" });
    expect(cards(tree).map((c) => [c.accessibilityLabel, c.onPress])).toEqual([
      ["Pull request 412, Fix sync on reconnect, merged, opens GitHub", { action: "openLink", params: { url: "https://github.com/acme/app/pull/412" } }],
      ["Pull request 415, Add retry, reviewed, opens GitHub", { action: "openLink", params: { url: "https://github.com/acme/app/pull/415" } }],
    ]);
    // The innermost press is the row's: an `openLink`, never `openDetail`.
    expect(h.pressWidget("work", ctx, cards(tree)[0]!.onPress!).outcome).toEqual({ kind: "openLink", url: "https://github.com/acme/app/pull/412" });
    expect(h.linkOpens).toHaveLength(1);
    const { d, tree: s } = await sheet(h);
    expect(cards(s)[0]!.onPress).toEqual(cards(tree)[0]!.onPress);
    expect(d.press(cards(s)[0]!.onPress!)).toMatchObject({ kind: "openLink" });
  });

  it("an address outside github.com, or not a pull request's, is not a link", async () => {
    for (const url of ["https://github.com.example.com/acme/app/pull/1", "http://github.com/acme/app/pull/1", "https://github.com/acme/app/pull/1?x=1", "https://github.com/acme/app", "javascript:alert(1)"]) {
      const [card] = cards(await widget(host({ repos: [app], pulls: [pull(app, 1, { url, title: "A", merged: at(3) })] })));
      expect([card!.accessibilityLabel, card!.onPress]).toEqual(["Pull request 1, A, merged", undefined]);
    }
  });
});

describe("the card", () => {
  it("totals, three pull requests, then the repositories you committed to, each with its organization", async () => {
    const app = repo("acme/app", [[commit(1), commit(2), commit(3)]]);
    const others = ["octo/notes", "beta/web", "beta/api"].map((p, i) => repo(p, [[commit(10 + i)]]));
    const pulls = [1, 2, 3, 4].map((n) => pull(app, n, { title: `T${n}`, merged: at(n) }));
    const tree = await widget(host({ repos: [app, ...others], pulls }));
    expect(texts(tree)).toEqual(["6 commits · 4 merged", "Merged · acme/app", "Merged · acme/app", "Merged · acme/app", "+1 more", "+1 more"]);
    expect(rows(tree)).toEqual(["T1 | #1", "T2 | #2", "T3 | #3", "acme/app | 3 commits", "beta/api | 1 commit", "beta/web | 1 commit"]);
  });
  it("commits and no pull request: the rows are repositories", async () => {
    const tree = await widget(host({ repos: [repo("acme/app", [[commit(1)]])] }));
    expect([texts(tree), rows(tree), cards(tree)]).toEqual([["1 commit"], ["acme/app | 1 commit"], []]);
  });
});

describe("the sheet", () => {
  const secret = repo("acme/secret", [[commit(4, { title: "Hush" }), commit(3, { title: "Quiet" })]], { isPrivate: true });
  const open = repo("beta/web", [[commit(9, { title: "Fix a typo" })]]);
  const world = { repos: [secret, open], pulls: [pull(secret, 5, { title: "Launch", merged: at(20) })] };

  it("by organization, then repository, with pull requests and commits, what happened and when", async () => {
    const h = host(world);
    const { tree } = await sheet(h);
    expect(all(tree, "sdk-Section").map((s) => s.props.title)).toEqual(["Totals", "acme", "beta", "What is counted"]);
    const time = h.format.time;
    expect(rows(tree)).toEqual([
      "secret | 2 commits · 1 merged", "Launch | #5", `Quiet | ${time(at(3))}`, `Hush | ${time(at(4))}`, "web | 1 commit", `Fix a typo | ${time(at(9))}`,
    ]);
    expect(texts(tree)).toContain(`Merged · ${time(at(20))}`);
    expect(names(h).at(-1)).toBe("Titles");
  });

  it("says what can't be counted, and what \"Contents\" allows and Cadence asks for", async () => {
    const said = texts((await sheet(host(world))).tree).join(" ");
    for (const s of [/no access to/, /not pushed/, /branches deleted before Cadence reads them/, /email is not linked/]) expect(said).toMatch(s);
    expect(said).toContain('GitHub calls this permission "Contents". It would allow reading code. Cadence only asks for commit titles, times and counts.');
  });

  it("without titles the commits still count", async () => {
    const { tree } = await sheet(host(world, {}, (n) => (n === "Titles" ? "timeout" : undefined)));
    expect(rows(tree).filter((r) => r.startsWith("Commit | "))).toHaveLength(3);
    expect(texts(tree)[0]).toBe("3 commits · 1 merged");
  });

  it("points to the repository choice when GitHub lists no private one, with the public work", async () => {
    const line = /^Cadence sees no private repository/;
    expect(texts((await sheet(host({ repos: [open] }))).tree).some((s) => line.test(s))).toBe(true);
    expect(texts((await sheet(host(world))).tree).some((s) => line.test(s))).toBe(false);
  });

  it("Hide private names: no private name, owner, number or title anywhere, public ones stay, and the row still opens", async () => {
    const h = host(world, { preferences: { hidePrivateNames: true } });
    for (const tree of [await widget(h), (await sheet(h)).tree]) {
      const strip = (n: TNode): unknown => ({ ...n, props: { ...n.props, onPress: undefined }, children: n.children?.map((c) => (typeof c === "string" ? c : strip(c))) });
      const drawn = JSON.stringify(strip(tree));
      expect(drawn).not.toMatch(/secret|acme|Launch|Hush|Quiet|#5/);
      expect(drawn).toMatch(/Private repository/);
      expect(drawn).toMatch(/web/);
      expect(cards(tree)[0]).toMatchObject({ accessibilityLabel: "Private pull request, merged, opens GitHub", onPress: { params: { url: "https://github.com/acme/secret/pull/5" } } });
    }
  });
});

describe("every state", () => {
  const E = (k: string) => `ext.github.empty.${k}`;
  const priv = repo("acme/app", [], { isPrivate: true, pushedAt: at(-9999) });
  const on = (names_: string[], r: FakeProviderReply) => (n: string) => (names_.includes(n) ? r : undefined);
  const cases: [string, H, string][] = [
    ["not connected", host({}, { provider: { connection: "disconnected" } }), E("notConnected")],
    ["no repository at all", host({}), E("noAccess")],
    ["a refused permission", host({}, {}, on(["Start"], githubReplies.graphqlRefused("FORBIDDEN"))), E("noAccess")],
    ["a refused permission in round two", host({ repos: [priv] }, {}, on(["Pulls"], githubReplies.forbidden())), E("noAccess")],
    ["nothing done", host({ repos: [priv] }), E("none")],
    ["nothing done, and no private repository in sight", host({ repos: [repo("octo/web", [])] }), E("publicOnly")],
    ["rate limited", host({}, {}, on(["Start"], githubReplies.graphqlRateLimited())), E("unreachable")],
    ["rate limited with a 403", host({}, {}, on(["Start"], githubReplies.rateLimited())), E("unreachable")],
    ["rate limited in round two", host({ repos: [priv] }, {}, on(["Pulls"], githubReplies.rateLimited())), E("unreachable")],
    ["offline", host({}, { provider: { connection: "connected" } }, () => "network-error"), E("unreachable")],
    ["more branches than can be read, and nothing found", host({ repos: [repo("acme/app", Array.from({ length: 500 }, () => [commit(5, { by: "hubot" })]), { isPrivate: true })] }), E("notAll")],
    ["access withdrawn", host({}, { provider: { refresh: "invalid_grant" } }, () => ({ status: 401, json: {} })), "unavailable.reconnect"],
    ["switched off", host({}, { disabled: true }), "unavailable.disabled"],
  ];
  it.each(cases)("%s, on the card and in the sheet", async (_name, h, key) => {
    expect(reason(await widget(h))).toBe(key);
    expect(reason((await sheet(h)).tree)).toBe(key);
  });
  it("in words", () => {
    const t = host({}).t;
    expect(t("empty.notConnected")).toBe("Connect GitHub in Settings, Extensions");
    expect(t("empty.none")).toBe("No GitHub activity in this fragment");
    expect(t("empty.unreachable")).toBe("Can't reach GitHub right now");
    expect(t("empty.noAccess")).toMatch(/^Choose which repositories Cadence can see.*Your organization may need to approve Cadence$/);
  });
  it("not connected and sample mode send nothing", async () => {
    const off = host({}, { provider: { connection: "disconnected" } });
    await widget(off);
    const h = host({});
    const tree = await render(h.renderWidget("work", { ctx, mode: "sample" }));
    const d = h.openDetail({ context: ctx, mode: "sample" });
    expect(texts(tree)[0]).toBe("4 commits · 1 merged · 1 reviewed");
    expect(d.press(cards(await render(d.element()))[0]!.onPress!)).toEqual({ kind: "ignored" });
    expect([off.provider.requests, h.provider.requests, h.linkOpens]).toEqual([[], [], []]);
  });
});
