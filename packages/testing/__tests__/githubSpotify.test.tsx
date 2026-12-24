import { describe, expect, it } from "vitest";
import { act, create } from "react-test-renderer";
import type { ReactElement } from "react";
import github from "../fixtures/github-peek/src/index";
import spotify from "../fixtures/spotify-peek/src/index";
import { FAKE_ACCESS_TOKEN, createFakeHost, githubReplies, spotifyReplies, type FakeHostOptions, type FakeProviderReply } from "../src/index";

const H = 3_600_000;
const START = Date.UTC(2026, 2, 10, 9);
const ctx = { timesliceId: "t1", startMs: START, endMs: START + H, isCurrent: false, activityColor: null };
const NOW = START + 5 * H;
const text = async (el: ReactElement | null) => {
  let r!: ReturnType<typeof create>;
  await act(async () => { r = create(el!); });
  return JSON.stringify(r.toJSON());
};

const MIN = 60_000;
/** A commit of the viewer's, authored `min` minutes into the fragment. */
const commit = (oid: string, min = 5) => ({ oid, authoredDate: new Date(START + min * MIN).toISOString() });
const page = (nodes: unknown[], hasNextPage = false) => ({ pageInfo: { hasNextPage }, nodes });
type Commit = ReturnType<typeof commit>;
let nextId = 0;
const repo = (owner: string, name: string, branches: Commit[][], o: { isPrivate?: boolean; more?: boolean } = {}) => ({
  id: `R_${nextId++}`, owner: { login: owner }, name, isPrivate: o.isPrivate ?? false, pushedAt: new Date(START + H).toISOString(),
  refs: page(branches.map((b) => ({ target: { history: page(b, o.more) } }))),
});
const pull = (number: number, owner: string, name: string, isPrivate = false) => ({
  number, title: `Change ${number}`, url: `https://github.com/${owner}/${name}/pull/${number}`, repository: { owner: { login: owner }, name, isPrivate },
});
/** The second round's `data`. */
const data = (repos: unknown[], pulls: unknown[] = []) => ({ repos, pulls: { nodes: pulls } });
type Reply = { start: FakeProviderReply; work: FakeProviderReply };
const start = (repos: unknown[]) => githubReplies.graphql({ viewer: { id: "U_octo", login: "octo", repositories: page(repos) } });
const work = (repos: unknown[], pulls: unknown[] = []): Reply => ({ start: start(repos), work: githubReplies.graphql(data(repos, pulls)) });
const operation = (body: string | null) => (JSON.parse(body!) as { operationName: string }).operationName;
const gh = (r: Reply, o: FakeHostOptions = {}) =>
  createFakeHost(github, { now: NOW, ...o, provider: { ...o.provider, respond: (q) => (operation(q.body) === "Start" ? r.start : r.work) } });

