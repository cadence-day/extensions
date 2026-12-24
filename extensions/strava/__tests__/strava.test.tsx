/**
 * The Strava extension on the SDK's fake host and fake provider account
 * (`npm test` runs this file in UTC, America/New_York and Asia/Kolkata).
 * Every activity, id and token here is synthetic: no call ever leaves the
 * process.
 */
import { describe, expect, it } from "vitest";
import { act, create, type ReactTestRendererJSON } from "react-test-renderer";
import type { ReactElement } from "react";
import { createFakeFormat, createFakeHost, FAKE_ACCESS_TOKEN, fakeFormat, type FakeHostOptions, type FakeProviderReply } from "@cadence-day/extensions-testing";
import strava, { ACTIVITIES_PATH, MIN_DAY_OFFSET, stepDay } from "../src/index";
import { sampleFragment } from "../src/fixtures";

const MIN = 60_000;
const H = 60 * MIN;
const { startMs: START, endMs: END } = sampleFragment(); // 07:00 to 08:00 local, 15 January 2026
const NOW = END + 3 * H;
const ctx = { timesliceId: "t1", startMs: START, endMs: END, isCurrent: false, activityColor: null };
/** Local midnight `offset` days from the fragment's day. */
const day = (offset: number, hour = 0, minute = 0) => new Date(2026, 0, 15 + offset, hour, minute).getTime();

let nextId = 5000;
const act_ = (startMs: number, o: Record<string, unknown> = {}) => ({
  id: nextId++, name: `Activity ${nextId}`, sport_type: "Ride", moving_time: 1800, distance: 10_000,
  start_date: new Date(startMs).toISOString(), ...o,
});
const ok = (json: unknown): FakeProviderReply => ({ status: 200, json });
const host = (respond: (url: URL) => FakeProviderReply, o: FakeHostOptions = {}) =>
  createFakeHost(strava, { now: NOW, ...o, provider: { respond: (r) => respond(new URL(r.url)), ...o.provider } });
const rowsHost = (rows: unknown[], o: FakeHostOptions = {}) => host(() => ok(rows), o);

type Node = ReactTestRendererJSON;
const render = async (el: ReactElement | null): Promise<Node | null> => {
  if (!el) return null;
  let r!: ReturnType<typeof create>;
  await act(async () => { r = create(el); });
  return r.toJSON() as Node | null;
};
const all = (n: Node | null, type: string): Node[] =>
  !n ? [] : [...(n.type === type ? [n] : []), ...(n.children ?? []).flatMap((c) => (typeof c === "string" ? [] : all(c, type)))];
const text = (n: Node) => (n.children ?? []).filter((c): c is string => typeof c === "string").join("");
const rows = (n: Node | null) => all(n, "sdk-Row").map((r) => r.props as { title: string; detail?: string; color?: string });
const buttons = (n: Node | null) => all(n, "sdk-Button").map((b) => b.props as { label: string; onPress: unknown; disabled?: boolean });
const widget = (h: ReturnType<typeof host>) => render(h.renderWidget("activities", { ctx }));
const reasonOf = (tree: Node | null) => (tree?.type === "sdk-Empty" ? (tree.props as { reasonKey: string }).reasonKey : tree?.type);
const sheet = async (h: ReturnType<typeof host>, params?: unknown) => {
  const d = h.openDetail({ context: ctx, params });
  return { d, tree: await render(d.element()) };
};

