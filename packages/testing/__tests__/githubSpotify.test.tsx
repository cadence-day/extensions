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
/** A commit by `login`, authored `min` minutes into the fragment. */
const commit = (oid: string, min = 5, login = "octo") => ({ oid, authoredDate: new Date(START + min * MIN).toISOString(), author: { user: login ? { login } : null } });
const page = (nodes: unknown[], hasNextPage = false) => ({ pageInfo: { hasNextPage }, nodes });
type Commit = ReturnType<typeof commit>;
const repo = (owner: string, name: string, branches: Commit[][], o: { isPrivate?: boolean; more?: boolean } = {}) => ({
  owner: { login: owner }, name, isPrivate: o.isPrivate ?? false, pushedAt: new Date(START + H).toISOString(),
  refs: page(branches.map((b) => ({ target: { history: page(b, o.more) } }))),
});
const pull = (number: number, owner: string, name: string, isPrivate = false) => ({
  number, title: `Change ${number}`, url: `https://github.com/${owner}/${name}/pull/${number}`, repository: { owner: { login: owner }, name, isPrivate },
});
const data = (repos: unknown[], pulls: unknown[] = []) => ({ viewer: { login: "octo", repositories: page(repos) }, pulls: { nodes: pulls } });
const work = (repos: unknown[], pulls: unknown[] = []) => githubReplies.graphql(data(repos, pulls));
const gh = (reply: FakeProviderReply, o: FakeHostOptions = {}) => createFakeHost(github, { now: NOW, ...o, provider: { respond: () => reply } });

describe("github on the fake host", () => {
  it("one GraphQL query with variables covers repositories, branches, commits and pull requests, and no file", () => {
    const h = gh(work([repo("acme", "app", [[commit("a")]])]));
    expect(h.openDetail({ context: ctx }).state.status).toBe("ready");
    expect(h.provider.requests.map((r) => [r.method, r.url])).toEqual([["POST", "https://api.github.com/graphql"]]);
    const body = JSON.parse(h.provider.requests[0]!.body!) as { query: string; variables: object };
    expect(body.variables).toMatchObject({ since: "2026-03-10T09:00:00.000Z", pulls: "is:pr author:@me updated:2026-03-10T09:00:00.000Z..2026-03-10T10:00:00.000Z" });
    expect(body.query).not.toMatch(/\b(blob|tree|file|files|object|diff|patch|entries|text)\b/i);
  });

  it("counts the viewer's commits of the fragment by author date, once across branches, by repository", () => {
    const main = [commit("a"), commit("b", 59), commit("late", 60), commit("early", -1), commit("theirs", 5, "hubot"), commit("unlinked", 5, "")];
    const h = gh(work([repo("acme", "app", [main, [commit("a"), commit("c")]]), repo("octo", "dots", [[commit("d")]]), repo("acme", "quiet", [[commit("x", 5, "hubot")]])]));
    expect(h.openDetail({ context: ctx }).state).toMatchObject({ status: "ready", data: { commits: 4, atLeast: false, repos: [{ owner: "acme", name: "app", commits: 3 }, { owner: "octo", name: "dots", commits: 1 }] } });
  });

  it("a page that was not the last says At least, even when none of it was the viewer's", async () => {
    expect(await text(gh(work([repo("acme", "app", [[commit("a")]], { more: true })])).renderWidget("work", { ctx }))).toContain("At least 1 commits");
    expect(await text(gh(work([repo("acme", "app", [[commit("a", 5, "hubot")]], { more: true })])).renderWidget("work", { ctx }))).toContain("At least 0 commits");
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
  const state = (reply: FakeProviderReply) => {
    const h = gh(reply);
    const s = h.openDetail({ context: ctx }).state;
    expect([h.provider.connection, h.provider.refreshes]).toEqual(["connected", 0]);
    return s;
  };
  it("a GraphQL 200 with FORBIDDEN or INSUFFICIENT_SCOPES, and a 403: the extension names it itself", () => {
    for (const reply of [githubReplies.graphqlRefused("FORBIDDEN"), githubReplies.graphqlRefused("INSUFFICIENT_SCOPES"), githubReplies.forbidden()]) {
      expect(state(reply)).toEqual({ status: "empty", reason: "ext.github-peek.empty.refused" });
    }
  });
  it("one field refused: the rest of the answer is still shown, marked partial; an empty rest is never None", () => {
    const refused = (repos: unknown[]) => githubReplies.graphqlRefused("FORBIDDEN", { data: { ...data(repos), pulls: null }, path: ["pulls"] });
    expect(state(refused([repo("acme", "app", [[commit("a")]])]))).toMatchObject({ status: "ready", data: { commits: 1, partial: true } });
    expect(state(refused([]))).toEqual({ status: "empty", reason: "ext.github-peek.empty.unread" });
  });
  it("rate limits, a network error and nothing done are not a refusal", async () => {
    for (const reply of [githubReplies.graphqlRateLimited(), githubReplies.rateLimited()]) expect(state(reply)).toEqual({ status: "empty", reason: "ext.github-peek.empty.unread" });
    expect(state("network-error")).toEqual({ status: "empty", reason: "no-data" });
    expect(await text(gh("timeout").renderWidget("work", { ctx }))).toContain("ext.github-peek.empty.unread");
    expect(state(work([]))).toEqual({ status: "empty", reason: "ext.github-peek.empty.none" });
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
