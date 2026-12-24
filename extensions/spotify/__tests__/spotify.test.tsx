/**
 * The Spotify extension on the SDK's fake host and fake provider account
 * (`npm test` runs this file in UTC, America/New_York and Asia/Kolkata).
 * Every track, id and token here is synthetic: no call ever leaves the
 * process.
 */
import { describe, expect, it } from "vitest";
import { act, create, type ReactTestRendererJSON } from "react-test-renderer";
import type { ReactElement } from "react";
import { createFakeHost, FAKE_ACCESS_TOKEN, fakeFormat, spotifyReplies, type FakeHostOptions, type FakeProviderReply } from "@cadence-day/extensions-testing";
import spotify, { RECENTLY_PLAYED_PATH, playStartMs } from "../src/index";
import { sampleFragment, sampleItem } from "../src/fixtures";

const MIN = 60_000;
const H = 60 * MIN;
const { startMs: START, endMs: END } = sampleFragment();
const ctx = { timesliceId: "t1", startMs: START, endMs: END, isCurrent: false, activityColor: null };
const TOO_OLD = "ext.spotify.empty.tooOld";
const NONE = "ext.spotify.empty.none";

const played = (items: unknown[]) => spotifyReplies.recentlyPlayed(items);
/** `n` plays one minute apart from `fromMs`, newest first, as Spotify answers. */
const run = (n: number, fromMs: number) => Array.from({ length: n }, (_, i) => sampleItem(i, fromMs + i * MIN)).reverse();
const host = (respond: () => FakeProviderReply, o: FakeHostOptions = {}) =>
  createFakeHost(spotify, { now: END + 3 * H, ...o, provider: { respond, ...o.provider } });
const itemsHost = (items: unknown[], o: FakeHostOptions = {}) => host(() => played(items), o);

type Node = ReactTestRendererJSON;
const render = async (el: ReactElement | null): Promise<Node | null> => {
  if (!el) return null;
  let r!: ReturnType<typeof create>;
  await act(async () => { r = create(el); });
  return r.toJSON() as Node | null;
};
const all = (n: Node | null, type: string): Node[] =>
  !n ? [] : [...(n.type === type ? [n] : []), ...(n.children ?? []).flatMap((c) => (typeof c === "string" ? [] : all(c, type)))];
const texts = (n: Node | null) => all(n, "sdk-Text").map((x) => (x.children ?? []).join(""));
const rows = (n: Node | null) => all(n, "sdk-Row").map((r) => r.props as { title: string; detail?: string });
const buttons = (n: Node | null) => all(n, "sdk-Button").map((b) => b.props as { label: string; onPress: unknown });
const presses = (n: Node | null) => all(n, "sdk-Card").map((c) => (c.props as { onPress?: unknown }).onPress);
const widget = (h: ReturnType<typeof host>) => render(h.renderWidget("tracks", { ctx }));
const reasonOf = (tree: Node | null) => (tree?.type === "sdk-Empty" ? (tree.props as { reasonKey: string }).reasonKey : tree?.type);
const sheet = async (h: ReturnType<typeof host>) => {
  const d = h.openDetail({ context: ctx });
  return { d, tree: await render(d.element()) };
};
const link = (id: string) => ({ action: "openLink", params: { url: `https://open.spotify.com/track/${id}` } });

/** Seven plays: track 1 once, track 2 twice, then four others. */
const seven = [0, 1, 1, 2, 3, 2, 3].map((s, i) => sampleItem(s, START + i * 5 * MIN)).reverse();

describe("the request", () => {
  it("is one GET for the latest 50 plays, with no cursor, made by the engine with the token", async () => {
    const h = itemsHost(seven);
    await widget(h);
    expect(h.provider.requests).toHaveLength(1);
    const req = h.provider.requests[0]!;
    expect(req).toMatchObject({ method: "GET", host: "api.spotify.com", path: RECENTLY_PLAYED_PATH, body: null, authorization: `Bearer ${FAKE_ACCESS_TOKEN}` });
    expect(Object.fromEntries(new URL(req.url).searchParams)).toEqual({ limit: "50" });
  });
});

