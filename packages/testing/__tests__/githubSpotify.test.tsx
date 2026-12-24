import { describe, expect, it } from "vitest";
import { act, create } from "react-test-renderer";
import type { ReactElement } from "react";
import type { CapabilityQuery } from "@cadence-day/extensions-sdk";
import github from "../fixtures/github-peek/src/index";
import spotify from "../fixtures/spotify-peek/src/index";
import { FAKE_ACCESS_TOKEN, createFakeHost, githubReplies, spotifyReplies, type FakeHostOptions, type FakeProviderReply, type FakeProviderRequest } from "../src/index";

const H = 3_600_000;
const START = Date.UTC(2026, 2, 10, 9);
const ctx = { timesliceId: "t1", startMs: START, endMs: START + H, isCurrent: false, activityColor: null };
const NOW = START + 5 * H;
const text = async (el: ReactElement | null) => {
  let r!: ReturnType<typeof create>;
  await act(async () => { r = create(el!); });
  return JSON.stringify(r.toJSON());
};

const pull = (number: number, owner: string, isPrivate = false) => ({
  number, title: `Change ${number}`, url: `https://github.com/${owner}/repo-${number}/pull/${number}`,
  repository: { name: `repo-${number}`, isPrivate, owner: { login: owner } },
});
const pulls = (...nodes: unknown[]) => githubReplies.graphql({ search: { nodes } });
const commits = (n: number, o?: Parameters<typeof githubReplies.commits>[1]) => githubReplies.commits(Array.from({ length: n }, (_, i) => ({ sha: `${i}` })), o);
const gh = (graphql: FakeProviderReply, search: FakeProviderReply, o: FakeHostOptions = {}) =>
  createFakeHost(github, { now: NOW, ...o, provider: { respond: (r: Readonly<FakeProviderRequest>) => (r.path === "/graphql" ? graphql : search) } });

describe("github on the fake host", () => {
  it("sends one GraphQL query and one commit search for the fragment", () => {
    const h = gh(pulls(pull(1, "acme")), commits(2));
    expect(h.openDetail({ context: ctx }).state.status).toBe("ready");
    expect(h.provider.requests.map((r) => [r.method, r.url.split("?")[0]])).toEqual([
      ["POST", "https://api.github.com/graphql"], ["GET", "https://api.github.com/search/commits"],
    ]);
    expect(decodeURIComponent(h.provider.requests[1]!.url)).toContain("?q=author:@me author-date:2026-03-10T09:00:00.000Z..2026-03-10T10:00:00.000Z&per_page=40");
  });

  it("a page that was not the last, or a search that timed out, says At least", async () => {
    for (const o of [{ total: 97 }, { incomplete: true }]) {
      expect(await text(gh(pulls(), commits(40, o)).renderWidget("work", { ctx }))).toContain("At least 40 commits");
    }
    expect(await text(gh(pulls(), commits(3)).renderWidget("work", { ctx }))).toContain('"3 commits"');
  });

  it("a sheet with a section per owner; each pull request opens on github.com", async () => {
    const h = gh(pulls(pull(1, "acme"), pull(2, "octo"), pull(3, "acme")), commits(1));
    const sheet = h.pressWidget("work", ctx, { action: "openDetail" }).detail!;
    const shown = await text(sheet.element());
    expect(shown.match(/"sdk-Section","props":\{"title":"\w+"/g)).toEqual(['"sdk-Section","props":{"title":"acme"', '"sdk-Section","props":{"title":"octo"']);
    sheet.press({ action: "openLink", params: { url: pull(1, "acme").url } });
    expect(h.linkOpens).toEqual([{ surface: "detail", url: "https://github.com/acme/repo-1/pull/1" }]);
  });

  it("the Hide private names switch: no private name is rendered, and public ones stay", async () => {
    const h = gh(pulls(pull(1, "acme"), pull(2, "secretco", true)), commits(1));
    const visible = () => text(h.openDetail({ context: ctx }).element()).then((s) => s.replace(/"url":"[^"]*"/g, ""));
    expect(await visible()).toContain("secretco");
    h.setPreference("hidePrivateNames", true);
    const hidden = await visible();
    expect(hidden).not.toMatch(/secretco|repo-2|Change 2/);
    expect(hidden).toContain("Private repository");
    expect(hidden).toContain("Change 1");
  });
});

describe("a permission refusal is an answer, not a lost sign-in", () => {
  const state = (graphql: FakeProviderReply, search: FakeProviderReply) => {
    const h = gh(graphql, search);
    const s = h.openDetail({ context: ctx }).state;
    expect([h.provider.connection, h.provider.refreshes]).toEqual(["connected", 0]);
    return s;
  };
  it("a GraphQL 200 with FORBIDDEN or INSUFFICIENT_SCOPES, and a 403: the extension names it itself", () => {
    for (const type of ["FORBIDDEN", "INSUFFICIENT_SCOPES"] as const) {
      expect(state(githubReplies.graphqlRefused(type), githubReplies.forbidden())).toEqual({ status: "empty", reason: "ext.github-peek.empty.refused" });
    }
  });
  it("one request refused: the other is still shown, marked partial", () => {
    expect(state(githubReplies.graphqlRefused(), commits(2))).toMatchObject({ status: "ready", data: { commits: 2, partial: true } });
    expect(state(githubReplies.graphqlRefused(), commits(0))).toEqual({ status: "empty", reason: "ext.github-peek.empty.unread" });
  });
  it("a FORBIDDEN answer can keep the data beside the error", () => {
    const h = gh(githubReplies.graphqlRefused("FORBIDDEN", { data: { viewer: { login: "octo" }, organization: null }, path: ["organization"] }), commits(0));
    const q: CapabilityQuery = { capability: "network.fetch", key: "a", params: { host: "api.github.com", path: "/graphql", method: "POST", body: { query: "{ viewer { login } }" } } };
    expect(h.resolve([q])["network.fetch"]!.a).toMatchObject({ status: 200, json: { data: { viewer: { login: "octo" } }, errors: [{ type: "FORBIDDEN", path: ["organization"] }] } });
  });
  it("rate limits, a network error and nothing done are three different things from a refusal", async () => {
    expect(state(githubReplies.graphqlRateLimited(), githubReplies.rateLimited())).toEqual({ status: "empty", reason: "ext.github-peek.empty.unread" });
    expect(state("network-error", "timeout")).toEqual({ status: "empty", reason: "no-data" });
    expect(await text(gh("network-error", "timeout").renderWidget("work", { ctx }))).toContain("ext.github-peek.empty.unread");
    expect(state(pulls(), commits(0))).toEqual({ status: "empty", reason: "ext.github-peek.empty.none" });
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