describe("activities widget", () => {
  it("declares one GET for the fragment, which the engine makes with the token", async () => {
    const h = rowsHost([act_(START + 5 * MIN)]);
    await widget(h);
    expect(h.provider.requests).toHaveLength(1);
    const req = h.provider.requests[0]!;
    expect(req).toMatchObject({ method: "GET", host: "www.strava.com", path: ACTIVITIES_PATH, body: null, authorization: `Bearer ${FAKE_ACCESS_TOKEN}` });
    const q = new URL(req.url).searchParams;
    // Strava's `after` is exclusive: one second before the start keeps an activity that starts on it.
    expect(Object.fromEntries(q)).toEqual({ after: String(START / 1000 - 1), before: String(END / 1000), per_page: "30" });
  });

  it("keeps the activities that started in the fragment, half-open", async () => {
    const tree = await widget(rowsHost([
      act_(START - 1000, { name: "One second before" }),
      act_(START, { name: "On the start" }),
      act_(END - 1000, { name: "One second before the end" }),
      act_(END, { name: "On the end" }),
    ]));
    expect(rows(tree).map((r) => r.title)).toEqual(["On the start", "One second before the end"]);
  });

  it("writes sport, moving time and distance in the user's measurement system", async () => {
    const list = [act_(START, { name: "Ride", moving_time: 2700, distance: 18_200 }), act_(START + MIN, { name: "Lift", sport_type: "WeightTraining", moving_time: 1800, distance: 0 })];
    expect(rows(await widget(rowsHost(list))).map((r) => r.detail)).toEqual([`Ride · 45 min · ${fakeFormat.distance!(18_200)}`, "Weight training · 30 min"]);
    const us = rows(await widget(rowsHost(list, { measurementSystem: "us" })));
    expect(us[0]?.detail).toBe(`Ride · 45 min · ${createFakeFormat("us").distance!(18_200)}`);
    expect(us[0]?.detail).toMatch(/mi$/);
  });

  it("names a sport without a locale string from Strava's type, falls back to `type`, and titles an unnamed activity", async () => {
    const tree = await widget(rowsHost([
      act_(START, { sport_type: "Kitesurf" }),
      act_(START + MIN, { sport_type: undefined, type: "TrailRun" }),
      act_(START + 2 * MIN, { name: "" }),
    ]));
    expect(rows(tree).map((r) => r.detail?.split(" · ")[0])).toEqual(["Kitesurf", "Trail run", "Ride"]);
    expect(rows(tree)[2]?.title).toBe("Untitled activity");
  });

  it("shows three in start order and says how many more", async () => {
    const tree = await widget(rowsHost([4, 0, 3, 1, 2].map((i) => act_(START + i * 10 * MIN, { name: `A${i}` }))));
    expect(rows(tree).map((r) => r.title)).toEqual(["A0", "A1", "A2"]);
    expect(all(tree, "sdk-Text").map(text)).toEqual(["+2 more"]);
    const three = await widget(rowsHost([0, 1, 2].map((i) => act_(START + i * MIN))));
    expect(rows(three)).toHaveLength(3);
    expect(all(three, "sdk-Text")).toEqual([]);
  });

  it("is quiet when nothing started in the fragment", async () => {
    expect(reasonOf(await widget(rowsHost([])))).toBe("ext.strava.empty.none");
    expect(reasonOf(await widget(rowsHost([act_(START - H)])))).toBe("ext.strava.empty.none");
  });

  it("handles a 401 with one refresh and one retry, with the new token", async () => {
    let calls = 0;
    const h = host(() => (++calls === 1 ? { status: 401, json: { message: "Authorization Error" } } : ok([act_(START, { name: "After refresh" })])));
    const tree = await widget(h);
    expect(rows(tree).map((r) => r.title)).toEqual(["After refresh"]);
    expect(h.provider.refreshes).toBe(1);
    expect(h.provider.requests.map((r) => r.authorization)).toEqual([`Bearer ${FAKE_ACCESS_TOKEN}`, `Bearer ${FAKE_ACCESS_TOKEN}.r1`]);
    expect(h.provider.connection).toBe("connected");
  });

  it("asks to reconnect after a second 401 or a refused refresh, and never retries again", async () => {
    const twice = host(() => ({ status: 401, json: {} }));
    expect(reasonOf(await widget(twice))).toBe("unavailable.reconnect");
    expect([twice.provider.requests.length, twice.provider.refreshes, twice.provider.connection]).toEqual([2, 1, "reconnect"]);
    expect(reasonOf(await widget(twice))).toBe("unavailable.reconnect");
    expect(twice.provider.requests).toHaveLength(2);

    const refused = host(() => ({ status: 401, json: {} }), { provider: { refresh: "invalid_grant" } });
    expect(reasonOf(await widget(refused))).toBe("unavailable.reconnect");
    expect([refused.provider.requests.length, refused.provider.refreshes]).toEqual([1, 0]);
  });

  it("says Strava is busy on a 429", async () => {
    const h = host(() => ({ status: 429, json: { message: "Rate Limit Exceeded" } }));
    expect(reasonOf(await widget(h))).toBe("ext.strava.empty.rateLimited");
    expect(h.provider.refreshes).toBe(0);
  });

  it("shows the engine's offline state on a timeout or a network error, and keeps the token", async () => {
    for (const reply of ["timeout", "network-error"] as const) {
      const h = host(() => reply);
      expect(reasonOf(await widget(h))).toBe("no-data");
      expect(h.provider.connection).toBe("connected");
    }
  });

  it("treats any other answer as nothing to show", async () => {
    for (const reply of [{ status: 404, json: { message: "Record Not Found" } }, { status: 500, text: "oops" }, ok({ not: "a list" }), ok([{ name: 1 }])]) {
      expect(reasonOf(await widget(host(() => reply)))).toMatch(/^(no-data|ext\.strava\.empty\.none)$/);
    }
  });

  it("points to Settings when Strava is not set up or not connected, never a sign-in prompt, and sends nothing", async () => {
    const h = rowsHost([act_(START)], { provider: { connection: "disconnected" } });
    const tree = await widget(h);
    expect(reasonOf(tree)).toBe("ext.strava.empty.notConnected");
    expect(h.t("empty.notConnected")).toMatch(/Settings.*your own Strava app/);
    expect(buttons(tree)).toEqual([]);
    expect(h.provider.requests).toEqual([]);
    // Without the grants the engine does not mount the widget at all.
    expect(rowsHost([], { granted: ["network.fetch"] }).renderWidget("activities", { ctx })).toBeNull();
  });

  it("answers the kill switch before any request", async () => {
    const h = rowsHost([act_(START)], { disabled: true });
    expect(reasonOf(await widget(h))).toBe("unavailable.disabled");
    expect(h.provider.requests).toEqual([]);
  });

  it("opens the seven-day sheet on a tap", async () => {
    const h = rowsHost([act_(START)]);
    const tree = await widget(h);
    const card = all(tree, "sdk-Card")[0]!;
    expect(card.props.onPress).toEqual({ action: "openDetail" });
    const { outcome, detail } = h.pressWidget("activities", ctx, card.props.onPress);
    expect(outcome).toEqual({ kind: "openDetail", params: undefined });
    expect(detail?.state.status).toBe("ready");
  });

  it("draws samples without a request", async () => {
    const h = rowsHost([]);
    for (const seed of [1, 2, 3, 4, 5]) {
      const tree = await render(h.renderWidget("activities", { ctx, mode: "sample", seed }));
      expect(rows(tree).length).toBeGreaterThan(0);
    }
    const tree = await render(h.renderWidget("activities", { ctx, mode: "sample", seed: 4 }));
    expect(all(tree, "sdk-Text").map(text)).toEqual(["+2 more"]);
    expect(h.provider.requests).toEqual([]);
  });
});