describe("tracks widget", () => {
  it("shows the count and total length, two tracks with ×n, then how many more plays", async () => {
    const tree = await widget(itemsHost(seven));
    expect(texts(tree)).toEqual([`7 tracks · about ${fakeFormat.duration(28 * MIN)}`, "Spotify", "+4 more"]);
    expect(rows(tree)).toEqual([
      { title: "Example Song One", detail: "Example Artist" },
      { title: "Example Song Two", detail: "Sample Band ×2" },
    ]);
  });

  it("says one track in the singular, and names every artist", async () => {
    const tree = await widget(itemsHost([sampleItem(2, START)]));
    expect(texts(tree)[0]).toBe(`1 track · about ${fakeFormat.duration(5 * MIN)}`);
    expect(rows(tree)[0]?.detail).toBe("Sample Band, Example Artist");
    expect(texts(tree)).toHaveLength(2);
  });

  it("opens a track in Spotify from its row, and the sheet from the rest of the card", async () => {
    const h = itemsHost(seven);
    const tree = await widget(h);
    expect(presses(tree)).toEqual([{ action: "openDetail" }, link("synthetic01"), link("synthetic02")]);
    expect(h.pressWidget("tracks", ctx, link("synthetic02")).outcome).toEqual({ kind: "openLink", url: link("synthetic02").params.url });
    expect(h.pressWidget("tracks", ctx, { action: "openDetail" }).detail?.state.status).toBe("ready");
  });

  it("draws a track with a foreign or missing link without one", async () => {
    const item = sampleItem(0, START);
    const bad = { ...item, track: { ...item.track, external_urls: { spotify: "https://example.com/track/x" } } };
    const tree = await widget(itemsHost([bad]));
    expect(rows(tree)).toHaveLength(1);
    expect(presses(tree)).toEqual([{ action: "openDetail" }]);
  });

  it("keeps the plays in the fragment, half-open", async () => {
    const tree = await widget(itemsHost([sampleItem(3, END), sampleItem(2, END - 1000), sampleItem(1, START), sampleItem(0, START - 1000)]));
    expect(rows(tree).map((r) => r.title)).toEqual(["Example Song Two", "Placeholder Tune"]);
  });

  it("takes played_at as the start of the play", () => {
    expect(playStartMs(START, 4 * MIN)).toBe(START);
  });
});

describe("how far back the history reaches", () => {
  it("never says “no music” for a fragment older than everything returned, however much that is", async () => {
    for (const n of [1, 42, 50]) expect(reasonOf(await widget(itemsHost(run(n, END + MIN))))).toBe(TOO_OLD);
  });

  it("says nothing matched for an empty list", async () => {
    expect(reasonOf(await widget(itemsHost([])))).toBe(NONE);
  });

  it("says nothing matched when the oldest play is at or before the fragment's start", async () => {
    // At the start itself only a later play can be outside the fragment.
    expect(reasonOf(await widget(itemsHost([sampleItem(1, END + MIN), sampleItem(0, START - MIN)])))).toBe(NONE);
    expect(texts(await widget(itemsHost(run(3, START)))).join()).not.toContain("may be missing");
    expect(texts(await widget(itemsHost([...run(3, START + MIN), sampleItem(0, START - MIN)]))).join()).not.toContain("may be missing");
  });

  it("says when the fragment is only partly covered, on both surfaces, short list or full", async () => {
    for (const n of [1, 42, 50]) {
      // The oldest play is ten minutes before the end, so the fragment starts before it.
      const items = run(n, END - 10 * MIN);
      for (const tree of [await widget(itemsHost(items)), (await sheet(itemsHost(items))).tree]) {
        expect(texts(tree).join()).toContain("Spotify only shares your latest tracks, so earlier music in this fragment may be missing");
      }
    }
  });
});