describe("github on the fake host", () => {
  it("two rounds: who the viewer is, then their commits by id in what was pushed since; and no file", () => {
    const old = { ...repo("acme", "old", []), pushedAt: new Date(START - 1).toISOString() };
    const app = repo("acme", "app", [[commit("a")]]);
    const h = gh({ start: start([app, old]), work: githubReplies.graphql(data([app])) });
    expect(h.openDetail({ context: ctx }).state.status).toBe("ready");
    expect(h.provider.requests.map((r) => [r.method, r.url, operation(r.body)])).toEqual([
      ["POST", "https://api.github.com/graphql", "Start"], ["POST", "https://api.github.com/graphql", "Work"],
    ]);
    const second = JSON.parse(h.provider.requests[1]!.body!) as { variables: object };
    expect(second.variables).toMatchObject({ me: "U_octo", repos: [app.id], since: "2026-03-10T09:00:00.000Z", pulls: "is:pr author:octo updated:2026-03-10T09:00:00.000Z..2026-03-10T10:00:00.000Z" });
    for (const r of h.provider.requests) expect(r.body).not.toMatch(/\b(blob|tree|file|files|object|diff|patch|entries|text)\b/i);
  });

  it("counts the viewer's commits of the fragment by author date, once across branches, by repository", () => {
    const main = [commit("a"), commit("b", 59), commit("late", 60), commit("early", -1)];
    const h = gh(work([repo("acme", "app", [main, [commit("a"), commit("c")]]), repo("octo", "dots", [[commit("d")]]), repo("acme", "quiet", [[]])]));
    expect(h.openDetail({ context: ctx }).state).toMatchObject({ status: "ready", data: { commits: 4, atLeast: false, repos: [{ owner: "acme", name: "app", commits: 3 }, { owner: "octo", name: "dots", commits: 1 }] } });
  });

  it("a page that was not the last says At least, even when none of it was in the fragment", async () => {
    expect(await text(gh(work([repo("acme", "app", [[commit("a")]], { more: true })])).renderWidget("work", { ctx }))).toContain("At least 1 commits");
    expect(await text(gh(work([repo("acme", "app", [[commit("a", 90)]], { more: true })])).renderWidget("work", { ctx }))).toContain("At least 0 commits");
  });

  it("a sheet with a section per organization; each pull request opens on github.com", async () => {
    const h = gh(work([repo("acme", "app", [[commit("a")]]), repo("octo", "dots", [[commit("b")]])], [pull(1, "acme", "app"), pull(2, "acme", "api")]));
    const sheet = h.pressWidget("work", ctx, { action: "openDetail" }).detail!;
    const shown = await text(sheet.element());
    expect(shown.match(/"sdk-Section","props":\{"title":"\w+"/g)).toEqual(['"sdk-Section","props":{"title":"acme"', '"sdk-Section","props":{"title":"octo"']);
    sheet.press({ action: "openLink", params: { url: "https://github.com/acme/app/pull/1" } });
    expect(h.linkOpens).toEqual([{ surface: "detail", url: "https://github.com/acme/app/pull/1" }]);
  });

  it("the Hide private names switch: no private name is rendered, and public ones stay", async () => {
    const h = gh(work([repo("acme", "app", [[commit("a")]]), repo("secretco", "vault", [[commit("b")]], { isPrivate: true })], [pull(1, "acme", "app"), pull(2, "secretco", "vault", true)]));
    // A link's target is not on screen.
    const visible = () => text(h.openDetail({ context: ctx }).element()).then((s) => s.replace(/"url":"[^"]*"/g, ""));
    expect(await visible()).toMatch(/secretco.*vault.*Change 2/);
    h.setPreference("hidePrivateNames", true);
    const hidden = await visible();
    expect(hidden).not.toMatch(/secretco|vault|Change 2/);
    expect(hidden).toMatch(/Change 1.*Private repository.*Private pull request/);
  });
});

describe("a permission refusal is an answer, not a lost sign-in", () => {
  const EMPTY_START = start([]);
  const state = (r: Reply) => {
    const h = gh(r);
    const s = h.openDetail({ context: ctx }).state;
    expect([h.provider.connection, h.provider.refreshes]).toEqual(["connected", 0]);
    return s;
  };
  const both = (r: FakeProviderReply) => [state({ start: r, work: r }), state({ start: EMPTY_START, work: r })];
  const reason = (key: string) => ({ status: "empty", reason: `ext.github-peek.empty.${key}` });

  it("a GraphQL 200 with FORBIDDEN or INSUFFICIENT_SCOPES, in either round: the extension names it itself", () => {
    for (const type of ["FORBIDDEN", "INSUFFICIENT_SCOPES"] as const) expect(both(githubReplies.graphqlRefused(type))).toEqual([reason("refused"), reason("refused")]);
    expect(state({ start: githubReplies.forbidden(), work: EMPTY_START })).toEqual(reason("refused"));
  });
  it("one field refused: the rest of the answer is still shown, marked partial; an empty rest is never None", () => {
    const refused = (repos: unknown[]): Reply => ({ start: start(repos), work: githubReplies.graphqlRefused("FORBIDDEN", { data: { ...data(repos), pulls: null }, path: ["pulls"] }) });
    expect(state(refused([repo("acme", "app", [[commit("a")]])]))).toMatchObject({ status: "ready", data: { commits: 1, partial: true } });
    expect(state(refused([]))).toEqual(reason("unread"));
  });
  it("rate limits, a failed second round and nothing done are not a refusal", async () => {
    for (const r of [githubReplies.graphqlRateLimited(), githubReplies.rateLimited()]) expect(both(r)).toEqual([reason("unread"), reason("unread")]);
    expect(state({ start: "network-error", work: "network-error" })).toEqual({ status: "empty", reason: "no-data" });
    expect(state({ start: EMPTY_START, work: "timeout" })).toEqual(reason("unread"));
    expect(state(work([]))).toEqual(reason("none"));
  });
});

describe("spotify on the fake host (flow direct, the user's own client id)", () => {
  const play = (min: number, id: string) => ({
    played_at: new Date(START + min * 60_000).toISOString(),
    track: { name: `Song ${id}`, artists: [{ name: "Example artist" }], external_urls: { spotify: `https://open.spotify.com/track/${id}` } },
  });
  const sp = (r: FakeProviderReply) => createFakeHost(spotify, { now: NOW, provider: { respond: () => r } });
  const reason = (r: FakeProviderReply) => sp(r).openDetail({ context: ctx }).state;

  it("one GET; the fragment's tracks in order; each opens on open.spotify.com", async () => {
    const h = sp(spotifyReplies.recentlyPlayed([play(70, "c"), play(20, "b"), play(5, "a"), play(-1, "z")]));
    expect(await text(h.renderWidget("tracks", { ctx }))).toContain("2 tracks");
    expect(h.provider.requests.map((r) => r.url)).toEqual(["https://api.spotify.com/v1/me/player/recently-played?limit=50"]);
    const sheet = h.openDetail({ context: ctx });
    expect((await text(sheet.element())).match(/Song \w/g)).toEqual(["Song a", "Song b"]);
    sheet.press({ action: "openLink", params: { url: "https://open.spotify.com/track/a" } });
    sheet.press({ action: "openLink", params: { url: "https://open.spotify.com/artist/a" } });
    expect(h.linkOpens).toEqual([{ surface: "detail", url: "https://open.spotify.com/track/a" }]);
  });

  it("nothing played, older than the last 50, refused and rate limited are told apart", () => {
    const fifty = Array.from({ length: 50 }, (_, i) => play(200 - i, `t${i}`));
    expect(reason(spotifyReplies.recentlyPlayed([play(-5, "a")]))).toMatchObject({ reason: "ext.spotify-peek.empty.none" });
    expect(reason(spotifyReplies.recentlyPlayed(fifty))).toMatchObject({ reason: "ext.spotify-peek.empty.tooOld" });
    expect(reason(spotifyReplies.forbidden())).toMatchObject({ reason: "ext.spotify-peek.empty.refused" });
    expect(reason(spotifyReplies.rateLimited())).toMatchObject({ reason: "ext.spotify-peek.empty.unread" });
  });

  it("no client id entered, or an id but no sign-in: both not connected, no request, one line that leads to Settings", async () => {
    const h = createFakeHost(spotify, { now: NOW, provider: { connection: "disconnected" } });
    expect(await text(h.renderWidget("tracks", { ctx }))).toContain("ext.spotify-peek.empty.setUp");
    expect(h.provider.requests).toHaveLength(0);
  });

  it("the direct flow refreshes, rotates and loses a sign-in like the broker flow; a 403 keeps it", () => {
    let calls = 0;
    const rotated = createFakeHost(spotify, { now: NOW, provider: { respond: () => (++calls === 1 ? { status: 401, json: {} } : spotifyReplies.recentlyPlayed([play(5, "a")])) } });
    expect(rotated.openDetail({ context: ctx }).state.status).toBe("ready");
    expect(rotated.provider.requests.map((r) => r.authorization)).toEqual([`Bearer ${FAKE_ACCESS_TOKEN}`, `Bearer ${FAKE_ACCESS_TOKEN}.r1`]);
    const h = sp(spotifyReplies.forbidden());
    h.openDetail({ context: ctx });
    expect(h.provider.connection).toBe("connected");
    const lost = createFakeHost(spotify, { now: NOW, provider: { respond: () => ({ status: 401, json: {} }), refresh: "invalid_grant" } });
    expect(lost.openDetail({ context: ctx }).state).toEqual({ status: "empty", reason: "unavailable.reconnect" });
  });
});