describe("activities sheet", () => {
  const week = () => [
    act_(day(-6, 0, 0), { id: 101, name: "First minute of day -6", moving_time: 600, distance: 2_000 }),
    act_(day(-6) - 1000, { id: 100, name: "Before the week" }),
    act_(day(-1, 23, 59), { id: 102, name: "Late on day -1", moving_time: 1200, distance: 0 }),
    act_(day(0, 6), { id: 103, name: "Dawn", moving_time: 1800, distance: 5_000 }),
    act_(day(0, 18), { id: 104, name: "Evening", moving_time: 2400, distance: 7_500 }),
    act_(day(1), { id: 105, name: "Next day" }),
  ];

  it("declares one GET for the seven local days ending on the fragment's day", async () => {
    const h = rowsHost(week());
    await sheet(h);
    expect(h.provider.requests).toHaveLength(1);
    const q = Object.fromEntries(new URL(h.provider.requests[0]!.url).searchParams);
    expect(q).toEqual({ after: String(day(-6) / 1000 - 1), before: String(day(1) / 1000), per_page: "60" });
  });

  it("totals each local day, oldest first, with the fragment's day open", async () => {
    const { d, tree } = await sheet(rowsHost(week()));
    expect(d.state.status).toBe("ready");
    const days = rows(tree).slice(0, 7);
    expect(days.map((r) => r.title)).toEqual([-6, -5, -4, -3, -2, -1, 0].map((o) => fakeFormat.date(day(o))));
    expect(days.map((r) => r.detail)).toEqual([
      `1 activity · 10 min · ${fakeFormat.distance!(2_000)}`, "—", "—", "—", "—", "1 activity · 20 min",
      `2 activities · 70 min · ${fakeFormat.distance!(12_500)}`,
    ]);
    expect(days.map((r) => r.color)).toEqual([undefined, undefined, undefined, undefined, undefined, undefined, "accent"]);
    expect(rows(tree).slice(7).map((r) => r.title)).toEqual(["Dawn", "Evening"]);
    expect(rows(tree)[7]?.detail).toBe(`${fakeFormat.time(day(0, 6))} · Ride · 30 min · ${fakeFormat.distance!(5_000)}`);
  });

  it("steps one day at a time inside the seven days, and clamps whatever params it is given", async () => {
    const h = rowsHost(week());
    const { d, tree } = await sheet(h);
    const [prev, next] = buttons(tree).filter((b) => /day$/.test(b.label));
    expect([prev?.label, prev?.disabled, next?.label, next?.disabled]).toEqual(["Previous day", false, "Next day", true]);
    expect(d.press(prev!.onPress)).toEqual({ kind: "setParams", params: { dayOffset: -1 } });
    const late = await render(d.element());
    expect(rows(late).slice(7).map((r) => r.title)).toEqual(["Late on day -1"]);
    expect(rows(late)[5]?.color).toBe("accent");

    const first = await sheet(h, { dayOffset: MIN_DAY_OFFSET });
    const firstButtons = buttons(first.tree).filter((b) => /day$/.test(b.label));
    expect(firstButtons.map((b) => b.disabled)).toEqual([true, false]);
    expect(rows(first.tree).slice(7).map((r) => r.title)).toEqual(["First minute of day -6"]);
    expect(stepDay({ dayOffset: MIN_DAY_OFFSET }, -1)).toEqual({ dayOffset: MIN_DAY_OFFSET });
    expect(stepDay(undefined, 1)).toEqual({ dayOffset: 0 });
    for (const [params, open] of [[{ dayOffset: 5 }, 0], [{ dayOffset: -100 }, MIN_DAY_OFFSET], [{ dayOffset: "x" }, 0], ["junk", 0]] as const) {
      expect((await sheet(h, params)).d.state).toMatchObject({ status: "ready", data: { dayOffset: open } });
    }
  });

  it("says when the open day has no activities", async () => {
    const { tree } = await sheet(rowsHost(week()), { dayOffset: -3 });
    expect(all(tree, "sdk-Text").map(text)).toContain("No activities on this day");
  });

  it("links each activity with “View on Strava”, inside the links.open grant only", async () => {
    const h = rowsHost([...week(), act_(day(0, 20), { id: undefined, name: "No id" })]);
    const { d, tree } = await sheet(h);
    const views = buttons(tree).filter((b) => b.label === "View on Strava");
    expect(views.map((b) => b.onPress)).toEqual([
      { action: "openLink", params: { url: "https://www.strava.com/activities/103" } },
      { action: "openLink", params: { url: "https://www.strava.com/activities/104" } },
    ]);
    expect(rows(tree).slice(7).map((r) => r.title)).toEqual(["Dawn", "Evening", "No id"]);
    expect(d.press(views[0]!.onPress)).toEqual({ kind: "openLink", url: "https://www.strava.com/activities/103" });
    // Anything outside https://www.strava.com/activities/ is ignored, never opened.
    for (const url of ["https://www.strava.com/athletes/1", "https://strava.com/activities/1", "http://www.strava.com/activities/1", "https://www.strava.com/activities/1?x=1"]) {
      expect(d.press({ action: "openLink", params: { url } })).toEqual({ kind: "ignored" });
    }
    expect(h.linkOpens).toEqual([{ surface: "detail", url: "https://www.strava.com/activities/103" }]);
  });

  it("ends with “Powered by Strava” as plain text", async () => {
    const { tree } = await sheet(rowsHost(week()));
    const texts = all(tree, "sdk-Text");
    expect(texts.at(-1)).toMatchObject({ props: { role: "caption", color: "muted" } });
    expect(text(texts.at(-1)!)).toBe("Powered by Strava");
  });

  it("shares the widget's states: not connected, reconnect, 429, offline, disabled", async () => {
    const cases: [FakeHostOptions, (u: URL) => FakeProviderReply, string][] = [
      [{ provider: { connection: "disconnected" } }, () => ok([]), "ext.strava.empty.notConnected"],
      [{}, () => ({ status: 401, json: {} }), "unavailable.reconnect"],
      [{}, () => ({ status: 429, json: {} }), "ext.strava.empty.rateLimited"],
      [{}, () => "timeout", "no-data"],
      [{ disabled: true }, () => ok([]), "unavailable.disabled"],
    ];
    for (const [o, respond, reason] of cases) expect(reasonOf((await sheet(host(respond, o))).tree)).toBe(reason);
  });

  it("draws a sample week without a request, and ignores presses in sample mode", async () => {
    const h = rowsHost([]);
    const d = h.openDetail({ context: ctx, mode: "sample" });
    const tree = await render(d.element());
    expect(rows(tree).length).toBeGreaterThanOrEqual(7);
    const view = buttons(tree).find((b) => b.label === "View on Strava")!;
    expect(d.press(view.onPress)).toEqual({ kind: "ignored" });
    expect(h.provider.requests).toEqual([]);
    expect(h.linkOpens).toEqual([]);
  });
});

describe("the token", () => {
  it("never reaches results, state or the rendered tree, through a refresh too", async () => {
    let calls = 0;
    const h = host((url) => (++calls === 1 ? { status: 401, json: {} } : ok([act_(START, { name: url.pathname }), act_(day(0, 9))])));
    const results = h.resolve([{ capability: "network.fetch", key: "k", params: { host: "www.strava.com", path: ACTIVITIES_PATH, method: "GET" } }]);
    const w = await widget(h);
    const { d, tree } = await sheet(h);
    const seen = JSON.stringify([results, w, d.state, d.queries, tree, h.issues]);
    expect(h.provider.refreshes).toBe(1);
    expect(seen).not.toContain(FAKE_ACCESS_TOKEN);
    expect(seen).not.toMatch(/authorization|bearer|access_token|refresh_token/i);
    expect(Object.keys(results["network.fetch"]!.k!)).toEqual(["status", "json"]);
    // The engine answers an auth.oauth query with nothing.
    expect(h.resolve([{ capability: "auth.oauth" }])).toEqual({});
  });
});