describe("tracks sheet", () => {
  it("lists every track in the order first played, with time, artist, repeats and a link", async () => {
    const h = itemsHost(seven);
    const { d, tree } = await sheet(h);
    expect(rows(tree)).toEqual(
      [
        ["Example Song One", 0, "Example Artist"],
        ["Example Song Two", 5, "Sample Band ×2"],
        ["Placeholder Tune", 15, "Sample Band, Example Artist ×2"],
        ["Test Track", 20, "The Fixtures ×2"],
      ].map(([title, min, artist]) => ({ title, detail: `${fakeFormat.time(START + (min as number) * MIN)} · ${artist}` })),
    );
    expect(buttons(tree).map((b) => b.label)).toEqual(Array(4).fill("Open in Spotify"));
    expect(d.press(buttons(tree)[0]!.onPress)).toEqual({ kind: "openLink", url: link("synthetic01").params.url });
    expect(texts(tree).at(-1)).toBe("Spotify");
    expect(all(tree, "sdk-Image")).toEqual([]);
  });
});

describe("states, the same on both surfaces", () => {
  const cases: [string, FakeHostOptions, () => FakeProviderReply, string][] = [
    ["not connected or no Client ID", { provider: { connection: "disconnected" } }, () => played([]), "ext.spotify.empty.setUp"],
    ["nothing played", {}, () => played([]), NONE],
    ["older than the history", {}, () => played(run(50, END + MIN)), TOO_OLD],
    ["offline", {}, () => "network-error", "ext.spotify.empty.unread"],
    ["timeout", {}, () => "timeout", "ext.spotify.empty.unread"],
    ["server error", {}, () => ({ status: 500, text: "oops" }), "ext.spotify.empty.unread"],
    ["not a list", {}, () => ({ status: 200, json: {} }), "ext.spotify.empty.unread"],
    ["unreadable list", {}, () => played([{ nope: 1 }]), "ext.spotify.empty.unread"],
    ["rate limited", {}, spotifyReplies.rateLimited, "ext.spotify.empty.rateLimited"],
    ["permission refused", {}, spotifyReplies.forbidden, "ext.spotify.empty.refused"],
    ["reconnect", { provider: { refresh: "invalid_grant" } }, () => ({ status: 401, json: {} }), "unavailable.reconnect"],
    ["a 401 after a refresh that worked", {}, () => ({ status: 401, json: {} }), "ext.spotify.empty.unread"],
    ["kill switch", { disabled: true }, () => played([]), "unavailable.disabled"],
  ];
  it.each(cases)("%s", async (_name, o, respond, reason) => {
    expect(reasonOf(await widget(host(respond, o)))).toBe(reason);
    expect(reasonOf((await sheet(host(respond, o))).tree)).toBe(reason);
  });

  it("keeps the account connected after a refusal, and has words for every reason of its own", async () => {
    const h = host(spotifyReplies.forbidden);
    await widget(h);
    expect(h.provider.connection).toBe("connected");
    for (const [, , , reason] of cases.filter((c) => c[3].startsWith("ext."))) {
      const key = reason.slice("ext.spotify.".length);
      expect(h.t(key)).not.toBe(key);
    }
  });

  it("draws samples without a request, and ignores presses there", async () => {
    const h = itemsHost([]);
    const tree = await render(h.renderWidget("tracks", { ctx, mode: "sample", seed: 4 }));
    expect(rows(tree)).toHaveLength(2);
    expect(h.pressWidget("tracks", ctx, link("synthetic01"), "sample").outcome).toEqual({ kind: "ignored" });
    expect(rows(await render(h.openDetail({ context: ctx, mode: "sample" }).element())).length).toBeGreaterThan(0);
    expect(h.provider.requests).toEqual([]);
  });

  it("never lets the token reach state or the tree", async () => {
    const h = itemsHost(seven);
    const w = await widget(h);
    const { d, tree } = await sheet(h);
    expect(JSON.stringify([w, d.state, d.queries, tree, h.issues])).not.toContain(FAKE_ACCESS_TOKEN);
  });
});
